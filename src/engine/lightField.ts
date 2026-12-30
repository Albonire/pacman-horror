// Campo de luz del laberinto.
//
// Una textura pequena vista desde arriba (4 x 4 texeles por celda) guarda cuanta luz llega a cada punto del suelo.
// La alimentan TODAS las fuentes (luminarias, pellets, salida, fantasmas, rebote de la linterna), cada una con un
// nucleo precalculado que respeta los muros: la luz dobla la esquina pero no los atraviesa. Los materiales la leen
// con una sola consulta por fragmento, asi que anadir una fuente no cuesta nada en la GPU (una luz puntual de three
// cuesta en cada pixel de pared y suelo). La misma textura ilumina la niebla: bajo cada lampara viva se ve un charco
// de luz en el aire y el resto del pasillo queda negro.

import * as THREE from "three";
import { CELL, WALL_H } from "../config/constants";
import type { Maze } from "../sim/maze";

/** Texeles por celda y lado. */
export const LF_PER_CELL = 4;
/** Valor maximo representable (la textura guarda la raiz cuadrada en 8 bits). */
const LF_MAX = 6;

/** Tipos de fuente movil: radio de alcance, radio de nucleo y altura (0 suelo, 1 techo). */
export type LightKind = "low" | "bounce";
const KINDS: Record<LightKind, { R: number; a: number; h: number }> = {
  low: { R: 8, a: 1.35, h: 0.15 },
  bounce: { R: 9, a: 2.2, h: 0.35 },
};
const FIXTURE = { R: 11.5, a: 2.1, h: 1 };

export interface FieldFixture {
  x: number;
  z: number;
  /** Eje largo del tubo (reparte los rayos de sombra a lo largo de la lampara). */
  alongX: boolean;
}

interface Kernel {
  idx: Uint32Array;
  w: Float32Array;
}

/** Uniformes compartidos por todos los materiales que leen el campo. */
export const lfUniforms = {
  uLfTex: { value: null as THREE.Texture | null },
  /** uv = xz * map.xy + map.zw */
  uLfMap: { value: new THREE.Vector4(1, 1, 0, 0) },
  /** x: ganancia en superficies, y: luz difundida en el aire, z: tinte de la niebla sin luz, w: neblina del haz */
  uLfGain: { value: new THREE.Vector4(1, 0.03, 0.4, 0) },
  uBeamPos: { value: new THREE.Vector3() },
  uBeamDir: { value: new THREE.Vector3(0, 0, -1) },
  /** Color por intensidad del haz de la linterna (negro si esta apagada). */
  uBeamCol: { value: new THREE.Color(0, 0, 0) },
  uBeamCos: { value: 0.8 },
};

export class LightField {
  readonly texture: THREE.DataTexture;
  readonly w: number;
  readonly h: number;
  private readonly cellsW: number;
  private readonly cellsH: number;
  private readonly solid: Uint8Array;
  private readonly acc: Float32Array; // r, g, b, altura ponderada por luminancia
  private readonly data: Uint8Array;
  private readonly texel = CELL / LF_PER_CELL;
  private fixtures: FieldFixture[] = [];
  private fixtureK: (Kernel | null)[] = [];
  private stale: number[] = [];
  private cellK = new Map<string, Kernel>();
  /** Texeles de muro que tocan un pasillo y el texel abierto del que copian (evita bordes negros al interpolar). */
  private edge: Uint32Array = new Uint32Array(0);
  private edgeSrc: Uint32Array = new Uint32Array(0);

