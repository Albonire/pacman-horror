import type { DifficultyId } from "../config/difficulty";
import type { Pact } from "../config/descent";
import type { Tape } from "../config/tapes";
import type { Rank } from "../sim/rank";
import type { Settings } from "./settings";

/** Campana de seis niveles, descenso libre o descenso del dia. */
export type RunMode = "campaign" | "descent" | "daily";

export type Phase =
  | "menu"
  | "loading"
  | "briefing"
  | "playing"
  | "paused"
  | "dying"
  | "gameover"
  | "levelclear"
  | "victory";

export interface RunSummary {
  difficulty: DifficultyId;
  levelIndex: number;
  levelName: string;
  score: number;
  highScore: number;
  newHighScore: boolean;
  lives: number;
  timeSeconds: number;
  ghostsEaten: number;
  deaths: number;
  dotsEaten: number;
  totalDots: number;
  isFinalLevel: boolean;
  caughtBy: number | null;
  mode: RunMode;
  rank: Rank;
  /** Mejora la marca anterior del nivel (campana). */
  newRank: boolean;
  par: number;
  bestStreak: number;
  nearMisses: number;
  /** Cintas archivadas de este nivel (0..3). */
  tapes: number;
  /** Descenso: piso actual, mejor piso guardado, pactos firmados y cartas que se ofrecen al superarlo. */
  depth: number;
  bestDepth: number;
  pacts: string[];
  offers: Pact[];
  /** Vida recuperada al superar este piso. */
  restLife: boolean;
}

export interface HudState {
  score: number;
  highScore: number;
  lives: number;
  maxLives: number;
  dotsLeft: number;
  totalDots: number;
  levelLabel: string;
  stamina: number; // 0..1
  battery: number; // 0..1
  bite: number; // 0..1, 1 = listo para morder
  exhausted: boolean;
  lightOn: boolean;
  powerFrac: number; // 0..1, 0 = sin poder
  powerLow: boolean;
  camera: "fp" | "tp";
  /** El jugador esta dentro de un escondite (primera persona forzada). */
  hidden: boolean;
  /** Tipo de escondite actual ("locker" | "vent" | "table" | null). */
  hideKind: "locker" | "vent" | "table" | null;
  /** Contiene la respiracion o mantiene el pulso dentro del escondite. */
  holding: boolean;
  /** 0..1: sospecha mas alta de un fantasma sobre el escondite (solo para el pulso visual, sin cifra). */
  hideThreat: number;
  /** True si hay un fantasma peligroso cerca del escondite y el minijuego cardiaco esta activo. */
  heartMinigame: boolean;
  /** 0..1: posicion del cursor en la barra de latido (el centro de acierto es 0.5). */
  heartPhase: number;
  /** Semiancho de la zona central de acierto (0.15..0.20). */
  heartWindow: number;
  /** 0..1: tension cardiaca acumulada por fallar latidos. */
  heartStress: number;
  /** -1..1: destello de retroalimentacion tras acertar (>0) o fallar (<0) un latido. */
  heartFeedback: number;
  /** Retícula de mira: solo en primera persona y fuera del escondite. */
  crosshair: boolean;
  sonar: boolean;
  exitOpen: boolean;
  /** Angulo (rad) de la salida respecto a donde miras (0 = delante, positivo = derecha); null si no hay que indicarla. */
  exitDir: number | null;
  /** Racha de nodos: multiplicador (1..5), margen que queda (0..1) y avance hasta el siguiente escalon (0..1). */
  streakMult: number;
  streakTime: number;
  streakNext: number;
  /** 0..1: cuanto destacas para ellos (1 con la linterna encendida, 0 escondido). */
  exposure: number;
  fruitName: string | null;
  muted: boolean;
  /** Accion contextual al alcance ("hide" | "switch" | "leave" | null) para iluminar el boton tactil. */
  interactHint?: "hide" | "switch" | "leave" | "tape" | null;
  /** Se esta jugando con el dedo: botones en pantalla y sus nombres, en vez de teclas. */
  touch: boolean;
}

/** Superficie que el motor usa para hablar con la interfaz (implementada por React). */
export interface HudApi {
  update(s: HudState): void;
  message(text: string, seconds: number, tone?: "info" | "warn" | "good"): void;
  /** Texto flotante; sx, sy en 0..1 (pantalla) si se proyecta desde una posicion 3D. */
  popup(text: string, tone?: "points" | "combo" | "bonus", sx?: number, sy?: number): void;
  setVisible(v: boolean): void;
  /** Destello a pantalla completa: color css, opacidad inicial, duracion en segundos. */
  flash(color: string, opacity: number, seconds: number): void;
  setVignette(opacity: number): void;
  showHint(text: string | null): void;
  setSonarVisible(v: boolean): void;
  /** Subtitulo de una cinta mientras suena; null la oculta. */
  showTape(t: Tape | null, found?: number, total?: number, seconds?: number): void;
}

export interface GameCallbacks {
  onPhase(phase: Phase): void;
  onSettings(s: Settings): void;
}
