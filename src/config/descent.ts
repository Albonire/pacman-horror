// Descenso: modo sin fin. Cada piso sale de una semilla; entre pisos se firma un pacto (algo a favor, algo en contra).
// Todo es puro y determinista: misma semilla y mismos pactos, mismo descenso.

import type { LevelDef, ThemeId } from "./campaign";
import { CAMPAIGN } from "./campaign";
import type { DifficultyDef } from "./difficulty";
import { NO_MODS, type PlayerMods } from "../sim/simulation";
import { mulberry32, shuffle } from "../sim/rng";

/** Lo que un pacto puede tocar: dificultad, jugador y ficha del piso. */
export interface PactTarget { diff: DifficultyDef; mods: PlayerMods; level: LevelDef; livesNow: number }

export interface Pact {
  id: string;
  name: string;
  /** Lo que ganas y lo que pagas. */
  boon: string;
  price: string;
  /** Cuantas veces se puede firmar. */
  max: number;
  apply(t: PactTarget): void;
  /** Efecto inmediato sobre las vidas al firmarlo. */
  lives?: number;
}

export const PACTS: Pact[] = [
  { id: "vidrio", name: "PIERNAS DE VIDRIO", boon: "Corres un 14 % más rápido", price: "Te quedas sin aliento un 30 % antes", max: 2,
    apply: ({ diff, mods }) => { mods.runSpeed *= 1.14; diff.staminaDrain *= 1.3; } },
  { id: "polilla", name: "POLILLA", boon: "La linterna gasta la mitad", price: "Te ven desde 2 celdas más lejos", max: 2,
    apply: ({ diff }) => { diff.batteryDrain *= 0.5; diff.viewCells += 2; } },
  { id: "mandibula", name: "MANDÍBULA ROTA", boon: "El mordisco se recarga el doble de rápido y aturde más", price: "Morder cuesta el doble de aliento", max: 2,
    apply: ({ mods }) => { mods.biteCooldown *= 0.5; mods.biteStun += 0.7; mods.biteCost *= 2; } },
  { id: "sangre", name: "SANGRE FRÍA", boon: "Una vida más", price: "Ellos van un 5 % más rápido", max: 3, lives: 1,
    apply: ({ diff }) => { diff.ghostSpeed *= 1.05; } },
  { id: "gula", name: "GULA", boon: "La racha aguanta 1,4 s más", price: "Tus pasos se oyen un 30 % más lejos", max: 2,
    apply: ({ mods }) => { mods.streakTime += 1.4; mods.noise *= 1.3; } },
  { id: "trapo", name: "PIES DE TRAPO", boon: "Te oyen a la mitad de distancia", price: "Corres un 9 % más lento", max: 2,
    apply: ({ mods }) => { mods.noise *= 0.5; mods.runSpeed *= 0.91; } },
  { id: "orbe", name: "ORBE NEGRO", boon: "El poder dura un 40 % más", price: "Ellos te recuerdan 2 s más", max: 2,
    apply: ({ diff }) => { diff.frightTime *= 1.4; diff.memory += 2; } },
  { id: "moneda", name: "MONEDA FALSA", boon: "Puntuación ×1,5", price: "Pierdes una vida", max: 2, lives: -1,
    apply: ({ diff }) => { diff.scoreMult *= 1.5; } },
  { id: "cerilla", name: "CERILLA", boon: "Empiezas cada piso con 9 s de poder", price: "La linterna gasta un 40 % más", max: 2,
    apply: ({ diff, mods }) => { mods.startPower += 9; diff.batteryDrain *= 1.4; } },
  { id: "olvido", name: "OLVIDO", boon: "Ellos te olvidan en la mitad de tiempo", price: "Despiertan mucho antes", max: 2,
    apply: ({ diff }) => { diff.memory *= 0.5; diff.searchTime *= 0.5; diff.releaseSpeed *= 1.5; } },
  { id: "campana", name: "LA CAMPANA", boon: "Casi nunca se acercan en silencio", price: "Se equivocan menos y te rodean", max: 1,
    apply: ({ diff }) => { diff.silentChance *= 0.15; diff.mistake = 0; diff.tactics = 2; } },
  { id: "refugio", name: "REFUGIO", boon: "Tres escondites más por piso", price: "El poder dura un 25 % menos", max: 2,
    apply: ({ diff, level }) => { level.hideSpots += 3; diff.frightTime *= 0.75; } },
];

