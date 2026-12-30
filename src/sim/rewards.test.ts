import { describe, expect, it } from "vitest";
import { CAMPAIGN } from "../config/campaign";
import { DIFFICULTIES } from "../config/difficulty";
import * as K from "../config/constants";
import { NO_INPUT } from "./player";
import { rankOf } from "./rank";
import { Simulation, STREAK_TIERS, STREAK_WINDOW, TAPES_PER_LEVEL } from "./simulation";

const DT = 1 / 60;
const make = (level = 0, extra = {}) => new Simulation({ level: CAMPAIGN[level], difficulty: DIFFICULTIES.normal, ...extra });

/** Coloca un nodo bajo el jugador y avanza un paso: se lo come. */
function feed(sim: Simulation, dt = DT): void {
  const [cx, cy] = sim.maze.worldToCell(sim.player.x, sim.player.z);
  sim.dotGrid[cy * sim.maze.W + cx] = 1;
  sim.dotsEaten = 0;
  sim.update(dt, NO_INPUT);
}
function quiet(sim: Simulation): void {
  for (const g of sim.ghosts) { g.mode = "dormant"; g.wakeTimer = 1e9; }
}

describe("racha de nodos", () => {
  it("sube de multiplicador en cada escalon y paga los nodos multiplicados", () => {
    const sim = make(); quiet(sim);
    const seen: number[] = [];
    for (let i = 1; i <= STREAK_TIERS[3]; i++) {
      const before = sim.score;
      feed(sim);
      expect(sim.streak).toBe(i);
      expect(sim.score - before).toBe(Math.round(K.SCORE.dot * sim.streakMult * sim.diff.scoreMult));
      for (const e of sim.drainEvents()) if (e.type === "streak") seen.push(e.mult);
    }
    expect(seen).toEqual([2, 3, 4, 5]);
    expect(sim.stats.bestStreak).toBe(5);
  });

  it("se rompe al pasar el margen sin comer, avisa y vuelve a x1", () => {
    const sim = make(); quiet(sim);
    for (let i = 0; i < STREAK_TIERS[0]; i++) feed(sim);
    expect(sim.streakMult).toBe(2);
    sim.drainEvents();
    sim.dotGrid.fill(0);
    const steps = Math.ceil((STREAK_WINDOW + 0.2) / DT);
    for (let i = 0; i < steps; i++) { sim.player.vx = 0; sim.update(DT, NO_INPUT); }
    expect(sim.streakMult).toBe(1);
    expect(sim.drainEvents().some((e) => e.type === "streakLost" && e.mult === 2)).toBe(true);
  });

  it("espera mientras el jugador esta escondido y se pierde al morir", () => {
    const sim = make(); quiet(sim);
    for (let i = 0; i < 5; i++) feed(sim);
    sim.dotGrid.fill(0); // sin nodos al alcance: aqui solo importa el reloj de la racha
    sim.hidden = sim.hideSpots[0];
    for (let i = 0; i < 600; i++) sim.update(DT, NO_INPUT);
    expect(sim.streak).toBe(5);
    sim.respawnPlayer();
    expect(sim.streak).toBe(0);
  });
});

describe("nodos ante un escondite", () => {
  it("al entrar se come el que queda delante de la puerta, que si no taparia la vista", () => {
    for (let level = 0; level < CAMPAIGN.length; level++) {
      const sim = make(level); quiet(sim);
      for (const h of sim.hideSpots) {
        const i = h.cell[1] * sim.maze.W + h.cell[0];
        sim.dotGrid[i] = 1;
        sim.hidden = h;
        sim.update(DT, NO_INPUT);
        expect(sim.dotGrid[i], `nivel ${level}, ${h.kind} en ${h.cell}`).toBe(0);
      }
    }
  });
});

describe("por un pelo", () => {
  function chase(sim: Simulation, dist: number): void {
    const g = sim.ghosts[0];
    g.mode = "chase"; g.stun = 1e9; g.sawPlayer = true; g.lastSeen = sim.maze.worldToCell(sim.player.x, sim.player.z);
    g.refreshWorld = () => {};
    g.x = sim.player.x + dist; g.z = sim.player.z;
  }
  it("premia escapar de un fantasma que te rozo, una sola vez por espera", () => {
    const sim = make(); quiet(sim); sim.dotGrid.fill(0);
    // aturdido no es letal: se fuerza la letalidad para aislar la regla
    Object.defineProperty(sim.ghosts[0], "lethal", { get: () => true });
    chase(sim, 1.8);
    sim.player.stamina = 50;
    sim.update(DT, NO_INPUT);
    sim.ghosts[0].x = sim.player.x + 6;
    const before = sim.score;
    sim.update(DT, NO_INPUT);
    expect(sim.stats.nearMisses).toBe(1);
    expect(sim.score).toBeGreaterThan(before);
    expect(sim.player.stamina).toBeGreaterThan(60);
    sim.ghosts[0].x = sim.player.x + 1.8; sim.update(DT, NO_INPUT);
    sim.ghosts[0].x = sim.player.x + 6; sim.update(DT, NO_INPUT);
    expect(sim.stats.nearMisses).toBe(1);
  });
  it("no cuenta si el fantasma no te perseguia o si nunca estuvo cerca", () => {
    const sim = make(); quiet(sim); sim.dotGrid.fill(0);
    Object.defineProperty(sim.ghosts[0], "lethal", { get: () => true });
    chase(sim, 3.5); sim.update(DT, NO_INPUT);
    sim.ghosts[0].x = sim.player.x + 6; sim.update(DT, NO_INPUT);
    expect(sim.stats.nearMisses).toBe(0);
  });
});