  constructor(private maze: Maze) {
    this.cellsW = maze.W; this.cellsH = maze.H;
    this.w = maze.W * LF_PER_CELL;
    this.h = maze.H * LF_PER_CELL;
    this.solid = new Uint8Array(maze.W * maze.H);
    this.acc = new Float32Array(this.w * this.h * 4);
    this.data = new Uint8Array(this.w * this.h * 4);
    this.texture = new THREE.DataTexture(this.data, this.w, this.h, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.readWalls();
  }

  /** Conecta la textura a los uniformes compartidos. */
  bind(): void {
    lfUniforms.uLfTex.value = this.texture;
    lfUniforms.uLfMap.value.set(1 / this.maze.worldWidth, 1 / this.maze.worldDepth, 0.5, 0.5);
  }

  private readWalls(): void {
    const { cellsW, cellsH, w, h } = this;
    for (let y = 0; y < cellsH; y++) for (let x = 0; x < cellsW; x++) this.solid[y * cellsW + x] = this.maze.isSolid(x, y) ? 1 : 0;
    const dst: number[] = [], src: number[] = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (!this.texelSolid(i, j)) continue;
      let best = -1, bd = 9;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= w || b >= h || this.texelSolid(a, b)) continue;
        const d = di * di + dj * dj;
        if (d < bd) { bd = d; best = b * w + a; }
      }
      if (best >= 0) { dst.push(j * w + i); src.push(best); }
    }
    this.edge = Uint32Array.from(dst);
    this.edgeSrc = Uint32Array.from(src);
  }

  private texelSolid(i: number, j: number): boolean {
    return this.solid[Math.floor(j / LF_PER_CELL) * this.cellsW + Math.floor(i / LF_PER_CELL)] === 1;
  }

  /** True si no hay muro entre dos puntos del mundo (recorrido por celdas exacto). */
  clear(x0: number, z0: number, x1: number, z1: number): boolean {
    const W = this.cellsW, H = this.cellsH;
    const ax = x0 / CELL + W / 2, ay = z0 / CELL + H / 2;
    const bx = x1 / CELL + W / 2, by = z1 / CELL + H / 2;
    let cx = Math.floor(ax), cy = Math.floor(ay);
    const ex = Math.floor(bx), ey = Math.floor(by);
    const dx = bx - ax, dy = by - ay;
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const tx = dx !== 0 ? Math.abs(1 / dx) : Infinity, ty = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    let mx = dx !== 0 ? (dx > 0 ? cx + 1 - ax : ax - cx) * tx : Infinity;
    let my = dy !== 0 ? (dy > 0 ? cy + 1 - ay : ay - cy) * ty : Infinity;
    for (let guard = 0; guard < 64; guard++) {
      if (cx >= 0 && cy >= 0 && cx < W && cy < H && this.solid[cy * W + cx]) return false;
      if (cx === ex && cy === ey) return true;
      if (mx < my) { cx += sx; mx += tx; } else { cy += sy; my += ty; }
    }
    return true;
  }

  private kernel(x: number, z: number, p: { R: number; a: number }, spreadX: number, spreadZ: number): Kernel {
    const { w, h, texel } = this;
    const ox = this.maze.worldWidth / 2, oz = this.maze.worldDepth / 2;
    const ci = (x + ox) / texel - 0.5, cj = (z + oz) / texel - 0.5;
    const rt = p.R / texel;
    const idx: number[] = [], wt: number[] = [];
    const jitter: [number, number][] = [[-spreadX, -spreadZ * 0.4], [spreadX, spreadZ * 0.4], [spreadX * 0.35, -spreadZ], [-spreadX * 0.35, spreadZ]];
    for (let j = Math.max(0, Math.ceil(cj - rt)); j <= Math.min(h - 1, Math.floor(cj + rt)); j++) {
      for (let i = Math.max(0, Math.ceil(ci - rt)); i <= Math.min(w - 1, Math.floor(ci + rt)); i++) {
        if (this.texelSolid(i, j)) continue;
        const px = (i + 0.5) * texel - ox, pz = (j + 0.5) * texel - oz;
        const d = Math.hypot(px - x, pz - z);
        if (d >= p.R) continue;
        const win = 1 - (d / p.R) ** 4;
        const k = Math.pow(1 + (d / p.a) ** 2, -1.25) * win * win;
        if (k < 0.002) continue;
        let vis = 0;
        for (const [jx, jz] of jitter) if (this.clear(x + jx, z + jz, px, pz)) vis++;
        if (!vis) continue;
        idx.push(j * w + i);
        wt.push(k * vis / jitter.length);
      }
    }
    return { idx: Uint32Array.from(idx), w: Float32Array.from(wt) };
  }

  setFixtures(list: FieldFixture[]): void {
    this.fixtures = list;
    this.fixtureK = list.map((f) => this.kernel(f.x, f.z, FIXTURE, f.alongX ? 0.7 : 0.25, f.alongX ? 0.25 : 0.7));
    this.stale = [];
  }

  /** El laberinto cambio (pasillo que se cierra, salida que se abre): recalcula lo afectado poco a poco. */
  refresh(cells: readonly (readonly [number, number])[]): void {
    this.readWalls();
    this.cellK.clear();
    for (let i = 0; i < this.fixtures.length; i++) {
      const f = this.fixtures[i];
      const near = cells.some(([cx, cy]) => {
        const c = this.maze.cellToWorld(cx, cy);
        return Math.hypot(c.x - f.x, c.z - f.z) < FIXTURE.R + CELL;
      });
      if (near && !this.stale.includes(i)) this.stale.push(i);
    }
  }

  begin(): void {
    this.acc.fill(0);
    // como mucho 3 nucleos por frame: un cambio de pasillo no produce un tiron
    for (let n = 0; n < 3 && this.stale.length; n++) {
      const i = this.stale.pop()!;
      const f = this.fixtures[i];
      this.fixtureK[i] = this.kernel(f.x, f.z, FIXTURE, f.alongX ? 0.7 : 0.25, f.alongX ? 0.25 : 0.7);
    }
  }

  private splat(k: Kernel, r: number, g: number, b: number, height: number): void {
    const acc = this.acc, idx = k.idx, wt = k.w;
    const lum = (0.3 * r + 0.59 * g + 0.11 * b) * height;
    for (let n = 0; n < idx.length; n++) {
      const o = idx[n] * 4, w = wt[n];
      acc[o] += r * w; acc[o + 1] += g * w; acc[o + 2] += b * w; acc[o + 3] += lum * w;
    }
  }

  addFixture(i: number, c: THREE.Color, level: number): void {
    const k = this.fixtureK[i];
    if (!k || level < 0.003) return;
    this.splat(k, c.r * level, c.g * level, c.b * level, FIXTURE.h);
  }

  /** Fuente movil: interpola entre los nucleos de las celdas que la rodean. */
  add(x: number, z: number, c: THREE.Color, level: number, kind: LightKind = "low"): void {
    if (level < 0.003) return;
    const p = KINDS[kind];
    const fx = x / CELL + this.cellsW / 2 - 0.5, fy = z / CELL + this.cellsH / 2 - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const spots: [number, number, number][] = [];
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const cx = x0 + (k & 1), cy = y0 + (k >> 1);
      const wt = ((k & 1) ? tx : 1 - tx) * ((k >> 1) ? ty : 1 - ty);
      if (wt < 0.02 || cx < 0 || cy < 0 || cx >= this.cellsW || cy >= this.cellsH || this.solid[cy * this.cellsW + cx]) continue;
      spots.push([cx, cy, wt]); sum += wt;
    }
    if (sum <= 0) return;
    for (const [cx, cy, wt] of spots) {
      const key = kind + cx + "," + cy;
      let kn = this.cellK.get(key);
      if (!kn) {
        const c0 = this.maze.cellToWorld(cx, cy);
        kn = this.kernel(c0.x, c0.z, p, 0.45, 0.45);
        this.cellK.set(key, kn);
      }
      const s = (level * wt) / sum;
      this.splat(kn, c.r * s, c.g * s, c.b * s, p.h);
    }
  }

  /** Codifica y sube la textura. */
  end(): void {
    const { acc, data, edge, edgeSrc } = this;
    for (let n = 0; n < edge.length; n++) {
      const d = edge[n] * 4, s = edgeSrc[n] * 4;
      // un poco menos de luz junto al muro: sombra de contacto en rincones y zocalos
      acc[d] = acc[s] * 0.7; acc[d + 1] = acc[s + 1] * 0.7; acc[d + 2] = acc[s + 2] * 0.7; acc[d + 3] = acc[s + 3] * 0.7;
    }
    const k = 255 / Math.sqrt(LF_MAX);
    for (let o = 0; o < acc.length; o += 4) {
      const r = acc[o], g = acc[o + 1], b = acc[o + 2];
      if (r + g + b < 1e-5) { data[o] = data[o + 1] = data[o + 2] = 0; data[o + 3] = 128; continue; }
      data[o] = Math.min(255, Math.sqrt(r) * k + 0.5);
      data[o + 1] = Math.min(255, Math.sqrt(g) * k + 0.5);
      data[o + 2] = Math.min(255, Math.sqrt(b) * k + 0.5);
      data[o + 3] = Math.min(255, (acc[o + 3] / (0.3 * r + 0.59 * g + 0.11 * b)) * 255);
    }
    this.texture.needsUpdate = true;
  }

  /** Luz en un punto del mundo (lado CPU: mandibulas, HUD, sigilo visual). */
  sample(x: number, z: number, out: THREE.Color): THREE.Color {
    const i = Math.max(0, Math.min(this.w - 1, Math.floor((x + this.maze.worldWidth / 2) / this.texel)));
    const j = Math.max(0, Math.min(this.h - 1, Math.floor((z + this.maze.worldDepth / 2) / this.texel)));
    const o = (j * this.w + i) * 4;
    return out.setRGB(this.acc[o], this.acc[o + 1], this.acc[o + 2]);
  }

  dispose(): void {
    if (lfUniforms.uLfTex.value === this.texture) lfUniforms.uLfTex.value = null;
    this.texture.dispose();
  }
}

