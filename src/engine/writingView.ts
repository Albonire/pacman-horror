// Pintadas que no estaban ahi. Aparecen en un muro al que el jugador da la espalda y se borran cuando nadie las mira.

import * as THREE from "three";
import { CELL } from "../config/constants";
import { messageMark } from "../gfx/marks";
import { hash2 } from "../gfx/noise";
import { buildPigmentPalette } from "../gfx/pigment";
import type { Simulation } from "../sim/simulation";
import { type Decals, type DecalSpec, fitsOn, MARK_ORDER, markMaterial, type WallRun } from "./decals";

const TEXTS = ["DETRÁS DE TI", "NO ESTÁS SOLO", "TE OIGO MASTICAR", "NO CORRAS", "DATE LA VUELTA", "YA TE HE VISTO", "NO MIRES", "ANTES ERAS TÚ", "FALTAS TÚ"];
/** Cuantas trae cada nivel. Dibujarlas cuesta: se hace todo en la carga. */
const PER_LEVEL = 3, ASPECT = 3.2;

export class WritingView {
  readonly group = new THREE.Group();
  /** Centro de la pintada a la vista, o null. */
  at: { x: number; z: number } | null = null;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly y: number;
  private turn = 0;

  constructor(private readonly sim: Simulation, spec: DecalSpec | undefined, private readonly wall: Pick<Decals, "runs" | "solid">) {
    const seed = sim.level.seed % 991, pal = { ...buildPigmentPalette(spec?.color ?? "#7d0b0e"), cover: spec?.cover }, plane = new THREE.PlaneGeometry(1, 1);
    this.y = spec?.y ? (spec.y[0] + spec.y[1]) / 2 : 1.35;
    const first = Math.floor(hash2(1, 9, seed) * TEXTS.length);
    for (let k = 0; k < PER_LEVEL; k++) {
      const text = TEXTS[(first + k * 2) % TEXTS.length], m = new THREE.InstancedMesh(plane, markMaterial("scribble", messageMark(text, pal, seed + k * 31), (spec?.cover ?? 0) > 5), 1);
      m.name = `aparece: ${text}`;
      m.renderOrder = MARK_ORDER;
      m.frustumCulled = m.visible = false;
      this.meshes.push(m);
      this.group.add(m);
    }
  }

  /** El laberinto cambia de forma: el muro de entonces puede no estar. */
  private stands(r: WallRun, x: number, z: number): boolean {
    const { maze } = this.sim, [bx, by] = maze.worldToCell(x - r.nx * 0.5, z - r.nz * 0.5), [fx, fy] = maze.worldToCell(x + r.nx * 0.5, z + r.nz * 0.5);
    return maze.rows[by]?.[bx] === "#" && maze.inBounds(fx, fy) && maze.isWalkable(fx, fy);
  }

  /** Escribe la siguiente en un muro cercano. `ok`: si ese punto le sirve a quien la pide (a la espalda, sin nada en medio). */
  show(ok: (x: number, z: number) => boolean): boolean {
    const p = this.sim.player, spots: { r: WallRun; s: number; w: number }[] = [];
    for (const r of this.wall.runs) {
      const w = Math.min(3.3, r.len - 0.1), tx = r.nz, tz = -r.nx;
      for (let s = w / 2 + 0.05; s <= r.len - w / 2 - 0.04; s += CELL / 3) {
        const x = r.x + tx * s, z = r.z + tz * s, dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
        // de refilon no se lee
        if (d < 1.9 || d > 8 || (dx * r.nx + dz * r.nz) / d < 0.42 || !ok(x + r.nx * 0.3, z + r.nz * 0.3)) continue;
        if (![-0.45, 0, 0.45].every((k) => this.stands(r, x + tx * w * k, z + tz * w * k)) || !fitsOn(r, s, this.y, w, w / ASPECT, this.wall.solid)) continue;
        spots.push({ r, s, w });
      }
    }
    if (!spots.length) return false;
    this.hide();
    const { r, s, w } = spots[Math.floor(Math.random() * spots.length)], m = this.meshes[this.turn++ % this.meshes.length], x = r.x + r.nz * s, z = r.z - r.nx * s;
    m.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(x, this.y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(r.nx, r.nz), (Math.random() - 0.5) * 0.07, "YXZ")), new THREE.Vector3(w, w / ASPECT, 1)));
    m.instanceMatrix.needsUpdate = true;
    m.visible = true;
    this.at = { x, z };
    return true;
  }

  hide(): void {
    for (const m of this.meshes) m.visible = false;
    this.at = null;
  }
}
