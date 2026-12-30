// Capas musicales adaptativas: dron desafinable por tension, la "sirena" estilo Pac-Man que sube con el progreso y la
// inquietud, que crece cuando algo esta a punto de pasar.

import type { Synth } from "./synth";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class Drone {
  private gain: GainNode;
  private filter: BiquadFilterNode;
  private oscs: OscillatorNode[] = [];
  /** Tritono y su vecina de semitono: solo suenan con peligro, donde hasta un altavoz pequeno las oye. */
  private readonly alarm: OscillatorNode[] = [];
  private alarmGain: GainNode;
  private lfo: OscillatorNode;
  private lfoGain: GainNode;

  constructor(private S: Synth, root = 55) {
    const ctx = S.ctx;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    this.gain.connect(S.music);
    this.filter = ctx.createBiquadFilter(); this.filter.type = "lowpass"; this.filter.frequency.value = 800;
    this.filter.connect(this.gain);
    const send = ctx.createGain(); send.gain.value = 0.4; this.gain.connect(send); send.connect(S.reverbSend);
    for (const mult of [1, 1.5, 2, 3]) {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = root * mult;
      const g = ctx.createGain(); g.gain.value = 0.12 / Math.sqrt(mult);
      o.connect(g); g.connect(this.filter); o.start();
      this.oscs.push(o);
    }
    this.alarmGain = ctx.createGain(); this.alarmGain.gain.value = 0;
    this.alarmGain.connect(this.filter);
    for (const mult of [Math.SQRT2 * 4, Math.SQRT2 * 4 * 1.0595]) {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = root * mult;
      o.connect(this.alarmGain); o.start();
      this.alarm.push(o);
    }
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 0.3;
    this.lfoGain = ctx.createGain(); this.lfoGain.gain.value = 0;
    this.lfo.connect(this.lfoGain);
    for (const o of [...this.oscs, ...this.alarm]) this.lfoGain.connect(o.detune);
    this.lfo.start();
  }

  private lastT = -1;

  /** Maximo 10 Hz y solo si el objetivo cambia mas de ~2 % (ver `Synth.ramp`): antes eran 5 llamadas a parametros por frame. */
  update(tension: number): void {
    const S = this.S, t = S.now;
    if (t - this.lastT < 0.1) return;
    this.lastT = t;
    S.ramp(this.gain.gain, 0.05 + tension * 0.2, 0.5);
    S.ramp(this.lfoGain.gain, tension * 95, 0.4);
    S.ramp(this.lfo.frequency, 0.2 + tension * 2.3, 0.4);
    S.ramp(this.filter.frequency, 600 + tension * 1500, 0.5);
    S.ramp(this.alarmGain.gain, 0.2 * Math.pow(clamp((tension - 0.4) / 0.6, 0, 1), 1.3), 0.5);
  }

  dispose(): void {
    for (const o of [...this.oscs, ...this.alarm, this.lfo]) { try { o.stop(); } catch { /* noop */ } }
    this.gain.disconnect();
  }
}

/**
 * Sirena de persecucion: un lamento grave que sube de tono segun los nodos devorados (como el original),
 * pero sucio y desafinado. Con poder activo cambia a un gemido rapido de fantasma asustado.
 */
export class Siren {
  private osc: OscillatorNode;
  private osc2: OscillatorNode;
  private lfo: OscillatorNode;
  private lfoGain: GainNode;
  private gain: GainNode;
  private filter: BiquadFilterNode;
  private blinkT = 0;

  constructor(private S: Synth) {
    const ctx = S.ctx;
    this.osc = ctx.createOscillator(); this.osc.type = "sawtooth"; this.osc.frequency.value = 110;
    this.osc2 = ctx.createOscillator(); this.osc2.type = "square"; this.osc2.frequency.value = 110; this.osc2.detune.value = 19;
    this.filter = ctx.createBiquadFilter(); this.filter.type = "lowpass"; this.filter.frequency.value = 620; this.filter.Q.value = 5;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.45;
    this.osc.connect(this.filter); this.osc2.connect(g2); g2.connect(this.filter);
    this.filter.connect(this.gain); this.gain.connect(S.music);
    const send = ctx.createGain(); send.gain.value = 0.45; this.gain.connect(send); send.connect(S.reverbSend);
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 1;
    this.lfoGain = ctx.createGain(); this.lfoGain.gain.value = 22;
    this.lfo.connect(this.lfoGain); this.lfoGain.connect(this.osc.frequency); this.lfoGain.connect(this.osc2.frequency);
    this.osc.start(); this.osc2.start(); this.lfo.start();
  }

  private lastT = -1;

