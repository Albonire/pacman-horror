// Sonidos frecuentes que se pre-renderizan una vez (OfflineAudioContext) y despues se reproducen con 2 nodos en
// lugar de 8 a 16. Cada "receta" sirve para las dos vias: sintesis en vivo (mientras el sonido aun no esta listo o
// si el navegador no permite renderizar fuera de linea) y pre-renderizado (volumen 1, el volumen real se aplica al
// reproducir). Asi el sonido es el mismo en ambos casos.

import type { Synth } from "./synth";

const rnd = Math.random;

type Dest = AudioNode | undefined;

function stepRecipe(S: Synth, v: number, click: boolean, dest?: Dest): void {
  S.noise({ kind: "brown", lp: 380, dur: 0.1, vol: v, a: 0.004, dest });
  S.tone({ f0: 88, f1: 52, dur: 0.09, vol: v * 0.9, dest });
  S.noise({ kind: "pink", bp: 560, q: 0.8, dur: 0.055, a: 0.002, vol: v * 2, dest });
  if (click) S.noise({ bp: 1300, q: 0.9, dur: 0.045, vol: v * 0.3, send: 0.1, dest });
}

export function wakaRecipe(S: Synth, up: boolean, detune: number, t = S.now, dest?: Dest): void {
  const f0 = up ? 250 : 470, f1 = up ? 470 : 250;
  S.tone({ type: "square", f0, f1, dur: 0.085, vol: 0.2, lp: 1700, a: 0.003, detune, t, dest });
  S.noise({ bp: 1600 + rnd() * 700, q: 1.3, dur: 0.07, vol: 0.3, a: 0.002, send: 0.1, t, dest });
  S.noise({ kind: "brown", lp: 420, dur: 0.1, vol: 0.55, a: 0.003, t, dest });
  S.tone({ f0: 112, f1: 58, dur: 0.1, vol: 0.4, t, dest });
}

function heartbeatRecipe(S: Synth, s: number): void {
  for (const [at, v, f] of [[0, 1, 1], [0.19, 0.72, 0.86]]) {
    const t = S.now + at;
    S.tone({ f0: 58 * f, f1: 38 * f, dur: 0.18, vol: 0.4 * v * s, lp: 180, a: 0.012, t, dest: S.voice });
    // unos altavoces de portatil no bajan de 150 Hz: sin el golpe de la valvula ahi no hay latido
    S.tone({ type: "triangle", f0: 330 * f, f1: 150 * f, dur: 0.075, vol: 0.34 * v * s, lp: 700, a: 0.006, t, dest: S.voice });
    S.noise({ kind: "brown", bp: 300 * f, q: 0.8, dur: 0.085, vol: 1.5 * v * s, a: 0.006, t, dest: S.voice });
  }
}

function gaspRecipe(S: Synth): void {
  S.noise({ kind: "pink", bp: 500, bp1: 1500, q: 1.6, dur: 0.42, a: 0.03, vol: 0.55 });
  S.noise({ kind: "pink", bp: 1200, bp1: 600, q: 2, dur: 0.3, a: 0.02, t: S.now + 0.18, vol: 0.3 });
  S.tone({ f0: 90, f1: 40, dur: 0.18, vol: 0.5, lp: 220, a: 0.004 });
}

function ghostStepRecipe(S: Synth, vol: number, dest: Dest, send: number): void {
  S.noise({ kind: "brown", lp: 520, hp: 40, dur: 0.16, a: 0.004, vol: 0.5 * vol, dest, send });
  S.tone({ f0: 70, f1: 38, dur: 0.14, a: 0.003, vol: 0.34 * vol, lp: 220, dest });
  S.noise({ kind: "pink", bp: 480, q: 0.9, dur: 0.07, a: 0.003, vol: 0.4 * vol, dest });
  // arrastre humedo entre paso y paso
  S.noise({ kind: "pink", bp: 900, bp1: 350, q: 1.4, dur: 0.22, a: 0.05, vol: 0.12 * vol, t: S.now + 0.12, dest, send: send * 1.5 });
}

/**
 * Bus que tiembla a `rate` veces por segundo. Entre 40 y 80 Hz el oido no oye un ritmo sino aspereza, la misma que separa
 * un grito de una voz fuerte: es lo que hace que un sonido suene a alarma aunque no sea mas alto.
 */
