// Ritmo del miedo: decide CUANDO puede pasar algo, nunca que.
//
// calma -> sospecha -> golpe -> alivio. El miedo vive en la sospecha, y el golpe solo asusta si antes hubo calma: por eso
// despues de cada susto hay un rato en el que no pasa nada de verdad. Una de cada cuatro sospechas se queda en nada; si
// siempre trajera algo, a los diez minutos ya se sabria cuando apretar los dientes. Una persecucion real es mejor susto
// que cualquiera de los nuestros: mientras dura, el director se aparta, y al terminar se descansa y se sigue por donde iba.

export type FearPhase = "calm" | "build" | "peak" | "relief";
/** Lo que toca hacer en este instante: una sospecha, el golpe o nada. */
export type FearCue = "omen" | "strike" | null;

export interface FearInput {
  dt: number;
  /** 0..1: peligro de verdad (fantasmas que pueden matarte). */
  danger: number;
  /** 0..1: nodos comidos. Cuanto mas cerca del final, menos dura la calma. */
  progress: number;
  /** Frecuencia de sustos segun la dificultad (1 = normal). */
  rate: number;
}

/** Con un fantasma asi de cerca se para el reloj; asi de encima, y durante un rato, ya es una persecucion. */
const NEAR = 0.6, CHASE = 0.72, CHASE_SECS = 1.4;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export class FearPacing {
  phase: FearPhase = "calm";
  /** 0..1: cuanto ha pasado ultimamente. Alarga el alivio. */
  stress = 0;
  /** 0..1: cuanto aprieta el ambiente. Crece durante la sospecha y cae de golpe con el susto. */
  squeeze = 0;
  /** Hay un susto en marcha: el golpe no puede darse por terminado. */
  busy = false;
  /** El golpe en curso es una persecucion y no un susto preparado. */
  chased = false;
  private t = 0;
  private len = 26;
  private omens: number[] = [];
  private due = false;
  private fizzled = false;
  private hot = 0;
  private quiet = 0;
  /** 0..1: lo que ya se llevaba esperado cuando una persecucion interrumpio el ciclo. */
  private owed = 0;

  constructor(private readonly rnd: () => number = Math.random) {}

  /** Vuelve a la calma y la hace durar `grace` segundos (nivel nuevo, reaparicion). */
  reset(grace: number): void {
    this.busy = this.chased = false;
    this.squeeze = this.hot = this.owed = 0;
    this.stress *= 0.5;
    this.enter("calm", grace);
  }

  /** Algo gordo acaba de pasar (una muerte, un roce, un apagon): suma tension acumulada. */
  impulse(amount: number): void { this.stress = clamp01(this.stress + amount); }

  /** El golpe pedido ha empezado. Hasta que se confirma, la sospecha sigue apretando. */
  struck(): void { this.enter("peak", 0); }

  /** El golpe no ha encontrado sitio: queda en nada, como otras veces. */
  skip(): void { this.fizzled = true; this.enter("relief", 5 + this.rnd() * 4); }

  private enter(phase: FearPhase, len: number): void {
    this.phase = phase;
    this.t = 0;
    this.len = len;
    this.quiet = 0;
    this.due = false;
    this.omens = [];
  }

  private startBuild(rate: number): void {
    this.enter("build", (13 + this.rnd() * 12) / Math.sqrt(rate));
    // cada sospecha llega antes que la anterior
    const n = 2 + Math.floor(this.rnd() * 3);
    for (let i = 1; i <= n; i++) this.omens.push(this.len * Math.pow(i / (n + 1), 0.7) * (0.95 + this.rnd() * 0.1));
  }

  private startChase(): void {
    this.owed = this.phase === "build" ? 1 : this.phase === "calm" ? 0.7 * clamp01(this.t / this.len) : this.phase === "relief" ? this.owed * 0.7 : 0;
    this.enter("peak", 0);
    this.chased = true;
  }

  update({ dt, danger, progress, rate }: FearInput): FearCue {
    const r = Math.max(0.2, rate), near = danger >= NEAR;
    this.stress = clamp01(this.stress + dt * (danger > CHASE ? 0.035 : danger > 0.3 ? 0 : -0.012));
    this.hot = danger > CHASE ? this.hot + dt : Math.max(0, this.hot - dt * 2);
    if (this.hot > CHASE_SECS && !this.busy && this.phase !== "peak") this.startChase();
    let cue: FearCue = null;
    switch (this.phase) {
      case "calm":
        // con un fantasma cerca el reloj se para: la calma tiene que serlo
        if (!near) this.t += dt;
        if (this.t >= this.len) this.startBuild(r);
        break;
      case "build":
        if (this.due) break;
        if (!near) this.t += dt;
        if (this.omens.length && this.t >= this.omens[0]) { this.omens.shift(); cue = "omen"; }
        else if (this.t >= this.len) {
          if (!this.fizzled && this.rnd() < 0.25) this.skip();
          else { this.fizzled = false; this.due = true; cue = "strike"; }
        }
        break;
      case "peak":
        this.t += dt;
        this.quiet = !this.busy && danger < NEAR ? this.quiet + dt : 0;
        if (this.quiet >= 1.6 || (this.t > 40 && !this.busy && !this.chased)) {
          this.enter("relief", (this.chased ? 3 : 9) + this.rnd() * 6 + this.stress * 6);
          if (!this.chased) this.owed = 0;
          this.chased = false;
        }
        break;
      case "relief":
        this.t += dt;
        if (this.t >= this.len) { this.enter("calm", ((9 + this.rnd() * 12) * (1 - 0.35 * clamp01(progress)) * (1 - 0.8 * this.owed)) / r); this.owed = 0; }
        break;
    }
    const target = this.phase === "build" ? 0.2 + 0.8 * Math.pow(clamp01(this.t / this.len), 1.3) : 0;
    this.squeeze += (target - this.squeeze) * Math.min(1, dt * (target > this.squeeze ? 0.6 : 5));
    return cue;
  }
}
