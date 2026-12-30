// Vistas de los elementos interactivos: pilas recogibles, cajas de fusibles, cintas y sitios donde esconderse.

import * as THREE from "three";
import { CELL, WALL_H } from "../config/constants";
import { batteryTexture } from "../gfx/propTex";
import type { AABB } from "../sim/collision";
import type { HideSpotKind } from "../sim/layout";
import type { Simulation } from "../sim/simulation";
import { BLACK, DARK, IRON, type Kit, PAPER, pick, RED, STEEL } from "./kit";
import type { LightField } from "./lightField";
import { haloMaterial } from "./materials";
import { curve, drape, elbows, Sculpt } from "./sculpt";

/** Chapa pintada por fuera y a oscuras por dentro: `k` dice hacia donde queda el exterior. */
const shell = (paint: number, axis: "x" | "y" | "z", k: number) => (o: THREE.Color, x: number, y: number, z: number): void => {
  o.set((axis === "x" ? x : axis === "y" ? y : z) * k > 0 ? paint : DARK);
};

/** Cuerpo de un escondite, de espaldas a la pared, con el origen en el suelo. Los huecos por los que se mira van a la altura de los ojos de cada uno. */
const HIDES: Record<HideSpotKind, (kit: Kit) => { parts: THREE.Mesh[]; w: number; d: number }> = {
  /** Taquilla alta: se mira entre las lamas de la puerta. */
  locker: ({ rng, worn }) => {
    const s = new Sculpt(rng() * 999), w = 0.95, d = 0.6, ht = 2.1, t = 0.03, paint = pick(rng, [0x5c6955, 0x4f6068, 0x74694a]);
    s.box([w, ht, t], DARK, [0, ht / 2, -d / 2 + t / 2]).box([w, t, d], DARK, [0, t / 2, 0]).box([w + 0.02, 0.045, d + 0.03], shell(paint, "y", 1), [0, ht, 0.005], 0.008);
    for (const q of [-1, 1]) s.box([t, ht, d], shell(paint, "x", q), [q * (w / 2 - t / 2), ht / 2, 0]);
    s.cyl(0.011, 0.011, w - 0.08, STEEL, [0, ht - 0.25, -0.05], [0, 0, Math.PI / 2], 8);
    const dz = d / 2 + 0.02, dw = w - 0.04, lo = 0.4, hi = 1.36, front = shell(paint, "z", 1), top = ht - 0.04;
    s.box([dw, lo, 0.04], front, [0, lo / 2, dz], 0.005).box([dw, top - hi, 0.04], front, [0, (hi + top) / 2, dz], 0.005);
    for (const q of [-1, 1]) s.box([0.05, hi - lo, 0.04], front, [q * (dw / 2 - 0.025), (lo + hi) / 2, dz]);
    const n = 10, step = (hi - lo) / n;
    for (let i = 0; i < n; i++) s.box([dw - 0.1, 0.034, 0.015], front, [0, lo + step * (i + 0.5), dz + 0.005], 0, [-0.38, 0, 0]);
    // por fuera: respiraderos, chapa con el numero, bisagras, tirador y un candado que alguien dejo abierto
    for (let i = 0; i < 4; i++) s.box([0.34, 0.012, 0.004], BLACK, [0, 1.86 + i * 0.036, dz + 0.0205]);
    s.box([0.13, 0.06, 0.006], STEEL, [0, 1.7, dz + 0.022], 0.002).box([0.1, 0.036, 0.002], PAPER, [0, 1.7, dz + 0.026]);
    for (let i = 0; i < 3; i++) if (rng() < 0.8) s.box([0.014, 0.024, 0.002], BLACK, [-0.024 + i * 0.024, 1.7, dz + 0.0275]);
    for (const y of [0.22, 1.0, 1.8]) s.cyl(0.014, 0.014, 0.09, IRON, [-dw / 2 + 0.004, y, dz + 0.02], undefined, 8);
    s.box([0.045, 0.2, 0.012], IRON, [dw / 2 - 0.026, 0.88, dz + 0.026], 0.004).box([0.02, 0.11, 0.022], STEEL, [dw / 2 - 0.026, 0.9, dz + 0.045], 0.006);
    s.box([0.05, 0.045, 0.022], 0x8a7436, [dw / 2 - 0.02, 0.715, dz + 0.045], 0.006, [0, 0, 0.35]).ring(0.018, 0.0045, STEEL, [dw / 2 - 0.036, 0.755, dz + 0.045], [0, 0, 0.5], 12, 4.4);
    return { parts: [s.mesh(worn)], w, d };
  },

  /** Conducto a ras de suelo: se mira por la rejilla. */
  vent: ({ rng, worn }) => {
    const s = new Sculpt(rng() * 999), w = 1.04, d = 0.58, ht = 0.72, t = 0.035, paint = 0x7b807a;
    s.box([w, ht, t], DARK, [0, ht / 2, -d / 2 + t / 2]).box([w, t, d], shell(paint, "y", 1), [0, ht - t / 2, 0]).box([w, t, d], DARK, [0, t / 2, 0]);
    for (const q of [-1, 1]) s.box([t, ht, d], shell(paint, "x", q), [q * (w / 2 - t / 2), ht / 2, 0]);
    for (const z of [-0.16, 0.06]) s.box([w + 0.03, 0.02, 0.035], paint, [0, ht + 0.004, z], 0.006); // costillas del conducto
    const dz = d / 2 + 0.015, dw = w - 0.04, lo = 0.11, hi = 0.59, front = shell(0x8b9089, "z", 1);
    s.box([dw, lo, 0.04], front, [0, lo / 2, dz], 0.006).box([dw, ht - hi, 0.04], front, [0, (hi + ht) / 2, dz], 0.006);
    for (const q of [-1, 1]) {
      s.box([0.06, hi - lo, 0.04], front, [q * (dw / 2 - 0.03), (lo + hi) / 2, dz]);
      for (const y of [0.055, 0.35, 0.655]) s.cyl(0.014, 0.014, 0.012, STEEL, [q * (dw / 2 - 0.03), y, dz + 0.024], [Math.PI / 2, 0, 0], 6);
    }
    const n = 6, step = (hi - lo) / n;
    for (let i = 0; i < n; i++) s.box([dw - 0.12, 0.022, 0.018], front, [0, lo + step * (i + 0.5), dz], 0, [-0.22, 0, 0]);
    s.tube(curve([[-0.2, 0.655, dz + 0.02], [-0.21, 0.66, dz + 0.06], [0.2, 0.66, dz + 0.06], [0.2, 0.655, dz + 0.02]], 14), 0.008, IRON, 6);
    s.hazard(0.075, [0.36, 0.652, dz + 0.0215]);
    return { parts: [s.mesh(worn)], w, d };
  },

  /** Mesa pesada con faldones: se mira por debajo del delantero. */
  table: ({ rng, worn, soft }) => {
    const s = new Sculpt(rng() * 999), c = new Sculpt(rng() * 999), w = 1.32, d = 0.74, ht = 0.96, topT = 0.055, leg = 0.065, wood = pick(rng, [0x5e4128, 0x4c3a2c]), cloth = pick(rng, [0x4a1f1a, 0x3c3a30, 0x2c3a34]);
    s.box([w, topT, d], wood, [0, ht - topT / 2, 0], 0.012).box([w - 0.1, 0.07, 0.02], wood, [0, ht - topT - 0.035, d / 2 - 0.06]).box([w - 0.08, ht - topT, 0.03], DARK, [0, (ht - topT) / 2, -d / 2 + 0.02]);
    const lx = w / 2 - leg / 2 - 0.03, lz = d / 2 - leg / 2 - 0.03;
    for (const x of [-lx, lx]) {
      for (const z of [-lz, lz]) s.box([leg, ht - topT, leg], IRON, [x, (ht - topT) / 2, z], 0.008).box([leg + 0.03, 0.03, leg + 0.03], BLACK, [x, 0.015, z], 0.006);
      s.box([0.04, 0.04, d - 0.12], IRON, [x, 0.18, 0], 0.006);
    }
    c.add(drape(w - 0.02, 0.24, rng() * 9), cloth, { at: [0, ht + 0.002, d / 2 + 0.014] });
    for (const q of [-1, 1]) c.add(drape(d - 0.03, 0.36, rng() * 9), cloth, { at: [q * (w / 2 + 0.012), ht + 0.002, 0], rot: [0, (q * Math.PI) / 2, 0] });
    c.box([w + 0.03, 0.006, d + 0.03], cloth, [0, ht + 0.002, 0]);
    // encima: libros, papeles y un flexo caido
    for (let k = 0; k < 4; k++) c.box([0.26 - k * 0.02, 0.035, 0.19], [0x5a2018, 0x23382f, 0x6b5a34, PAPER][k], [-0.4, ht + 0.024 + k * 0.036, -0.08], 0.004, [0, (rng() - 0.5) * 0.7, 0]);
    for (let k = 0; k < 3; k++) c.box([0.21, 0.002, 0.29], PAPER, [0.02 + k * 0.05, ht + 0.008 + k * 0.002, 0.13], 0, [0, (rng() - 0.5) * 1.4, 0]);
    s.group({ at: [0.38, ht + 0.005, -0.06], rot: [0, 0.6, 0] }, () => {
      s.cyl(0.075, 0.085, 0.025, RED, [0, 0.013, 0], undefined, 16).tube(elbows([[0, 0.02, 0], [0.03, 0.2, 0], [0.2, 0.27, 0.04]], 0.04), 0.009, STEEL, 6);
      s.group({ at: [0.23, 0.235, 0.05], rot: [0.35, 0, 0.7] }, () => s.lathe([[0.085, -0.09], [0.08, -0.085], [0.045, -0.01], [0.025, 0.03], [0.001, 0.035]], RED, {}, 16));
    });
    return { parts: [s.mesh(worn), c.mesh(soft)], w, d };
  },
};

