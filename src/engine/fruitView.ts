// La fruta de cada nivel, como en el arcade pero echada a perder. Flota a la altura de los ojos y las que tienen cara te
// siguen con la mirada.

import * as THREE from "three";
import type { FruitKind } from "../config/campaign";
import { fbm3, mix, smoothstep, valueNoise } from "../gfx/noise";
import { eyeballTexture } from "../gfx/propTex";
import type { Kit } from "./kit";
import { haloMaterial } from "./materials";
import { curve, Sculpt, type Tint, type V3 } from "./sculpt";
import { type Tooth, teethRow, toothMaterial } from "./teeth";

const Y = 0.85, TAU = Math.PI * 2;
const tmp = new THREE.Color(), dir = new THREE.Vector3();

/** Manchas de tamano `size` (metros): por encima de 0.6 empieza lo podrido. */
const rot = (x: number, y: number, z: number, size: number, seed: number) => fbm3(x / size + 9, y / size + 9, z / size + 9, seed);
/** Piel arrugada: relieve pequeno sobre el radio. */
const pucker = (d: THREE.Vector3, k: number, seed: number) => 1 + k * (fbm3(d.x * 5 + 7, d.y * 5 + 7, d.z * 5 + 7, seed) - 0.5);
const MOLD = 0x868d74;

/** Esfera cuyo radio decide `shape` segun la direccion (normalizada): sirve de base a cualquier fruta. */
function blob(seg: number, shape: (d: THREE.Vector3) => number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.72)), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { dir.fromBufferAttribute(p, i).normalize(); const r = shape(dir); p.setXYZ(i, dir.x * r, dir.y * r, dir.z * r); }
  g.computeVertexNormals();
  return g;
}

/** La misma lamina vista tambien por detras. */
function twoSided(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.attributes.position.count, idx = Array.from(g.index!.array), out = new THREE.BufferGeometry();
  for (const k of ["position", "uv"]) { const a = g.attributes[k]; out.setAttribute(k, new THREE.Float32BufferAttribute([...a.array, ...a.array], a.itemSize)); }
  const back = idx.map((i) => i + n).reverse();
  out.setIndex([...idx, ...back]);
  out.computeVertexNormals();
  g.dispose();
  return out;
}

/** Hoja mustia: nace en el origen, crece hacia +z y se vence hacia abajo. */
function leaf(s: Sculpt, len: number, w: number, droop: number, at: V3, yaw: number, col: number): void {
  const g = new THREE.PlaneGeometry(1, 1, 4, 7), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = 0.5 - p.getY(i), x = p.getX(i), half = w * Math.pow(Math.sin(Math.PI * Math.min(0.98, t * 0.92 + 0.06)), 0.8);
    p.setXYZ(i, x * half, -droop * t * t + Math.abs(x) * half * 0.5 + 0.012 * Math.sin(t * 11 + x * 4), t * len);
  }
  s.add(twoSided(g), (o, x, _y, z) => { o.set(col).multiplyScalar(0.75 + 0.5 * valueNoise(z / len, x / w + 0.5, 6, 6, 3)); if (Math.abs(x) < w * 0.06) o.multiplyScalar(1.5); }, { at, rot: [0, yaw, 0] });
}

const teeth = (list: readonly Tooth[]): THREE.Mesh => new THREE.Mesh(teethRow(list, false), toothMaterial());

