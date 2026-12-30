import { describe, expect, it } from "vitest";
import { UNEASE_RATE, UNEASE_SECS, uneaseLoop } from "./music";

/** Energia de `x` en la frecuencia `f` (Goertzel). */
function power(x: Float32Array, from: number, len: number, f: number): number {
  const w = (2 * Math.PI * f) / UNEASE_RATE, c = 2 * Math.cos(w);
  let a = 0, b = 0;
  for (let i = 0; i < len; i++) { const s = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / len)) + c * a - b; b = a; a = s; }
  return a * a + b * b - c * a * b;
}

describe("inquietud", () => {
  const loop = uneaseLoop();

  it("el bucle no tiene costura", () => {
    expect(loop.length).toBe(UNEASE_RATE * UNEASE_SECS);
    let step = 0;
    for (let i = 1; i < loop.length; i++) step = Math.max(step, Math.abs(loop[i] - loop[i - 1]));
    expect(Math.abs(loop[0] - loop[loop.length - 1])).toBeLessThan(step);
    expect(loop.every(Number.isFinite)).toBe(true);
  });

  it("se oye en unos altavoces de portatil: casi toda la energia esta entre 150 Hz y 2 kHz", () => {
    let mid = 0, all = 0;
    for (const at of [0, 60000, 120000]) for (let f = 40; f < 4000; f *= 1.02) { const e = power(loop, at, 8192, f) * f; all += e; if (f > 150 && f < 2000) mid += e; }
    expect(mid / all).toBeGreaterThan(0.75);
  });

  it("sube siempre, unos dos semitonos cada dos segundos, tambien al dar la vuelta", () => {
    const wrap = new Float32Array(loop.length * 2);
    wrap.set(loop); wrap.set(loop, loop.length);
    const peak = (at: number) => { let best = 0, e = -1; for (let f = 300; f < 600; f *= 1.004) { const p = power(wrap, at, 8000, f); if (p > e) { e = p; best = f; } } return best; };
    for (let k = 0; k < 6; k++) {
      const rise = (Math.log2(peak((k * 2 + 2) * UNEASE_RATE) / peak(k * 2 * UNEASE_RATE)) + 1.5) % 1 - 0.5;
      // un semitono de mas o de menos: cualquiera de las dos voces puede ser la que mas suene
      expect(rise).toBeGreaterThan(0.06);
      expect(rise).toBeLessThan(0.28);
    }
  });
});
