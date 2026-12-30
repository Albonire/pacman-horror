// Sonidos de pavor: voces en las paredes, arrastres de metal, aranazos, una nana lejana, respiracion pegada a la nuca, alguien
// que mastica nodos en otro pasillo... No sirven de aviso de nada: existen solo para que el jugador no se sienta nunca a solas.
//
// Son recetas (ver `recipe.ts`): sintetizada en vivo, la nana sola eran mas de cien nodos naciendo a la vez.

import type { ThemeId } from "../config/campaign";
import type { FearPhase } from "../engine/pacing";
import { wakaRecipe } from "./baked";
import { CALLS } from "./calls";
import { bakeRecipe, playRecipe, type Place, type Recipe } from "./recipe";
import type { Synth } from "./synth";

const rnd = Math.random;
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];

export type DreadKind =
  | "moan" | "choir" | "scrape" | "scratch" | "lullaby" | "throb" | "inhale"
  | "farScream" | "creak" | "behind" | "knock" | "radio" | "chew"
  // solo a peticion del director de sustos
  | "rushing" | "scurry" | "tick"
  // la del lugar (ver calls.ts)
  | "call";

/** En calma, cosas lejanas; cuando el ambiente aprieta, cosas en la pared de al lado. Tras un susto, nada: el silencio es suyo. */
const POOLS: Record<"calm" | "build", readonly (readonly [DreadKind, number])[]> = {
  calm: [["moan", 12], ["choir", 8], ["chew", 9], ["lullaby", 8], ["farScream", 5], ["radio", 7], ["throb", 7], ["creak", 6], ["scrape", 6]],
  build: [["scratch", 13], ["knock", 9], ["creak", 9], ["scrape", 9], ["inhale", 9], ["behind", 6], ["chew", 6], ["moan", 5], ["lullaby", 4]],
};

/** Distancias a las que nace y probabilidad de que sea a la espalda. */
interface Sound extends Recipe { from?: readonly [near: number, far: number, back: number] }