// ---------------- lado GPU ----------------

/** Funciones comunes a materiales, polvo y vapor. */
export const LF_GLSL = /* glsl */ `
  uniform sampler2D uLfTex;
  uniform vec4 uLfMap, uLfGain;
  uniform vec3 uBeamPos, uBeamDir, uBeamCol;
  uniform float uBeamCos;
  vec4 lfAt(vec2 xz) {
    vec4 s = texture2D(uLfTex, xz * uLfMap.xy + uLfMap.zw);
    return vec4(s.rgb * s.rgb * ${LF_MAX.toFixed(1)}, s.a);
  }
  // perfil de una linterna real: nucleo caliente, corona debil y borde difuso
  float beamProfile(float cosA, float cosEdge) {
    float r2 = clamp((1.0 - cosA) / (1.0 - cosEdge), 0.0, 1.0);
    float r = sqrt(r2);
    return 0.78 * max(0.0, exp(-r2 * 7.0) - 0.0009) + 0.22 * (1.0 - smoothstep(0.62, 1.0, r)) + 0.05 * exp(-pow((r - 0.56) / 0.07, 2.0));
  }
`;

const VERT_PARS = /* glsl */ `varying vec3 vLfPos;`;
const VERT_MAIN = /* glsl */ `
  {
    vec4 lfp = vec4(transformed, 1.0);
    #ifdef USE_BATCHING
      lfp = batchingMatrix * lfp;
    #endif
    #ifdef USE_INSTANCING
      lfp = instanceMatrix * lfp;
    #endif
    vLfPos = (modelMatrix * lfp).xyz;
  }`;