describe("sigilo con la linterna", () => {
  it("apagarla reduce lo que destacas; correr y la luz lo suben", () => {
    const sim = make(); quiet(sim);
    expect(sim.exposure).toBe(1);
    sim.player.flashlightOn = false;
    const still = sim.exposure;
    sim.player.moving = true;
    const walk = sim.exposure;
    sim.player.running = true;
    const run = sim.exposure;
    expect(still).toBeLessThan(walk);
    expect(walk).toBeLessThan(run);
    expect(run).toBeLessThan(1);
    sim.hidden = sim.hideSpots[0];
    expect(sim.exposure).toBe(0);
  });
});

describe("cintas", () => {
  it("hay tres por nivel, deterministas, alcanzables y lejos del inicio", () => {
    for (let l = 0; l < CAMPAIGN.length; l++) {
      const a = make(l), b = make(l);
      expect(a.tapes).toHaveLength(TAPES_PER_LEVEL);
      expect(a.tapes).toEqual(b.tapes);
      const f = a.maze.distanceField([a.layout.player]);
      for (const t of a.tapes) {
        expect(a.maze.isWalkable(t.cell[0], t.cell[1])).toBe(true);
        expect(f[t.cell[1] * a.maze.W + t.cell[0]]).toBeGreaterThanOrEqual(5);
      }
      expect(new Set(a.tapes.map((t) => t.cell.join())).size).toBe(TAPES_PER_LEVEL);
    }
  });
  it("se recoge con E, puntua, hace ruido y no vuelve a salir si ya era tuya", () => {
    const sim = make(); quiet(sim);
    const t = sim.tapes[1];
    const w = sim.maze.cellToWorld(t.cell[0], t.cell[1]);
    sim.player.x = w.x; sim.player.z = w.z;
    const g = sim.ghosts[0];
    g.mode = "scatter"; g.x = w.x + 4; g.z = w.z; g.lastSeen = null;
    expect(sim.interactHint).toBe("tape");
    sim.update(DT, { ...NO_INPUT, interact: true });
    const e = sim.drainEvents().find((x) => x.type === "tape");
    expect(e && e.type === "tape" && e.index === 1 && e.alerted >= 1).toBe(true);
    expect(sim.tapes[1].taken).toBe(true);
    expect(sim.interactHint).not.toBe("tape");
    expect(make(0, { tapesOwned: [false, true, false] }).tapes.map((x) => x.taken)).toEqual([false, true, false]);
  });
});

describe("rango", () => {
  const base = { deaths: 0, timeSeconds: 150, totalDots: 169, bestStreak: 5, ghostsEaten: 5, nearMisses: 2, tapes: 3 };
  it("la partida redonda es S y morir mucho y tardar es D", () => {
    expect(rankOf(base).rank).toBe("S");
    expect(rankOf({ deaths: 4, timeSeconds: 900, totalDots: 169, bestStreak: 1, ghostsEaten: 0, nearMisses: 0, tapes: 0 }).rank).toBe("D");
  });
  it("empeora con cada muerte y con el tiempo", () => {
    expect(rankOf({ ...base, deaths: 1 }).points).toBeLessThan(rankOf(base).points);
    expect(rankOf({ ...base, timeSeconds: 400 }).points).toBeLessThan(rankOf(base).points);
  });
});

describe("a oscuras no saben donde estas", () => {
  const sensed = (light: boolean): number => {
    // distancia media (celdas) entre lo que creen y donde esta, caminando sin ser visto
    const sim = make(); quiet(sim);
    sim.player.flashlightOn = light;
    let sum = 0, n = 0;
    for (let i = 0; i < 60 * 20; i++) {
      sim.player.yaw += Math.sin(i / 50) * 0.03;
      sim.player.flashlightOn = light;
      sim.update(1 / 60, { forward: 1, strafe: 0, sprint: false, sonar: false });
      const ctx = (sim as unknown as { ctx: { sensedCell: [number, number]; playerCell: [number, number] } }).ctx;
      sum += Math.hypot(ctx.sensedCell[0] - ctx.playerCell[0], ctx.sensedCell[1] - ctx.playerCell[1]); n++;
    }
    return sum / n;
  };

  it("con la linterna encendida conocen su celda; apagada, solo la zona", () => {
    expect(sensed(true)).toBe(0);
    const err = sensed(false);
    expect(err).toBeGreaterThan(1);
    expect(err).toBeLessThan(12);
  });
});
