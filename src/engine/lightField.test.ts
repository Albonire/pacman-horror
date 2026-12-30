import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CAMPAIGN } from "../config/campaign";
import { DIFFICULTIES } from "../config/difficulty";
import { Simulation } from "../sim/simulation";
import { LightField } from "./lightField";

const make = () => {
  const sim = new Simulation({ level: CAMPAIGN[0], difficulty: DIFFICULTIES.normal, score: 0, lives: 3 });
  return { maze: sim.maze, field: new LightField(sim.maze) };
};
const white = new THREE.Color(1, 1, 1);
const lum = (f: LightField, x: number, z: number) => f.sample(x, z, new THREE.Color()).r;

describe("campo de luz", () => {
  it("una luz ilumina su celda, cae con la distancia y se apaga si nadie la anade", () => {
    const { maze, field } = make();
    let open: [number, number] | null = null;
    for (let y = 1; y < maze.H - 1 && !open; y++) for (let x = 1; x < maze.W - 4; x++) {
      if ([0, 1, 2, 3].every((k) => maze.isWalkable(x + k, y))) { open = [x, y]; break; }
    }
    const a = maze.cellToWorld(open![0], open![1]), b = maze.cellToWorld(open![0] + 3, open![1]);
    const m = maze.cellToWorld(open![0] + 1, open![1]);
    field.begin(); field.add(a.x, a.z, white, 1); field.end();
    expect(lum(field, a.x, a.z)).toBeGreaterThan(0.5);
    expect(lum(field, m.x, m.z)).toBeGreaterThan(lum(field, b.x, b.z));
    expect(lum(field, b.x, b.z)).toBeLessThan(lum(field, a.x, a.z) * 0.3);
    field.begin(); field.end();
    expect(lum(field, a.x, a.z)).toBe(0);
  });

  it("no atraviesa muros: cada punto iluminado tiene linea de vista con la lampara", () => {
    const { maze, field } = make();
    let checked = 0;
    for (let y = 1; y < maze.H - 1; y++) for (let x = 1; x < maze.W - 1; x++) {
      if (!maze.isWalkable(x, y) || (x + y) % 5) continue;
      const s = maze.cellToWorld(x, y);
      field.begin(); field.add(s.x, s.z, white, 1); field.end();
      for (let ty = 1; ty < maze.H - 1; ty++) for (let tx = 1; tx < maze.W - 1; tx++) {
        if (!maze.isWalkable(tx, ty)) continue;
        const t = maze.cellToWorld(tx, ty);
        if (lum(field, t.x, t.z) < 0.02) continue;
        // los rayos salen repartidos alrededor de la lampara, asi que se acepta la vista desde cualquiera de sus bordes
        const seen = [[0, 0], [0.45, 0.18], [-0.45, -0.18], [0.16, -0.45], [-0.16, 0.45]].some(([dx, dz]) => field.clear(s.x + dx, s.z + dz, t.x, t.z)
          || field.clear(s.x + dx, s.z + dz, t.x + 0.3, t.z + 0.3) || field.clear(s.x + dx, s.z + dz, t.x - 0.3, t.z - 0.3)
          || field.clear(s.x + dx, s.z + dz, t.x + 0.3, t.z - 0.3) || field.clear(s.x + dx, s.z + dz, t.x - 0.3, t.z + 0.3));
        expect(seen, `lampara ${x},${y} ilumina ${tx},${ty}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("al cerrarse un pasillo la luz deja de pasar", () => {
    const { maze, field } = make();
    let run: [number, number] | null = null;
    for (let y = 1; y < maze.H - 1 && !run; y++) for (let x = 1; x < maze.W - 3; x++) {
      if ([0, 1, 2].every((k) => maze.isWalkable(x + k, y)) && !maze.isWalkable(x + 1, y - 1) && !maze.isWalkable(x + 1, y + 1)) { run = [x, y]; break; }
    }
    const [x, y] = run!;
    const a = maze.cellToWorld(x, y), c = maze.cellToWorld(x + 2, y);
    field.setFixtures([{ x: a.x, z: a.z, alongX: true }]);
    const light = () => { field.begin(); field.addFixture(0, white, 1); field.end(); return lum(field, c.x, c.z); };
    expect(light()).toBeGreaterThan(0.02);
    const real = maze.isSolid.bind(maze);
    maze.isSolid = (px: number, py: number) => (px === x + 1 && py === y) || real(px, py);
    field.refresh([[x + 1, y]]);
    expect(light()).toBe(0);
  });
});