const FRUITS: Record<FruitKind, { halo: number; stares: boolean; make: (kit: Kit) => THREE.Object3D[] }> = {
  /** Un ojo recien arrancado, con el nervio colgando. */
  eye: {
    halo: 0x6fae5a, stares: true,
    make: (kit) => {
      const tex = eyeballTexture(), s = new Sculpt(5, false);
      // el polo de la esfera mira al frente y la cornea sobresale
      const ball = new THREE.Mesh(blob(40, (d) => 0.235 + 0.022 * Math.max(0, 1 - (Math.acos(Math.min(1, d.y)) / 0.56) ** 2)).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.2, roughness: 0.12 }));
      const raw: Tint = (o, x, y, z) => { o.set(0x6e1512).multiplyScalar(0.6 + 0.8 * valueNoise(z * 4, x * 9 + y * 7, 9, 9, 4)); };
      s.tube(curve([[0, 0, -0.2], [0.02, -0.05, -0.3], [-0.05, -0.17, -0.34], [0.01, -0.3, -0.31], [-0.03, -0.42, -0.35]], 26), (t) => mix(0.05, 0.012, Math.sqrt(t)) * (1 + 0.1 * Math.sin(t * 40)), raw, 9);
      for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU + 0.4, c = Math.cos(a), q = Math.sin(a); s.tube(curve([[c * 0.17, q * 0.17, -0.17], [c * 0.15, q * 0.15, -0.25], [c * 0.21, q * 0.18 - 0.04, -0.3 - (k % 3) * 0.03]], 10), (t) => mix(0.034, 0.004, t), raw, 6); }
      return [ball, s.mesh(kit.pulp)];
    },
  },

  /** Las pepitas son dientes. */
  strawberry: {
    halo: 0xc2402e, stares: false,
    make: (kit) => {
      const s = new Sculpt(6, false, 2), shape = (d: THREE.Vector3) => 0.2 * (1 - 0.1 * smoothstep(0.75, 1, d.y)) * (1 + 0.42 * smoothstep(-0.1, -1, d.y) - 0.18 * smoothstep(0.1, -0.75, d.y) * (1 - smoothstep(-0.75, -1, d.y)));
      s.add(blob(58, (d) => shape(d) * pucker(d, 0.07, 14)), (o, x, y, z) => {
        const n = rot(x, y, z, 0.13, 11);
        o.set(0x8f1114).lerp(tmp.set(0x2a0a08), smoothstep(0.56, 0.68, n)).lerp(tmp.set(MOLD), smoothstep(0.64, 0.7, rot(x, y, z, 0.16, 13)) * 0.85);
      }, {}, [1.25, 0.62]);
      for (let k = 0; k < 8; k++) leaf(s, 0.15 + (k % 3) * 0.025, 0.05, 0.1 + (k % 2) * 0.04, [0, 0.182, 0], (k / 8) * TAU, 0x3d4a1e);
      s.tube(curve([[0, 0.17, 0], [0.01, 0.23, 0.01], [0.05, 0.28, 0]], 8), 0.012, 0x3f3a1c, 6);
      const list: Tooth[] = [];
      for (let k = 0; k < 46; k++) {
        const y = 0.72 - (k / 46) * 1.62, a = k * 2.39996, h = Math.sqrt(Math.max(0, 1 - y * y));
        dir.set(Math.sin(a) * h, y, Math.cos(a) * h);
        list.push({ w: 0.031 + (k % 3) * 0.004, h: 0.038 + (k % 5) * 0.005, sharp: (k * 7) % 10 > 6 ? 0.9 : 0.15, seed: 300 + k, broken: k % 11 === 4, at: dir.clone().multiplyScalar(shape(dir) - 0.008), yaw: Math.atan2(dir.x, dir.z), roll: ((k % 5) - 2) * 0.09, pitch: Math.acos(y) });
      }
      return [s.mesh(kit.pulp), teeth(list)];
    },
  },

  /** Dos cerezas negras; de la que se ha abierto salen gusanos. */
  cherry: {
    halo: 0xb0283a, stares: false,
    make: (kit) => {
      const s = new Sculpt(7, false, 2), knot: V3 = [0.02, 0.27, 0];
      for (const [x, y, z, r, seed, split] of [[-0.125, -0.1, 0.02, 0.14, 21, 0], [0.13, -0.05, -0.02, 0.125, 25, 1]]) {
        s.group({ at: [x, y, z] }, () => {
          const gash = (d: THREE.Vector3) => (split ? smoothstep(0.17, 0.04, Math.abs(d.x + 0.1 * Math.sin(d.y * 9))) * smoothstep(-0.6, -0.2, d.y) * smoothstep(0.75, 0.35, d.y) * (d.z > 0 ? 1 : 0) : 0);
          s.add(blob(44, (d) => r * pucker(d, 0.13, seed) * (1 - 0.2 * smoothstep(0.86, 1, d.y) - 0.3 * gash(d))), (o, a, b, c) => {
            dir.set(a, b, c).normalize();
            o.set(0x560812).lerp(tmp.set(0x140406), smoothstep(0.5, 0.66, rot(a, b, c, 0.11, seed + 1))).lerp(tmp.set(MOLD), smoothstep(0.6, 0.67, rot(a, b, c, 0.1, seed + 2)) * 0.85).lerp(tmp.set(0x8e3a1c), gash(dir));
          }, {}, [0.9, 0.45]);
          if (split) for (let k = 0; k < 6; k++) {
            const by = -0.05 + k * 0.026, q = k % 2 ? 1 : -1;
            s.tube(curve([[q * 0.008, by, 0.075], [q * 0.012, by + 0.012, 0.12], [q * 0.034, by + 0.004, 0.142], [q * 0.05, by + 0.02, 0.138]], 9), (t) => 0.0085 * Math.sqrt(Math.max(0.05, Math.sin(Math.PI * Math.min(0.97, t + 0.05)))), (o, _x, _y, c) => { o.set(0xc9bd94).multiplyScalar(0.8 + 0.3 * Math.sin(c * 420)); }, 7);
          }
        });
        s.tube(curve([[x, y + r * 0.8, z], [x * 0.9, y + r + 0.08, z], [x * 0.35, 0.2, 0], knot], 14), (t) => 0.0065 + 0.004 * Math.pow(t, 6), 0x4a4420, 6);
      }
      s.ball(0.018, 0x3c3518, knot, [1.4, 0.8, 1], 8);
      leaf(s, 0.2, 0.09, 0.09, knot, 1.9, 0x4d4f22);
      return [s.mesh(kit.pulp)];
    },
  },

  /** Mordida, parda por dentro y con inquilino. */
  apple: {
    halo: 0xb23a26, stares: false,
    make: (kit) => {
      const s = new Sculpt(8, false, 2), R = 0.225, BITES = [[0.12, 0.09, 0.2, 0.085], [0.17, 0.0, 0.17, 0.085], [0.13, -0.085, 0.18, 0.075]] as const;
      const skin = (d: THREE.Vector3) => R * (1 - 0.34 * smoothstep(0.72, 1, d.y) - 0.2 * smoothstep(-0.8, -1, d.y) - 0.1 * smoothstep(0.1, -0.9, d.y) + 0.02 * Math.cos(Math.atan2(d.x, d.z) * 5) * smoothstep(0.3, -0.8, d.y));
      // donde hubo un mordisco, el rayo desde el centro se queda en la cara de dentro de la esfera del bocado
      const bitten = (d: THREE.Vector3) => { let t = skin(d); for (const [x, y, z, r] of BITES) { const b = d.x * x + d.y * y + d.z * z, q = b * b - (x * x + y * y + z * z - r * r); if (b > 0 && q > 0 && b - Math.sqrt(q) < t) t = b - Math.sqrt(q); } return t; };
      s.add(blob(64, bitten), (o, x, y, z) => {
        const n = rot(x, y, z, 0.15, 31), l = Math.hypot(x, y, z), inside = skin(dir.set(x, y, z).divideScalar(l)) - l;
        // la carne se oxida desde el borde
        if (inside > 0.004) { o.set(0xa87c3a).lerp(tmp.set(0x3a1d0c), Math.max(smoothstep(0.45, 0.7, rot(x, y, z, 0.05, 32)) * 0.8, smoothstep(0.022, 0.006, inside) * 0.7)); return; }
        o.set(0x8a1710).lerp(tmp.set(0x74621e), smoothstep(0.35, 0.95, y / R) * 0.75).lerp(tmp.set(0x24100a), smoothstep(0.56, 0.63, n)).lerp(tmp.set(MOLD), smoothstep(0.67, 0.73, n) * 0.85);
      }, {}, [1.4, 0.7]);
      s.tube(curve([[0, 0.14, 0], [0.005, 0.2, 0.005], [0.03, 0.27, 0]], 8), (t) => 0.009 + 0.006 * t * t, 0x35240f, 6);
      leaf(s, 0.15, 0.075, 0.07, [0.012, 0.215, 0], -1.9, 0x4b4a1f);
      s.tube(curve([[0.1, 0.01, 0.1], [0.15, 0.03, 0.17], [0.19, 0.085, 0.2], [0.17, 0.13, 0.235], [0.12, 0.125, 0.25]], 26), (t) => 0.0145 * (1 + 0.14 * Math.sin(t * 62)) * (t > 0.97 ? 0.5 : 1), (o, _x, y) => { o.set(0xbfae7c).multiplyScalar(0.85 + 0.2 * Math.sin(y * 260)); }, 8);
      return [s.mesh(kit.pulp)];
    },
  },

  /** Se ha rajado por donde tendria la boca. */
  melon: {
    halo: 0x9a9c46, stares: true,
    make: (kit) => {
      const s = new Sculpt(9, false, 2), R = 0.25;
      // la raja: una sonrisa torcida; `open` vale 1 dentro
      const line = (lon: number) => -0.2 + 0.36 * lon * lon + 0.05 * lon, gape = (lon: number) => 0.21 * Math.sqrt(Math.max(0, 1 - (lon / 0.85) ** 2));
      const open = (d: THREE.Vector3) => { const lon = Math.atan2(d.x, d.z), h = gape(lon); return h > 0.01 ? smoothstep(h, h * 0.72, Math.abs(Math.asin(d.y) - line(lon))) : 0; };
      const skin = (d: THREE.Vector3) => R * (1 - 0.045 * Math.pow(Math.abs(Math.sin(Math.atan2(d.x, d.z) * 5)), 5) * (1 - Math.abs(d.y) ** 3) - 0.12 * smoothstep(0.9, 1, Math.abs(d.y)));
      s.add(blob(92, (d) => skin(d) * (1 - 0.36 * open(d))), (o, x, y, z) => {
        const n = rot(x, y, z, 0.17, 41), net = Math.abs(fbm3(x * 26 + 9, y * 26 + 9, z * 26 + 9, 42) - 0.5);
        o.set(0x55622a).lerp(tmp.set(0xb8b084), smoothstep(0.07, 0.03, net) * 0.8).lerp(tmp.set(0x2a1a0c), smoothstep(0.57, 0.64, n) * 0.9).lerp(tmp.set(MOLD), smoothstep(0.66, 0.72, n) * 0.85);
        const q = open(dir.set(x, y, z).normalize());
        if (q > 0) o.lerp(tmp.set(0x7a1408).multiplyScalar(0.4 + 1.1 * rot(x, y, z, 0.03, 44)), q);
      }, {}, [1.57, 0.78]);
      s.tube(curve([[0, 0.2, 0], [0.01, 0.25, 0], [0.045, 0.285, 0.01]], 7), (t) => 0.02 - 0.006 * t, 0x5b5430, 7);
      const list: Tooth[] = [];
      for (const up of [1, -1]) for (let k = 0; k < 11; k++) {
        const lon = (k / 10 - 0.5) * 1.34 + (up > 0 ? 0 : 0.05), h = gape(lon), lat = line(lon) + up * h * 0.9, c = Math.cos(lat), at = new THREE.Vector3(Math.sin(lon) * c, Math.sin(lat), Math.cos(lon) * c).multiplyScalar(R * 0.93);
        if (h < 0.06) continue;
        list.push({ w: 0.03, h: h * R * (0.62 + ((k * 5) % 7) * 0.05), sharp: (k + (up > 0 ? 0 : 1)) % 3 ? 0.35 : 0.95, seed: 400 + k * up, broken: (k * 3 + up) % 10 === 2, at, yaw: up > 0 ? lon + Math.PI : lon, roll: ((k % 4) - 1.5) * 0.1, pitch: up > 0 ? Math.PI - 0.12 : 0.12 });
      }
      return [s.mesh(kit.pulp), teeth(list)];
    },
  },

  /** La llave del arcade. El ojo es una cara que ya conoces. */
  key: {
    halo: 0xd8a83a, stares: false,
    make: (kit) => {
      const s = new Sculpt(10, false, 2), brass = 0xb98f35, r = 0.11, half = 0.62, cy = 0.19;
      const metal: Tint = (o, _x, y) => { o.set(brass).lerp(tmp.set(0x5c0f08), smoothstep(0.02, -0.2, y) * 0.8); };
      const bow = Array.from({ length: 31 }, (_, k) => { const a = half + (k / 30) * (TAU - half * 2); return new THREE.Vector3(Math.cos(a) * r, cy + Math.sin(a) * r, 0); });
      s.tube([...bow, new THREE.Vector3(-0.012, cy, 0), bow[0], bow[1]], 0.017, brass, 9).ball(0.021, brass, [0.012, cy + 0.056, 0], undefined, 10);
      s.cyl(0.017, 0.017, 0.34, metal, [0, -0.09, 0], undefined, 12).cyl(0.026, 0.026, 0.02, metal, [0, 0.075, 0], undefined, 12).cyl(0.023, 0.023, 0.014, metal, [0, 0.045, 0], undefined, 12).ball(0.02, metal, [0, -0.262, 0], undefined, 10);
      s.box([0.1, 0.024, 0.02], metal, [0.06, -0.235, 0], 0.004).box([0.07, 0.022, 0.02], metal, [0.045, -0.192, 0], 0.004).box([0.022, 0.07, 0.02], metal, [0.1, -0.212, 0], 0.004).box([0.05, 0.02, 0.02], metal, [0.035, -0.15, 0], 0.004);
      return [s.mesh(kit.worn)];
    },
  },
};

