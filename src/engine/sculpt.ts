// Modelado por piezas: cada mueble es UNA malla. Se suman primitivas con su color y al final se funden, con el tono de cada
// pieza y la sombra de contacto en los vertices, y las UV en metros para que el desgaste de la textura no se estire.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { hash2, smoothstep } from "../gfx/noise";

export type V3 = readonly [number, number, number];
/** Color fijo o segun la posicion del vertice, en el espacio de la pieza. */
export type Tint = number | ((out: THREE.Color, x: number, y: number, z: number) => void);
/** Donde va una pieza (o un grupo): posicion, giro en radianes y escala. */
export interface Place { at?: V3; rot?: V3; scale?: V3 }

const AXES = [0, 1, 2] as const;
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), C = new THREE.Color();

function matrixOf(p: Place): THREE.Matrix4 {
  return new THREE.Matrix4().compose(P.set(...(p.at ?? [0, 0, 0])), Q.setFromEuler(E.set(...(p.rot ?? [0, 0, 0]))), S.set(...(p.scale ?? [1, 1, 1])));
}

/** Caja con los cantos biselados: el chaflan recoge la luz y la silueta deja de parecer un bloque. */
export function bevelBox(w: number, h: number, d: number, b: number): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2], pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const u = new THREE.Vector3(), v = new THREE.Vector3();
  const face = (pts: number[][], n: number[]) => {
    const o = pos.length / 3, l = Math.hypot(n[0], n[1], n[2]);
    for (const p of pts) { pos.push(p[0], p[1], p[2]); nor.push(n[0] / l, n[1] / l, n[2] / l); }
    u.set(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]);
    v.set(pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]);
    const out = u.cross(v).dot(v.set(n[0], n[1], n[2])) > 0;
    for (let k = 1; k < pts.length - 1; k++) idx.push(o, out ? o + k : o + k + 1, out ? o + k + 1 : o + k);
  };
  const pt = (a: number, sg: readonly number[]) => AXES.map((k) => sg[k] * (k === a ? half[k] : half[k] - b));
  const SG = [-1, 1];
  for (const a of AXES) for (const s of SG) {
    const c = (a + 1) % 3, e = (a + 2) % 3, sg = [0, 0, 0], n = [0, 0, 0];
    sg[a] = n[a] = s;
    face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { sg[c] = i; sg[e] = j; return pt(a, sg); }), n);
    if (b <= 0) continue;
    for (const i of SG) {
      const m = [0, 0, 0], g = [0, 0, 0];
      m[a] = g[a] = s; m[c] = g[c] = i;
      const at = (f: number, k: number) => { g[e] = k; return pt(f, g); };
      face([at(a, -1), at(a, 1), at(c, 1), at(c, -1)], m);
    }
  }
  if (b > 0) for (const x of SG) for (const y of SG) for (const z of SG) face(AXES.map((a) => pt(a, [x, y, z])), [x, y, z]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Redondea los codos de un camino de tramos rectos. */
export function elbows(path: readonly V3[], r: number): THREE.Vector3[] {
  const pts = path.map((p) => new THREE.Vector3(...p)), out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const c = pts[i], a = c.clone().add(pts[i - 1].clone().sub(c).setLength(r)), b = c.clone().add(pts[i + 1].clone().sub(c).setLength(r));
    for (let k = 0; k <= 4; k++) { const t = k / 4; out.push(a.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(c, 2 * t * (1 - t)).addScaledVector(b, t * t)); }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Suaviza un camino con pocos puntos de control. */
export function curve(path: readonly V3[], n: number): THREE.Vector3[] {
  return new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p))).getSpacedPoints(n);
}

/** Tubo a lo largo de `pts` con el radio que diga `radius(0..1)`. El marco se arrastra de un tramo al siguiente (no se retuerce). */
export function tube(pts: readonly THREE.Vector3[], radius: number | ((t: number) => number), seg = 7): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], n = pts.length - 1;
  const dir = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), v = new THREE.Vector3();
  let len = 0;
  for (let i = 0; i <= n; i++) {
    dir.subVectors(pts[Math.min(n, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    if (i === 0) side.set(0, 1, 0).cross(dir); else side.addScaledVector(dir, -side.dot(dir));
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0).addScaledVector(dir, -dir.x);
    side.normalize();
    up.crossVectors(dir, side);
    if (i > 0) len += pts[i].distanceTo(pts[i - 1]);
    const r = typeof radius === "number" ? radius : radius(i / n);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      v.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      pos.push(pts[i].x + v.x * r, pts[i].y + v.y * r, pts[i].z + v.z * r);
      nor.push(v.x, v.y, v.z);
      uv.push((k / seg) * Math.PI * 2 * Math.max(r, 0.02), len);
    }
  }
  const row = seg + 1;
  for (let i = 0; i < n; i++) for (let k = 0; k < seg; k++) { const a = i * row + k; idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Faldon de tela que cuelga de y = 0: pliegues que se abren hacia el bajo, irregular. Se ve por las dos caras. */
export function drape(w: number, h: number, seed: number): THREE.BufferGeometry {
  const nx = Math.max(6, Math.round(w * 34)), ny = 5, front = new THREE.PlaneGeometry(w, h, nx, ny), p = front.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), t = 0.5 - p.getY(i) / h, fold = Math.sin(x * 23 + seed) * 0.6 + Math.sin(x * 51 + seed * 2.3) * 0.4;
    p.setXYZ(i, x, -t * h * (1 + 0.1 * Math.sin(x * 9 + seed) + 0.05 * fold), fold * (0.004 + 0.02 * t));
  }
  front.computeVertexNormals();
  const back = front.clone(), nor = back.attributes.normal;
  back.setIndex(Array.from(back.index!.array).reverse());
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
  const out = mergeGeometries([front, back]);
  front.dispose(); back.dispose();
  return out;
}

