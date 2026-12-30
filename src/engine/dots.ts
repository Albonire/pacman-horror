// Los nodos del laberinto: perlas de ambar con una brasa dentro, su resplandor y la luz que dejan en el suelo.
//
// Lo dibujado sale siempre de la rejilla de la simulacion. Un nodo comido suelta su hueco en el acto (vuela a la boca y
// desaparece) y, cuando los pasillos cambian, `sync` vuelve a casar lo que se ve con lo que de verdad queda por comer:
// asi no puede quedar en pantalla un nodo que la logica ya no conoce.

import * as THREE from "three";
import { COLORS } from "../config/constants";
import type { Maze } from "../sim/maze";
import { sharedUniforms } from "./materials";

const RADIUS = 0.085;
export const DOT_Y = 0.46;
/** Lo que tarda un nodo comido en llegar a la boca. */
const FLY_TIME = 0.13;

/** Vaiven comun a la perla y a su resplandor (en unidades del mundo). */
const BOB = /* glsl */ `
  float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 1.3;
  float bob = sin(uTime * 2.2 + ph) * 0.045;
`;

/**
 * Cada perla son dos triangulos que miran a la camara, y la esfera se calcula en cada pixel: hay cientos y se dibujan todas,
 * asi que con mallas serian lo mas caro de la escena, y de cerca se les verian los lados.
 */
function beadMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xc98a2c, emissive: COLORS.dot, emissiveIntensity: 1, roughness: 0.22, alphaToCoverage: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vEmber;\nvarying vec2 vBead;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        {${BOB}
          vBead = uv * 2.0 - 1.0;
          transformed = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * position.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * position.y;
          transformed.y += bob;
          vEmber = 0.82 + 0.18 * sin(uTime * 3.0 + ph * 2.0);
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vEmber;\nvarying vec2 vBead;")
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        // las derivadas, antes de descartar; y la raiz, sin negativos: un pixel del borde deriva con su vecino de fuera
        float bq = length(vBead), soft = fwidth(bq), facing = sqrt(max(0.0, 1.0 - bq * bq));
        if (bq > 1.0) discard;
        diffuseColor.a = min(1.0, (1.0 - bq) / soft);`)
      .replace("#include <normal_fragment_begin>", `
        vec3 toEye = normalize(vViewPosition), across = normalize(vec3(toEye.z, 0.0, -toEye.x));
        vec3 normal = across * vBead.x + cross(toEye, across) * vBead.y + toEye * facing, nonPerturbedNormal = normal;`)
      // brasa: casi blanca en el centro, naranja oscuro en el contorno; a cualquier distancia se lee como una esfera
      .replace("#include <emissivemap_fragment>", `
        vec3 ember = mix(vec3(0.42, 0.1, 0.012), emissive, smoothstep(0.2, 0.75, facing));
        ember = mix(ember, vec3(1.0, 0.9, 0.62), smoothstep(0.72, 1.0, facing));
        totalEmissiveRadiance = ember * (0.16 + 1.05 * facing * facing) * vEmber;`);
  };
  mat.customProgramCacheKey = () => "dot_bead";
  return mat;
}

/** Dos planos por nodo en una sola llamada: el halo, que mira a la camara, y el charco de luz del suelo. */
function haloGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const quad = [-1, -1, 1, -1, 1, 1, -1, 1];
  const pos: number[] = [], kind: number[] = [];
  for (const k of [0, 1]) for (let i = 0; i < 4; i++) { pos.push(quad[i * 2], quad[i * 2 + 1], 0); kind.push(k); }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aFloor", new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6]);
  return g;
}

function haloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: sharedUniforms.uTime, uColor: { value: new THREE.Color(0xff9a2a) } },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute float aFloor;
      uniform float uTime;
      varying vec2 vQ;
      varying float vFade;
      void main() {
        ${BOB}
        float s = length(instanceMatrix[0].xyz);
        vec3 c = instanceMatrix[3].xyz;
        vQ = position.xy;
        vec4 mv;
        if (aFloor > 0.5) {
          mv = viewMatrix * vec4(c.x + position.x * 0.46 * s, 0.014, c.z + position.y * 0.46 * s, 1.0);
        } else {
          mv = viewMatrix * vec4(c.x, c.y + bob * s, c.z, 1.0);
          mv.xy += position.xy * 0.27 * s;
        }
        float d = length(mv.xyz);
        // de lejos se lo traga la niebla; pegado a la cara no ciega
        vFade = s * smoothstep(0.35, 1.3, d) * (0.85 + 0.15 * sin(uTime * 3.0 + ph * 2.0)) * mix(0.34, 0.15, aFloor);
        gl_Position = projectionMatrix * mv;
        #ifdef USE_FOG
          vFogDepth = d;
        #endif
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3 uColor;
      varying vec2 vQ;
      varying float vFade;
      void main() {
        float r = min(1.0, length(vQ));
        float g = (1.0 - r) * (1.0 - r);
        float k = g * (0.35 + 0.65 * g) * vFade;
        #ifdef USE_FOG
          k *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #endif
        gl_FragColor = vec4(uColor * k, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true,
  });
}

interface Flying { i: number; x: number; y: number; z: number; t: number }

export class DotField {
  /** Perlas; el resplandor comparte su matriz por instancia. */
  readonly mesh: THREE.InstancedMesh;
  readonly halo: THREE.InstancedMesh;
  /** Celda -> instancia que la dibuja. */
  private slot = new Map<number, number>();
  private free: number[] = [];
  private flying: Flying[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly maze: Maze, grid: Uint8Array) {
    let n = 0;
    for (let c = 0; c < grid.length; c++) n += grid[c] ? 1 : 0;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(RADIUS * 2, RADIUS * 2), beadMaterial(), n);
    this.halo = new THREE.InstancedMesh(haloGeometry(), haloMaterial(), n);
    this.halo.instanceMatrix = this.mesh.instanceMatrix;
    this.halo.renderOrder = -1; // antes que humo, haces y fantasmas translucidos: ellos lo tapan a el
    this.mesh.frustumCulled = this.halo.frustumCulled = false;
    for (let i = n - 1; i >= 0; i--) this.release(i);
    this.sync(grid);
  }

  /** Nodos que se ven y todavia se pueden comer. */
  get count(): number { return this.slot.size; }
  has(cell: number): boolean { return this.slot.has(cell); }

  /** Comido: deja de existir ya mismo, y lo que se dibuja vuela hacia la boca. */
  eat(cell: number): void {
    const i = this.slot.get(cell);
    if (i === undefined) return;
    this.slot.delete(cell);
    const { x, z } = this.at(cell);
    this.flying.push({ i, x, y: DOT_Y, z, t: 0 });
  }

  /** Iguala lo dibujado a la rejilla: quita lo que ya no esta y coloca lo que falta. */
  sync(grid: Uint8Array): void {
    for (const [cell, i] of this.slot) if (!grid[cell]) { this.slot.delete(cell); this.release(i); }
    for (let cell = 0; cell < grid.length; cell++) {
      if (!grid[cell] || this.slot.has(cell)) continue;
      // los que vuelan ya estan comidos: si hiciera falta su hueco, aterrizan antes
      const i = this.free.pop() ?? this.flying.shift()?.i;
      if (i === undefined) return;
      this.slot.set(cell, i);
      const { x, z } = this.at(cell);
      this.write(i, this.m.makeTranslation(x, DOT_Y, z));
    }
  }

  update(dt: number, mouthX: number, mouthY: number, mouthZ: number): void {
    if (!this.flying.length) return;
    this.flying = this.flying.filter((f) => {
      f.t += dt / FLY_TIME;
      if (f.t >= 1) { this.release(f.i); return false; }
      const k = f.t * f.t, s = 1 - 0.65 * k;
      this.m.makeScale(s, s, s).setPosition(f.x + (mouthX - f.x) * k, f.y + (mouthY - f.y) * k, f.z + (mouthZ - f.z) * k);
      this.write(f.i, this.m);
      return true;
    });
  }

  private at(cell: number): { x: number; z: number } {
    const cx = cell % this.maze.W;
    return this.maze.cellToWorld(cx, (cell - cx) / this.maze.W);
  }

  private release(i: number): void { this.write(i, this.zero); this.free.push(i); }

  private write(i: number, m: THREE.Matrix4): void {
    this.mesh.setMatrixAt(i, m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