  update(dt: number, s: { progress: number; chasing: boolean; tension: number; powered: boolean; powerLow: boolean }): void {
    const S = this.S, t = S.now;
    if (s.powered) {
      S.ramp(this.osc.frequency, 310, 0.1);
      S.ramp(this.osc2.frequency, 310, 0.1);
      S.ramp(this.lfo.frequency, 7.5, 0.1);
      S.ramp(this.lfoGain.gain, 95, 0.1);
      S.ramp(this.filter.frequency, 1100, 0.1);
      this.blinkT += dt;
      const blink = s.powerLow && Math.sin(this.blinkT * 22) > 0 ? 0.3 : 1;
      S.ramp(this.gain.gain, 0.06 * blink, 0.04);
      return;
    }
    if (t - this.lastT < 0.1) return;
    this.lastT = t;
    const base = 92 + 95 * clamp(s.progress, 0, 1);
    S.ramp(this.osc.frequency, base, 0.2);
    S.ramp(this.osc2.frequency, base, 0.2);
    S.ramp(this.lfo.frequency, 0.75 + s.progress * 1.1 + s.tension * 0.8, 0.3);
    S.ramp(this.lfoGain.gain, base * 0.2, 0.3);
    S.ramp(this.filter.frequency, 480 + s.tension * 520, 0.3);
    S.ramp(this.gain.gain, s.chasing ? 0.03 + s.tension * 0.04 : 0, 0.6);
  }

  dispose(): void {
    for (const o of [this.osc, this.osc2, this.lfo]) { try { o.stop(); } catch { /* noop */ } }
    this.gain.disconnect();
  }
}

/** Frecuencia de muestreo y duracion del bucle de la inquietud. Por encima de 4 kHz no lleva nada que se oiga. */
export const UNEASE_RATE = 16000, UNEASE_SECS = 12;

/**
 * Un racimo de notas que sube sin llegar nunca a ninguna parte (glissando de Risset): cada parcial sube una octava justa por
 * vuelta y entra y sale sin que se note, asi que el final encaja con el principio. Dos voces a un semitono y un temblor de
 * 40 Hz le quitan cualquier parecido con la musica.
 */
export function uneaseLoop(rate = UNEASE_RATE, secs = UNEASE_SECS): Float32Array<ArrayBuffer> {
  const n = Math.round(rate * secs), out = new Float32Array(n) as Float32Array<ArrayBuffer>, T = 4096, table = new Float32Array(T);
  for (let i = 0; i < T; i++) table[i] = Math.sin((i / T) * Math.PI * 2);
  for (const base of [55, 58.27]) {
    let phase = 0;
    // cada parcial empieza justo donde acaba el anterior: por eso el bucle no tiene costura
    for (let k = 0; k < 6; k++) {
      const f0 = base * 2 ** k;
      for (let i = 0; i < n; i += 64) {
        const o = Math.log2(f0 / 380) + i / n, amp = Math.exp(-o * o * 0.72), step = (f0 * 2 ** (i / n)) / rate;
        for (let j = i, end = Math.min(n, i + 64); j < end; j++) {
          out[j] += table[(phase * T) & (T - 1)] * amp;
          phase += step;
          if (phase >= 1) phase--;
        }
      }
    }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) { out[i] *= 0.7 + 0.3 * table[((i * 40 * T) / rate) & (T - 1)]; peak = Math.max(peak, Math.abs(out[i])); }
  for (let i = 0; i < n; i++) out[i] /= peak;
  return out;
}

let uneaseCache: Float32Array<ArrayBuffer> | null = null;

/** Lo que se oye cuando algo esta a punto de pasar: crece con la sospecha y se corta en seco con el golpe. Tres nodos. */
export class Unease {
  private readonly src: AudioBufferSourceNode;
  private readonly tone: BiquadFilterNode;
  private readonly gain: GainNode;
  private last = 0;

  constructor(private readonly S: Synth) {
    const { ctx } = S, data = (uneaseCache ??= uneaseLoop()), buf = ctx.createBuffer(1, data.length, UNEASE_RATE);
    buf.getChannelData(0).set(data);
    this.src = ctx.createBufferSource();
    this.src.buffer = buf;
    this.src.loop = true;
    this.tone = ctx.createBiquadFilter(); this.tone.type = "lowpass"; this.tone.frequency.value = 420;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    this.src.connect(this.tone); this.tone.connect(this.gain); this.gain.connect(S.music);
    this.src.start();
  }

  /** `squeeze` 0..1 (ver engine/pacing.ts). */
  update(squeeze: number): void {
    const cut = squeeze < this.last - 0.02;
    this.last = squeeze;
    this.S.ramp(this.gain.gain, squeeze * squeeze * 0.21, cut ? 0.025 : 0.6);
    this.S.ramp(this.tone.frequency, 420 + 2100 * squeeze * squeeze, 0.6);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* ya parado */ }
    this.gain.disconnect();
  }
}
