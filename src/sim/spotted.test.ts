// El instante en que un fantasma descubre al jugador, y el estruendo de la salida.

import { describe, expect, it } from "vitest";
import { CAMPAIGN } from "../config/campaign";
import { DIFFICULTIES, type DifficultyId } from "../config/difficulty";
import type { GhostSim } from "./ghost";
import { Simulation } from "./simulation";

const STILL = { forward: 0, strafe: 0, sprint: false, sonar: false, lookBack: false };
const DT = 1 / 60;

/** El jugador quieto en un pasillo recto y un unico fantasma despierto a `cells` celdas, mirandolo. */
function face(diff: DifficultyId, cells: number): { sim: Simulation; g: GhostSim } {
  const sim = new Simulation({ level: CAMPAIGN[0], difficulty: DIFFICULTIES[diff], rng: () => 0.5 });
  const { maze, player: p } = sim;
  sim.envHold = true;
  for (const o of sim.ghosts) { o.mode = "dormant"; o.wakeTimer = 1e9; }
  const g = sim.ghosts[0];
  for (let y = 1; y < maze.H - 1; y++) for (let x = 1; x < maze.W - cells - 1; x++) {
    if (y === maze.tunnelRow || !Array.from({ length: cells + 1 }, (_, k) => maze.isWalkable(x + k, y)).every(Boolean)) continue;
    const w = maze.cellToWorld(x, y);
    p.x = w.x; p.z = w.z; p.yaw = p.viewYaw = Math.PI / 2; p.invuln = 0;
    g.mode = "scatter"; g.wakeTimer = 0; g.cx = x + cells; g.cy = y; g.dx = -1; g.dy = 0; g.p = 0; g.moving = true;
    g.refreshWorld(maze);
    return { sim, g };
  }
  throw new Error("sin pasillo");
}

const spotted = (sim: Simulation) => sim.drainEvents().filter((e) => e.type === "spotted").length;

describe("te ha visto", () => {
  it("se queda clavado mirando al jugador lo que dice la dificultad, y despues va", () => {
    for (const diff of ["easy", "normal", "nightmare"] as const) {
      const { sim, g } = face(diff, 4), x0 = g.x, want = DIFFICULTIES[diff].stare;
      let still = 0, seen = 0;
      for (let t = 0; t < want + 0.5; t += DT) {
        const x = g.x;
        sim.update(DT, STILL);
        if (spotted(sim)) seen++;
        if (seen && Math.abs(g.x - x) < 1e-6) { still += DT; expect(Math.sin(g.yaw)).toBeLessThan(-0.99); }
      }
      expect(seen, diff).toBe(1);
      expect(still, diff).toBeGreaterThan(want - 0.05);
      expect(still, diff).toBeLessThan(want + 0.05);
      expect(x0 - g.x, diff).toBeGreaterThan(0.4);
    }
  });

  it("de cerca se lanza sin mas, y si acaba de verlo no vuelve a pararse", () => {
    const near = face("normal", 1);
    near.sim.update(DT, STILL);
    expect(near.g.sawPlayer).toBe(true);
    expect(near.g.stare).toBe(0);
    const { sim, g } = face("normal", 4);
    g.unseenT = 2;
    for (let t = 0; t < 0.4; t += DT) sim.update(DT, STILL);
    expect(spotted(sim)).toBe(0);
    expect(g.sawPlayer).toBe(true);
  });

  it("dos fantasmas no se paran a mirar uno detras de otro", () => {
    const { sim, g } = face("normal", 4), o = sim.ghosts[1];
    sim.update(DT, STILL);
    expect(spotted(sim)).toBe(1);
    Object.assign(o, { mode: "scatter", wakeTimer: 0, cx: g.cx - 1, cy: g.cy, dx: -1, dy: 0, p: 0, moving: true });
    o.refreshWorld(sim.maze);
    sim.update(DT, STILL);
    expect(o.sawPlayer).toBe(true);
    expect(o.stare).toBe(0);
  });
});

describe("la salida se abre", () => {
  const open = (diff: DifficultyId) => {
    const { sim, g } = face(diff, 4), p = sim.player;
    // al otro lado de un muro, de espaldas: solo puede enterarse por el ruido
    const f = sim.maze.distanceField([sim.maze.worldToCell(p.x, p.z)]);
    for (let y = 1; y < sim.maze.H - 1; y++) for (let x = 1; x < sim.maze.W - 1; x++) {
      const w = sim.maze.cellToWorld(x, y);
      if (sim.maze.isWalkable(x, y) && f[y * sim.maze.W + x] === 8 && !sim.maze.rayClear(p.x, p.z, w.x, w.z)) { g.cx = x; g.cy = y; }
    }
    g.moving = false;
    g.refreshWorld(sim.maze);
    const here = sim.maze.worldToCell(p.x, p.z);
    sim.dotGrid.fill(0);
    sim.dotGrid[here[1] * sim.maze.W + here[0]] = 1;
    sim.dotsEaten = sim.totalDots - 1;
    sim.update(DT, STILL);
    expect(sim.exitUnlocked).toBe(true);
    return { g, here };
  };

  it("quien lo oye va a donde estaba el jugador, y no lo olvida enseguida", () => {
    const { g, here } = open("normal");
    expect(g.lastSeen).toEqual(here);
    expect(g.lostT).toBeLessThan(-5);
  });

  it("en Aprendiz no acude nadie", () => { expect(open("easy").g.lastSeen).toBeNull(); });
});
