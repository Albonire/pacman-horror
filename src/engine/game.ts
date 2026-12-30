// UMBRAL: orquestador del juego. Une la simulacion (src/sim) con el render (three.js),
// la entrada, el audio, los sustos y la interfaz.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

import { HorrorAudio } from "../audio/engine";
import type { AudioFrame, GameAudio } from "../audio/types";
import { CAMPAIGN, FRUIT_NAMES, type LevelDef } from "../config/campaign";
import * as K from "../config/constants";
import { DIFFICULTIES, type DifficultyId } from "../config/difficulty";
import { THEMES, type ThemeTextures, type ThemeVisual } from "../gfx/themes";
import { disposeTexSet, setAnisotropy } from "../gfx/texkit";
import { FACE_COLORS, type FaceKind } from "../gfx/faces";
import type { SimEvent } from "../sim/events";
import { rayDistance } from "../sim/collision";
import { Simulation, STREAK_TIERS } from "../sim/simulation";
import { bestRank, rankOf } from "../sim/rank";
import { applyPacts, dailyKey, dailySeed, descentLevel, offerPacts, pactById, restLife } from "../config/descent";
import { TAPES, findTape, ownedTapes, tapeId } from "../config/tapes";
import "./lightFix";
import { ScareDirector } from "./director";
import { EyesView } from "./eyesView";
import { disposeFaceCache, GhostView } from "./ghostView";
import { triggerBiteHaptics } from "./haptics";
import { Input } from "./input";
import { fieldOptions, LevelView } from "./levelView";
import { forTouch, NOTICE_GAP, NOTICES, type Notice, type NoticeId } from "./notices";
import { applyLightField, lfUniforms } from "./lightField";
import { Dust, Puffs } from "./atmosphere";
import { sharedUniforms } from "./materials";
import { PovJaws } from "./jaws";
import { PacManBody } from "./pacman";
import { ParticlePool } from "./particles";
import { applyFx, defaultFx, makeFinalPass, makeSanitizePass, type FxState } from "./postfx";
import { Radar } from "./radar";
import { CameraRig } from "./rig";
import { ScareSystem } from "./scare";
import { preloadScreamImages } from "./screamImages";
import {
  clamp, DEFAULT_PROGRESS, DEFAULT_SETTINGS, saveProgress, saveSettings,
  type Progress, type Quality, type Settings,
} from "./settings";
import type { GameCallbacks, HudApi, HudState, Phase, RunMode, RunSummary } from "./types";

export interface GameInit {
  container: HTMLElement;
  radarCanvas: HTMLCanvasElement;
  scareCanvas: HTMLCanvasElement;
  hud: HudApi;
  callbacks: GameCallbacks;
  settings?: Settings;
  progress?: Progress;
  audio?: GameAudio;
  /** No arranca el bucle de requestAnimationFrame (pruebas y capturas). */
  manual?: boolean;
}

interface RunState {
  mode: RunMode;
  /** Descenso: semilla, pactos firmados y dia al que pertenece (modo diario). */
  seed: number;
  pacts: string[];
  dayKey: string;
  diff: DifficultyId;
  levelIndex: number;
  score: number;
  lives: number;
  levelStartScore: number;
  levelStartLives: number;
  totalTime: number;
  ghostsEaten: number;
  deaths: number;
}

/** Semiangulo del haz de la linterna (rad). El perfil (nucleo, corona y derrame) esta en `lightFix.ts`. */
const BEAM_ANGLE = 0.66;
/** Luz de los fantasmas, pellets y brillo propio que pasa al campo de luz por unidad de intensidad. */
const GLOW_GAIN = 0.1;
/** Intensidad de la linterna con la bateria llena y luz que devuelve el aire dentro del haz. */
const BEAM_POWER = 17;
const BEAM_HAZE = 0.0016;
/** Parte de la luz ambiente del tema que queda: la iluminacion la da el campo de luz, no un relleno uniforme. */
const AMBIENT_KEEP = 0.5;
/** Luz que el aire recoge por metro (charcos de luz bajo las lamparas). */
const AIR_GLOW = 0.02;

/** Menu: cuando titila la luz (s) y a cuantos metros esta entonces quien habia al fondo. Despues del ultimo, ya no hay nadie. */
const WATCHER = [[0, 17], [8, 10.5], [10.5, 7.6], [12.4, 5.2], [13.7, 3.4]] as const, WATCHER_GONE = 14.6, WATCHER_CYCLE = 22;

const ramp = (a: number, b: number, t: number): number => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
/** Hasta donde se camina al salir: metros desde el centro de la celda de la puerta (la escalera empieza en el fondo). */
const STAIRS_AT = K.CELL / 2 - 0.28;
/** Abrir los ojos (0 = del todo, 1 = cerrados): negro, un intento a medias que se cierra y, por fin, el pasillo. */
const EYES_OPEN = 2.1;
const eyelids = (t: number): number => 1 - 0.72 * ramp(0.45, 0.9, t) + 0.6 * ramp(0.95, 1.15, t) - 0.88 * ramp(1.25, EYES_OPEN, t);

