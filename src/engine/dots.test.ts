import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CAMPAIGN } from "../config/campaign";
import { CELL, PICKUP_RANGE, PLAYER_RADIUS } from "../config/constants";
import { DIFFICULTIES } from "../config/difficulty";
import { Simulation } from "../sim/simulation";
import { DotField } from "./dots";

const make = (i = 0) => {
  const sim = new Simulation({ level: CAMPAIGN[i], difficulty: DIFFICULTIES.normal });
  return { sim, dots: new DotField(sim.maze, sim.dotGrid) };
};
/** Celdas donde de verdad se dibuja un nodo (instancias con tamano), leidas de la malla y no de sus cuentas internas. */
const drawn = (sim: Simulation, dots: DotField): number[] => {
  const m = new THREE.Matrix4(), out: number[] = [];
  for (let i = 0; i < dots.mesh.count; i++) {
    dots.mesh.getMatrixAt(i, m);
    const e = m.elements;
    if (Math.hypot(e[0], e[1], e[2]) < 0.01) continue;
    const [x, y] = sim.maze.worldToCell(e[12], e[14]);
    out.push(y * sim.maze.W + x);
  }
  return out.sort((a, b) => a - b);
};
const left = (sim: Simulation): number[] => [...sim.dotGrid.keys()].filter((c) => sim.dotGrid[c]);

describe("nodos: lo que se ve es lo que queda por comer", () => {
  it("al empezar hay uno por celda con nodo", () => {
    for (let i = 0; i < CAMPAIGN.length; i++) { const { sim, dots } = make(i); expect(drawn(sim, dots)).toEqual(left(sim)); }
  });

  it("un nodo comido no vuelve cuando el laberinto cierra su celda y abre otra", () => {
    const { sim, dots } = make();
    // se come todo menos lo que hay lejos, como quien ya ha limpiado una zona
    for (const c of left(sim)) if (c % 3) { sim.dotGrid[c] = 0; dots.eat(c); }
    dots.update(1, 0, 0, 0);
    expect(drawn(sim, dots)).toEqual(left(sim));
    let shifts = 0;
    for (let k = 0; k < 40; k++) {
      const e = sim.tryMazeShift(true);
      if (!e) break;
      shifts++;
      dots.sync(sim.dotGrid);
      expect(drawn(sim, dots)).toEqual(left(sim));
    }
    expect(shifts).toBeGreaterThan(5);
  });

  it("el nodo comido vuela a la boca, encoge y suelta su hueco", () => {
    const { sim, dots } = make();
    const c = left(sim)[10], n = dots.count;
    dots.eat(c); dots.eat(c);
    expect(dots.count).toBe(n - 1);
    expect(dots.has(c)).toBe(false);
    sim.dotGrid[c] = 0;
    dots.update(0.06, 0, 0.5, 0);
    expect(drawn(sim, dots).length).toBe(n); // todavia en el aire
    dots.update(0.2, 0, 0.5, 0);
    expect(drawn(sim, dots)).toEqual(left(sim));
  });

  it("si un cambio llega con nodos en el aire, no falta ni sobra ninguno", () => {
    const { sim, dots } = make();
    for (const c of left(sim).slice(0, 30)) { sim.dotGrid[c] = 0; dots.eat(c); }
    for (let k = 0; k < 6; k++) { sim.tryMazeShift(true); dots.sync(sim.dotGrid); }
    dots.update(1, 0, 0, 0);
    expect(drawn(sim, dots)).toEqual(left(sim));
  });
});

describe("recoger lo que hay en la celda", () => {
  it("cruzar una esquina pegado al muro interior se come su nodo", () => {
    // distancia del centro a la que pasa el cuerpo en la esquina interior: es la peor posible
    const worst = (CELL / 2 - PLAYER_RADIUS) * Math.SQRT2;
    expect(PICKUP_RANGE).toBeGreaterThan(worst);
    expect(PICKUP_RANGE).toBeLessThan(CELL / 2); // nunca alcanza la celda de al lado
    const { sim } = make();
    sim.ghosts.length = 0;
    const m = sim.maze;
    let tried = 0;
    for (const c of left(sim)) {
      const x = c % m.W, y = (c - x) / m.W;
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        if (!m.isWalkable(x + dx, y) || !m.isWalkable(x, y + dy) || m.isWalkable(x + dx, y + dy)) continue;
        const w = m.cellToWorld(x, y), off = CELL / 2 - PLAYER_RADIUS - 0.001;
        sim.dotGrid[c] = 1;
        sim.player.x = w.x + dx * off; sim.player.z = w.z + dy * off;
        sim.update(1 / 60, { forward: 0, strafe: 0, sprint: false, sonar: false });
        expect(sim.dotGrid[c]).toBe(0);
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(10);
  });
});
