import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CAMPAIGN } from "../config/campaign";
import { CELL, WALL_H } from "../config/constants";
import { DIFFICULTIES } from "../config/difficulty";
import { mulberry32 } from "../sim/rng";
import { Simulation } from "../sim/simulation";
import { type DecalKind, placeMarks, wallRuns } from "./decals";

const KINDS: { kind: DecalKind; weight: number }[] = (["hand", "smear", "scratch", "scribble", "eyes", "pacman", "sign", "neon", "drip", "sore"] as const).map((kind) => ({ kind, weight: 1 }));
const mazes = CAMPAIGN.map((level) => new Simulation({ level, difficulty: DIFFICULTIES.normal, score: 0, lives: 3 }).maze);

describe("marcas de los muros", () => {
  it("ninguna cuelga en el aire ni se mete en otro muro, de una punta a la otra", () => {
    for (const maze of mazes) {
      const marks = placeMarks(wallRuns(maze), KINDS, 90, mulberry32(7));
      expect(marks.length).toBeGreaterThan(60);
      for (const m of marks) for (let k = -1; k <= 1; k += 0.1) {
        const x = m.x + m.nz * k * m.w * 0.5, z = m.z - m.nx * k * m.w * 0.5;
        expect(maze.isWalkable(...maze.worldToCell(x - m.nx * 0.1, z - m.nz * 0.1)), "detras tiene que haber muro").toBe(false);
        expect(maze.isWalkable(...maze.worldToCell(x + m.nx * 0.1, z + m.nz * 0.1)), "delante tiene que haber paso").toBe(true);
        expect(m.y - m.h / 2).toBeGreaterThan(0);
        expect(m.y + m.h / 2).toBeLessThan(WALL_H);
      }
    }
  });

  it("no se amontonan en el mismo tramo", () => {
    const marks = placeMarks(wallRuns(mazes[0]), KINDS, 90, mulberry32(11));
    for (const [i, a] of marks.entries()) for (const b of marks.slice(i + 1)) {
      if (a.nx !== b.nx || a.nz !== b.nz || Math.abs((a.x - b.x) * a.nx + (a.z - b.z) * a.nz) > 0.1) continue;
      const along = Math.abs((a.x - b.x) * a.nz - (a.z - b.z) * a.nx);
      expect(along >= (a.w + b.w) * 0.43 || Math.abs(a.y - b.y) >= (a.h + b.h) * 0.41).toBe(true);
    }
  });

  it("deja libre lo que tapa un mueble y no lo que queda por encima", () => {
    const run = () => [{ x: 0, z: 0, nx: 0, nz: 1, len: CELL * 4, taken: [] }];
    const wall = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(CELL * 4, WALL_H, 0.6)), low = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(CELL * 4, 1, 0.6));
    const sign: { kind: DecalKind; weight: number }[] = [{ kind: "sign", weight: 1 }];
    expect(placeMarks(run(), sign, 3, mulberry32(3), [wall])).toHaveLength(0);
    expect(placeMarks(run(), sign, 3, mulberry32(3), [low]).length).toBeGreaterThan(0);
  });
});
