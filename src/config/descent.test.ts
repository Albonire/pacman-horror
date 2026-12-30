import { describe, expect, it } from "vitest";
import { DIFFICULTIES } from "./difficulty";
import { CAMPAIGN } from "./campaign";
import { PACTS, applyPacts, dailyKey, dailySeed, descentLevel, offerPacts, restLife } from "./descent";
import { TAPES, findTape, ownedTapes } from "./tapes";
import { generateLayout, validateLayout } from "../sim/layout";
import { Simulation, TAPES_PER_LEVEL } from "../sim/simulation";

const layoutOf = (l: ReturnType<typeof descentLevel>) =>
  generateLayout({ W: l.W, H: l.H, seed: l.seed, loopChance: l.loopChance, braid: l.braid, hideSpots: l.hideSpots });

describe("descentLevel", () => {
  it("genera pisos validos para muchas semillas y profundidades", () => {
    for (let s = 1; s <= 25; s++) for (let d = 1; d <= 14; d++) {
      const l = descentLevel(s * 7919, d);
      expect(validateLayout(layoutOf(l)), `semilla ${s} piso ${d}`).toEqual([]);
    }
  });
  it("es determinista, recorre los seis temas por vuelta y no repite laberinto", () => {
    expect(descentLevel(42, 5)).toEqual(descentLevel(42, 5));
    const lap = [1, 2, 3, 4, 5, 6].map((d) => descentLevel(42, d));
    expect(new Set(lap.map((l) => l.theme)).size).toBe(6);
    expect(new Set(lap.map((l) => l.seed)).size).toBe(6);
  });
  it("el orden de los temas y las cartas cambian con la semilla", () => {
    const orders = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => [1, 2, 3, 4, 5, 6].map((d) => descentLevel(s, d).theme).join()));
    expect(orders.size).toBeGreaterThan(5);
    const hands = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => offerPacts(s, 1, [], 4).map((p) => p.id).join()));
    expect(hands.size).toBeGreaterThan(5);
  });
  it("aprieta con la profundidad y tiene tope", () => {
    const a = descentLevel(1, 1), b = descentLevel(1, 8), z = descentLevel(1, 60);
    expect(b.ghostSpeed).toBeGreaterThan(a.ghostSpeed);
    expect(b.frightTime).toBeLessThan(a.frightTime);
    expect(z.ghostSpeed).toBeLessThanOrEqual(1.3);
    expect(z.frightTime).toBeGreaterThanOrEqual(4);
    expect(z.hideSpots).toBeGreaterThanOrEqual(3);
  });
  it("la simulacion arranca en pisos profundos con sus tres cintas", () => {
    for (const d of [1, 4, 9]) {
      const sim = new Simulation({ level: descentLevel(99, d), difficulty: DIFFICULTIES.normal });
      expect(sim.tapes).toHaveLength(TAPES_PER_LEVEL);
    }
  });
});

describe("pactos", () => {
  it("aplicarlos no toca las tablas originales y cada uno cambia algo", () => {
    const before = JSON.stringify(DIFFICULTIES.normal);
    const lv = descentLevel(3, 2), lvBefore = JSON.stringify(lv);
    const plain = JSON.stringify(applyPacts(lv, DIFFICULTIES.normal, []));
    for (const p of PACTS) expect(JSON.stringify(applyPacts(lv, DIFFICULTIES.normal, [p.id])), p.id).not.toBe(plain);
    expect(JSON.stringify(DIFFICULTIES.normal)).toBe(before);
    expect(JSON.stringify(lv)).toBe(lvBefore);
  });
  it("ofrece tres distintos, respeta el maximo y no quita la ultima vida", () => {
    for (let d = 1; d < 40; d++) {
      const o = offerPacts(11, d, ["campana", "vidrio", "vidrio"], 1);
      expect(new Set(o.map((p) => p.id)).size).toBe(3);
      expect(o.some((p) => p.id === "campana" || p.id === "vidrio" || p.id === "moneda")).toBe(false);
    }
    // incluso con todo firmado al maximo no falla
    expect(offerPacts(1, 1, PACTS.flatMap((p) => Array(p.max).fill(p.id)), 3)).toEqual([]);
  });
});

describe("descenso diario y cintas", () => {
  it("la semilla depende solo de la fecha", () => {
    const k = dailyKey(new Date(2026, 0, 5));
    expect(k).toBe("2026-01-05");
    expect(dailySeed(k)).toBe(dailySeed("2026-01-05"));
    expect(dailySeed(k)).not.toBe(dailySeed("2026-01-06"));
  });
  it("hay tres cintas por ala, con identificador unico y texto", () => {
    expect(TAPES).toHaveLength(CAMPAIGN.length * TAPES_PER_LEVEL);
    expect(new Set(TAPES.map((t) => t.id)).size).toBe(TAPES.length);
    for (const t of TAPES) expect(t.text.length).toBeGreaterThan(40);
    expect(findTape("ward", 1)?.who).toBe("ÍÑIGO");
    expect(ownedTapes("pool", ["pool-1"])).toEqual([false, true, false]);
  });
});

describe("restLife", () => {
  it("premia el piso limpio y cada tercer piso, sin pasar de seis vidas", () => {
    expect(restLife(1, 0, 3)).toBe(true);
    expect(restLife(1, 1, 3)).toBe(false);
    expect(restLife(3, 2, 1)).toBe(true);
    expect(restLife(3, 0, 6)).toBe(false);
  });
});
