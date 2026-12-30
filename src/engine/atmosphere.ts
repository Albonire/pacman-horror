// Aire del laberinto: motas de polvo que solo se ven donde les da la luz y nubes de vapor o neblina iluminadas.

import * as THREE from "three";
import { WALL_H } from "../config/constants";
import { LF_GLSL, lfUniforms } from "./lightField";
import { sharedUniforms } from "./materials";

/** Iluminacion de una particula en el vertice: haz de la linterna mas campo de luz. */
const LIT_GLSL = /* glsl */ `
  ${LF_GLSL}
  vec3 airLight(vec3 w, float beamK) {
    vec3 L = w - uBeamPos;
    float dl = max(length(L), 0.05);
    float prof = beamProfile(dot(L / dl, uBeamDir), uBeamCos);
    return uBeamCol * beamK * prof / pow(dl + 0.7, 1.4) + lfAt(w.xz).rgb * uLfGain.x;
  }
`;

/** Polvo en un volumen que acompana a la camara (se repite al salir de la caja, sin saltos). */
export class Dust {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;

  constructor(count: number) {
    const pos = new Float32Array(count * 3), seed = new Float32Array(count);
    for (let i = 0; i < count * 3; i++) pos[i] = Math.random();
    for (let i = 0; i < count; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...lfUniforms, uTime: sharedUniforms.uTime, uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime, uScale;
        varying vec3 vCol;
        varying float vA;
        ${LIT_GLSL}
        void main() {
          vec3 box = vec3(11.0, ${WALL_H.toFixed(2)}, 11.0);
          float s = aSeed * 6.2832;
          vec3 w = position * box;
          w.x += sin(uTime * 0.17 + s * 3.0) * 0.5 + uTime * 0.03;
          w.z += cos(uTime * 0.13 + s * 5.0) * 0.5;
          w.y += sin(uTime * 0.21 + s) * 0.25 - uTime * 0.018 * (0.4 + aSeed);
          w.xz = mod(w.xz - cameraPosition.xz, box.xz) - box.xz * 0.5 + cameraPosition.xz;
          w.y = mod(w.y, box.y);
          vec4 mv = viewMatrix * vec4(w, 1.0);
          float d = -mv.z;
          float k = fract(aSeed * 17.31);
          // muy cerca se desenfoca: mas grande y mas transparente
          float blur = 1.0 + 1.6 * (1.0 - smoothstep(0.3, 1.4, d));
          float size = (0.0045 + 0.0085 * k * k) * blur;
          gl_PointSize = clamp(size * uScale / max(d, 0.12), 1.0, 13.0);
          vCol = airLight(w, 1.0) * (0.55 + 0.45 * sin(uTime * (0.6 + k) + s * 7.0));
          vA = smoothstep(0.18, 0.7, d) * (1.0 - smoothstep(4.0, 5.4, d)) * (0.25 + 0.75 * k) / (blur * blur);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(0.35, 1.0, d)) * vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(min(vCol, vec3(2.2)) * a * 0.55, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }

  setScale(viewportHeight: number, fovDeg: number): void {
    this.mat.uniforms.uScale.value = viewportHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  dispose(): void { this.points.geometry.dispose(); this.mat.dispose(); }
}

let puffTex: THREE.DataTexture | null = null;

/** Atlas de 2 x 2 bocanadas: ruido fractal con borde irregular (una sola consulta por fragmento). */
function puffTexture(): THREE.DataTexture {
  if (puffTex) return puffTex;
  const S = 64, N = S * 2;
  const data = new Uint8Array(N * N * 4);
  const hash = (x: number, y: number, s: number): number => {
    const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const noise = (x: number, y: number, s: number): number => {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  for (let v = 0; v < 4; v++) {
    const ox = (v & 1) * S, oy = (v >> 1) * S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S - 0.5, w = (y + 0.5) / S - 0.5;
      const n = noise(u * 5 + 9, w * 5 + 9, v) * 0.5 + noise(u * 11 + 3, w * 11 + 3, v + 5) * 0.3 + noise(u * 23, w * 23, v + 9) * 0.2;
      const r = Math.hypot(u, w) * 2;
      const mask = Math.max(0, 1 - r - (n - 0.5) * 0.5);
      const a = Math.min(1, mask * 1.5) * Math.min(1, 0.1 + 1.5 * n * n);
      // relieve falso: mas claro por arriba
      const shade = Math.max(0.12, Math.min(1, 0.2 + 1.05 * n * n + (0.5 - r * 0.5) * 0.35 - w * 0.5));
      const o = ((oy + y) * N + ox + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round(shade * 255);
      data[o + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
  }
  puffTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  puffTex.minFilter = THREE.LinearFilter; puffTex.magFilter = THREE.LinearFilter;
  puffTex.needsUpdate = true;
  return puffTex;
}

/** Bocanadas de vapor y neblina: crecen, giran, se deshacen y reciben la luz del laberinto y de la linterna. */
export class Puffs {
  readonly points: THREE.Points;
  private n: number;
  private next = 0;
  private pos: Float32Array;
  private vel: Float32Array;
  /** x semilla, y edad 0..1, z tamano, w opacidad */
  private info: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private rise: Float32Array;
  private drag: Float32Array;
  private live = 0;
  private mat: THREE.ShaderMaterial;
  private geo = new THREE.BufferGeometry();

  constructor(count: number) {
    this.n = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.info = new Float32Array(count * 4);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count).fill(1);
    this.rise = new Float32Array(count);
    this.drag = new Float32Array(count);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aInfo", new THREE.BufferAttribute(this.info, 4).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...lfUniforms, uTime: sharedUniforms.uTime, uScale: { value: 600 }, uPuff: { value: puffTexture() } },
      vertexShader: /* glsl */ `
        attribute vec4 aInfo;
        uniform float uScale;
        varying vec3 vCol;
        varying float vA, vRot;
        varying vec2 vCell;
        ${LIT_GLSL}
        void main() {
          vec4 mv = viewMatrix * vec4(position, 1.0);
          float d = -mv.z, age = aInfo.y;
          float size = aInfo.z * (0.35 + 0.9 * sqrt(age));
          gl_PointSize = min(size * uScale / max(d, 0.15), 900.0);
          // de cerca se desvanece: dentro de la nube manda la niebla, no una pantalla opaca
          vA = aInfo.w * smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.35, 1.0, age)) * smoothstep(0.35, 1.7, d);
          vCol = airLight(position, 0.3) * 0.5;
          vRot = aInfo.x * 6.2832 + age * (aInfo.x - 0.5) * 2.4;
          vCell = vec2(floor(fract(aInfo.x * 7.0) * 2.0), floor(fract(aInfo.x * 13.0) * 2.0)) * 0.5;
          if (vA < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); else gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPuff;
        varying vec3 vCol;
        varying float vA, vRot;
        varying vec2 vCell;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vRot), s = sin(vRot);
          p = mat2(c, -s, s, c) * p;
          if (dot(p, p) > 0.245) discard;
          vec4 t = texture2D(uPuff, vCell + (p + 0.5) * 0.49 + 0.0025);
          float a = t.a * vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vCol * t.r, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  setScale(viewportHeight: number, fovDeg: number): void {
    this.mat.uniforms.uScale.value = viewportHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, alpha: number, rise = 0.1, drag = 1.2): void {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life;
    this.info[i * 4] = Math.random(); this.info[i * 4 + 1] = 0; this.info[i * 4 + 2] = size; this.info[i * 4 + 3] = alpha;
    this.rise[i] = rise; this.drag[i] = drag;
  }

  update(dt: number): void {
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.info[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      live++;
      const damp = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= damp; this.vel[i * 3 + 2] *= damp;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * damp + this.rise[i] * dt;
      for (let k = 0; k < 3; k++) this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
      // el vapor se aplasta contra el techo en vez de atravesarlo
      if (this.pos[i * 3 + 1] > WALL_H - 0.25) { this.pos[i * 3 + 1] = WALL_H - 0.25; this.vel[i * 3 + 1] = 0; }
      this.info[i * 4 + 1] = 1 - Math.max(0, this.life[i] / this.maxLife[i]);
    }
    this.points.visible = live > 0;
    if (live > 0 || this.live > 0) {
      (this.geo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.getAttribute("aInfo") as THREE.BufferAttribute).needsUpdate = true;
    }
    this.live = live;
  }

  clear(): void { this.life.fill(0); for (let i = 0; i < this.n; i++) this.info[i * 4 + 3] = 0; this.points.visible = false; }

  dispose(): void { this.geo.dispose(); this.mat.dispose(); puffTex?.dispose(); puffTex = null; }
}