function roughBus(S: Synth, dest: AudioNode, rate: number, depth: number, dur: number): GainNode {
  const g = S.ctx.createGain(), lfo = S.ctx.createOscillator(), k = S.ctx.createGain();
  g.gain.value = 1 - depth / 2;
  lfo.frequency.value = rate;
  k.gain.value = depth / 2;
  lfo.connect(k); k.connect(g.gain); g.connect(dest);
  lfo.start(); lfo.stop(S.now + dur);
  lfo.onended = () => { for (const n of [g, lfo, k]) { try { n.disconnect(); } catch { /* ya suelto */ } } };
  return g;
}

/** Acorde disonante aspero, latigazo de aire y sub-grave. */
function scareHitRecipe(S: Synth, dest: AudioNode): void {
  const rough = roughBus(S, dest, 66 + rnd() * 8, 0.75, 0.5);
  [233.1, 246.9, 277.2, 349.2, 370, 466.2].forEach((f, i) => S.tone({ type: "sawtooth", f0: f * 2.3, f1: f * 1.65, dur: 0.32, vol: 0.19, lp: 4200, a: 0.001, detune: (i - 2.5) * 18, dest: rough }));
  S.noise({ hp: 750, dur: 0.25, vol: 0.92, a: 0.001, dest });
  S.tone({ f0: 108, f1: 24, dur: 0.42, vol: 1, a: 0.001, dest });
  S.tone({ type: "square", f0: 3800, f1: 1350, dur: 0.14, vol: 0.14, a: 0.001, dest: rough });
}

/** Parte sintetica del estallido de la cara a pantalla completa (la muestra del grito va aparte, ver `sfx.screamerFlash`). */
function screamerRecipe(S: Synth, dest: AudioNode): void {
  const t = S.now, rough = roughBus(S, dest, 58 + rnd() * 14, 0.6, 0.45);
  // golpe en el pecho, con un doble pulso grave que hace vibrar el chasis de un movil
  S.tone({ f0: 145, f1: 24, dur: 0.36, vol: 1, a: 0.001, dest });
  S.tone({ type: "triangle", f0: 280, f1: 38, dur: 0.26, vol: 0.95, a: 0.001, dest });
  S.tone({ f0: 54, f1: 36, dur: 0.14, vol: 1, a: 0.001, dest });
  S.tone({ type: "triangle", f0: 108, f1: 68, t: t + 0.13, dur: 0.18, vol: 0.95, a: 0.001, dest });
  S.noise({ hp: 680, dur: 0.26, vol: 1, a: 0.001, dest });
  S.noise({ kind: "pink", bp: 2950, bp1: 1350, q: 2.8, dur: 0.28, vol: 0.88, a: 0.001, dest });
  // chirrido punzante del primer instante
  S.tone({ type: "sawtooth", f0: 5200, f1: 2600, dur: 0.12, vol: 0.32, a: 0.0005, hp: 2200, dest });
  S.tone({ type: "square", f0: 3850, f1: 1950, dur: 0.15, vol: 0.24, a: 0.0005, bp: 3200, q: 4.5, dest });
  S.noise({ hp: 4200, dur: 0.09, vol: 0.45, a: 0.0005, dest });
  // chillido por formantes distorsionados y un racimo de tritonos, los dos asperos
  S.formantVoice({ f0: 840, f1: 2750, dur: 0.3, vol: 1.05, a: 0.002, formants: [[1050, 3.2, 1.5], [2350, 4, 1.4], [3650, 4.8, 1.1]], dist: true, vibRate: 46, vibDepth: 175, noiseMix: 0.45, dest: rough, send: 0 });
  S.formantVoice({ t: t + 0.008, f0: 1580, f1: 3450, dur: 0.26, vol: 0.9, a: 0.002, formants: [[1480, 4.5, 1.4], [2980, 5.5, 1.2], [4300, 6, 0.9]], dist: true, vibRate: 54, vibDepth: 190, noiseMix: 0.38, dest: rough, send: 0 });
  [293.7, 311.1, 415.3, 587.3, 830.6, 1174.7].forEach((f, i) => S.tone({ type: "sawtooth", f0: f * 2.1, f1: f * 1.45, dur: 0.26, vol: 0.2, lp: 4800, a: 0.001, detune: (i - 2.5) * 22, dest: rough }));
}

/** Pinchazo de cuerdas: segundas menores que se cierran, asperas, con un golpe grave debajo. */
function stingerRecipe(S: Synth, dest: AudioNode): void {
  const rough = roughBus(S, dest, 47 + rnd() * 9, 0.5, 1.2);
  [233.1, 246.9, 311.1, 349.2, 698.5, 740].forEach((f, i) => S.tone({ type: "sawtooth", f0: f, f1: f * 1.03, dur: 1.1, vol: i < 4 ? 0.14 : 0.06, lp: 2600, a: 0.014, detune: (i - 1.5) * 6, dest: rough }));
  S.noise({ kind: "pink", bp: 900, bp1: 260, q: 0.8, dur: 0.28, vol: 0.5, a: 0.002, dest });
  S.tone({ f0: 55, f1: 30, dur: 0.9, vol: 0.5, dest });
  S.noise({ kind: "brown", lp: 250, dur: 0.6, vol: 0.35, dest });
}