/** Luz del campo sobre la superficie. Con LF_DIR se deduce de donde viene (relieve y brillos); sin el, una consulta. */
const FRAG_LIGHT = /* glsl */ `
  #if defined( RE_IndirectDiffuse )
  {
    vec3 lfGeo = transformNormalByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
    vec2 lfP = vLfPos.xz + lfGeo.xz * 0.36;
    vec4 lfS = lfAt(lfP);
    float lfY = clamp(vLfPos.y / ${WALL_H.toFixed(2)}, 0.0, 1.0);
    #ifdef LF_DIR
      const vec3 lfW = vec3(0.3, 0.59, 0.11);
      const float lfE = 0.55;
      float lfC = dot(lfS.rgb, lfW) + 0.003;
      vec2 lfG = vec2(
        dot(lfAt(lfP + vec2(lfE, 0.0)).rgb - lfAt(lfP - vec2(lfE, 0.0)).rgb, lfW),
        dot(lfAt(lfP + vec2(0.0, lfE)).rgb - lfAt(lfP - vec2(0.0, lfE)).rgb, lfW)) / (2.0 * lfE * lfC);
      float lfH = mix(0.7, ${(WALL_H - 0.05).toFixed(2)}, lfS.a) - vLfPos.y;
      vec3 lfL = normalize(vec3(lfG.x * 2.6, lfH * 0.75, lfG.y * 2.6) + lfGeo * 0.35);
      IncidentLight lfD;
      lfD.color = lfS.rgb * uLfGain.x * 1.25;
      lfD.direction = normalize((viewMatrix * vec4(lfL, 0.0)).xyz);
      lfD.visible = true;
      RE_Direct(lfD, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
      irradiance += lfS.rgb * uLfGain.x * 0.34;
    #else
      float lfWall = mix(1.05 - 0.75 * lfY, 0.34 + 0.72 * lfY, lfS.a);
      float lfK = lfGeo.y > 0.0 ? mix(lfWall, 1.0, lfGeo.y) : mix(lfWall, mix(0.5, 0.26, lfS.a), -lfGeo.y);
      irradiance += lfS.rgb * uLfGain.x * lfK;
    #endif
  }
  #endif`;

