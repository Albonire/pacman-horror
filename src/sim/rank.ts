// Rango de fin de nivel. Funcion pura: premia no morir, ir ligero, encadenar nodos y arriesgarse.

export type Rank = "S" | "A" | "B" | "C" | "D";
export const RANKS: readonly Rank[] = ["D", "C", "B", "A", "S"];

export interface RankInput {
  deaths: number;
  timeSeconds: number;
  totalDots: number;
  /** Mejor multiplicador de racha alcanzado (1..5). */
  bestStreak: number;
  ghostsEaten: number;
  nearMisses: number;
  /** Cintas del nivel ya archivadas (0..3), de esta partida o de otra. */
  tapes: number;
}

export interface RankResult { rank: Rank; points: number; par: number }

/** Tiempo de referencia: recorrer cada nodo andando, mas los rodeos y los sustos. */
export function parTime(totalDots: number): number { return Math.round(45 + totalDots * 1.05); }

const SURVIVAL = [40, 22, 10, 0];

export function rankOf(r: RankInput): RankResult {
  const par = parTime(r.totalDots);
  const survival = SURVIVAL[Math.min(SURVIVAL.length - 1, Math.max(0, r.deaths))];
  const time = 25 * Math.max(0, Math.min(1, 1 - (r.timeSeconds - par) / par));
  const streak = 15 * Math.max(0, Math.min(1, (r.bestStreak - 1) / 4));
  const hunt = 10 * Math.min(1, r.ghostsEaten / 5);
  const nerve = Math.min(10, r.nearMisses * 2 + r.tapes * 2);
  const points = Math.round(survival + time + streak + hunt + nerve);
  const rank: Rank = points >= 86 ? "S" : points >= 72 ? "A" : points >= 54 ? "B" : points >= 36 ? "C" : "D";
  return { rank, points, par };
}

export function bestRank(a: Rank | undefined, b: Rank): Rank {
  return a && RANKS.indexOf(a) >= RANKS.indexOf(b) ? a : b;
}
