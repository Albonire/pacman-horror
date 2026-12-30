// Dentadura de Pac-Man: piezas irregulares, sucias en la raiz y gastadas en la punta. Cada fila es una sola geometria con
// color por vertice, asi que se dibuja de una vez.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { hash2, mix, smoothstep } from "../gfx/noise";

const SEG = 8, RINGS = 6;

export interface Tooth {
  w: number;
  h: number;
  /** 0 = pala gastada, 1 = colmillo. */
  sharp: number;
  seed: number;
  broken?: boolean;
  /** Base del diente, giro sobre su eje, vuelco lateral y vuelco hacia la cara (+z). */
  at: THREE.Vector3;
  yaw: number;
  roll: number;
  pitch: number;
}

const ramp = [
  { v: 0, c: new THREE.Color(0x3c0c08) }, // sangre seca en la encia
  { v: 0.2, c: new THREE.Color(0x7a5526) }, // sarro
  { v: 0.48, c: new THREE.Color(0xc4ac72) },
  { v: 1, c: new THREE.Color(0xe2d6b4) },
];
const DENTINE = new THREE.Color(0x4a3018);
const tmp = new THREE.Color();

function enamel(v: number): THREE.Color {
  let k = 1;
  while (k < ramp.length - 1 && v > ramp[k].v) k++;
  const a = ramp[k - 1], b = ramp[k];
  return tmp.copy(a.c).lerp(b.c, smoothstep(a.v, b.v, v));
}

/** Un diente con la base en el origen, creciendo hacia +y; la cara de fuera mira a -z. */
function toothGeometry(t: Tooth): THREE.BufferGeometry {
  const rnd = (k: number) => hash2(k, t.seed, 71);
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const tone = 0.62 + rnd(1) * 0.4, top = t.broken ? 0.42 + rnd(2) * 0.2 : 1, d = t.w * mix(0.7, 0.8, t.sharp);
  const bend = (0.1 + 0.14 * t.sharp) * t.h;
  const push = (x: number, y: number, z: number, c: THREE.Color, k: number) => { pos.push(x, y * t.h, z + bend * y * y); col.push(c.r * k, c.g * k, c.b * k); };
  for (let j = 0; j <= RINGS; j++) {
    const y = (j / RINGS) * top;
    const flat = 0.72 + 0.28 * Math.sin(Math.min(1, y / 0.7) * Math.PI * 0.5) - 0.24 * Math.pow(y, 9);
    const fang = 0.92 * Math.pow(1 - y, 0.62) + 0.05;
    const k = mix(flat, fang, t.sharp);
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
      const jag = t.broken && j === RINGS ? (rnd(20 + i) - 0.5) * 0.26 : 0;
      // manchas y vetas verticales, distintas en cada cara
      const stain = 1 - 0.34 * rnd(40 + i) * smoothstep(1, 0.2, y);
      push(Math.sign(cx) * Math.pow(Math.abs(cx), 0.62) * t.w * 0.5 * k, y + jag, Math.sign(cz) * Math.pow(Math.abs(cz), 0.62) * d * 0.5 * k * (1 - 0.35 * y * (1 - t.sharp)), enamel(y), tone * stain);
    }
  }
  for (let j = 0; j < RINGS; j++) for (let i = 0; i < SEG; i++) {
    const a = j * SEG + i, b = j * SEG + ((i + 1) % SEG);
    idx.push(a, a + SEG, b, b, a + SEG, b + SEG);
  }
  push(0, t.broken ? top - 0.12 : top + 0.02 + 0.03 * t.sharp, 0, t.broken ? DENTINE : enamel(1), t.broken ? 1 : tone);
  const last = RINGS * SEG, tip = (RINGS + 1) * SEG;
  for (let i = 0; i < SEG; i++) idx.push(last + i, tip, last + ((i + 1) % SEG));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Une los dientes en una pieza. `upper`: cuelgan hacia abajo. */
export function teethRow(list: readonly Tooth[], upper: boolean): THREE.BufferGeometry {
  const m = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, "YXZ");
  const one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion();
  const parts = list.map((t) => {
    const g = toothGeometry(t);
    // la fila de arriba es la de abajo girada media vuelta sobre su eje largo: la curva sigue mirando hacia dentro
    if (upper) g.rotateZ(Math.PI);
    e.set(upper ? -t.pitch : t.pitch, t.yaw, t.roll);
    return g.applyMatrix4(m.compose(t.at, q.setFromEuler(e), one));
  });
  const out = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return out;
}

export function toothMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0, emissive: 0x1a1608, emissiveIntensity: 0.3 });
}