const SOUNDS: Record<Exclude<DreadKind, "call">, Sound> = {
  /** Voz humana larga y cansada tras una pared. */
  moan: {
    from: [5, 12, 0.4], ref: 2.5, roll: 1.1, dur: 4.2, takes: 2, vol: 1.65, bend: 0.2, send: 0.4,
    play(S, dest) {
      const f0 = 150 + rnd() * 50, dur = 3 + rnd();
      S.formantVoice({ f0, f1: f0 * (0.62 + rnd() * 0.2), dur, vol: 0.8, a: 0.5, formants: [[420, 7, 1], [800, 8, 0.7], [2400, 10, 0.2]], vibRate: 4.2, vibDepth: 40, noiseMix: 0.12, dest, send: 0 });
      S.formantVoice({ f0: f0 * 1.5, f1: f0, dur: dur * 0.85, t: S.now + 0.3, vol: 0.25, a: 0.6, formants: [[520, 7, 1], [1000, 8, 0.6]], vibRate: 5.1, vibDepth: 55, dest, send: 0 });
    },
  },
  /** Racimo de segundas menores que crece despacio y se corta. */
  choir: {
    dur: 7.6, takes: 1, vol: 0.32, bend: 0.1, send: 0.8,
    play(S, dest) {
      const root = 207.7, dur = 7.4;
      for (const [m, v] of [[1, 0.05], [1.0595, 0.045], [1.189, 0.04], [1.5, 0.035], [1.5874, 0.03]] as const) {
        for (const detune of [-6, 5]) S.tone({ type: "triangle", f0: root * m, dur, vol: v, a: dur * 0.65, detune, lp: 1500, dest, vibRate: 0.3 + rnd() * 0.4, vibDepth: 14 });
      }
      S.formantVoice({ f0: root, f1: root * 1.01, dur, vol: 0.12, a: dur * 0.6, formants: [[500, 6, 1], [1100, 8, 0.6]], vibRate: 5, vibDepth: 25, dest, send: 0 });
    },
  },
  /** Algo pesado que alguien arrastra sobre metal. */
  scrape: {
    from: [5, 12, 0.45], ref: 2, roll: 1.1, dur: 2.7, takes: 2, vol: 3.1, bend: 0.12,
    play(S, dest) {
      const dur = 2 + rnd() * 0.6;
      S.tone({ type: "sawtooth", f0: 95 + rnd() * 40, f1: 60 + rnd() * 30, dur, a: 0.15, vol: 0.46, lp: 1400, bp: 520, q: 1.8, dest });
      S.noise({ bp: 900, bp1: 2600, q: 5, dur, vol: 0.95, a: 0.2, dest });
      S.noise({ kind: "brown", lp: 260, dur, vol: 0.35, a: 0.25, dest });
    },
  },
  /** Aranazos rapidos dentro de la pared. */
  scratch: {
    from: [3, 8, 0.4], ref: 1.6, roll: 1.1, dur: 2.6, takes: 3, vol: 3, bend: 0.12,
    play(S, dest) {
      const t0 = S.now;
      for (let t = 0; t < 2.4;) {
        const d = 0.025 + rnd() * 0.05;
        S.noise({ hp: 2800, bp: 4200 + rnd() * 2400, q: 1.5, dur: d, vol: 0.4 + rnd() * 0.3, a: 0.003, t: t0 + t, dest });
        t += d + (rnd() < 0.2 ? 0.2 + rnd() * 0.3 : 0.015 + rnd() * 0.05);
      }
    },
  },
  /** Tarareo de nina, desafinado, muy lejos. */
  lullaby: {
    from: [9, 18, 0.3], ref: 3, roll: 0.9, dur: 5.3, takes: 1, vol: 1.7, bend: 0.08, send: 0.6,
    play(S, dest) {
      let t = S.now;
      for (const [i, f] of [329.6, 392, 329.6, 293.7, 246.9, 261.6, 293.7, 246.9].entries()) {
        const d = 0.55 + (i % 4 === 3 ? 0.4 : 0), f0 = f * (1 + (rnd() - 0.5) * 0.025);
        S.formantVoice({ f0, f1: f0 * 0.995, dur: d, t, vol: 0.2, a: 0.07, formants: [[320, 8, 1], [820, 9, 0.35]], vibRate: 5.5, vibDepth: 28, dest, send: 0 });
        t += d * 0.95;
      }
    },
  },
  /** Dos graves casi iguales que laten: se sienten en el pecho mas que se oyen. */
  throb: {
    dur: 6, takes: 1, vol: 0.35, bend: 0.06,
    play(S, dest) {
      const dur = 5.9, a = dur * 0.4;
      for (const f of [41, 43.4]) S.tone({ f0: f, dur, a, vol: 0.09, lp: 120, dest });
      S.noise({ kind: "brown", lp: 90, dur, a, vol: 0.08, dest });
      // el mismo latido dos octavas y media mas arriba, para altavoces sin graves
      for (const f of [233, 236.4]) S.tone({ type: "triangle", f0: f, dur, a, vol: 0.05, lp: 900, dest });
    },
  },
  /** Una enorme inspiracion que crece y se corta en seco: silencio justo despues. */
  inhale: {
    dur: 3, takes: 2, vol: 0.6, bend: 0.2,
    play(S, dest) {
      const dur = 2.9, a = dur * 0.9;
      S.noise({ kind: "pink", bp: 600, bp1: 2800, q: 1.2, dur, a, vol: 0.75, dest });
      S.noise({ kind: "pink", bp: 3000, bp1: 5200, q: 3, dur, a, vol: 0.12, dest });
      S.tone({ type: "sawtooth", f0: 70, f1: 130, dur, a, vol: 0.08, lp: 400, dest });
    },
  },
  /** Un grito humano lejano que no ayuda a nadie. */
  farScream: {
    from: [12, 22, 0.3], ref: 3, roll: 0.8, dur: 1.6, takes: 2, vol: 2.8, bend: 0.15, send: 0.8,
    play(S, dest) {
      const f0 = 520 + rnd() * 200;
      S.formantVoice({ f0, f1: f0 * 1.7, dur: 1.5, vol: 0.5, a: 0.04, formants: [[900, 7, 1], [1700, 9, 0.9], [3100, 10, 0.6]], dist: true, vibRate: 9, vibDepth: 60, noiseMix: 0.1, dest, send: 0 });
      S.noise({ hp: 1500, dur: 1.2, vol: 0.14, a: 0.05, dest });
    },
  },
  /** Puerta que se abre sola. */
  creak: {
    from: [5, 11, 0.4], ref: 2, roll: 1.1, dur: 2.2, takes: 3, vol: 2.8, bend: 0.2,
    play(S, dest) {
      const dur = 1.5 + rnd() * 0.6;
      S.tone({ type: "sawtooth", f0: 180 + rnd() * 60, f1: 340 + rnd() * 120, dur, a: 0.1, vol: 0.5, bp: 700, q: 4, vibRate: 11, vibDepth: 70, dest });
      S.tone({ type: "square", f0: 320, f1: 520, dur: dur * 0.8, a: 0.2, vol: 0.1, lp: 1400, dest });
      S.noise({ bp: 1500, bp1: 600, q: 8, dur, vol: 0.3, a: 0.2, dest });
    },
  },
  /** Alguien respira pegado a tu nuca: entra aire, sale con un poco de garganta. */
  behind: {
    from: [0.9, 0.9, 1], ref: 0.9, roll: 1.4, dur: 7, takes: 2, vol: 0.7, bend: 0.14,
    play(S, dest) {
      let t = S.now + 0.05;
      for (let i = 0; i < 3; i++) {
        const inh = 0.75 + rnd() * 0.15, exh = 1.05 + rnd() * 0.2;
        S.noise({ kind: "pink", t, dur: inh, a: inh * 0.6, vol: 0.55, bp: 700, bp1: 1600, q: 1.2, dest });
        S.noise({ kind: "pink", t: t + inh * 0.95, dur: exh, a: exh * 0.2, vol: 0.7, bp: 1150, bp1: 450, q: 1.3, dest });
        S.tone({ type: "sawtooth", f0: 98, f1: 72, t: t + inh * 0.95, dur: exh, a: exh * 0.2, vol: 0.11, lp: 900, bp: 420, q: 0.8, dest });
        t += inh + exh + 0.2 + rnd() * 0.15;
      }
    },
  },
  /** Tres golpes lentos desde dentro de una pared. */
  knock: {
    from: [4, 9, 0.3], ref: 2, roll: 1.1, dur: 2, takes: 2, vol: 3.2, bend: 0.24,
    play(S, dest) {
      const gap = 0.6 + rnd() * 0.25;
      for (let i = 0; i < 3; i++) {
        const t = S.now + i * gap;
        S.noise({ kind: "brown", lp: 500, dur: 0.18, vol: 0.6, a: 0.002, t, dest });
        S.noise({ kind: "pink", bp: 420, q: 0.9, dur: 0.07, vol: 1.1, a: 0.001, t, dest });
        S.tone({ f0: 140, f1: 55, dur: 0.2, vol: 0.45, a: 0.002, t, dest });
      }
    },
  },
  /** Radio mal sintonizada con una voz que casi dice algo. */
  radio: {
    from: [4, 9, 0.4], ref: 2, roll: 1.1, dur: 3.4, takes: 2, vol: 1.8, bend: 0.12,
    play(S, dest) {
      const t = S.now;
      S.noise({ bp: 1800, q: 0.7, dur: 3.2, vol: 0.2, a: 0.2, dest });
      for (let i = 0, at = t + 0.3; i < 6; i++) {
        const d = 0.18 + rnd() * 0.2;
        S.formantVoice({ f0: 110 + rnd() * 40, f1: 100 + rnd() * 40, dur: d, t: at, vol: 0.22, a: 0.02, formants: [[pick([350, 500, 700]), 8, 1], [pick([1100, 1700, 2200]), 10, 0.7]], vibRate: 0, dest, send: 0 });
        at += d + 0.08;
      }
      S.tone({ f0: 1000, dur: 0.08, vol: 0.03, t: t + 3.25, dest });
    },
  },
  /** Alguien come nodos en otro pasillo. No eres tu: va mas despacio, y mastica con la boca abierta. */
  chew: {
    from: [6, 13, 0.6], ref: 2.4, roll: 1, dur: 3.4, takes: 2, vol: 1.65, bend: 0.1, send: 0.35,
    play(S, dest) {
      const t0 = S.now, n = 6 + Math.floor(rnd() * 3);
      for (let k = 0, t = 0; k < n && t < 3; k++) {
        wakaRecipe(S, k % 2 === 0, -430 - k * 14, t0 + t, dest);
        S.noise({ kind: "pink", bp: 900, bp1: 420, q: 1.6, dur: 0.16, a: 0.05, vol: 0.5, t: t0 + t + 0.1, dest });
        t += 0.34 + rnd() * 0.05 + (rnd() < 0.18 ? 0.35 : 0);
      }
    },
  },
  /** Algo que viene corriendo: crece sin parar y se corta en seco. Lo que sube de volumen se oye venir hacia uno. */
  rushing: {
    from: [8, 12, 0.5], ref: 5, roll: 0.6, dur: 1.15, takes: 2, vol: 2.7, bend: 0,
    play(S, dest) {
      const dur = 1.12, a = dur * 0.95, t0 = S.now;
      S.noise({ kind: "brown", lp: 700, dur, a, vol: 1.4, dest });
      S.noise({ kind: "pink", bp: 380, bp1: 2100, q: 1.3, dur, a, vol: 2.4, dest });
      S.formantVoice({ f0: 74, f1: 230, dur, a, vol: 1.7, formants: [[420, 4, 1], [980, 6, 0.9], [2300, 8, 0.5]], dist: true, vibRate: 43, vibDepth: 130, noiseMix: 0.25, dest, send: 0 });
      for (let k = 0, t = 0; t < dur - 0.06; k++, t += 0.18 - k * 0.01) {
        const v = 0.25 + t * 0.9;
        S.noise({ kind: "brown", lp: 520, dur: 0.09, a: 0.002, vol: v, t: t0 + t, dest });
        S.noise({ kind: "pink", bp: 620, q: 0.9, dur: 0.06, a: 0.001, vol: v * 1.3, t: t0 + t, dest });
      }
    },
  },
  /** Pies descalzos que se alejan deprisa. */
  scurry: {
    from: [3, 8, 0.5], ref: 2.4, roll: 1, dur: 0.8, takes: 2, vol: 1.85, bend: 0.15,
    play(S, dest) {
      for (let k = 0, t = S.now; k < 7; k++, t += 0.08 + rnd() * 0.025) {
        const v = 1 - k * 0.11;
        S.noise({ kind: "brown", lp: 900, dur: 0.05, a: 0.002, vol: v, t, dest });
        S.noise({ kind: "pink", bp: 1300, q: 1, dur: 0.035, a: 0.001, vol: v * 1.2, t, dest });
      }
    },
  },
  /** Una vertebra que cruje. */
  tick: {
    from: [3, 8, 0.5], ref: 2, roll: 1, dur: 0.3, takes: 4, vol: 2, bend: 0.25,
    play(S, dest) {
      for (let k = 0, t = S.now, n = 2 + Math.floor(rnd() * 3); k < n; k++, t += 0.03 + rnd() * 0.04) {
        S.noise({ bp: 1500 + rnd() * 1300, q: 2.4, dur: 0.014, a: 0.0005, vol: 0.9, t, dest });
        S.tone({ f0: 420, f1: 190, dur: 0.022, a: 0.0005, vol: 0.45, t, dest });
      }
    },
  },
};