/** Reproduce la version pre-renderizada de `key` o, si aun no esta, la sintetiza en vivo con el mismo volumen. */
export function playOr(S: Synth, key: string, vol: number, dest: AudioNode, live: () => void, rate = 1, send = 0, t?: number): void {
  if (S.playBaked(key, { vol, dest, rate, send, t })) return;
  const trim = S.trim;
  S.trim = trim * vol;
  try { live(); } finally { S.trim = trim; }
}

export function stinger(S: Synth, s: number): void { playOr(S, "stinger", s, S.sfx, () => stingerRecipe(S, S.sfx), 0.94 + rnd() * 0.14, 0.4); }
export function scareHit(S: Synth, s: number): void { playOr(S, "scareHit", s, S.sfx, () => scareHitRecipe(S, S.sfx), 0.93 + rnd() * 0.14, 0.25); }
export function screamer(S: Synth, s: number): void { playOr(S, "screamer", s, S.voice, () => screamerRecipe(S, S.voice), 0.95 + rnd() * 0.12, 0.2); }

/** Paso del jugador. */
export function step(S: Synth, running: boolean): void {
  const v = running ? 0.5 : 0.33;
  const click = running || rnd() < 0.3;
  if (S.playBaked(click ? "stepRun" : "stepWalk", { vol: v, rate: 0.94 + rnd() * 0.12 })) return;
  stepRecipe(S, v, click);
}

/** Las dos notas del "waka" (sin la nota grave rara, que sigue siendo en vivo). */
export function waka(S: Synth, up: boolean, creep: number): void {
  const cents = (rnd() - 0.5) * 70 * creep;
  if (S.playBaked(up ? "wakaUp" : "wakaDown", { vol: 1, rate: Math.pow(2, cents / 1200) })) return;
  wakaRecipe(S, up, cents);
}

/** Un latido doble (bus de voz). */
export function heartbeat(S: Synth, s: number): void {
  if (S.playBaked("heartbeat", { vol: s, dest: S.voice })) return;
  heartbeatRecipe(S, s);
}

/** Jadeo al esconderse. */
export function gasp(S: Synth): void {
  if (S.playBaked("gasp", { vol: 1 })) return;
  gaspRecipe(S);
}

/** Paso arrastrado de un fantasma hacia el panner `dest`. */
export function ghostStep(S: Synth, vol: number, dest: AudioNode): void {
  if (S.playBaked("ghostStep", { vol, dest, send: 0.12, rate: 0.92 + rnd() * 0.16 })) return;
  ghostStepRecipe(S, vol, dest, 0.12);
}

const KEYS = ["stepWalk", "stepRun", "wakaUp", "wakaDown", "heartbeat", "gasp", "ghostStep", "screamer", "scareHit", "stinger"] as const;

/** Encola el pre-renderizado de todos los sonidos (uno a uno, en segundo plano). */
export function bakeAll(S: Synth): void {
  S.bake("stepWalk", 0.13, 4, (s) => stepRecipe(s, 1, false));
  S.bake("stepRun", 0.13, 4, (s) => stepRecipe(s, 1, true));
  S.bake("wakaUp", 0.15, 3, (s) => wakaRecipe(s, true, 0));
  S.bake("wakaDown", 0.15, 3, (s) => wakaRecipe(s, false, 0));
  S.bake("heartbeat", 0.45, 2, (s) => heartbeatRecipe(s, 1));
  S.bake("gasp", 0.55, 2, (s) => gaspRecipe(s));
  S.bake("ghostStep", 0.4, 4, (s) => ghostStepRecipe(s, 1, undefined, 0));
  // los sustos en vivo son decenas de nodos naciendo en el mismo instante: justo cuando menos puede fallar el sonido
  S.bake("screamer", 0.45, 3, (s) => screamerRecipe(s, s.voice));
  S.bake("scareHit", 0.48, 3, (s) => scareHitRecipe(s, s.sfx));
  S.bake("stinger", 1.15, 2, (s) => stingerRecipe(s, s.sfx));
}

/** Cuantos sonidos pre-renderizados estan listos. */
export function bakedReady(S: Synth): number {
  return KEYS.filter((k) => S.hasBaked(k)).length;
}
