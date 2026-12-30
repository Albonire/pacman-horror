// Sonidos con sitio en el mapa: pasos que no son tuyos, lamparas que fallan, golpes, vapor, muros que se mueven.

import { bakeRecipe, playRecipe, type Recipe } from "./recipe";
import type { Synth } from "./synth";

const rnd = Math.random;

export type SpotKind = "step" | "crack" | "lamp" | "bang" | "whisper" | "beacon" | "steamWarning" | "steamBurst" | "breaker" | "mazeShift";

const SPOTS: Record<SpotKind, Recipe> = {
  /** Paso de alguien que no eres tu: mas pesado y con la suela floja. */
  step: {
    dur: 0.2, takes: 5, vol: 2.5, bend: 0.18, ref: 2, roll: 1.1, send: 0.12,
    play(S, dest) {
      S.noise({ kind: "brown", lp: 340, dur: 0.12, a: 0.003, vol: 0.75, dest });
      S.tone({ f0: 92, f1: 50, dur: 0.11, a: 0.003, vol: 0.5, dest });
      // el tacon y la suela: es lo que se oye en unos altavoces pequenos
      S.noise({ kind: "pink", bp: 560, bp1: 380, q: 0.9, dur: 0.06, a: 0.001, vol: 1.1, dest });
      S.noise({ bp: 1500, bp1: 700, q: 1.1, dur: 0.09, a: 0.02, vol: 0.14, t: S.now + 0.05, dest });
    },
  },
  /** Un cuello que cruje: acaba de girar la cabeza hacia ti. */
  crack: {
    dur: 0.5, takes: 4, vol: 1.2, bend: 0.14, ref: 3, roll: 0.8, send: 0.25,
    play(S, dest) {
      let t = S.now + 0.005;
      for (let i = 0, n = 5 + Math.floor(rnd() * 3); i < n; i++) {
        const last = i === n - 1, v = last ? 1 : 0.35 + 0.35 * rnd();
        S.noise({ bp: 1100 + rnd() * 1300, q: 2, dur: last ? 0.05 : 0.02 + rnd() * 0.012, a: 0.0008, vol: 1.3 * v, t, dest });
        S.noise({ hp: 3600, dur: 0.01, a: 0.0005, vol: 0.4 * v, t, dest });
        S.tone({ f0: 330 + rnd() * 140, f1: 185, dur: last ? 0.09 : 0.045, a: 0.001, vol: 0.55 * v, t, dest });
        t += 0.024 + rnd() * rnd() * 0.12;
      }
    },
  },
  /** Lampara que se apaga: el filamento tintinea y el zumbido se corta. */
  lamp: {
    dur: 0.4, takes: 3, vol: 2.2, bend: 0.2, ref: 2.6, roll: 0.9, send: 0.2,
    play(S, dest) {
      S.noise({ hp: 4800, dur: 0.035, vol: 0.5, a: 0.001, dest });
      S.tone({ f0: 3150, f1: 2960, dur: 0.34, vol: 0.09, a: 0.001, dest });
      S.tone({ f0: 4730, dur: 0.2, vol: 0.045, a: 0.001, dest });
      S.tone({ type: "square", f0: 120, f1: 55, dur: 0.17, vol: 0.2, lp: 900, dest });
      S.noise({ kind: "brown", lp: 520, dur: 0.1, vol: 0.55, a: 0.002, dest });
    },
  },
  /** Portazo de chapa: el golpe, y la hoja que se queda temblando. */
  bang: {
    dur: 1.35, takes: 3, vol: 4.6, bend: 0.24, ref: 3, roll: 0.8, send: 0.5,
    play(S, dest) {
      S.noise({ kind: "brown", lp: 700, dur: 0.4, vol: 1, a: 0.002, dest });
      S.noise({ kind: "pink", bp: 480, q: 0.7, dur: 0.16, vol: 1.6, a: 0.001, dest });
      S.tone({ f0: 130, f1: 40, dur: 0.35, vol: 0.9, a: 0.002, dest });
      S.noise({ bp: 2400, q: 3, dur: 0.1, vol: 0.3, dest });
      for (const [f, vol] of [[327, 0.1], [541, 0.08], [842, 0.06], [1390, 0.03]]) S.tone({ f0: f * (0.97 + rnd() * 0.06), f1: f * 0.95, dur: 1.2, vol, a: 0.002, dest });
    },
  },
  /** Alguien habla en voz muy baja: silabas con su consonante y dos formantes de aire. No dice nada; el oido lo completa. */
  whisper: {
    dur: 1.9, takes: 4, vol: 0.47, bend: 0.22, ref: 1.4, roll: 1, send: 0.5,
    play(S, dest) {
      const vowels = [[320, 2300], [480, 1900], [760, 1350], [520, 950], [360, 800]];
      let t = S.now + 0.02;
      for (let i = 0, n = 5 + Math.floor(rnd() * 3); i < n; i++) {
        const [f1, f2] = vowels[Math.floor(rnd() * vowels.length)], d = 0.09 + rnd() * 0.1, v = (i ? 1 : 0.7) * (i === n - 1 ? 0.75 : 1), next = 0.8 + rnd() * 0.45;
        if (rnd() < 0.7) { S.noise({ bp: rnd() < 0.5 ? 5600 : 3400, q: 1.6, dur: 0.08 + rnd() * 0.05, a: 0.04, vol: 0.4 * v, t, dest }); t += 0.05; }
        S.noise({ kind: "pink", bp: f2, bp1: f2 * next, q: 5, dur: d * 1.25, a: d * 0.6, vol: 4 * v, t, dest });
        S.noise({ kind: "pink", bp: f1 * 1.5, bp1: f1 * 1.5 * next, q: 3.5, dur: d * 1.25, a: d * 0.6, vol: 1.7 * v, t, dest });
        t += d + (rnd() < 0.2 ? 0.16 : 0.015 + rnd() * 0.03);
      }
    },
  },
  /** Pulso calido que viene de la salida abierta: dice hacia donde esta. */
  beacon: {
    dur: 1.8, takes: 1, vol: 0.6, bend: 0.02, ref: 3, roll: 0.55, send: 0.5,
    play(S, dest) {
      S.tone({ f0: 98, f1: 90, dur: 1.7, vol: 0.4, a: 0.2, lp: 700, dest });
      S.tone({ type: "triangle", f0: 294, f1: 280, dur: 1.4, vol: 0.3, a: 0.28, lp: 900, t: S.now + 0.12, dest });
      S.tone({ type: "triangle", f0: 392, dur: 1.1, vol: 0.14, a: 0.3, lp: 1200, t: S.now + 0.3, dest });
    },
  },
  /** La valvula silba y golpea antes de soltar el vapor. */
  steamWarning: {
    dur: 1.25, takes: 2, vol: 1.2, bend: 0.1, ref: 2.2, roll: 0.9, send: 0.3,
    play(S, dest) {
      S.tone({ type: "triangle", f0: 620, f1: 1850, dur: 1.15, vol: 0.14, a: 0.15, lp: 3200, dest });
      S.noise({ bp: 2400, bp1: 4200, q: 4.5, dur: 1.2, vol: 0.32, a: 0.2, dest });
      for (let i = 0; i < 3; i++) S.tone({ f0: 180 + i * 35, f1: 75, dur: 0.09, vol: 0.35, t: S.now + i * 0.28, dest });
    },
  },
  /** Golpe metalico de la valvula y chorro denso de vapor. */
  steamBurst: {
    dur: 2.7, takes: 2, vol: 1.5, bend: 0.12, ref: 2.6, roll: 0.85, send: 0.3,
    play(S, dest) {
      S.tone({ f0: 145, f1: 42, dur: 0.28, vol: 0.75, a: 0.003, dest });
      S.noise({ kind: "white", bp: 1800, bp1: 1100, q: 1.4, dur: 2.6, vol: 0.65, a: 0.02, dest });
      S.noise({ kind: "pink", hp: 2600, dur: 2.2, vol: 0.38, a: 0.05, dest });
    },
  },
  /** Salta el disyuntor: chispa, golpe de palanca y el transformador que se muere. */
  breaker: {
    dur: 1.25, takes: 1, vol: 2.6, bend: 0.12, ref: 3, roll: 0.7, send: 0.5,
    play(S, dest) {
      S.noise({ hp: 2400, dur: 0.16, vol: 0.55, a: 0.002, dest });
      S.tone({ type: "sawtooth", f0: 140, f1: 48, dur: 0.24, vol: 0.65, lp: 900, dest });
      S.tone({ type: "sawtooth", f0: 380, f1: 28, dur: 1.15, vol: 0.28, lp: 800, a: 0.04, dest });
      S.tone({ f0: 54, f1: 22, dur: 1.2, vol: 0.4, dest });
    },
  },
  /** Roce sordo de muros de hormigon: un pasillo ha cambiado a tu espalda. */
  mazeShift: {
    dur: 1.2, takes: 2, vol: 1.4, bend: 0.14, ref: 2.5, roll: 0.8, send: 0.6,
    play(S, dest) {
      S.noise({ kind: "brown", lp: 240, dur: 1.1, vol: 0.3, a: 0.08, dest });
      S.tone({ type: "triangle", f0: 62, f1: 31, dur: 1.05, vol: 0.22, a: 0.06, lp: 180, dest });
      S.noise({ kind: "pink", bp: 340, bp1: 180, q: 3, dur: 0.85, vol: 0.35, a: 0.1, dest });
      S.noise({ kind: "pink", bp: 760, bp1: 420, q: 1.6, dur: 1, vol: 0.4, a: 0.12, dest });
    },
  },
};

export function bakeSpots(S: Synth): void {
  for (const k of Object.keys(SPOTS) as SpotKind[]) bakeRecipe(S, k, SPOTS[k]);
}

export function playSpot(S: Synth, kind: SpotKind, x: number, y: number, z: number): void {
  playRecipe(S, kind, SPOTS[kind], S.sfx, [x, y, z]);
}