/** Encola el calculo de todos (uno a uno, en segundo plano): primero los que piden los sustos. */
export function bakeDread(S: Synth): void {
  type K = keyof typeof SOUNDS;
  const first: K[] = ["behind", "rushing", "tick", "scurry", "inhale", "scratch", "knock"];
  for (const k of [...first, ...(Object.keys(SOUNDS) as K[]).filter((k) => !first.includes(k))]) bakeRecipe(S, `dread:${k}`, SOUNDS[k]);
}

export interface DreadState {
  dt: number;
  tension: number; // 0..1
  chasing: boolean;
  listener: { x: number; z: number; fx: number; fz: number };
  /** 0 = sin sustos de audio; 1 = normal; >1 mas frecuentes. */
  intensity: number;
  phase?: FearPhase;
}

/** Un sitio cualquiera alrededor del jugador (`back`: probabilidad de que sea a su espalda; 1, justo detras). */
function around({ x, z, fx, fz }: DreadState["listener"], min: number, max: number, back: number): Place {
  const behind = rnd() < back, spread = back === 1 ? 0 : behind ? 1.6 : Math.PI * 1.6;
  const a = Math.atan2(fz, fx) + (behind ? Math.PI : 0) + (rnd() - 0.5) * spread, d = min + rnd() * (max - min);
  return [x + Math.cos(a) * d, back === 1 ? 1 : 0.8 + rnd() * 1.2, z + Math.sin(a) * d];
}

