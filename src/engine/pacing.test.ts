import { describe, expect, it } from "vitest";
import { mulberry32 } from "../sim/rng";
import { FearPacing, type FearPhase } from "./pacing";

const DT = 1 / 30;

/** Corre `secs` segundos y apunta fases, sospechas y golpes. `danger` puede depender del tiempo. */
function run(p: FearPacing, secs: number, danger: (t: number) => number = () => 0, rate = 1, progress = 0, onStrike: (p: FearPacing) => void = () => {}) {
  const omens: number[] = [], strikes: number[] = [], phases: { phase: FearPhase; at: number }[] = [{ phase: p.phase, at: 0 }];
  for (let t = 0; t < secs; t += DT) {
    const cue = p.update({ dt: DT, danger: danger(t), progress, rate });
    if (cue === "omen") omens.push(t);
    if (cue === "strike") { strikes.push(t); p.struck(); onStrike(p); }
    if (phases[phases.length - 1].phase !== p.phase) phases.push({ phase: p.phase, at: t });
  }
  return { omens, strikes, phases };
}

describe("ritmo del miedo", () => {
  it("sigue siempre el orden calma, sospecha, golpe y alivio (o se queda en nada)", () => {
    for (let seed = 1; seed < 12; seed++) {
      const { phases } = run(new FearPacing(mulberry32(seed)), 600);
      const next: Record<FearPhase, FearPhase[]> = { calm: ["build"], build: ["peak", "relief"], peak: ["relief"], relief: ["calm"] };
      for (let i = 1; i < phases.length; i++) expect(next[phases[i - 1].phase]).toContain(phases[i].phase);
    }
  });

  it("nunca hay dos golpes con menos de 25 s de descanso, y tampoco pasan tres minutos sin ninguno", () => {
    for (let seed = 1; seed < 20; seed++) {
      const { strikes } = run(new FearPacing(mulberry32(seed)), 900);
      expect(strikes.length).toBeGreaterThan(5);
      for (let i = 1; i < strikes.length; i++) {
        expect(strikes[i] - strikes[i - 1]).toBeGreaterThan(25);
        expect(strikes[i] - strikes[i - 1]).toBeLessThan(180);
      }
    }
  });

  it("las sospechas se acercan entre si y siempre hay alguna antes del golpe", () => {
    let shrinking = 0, total = 0;
    for (let seed = 1; seed < 40; seed++) {
      const p = new FearPacing(mulberry32(seed));
      const { omens, phases } = run(p, 400);
      for (let i = 0; i < phases.length - 1; i++) {
        if (phases[i].phase !== "build") continue;
        const mine = omens.filter((t) => t >= phases[i].at && t <= phases[i + 1].at);
        expect(mine.length).toBeGreaterThanOrEqual(2);
        for (let k = 2; k < mine.length; k++) { total++; if (mine[k] - mine[k - 1] < mine[k - 1] - mine[k - 2]) shrinking++; }
      }
    }
    expect(shrinking / total).toBeGreaterThan(0.6);
  });

  it("a veces la sospecha no trae nada, pero nunca dos veces seguidas", () => {
    let nothing = 0;
    for (let seed = 1; seed < 40; seed++) {
      const { phases } = run(new FearPacing(mulberry32(seed)), 900);
      const after = phases.flatMap((x, i) => (x.phase === "build" && phases[i + 1] ? [phases[i + 1].phase] : []));
      nothing += after.filter((x) => x === "relief").length;
      for (let i = 1; i < after.length; i++) expect(after[i] === "relief" && after[i - 1] === "relief").toBe(false);
    }
    expect(nothing).toBeGreaterThan(20);
  });

  it("una persecucion de verdad es el golpe: el director calla y despues hay alivio", () => {
    const p = new FearPacing(mulberry32(3));
    p.reset(5);
    const chase = (t: number) => (t > 10 && t < 30 ? 0.9 : 0);
    const { omens, strikes, phases } = run(p, 40, chase);
    expect(strikes.filter((t) => t > 10 && t < 40)).toHaveLength(0);
    expect(omens.filter((t) => t > 10 && t < 40)).toHaveLength(0);
    const at = phases.find((x) => x.phase === "peak")!.at;
    expect(at).toBeGreaterThan(10);
    expect(at).toBeLessThan(12);
    expect(phases[phases.length - 1].phase).toBe("relief");
    expect(p.stress).toBeGreaterThan(0.3);
  });

  it("con un fantasma rondando la calma no avanza", () => {
    const p = new FearPacing(mulberry32(5));
    p.reset(10);
    const { omens, strikes } = run(p, 60, () => 0.65);
    expect(p.phase).toBe("calm");
    expect(omens.length + strikes.length).toBe(0);
  });

  it("el golpe no se da por terminado mientras dure el susto", () => {
    const p = new FearPacing(mulberry32(8));
    const { strikes } = run(p, 200, () => 0, 1, 0, (q) => { q.busy = true; });
    expect(p.phase).toBe("peak");
    expect(strikes).toHaveLength(1);
  });

  it("mientras el golpe busca sitio la sospecha sigue apretando, y si no lo encuentra se queda en nada", () => {
    const p = new FearPacing(mulberry32(8)), step = () => p.update({ dt: DT, danger: 0, progress: 0, rate: 1 });
    for (let t = 0; t < 200 && step() !== "strike"; t += DT);
    const before = p.squeeze;
    for (let t = 0; t < 5; t += DT) expect(step()).toBeNull();
    expect(p.phase).toBe("build");
    expect(p.squeeze).toBeGreaterThanOrEqual(before);
    p.skip();
    expect(p.phase).toBe("relief");
  });

  it("una persecucion que interrumpe la sospecha no la hace empezar de cero", () => {
    const gap = (from: number) => {
      let sum = 0;
      for (let seed = 1; seed < 30; seed++) {
        const p = new FearPacing(mulberry32(seed));
        p.reset(5);
        sum += run(p, 200, (t) => (t > from && t < from + 6 ? 0.9 : 0)).strikes.find((t) => t > from + 6)! - from;
      }
      return sum / 29;
    };
    expect(gap(16)).toBeLessThan(gap(0) + 3);
  });

  it("aprieta durante la sospecha y suelta de golpe", () => {
    const p = new FearPacing(mulberry32(2));
    let top = 0, after = 1, since = -1;
    for (let t = 0; t < 300 && since < 1; t += DT) {
      const cue = p.update({ dt: DT, danger: 0, progress: 0, rate: 1 });
      if (cue === "strike") p.struck();
      if (since >= 0) { since += DT; after = p.squeeze; } else { top = Math.max(top, p.squeeze); if (cue === "strike") since = 0; }
    }
    expect(top).toBeGreaterThan(0.6);
    expect(after).toBeLessThan(0.05);
  });

  it("mas dificil y mas cerca del final significa mas golpes", () => {
    const count = (rate: number, progress: number) => { let n = 0; for (let s = 1; s < 25; s++) n += run(new FearPacing(mulberry32(s)), 600, () => 0, rate, progress).strikes.length; return n; };
    expect(count(1.6, 0)).toBeGreaterThan(count(0.6, 0) * 1.3);
    expect(count(1, 1)).toBeGreaterThan(count(1, 0));
  });
});