export const pactById = (id: string): Pact | undefined => PACTS.find((p) => p.id === id);

/** Lados validos del generador: (lado - 1) / 2 tiene que ser impar. */
const SIZES: [number, number][] = [[15, 19], [15, 19], [19, 19], [19, 19], [19, 23], [19, 23], [23, 23], [23, 27]];

function mix(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

const THEMES: ThemeId[] = CAMPAIGN.map((l) => l.theme);

/** Ficha del piso `depth` (1 = primero). Cada seis pisos se recorren los seis temas, en otro orden cada vez. */
export function descentLevel(seed: number, depth: number): LevelDef {
  const lap = Math.floor((depth - 1) / THEMES.length);
  const order = [...THEMES];
  shuffle(mulberry32(mix(seed, 1000 + lap)), order);
  const theme = order[(depth - 1) % order.length];
  const base = CAMPAIGN.find((l) => l.theme === theme)!;
  const [W, H] = SIZES[Math.min(SIZES.length - 1, depth - 1)];
  const n = depth - 1;
  return {
    id: n,
    name: base.name,
    subtitle: `PISO -${depth}`,
    flavor: base.flavor,
    theme,
    W, H,
    seed: mix(seed, depth) % 1_000_000_007,
    // mas atajos arriba: con pocas salidas un laberinto pequeno es una ratonera
    loopChance: Math.max(0.16, 0.32 - 0.025 * n), braid: Math.max(0.86, 1 - 0.02 * n),
    hideSpots: Math.max(3, 8 - Math.floor(n / 2)),
    // los laberintos pequenos aprietan mas: se empieza mas suave que en la campana y la cuesta la ponen los pisos
    ghosts: depth <= 2 ? 2 : depth <= 5 ? 3 : 4,
    ghostSpeed: Math.min(1.28, 0.8 + 0.036 * n),
    frightTime: Math.max(4, 10.5 - 0.5 * n),
    waves: [Math.max(5, 20 - 1.8 * n), 8 + n, Math.max(5, 15 - 1.2 * n), 11 + n, Math.max(5, 12 - n), 15 + n, 7, Infinity],
    releaseTimes: [0, Math.max(5, 18 - 1.5 * n), Math.max(9, 28 - 2 * n), Math.max(13, 40 - 2.5 * n)],
    releaseDots: [0, 16, 32, 50],
    fruitName: base.fruitName,
  };
}

/** Una vida de vuelta al superar un piso sin morir, o cada tres pisos; nunca por encima de seis. */
export function restLife(depth: number, deathsThisFloor: number, lives: number): boolean {
  return lives < 6 && (deathsThisFloor === 0 || depth % 3 === 0);
}

/** Aplica los pactos firmados sobre copias: nunca toca las tablas originales. */
export function applyPacts(level: LevelDef, diff: DifficultyDef, pacts: readonly string[], livesNow = 0): { level: LevelDef; diff: DifficultyDef; mods: PlayerMods } {
  const t: PactTarget = { level: { ...level }, diff: { ...diff }, mods: { ...NO_MODS }, livesNow };
  for (const id of pacts) pactById(id)?.apply(t);
  t.diff.viewCells = Math.min(16, t.diff.viewCells);
  return { level: t.level, diff: t.diff, mods: t.mods };
}

/** Las tres cartas que se ofrecen al terminar el piso `depth`. */
export function offerPacts(seed: number, depth: number, signed: readonly string[], lives: number): Pact[] {
  const pool = PACTS.filter((p) => signed.filter((s) => s === p.id).length < p.max && !(p.lives && p.lives < 0 && lives <= 1));
  shuffle(mulberry32(mix(seed, 5000 + depth)), pool);
  return pool.slice(0, 3);
}

/** Semilla y etiqueta del descenso del dia (fecha local): la misma para todo el mundo ese dia. */
export function dailyKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function dailySeed(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}