/** Niebla: casi negra donde no hay luz; se suma la luz que el aire recoge de camino al ojo y la neblina del haz. */
export const LF_FOG_GLSL = /* glsl */ `
  vec3 lfFogged(vec3 col, vec3 pos, float depth, vec3 fogCol, float density) {
    float fog = 1.0 - exp(-density * density * depth * depth);
    vec3 ray = pos - cameraPosition;
    float len = length(ray);
    vec3 air = vec3(0.0);
    for (int i = 0; i < LF_STEPS; i++) {
      float t = (float(i) + 0.5) / float(LF_STEPS);
      vec3 q = cameraPosition + ray * t;
      vec4 s = lfAt(q.xz);
      // la neblina se concentra en torno a la altura de la fuente
      float hy = q.y / ${WALL_H.toFixed(2)} - mix(0.2, 0.8, s.a);
      air += s.rgb * (1.0 - 0.75 * min(1.0, hy * hy * 2.6)) * exp(-len * t * density * 0.9);
    }
    air *= min(len, 26.0) / float(LF_STEPS) * uLfGain.y;
    float haze = beamProfile(dot(ray / max(len, 0.001), uBeamDir), uBeamCos) * (1.0 / 1.1 - 1.0 / (len + 1.1));
    return mix(col, fogCol * uLfGain.z, fog) + air + uBeamCol * haze * uLfGain.w;
  }
`;
const FRAG_FOG = /* glsl */ `
  #ifdef USE_FOG
    gl_FragColor.rgb = lfFogged(gl_FragColor.rgb, vLfPos, vFogDepth, fogColor, fogDensity);
  #endif`;

export interface FieldOptions {
  /** Deduce la direccion de la luz (4 consultas mas): relieve, volumen y brillos humedos. */
  dir: boolean;
  /** Muestras de aire iluminado a lo largo del rayo. */
  steps: number;
}

/**
 * Hace que un material estandar reciba el campo de luz; a uno que solo brilla (lamparas, ojos, nodos) le da el mismo aire
 * que a las paredes, o de lejos seria un recorte negro. Se puede llamar varias veces sobre el mismo material.
 */
export function applyFieldToMaterial(m: THREE.Material, opt: FieldOptions): void {
  const glows = (m as THREE.MeshBasicMaterial).isMeshBasicMaterial && !m.transparent && (m as THREE.MeshBasicMaterial).fog;
  if (!((m as THREE.MeshStandardMaterial).isMeshStandardMaterial || glows) || m.userData.lightField) return;
  m.userData.lightField = true;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(m, shader, renderer);
    Object.assign(shader.uniforms, lfUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_PARS}`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${opt.dir ? "#define LF_DIR\n" : ""}#define LF_STEPS ${opt.steps}\nvarying vec3 vLfPos;\n${LF_GLSL}\n${LF_FOG_GLSL}`)
      .replace("#include <lights_fragment_begin>", `#include <lights_fragment_begin>\n${FRAG_LIGHT}`)
      .replace("#include <fog_fragment>", FRAG_FOG);
  };
  m.customProgramCacheKey = () => `${prevKey}|lf${opt.dir ? 1 : 0}${opt.steps}`;
  m.needsUpdate = true;
}

/** Aplica el campo a todos los materiales de un objeto que lo admiten. */
export function applyLightField(root: THREE.Object3D, opt: FieldOptions): void {
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) applyFieldToMaterial(m, opt);
  });
}