export class Dread {
  private timer = 14;
  private bus: GainNode;
  private last: DreadKind[] = [];
  private active = 0;
  /** Lo que ha pedido el director y todavia suena. */
  private cued = new Set<GainNode>();
  private theme!: ThemeId;

  constructor(private S: Synth, theme: ThemeId) {
    const ctx = S.ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.9;
    this.bus.connect(S.master);
    const send = ctx.createGain(); send.gain.value = 0.6;
    this.bus.connect(send); send.connect(S.reverbSend);
    this.setTheme(theme);
  }

  update(s: DreadState): void {
    if (s.intensity <= 0) return;
    const phase = s.phase ?? "calm";
    if (phase === "peak" || phase === "relief") { this.timer = Math.max(this.timer, 5); return; }
    this.timer -= s.dt * (0.8 + s.tension * 0.9) * s.intensity;
    if (this.timer > 0) return;
    this.timer = phase === "build" ? 6 + rnd() * 7 : 11 + rnd() * 16;
    if (this.active > 2) return;
    const pool = POOLS[phase].filter(([k]) => !this.last.includes(k));
    let r = rnd() * pool.reduce((a, [, w]) => a + w, 0);
    let kind: DreadKind = "moan";
    for (const [k, w] of pool) { r -= w; if (r <= 0) { kind = k; break; } }
    this.last.unshift(kind);
    this.last.length = Math.min(this.last.length, 4);
    this.start(kind, s.listener);
  }

