// Director de sustos. Junta tres piezas: el ritmo (`pacing.ts`) dice cuando, los guiones (`scripts.ts`) que, y la tramoya
// (`stage.ts`) con que. Aqui solo se elige: segun lo que este haciendo el jugador, lo que no se haya visto hace rato y lo que
// quepa en el sitio en el que esta.

import { FearPacing, type FearPhase } from "./pacing";
import { ACTS, type Act, type EventKind, type Moment } from "./scripts";
import { Stage, type Script, type StageHost } from "./stage";

export interface DirectorHost extends StageHost {
  /** 0..1: peligro de verdad. */
  tension(): number;
  /** Frecuencia de sustos de la dificultad. */
  ambientScale(): number;
  /** Cuando salio cada susto por ultima vez (segundos de juego): sobrevive al cambio de nivel. */
  readonly memory: Map<string, number>;
  /** Reloj de juego en segundos. */
  now(): number;
}

const LEVELS = { off: 0, reduced: 1, nofullscreen: 2, full: 3 } as const;
/** Una cara a pantalla completa cada tanto, como mucho. */
const LOUD_GAP = 100;
/** Cuanto se espera a que haya sitio, y cada cuanto se admite otro candidato ademas del preferido (segundos). */
const PATIENCE = { omen: [4, 0.8], strike: [9, 1.3] } as const;

export class ScareDirector {
  readonly stage: Stage;
  readonly pacing = new FearPacing();
  /** Solo pruebas: detiene el reloj del ritmo. */
  debugHold = false;
  private act: { def: Act; run: Script } | null = null;
  /** Lo que toca y aun no ha encontrado sitio, con los candidatos por orden de preferencia. */
  private pending: { role: Act["role"]; order: Act[]; t: number; next: number } | null = null;
  private lookBackAt = -999;

  constructor(private readonly h: DirectorHost) {
    this.stage = new Stage(h);
    this.pacing.reset(28);
  }

  /** Figura visible ahora mismo (la actualiza y dibuja el Game). */
  get fake(): Stage["fake"] { return this.stage.fake; }
  get phase(): FearPhase { return this.pacing.phase; }
  /** 0..1: cuanto aprieta el ambiente. */
  get squeeze(): number { return this.pacing.squeeze; }
  get debugActive(): EventKind | null { return this.act?.def.kind ?? null; }
  readonly debugKinds: readonly EventKind[] = ACTS.map((a) => a.kind);

  /** Vuelve a la calma (nivel nuevo, reaparicion): nada durante `grace` segundos. */
  reset(grace = 26): void {
    this.pending = null;
    this.end();
    this.stage.clear(true);
    this.pacing.reset(grace);
  }

  update(dt: number): void {
    const { sim } = this.h, p = sim.player;
    this.stage.tick(dt);
    if (p.viewYaw !== p.yaw) this.lookBackAt = this.h.now();
    const danger = this.h.tension(), idle = p.invuln > 0 || sim.state !== "playing" || this.debugHold;
    const cue = idle ? null : this.pacing.update({ dt, danger, progress: sim.dotsEaten / Math.max(1, sim.totalDots), rate: this.h.ambientScale() });
    if (this.act) {
      // si viene uno de verdad, el nuestro se retira
      if (danger > 0.62 && !this.act.def.loud) this.end();
      else if (this.act.run.next(dt).done) this.end();
    }
    if (cue === "strike" || (cue === "omen" && !this.act)) this.pending = { role: cue, order: this.cast(cue), t: 0, next: 0 };
    if (this.pending && !idle) this.tryPending(dt);
  }

  /** El preferido tiene un rato para el solo; despues se van admitiendo los siguientes. */
  private tryPending(dt: number): void {
    const p = this.pending!, [max, each] = PATIENCE[p.role];
    // la sospecha se ha acabado sin nosotros (una persecucion)
    if (this.pacing.phase !== "build") { this.pending = null; return; }
    p.t += dt;
    if (p.t < p.next || (p.role === "omen" && this.act)) return;
    p.next = p.t + 0.2;
    if (this.h.tension() < 0.62) {
      const m = this.moment();
      for (const def of p.order.slice(0, 1 + Math.floor(p.t / each))) {
        if (def.weight(m) <= 0) continue;
        const run = def.make(this.stage);
        if (!run) continue;
        this.pending = null;
        this.start(def, run);
        return;
      }
    }
    if (p.t < max) return;
    this.pending = null;
    if (p.role === "strike") this.pacing.skip();
  }

  /** Algo que ha pasado de verdad y deja huella: alarga el descanso que venga despues. */
  impulse(amount: number): void { this.pacing.impulse(amount); }

  private moment(): Moment {
    const { sim } = this.h, p = sim.player;
    return { dark: this.h.darkness() > 0.4, hidden: !!sim.hidden, light: p.lightOn, sonar: p.sonarOpen, sinceLookBack: this.h.now() - this.lookBackAt };
  }

  /** Sustos posibles en este momento, barajados segun su peso. */
  private cast(role: Act["role"]): Act[] {
    const m = this.moment(), level = LEVELS[this.h.level()], now = this.h.now(), { memory } = this.h, ago = (k: string) => now - (memory.get(k) ?? -1e4);
    const loudOk = ago("loud") > LOUD_GAP;
    return ACTS.flatMap((def) => {
      if (def.role !== role || level < def.min || (def.loud && !loudOk)) return [];
      // lo recien visto casi no sale; a los tres minutos vuelve a ser nuevo
      const w = def.weight(m) * Math.max(0.03, Math.min(1, ago(def.kind) / 180));
      return w > 0 ? [{ def, key: Math.pow(Math.random(), 1 / w) }] : [];
    }).sort((a, b) => b.key - a.key).map(({ def }) => def);
  }

  private start(def: Act, run: Script): void {
    this.end();
    this.act = { def, run };
    if (def.role === "strike") { this.pacing.struck(); this.pacing.busy = true; }
    const now = this.h.now();
    this.h.memory.set(def.kind, now);
    if (def.loud) this.h.memory.set("loud", now);
    if (run.next(0).done) this.end();
  }

  private end(): void {
    if (this.act) this.act.run.return();
    this.act = null;
    this.pacing.busy = false;
    this.stage.clear();
  }

  /** Corta lo que haya, tambien lo que estuviera sonando (muerte, victoria). */
  cancel(): void { this.pending = null; this.end(); this.stage.clear(true); this.h.audio.hushDread(); }
  dispose(): void { this.cancel(); }

  /** Pruebas: lanza un susto concreto. Devuelve si habia sitio para el. */
  debugTrigger(kind: string): boolean {
    this.end();
    const def = ACTS.find((a) => a.kind === kind), run = def?.make(this.stage);
    if (def && run) this.start(def, run);
    return !!run;
  }
}
