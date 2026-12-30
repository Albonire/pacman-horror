import type { ThemeId } from "../config/campaign";
import type { FearPhase } from "../engine/pacing";
import type { FaceKind } from "../gfx/faces";
import type { DreadKind } from "./dread";
import type { SpotKind } from "./spots";
import type { GhostMode } from "../sim/ghost";

export interface AudioGhost {
  /** Se mueve en silencio: no hay pasos, ni respiracion, ni gruñido que lo delaten. */
  silent?: boolean;
  kind: FaceKind;
  x: number;
  y: number;
  z: number;
  mode: GhostMode;
  frozen: boolean;
  startled: boolean;
  dist: number; // distancia al jugador en el mundo
  /** True si hay al menos un muro entre el fantasma y el oyente (amortigua agudos y refuerza el eco). */
  occluded?: boolean;
  /** Velocidad actual en celdas/s (0 si esta detenido frente a un escondite). */
  speed?: number;
  /** True si el fantasma busca un rastro reciente o inspecciona un escondite cercano. */
  searching?: boolean;
}

export interface AudioFrame {
  dt: number;
  listener: { x: number; y: number; z: number; fx: number; fy: number; fz: number };
  tension: number; // 0..1
  exertion: number; // 0..1 (esfuerzo fisico -> respiracion)
  exhausted: boolean;
  moving: boolean;
  running: boolean;
  powered: boolean;
  powerLow: boolean;
  progress: number; // 0..1 de puntos comidos
  chasing: boolean;
  sonar: boolean;
  theme: ThemeId;
  ghosts: AudioGhost[];
  /** Frecuencia de los sonidos de pavor ambientales (0 = ninguno). */
  dread: number;
  /** 0..1: cuan dentro de una zona oscura esta el jugador. */
  darkness: number;
  /** True si el jugador esta escondido en un armario. */
  hidden?: boolean;
  /** True si un fantasma peligroso esta cerca del escondite. */
  hiddenNearGhost?: boolean;
  /** Contiene la respiracion: no suena la respiracion, solo el corazon. */
  holding?: boolean;
  /** True durante la secuencia de muerte: se corta la respiracion para dejar silencio real. */
  dead?: boolean;
  /** Ritmo del miedo: que suena en la calma y cuanto aprieta la sospecha (ver engine/pacing.ts). */
  fear?: { phase: FearPhase; squeeze: number };
}

/** Superficie de audio que usa el motor. Implementada por HorrorAudio (Web Audio) y NullAudio (silencio). */
export interface GameAudio {
  /** Aviso de estado del audio (p. ej. reinicio tras un fallo). */
  onStatus?: (msg: string) => void;
  /** Pico reciente de la salida (solo depuracion). */
  readonly lastPeak?: number;
  /** Baja ambiente y musica un instante antes de un susto. */
  duck?(level: number, secs: number): void;
  resume(): void;
  suspend(): void;
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  setTheme(theme: ThemeId): void;
  update(f: AudioFrame): void;

  playDot(streak: number): void;
  playPellet(): void;
  playPowerEnd(): void;
  playGhostEaten(combo: number): void;
  playFruitSpawn(): void;
  playFruit(): void;
  playStep(running: boolean): void;
  playExhausted(): void;
  playRecovered(): void;
  playBatteryDead(): void;
  playFlashlight(on: boolean): void;
  playExitUnlocked(): void;
  playLevelComplete(): void;
  playExtraLife(): void;
  playWake(kind: number, startled: boolean): void;
  playStartle(kind: number): void;
  playFreeze(frozen: boolean): void;
  playBite(): void;
  playPing(): void;
  playWaveChange(chase: boolean): void;
  playWrap(): void;
  /** Susto de muerte: grito unico del fantasma. `gain` lo atenua segun el nivel de sustos. */
  playDeathScream(kind: FaceKind, gain?: number): void;
  /** Ambiente del menu (bucle grabado): true en menu y ficha de nivel. */
  setMenuBed?(on: boolean): void;
  playGameOver(): void;
  playUiClick(): void;
  /** Sustos ambientales. */
  playStinger(strength: number): void;
  playBlackout(on: boolean): void;
  /** Efecto de screamer de flash (cara a pantalla completa): impacto fuerte y momentaneo. */
  playScreamerFlash(strength?: number): void;
  playHeartbeat(strength: number): void;
  playPickup(): void;
  playSwitch(): void;
  /** Cinta de casete con voz ininteligible; `who` (0..3) elige el tono del hablante. */
  playTape(who: number): void;
  playStreak(mult: number): void;
  playStreakLost(): void;
  playNearMiss(): void;
  playPact(): void;
  playHide(inside: boolean): void;
  /** Jadeo al agotar el aliento dentro del armario. */
  playGasp(): void;
  /** Golpe de susto sincronizado con un destello de screamer. */
  playScareHit(strength: number): void;
  /** Un sonido con sitio en el mapa: pasos ajenos, lamparas que fallan, golpes, vapor... */
  playAt(kind: SpotKind, x: number, y: number, z: number): void;
  /** Un sonido de pavor concreto, desde `at` si se da (si no, desde donde le parezca). */
  playDread(kind: DreadKind, at?: readonly [number, number, number]): void;
  /** Corta en seco lo que se haya pedido con `playDread`. */
  hushDread(): void;
  playSteamCough(): void;
  dispose(): void;
}

export class NullAudio implements GameAudio {
  resume(): void {}
  suspend(): void {}
  setVolume(): void {}
  setMuted(): void {}
  setTheme(): void {}
  update(): void {}
  playDot(): void {}
  playPellet(): void {}
  playPowerEnd(): void {}
  playGhostEaten(): void {}
  playFruitSpawn(): void {}
  playFruit(): void {}
  playStep(): void {}
  playExhausted(): void {}
  playRecovered(): void {}
  playBatteryDead(): void {}
  playFlashlight(): void {}
  playExitUnlocked(): void {}
  playLevelComplete(): void {}
  playExtraLife(): void {}
  playWake(): void {}
  playStartle(): void {}
  playFreeze(): void {}
  playBite(): void {}
  playPing(): void {}
  playWaveChange(): void {}
  playWrap(): void {}
  playDeathScream(_kind?: FaceKind, _gain?: number): void {}
  playGameOver(): void {}
  playUiClick(): void {}
  playStinger(): void {}
  playBlackout(): void {}
  playScreamerFlash(_strength?: number): void {}
  playHeartbeat(): void {}
  playPickup(): void {}
  playSwitch(): void {}
  playTape(): void {}
  playStreak(): void {}
  playStreakLost(): void {}
  playNearMiss(): void {}
  playPact(): void {}
  playHide(): void {}
  playGasp(): void {}
  playScareHit(): void {}
  playAt(): void {}
  playDread(): void {}
  hushDread(): void {}
  playSteamCough(): void {}
  dispose(): void {}
}