  /** Cambia de lugar. Solo se calcula su llamada, y no justo al entrar, que es cuando mas trabajo hay. */
  setTheme(theme: ThemeId): void {
    this.theme = theme;
    setTimeout(() => bakeRecipe(this.S, `call:${theme}`, CALLS[theme]), 2500);
  }

  /** Lo pide el director, en un sitio concreto o donde le toque. */
  play(kind: DreadKind, listener: DreadState["listener"], at?: Place): void {
    const g = this.start(kind, listener, at);
    if (g) this.cued.add(g);
  }

  /** Corta de golpe lo que haya pedido el director (te giras, y ya no respira nadie). */
  hush(): void {
    for (const g of this.cued) g.gain.setTargetAtTime(0, this.S.now, 0.025);
    this.cued.clear();
  }

  private start(kind: DreadKind, l: DreadState["listener"], at?: Place): GainNode | null {
    const r: Sound = kind === "call" ? { ...CALLS[this.theme], from: [6, 12, 0.5] } : SOUNDS[kind], key = kind === "call" ? `call:${this.theme}` : `dread:${kind}`;
    const g = playRecipe(this.S, key, r, this.bus, r.from && (at ?? around(l, ...r.from)), () => { this.active--; if (g) this.cued.delete(g); });
    if (g) this.active++;
    return g;
  }

  dispose(): void {
    try { this.bus.disconnect(); } catch { /* noop */ }
  }
}
