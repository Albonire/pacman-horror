import type { GhostKind } from "./ghost";

/** Eventos que la simulacion emite para que el motor reaccione (audio, efectos, UI). */
export type SimEvent =
  | { type: "dot"; x: number; z: number; points: number }
  | { type: "pellet"; x: number; z: number }
  | { type: "powerEnd" }
  | { type: "ghostEaten"; ghost: GhostKind; points: number; combo: number; x: number; z: number }
  | { type: "fruitSpawn"; x: number; z: number }
  | { type: "fruitExpire" }
  | { type: "fruitEaten"; points: number; x: number; z: number }
  | { type: "ghostWake"; ghost: GhostKind; startled: boolean }
  | { type: "ghostStartle"; ghost: GhostKind }
  /** Un fantasma que llevaba rato sin ver al jugador lo descubre: se queda mirandolo un instante antes de lanzarse. */
  | { type: "spotted"; ghost: GhostKind; x: number; z: number; silent: boolean }
  | { type: "waveChange"; mode: "scatter" | "chase" }
  | { type: "caught"; ghost: GhostKind }
  | { type: "exitUnlocked" }
  | { type: "levelComplete" }
  | { type: "extraLife" }
  | { type: "wrap"; who: "player" | GhostKind }
  | { type: "step"; running: boolean }
  | { type: "exhausted" }
  | { type: "recovered" }
  | { type: "batteryDead" }
  | { type: "frozen"; ghost: GhostKind; frozen: boolean }
  | { type: "bite"; stunned: number; eaten: number }
  | { type: "battery"; x: number; z: number }
  | { type: "switch"; zone: number; alerted: number }
  | { type: "hide"; inside: boolean; seen: boolean; kind?: "locker" | "vent" | "table" }
  /** La racha de nodos sube de multiplicador, o se rompe (mult = el que se pierde). */
  | { type: "streak"; mult: number }
  | { type: "streakLost"; mult: number }
  /** El jugador se escapo por los pelos de un fantasma que lo perseguia. */
  | { type: "nearMiss"; ghost: GhostKind; points: number; count: number }
  /** Cinta recogida: suena en alto y puede atraer a quien la oiga. */
  | { type: "tape"; index: number; x: number; z: number; points: number; alerted: number }
  | { type: "gasp" }
  | { type: "heartBeat"; result: "hit" | "miss" }
  | { type: "hideCheck"; ghost: GhostKind }
  | { type: "steamWarning"; index: number; x: number; z: number }
  | { type: "steamErupt"; index: number; x: number; z: number }
  | { type: "steamHurt"; x: number; z: number }
  | { type: "zoneFlicker"; zone: number; x: number; z: number }
  | { type: "zoneBlackout"; zone: number; x: number; z: number }
  | { type: "mazeShift"; closed: [number, number]; opened: [number, number]; x: number; z: number };