interface FuseBox { lamp: THREE.MeshBasicMaterial; lever: THREE.Object3D; zone: number; x: number; z: number }

export class InteractViews {
  readonly group = new THREE.Group();
  private batteries: THREE.Group[] = [];
  private boxes: FuseBox[] = [];
  private tapes: { group: THREE.Group; led: THREE.MeshBasicMaterial; reels: THREE.Mesh[] }[] = [];
  private readonly batteryGlow = new THREE.Color(0x6dff5a);
  private readonly tapeGlow = new THREE.Color(0xff5a3a);
  private readonly tmp = new THREE.Color();

  constructor(private sim: Simulation, kit: Kit) {
    this.buildBatteries(sim, kit);
    this.buildFuseBoxes(sim, kit);
    this.buildHides(sim, kit);
    this.buildTapes(sim, kit);
  }

  private buildBatteries(sim: Simulation, kit: Kit): void {
    if (!sim.batteries.length) return;
    const tex = batteryTexture(), skin = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.glow, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.42 }), halo = haloMaterial(0x7dff6a, 0.16);
    const tube = new THREE.CylinderGeometry(0.09, 0.09, 0.25, 22, 1, true), caps = new Sculpt(3, false);
    caps.lathe([[0.088, 0.114], [0.094, 0.12], [0.094, 0.132], [0.083, 0.142], [0.07, 0.137], [0.001, 0.137]], 0xb9b6a4, {}, 22);
    caps.lathe([[0.001, -0.137], [0.07, -0.137], [0.083, -0.142], [0.094, -0.132], [0.094, -0.12], [0.088, -0.114]], 0xb9b6a4, {}, 22);
    caps.cyl(0.03, 0.036, 0.03, 0xc8c4b0, [0, 0.15, 0], undefined, 14);
    const ends = caps.geometry();
    for (const b of sim.batteries) {
      const g = new THREE.Group(), glow = new THREE.Sprite(halo), body = new THREE.Mesh(tube, skin), metal = new THREE.Mesh(ends, kit.plastic);
      glow.scale.setScalar(0.95);
      body.castShadow = metal.castShadow = true;
      g.add(body, metal, glow);
      g.position.set(b.x, 0.7, b.z);
      this.group.add(g);
      this.batteries.push(g);
    }
  }

  /** Cuadro electrico abierto: fusibles, cables sueltos y una palanca que sube cuando la zona tiene luz. */
  private buildFuseBoxes(sim: Simulation, kit: Kit): void {
    const { rng } = kit;
    for (const sw of sim.switches) {
      const s = new Sculpt(rng() * 999, false), g = new THREE.Group(), w = 0.5, h = 0.7, y = 1.35, dep = 0.15, paint = pick(rng, [0x6a7064, 0x5b6468]);
      s.box([w, h, 0.012], DARK, [0, y, 0.01]);
      for (const q of [-1, 1]) s.box([0.018, h, dep], shell(paint, "x", q), [q * (w / 2 - 0.009), y, dep / 2]).box([w, 0.018, dep], shell(paint, "y", q), [0, y + q * (h / 2 - 0.009), dep / 2]);
      // puerta abierta del todo, con el esquema pegado por dentro
      s.group({ at: [-w / 2, y, dep], rot: [0, -0.1, 0] }, () => {
        s.box([w - 0.01, h - 0.01, 0.014], paint, [-w / 2, 0, 0], 0.004).box([0.2, 0.25, 0.002], PAPER, [-w / 2 - 0.06, -0.12, 0.009], 0, [0, 0, 0.05]);
        for (let k = 0; k < 6; k++) s.box([0.15 - (k % 3) * 0.03, 0.005, 0.001], BLACK, [-w / 2 - 0.065 + (k % 3) * 0.012, -0.035 - k * 0.032, 0.0108], 0, [0, 0, 0.05]);
        s.hazard(0.17, [-w / 2 + 0.02, 0.19, 0.0085]);
        for (const q of [-1, 1]) s.cyl(0.012, 0.012, 0.08, IRON, [0, q * 0.24, 0], undefined, 8);
      });
      // dos filas de fusibles de ceramica sobre su pletina, algunos fundidos
      for (const [r, by] of [[0, y + 0.13], [1, y - 0.02]] as const) {
        s.box([0.4, 0.014, 0.012], 0x8a5a2c, [0, by + 0.048, 0.028]).box([0.4, 0.014, 0.012], 0x8a5a2c, [0, by - 0.048, 0.028]);
        for (let k = 0; k < 5; k++) {
          if (r === 1 && k === 2 + Math.floor(rng() * 3)) continue;
          const x = -0.16 + k * 0.08, burnt = rng() < 0.3;
          s.cyl(0.019, 0.019, 0.07, burnt ? 0x2a241c : 0xb9b09a, [x, by, 0.046], undefined, 10);
          for (const q of [-1, 1]) s.cyl(0.021, 0.021, 0.016, 0x9a7a3c, [x, by + q * 0.04, 0.046], undefined, 10);
        }
      }
      // cables: unos vuelven a la caja, otro cuelga cortado
      const wires = [0x7a1a14, 0x1c3a6a, 0x14140f, 0x8a7a1c];
      for (let k = 0; k < 4; k++) { const x = -0.17 + k * 0.045; s.tube(curve([[x, y - 0.07, 0.03], [x + 0.02, y - 0.17, 0.07 + rng() * 0.03], [x - 0.02 + rng() * 0.05, y - 0.27, 0.05], [x, y - 0.34, 0.03]], 10), 0.006, wires[k], 5); }
      s.tube(curve([[-0.14, y - 0.3, 0.05], [-0.13, y - 0.35, 0.16], [-0.1, y - 0.5, 0.17], [-0.16, y - 0.62, 0.15]], 12), 0.007, 0x7a1a14, 5).tube(curve([[-0.16, y - 0.62, 0.15], [-0.165, y - 0.635, 0.147]], 2), 0.0035, 0xb87a3c, 4);
      // tubo que sube al techo
      s.tube(elbows([[0.12, y + h / 2, 0.07], [0.12, y + 0.6, 0.07], [0.12, WALL_H, 0.07]], 0.05), 0.024, 0x77786f, 9).cyl(0.034, 0.034, 0.03, IRON, [0.12, y + h / 2 + 0.012, 0.07], undefined, 10);
      for (const cy of [2.15, 2.95]) s.box([0.09, 0.024, 0.1], IRON, [0.12, cy, 0.05], 0.004);
      // hueco de la palanca, con su recorrido marcado
      s.box([0.1, 0.24, 0.02], IRON, [0.13, y - 0.21, 0.1], 0.005).box([0.028, 0.19, 0.004], BLACK, [0.13, y - 0.21, 0.111]);
      g.add(s.mesh(kit.worn));

      const l = new Sculpt(rng() * 999, false), lever = new THREE.Group();
      l.box([0.02, 0.022, 0.12], STEEL, [0, 0, 0.06], 0.004).cyl(0.017, 0.02, 0.09, RED, [0, 0, 0.16], [Math.PI / 2, 0, 0], 10).ball(0.021, RED, [0, 0, 0.205], undefined, 8);
      lever.add(l.mesh(kit.plastic));
      lever.position.set(0.13, y - 0.21, 0.1);
      const mat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }), lamp = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 8), mat);
      lamp.position.set(0, y + 0.27, 0.05);
      g.add(lever, lamp);
      g.position.set(sw.x + (sw.wall[0] * CELL) / 2, 0, sw.z + (sw.wall[1] * CELL) / 2);
      g.rotation.y = Math.atan2(-sw.wall[0], -sw.wall[1]);
      this.group.add(g);
      this.boxes.push({ lamp: mat, lever, zone: sw.zone, x: sw.x + sw.wall[0] * 0.6, z: sw.z + sw.wall[1] * 0.6 });
    }
  }

  private buildHides(sim: Simulation, kit: Kit): void {
    for (const h of sim.hideSpots) {
      const { parts, w, d } = HIDES[h.kind ?? "locker"](kit), g = new THREE.Group();
      g.add(...parts);
      const px = h.x + h.wall[0] * (CELL / 2 - d / 2 - 0.02), pz = h.z + h.wall[1] * (CELL / 2 - d / 2 - 0.02);
      g.position.set(px, 0, pz);
      g.rotation.y = Math.atan2(-h.wall[0], -h.wall[1]);
      this.group.add(g);
      // colision solo del cuerpo, pegado a la pared
      const alongX = h.wall[1] !== 0;
      const hx = (alongX ? w : d) / 2, hz = (alongX ? d : w) / 2;
      const box: AABB = { minX: px - hx, maxX: px + hx, minZ: pz - hz, maxZ: pz + hz };
      sim.colliders.push(box);
    }
  }

  /** Grabadoras de casete en el suelo, contra la pared: ventanilla con carretes y un piloto rojo que parpadea. */
  private buildTapes(sim: Simulation, kit: Kit): void {
    if (!sim.tapes.length) return;
    const s = new Sculpt(11, false), body = 0x35322d;
    s.box([0.46, 0.12, 0.3], body, [0, 0.066, 0], 0.014).box([0.42, 0.01, 0.26], 0x8c8470, [0, 0.128, 0], 0.003).box([0.25, 0.008, 0.125], 0x0b0a09, [-0.055, 0.135, -0.045], 0.003);
    for (let k = 0; k < 5; k++) s.box([0.045, 0.026, 0.04], k === 0 ? RED : 0x1c1a17, [-0.155 + k * 0.05, 0.14, 0.09], 0.005);
    for (let k = 0; k < 6; k++) s.box([0.075, 0.004, 0.006], BLACK, [0.145, 0.134, -0.09 + k * 0.016]);
    for (const x of [-0.21, 0.21]) s.cyl(0.014, 0.014, 0.02, STEEL, [x * 1.12, 0.09, -0.08], [0, 0, Math.PI / 2], 8);
    s.tube(elbows([[-0.24, 0.09, -0.08], [-0.24, 0.13, -0.2], [0.24, 0.13, -0.2], [0.24, 0.09, -0.08]], 0.03), 0.009, IRON, 6);
    // el cable se pierde bajo el zocalo
    s.tube(curve([[0.23, 0.04, -0.05], [0.3, 0.012, -0.02], [0.33, 0.01, -0.14], [0.26, 0.01, -0.26]], 12), 0.006, BLACK, 5);
    const r = new Sculpt(12, false);
    r.ring(0.03, 0.0055, 0xd9ceb0, [0, 0, 0], [Math.PI / 2, 0, 0], 18).cyl(0.011, 0.011, 0.01, 0xd9ceb0, [0, 0, 0], undefined, 8);
    for (let k = 0; k < 3; k++) r.group({ rot: [0, (k / 3) * Math.PI * 2, 0] }, () => r.box([0.007, 0.008, 0.026], 0xd9ceb0, [0, 0, 0.017]));
    const shellGeo = s.geometry(), reelGeo = r.geometry(), ledGeo = new THREE.SphereGeometry(0.015, 10, 8), halo = haloMaterial(0xff5a3a, 0.4);
    for (const t of sim.tapes) {
      const g = new THREE.Group(), led = new THREE.MeshBasicMaterial({ color: 0xff3a20, toneMapped: false });
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); g.add(mesh); return mesh; };
      add(shellGeo, kit.plastic, 0, 0, 0).castShadow = true;
      const reels = [-0.115, 0.005].map((x) => add(reelGeo, kit.plastic, x, 0.143, -0.045));
      add(ledGeo, led, 0.15, 0.137, 0.09);
      const h = new THREE.Sprite(halo); h.scale.setScalar(0.42); h.position.set(0.15, 0.16, 0.09); g.add(h);
      const w = sim.maze.cellToWorld(t.cell[0], t.cell[1]);
      g.position.set(t.x, 0, t.z);
      g.rotation.y = Math.atan2(w.x - t.x, w.z - t.z) + 0.35 * Math.sin(t.cell[0] * 7 + t.cell[1] * 3);
      g.visible = !t.taken;
      this.group.add(g);
      this.tapes.push({ group: g, led, reels });
    }
  }

  update(time: number, dt: number, zoneLit: readonly number[], field: LightField): void {
    this.sim.batteries.forEach((b, i) => {
      const g = this.batteries[i];
      g.visible = !b.taken;
      if (!b.taken) field.add(b.x, b.z, this.batteryGlow, 0.11 + 0.02 * Math.sin(time * 1.8 + i));
      g.position.y = 0.7 + Math.sin(time * 1.8 + i) * 0.06;
      g.rotation.y = time * 0.9 + i;
      g.rotation.z = 0.2 + Math.sin(time * 1.1 + i * 2) * 0.12;
    });
    this.sim.tapes.forEach((t, i) => {
      const v = this.tapes[i];
      v.group.visible = !t.taken;
      if (t.taken) return;
      const blink = Math.sin(time * 2.4 + i * 2) > 0.1 ? 1 : 0.16;
      v.led.color.setHex(0xff3a20).multiplyScalar(0.4 + 2 * blink);
      for (const r of v.reels) r.rotation.y = time * 1.6;
      field.add(t.x, t.z, this.tapeGlow, 0.07 * blink, "low");
    });
    for (const l of this.boxes) {
      const on = (zoneLit[l.zone] ?? 0) > 0;
      const blink = on ? 1 : 0.35 + 0.65 * (Math.sin(time * 3.2 + l.zone) > 0.2 ? 1 : 0);
      this.tmp.set(on ? 0x6aff7a : 0xff2a1a);
      field.add(l.x, l.z, this.tmp, 0.16 * blink);
      l.lamp.color.copy(this.tmp).multiplyScalar(2.2 * blink);
      l.lever.rotation.x += ((on ? -0.75 : 0.75) - l.lever.rotation.x) * Math.min(1, dt * 12);
    }
  }
}