export class FruitView {
  readonly group = new THREE.Group();
  private readonly model = new THREE.Group();
  private readonly halo: THREE.Sprite;
  private readonly stares: boolean;
  private t = 0;

  constructor(kind: FruitKind, kit: Kit) {
    const f = FRUITS[kind];
    this.stares = f.stares;
    this.model.add(...f.make(kit));
    this.halo = new THREE.Sprite(haloMaterial(f.halo, 0.26));
    this.halo.scale.setScalar(1.15);
    this.group.add(this.halo, this.model);
    this.group.visible = false;
  }

  show(x: number, z: number): void { this.group.position.set(x, Y, z); this.group.visible = true; this.t = 0; }
  hide(): void { this.group.visible = false; }

  update(dt: number, px: number, pz: number, timeLeft: number): void {
    if (!this.group.visible) return;
    const t = (this.t += dt), g = this.group.position;
    g.y = Y + Math.sin(t * 2.2) * 0.06;
    this.model.scale.setScalar(smoothstep(0, 0.35, t));
    this.model.rotation.set(0.08 * Math.sin(t * 1.3), this.stares ? Math.atan2(px - g.x, pz - g.z) + 0.05 * Math.sin(t * 7) * smoothstep(0.7, 1, Math.sin(t * 0.9)) : t * 0.9, 0.06 * Math.sin(t * 1.7));
    // a punto de desvanecerse, parpadea
    this.model.visible = this.halo.visible = timeLeft > 3 || Math.sin(t * 15) < 0.45;
  }
}