export class Sculpt {
  private parts: THREE.BufferGeometry[] = [];
  private stack = [new THREE.Matrix4()];

  /** `ground`: oscurece lo que toca el suelo. `density`: teselas de textura por metro. */
  constructor(private readonly seed = 1, private readonly ground = true, private readonly density = 1) {}

  /** Todo lo que se anade dentro de `fn` se mueve junto. */
  group(p: Place, fn: () => void): this {
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(matrixOf(p)));
    fn();
    this.stack.pop();
    return this;
  }

  /** `uv`: teselas por unidad de las UV propias de la geometria; sin el, la textura se proyecta por caras en metros. */
  add(g: THREE.BufferGeometry, tint: Tint, p: Place = {}, uv?: readonly [number, number]): this {
    const pos = g.attributes.position, nor = g.attributes.normal, own = g.attributes.uv, n = pos.count, k = this.parts.length;
    const m = this.stack[this.stack.length - 1].clone().multiply(matrixOf(p));
    const col = new Float32Array(n * 3), tex = new Float32Array(n * 2);
    const tone = 0.93 + hash2(k, 1, this.seed) * 0.14, ou = hash2(k, 2, this.seed), ov = hash2(k, 3, this.seed);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (typeof tint === "number") C.set(tint); else tint(C.setRGB(1, 1, 1), x, y, z);
      const contact = this.ground ? 0.42 + 0.58 * smoothstep(-0.06, 0.42, P.set(x, y, z).applyMatrix4(m).y) : 1;
      C.multiplyScalar(tone * contact).toArray(col, i * 3);
      if (uv) { tex[i * 2] = ou + own.getX(i) * uv[0]; tex[i * 2 + 1] = ov + own.getY(i) * uv[1]; continue; }
      const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
      tex[i * 2] = ou + (ax > ay && ax > az ? z : x); tex[i * 2 + 1] = ov + (ay >= ax && ay >= az ? z : y);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", pos.clone());
    out.setAttribute("normal", nor.clone());
    out.setAttribute("uv", new THREE.BufferAttribute(tex, 2));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.setIndex(g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i));
    if (this.density !== 1) for (let i = 0; i < tex.length; i++) tex[i] *= this.density;
    out.applyMatrix4(m);
    this.parts.push(out);
    g.dispose();
    return this;
  }

  box(size: V3, tint: Tint, at: V3 = [0, 0, 0], bevel = 0, rot?: V3): this { return this.add(bevelBox(size[0], size[1], size[2], bevel), tint, { at, rot }); }

  /** Caja mullida: cojines, colchones, bolsas. */
  pad(size: V3, tint: Tint, at: V3 = [0, 0, 0], r = 0.03, rot?: V3): this { return this.add(new RoundedBoxGeometry(size[0], size[1], size[2], 2, r), tint, { at, rot }); }

  /** Figura plana, mirando a +z: senales y pegatinas. */
  flat(pts: readonly (readonly [number, number])[], tint: Tint, at: V3, rot?: V3): this {
    return this.add(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))), tint, { at, rot });
  }

  /** Triangulo de peligro electrico de lado `k`. */
  hazard(k: number, at: V3, rot?: V3): this {
    const tri = (r: number) => [90, 210, 330].map((a) => [Math.cos((a * Math.PI) / 180) * r, Math.sin((a * Math.PI) / 180) * r] as const), b = k * 0.62;
    return this.group({ at, rot }, () => {
      this.flat(tri(b), 0x100f0a, [0, 0, 0]).flat(tri(b * 0.8), 0xb08a14, [0, 0, 0.0015]);
      this.flat([[0.1, 0.5], [-0.2, -0.05], [0, -0.05], [-0.1, -0.36], [0.2, 0.1], [0, 0.1]].map(([x, y]) => [x * b, y * b] as const), 0x100f0a, [0, 0, 0.003]);
    });
  }

  /** Cilindro o cono de pie, centrado en `at`. */
  cyl(rTop: number, rBottom: number, h: number, tint: Tint, at: V3 = [0, 0, 0], rot?: V3, seg = 14): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg), tint, { at, rot }, [Math.PI * 2 * Math.max(rTop, rBottom), h]);
  }

  ball(r: number, tint: Tint, at: V3 = [0, 0, 0], scale?: V3, seg = 14): this {
    return this.add(new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)), tint, { at, scale }, [Math.PI * 2 * r, Math.PI * r]);
  }

  ring(r: number, thick: number, tint: Tint, at: V3 = [0, 0, 0], rot?: V3, seg = 24, arc = Math.PI * 2): this {
    return this.add(new THREE.TorusGeometry(r, thick, 7, seg, arc), tint, { at, rot }, [arc * r, Math.PI * 2 * thick]);
  }

  /** Pieza torneada: perfil [radio, altura] de abajo arriba. */
  lathe(profile: readonly (readonly [number, number])[], tint: Tint, p: Place = {}, seg = 20): this {
    const g = new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), seg), uv = g.attributes.uv, n = profile.length;
    // v es lo recorrido por el perfil: con la altura, un disco casi plano saldria estirado
    const run = [0];
    for (let i = 1; i < n; i++) run.push(run[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
    for (let i = 0; i < uv.count; i++) uv.setY(i, run[i % n]);
    return this.add(g, tint, p, [Math.PI * 2 * Math.max(...profile.map((q) => q[0])), 1]);
  }

  tube(pts: readonly THREE.Vector3[], radius: number | ((t: number) => number), tint: Tint, seg = 7): this { return this.add(tube(pts, radius, seg), tint, {}, [1, 1]); }

  get empty(): boolean { return this.parts.length === 0; }

  geometry(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return g;
  }

  mesh(mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