/** Avance (0..1) de la racha dentro del escalon actual; 1 en el ultimo. */
function streakProgress(n: number): number {
  let from = 0;
  for (const t of STREAK_TIERS) { if (n < t) return (n - from) / (t - from); from = t; }
  return 1;
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

export class Game {
  readonly container: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly input: Input;
  readonly particles = new ParticlePool(480);
  private smoke = new Puffs(200);
  private dust: Dust | null = null;
  readonly fx: FxState = defaultFx();

  audio: GameAudio;
  settings: Settings;
  progress: Progress;
  phase: Phase = "menu";
  sim: Simulation | null = null;
  view: LevelView | null = null;
  run: RunState | null = null;
  theme: ThemeVisual = THEMES.offices;

  private hud: HudApi;
  private cb: GameCallbacks;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finalPass: ShaderPass;
  private jaws: PovJaws;
  private pacman: PacManBody;
  private radar: Radar;
  private scare: ScareSystem;
  private ghostViews: GhostView[] = [];
  private apparitions = new Map<number, GhostView>();
  private director: ScareDirector | null = null;
  private texCache = new Map<string, ThemeTextures>();

  private hemi = new THREE.HemisphereLight(0x887755, 0x221810, 0.9);
  private ambient = new THREE.AmbientLight(0x332a18, 0.5);
  private headlamp = new THREE.SpotLight(0xfff0c0, 0, 40, BEAM_ANGLE, 1, 1.4);
  private headTarget = new THREE.Object3D();
  private headDist = 6;
  /** Controlador de resolucion dinamica y estadisticas de frame. */
  private perf = { warm: 0, acc: 0, n: 0, since: 0, fastFor: 0, ceiling: 1, ceilAt: -1e9, notified: false, qualitySteps: 0 };
  private frameMs: number[] = [];
  /** Factor de resolucion dinamica (0,55..1) sobre la escala base de la calidad. */
  private resScale = 1;
  private baseScale = 1;
  private sanitize!: ShaderPass;
  private sizeW = 0;
  private sizeH = 0;
  private sizeDpr = 1;
  private readonly selfGlow = new THREE.Color(0xffd23a);
  private readonly bounceColor = new THREE.Color();
  /** Luz de la linterna que rebota en lo que tiene delante (posicion en el suelo y nivel). */
  private bounce = { x: 0, z: 0, level: 0 };
  private eyes = new EyesView();

  private raf = 0;
  private timer = 0;
  private isSoftwareGl = false;
  private last = 0;
  private time = 0;
  private disposed = false;
  private manual: boolean;
  private resizeObs: ResizeObserver;
  private onWindowResize = () => this.onResize();
  private onContextLost = (e: Event) => { e.preventDefault(); this.contextLost = true; if (this.phase === "playing") this.pause(); };
  private onContextRestored = () => { this.contextLost = false; this.onResize(); this.hud.message("Se recuperó la tarjeta gráfica.", 3, "warn"); };
  private contextLost = false;
  private onVisibility = () => { if (document.hidden && this.phase === "playing") this.pause(); };
  /** Instante del ultimo cambio de pantalla completa: perder el bloqueo del raton justo entonces no es una pausa del jugador. */
  private fsChangeAt = -1e9;
  private onFullscreen = () => { this.fsChangeAt = performance.now(); };

  // estado de juego
  private tension = 0;
  /** 0..1: con la salida abierta, lo que aprieta el zumbido de fondo segun lo cerca que este. */
  private escape = 0;
  private tensionTarget = 0;
  private tensionTimer = 0;
  private distField: Int16Array | null = null;
  private heartAcc = 0;
  private heartPulse = 0;
  private exhaustFx = 0;
  private hitStop = 0;
  private outroT = -1;
  /** Paseo de la camara al salir: de donde a donde, mirando a la escalera. `awaited`: abajo hay alguien. */
  private outro = { x0: 0, z0: 0, x1: 0, z1: 0, yaw: 0, awaited: false };
  private dyingGhost = -1;
  private yawVel = 0;
  private pitchVel = 0;
  private lightsMul = 1;
  /** Oscuridad cerrada (sin luces de emergencia) y cuanto da la linterna: los toca el director de sustos. */
  private pitchDark = false;
  private beamMul = 1;
  /** Que sustos han salido y cuando, en segundos de juego: vale entre niveles para no repetir el primero de cada uno. */
  private readonly scareMemory = new Map<string, number>();
  private playClock = 0;
  private readonly probe = new THREE.Color();
  private dotStreak = 0;
  private dotStreakT = 0;
  private lowBatteryT = 0;
  private lockHintT = 0;
  private lockErrorShownAt = -10;
  private lastWrapT = -10;
  private levelTime = 0;
  private attractX = 0;
  private watchT = 0;
  private watchN = 0;
  private pauseN = 0;
  private mistT = 0;
  private steamAcc = 0;

  constructor(init: GameInit) {
    this.container = init.container;
    this.hud = init.hud;
    this.cb = init.callbacks;
    this.settings = init.settings ?? { ...DEFAULT_SETTINGS };
    this.progress = init.progress ?? { ...DEFAULT_PROGRESS };
    this.audio = init.audio ?? new HorrorAudio();
    this.manual = !!init.manual;
    this.audio.onStatus = (m) => this.hud.message(m, 2.4, "warn");

    const w = Math.max(2, this.container.clientWidth), h = Math.max(2, this.container.clientHeight);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", alpha: false });
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const r = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(r);
    } catch {
      this.isSoftwareGl = false;
    }
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.style.outline = "none";
    this.container.appendChild(this.renderer.domElement);

    this.rig = new CameraRig(w / h);
    this.scene.add(this.rig.camera);
    this.scene.add(this.hemi, this.ambient);
    this.headlamp.castShadow = true;
    this.headlamp.shadow.bias = -0.0005;
    this.headlamp.shadow.normalBias = 0.02;
    this.headlamp.target = this.headTarget;
    this.scene.add(this.headlamp, this.headTarget);
    this.scene.add(this.particles.points);
    lfUniforms.uBeamCos.value = Math.cos(BEAM_ANGLE);
    this.scene.add(this.smoke.points);
    this.scene.add(this.eyes.group);

    this.pacman = new PacManBody();
    this.pacman.group.visible = false;
    this.scene.add(this.pacman.group);
    this.jaws = new PovJaws(w / h);

    // post-proceso
    const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.isSoftwareGl ? 0 : 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.rig.camera));
    this.sanitize = makeSanitizePass();
    this.composer.addPass(this.sanitize);
    const jawPass = new RenderPass(this.jaws.scene, this.jaws.camera);
    jawPass.clear = false;
    jawPass.clearDepth = true;
    this.composer.addPass(jawPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.5, 0.6, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.finalPass = makeFinalPass();
    this.composer.addPass(this.finalPass);

    this.radar = new Radar(init.radarCanvas);
    this.scare = new ScareSystem({
      rig: this.rig, audio: this.audio, canvas: init.scareCanvas, fx: this.fx,
      flashHud: (c, o, s) => this.hud.flash(c, o, s),
    });

    this.input = new Input(this.renderer.domElement, {
      onPause: () => this.togglePause(),
      onToggleLight: () => this.toggleLight(),
      onToggleCamera: () => this.toggleCamera(),
      onToggleMute: () => this.toggleMute(),
      onBite: () => this.bite(),
      onInteract: () => { if (this.phase === "playing") this.interactReq = true; },
      onLockLost: () => {
        if (performance.now() - this.fsChangeAt < 900) return; // entrar o salir de pantalla completa suelta el raton: no es una pausa
        if (this.phase === "playing" && this.input.needsLock) this.pause();
      },
      onLockError: () => this.onLockError(),
    });
    this.input.attach();

    this.resizeObs = new ResizeObserver(() => this.onResize());
    this.resizeObs.observe(this.container);
    window.addEventListener("resize", this.onWindowResize);
    this.renderer.domElement.addEventListener("webglcontextlost", this.onContextLost);
    this.renderer.domElement.addEventListener("webglcontextrestored", this.onContextRestored);
    document.addEventListener("visibilitychange", this.onVisibility);
    document.addEventListener("fullscreenchange", this.onFullscreen);

    this.applySettings(this.settings, false);
    this.hud.setVisible(false);

    if (!this.manual) {
      this.last = performance.now();
      this.scheduleNextFrame();
    }
    if (typeof window !== "undefined") {
      (window as unknown as { __umbral: Game }).__umbral = this;
    }
  }

  // =====================================================================================
  // API publica
  // =====================================================================================

  /** Prepara el fondo del menu (nivel 0 sin partida), o entra directo si ?autostart=1. */
  async boot(): Promise<void> {
    const autostart = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("autostart") === "1";
    if (autostart) {
      this.progress = { ...this.progress, warningAccepted: true };
      saveProgress(this.progress);
      await this.startRun("normal", 0);
      this.enterLevel();
      return;
    }
    await this.loadLevel(this.menuLevel, "normal", null);
    this.setPhase("menu");
  }

  /** El menu se pasea por el ala mas honda a la que has llegado. */
  private get menuLevel(): number { return clamp(this.progress.unlocked, 0, CAMPAIGN.length - 1); }

  /** Comienza una partida nueva en el nivel indicado. */
  async startRun(diff: DifficultyId, levelIndex = 0, mode: RunMode = "campaign"): Promise<void> {
    this.audio.resume();
    const d = DIFFICULTIES[diff];
    const dayKey = mode === "daily" ? dailyKey() : "";
    this.run = {
      mode, dayKey, pacts: [],
      seed: mode === "daily" ? dailySeed(dayKey) : (Math.random() * 0xffffffff) >>> 0,
      diff, levelIndex, score: 0, lives: d.lives, levelStartScore: 0, levelStartLives: d.lives,
      totalTime: 0, ghostsEaten: 0, deaths: 0,
    };
    await this.loadLevel(levelIndex, diff, this.run);
    this.setPhase("briefing");
  }

  /** Desde la ficha del nivel: entra al laberinto (gesto del usuario). */
  enterLevel(): void {
    if (this.phase !== "briefing" || !this.sim) return;
    this.audio.resume();
    this.input.clear();
    this.input.capture = true;
    this.input.mode = this.settings.controlMode;
    this.rig.override = null;
    this.rig.pitch = 0;
    this.director?.cancel();
    this.hud.setVisible(true);
    this.setPhase("playing");
    this.openEyes(false);
    if (this.run && this.run.mode !== "campaign") this.saveDescent();
    if (this.input.needsLock) this.input.requestLock();
    this.lockHintT = 0;
    this.hud.message(`${this.level.subtitle}: devora todos los nodos`, 4);
  }

  pause(): void {
    if (this.phase !== "playing") return;
    this.setPhase("paused");
    this.input.capture = false;
    this.input.releaseLock();
    this.audio.suspend();
  }

  resume(): void {
    if (this.phase !== "paused") return;
    this.audio.resume();
    this.input.clear();
    this.input.capture = true;
    this.input.mode = this.settings.controlMode;
    this.setPhase("playing");
    if (this.input.needsLock) this.input.requestLock();
  }

  togglePause(): void {
    if (this.phase === "playing") this.pause();
    else if (this.phase === "paused") this.resume();
  }

  /** Reinicia el nivel actual conservando la dificultad (puntuacion del inicio del nivel). */
  async restartLevel(): Promise<void> {
    if (!this.run) return;
    // un descenso no se repite por pisos: reintentar es bajar otra vez desde arriba
    if (this.run.mode !== "campaign") { await this.startRun(this.run.diff, 0, this.run.mode); return; }
    const d = DIFFICULTIES[this.run.diff];
    this.run.score = this.run.levelStartScore;
    this.run.lives = Math.max(this.run.levelStartLives, d.lives);
    await this.loadLevel(this.run.levelIndex, this.run.diff, this.run);
    this.setPhase("briefing");
  }

  /** Siguiente nivel o piso. En el descenso, `pact` es la carta elegida (o ninguna). */
  async nextLevel(pact?: string): Promise<void> {
    if (!this.run || !this.sim) return;
    this.run.score = this.sim.score;
    this.run.lives = this.sim.lives;
    const next = this.run.levelIndex + 1;
    if (this.run.mode !== "campaign") {
      if (this.restLife) this.run.lives++;
      const p = pact ? pactById(pact) : undefined;
      if (p) {
        this.run.pacts.push(p.id);
        this.run.lives = Math.max(1, this.run.lives + (p.lives ?? 0));
        this.audio.playPact();
      }
    } else if (next >= CAMPAIGN.length) { this.setPhase("victory"); return; }
    this.run.levelIndex = next;
    this.run.levelStartScore = this.run.score;
    this.run.levelStartLives = this.run.lives;
    await this.loadLevel(next, this.run.diff, this.run);
    this.setPhase("briefing");
  }

  async quitToMenu(): Promise<void> {
    this.input.capture = false;
    this.input.releaseLock();
    this.scare.endDeath();
    this.run = null;
    this.audio.resume();
    await this.loadLevel(this.menuLevel, "normal", null);
    this.setPhase("menu");
  }

  /** Salta directamente a un nivel (selector de niveles). */
  async startAt(diff: DifficultyId, levelIndex: number): Promise<void> { await this.startRun(diff, levelIndex); }

  get level(): LevelDef { return this.sim?.level ?? CAMPAIGN[0]; }
  private get restLife(): boolean {
    return !!this.run && !!this.sim && this.run.mode !== "campaign" && restLife(this.run.levelIndex + 1, this.sim.stats.deaths, this.sim.lives);
  }
  /** Record con el que se compara la partida actual segun el modo. */
  private get record(): number {
    const d = this.progress.descent;
    if (this.run?.mode === "daily") return d.dailyKey === this.run.dayKey ? d.dailyScore : 0;
    return this.run?.mode === "descent" ? d.bestScore : this.progress.highScore;
  }
  get isFinalLevel(): boolean { return this.run?.mode !== "descent" && this.run?.mode !== "daily" && (this.run?.levelIndex ?? 0) >= CAMPAIGN.length - 1; }

  summary(): RunSummary {
    const sim = this.sim;
    const run = this.run;
    const score = sim ? sim.score : 0;
    const depth = (run?.levelIndex ?? 0) + 1;
    const tapes = ownedTapes(this.level.theme, this.progress.tapes).filter(Boolean).length;
    const r = rankOf({
      deaths: sim?.stats.deaths ?? 0, timeSeconds: sim?.time ?? 0, totalDots: sim?.totalDots ?? 0, tapes,
      bestStreak: sim?.stats.bestStreak ?? 1, ghostsEaten: sim?.stats.ghostsEaten ?? 0, nearMisses: sim?.stats.nearMisses ?? 0,
    });
    const d = this.progress.descent;
    return {
      mode: run?.mode ?? "campaign",
      rank: r.rank, par: r.par, newRank: this.newRank,
      bestStreak: sim?.stats.bestStreak ?? 1,
      nearMisses: sim?.stats.nearMisses ?? 0,
      tapes, depth,
      bestDepth: run?.mode === "daily" ? (d.dailyKey === run.dayKey ? d.dailyDepth : 0) : d.bestDepth,
      pacts: run?.pacts ?? [],
      offers: run && run.mode !== "campaign" ? offerPacts(run.seed, depth, run.pacts, sim?.lives ?? 1) : [],
      restLife: this.restLife,
      difficulty: run?.diff ?? "normal",
      levelIndex: run?.levelIndex ?? 0,
      levelName: this.level.name,
      score,
      highScore: this.record,
      newHighScore: score > 0 && score >= this.record,
      lives: sim?.lives ?? 0,
      timeSeconds: sim?.time ?? 0,
      ghostsEaten: sim?.stats.ghostsEaten ?? 0,
      deaths: sim?.stats.deaths ?? 0,
      dotsEaten: sim?.dotsEaten ?? 0,
      totalDots: sim?.totalDots ?? 0,
      isFinalLevel: this.isFinalLevel,
      caughtBy: sim?.caughtBy?.kind ?? null,
    };
  }

  applySettings(s: Settings, persist = true): void {
    this.settings = s;
    this.rig.baseFov = s.fov;
    this.rig.headBob = s.headBob;
    this.input.mode = s.controlMode;
    if (s.controlMode === "keyboard") this.input.releaseLock();
    this.audio.setVolume(s.volume);
    this.audio.setMuted(s.muted);
    this.scare.level = s.scares;
    const q: Quality = this.isSoftwareGl ? "low" : s.quality;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    this.sizeDpr = dpr;
    // escala base de resolucion por calidad (en GPU integrada el relleno de pixeles es el cuello de botella)
    this.baseScale = this.isSoftwareGl ? 0.5 : q === "high" ? Math.min(dpr, 1.5) : q === "medium" ? Math.min(dpr, 1) : 0.7;
    if (!s.dynamicRes) this.resScale = 1;
    this.applyResolution(false);
    // MSAA solo en alta (x4) y media (x2); en baja el render target es sencillo
    const msaa = q === "high" ? 4 : q === "medium" ? 2 : 0;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== msaa) { rt.samples = msaa; rt.dispose(); }
    }
    // anisotropia: las texturas ya creadas se actualizan al volver a subirlas
    const aniso = q === "high" ? 8 : q === "medium" ? 4 : 2;
    setAnisotropy(aniso);
    for (const t of this.texCache.values()) {
      for (const set of [t.wall, t.floor, t.ceiling]) for (const tex of set.live) {
        if (tex.anisotropy !== aniso) { tex.anisotropy = aniso; tex.needsUpdate = true; }
      }
    }
    this.renderer.shadowMap.enabled = q !== "low";
    this.headlamp.castShadow = q !== "low";
    this.headlamp.shadow.mapSize.set(q === "high" ? 1024 : 512, q === "high" ? 1024 : 512);
    this.headlamp.shadow.map?.dispose();
    this.headlamp.shadow.map = null;
    this.bloom.enabled = q !== "low";
    this.sanitize.enabled = q !== "low"; // sin bloom no hay desenfoque que propague un NaN
    // polvo: la cantidad depende de la calidad
    this.dust?.dispose();
    if (this.dust) this.scene.remove(this.dust.points);
    this.dust = new Dust(q === "high" ? 1500 : q === "medium" ? 900 : 500);
    this.scene.add(this.dust.points);
    this.onResize();
    if (persist) { saveSettings(s); this.cb.onSettings(s); }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.resizeObs.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    document.removeEventListener("fullscreenchange", this.onFullscreen);
    window.removeEventListener("resize", this.onWindowResize);
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onContextLost);
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.onContextRestored);
    this.input.detach();
    this.audio.dispose();
    this.scare.dispose();
    this.clearLevel();
    this.pacman.dispose();
    this.jaws.dispose();
    this.eyes.dispose();
    this.particles.dispose();
    this.smoke.dispose();
    this.dust?.dispose();
    for (const t of this.texCache.values()) { disposeTexSet(t.wall); disposeTexSet(t.floor); disposeTexSet(t.ceiling); }
    this.texCache.clear();
    disposeFaceCache();
    this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) this.container.removeChild(this.renderer.domElement);
  }

  // =====================================================================================
  // Nivel
  // =====================================================================================

  private getTextures(theme: ThemeVisual): ThemeTextures {
    let t = this.texCache.get(theme.id);
    if (!t) {
      t = theme.textures();
      this.texCache.set(theme.id, t);
      // conserva como maximo 2 temas en memoria
      if (this.texCache.size > 2) {
        const oldest = this.texCache.keys().next().value as string;
        const o = this.texCache.get(oldest)!;
        disposeTexSet(o.wall); disposeTexSet(o.floor); disposeTexSet(o.ceiling);
        this.texCache.delete(oldest);
      }
    }
    return t;
  }

  private clearLevel(): void {
    if (this.view) { this.scene.remove(this.view.group); this.view.dispose(); this.view = null; }
    for (const g of this.ghostViews) { this.scene.remove(g.group); g.dispose(); }
    this.ghostViews = [];
    for (const g of this.apparitions.values()) { this.scene.remove(g.group); g.dispose(); }
    this.apparitions.clear();
    this.director?.dispose();
    this.director = null;
  }

  private async loadLevel(index: number, diff: DifficultyId, run: RunState | null): Promise<void> {
    this.setPhase("loading");
    this.hud.setVisible(false); // el del nivel anterior no se queda detras de la ficha del siguiente
    await nextFrame();
    if (this.disposed) return;
    this.clearLevel();
    const setup = run && run.mode !== "campaign"
      ? applyPacts(descentLevel(run.seed, index + 1), DIFFICULTIES[diff], run.pacts)
      : { level: CAMPAIGN[index], diff: DIFFICULTIES[diff], mods: undefined };
    const { level, diff: difficulty } = setup;
    this.newRank = false;
    this.sim = new Simulation({
      level, difficulty, mods: setup.mods, score: run?.score ?? 0, lives: run?.lives ?? difficulty.lives,
      tapesOwned: ownedTapes(level.theme, this.progress.tapes),
    });
    const theme = THEMES[level.theme];
    this.theme = theme;
    await nextFrame();
    if (this.disposed) return;
    const tex = this.getTextures(theme);
    await nextFrame();
    if (this.disposed) return;
    preloadScreamImages();
    this.view = new LevelView(this.sim, theme, tex, this.settings.quality);
    this.scene.add(this.view.group);
    const opt = fieldOptions(this.settings.quality);
    applyLightField(this.pacman.group, opt);
    applyLightField(this.eyes.group, opt);
    this.smoke.clear();
    for (const g of this.sim.ghosts) {
      const gv = new GhostView(g.kind as FaceKind, opt);
      this.scene.add(gv.group);
      this.ghostViews.push(gv);
    }
    for (let k = 0; k < 4; k++) {
      const av = new GhostView(k as FaceKind, opt);
      av.group.visible = false;
      this.scene.add(av.group);
      this.apparitions.set(k, av);
    }
    const game = this, { view } = this;
    this.director = new ScareDirector({
      get sim() { return game.sim!; },
      audio: this.audio, scare: this.scare, camera: this.rig.camera, lamps: view, writing: view.writing, eyes: this.eyes, radar: this.radar,
      figure: (kind) => this.apparitions.get(kind)!,
      setLights: (mul, pitch) => { this.lightsMul = mul; this.pitchDark = pitch; },
      setBeam: (mul) => { this.beamMul = mul; },
      lightAt: (x, z) => { const c = view.field.sample(x, z, this.probe); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; },
      addTrauma: (t) => this.rig.addTrauma(t),
      level: () => this.settings.scares,
      darkness: () => this.darkness,
      tension: () => this.tension,
      ambientScale: () => (this.run ? DIFFICULTIES[this.run.diff].ambientScares : 1) * (this.settings.scares === "off" ? 0.7 : 1),
      memory: this.scareMemory,
      now: () => this.playClock,
    });
    this.applyTheme(theme);
    this.audio.setTheme(level.theme);
    this.resetRuntime();
    await this.warmUp();
  }

  /**
   * Compila y dibuja una vez, tras la pantalla de carga, todo lo que el nivel aun no ensena: apariciones, fruta, tercera
   * persona, escondites. Si no, cada estreno da un tiron, y suele caer justo en el susto.
   */
  private async warmUp(): Promise<void> {
    const r = this.renderer, views = [[this.scene, this.rig.camera], [this.jaws.scene, this.jaws.camera]] as const;
    if (this.contextLost) return;
    r.setRenderTarget(this.composer.renderTarget1); // el programa depende del destino: ha de ser el mismo que en el juego
    for (const [scene, camera] of views) r.compile(scene, camera);
    r.setRenderTarget(null);
    // el controlador compila en paralelo; mientras, la pagina sigue viva
    const ready = () => (r.info.programs as { isReady?: () => boolean }[] | null)?.every((p) => p.isReady?.() ?? true) ?? true;
    const limit = performance.now() + 5000;
    do { await nextFrame(); if (this.disposed) return; } while (!ready() && performance.now() < limit);
    const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [];
    for (const [scene] of views) scene.traverse((o) => {
      if (!o.visible) { o.visible = true; hidden.push(o); }
      if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); }
    });
    r.setRenderTarget(this.composer.renderTarget1);
    for (const [scene, camera] of views) r.render(scene, camera);
    r.setRenderTarget(null);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }

  private applyTheme(t: ThemeVisual): void {
    this.scene.fog = new THREE.FogExp2(t.fogColor, t.fogDensity);
    this.scene.background = new THREE.Color(t.fogColor);
    this.hemi.color.setHex(t.hemiSky); this.hemi.groundColor.setHex(t.hemiGround); this.hemi.intensity = t.hemiIntensity;
    this.ambient.color.setHex(t.ambient); this.ambient.intensity = t.ambientIntensity;
    this.headlamp.color.setHex(t.headlamp);
    this.renderer.toneMappingExposure = t.exposure;
    this.bloom.strength = t.bloom.strength;
    this.bloom.radius = t.bloom.radius;
    this.bloom.threshold = t.bloom.threshold;
    this.fx.tint = [...t.grade.tint];
    this.fx.saturation = t.grade.saturation;
    this.fx.contrast = t.grade.contrast;
  }

  private resetRuntime(): void {
    const sim = this.sim!;
    this.tension = 0; this.tensionTarget = 0; this.escape = 0; this.distField = null;
    this.hitStop = 0; this.outroT = -1; this.dyingGhost = -1;
    this.lightsMul = 1; this.dotStreak = 0; this.levelTime = 0;
    this.hud.showTape(null);
    this.rig.pitch = 0;
    this.rig.override = null;
    this.rig.trauma = 0;
    this.exhaustFx = 0;
    this.adapt = 0;
    this.openT = -1; this.watchT = 0;
    this.fx.blackout = 0; this.fx.staticNoise = 0; this.fx.flash = 0; this.fx.glitch = 0; this.fx.blur = 0;
    this.rig.mode = "fp";
    this.pacman.group.visible = false;
    this.director?.reset(28);
    this.attractX = sim.maze.cellToWorld(2, sim.maze.tunnelRow).x;
  }

  // =====================================================================================
  // Entrada: acciones
  // =====================================================================================

  private toggleLight(): void {
    if (this.phase !== "playing" || !this.sim || this.sim.hidden) return;
    const p = this.sim.player;
    const before = p.flashlightOn;
    p.toggleFlashlight();
    if (p.flashlightOn !== before) this.audio.playFlashlight(p.flashlightOn);
    else if (p.batteryLocked) this.hud.message("Batería agotada: recargando", 1.5, "warn");
  }

  private toggleCamera(): void {
    if (this.phase !== "playing") return;
    if (this.sim?.hidden) {
      this.hud.message("Dentro del escondite no puedes cambiar de cámara", 1.8, "info");
      return;
    }
    this.rig.mode = this.rig.mode === "fp" ? "tp" : "fp";
    this.audio.playUiClick();
  }

  private toggleMute(): void {
    this.settings = { ...this.settings, muted: !this.settings.muted };
    this.audio.setMuted(this.settings.muted);
    saveSettings(this.settings);
    this.cb.onSettings(this.settings);
  }

  private beaconT = 3;
  /** El rango de este nivel supera al guardado. */
  private newRank = false;
  private biteReq = false;
  private interactReq = false;
  /** Segundos desde que se abrieron los ojos al entrar o al reaparecer (-1: ya esta), y si fue tras morir. */
  private openT = -1;
  private woke = false;
  /** Cuando salio cada aviso por ultima vez (reloj del motor). */
  private toldAt = new Map<NoticeId, number>();
  /** Cuan dentro de una zona oscura esta el jugador (0..1, suavizado). */
  private darkness = 0;
  private readonly steamLight = new THREE.Color();
  private readonly mouth = new THREE.Vector3();
  private readonly jawLight = new THREE.Color();
  /** Adaptacion de la vista a la oscuridad (0..1). */
  private adapt = 0;
  private bite(): void {
    if (this.phase !== "playing" || this.sim?.hidden) return;
    this.jaws.chomp(0.62);
    this.pacman.chomp(0.95);
    this.audio.playBite();
    this.biteReq = true; // la simulacion decide si alcanza a alguien
  }

  private onLockError(): void {
    // Si el entorno (p. ej. iframe sin permisos) rechaza el pointer lock, no se bloquea al jugador:
    // el raton sigue funcionando en modo relativo. Solo se avisa de forma no intrusiva tras fallos repetidos.
    if (this.input.failedLocks < 2 || this.time - this.lockErrorShownAt < 6) return;
    this.lockErrorShownAt = this.time;
    this.hud.message("Control con ratón activo en ventana. También puedes usar Q o flechas para girar.", 4, "info");
  }

  // =====================================================================================
  // Bucle
  // =====================================================================================

  private scheduleNextFrame(): void {
    if (this.disposed || this.manual) return;
    if (this.isSoftwareGl) {
      this.timer = window.setTimeout(() => {
        if (!this.disposed) this.raf = requestAnimationFrame(this.frame);
      }, 32);
    } else {
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private frame = (now: number): void => {
    if (this.disposed) return;
    const raw = Math.max(0, (now - this.last) / 1000);
    const real = Math.min(this.phase === "dying" || this.phase === "levelclear" || this.phase === "victory" ? 0.25 : 0.1, raw);
    this.last = now;
    this.watchPerformance(raw);
    this.checkSize();
    this.advance(real);
    this.scheduleNextFrame();
  };

  /** Aplica `baseScale * resScale` como relacion de pixeles del render (y reajusta el tamano si `resize`). */
  private applyResolution(resize = true): void {
    const pr = Math.max(0.4, this.baseScale * this.resScale);
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    if (resize) this.onResize();
  }

  /**
   * Resolucion dinamica: mide el tiempo medio de frame cada segundo y baja la resolucion de render (hasta 0,55 de la
   * base) si no se sostienen ~38 fps; la sube de nuevo, con paciencia, si sobra holgura. No vuelve a la escala que
   * acaba de causar el lag hasta pasados 40 s. Si en el minimo sigue lento, baja un escalon de calidad (maximo dos).
   */
  private watchPerformance(rawDt: number): void {
    const active = this.phase === "playing" || this.phase === "menu" || this.phase === "briefing";
    const P = this.perf;
    if (!active || rawDt <= 0 || rawDt > 0.6) { if (!active) { P.warm = 0; P.acc = 0; P.n = 0; } return; } // parones (pestana, carga) no cuentan
    this.frameMs.push(rawDt * 1000);
    if (this.frameMs.length > 240) this.frameMs.shift();
    if (!this.settings.dynamicRes || this.isSoftwareGl) return;
    P.warm += rawDt;
    if (P.warm < 2.5) return; // compilacion de shaders y subida de texturas
    P.acc += rawDt; P.n++; P.since += rawDt;
    if (P.acc < 1) return;
    const avg = P.acc / P.n;
    P.acc = 0; P.n = 0;
    if (P.since < 1.5) return;
    const MIN = 0.55;
    if (avg > 1 / 38) {
      P.fastFor = 0;
      if (this.resScale > MIN + 0.001) {
        P.ceiling = this.resScale; P.ceilAt = this.time;
        this.resScale = Math.max(MIN, +(this.resScale - (avg > 1 / 22 ? 0.15 : 0.08)).toFixed(2));
        this.applyResolution();
        P.since = 0;
        if (!P.notified) { P.notified = true; this.hud.message("Resolución dinámica: bajando la nitidez para ir fluido", 3, "info"); }
      } else if (P.qualitySteps < 2 && avg > 1 / 24) {
        const order: Quality[] = ["high", "medium", "low"];
        const next = order[order.indexOf(this.settings.quality) + 1];
        if (next) {
          P.qualitySteps++; P.since = 0;
          this.applySettings({ ...this.settings, quality: next });
          this.hud.message(`Rendimiento bajo (${Math.round(1 / avg)} fps): calidad ${next === "medium" ? "MEDIA" : "BAJA"}.`, 4, "warn");
        }
      }
    } else if (avg < 1 / 54 && this.resScale < 1) {
      if (++P.fastFor >= 5 && (this.resScale + 0.05 < P.ceiling - 0.001 || this.time - P.ceilAt > 40)) {
        this.resScale = Math.min(1, +(this.resScale + 0.05).toFixed(2));
        this.applyResolution();
        P.since = 0; P.fastFor = 0;
      }
    } else P.fastFor = 0;
  }

  /** Estadisticas de render para depuracion (`__umbral.perfStats()` con `?debug`). */
  perfStats(): { p50: number; p95: number; scale: number; pixelRatio: number; quality: string } {
    const a = [...this.frameMs].sort((x, y) => x - y);
    const at = (q: number) => (a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * q))].toFixed(1) : 0);
    return { p50: at(0.5), p95: at(0.95), scale: this.resScale, pixelRatio: +this.renderer.getPixelRatio().toFixed(2), quality: this.settings.quality };
  }

  /** Avanza la simulacion y renderiza un frame. Tambien lo usan las pruebas. */
  advance(realDt: number, renderFrame = true): void {
    let dt = Math.min(realDt, this.phase === "dying" || this.phase === "levelclear" || this.phase === "victory" ? 0.25 : 0.05);
    if (this.hitStop > 0) { this.hitStop -= dt; dt *= 0.05; }
    this.time += dt;
    sharedUniforms.uTime.value = this.time;
    const sim = this.sim;
    if (!sim || !this.view) { if (renderFrame) this.render(dt); return; }

    this.fx.glitch *= Math.exp(-dt * 6);
    this.fx.aberration *= Math.exp(-dt * 4);
    this.fx.staticNoise *= Math.exp(-dt * 5);
    this.fx.flash = Math.max(0, this.fx.flash - dt * 3.2);

    switch (this.phase) {
      case "playing": this.updatePlaying(dt); break;
      case "dying": this.updateDying(dt); break;
      case "levelclear": case "victory": this.updateOutro(dt); break;
      case "paused": break;
      default: this.updateIdle(dt); break;
    }
    const wdt = this.phase === "paused" ? 0 : dt;
    this.updateViews(wdt);
    this.updateCameraAndLights(wdt);
    this.updateFx(wdt);
    this.updateHud();
    if (renderFrame) this.render(wdt);
  }

  private updateIdle(dt: number): void {
    // fondo del menu / ficha de nivel: camara que avanza lentamente por el tunel central
    const sim = this.sim!;
    this.attractX += dt * 0.55;
    const lim = sim.maze.tunnelLimit - 2;
    if (this.attractX > lim) { this.attractX = -lim; this.watchT = 0; this.director?.stage.hide(); }
    if (this.phase === "menu" || this.phase === "briefing") this.updateWatcher(dt, lim);
    const z = sim.maze.cellToWorld(0, sim.maze.tunnelRow).z;
    const pos = new THREE.Vector3(this.attractX, K.EYE_H + Math.sin(this.time * 0.9) * 0.015, z + Math.sin(this.time * 0.31) * 0.25);
    // en pantallas anchas el pasillo queda a la derecha, donde no hay texto
    const aside = this.phase === "menu" ? -2.3 * clamp((this.rig.camera.aspect - 1) / 0.6, 0, 1) : 0;
    const tgt = new THREE.Vector3(this.attractX + 6, K.EYE_H + 0.05 + Math.sin(this.time * 0.4) * 0.05, z + aside + Math.sin(this.time * 0.2) * 0.35);
    this.rig.override = { pos, target: tgt, fov: this.rig.vfov(this.settings.fov), roll: Math.sin(this.time * 0.5) * 0.01 };
    if (this.phase === "menu" || this.phase === "briefing" || this.phase === "loading") this.audio.update(this.audioFrame(0));
  }

  /**
   * Menu y ficha: al fondo del pasillo hay alguien de pie con los ojos cerrados. La luz titila y, al volver, los tiene abiertos;
   * cada vez que titila esta mas cerca, y la ultima ya no hay nadie. En la ficha y con los sustos apagados se queda lejos.
   */
  private updateWatcher(dt: number, lim: number): void {
    const stage = this.director?.stage, near = this.phase === "menu" && this.settings.scares !== "off";
    if (!stage) return;
    const t0 = this.watchT, t = (this.watchT += dt), steps = near ? WATCHER : WATCHER.slice(0, 2);
    const z = this.sim!.maze.cellToWorld(0, this.sim!.maze.tunnelRow).z;
    for (const [at, d] of steps) {
      if (at ? t0 >= at || t < at : t0 > 0) continue;
      const x = this.attractX + d;
      if (x > lim) { stage.hide(); break; }
      const g = stage.figure((this.watchN % 4) as FaceKind, x, z, { yaw: -Math.PI / 2, roll: d < 6 ? 0.3 : 0 });
      if (!at) g.mode = "dormant";
      this.audio.playAt("lamp", x, 3, z);
    }
    if (t0 < WATCHER_GONE && t >= WATCHER_GONE) stage.hide();
    if (t >= WATCHER_CYCLE) { this.watchT = 0; this.watchN++; }
    const dip = (a: number, secs: number) => t > a - secs && t < a + 0.08;
    const dark = steps.some(([at]) => dip(at, 0.2)) || dip(WATCHER_GONE, 0.45) || dip(WATCHER_CYCLE, 0.2);
    this.lightsMul = dark ? 0 : 1;
    this.pitchDark = dark;
  }

  // -------------------------------------------------------------------------------------
  // Jugando
  // -------------------------------------------------------------------------------------

  private updatePlaying(dt: number): void {
    const sim = this.sim!;
    const p = sim.player;
    const axes = this.input.axes();
    const look = this.input.consumeLook();
    const sens = 0.0021 * this.settings.sensitivity;
    const yaw0 = p.yaw, pitch0 = this.rig.pitch;
    if (!Number.isFinite(p.yaw)) p.yaw = 0;
    if (!Number.isFinite(this.rig.pitch)) this.rig.pitch = 0;
    p.yaw -= (Number.isFinite(look.dx) ? look.dx : 0) * sens;
    p.yaw += axes.turn * 2.3 * dt;
    this.rig.pitch -= (Number.isFinite(look.dy) ? look.dy : 0) * sens * (this.settings.invertY ? -1 : 1);
    this.rig.pitch += axes.lookV * 1.5 * dt;
    this.rig.pitch = clamp(this.rig.pitch, -1.25, 1.25);
    this.yawVel += ((p.yaw - yaw0) / Math.max(dt, 1e-3) - this.yawVel) * Math.min(1, dt * 12);
    this.pitchVel += ((this.rig.pitch - pitch0) / Math.max(dt, 1e-3) - this.pitchVel) * Math.min(1, dt * 12);

    // pulso de la salida abierta cada 6 s, desde su direccion
    this.beaconT -= dt;
    if (this.beaconT <= 0) {
      this.beaconT = 6;
      const ed = this.exitDirection();
      if (ed !== null) {
        const w = sim.maze.cellToWorld(sim.maze.exit[0], sim.maze.exit[1]);
        const dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz) || 1;
        this.audio.playAt("beacon", p.x + (dx / d) * 6, 1.2, p.z + (dz / d) * 6);
      }
    }
    const ih = sim.interactHint;
    const hideKind = sim.interactHideKind;
    // con teclado, "E: esconderte..."; con el dedo ya se enciende el boton, y basta con decir que se puede. Dentro del escondite
    // la ayuda va en la etiqueta inferior, no en el centro
    const say = (keys: string, touch: string) => (this.input.touchActive ? touch : `E: ${keys}`);
    const interactHint =
      ih === "tape" ? say("recoger la cinta (suena en alto)", "Recoge la cinta (suena en alto)") :
      ih === "switch" ? say("encender la luz (hace ruido)", "Enciende la luz (hace ruido)") :
      ih !== "hide" ? null :
      hideKind === "vent" ? say("meterte en el conducto", "Métete en el conducto") :
      hideKind === "table" ? say("esconderte bajo la mesa", "Escóndete bajo la mesa") :
      say("esconderte en el armario", "Escóndete en el armario");
    if (this.input.needsLock && !this.input.locked) {
      this.lockHintT += dt;
      if (interactHint) this.hud.showHint(interactHint);
      else if (this.input.failedLocks === 0 && this.lockHintT > 0.4 && this.lockHintT < 5.0) this.hud.showHint("Clic para capturar el ratón · Q o flechas para girar");
    } else {
      this.hud.showHint(interactHint);
    }

    if (sim.hidden) {
      // el angulo de vision depende del tipo de escondite (armario estrecho, conducto medio, mesa panoramica)
      const base = Math.atan2(sim.hidden.wall[0], sim.hidden.wall[1]);
      let rel = p.yaw - base;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const yawLim = sim.hideYawLimit(sim.hidden.kind);
      const pitchLim = sim.hidden.kind === "vent" ? 0.28 : sim.hidden.kind === "table" ? 0.35 : 0.4;
      p.yaw = base + clamp(rel, -yawLim, yawLim);
      this.rig.pitch = clamp(this.rig.pitch, -pitchLim, pitchLim);
    }
    sim.update(dt, { forward: axes.forward, strafe: axes.strafe, sprint: this.input.sprint, sonar: this.input.sonar, bite: this.biteReq, interact: this.interactReq, lookBack: this.input.lookBack });
    this.biteReq = false; this.interactReq = false;
    this.levelTime += dt;
    this.playClock += dt;
    if (this.run) this.run.totalTime += dt;

    this.updateOpening(dt);
    this.handleEvents(sim.drainEvents());
    this.director?.update(dt);
    // durante el golpe y el descanso el laberinto tampoco hace de las suyas
    sim.envHold = this.director?.phase === "peak" || this.director?.phase === "relief";
    this.updateSonar(dt);
    this.updateTension(dt);
    this.updateHeartbeat(dt);

    if (this.dotStreakT > 0) { this.dotStreakT -= dt; if (this.dotStreakT <= 0) this.dotStreak = 0; }

    // bateria baja: parpadeo de la linterna y aviso
    if (p.lightOn && p.battery < 22) {
      this.lowBatteryT += dt;
      if (this.lowBatteryT > 8) { this.lowBatteryT = 0; this.tell("batteryLow"); }
    }

    if (sim.state === "caught") this.beginDeath();
    else if (sim.state === "complete") this.beginOutro();
  }

  private updateSonar(dt: number): void {
    const sim = this.sim!;
    this.hud.setSonarVisible(sim.player.sonarOpen);
    if (sim.player.sonarOpen) {
      this.sonarT -= dt;
      if (this.sonarT <= 0) { this.sonarT = K.SONAR_PING_INTERVAL; this.radar.ping(); this.audio.playPing(); }
      this.radar.draw(sim, this.time, dt);
    } else this.sonarT = 0;
  }
  private sonarT = 0;

  private updateTension(dt: number): void {
    const sim = this.sim!;
    this.tensionTimer -= dt;
    if (this.tensionTimer <= 0) {
      this.tensionTimer = 0.25;
      // un fantasma que se mueve en silencio no sube la tension hasta que esta casi encima (~4 celdas)
      const sources = sim.ghosts
        .filter((g) => (g.lethal || g.startled) && (!g.silent || Math.hypot(g.x - sim.player.x, g.z - sim.player.z) < 4 * K.CELL))
        .map((g) => g.cell);
      const pc = sim.maze.worldToCell(sim.player.x, sim.player.z);
      let t = 0;
      if (sources.length) {
        this.distField = sim.maze.distanceField(sources, this.distField ?? undefined);
        const d = this.distField[pc[1] * sim.maze.W + pc[0]];
        t = clamp(1 - d / 15, 0, 1);
        // linea de vision directa aumenta la tension
        for (const g of sim.ghosts) {
          if (!g.lethal || (g.silent && Math.hypot(g.x - sim.player.x, g.z - sim.player.z) > 4 * K.CELL)) continue;
          if (Math.hypot(g.x - sim.player.x, g.z - sim.player.z) < 18 && sim.maze.rayClear(sim.player.x, sim.player.z, g.x, g.z)) { t = Math.min(1, t + 0.3); break; }
        }
      }
      // dentro del armario el corazon sigue a la sospecha, no a la distancia
      if (sim.hidden) t = Math.max(t * 0.6, sim.hideThreat * 0.95);
      if (sim.powered) t *= 0.35;
      this.tensionTarget = t;
    }
    this.tension += (this.tensionTarget - this.tension) * Math.min(1, dt * (this.tensionTarget > this.tension ? 3 : 1.2));
    // la huida final: ya no suelta, crece hasta la puerta y se corta en seco al cruzarla
    const w = sim.maze.cellToWorld(sim.maze.exit[0], sim.maze.exit[1]), left = Math.hypot(w.x - sim.player.x, w.z - sim.player.z);
    this.escape += ((sim.exitUnlocked ? 0.4 + 0.45 * clamp(1 - left / 26, 0, 1) : 0) - this.escape) * Math.min(1, dt * 0.6);
  }

  private updateHeartbeat(dt: number): void {
    const t = this.tension;
    const p = this.sim!.player;
    const ex = 1 - p.stamina / K.STAMINA_MAX;
    const level = Math.max(t, p.exhausted ? 0.96 : ex * 0.65);
    if (level > 0.22) {
      this.heartAcc += dt * (1.0 + level * (p.exhausted ? 2.45 : 2.1));
      if (this.heartAcc >= 1) {
        this.heartAcc -= 1;
        this.audio.playHeartbeat(level);
        this.heartPulse = 1;
      }
    }
    this.heartPulse = Math.max(0, this.heartPulse - dt * 4);
  }

  // -------------------------------------------------------------------------------------
  // Eventos de la simulacion
  // -------------------------------------------------------------------------------------

  /** Ensena un aviso, si aun le quedan veces. `extra` completa el texto. */
  private tell(id: NoticeId, extra = ""): void {
    const { text, secs, tone, times }: Notice = NOTICES[id];
    if (times !== undefined) {
      const seen = this.progress.told[id] ?? 0;
      if (seen >= times || this.time - (this.toldAt.get(id) ?? -1e9) < NOTICE_GAP) return;
      this.toldAt.set(id, this.time);
      this.progress = { ...this.progress, told: { ...this.progress.told, [id]: seen + 1 } };
      saveProgress(this.progress);
    }
    this.hud.message((this.input.touchActive ? forTouch(text) : text) + extra, secs, tone);
  }

  private handleEvents(events: SimEvent[]): void {
    const sim = this.sim!;
    const view = this.view!;
    for (const e of events) {
      switch (e.type) {
        case "dot": {
          const [cx, cy] = sim.maze.worldToCell(e.x, e.z);
          view.dots.eat(cy * sim.maze.W + cx);
          this.dotStreak++; this.dotStreakT = 0.9;
          this.audio.playDot(this.dotStreak);
          this.jaws.chomp(0.2); this.pacman.chomp(0.5);
          this.particles.burst(e.x, 0.45, e.z, 4, 1.1, 0.5, 0.05, 0xffd24a, 0.2);
          break;
        }
        case "pellet": {
          sim.pellets.forEach((p, i) => { if (p.eaten) view.eatPellet(i); });
          this.audio.playPellet();
          this.particles.burst(e.x, 0.8, e.z, 36, 3.2, 0.9, 0.09, 0xffb02e, 1.2);
          this.rig.addTrauma(0.35);
          this.rig.fovPunch = 10;
          this.fx.flash = 0.35; this.fx.flashColor = [1, 0.85, 0.4];
          this.hud.flash("#ffb02e", 0.25, 0.4);
          this.tell("power");
          break;
        }
        case "powerEnd":
          this.tell("powerEnd");
          this.audio.playPowerEnd();
          break;
        case "ghostEaten": {
          this.audio.playGhostEaten(e.combo);
          this.jaws.stain(FACE_COLORS[e.ghost as FaceKind].base);
          this.hitStop = 0.1;
          this.rig.addTrauma(0.45);
          this.fx.glitch = Math.max(this.fx.glitch, 0.7);
          this.particles.burst(e.x, 1.1, e.z, 40, 3.5, 0.8, 0.1, 0x7a8cff, 0.6);
          const sp = this.project(e.x, 1.4, e.z);
          this.hud.popup(`+${e.points}`, e.combo > 1 ? "combo" : "points", sp?.x, sp?.y);
          if (this.run) this.run.ghostsEaten++;
          break;
        }
        case "fruitSpawn":
          view.fruit.show(e.x, e.z);
          this.audio.playFruitSpawn();
          this.tell("fruit", FRUIT_NAMES[this.level.fruit]);
          break;
        case "fruitExpire": view.fruit.hide(); break;
        case "fruitEaten": {
          view.fruit.hide();
          this.audio.playFruit();
          this.particles.burst(e.x, 0.9, e.z, 30, 2.6, 0.9, 0.08, 0xff4a4a, 1);
          const sp = this.project(e.x, 1.2, e.z);
          this.hud.popup(`+${e.points}`, "bonus", sp?.x, sp?.y);
          this.tell("energy");
          break;
        }
        case "ghostWake":
          this.audio.playWake(e.ghost, e.startled);
          if (e.startled) { this.rig.addTrauma(0.3); this.fx.glitch = Math.max(this.fx.glitch, 0.5); }
          break;
        case "ghostStartle":
          this.audio.playStartle(e.ghost);
          this.rig.addTrauma(0.12);
          break;
        case "spotted": {
          if (!e.silent) this.audio.playAt("crack", e.x, 1.9, e.z);
          this.director?.impulse(0.12);
          // si lo estas mirando tu a el, se para el mundo: calla el fondo y la vista se estrecha
          const p = sim.player, dx = e.x - p.x, dz = e.z - p.z, [fx, fz] = p.viewVec();
          if (fx * dx + fz * dz < 0.6 * Math.hypot(dx, dz)) break;
          this.audio.duck?.(0.3, sim.diff.stare);
          this.rig.fovPunch = -7;
          break;
        }
        case "waveChange": this.audio.playWaveChange(e.mode === "chase"); break;
        case "caught": break; // se gestiona al terminar el update
        case "exitUnlocked":
          this.audio.playExitUnlocked();
          this.tell("exit");
          this.rig.addTrauma(0.3);
          break;
        case "levelComplete": break;
        case "extraLife":
          this.audio.playExtraLife();
          this.tell("extraLife");
          break;
        case "wrap": if (e.who === "player") { this.lastWrapT = this.time; this.audio.playWrap(); } break;
        case "step": this.audio.playStep(e.running); break;
        case "exhausted": this.audio.playExhausted(); this.tell("exhausted"); break;
        case "recovered": this.audio.playRecovered(); break;
        case "batteryDead": this.audio.playBatteryDead(); this.tell("batteryDead"); break;
        case "frozen":
          this.audio.playFreeze(e.frozen);
          if (e.frozen) this.tell("static");
          break;
        case "battery":
          this.audio.playPickup();
          this.particles.burst(e.x, 0.7, e.z, 18, 1.6, 0.7, 0.06, 0x7dff6a, 0.5);
          this.tell("battery");
          break;
        case "switch":
          this.audio.playSwitch();
          this.rig.addTrauma(0.2);
          this.tell(e.alerted > 0 ? "switchHeard" : "switch");
          break;
        case "streak":
          this.audio.playStreak(e.mult);
          this.hud.popup(`RACHA x${e.mult}`, "combo", 0.5, 0.3);
          this.rig.fovPunch = Math.max(this.rig.fovPunch, 1.5 + e.mult * 0.8);
          break;
        case "streakLost":
          this.audio.playStreakLost();
          break;
        case "nearMiss":
          this.audio.playNearMiss();
          this.rig.addTrauma(0.22);
          this.fx.aberration = Math.max(this.fx.aberration, 0.5);
          this.hud.popup(`POR UN PELO +${e.points}`, "bonus", 0.5, 0.36);
          this.director?.impulse(0.25);
          break;
        case "tape": {
          const tape = findTape(sim.level.theme, e.index);
          this.particles.burst(e.x, 0.3, e.z, 12, 1.2, 0.6, 0.05, 0xff6a4a, 0.4);
          this.hud.popup(`+${e.points}`, "bonus");
          if (!tape) break;
          this.audio.playTape(["BRUNO", "PETRA", "ÍÑIGO", "CLAUDIO"].indexOf(tape.who) >>> 0);
          if (!this.progress.tapes.includes(tape.id)) {
            this.progress = { ...this.progress, tapes: [...this.progress.tapes, tapeId(sim.level.theme, e.index)] };
            saveProgress(this.progress);
          }
          this.hud.showTape(tape, this.progress.tapes.length, TAPES.length, 11);
          if (e.alerted > 0) this.tell("tapeHeard");
          break;
        }
        case "gasp":
          this.audio.playGasp();
          this.rig.addTrauma(0.25);
          this.tell("gasp");
          break;
        case "hide": {
          this.audio.playHide(e.inside);
          if (e.inside) this.tell(e.seen ? "hideSeen" : `hide${e.kind ?? "locker"}`);
          break;
        }
        case "heartBeat":
          if (e.result === "hit") {
            this.audio.playHeartbeat(0.55);
            this.heartPulse = 0.85;
          } else {
            this.audio.playHeartbeat(0.95);
            this.rig.addTrauma(0.14);
            this.fx.aberration = Math.max(this.fx.aberration, 0.35);
          }
          break;
        case "bite":
          triggerBiteHaptics(e.stunned > 0);
          if (e.stunned > 0) {
            this.audio.playFreeze(true);
            this.rig.addTrauma(0.3); this.hitStop = 0.08;
            this.fx.glitch = Math.max(this.fx.glitch, 0.6);
            this.tell("bite");
          } else if (e.eaten === 0) this.tell("biteMiss");
          break;
        case "steamWarning": {
          const d = Math.hypot(e.x - sim.player.x, e.z - sim.player.z);
          if (d < 18) this.audio.playAt("steamWarning", e.x, 1.2, e.z);
          break;
        }
        case "steamErupt": {
          const d = Math.hypot(e.x - sim.player.x, e.z - sim.player.z);
          if (d < 22) {
            this.audio.playAt("steamBurst", e.x, 1.2, e.z);
            for (let k = 0; k < 10; k++) {
              this.smoke.emit(
                e.x + (Math.random() - 0.5) * 0.5, 0.8 + Math.random() * 0.7, e.z + (Math.random() - 0.5) * 0.5,
                (Math.random() - 0.5) * 2.2, 0.3 + Math.random() * 0.8, (Math.random() - 0.5) * 2.2,
                1.8 + Math.random() * 1.0, 1.6 + Math.random() * 0.8, 0.4, 0.5, 1.6,
              );
            }
          }
          if (d < 7.5 && !sim.hidden) {
            this.rig.addTrauma(0.22);
            this.tell("steam");
          }
          break;
        }
        case "steamHurt":
          this.audio.playSteamCough();
          this.rig.addTrauma(0.24);
          this.hud.flash("#ffd4b8", 0.22, 0.45);
          this.tell("steamHurt");
          break;
        case "zoneFlicker":
          this.audio.playAt("steamWarning", e.x, 1.5, e.z);
          this.fx.glitch = Math.max(this.fx.glitch, 0.35);
          this.tell("zoneFlicker");
          break;
        case "zoneBlackout":
          this.audio.playAt("breaker", e.x, 1.5, e.z);
          this.rig.addTrauma(0.28);
          this.fx.glitch = Math.max(this.fx.glitch, 0.55);
          this.particles.burst(e.x, 1.35, e.z, 22, 2.4, 0.6, 0.06, 0xffb84a, 1.4);
          this.tell("zoneBlackout");
          this.director?.impulse(0.2);
          break;
        case "mazeShift": {
          view.rebuildWalls(sim.maze, [e.closed, e.opened]);
          view.dots.sync(sim.dotGrid);
          this.audio.playAt("mazeShift", e.x, 1.2, e.z);
          this.rig.addTrauma(0.18);
          this.fx.aberration = Math.max(this.fx.aberration, 0.55);
          this.fx.glitch = Math.max(this.fx.glitch, 0.38);
          this.tell("mazeShift");
          break;
        }
      }
    }
  }

  private project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(x, y, z).project(this.rig.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  // -------------------------------------------------------------------------------------
  // Muerte y fin de nivel
  // -------------------------------------------------------------------------------------

  private beginDeath(): void {
    const sim = this.sim!;
    const g = sim.caughtBy!;
    this.director?.cancel();
    this.lightsMul = 1;
    this.openT = -1; this.fx.blackout = 0;
    this.setPhase("dying");
    this.input.capture = false;
    this.hud.showHint(null);
    this.hud.setSonarVisible(false);
    this.audio.playHeartbeat(1);
    const idx = sim.ghosts.indexOf(g);
    this.dyingGhost = idx;
    const eye = new THREE.Vector3(sim.player.x, K.EYE_H, sim.player.z);
    const gv = this.ghostViews[idx];
    this.rig.mode = "fp";
    this.scare.startDeath(g.kind as FaceKind, gv, eye, this.rig.forward.clone());
  }

  private updateDying(dt: number): void {
    const done = this.scare.updateDeath(dt);
    if (!done) return;
    const sim = this.sim!;
    const gameOver = sim.loseLife();
    this.fx.blackout = 0; this.fx.staticNoise = 0;
    if (gameOver) {
      this.saveHigh();
      this.audio.playGameOver();
      this.hud.setVisible(false);
      this.setPhase("gameover");
    } else {
      this.respawnView();
      this.director?.impulse(1);
      this.director?.reset(20);
      this.openEyes(true);
      this.input.clear();
      this.input.capture = true;
      this.setPhase("playing");
      this.input.requestLock();
      this.hud.message(sim.lives === 1 ? "Te queda una vida" : `Te quedan ${sim.lives} vidas`, 2.4, "warn");
      this.rig.pitch = 0;
    }
  }

  private respawnView(): void {
    for (const gv of this.ghostViews) { gv.group.scale.setScalar(1); }
    this.view?.fruit.hide();
    this.dyingGhost = -1;
  }

  /** Entrar al laberinto o volver en si tras morir: se abren los ojos a oscuras y las lamparas se encienden una a una. */
  private openEyes(woke: boolean): void {
    const p = this.sim!.player, [fx, fz] = p.viewVec();
    this.openT = 0; this.woke = woke;
    this.fx.blackout = 1;
    this.view!.ripple("rise", p.x, p.z);
    if (!woke) this.audio.playAt("bang", p.x - fx * 2.6, 1.2, p.z - fz * 2.6); // la puerta, a tu espalda
  }

  private updateOpening(dt: number): void {
    if (this.openT < 0) return;
    const t0 = this.openT, t = (this.openT += dt);
    if (this.woke && t0 < 0.4 && t >= 0.4) this.audio.playGasp();
    this.fx.blackout = eyelids(t);
    if (t >= EYES_OPEN) this.openT = -1;
  }

  private beginOutro(): void {
    this.director?.cancel();
    this.lightsMul = 1;
    this.outroT = 0;
    this.openT = -1;
    const { player: p, maze } = this.sim!, [dx, dz] = maze.exitDir, end = maze.cellToWorld(maze.exit[0], maze.exit[1]);
    this.view!.ripple("fall", p.x, p.z);
    this.outro = {
      x0: p.x, z0: p.z, x1: end.x - dx * STAIRS_AT, z1: end.z - dz * STAIRS_AT, yaw: Math.atan2(dx, dz),
      awaited: this.settings.scares !== "off" && (this.run?.levelIndex ?? 0) > 0 && Math.random() < 0.35,
    };
    this.input.capture = false;
    this.hud.setSonarVisible(false);
    this.audio.playLevelComplete();
    this.hud.message("¡LO LOGRASTE!", 3, "good");
    this.saveLevelProgress();
    this.setPhase(this.isFinalLevel ? "victory" : "levelclear");
  }

  private updateOutro(dt: number): void {
    if (this.outroT < 0) return;
    const t0 = this.outroT, t = (this.outroT += dt), p = this.sim!.player, o = this.outro, at = (s: number) => t0 < s && t >= s;
    if (dt <= 0 || t > 3) return;
    // te encaminas a la escalera mientras las lamparas se apagan a tu espalda, cada vez mas cerca; la puerta se cierra y negro
    const e = 1 - (1 - Math.min(1, t / 2.4)) ** 2, x = o.x0 + (o.x1 - o.x0) * e, z = o.z0 + (o.z1 - o.z0) * e, turn = Math.min(1, dt * 4.5);
    p.vx = (x - p.x) / dt; p.vz = (z - p.z) / dt; p.x = x; p.z = z;
    p.yaw += Math.atan2(Math.sin(o.yaw - p.yaw), Math.cos(o.yaw - p.yaw)) * turn;
    p.viewYaw = p.yaw;
    this.rig.pitch += (-0.2 - this.rig.pitch) * turn;
    if (at(0.35) || at(0.9) || at(1.5)) this.audio.playStep(false);
    if (at(2)) this.audio.playAt("bang", x + Math.sin(o.yaw) * 2, 1.4, z + Math.cos(o.yaw) * 2);
    if (!o.awaited) { this.fx.blackout = ramp(1.2, 2.2, t); return; }
    // a veces falla tambien la linterna y, abajo, algo abre los ojos; parpadea y ya esta mas cerca
    if (at(1.45)) { this.lightsMul = this.beamMul = 0; this.pitchDark = true; }
    const near = t > 2.04, d = near ? 1.8 : 3.8, eye = this.rig.camera.position;
    this.eyes.place(eye.x - Math.sin(o.yaw) * d, near ? 0.42 : 0.16, eye.z - Math.cos(o.yaw) * d, eye.x, eye.z, ((this.run?.levelIndex ?? 0) % 4) as FaceKind);
    this.eyes.nearer(eye, 0.18 / d);
    this.eyes.setAlpha(near ? ramp(2.1, 2.16, t) : ramp(1.6, 1.72, t) - ramp(1.95, 2.02, t));
    this.fx.blackout = t < 2.45 ? 0 : 1;
  }

  /** Guarda la marca del descenso (libre o del dia) si mejora la anterior. */
  private saveDescent(): void {
    const sim = this.sim, run = this.run;
    if (!sim || !run || run.mode === "campaign") return;
    const d = { ...this.progress.descent };
    const depth = run.levelIndex + 1;
    if (run.mode === "daily") {
      const same = d.dailyKey === run.dayKey;
      d.dailyKey = run.dayKey;
      d.dailyDepth = Math.max(same ? d.dailyDepth : 0, depth);
      d.dailyScore = Math.max(same ? d.dailyScore : 0, sim.score);
    } else {
      d.bestDepth = Math.max(d.bestDepth, depth);
      d.bestScore = Math.max(d.bestScore, sim.score);
    }
    this.progress = { ...this.progress, descent: d };
    saveProgress(this.progress);
  }

  private saveHigh(): void {
    const sim = this.sim;
    if (!sim) return;
    if (this.run && this.run.mode !== "campaign") { this.saveDescent(); return; }
    if (sim.score > this.progress.highScore) {
      this.progress = { ...this.progress, highScore: sim.score };
      saveProgress(this.progress);
    }
  }

  private saveLevelProgress(): void {
    const sim = this.sim, run = this.run;
    if (!sim || !run) return;
    if (run.mode !== "campaign") { this.saveDescent(); return; }
    const p = { ...this.progress };
    p.highScore = Math.max(p.highScore, sim.score);
    p.unlocked = Math.max(p.unlocked, Math.min(CAMPAIGN.length - 1, run.levelIndex + 1));
    const key = String(run.levelIndex);
    p.bestScoreByLevel = { ...p.bestScoreByLevel, [key]: Math.max(p.bestScoreByLevel[key] ?? 0, sim.score) };
    const rank = this.summary().rank, prev = p.rankByLevel[key];
    const top = bestRank(prev, rank);
    this.newRank = top !== prev;
    p.rankByLevel = { ...p.rankByLevel, [key]: top };
    if (run.levelIndex >= CAMPAIGN.length - 1) p.completedRuns += 1;
    this.progress = p;
    saveProgress(p);
  }

  // =====================================================================================
  // Vistas, camara y luces
  // =====================================================================================

  private updateViews(dt: number): void {
    const sim = this.sim!, view = this.view!;
    const p = sim.player;
    const frightLow = sim.frightTimer > 0 && sim.frightTimer < 2.2;

    // fondo de menu: camara propia y todas las zonas encendidas
    const idle = this.phase === "menu" || this.phase === "briefing" || this.phase === "loading";
    const eye = this.rig.camera.position;
    view.update({
      time: this.time, dt, playerX: eye.x, playerZ: eye.z,
      mouth: this.mouth.set(p.x - Math.sin(p.viewYaw) * 0.3, 0.5, p.z - Math.cos(p.viewYaw) * 0.3),
      lightsMul: this.lightsMul, powered: sim.powered, exitUnlocked: sim.exitUnlocked,
      pitch: this.pitchDark, squeeze: idle ? 0 : this.director?.squeeze, progress: idle ? 0 : sim.dotsEaten / Math.max(1, sim.totalDots),
      zoneLit: idle ? sim.zoneLit.map(() => 5) : sim.zoneLit,
      zoneFlicker: sim.zoneFlicker,
      sectorOutage: sim.sectorOutage,
      steamVents: sim.steamVents,
      ghosts: sim.ghosts.filter((g) => g.lethal).map((g) => ({ x: g.x, z: g.z })),
    });

    const near = idle ? undefined : view.struck.find((f) => Math.hypot(f.x - p.x, f.z - p.z) < 15);
    if (near) this.audio.playAt("lamp", near.x, 3, near.z);

    // fantasmas
    // cada fantasma tine de su color el pasillo por el que viene: se le ve llegar por el resplandor en la esquina
    const field = view.field;
    sim.ghosts.forEach((g, i) => {
      const gv = this.ghostViews[i];
      if (i === this.dyingGhost && this.phase === "dying") return;
      // en el menu estorban: la camara pasearia a traves del que duerme en mitad del pasillo
      gv.group.visible = !idle;
      if (idle) return;
      gv.update(dt, this.time, g, p.x, p.z, frightLow);
      const d = Math.hypot(g.x - p.x, g.z - p.z);
      if (g.silent && d > 4) return; // en silencio tampoco lo delata su luz
      field.add(g.x, g.z, gv.glowColor, gv.lightIntensity * GLOW_GAIN);
    });
    if (sim.fruit.active) field.add(sim.fruit.x, sim.fruit.z, this.selfGlow, 0.2);
    field.add(p.x, p.z, this.selfGlow, sim.powered ? 0.5 + 0.12 * Math.sin(this.time * 12) : 0.035);
    if (this.bounce.level > 0.003) field.add(this.bounce.x, this.bounce.z, this.bounceColor, this.bounce.level, "bounce");
    field.end();

    // aparicion del director
    const fk = this.director?.fake;
    if (fk) fk.view.update(dt, this.time, fk.g, idle ? eye.x : p.x, idle ? eye.z : p.z, false);

    // zonas apagadas: menos luz ambiente, mas niebla
    const dTarget = this.phase === "playing" || this.phase === "dying" ? sim.darknessAt(p.x, p.z) : 0;
    this.darkness += (dTarget - this.darkness) * Math.min(1, dt * 1.8);
    const th = this.theme;
    if (th) {
      // los ojos se acostumbran: sin linterna (o escondido) en unos segundos se distinguen siluetas; al encenderla se pierde
      const dark = this.phase === "playing" && (!p.lightOn || !!sim.hidden);
      this.adapt += ((dark ? 1 : 0) - this.adapt) * Math.min(1, dt * (dark ? 0.55 : 3));
      const see = (1 + 4.2 * this.adapt) * (this.pitchDark ? 0.18 : 1);
      this.hemi.intensity = th.hemiIntensity * AMBIENT_KEEP * (1 - 0.82 * this.darkness) * see;
      this.ambient.intensity = th.ambientIntensity * AMBIENT_KEEP * (1 - 0.8 * this.darkness) * see;
      this.view?.setAmbient(this.hemi, this.ambient);
      lfUniforms.uLfGain.value.x = idle ? 1.8 : 1 + 1.1 * this.adapt;
      const fog = this.scene.fog as THREE.FogExp2 | null;
      const st = sim.steamExposure;
      if (fog) {
        // dentro del vapor la niebla se cierra y se aclara con la luz que haya alli (a oscuras sigue siendo negra)
        fog.density = th.fogDensity * (1 + 0.6 * this.darkness + st * 5);
        field.sample(p.x, p.z, this.steamLight);
        this.steamLight.multiplyScalar(0.12);
        this.steamLight.r += lfUniforms.uBeamCol.value.r * 0.012;
        this.steamLight.g += lfUniforms.uBeamCol.value.g * 0.012;
        this.steamLight.b += lfUniforms.uBeamCol.value.b * 0.012;
        fog.color.setHex(th.fogColor).lerp(this.steamLight, clamp(st * 1.1, 0, 0.9));
      }
      lfUniforms.uLfGain.value.y = AIR_GLOW * (th.fogDensity / 0.055) * (1 + 0.7 * this.darkness + st * 1.5);
    }

    // fruta
    view.fruit.update(dt, p.x, p.z, sim.fruit.timer);

    this.particles.update(dt);
    this.updateSteam(dt);

    // pellets comidos (sincroniza)
    sim.pellets.forEach((pl, i) => { if (pl.eaten && !view.pellets[i].eaten) view.eatPellet(i); });
  }

  private updateSteam(dt: number): void {
    const view = this.view, sim = this.sim;
    this.smoke.update(dt);
    if (!view || !sim || dt <= 0) return;
    const p = sim.player;
    for (const v of view.vents) {
      if (Math.hypot(v.x - p.x, v.z - p.z) > 16) continue;
      if (Math.random() < dt * 3.2) {
        this.smoke.emit(v.x + (Math.random() - 0.5) * 0.2, 0.3, v.z + (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.4, 0.8 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4, 3.2, 1.5, 0.3, 0.05, 0.7);
      }
    }
    // neblina rasante: jirones que se arrastran por el suelo y cruzan el haz de la linterna
    this.mistT -= dt;
    if (this.mistT <= 0) {
      this.mistT = (this.settings.quality === "low" ? 0.7 : 0.38) / (1 + 1.4 * this.darkness);
      const a = Math.random() * Math.PI * 2, r = 2.5 + Math.random() * 7;
      const [cx, cy] = sim.maze.worldToCell(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r);
      if (sim.maze.isWalkable(cx, cy)) {
        const w = sim.maze.cellToWorld(cx, cy);
        this.smoke.emit(w.x + (Math.random() - 0.5) * 1.2, 0.12 + Math.random() * 0.25, w.z + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.3, 0.01, (Math.random() - 0.5) * 0.3, 7 + Math.random() * 4, 2.2 + Math.random(), 0.16 + 0.08 * this.darkness, 0.004, 0.15);
      }
    }
    // valvulas dinamicas de vapor en los pasillos
    for (const sv of sim.steamVents) {
      if (sv.state === "idle") continue;
      const dist = Math.hypot(sv.x - p.x, sv.z - p.z);
      if (dist > 20) continue;
      const nx = sv.x + sv.wall[0] * (K.CELL * 0.34);
      const nz = sv.z + sv.wall[1] * (K.CELL * 0.34);
      if (sv.state === "warning") {
        if (Math.random() < dt * 14) {
          const v = 1.6 + Math.random();
          this.smoke.emit(nx, 1.15, nz, -sv.wall[0] * v + (Math.random() - 0.5) * 0.3, 0.2, -sv.wall[1] * v + (Math.random() - 0.5) * 0.3, 0.9, 0.7, 0.3, 0.5, 2);
        }
        continue;
      }
      // chorro a presion: sale fino y rapido, choca con el otro muro y se abre en una nube que sube
      this.steamAcc += dt * 26;
      while (this.steamAcc >= 1) {
        this.steamAcc -= 1;
        const v = 4.2 + Math.random() * 2.6, side = (Math.random() - 0.5) * 1.1;
        this.smoke.emit(
          nx, 1.05 + Math.random() * 0.2, nz,
          -sv.wall[0] * v + sv.wall[1] * side, (Math.random() - 0.3) * 0.9, -sv.wall[1] * v + sv.wall[0] * side,
          1.5 + Math.random() * 1.1, 1.5 + Math.random() * 0.7, 0.42, 0.75, 2.6,
        );
      }
    }
  }

  private updateCameraAndLights(dt: number): void {
    const sim = this.sim!;
    const p = sim.player;
    const exertion = clamp(1 - p.stamina / K.STAMINA_MAX, 0, 1) * (p.running || p.exhausted ? 1 : 0.5);
    this.rig.forceFp = !!sim.hidden;
    this.rig.targetEyeH = sim.hidden ? sim.hideEyeHeight(sim.hidden.kind) : K.EYE_H;
    if (sim.hidden && sim.hideThreat > 0.5) this.rig.trauma = Math.max(this.rig.trauma, (sim.hideThreat - 0.5) * 0.3); // tiemblas
    if (this.phase === "playing" || this.phase === "paused" || this.phase === "levelclear") {
      this.rig.update(dt, p, sim.maze, { exertion, tension: Math.max(this.tension, (this.director?.squeeze ?? 0) * 0.8), frozen: false });
    } else {
      this.rig.update(dt, p, sim.maze, { exertion: 0, tension: this.tension, frozen: false });
    }
    const cam = this.rig.camera;

    // Pac-Man 3a persona / mandibulas 1a persona
    // dentro del escondite siempre se ve en primera persona: la camara en tercera quedaria dentro del mueble
    const tp = this.rig.mode === "tp" && this.phase !== "menu" && this.phase !== "briefing" && !this.rig.override && !sim.hidden;
    this.pacman.group.visible = tp;
    if (tp) {
      this.pacman.group.position.set(p.x, 0, p.z);
      this.pacman.group.rotation.y = p.yaw + Math.PI;
      this.pacman.update(dt, {
        moving: p.moving, speed: p.speed, running: p.running, powered: sim.powered,
        fear: this.tension, time: this.time, exhausted: p.exhausted,
      });
    }
    const showJaws = !tp && !sim.hidden && (this.phase === "playing" || this.phase === "paused" || this.phase === "levelclear");
    this.jaws.scene.visible = showJaws;
    if (showJaws) {
      this.jaws.update(dt, {
        time: this.time, speed: p.speed, running: p.running, exhausted: p.exhausted, powered: sim.powered,
        yawVel: this.yawVel, pitchVel: this.pitchVel, bobY: (cam.position.y - K.EYE_H), fear: this.tension, glow: this.fx.flash * 0.5,
        light: this.view!.field.sample(p.x, p.z, this.jawLight), lamp: clamp(this.headlamp.intensity / BEAM_POWER, 0, 1),
      });
    }

    // linterna (headlamp) y brillo propio de Pac-Man
    const head = this.headlamp;
    const forward = this.rig.forward;
    const origin = tp ? new THREE.Vector3(p.x, K.EYE_H, p.z) : cam.position;
    head.position.copy(origin);
    this.headTarget.position.copy(origin).addScaledVector(tp ? new THREE.Vector3(-Math.sin(p.viewYaw) * Math.cos(this.rig.pitch), Math.sin(this.rig.pitch), -Math.cos(p.viewYaw) * Math.cos(this.rig.pitch)) : forward, 10);
    let inten = BEAM_POWER * clamp(p.battery / 30, 0.0, 1) * (0.6 + 0.4 * clamp(p.battery / 100, 0, 1));
    if (p.lightOn && p.battery < 22) {
      if (Math.sin(this.time * 31) + Math.sin(this.time * 17) > 1.2 - (22 - p.battery) * 0.04) inten *= 0.15;
    }
    if (p.sonarOpen) inten *= 0.5;
    // un fantasma cerca interfiere con la linterna: titila mas cuanto mas cerca
    let nearest = 99;
    for (const g of sim.ghosts) {
      if (!g.lethal) continue;
      const d = Math.hypot(g.x - p.x, g.z - p.z);
      // en silencio la linterna solo delata al fantasma cuando ya esta casi encima
      nearest = Math.min(nearest, g.silent && d > 3.5 ? 99 : d);
    }
    if (nearest < 8) {
      const k = (8 - nearest) / 8;
      if (Math.sin(this.time * 47) + Math.sin(this.time * 23 + 1.3) > 1.7 - k * 1.7) inten *= 0.08;
    }
    // un muro pegado a la cara no se quema: el haz cede un poco segun lo que tenga delante (varios rayos a lo ancho)
    let wallD = 9;
    const aimX = -Math.sin(p.viewYaw), aimZ = -Math.cos(p.viewYaw);
    for (const off of [-0.3, 0, 0.3]) {
      const a = p.viewYaw + off;
      const d = rayDistance(sim.maze, p.x, p.z, -Math.sin(a), -Math.cos(a), 9);
      wallD = off === 0 ? Math.min(wallD, d) : Math.min(wallD, d * 1.6);
    }
    this.headDist += (wallD - this.headDist) * Math.min(1, dt * 8);
    inten *= clamp(Math.pow(this.headDist / 3.2, 0.7), 0.45, 1);
    inten *= this.phase === "menu" || this.phase === "briefing" ? this.lightsMul : this.beamMul;
    const lit = p.lightOn && this.phase !== "dying" ? inten : 0;
    head.intensity = lit;
    // el haz en el aire (polvo, neblina, vapor) y su rebote en lo que ilumina
    const beam = lfUniforms.uBeamCol.value.copy(head.color).multiplyScalar(lit);
    lfUniforms.uBeamPos.value.copy(head.position);
    lfUniforms.uBeamDir.value.copy(this.headTarget.position).sub(head.position).normalize();
    lfUniforms.uLfGain.value.w = tp ? 0 : BEAM_HAZE * (1 + this.darkness * 0.6 + sim.steamExposure * 3);
    this.bounceColor.copy(beam);
    const hit = Math.max(0.4, Math.min(this.headDist, 7) - 0.5);
    this.bounce.x = p.x + aimX * hit; this.bounce.z = p.z + aimZ * hit;
    this.bounce.level = lit > 0 ? 0.02 * clamp(1.6 - this.headDist / 8, 0.4, 1.4) : 0;
  }

  private updateFx(dt = 0): void {
    const sim = this.sim!;
    const p = sim.player;
    const fx = this.fx;
    fx.time = this.time;
    const t = this.tension, sq = this.phase === "playing" ? this.director?.squeeze ?? 0 : 0;
    const exTarget = p.exhausted ? 1 : clamp((0.28 - p.stamina / K.STAMINA_MAX) / 0.28, 0, 0.58) * (p.running ? 1 : 0.6);
    const exRate = exTarget > this.exhaustFx ? 4.5 : 2.2;
    this.exhaustFx += (exTarget - this.exhaustFx) * (dt > 0 ? Math.min(1, dt * exRate) : 1);
    const ex = this.exhaustFx;
    fx.pulse = Math.max(t > 0.2 ? this.heartPulse * t : 0, ex * (0.42 + 0.58 * this.heartPulse));
    const dd = this.scare.deathDark;
    const st = sim.steamExposure;
    fx.blur = clamp(ex * 0.88 + (sim.hidden ? sim.hideThreat * 0.22 : 0) + st * 0.28, 0, 1);
    fx.vignette = clamp((22 - p.battery) / 22, 0, 1) * 0.5 + (p.invuln > 0 ? 0.25 : 0) + this.darkness * 0.22 + (sim.hidden ? 0.4 : 0) + st * 0.48 + ex * 0.52 + sq * sq * 0.24 + dd;
    fx.desaturate = Math.max(t * 0.28 + ex * 0.34 + st * 0.45 + sq * 0.14, dd);
    fx.brightness = this.settings.brightness;
    fx.grain = 0.05 + t * 0.07 + st * 0.05 + ex * 0.04 + sq * 0.035;
    if (this.phase !== "dying" && this.phase !== "levelclear") fx.glitch = Math.max(fx.glitch, t * 0.06);
    fx.aberration = Math.max(fx.aberration, t * 0.25 + st * 0.35 + ex * 0.28 + (this.time - this.lastWrapT < 0.25 ? 0.6 : 0));
  }

  /** Angulo de la salida respecto a la mirada (null si no esta abierta, esta cerca o el jugador esta escondido). */
  private exitDirection(): number | null {
    const sim = this.sim;
    if (!sim || !sim.exitUnlocked || sim.hidden || this.phase !== "playing") return null;
    const w = sim.maze.cellToWorld(sim.maze.exit[0], sim.maze.exit[1]);
    const dx = w.x - sim.player.x, dz = w.z - sim.player.z;
    if (Math.hypot(dx, dz) < 6 * K.CELL) return null;
    const f = this.rig.forward, fl = Math.hypot(f.x, f.z) || 1;
    const fx = f.x / fl, fz = f.z / fl;
    return Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz);
  }

  private updateHud(): void {
    const sim = this.sim!;
    const p = sim.player;
    const s: HudState = {
      score: sim.score,
      highScore: Math.max(this.record, sim.score),
      lives: sim.lives,
      maxLives: Math.max(sim.lives, this.run ? DIFFICULTIES[this.run.diff].lives : sim.lives),
      dotsLeft: sim.remainingDots,
      totalDots: sim.totalDots,
      levelLabel: `${this.level.subtitle} · ${this.level.name}`,
      stamina: p.stamina / K.STAMINA_MAX,
      battery: p.battery / K.BATTERY_MAX,
      bite: 1 - sim.biteCd / sim.biteCooldown,
      exhausted: p.exhausted,
      lightOn: p.lightOn,
      powerFrac: sim.powered ? sim.frightTimer / Math.max(0.01, sim.frightTotal) : 0,
      powerLow: sim.powered && sim.frightTimer < 2.2,
      camera: this.rig.mode,
      hidden: !!sim.hidden,
      hideKind: sim.hidden ? sim.hidden.kind : null,
      holding: sim.holdingBreath,
      hideThreat: sim.hideThreat,
      heartMinigame: sim.heartMinigame,
      heartPhase: sim.heartPhase,
      heartWindow: sim.heartWindow,
      heartStress: sim.heartStress,
      heartFeedback: sim.heartFeedback,
      crosshair: this.rig.mode === "fp" && !sim.hidden && this.outroT < 0,
      sonar: p.sonarOpen,
      exitOpen: sim.exitUnlocked,
      exitDir: this.exitDirection(),
      streakMult: sim.streakMult,
      streakTime: sim.streak > 0 ? clamp(sim.streakT / sim.streakWindow, 0, 1) : 0,
      streakNext: streakProgress(sim.streak),
      exposure: sim.exposure,
      fruitName: sim.fruit.active ? FRUIT_NAMES[this.level.fruit] : null,
      muted: this.settings.muted,
      interactHint: sim.interactHint,
      touch: this.input.touchActive,
    };
    this.hud.update(s);
  }

  private audioFrame(dt: number): AudioFrame {
    const sim = this.sim!;
    const p = sim.player;
    const cam = this.rig;
    const nearGhost = !!sim.hidden && sim.ghosts.some((g) => g.lethal && Math.hypot(g.x - p.x, g.z - p.z) < 5.5);
    return {
      dt,
      listener: { x: cam.position.x, y: cam.position.y, z: cam.position.z, fx: cam.forward.x, fy: cam.forward.y, fz: cam.forward.z },
      tension: this.tension,
      exertion: clamp(1 - p.stamina / K.STAMINA_MAX, 0, 1),
      exhausted: p.exhausted,
      moving: p.moving,
      running: p.running,
      powered: sim.powered,
      powerLow: sim.powered && sim.frightTimer < 2.2,
      progress: sim.dotsEaten / Math.max(1, sim.totalDots),
      chasing: sim.ghosts.some((g) => g.mode === "chase"),
      sonar: p.sonarOpen,
      theme: sim.level.theme,
      darkness: this.darkness,
      hidden: !!sim.hidden,
      hiddenNearGhost: nearGhost,
      holding: sim.holdingBreath,
      dead: this.phase === "dying",
      dread: { full: 1, nofullscreen: 1, reduced: 0.6, off: 0.35 }[this.settings.scares] * (this.run ? DIFFICULTIES[this.run.diff].ambientScares : 1),
      fear: this.director && this.phase === "playing" ? { phase: this.director.phase, squeeze: Math.max(this.director.squeeze, this.escape) } : undefined,
      ghosts: sim.ghosts.map((g) => {
        const dist = Math.hypot(g.x - p.x, g.z - p.z);
        const occluded = dist > 1.2 && !sim.maze.rayClear(p.x, p.z, g.x, g.z, 0.35);
        const searching = (g.lastSeen !== null && !g.sawPlayer) || g.checkSpot >= 0;
        return {
          kind: g.kind, x: g.x, y: 1.4, z: g.z, mode: g.mode, frozen: g.frozen, startled: g.startled, silent: g.silent,
          dist, occluded, speed: g.speedCells, searching,
        };
      }),
    };
  }

  private render(dt: number): void {
    if (this.contextLost) return;
    const sim = this.sim;
    if (sim && (this.phase === "playing" || this.phase === "dying" || this.phase === "levelclear" || this.phase === "victory")) {
      this.audio.update(this.audioFrame(dt));
    }
    // detras de un panel opaco no hay nada que dibujar, y en pausa basta con un cuadro de cada cuatro: la grafica descansa
    if (this.phase === "gameover" || this.outroT > 3 || (this.phase === "paused" && ++this.pauseN % 4)) return;
    this.scare.updateFlash(dt);
    const size = this.renderer.getSize(new THREE.Vector2());
    this.particles.setScale(size.y * this.renderer.getPixelRatio(), this.rig.camera.fov);
    this.smoke.setScale(size.y * this.renderer.getPixelRatio(), this.rig.camera.fov);
    this.dust?.setScale(size.y * this.renderer.getPixelRatio(), this.rig.camera.fov);
    applyFx(this.finalPass, this.fx, size.x * this.renderer.getPixelRatio(), size.y * this.renderer.getPixelRatio());
    this.composer.render(dt);
  }

  private onResize(): void {
    const w = Math.max(2, this.container.clientWidth), h = Math.max(2, this.container.clientHeight);
    this.sizeW = w; this.sizeH = h;
    // el lienzo se estira por CSS al 100 % del contenedor: aunque se pierda un evento de tamano nunca queda recortado
    this.renderer.setSize(w, h, false);
    const cs = this.renderer.domElement.style;
    cs.width = "100%"; cs.height = "100%";
    this.composer.setSize(w, h);
    this.rig.setAspect(w / h);
    this.jaws.setAspect(w / h);
  }

  /** Red de seguridad: ResizeObserver puede no avisar en iframes o al cambiar de monitor. */
  private checkSize(): void {
    const w = Math.max(2, this.container.clientWidth), h = Math.max(2, this.container.clientHeight);
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    if (w !== this.sizeW || h !== this.sizeH || dpr !== this.sizeDpr) {
      if (dpr !== this.sizeDpr) { this.sizeDpr = dpr; this.applySettings(this.settings, false); }
      else this.onResize();
    }
  }

  private setPhase(p: Phase): void {
    if (typeof document !== "undefined" && document.body) {
      document.body.dataset.phase = p;
      document.body.dataset.state =
        p === "playing" || p === "dying" ? "playing" :
        p === "paused" ? "paused" :
        p === "gameover" || p === "levelclear" || p === "victory" ? "gameover" : "title";
    }
    if (this.phase === p) return;
    this.phase = p;
    this.audio.setMenuBed?.(p === "menu" || p === "briefing" || p === "loading");
    this.renderer.domElement.style.cursor = p === "playing" ? "crosshair" : "default";
    this.cb.onPhase(p);
  }

  // =====================================================================================
  // Depuracion (solo con ?debug)
  // =====================================================================================

  debugTeleport(cx: number, cy: number, yawDeg = 0): void {
    const sim = this.sim!;
    const w = sim.maze.cellToWorld(cx, cy);
    sim.player.x = w.x; sim.player.z = w.z; sim.player.yaw = (yawDeg * Math.PI) / 180;
    sim.player.vx = 0; sim.player.vz = 0;
  }

  debugForcePhase(p: Phase): void { this.phase = p; this.cb.onPhase(p); }
}
