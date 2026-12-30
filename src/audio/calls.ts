// La llamada: un sonido propio de cada lugar que se repite desde otro pasillo y se calla cuando te acercas. Nadie contesta.

import type { ThemeId } from "../config/campaign";
import type { Recipe } from "./recipe";

const rnd = Math.random;

export const CALLS: Record<ThemeId, Recipe> = {
  /** Un telefono de sobremesa: el martillo va de una campana a otra, y suena dos veces. */
  offices: {
    dur: 2.6, takes: 1, vol: 1.3, bend: 0.01, ref: 3, roll: 0.9, send: 0.5,
    play(S, dest) {
      for (const at of [0, 1.35]) for (let k = 0; k < 22; k++) {
        for (const [m, vol] of [[1, 0.5], [2.41, 0.2], [3.9, 0.08]]) S.tone({ f0: (k % 2 ? 1180 : 1420) * m, dur: 0.17, a: 0.001, vol, t: S.now + at + k * 0.0435, dest });
      }
    },
  },
  /** Algo entra en el agua, y sale andando. */
  pool: {
    dur: 3.6, takes: 2, vol: 2, bend: 0.1, ref: 3, roll: 0.9, send: 0.7,
    play(S, dest) {
      const t = S.now + 0.01;
      S.noise({ kind: "pink", bp: 1500, bp1: 420, q: 0.7, dur: 0.9, a: 0.01, vol: 1.2, t, dest });
      S.noise({ hp: 2600, dur: 0.5, a: 0.02, vol: 0.35, t, dest });
      S.tone({ f0: 210, f1: 70, dur: 0.3, a: 0.004, vol: 0.7, t, dest });
      for (let k = 0; k < 7; k++) S.tone({ f0: 320 + rnd() * 260, f1: 700 + rnd() * 500, dur: 0.07, a: 0.012, vol: 0.28, t: t + 0.5 + k * 0.1 + rnd() * 0.06, dest });
      for (let k = 0; k < 4; k++) {
        const at = t + 1.7 + k * (0.46 + rnd() * 0.04);
        S.noise({ kind: "pink", bp: 900, bp1: 480, q: 1, dur: 0.1, a: 0.002, vol: 0.9, t: at, dest });
        S.noise({ bp: 2900, bp1: 1500, q: 1.4, dur: 0.17, a: 0.035, vol: 0.28, t: at + 0.03, dest });
      }
    },
  },
  /** Una maquina se enciende sola: la musiquilla va perdiendo fuerza hasta pararse. */
  arcade: {
    dur: 3, takes: 1, vol: 1.1, bend: 0.03, ref: 3, roll: 0.9, send: 0.5,
    play(S, dest) {
      let t = S.now + 0.01;
      for (const [k, f] of [440, 523.3, 659.3, 622.3, 523.3, 415.3, 440, 329.6, 311.1, 329.6].entries()) {
        const sag = 1 - 0.5 * (k / 9) ** 2, d = 0.15 / sag;
        S.tone({ type: "square", f0: f * sag, f1: f * sag * 0.96, dur: d * 1.1, a: 0.004, vol: 0.3, lp: 2600, t, dest });
        S.tone({ type: "square", f0: f * sag * 0.5, f1: f * sag * 0.48, dur: d * 0.7, a: 0.004, vol: 0.13, lp: 1500, t, dest });
        t += d;
      }
    },
  },
  /** Alguien golpea una tuberia: tres cortos, tres largos, tres cortos. */
  boiler: {
    dur: 3.6, takes: 2, vol: 1.6, bend: 0.04, ref: 3, roll: 0.85, send: 0.7,
    play(S, dest) {
      let t = S.now + 0.01;
      for (const gap of [0.2, 0.2, 0.44, 0.5, 0.5, 0.64, 0.2, 0.2, 0]) {
        const v = 0.75 + rnd() * 0.35;
        for (const [f, vol, dur] of [[412, 0.5, 0.55], [1093, 0.32, 0.4], [2140, 0.18, 0.24], [3320, 0.08, 0.12]]) S.tone({ f0: f, f1: f * 0.992, dur, a: 0.0008, vol: vol * v, t, dest });
        S.noise({ bp: 1700, q: 1, dur: 0.022, a: 0.0005, vol: 0.7 * v, t, dest });
        t += gap * (0.95 + rnd() * 0.1);
      }
    },
  },
  /** Un monitor cardiaco: cuatro latidos y la linea plana. */
  ward: {
    dur: 5, takes: 1, vol: 1.15, bend: 0.01, ref: 3, roll: 0.9, send: 0.5,
    play(S, dest) {
      const t = S.now + 0.01, beep = (at: number, dur: number, v: number) => {
        S.tone({ type: "triangle", f0: 988, dur, a: 0.005, vol: 0.5 * v, t: t + at, dest });
        S.tone({ f0: 1976, dur, a: 0.005, vol: 0.14 * v, t: t + at, dest });
      };
      for (const at of [0, 0.74, 1.5, 2.3]) beep(at, 0.24, 1);
      beep(3.1, 1.85, 0.6);
    },
  },
  /** El pasillo traga. */
  stomach: {
    dur: 4, takes: 2, vol: 1.3, bend: 0.12, ref: 3, roll: 0.9, send: 0.6,
    play(S, dest) {
      const t = S.now + 0.01;
      for (let k = 0; k < 3; k++) {
        const at = t + k * (0.8 + rnd() * 0.12);
        S.tone({ f0: 165, f1: 430, dur: 0.17, a: 0.03, vol: 0.7, t: at, dest });
        S.tone({ f0: 540, f1: 210, dur: 0.22, a: 0.02, vol: 0.42, t: at + 0.12, dest });
        S.noise({ kind: "pink", bp: 760, bp1: 300, q: 2.2, dur: 0.3, a: 0.05, vol: 0.9, t: at + 0.05, dest });
      }
      S.formantVoice({ f0: 92, f1: 62, dur: 1.5, t: t + 2.45, vol: 0.6, a: 0.35, formants: [[390, 6, 1], [920, 8, 0.6]], vibRate: 3, vibDepth: 60, noiseMix: 0.3, dest, send: 0 });
    },
  },
};
