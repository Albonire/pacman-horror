// Sonidos sueltos escritos como recetas: se calculan una vez en segundo plano, con todas sus tomas a la misma sonoridad, y
// despues cuestan tres o cuatro nodos en vez de decenas. El volumen con que se oyen depende solo de `vol` y de la distancia.

import type { Synth } from "./synth";

export type Place = readonly [number, number, number];

export interface Recipe {
  /** Lo que dura como mucho, y cuantas tomas se preparan. */
  dur: number;
  takes: number;
  vol: number;
  /** Cuanto varia el tono de una vez a otra. */
  bend: number;
  /** Distancia a la que empieza a perderse y como de deprisa. Sin esto suena dentro de la cabeza. */
  ref?: number;
  roll?: number;
  /** Reverberacion, sin atenuar por la distancia: lo lejano se oye mas en el eco que en directo. */
  send?: number;
  play(S: Synth, dest: AudioNode): void;
}

export function bakeRecipe(S: Synth, key: string, r: Recipe): void { S.bake(key, r.dur, r.takes, (s) => r.play(s, s.sfx), true); }

/** Devuelve la ganancia por la que sale. Si aun no esta calculado (los primeros segundos de la primera partida) no suena. */
export function playRecipe(S: Synth, key: string, r: Recipe, bus: AudioNode, at?: Place, done?: () => void): GainNode | null {
  const pn = at && r.ref ? S.panner(at[0], at[1], at[2], r.ref, r.roll) : null;
  const g = S.playBaked(key, { vol: r.vol, rate: 1 + (Math.random() - 0.5) * r.bend, send: r.send, dest: pn ?? bus, done: () => { pn?.disconnect(); done?.(); } });
  if (g) pn?.connect(bus);
  return g;
}
