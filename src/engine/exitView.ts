// Puerta de salida: marco de acero, plancha que sube al abrirse, luces de estado y cartel SALIDA.

import * as THREE from "three";
import { CELL, COLORS } from "../config/constants";
import { hazardTexture } from "../gfx/propTex";
import { makeCanvas } from "../gfx/texkit";
import type { Maze } from "../sim/maze";
import { BLACK, DARK, IRON, type Kit, STEEL } from "./kit";
import { Sculpt } from "./sculpt";

export interface ExitView {
  group: THREE.Group;
  /** Luz que emite la puerta (color y nivel para el campo de luz). */
  glow: { x: number; z: number; color: THREE.Color; level: number };
  open: number; // 0 cerrada .. 1 abierta
  update(dt: number, unlocked: boolean, time: number): void;
}

function signTexture(): THREE.CanvasTexture {
  const { c, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = "#04140a";
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = "#39ff6a";
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = "#7dffa0";
  ctx.font = "bold 40px 'Courier New', monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SALIDA", 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeExitDoor(maze: Maze, kit: Kit): ExitView {
  const group = new THREE.Group();
  const [ex, ey] = maze.exit;
  const [dx, dy] = maze.exitDir;
  const c = maze.cellToWorld(ex, ey);
  // la puerta esta en el borde de la celda de salida que da al pasillo
  group.position.set(c.x + dx * (CELL / 2 - 0.1), 0, c.z + dy * (CELL / 2 - 0.1));
  group.rotation.y = Math.atan2(dx, dy);

  const w = CELL * 0.86, h = 2.9, t = 0.28, paint = 0x55524a, flat: [number, number, number] = [Math.PI / 2, 0, 0];
  const f = new Sculpt(41), light = new Sculpt(42, false);
  for (const q of [-1, 1]) {
    f.box([0.24, h, t], paint, [(q * w) / 2, h / 2, 0], 0.022).box([0.3, 0.12, t + 0.07], IRON, [(q * w) / 2, 0.06, 0], 0.014);
    for (let k = 0; k < 6; k++) f.cyl(0.02, 0.02, 0.016, STEEL, [q * (w / 2 + 0.085), 0.3 + k * 0.48, t / 2 + 0.006], flat, 6);
    // foco de estado en su jaula, y una tira que recorre la jamba
    const lx = q * (w / 2 - 0.02), ly = h + 0.24;
    f.cyl(0.075, 0.085, 0.05, IRON, [lx, ly, t / 2 - 0.02], flat, 14);
    light.ball(0.052, 0xffffff, [lx, ly, t / 2 + 0.02], [1, 1, 1.1], 12);
    for (let k = 0; k < 3; k++) f.ring(0.068, 0.005, IRON, [lx, ly, t / 2 + 0.012], [0, (k * Math.PI) / 3, 0], 14);
    light.box([0.02, h - 0.5, 0.012], 0xffffff, [q * (w / 2 - 0.125), h / 2, t / 2 - 0.012]);
  }
  f.box([w + 0.34, 0.27, t + 0.03], paint, [0, h, 0], 0.024).box([1.22, 0.36, 0.14], DARK, [0, h + 0.28, t / 2 - 0.07], 0.014);
  for (let k = 0; k < 8; k++) f.cyl(0.018, 0.018, 0.014, STEEL, [-0.95 + k * (1.9 / 7), h + 0.09, t / 2 + 0.02], flat, 6);
  group.add(f.mesh(kit.worn));

  // franjas de peligro en las jambas
  const stripes = new THREE.PlaneGeometry(0.13, h - 0.2), uv = stripes.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 10);
  const tape = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.75 });
  for (const q of [-1, 1]) { const m = new THREE.Mesh(stripes, tape); m.position.set(q * (w / 2 - 0.02), h / 2 + 0.06, t / 2 + 0.002); group.add(m); }

  // plancha: tres panos rehundidos entre nervios remachados, mirilla y volante de cierre
  const slab = new THREE.Group(), s = new Sculpt(43), sw = w - 0.1, sh = h - 0.1, skin = 0x7c4a3a, y0 = -sh / 2;
  s.group({ at: [0, sh / 2, 0] }, () => {
    s.box([sw, sh, 0.08], (o) => o.set(skin).multiplyScalar(0.55), [0, 0, -0.01]);
    for (let k = 0; k < 3; k++) if (k !== 1) for (const q of [-1, 1]) s.box([sw / 2 - 0.19, 0.6, 0.03], skin, [q * (sw / 4 - 0.01), y0 + 0.5 + k * 0.9, 0.04], 0.018);
    for (let k = 0; k < 4; k++) {
      const y = y0 + 0.07 + k * 0.885;
      s.box([sw, 0.13, 0.05], paint, [0, y, 0.05], 0.014);
      for (let i = 0; i < 9; i++) s.cyl(0.016, 0.016, 0.014, STEEL, [-sw / 2 + 0.1 + (i * (sw - 0.2)) / 8, y, 0.08], flat, 6);
    }
    for (const x of [-sw / 2 + 0.05, 0, sw / 2 - 0.05]) s.box([0.1, sh, 0.045], paint, [x, 0, 0.045], 0.012);
    // cerrojos que van del volante a las jambas
    for (const q of [-1, 1]) s.box([0.7, 0.06, 0.03], STEEL, [q * 0.6, y0 + 1.42, 0.085], 0.008).box([0.1, 0.12, 0.06], IRON, [q * 0.72, y0 + 1.42, 0.08], 0.012);
    s.cyl(0.13, 0.15, 0.06, IRON, [0, y0 + 1.42, 0.09], flat, 20).box([0.52, 0.17, 0.04], IRON, [0, y0 + 0.92, 0.075], 0.014).box([0.42, 0.075, 0.006], BLACK, [0, y0 + 0.92, 0.0945]);
    for (let k = 0; k < 5; k++) s.box([0.014, 0.09, 0.014], IRON, [-0.16 + k * 0.08, y0 + 0.92, 0.103]);
  });
  const wheel = new THREE.Group(), v = new Sculpt(44, false);
  v.ring(0.21, 0.02, 0x9a8a5a, [0, 0, 0], undefined, 30).cyl(0.045, 0.045, 0.07, IRON, [0, 0, 0], flat, 12);
  for (let k = 0; k < 4; k++) v.group({ rot: [0, 0, (k * Math.PI) / 2 + 0.3] }, () => v.box([0.024, 0.2, 0.018], 0x9a8a5a, [0, 0.1, 0], 0.005));
  wheel.add(v.mesh(kit.worn));
  wheel.position.set(0, 1.42, 0.17);
  const signal = new THREE.MeshBasicMaterial({ color: 0xff2a18, vertexColors: true, toneMapped: false });
  const slit = new Sculpt(45, false).box([0.42, 0.075, 0.004], 0xffffff, [0, 0.92, 0.0965]);
  slab.add(s.mesh(kit.worn), wheel, new THREE.Mesh(slit.geometry(), signal));
  group.add(slab, new THREE.Mesh(light.geometry(), signal));

  const signMat = new THREE.MeshBasicMaterial({ map: signTexture(), toneMapped: false });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28), signMat);
  sign.position.set(0, h + 0.28, t / 2 + 0.004);
  group.add(sign);

  // la luz sale justo delante de la puerta, dentro del pasillo
  const glow = { x: c.x + dx * (CELL / 2 + 0.7), z: c.z + dy * (CELL / 2 + 0.7), color: new THREE.Color(0xff3322), level: 0.3 };

  const view: ExitView = {
    group, glow, open: 0,
    update(dt, unlocked, time) {
      this.open += ((unlocked ? 1 : 0) - this.open) * Math.min(1, dt * 2.2);
      // primero gira el volante; despues sube la plancha
      wheel.rotation.z = -Math.min(1, this.open * 4) * Math.PI * 1.5;
      slab.position.y = Math.max(0, (this.open - 0.12) / 0.88) * (h - 0.2);
      if (unlocked) {
        signal.color.setHex(COLORS.exitOpen).multiplyScalar(1.5);
        glow.color.setHex(COLORS.exitOpen);
        glow.level = (1.1 + Math.sin(time * 3) * 0.25) * (0.4 + 0.6 * this.open);
        signMat.color.setHex(0xffffff);
      } else {
        const beat = 0.5 + 0.5 * Math.sin(time * 1.3);
        signal.color.setHex(0xff2a18).multiplyScalar(0.5 + 1.1 * beat);
        glow.level = 0.22 + beat * 0.2;
        signMat.color.setHex(0x335540);
      }
    },
  };
  return view;
}
