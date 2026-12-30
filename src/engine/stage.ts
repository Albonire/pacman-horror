// Tramoya del director: todo lo que un susto puede tocar (lamparas, linterna, figuras, ojos, pintadas, contactos falsos en
// el sonar) y como dejarlo despues tal como estaba.
//
// Un susto se escribe como un guion: una funcion generadora que recibe en cada `yield` el tiempo del cuadro siguiente. Asi
// se lee de arriba abajo, como ocurre, y se puede cortar en cualquier momento: `clear()` recoge el escenario entero.

import type { GameAudio } from "../audio/types";
import { CELL } from "../config/constants";
import type { FaceKind, FaceMood } from "../gfx/faces";
import type { Simulation } from "../sim/simulation";
import type { GhostLike, GhostPose } from "./ghostView";
import type { ScareLevel } from "./settings";

export type Script = Generator<void, void, number>;

/** Lo que la tramoya usa de una vista de fantasma. */
export interface FigureView {
  readonly group: { visible: boolean };
  update(dt: number, time: number, g: GhostLike, px: number, pz: number, frightLow: boolean): void;
  setShadow(on: boolean): void;
  setGhostly(a: number): void;
}

export interface StageHost {
  readonly sim: Simulation;
  readonly audio: GameAudio;
  readonly scare: { flashFace(kind: FaceKind, seconds?: number, dim?: number): boolean };
  readonly camera: { readonly fov: number; readonly aspect: number; readonly position: { x: number; z: number } };
  /** Luminarias del nivel y cuanto da cada una (1 = lo suyo, 0 = apagada). */
  readonly lamps: { readonly fixtures: readonly { x: number; z: number; dead: boolean }[]; readonly lampCut: Float32Array };
  readonly eyes: { readonly group: { readonly position: { x: number; z: number } }; place(x: number, y: number, z: number, tx: number, tz: number, kind: FaceKind): void; setAlpha(a: number): void };
  readonly writing: { show(ok: (x: number, z: number) => boolean): boolean; hide(): void; readonly at: { x: number; z: number } | null };
  /** Contacto que el sonar pinta sin que exista. */
  readonly radar: { fake: { x: number; z: number; kind: FaceKind } | null };
  figure(kind: FaceKind): FigureView;
  /** `pitch`: oscuridad cerrada, sin luces de emergencia. */
  setLights(mul: number, pitch: boolean): void;
  setBeam(mul: number): void;
  /** Luz que llega a un punto del suelo. */
  lightAt(x: number, z: number): number;
  addTrauma(t: number): void;
  level(): ScareLevel;
  /** 0..1: cuan dentro de una zona oscura esta el jugador. */
  darkness(): number;
}

/** Una celda a la vista del jugador. */
export interface Spot {
  x: number;
  z: number;
  cx: number;
  cy: number;
  dist: number;
  /** 0 en el centro de la pantalla, 1 en el borde lateral, mas de 1 fuera; infinito a la espalda. */
  off: number;
  /** Grados entre la mirada y el sitio. */
  ang: number;
}

export interface FigureLook {
  pose?: GhostPose;
  roll?: number;
  /** Opacidad (por defecto, maciza: que no se distinga de los de verdad). */
  ghost?: number;
  mood?: FaceMood;
  shadow?: boolean;
  /** Hacia donde mira (por defecto, al jugador). */
  yaw?: number;
}

const rnd = Math.random;
export const between = (a: number, b: number): number => a + rnd() * (b - a);

export class Stage {
  /** Figura visible ahora mismo (el Game la actualiza y la dibuja). */
  fake: { view: FigureView; g: GhostLike } | null = null;
  lightsMul = 1;
  /** Lamparas que alguien apago y cuantos segundos les quedan para volver. */
  private repairs = new Map<number, number>();
  private hidWriting = 0;

  constructor(readonly h: StageHost) {}

  get player() { return this.h.sim.player; }
  get audio(): GameAudio { return this.h.audio; }

  // ---------------------------------------------------------------- donde

  /** Medio angulo horizontal de la camara (tangente). */
  private get halfTan(): number { return Math.tan((this.h.camera.fov * Math.PI) / 360) * this.h.camera.aspect; }

  look(x: number, z: number): { off: number; dist: number; ang: number } {
    const p = this.player, c = this.h.camera.position, [fx, fz] = p.viewVec(), dx = x - p.x, dz = z - p.z, dist = Math.hypot(dx, dz) || 1e-3;
    // en pantalla, desde la camara (en tercera persona no esta donde el jugador); distancia y angulo, desde el jugador
    const depth = (x - c.x) * fx + (z - c.z) * fz, side = Math.abs((x - c.x) * -fz + (z - c.z) * fx);
    return { off: depth > 0.05 ? side / (depth * this.halfTan) : Infinity, dist, ang: (Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / dist))) * 180) / Math.PI };
  }

  /** True si el jugador lo tiene delante de los ojos: dentro de la pantalla y sin un muro en medio. */
  sees(x: number, z: number, off = 0.95): boolean {
    return this.look(x, z).off < off && this.h.sim.maze.rayClear(this.player.x, this.player.z, x, z);
  }

  /** El jugador ha girado la cabeza hacia un sitio que tenia detras (o se ha alejado de el). */
  turned(q: { x: number; z: number }): boolean { const l = this.look(q.x, q.z); return l.dist > 3 ? l.ang < 100 : l.dist > 0.4 && l.ang < 85; }

  /** Celdas con linea de vision, a esa distancia y sin un fantasma de verdad al lado ni en medio. */
  spots(min: number, max: number): Spot[] {
    const { maze, ghosts } = this.h.sim, p = this.player, [px, py] = maze.worldToCell(p.x, p.z), R = Math.ceil(max / CELL) + 1, out: Spot[] = [];
    const taken = (x: number, z: number) => ghosts.some((g) => {
      const dx = x - p.x, dz = z - p.z, k = Math.max(0, Math.min(1, ((g.x - p.x) * dx + (g.z - p.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(g.x - x, g.z - z) < 3 || Math.hypot(g.x - p.x - dx * k, g.z - p.z - dz * k) < 0.9;
    });
    for (let cy = py - R; cy <= py + R; cy++) for (let cx = px - R; cx <= px + R; cx++) {
      if (!maze.inBounds(cx, cy) || !maze.isWalkable(cx, cy)) continue;
      const w = maze.cellToWorld(cx, cy), l = this.look(w.x, w.z);
      if (l.dist < min || l.dist > max || !maze.rayClear(p.x, p.z, w.x, w.z)) continue;
      if (taken(w.x, w.z)) continue;
      out.push({ x: w.x, z: w.z, cx, cy, ...l });
    }
    return out;
  }

  pick(min: number, max: number, ok: (s: Spot) => boolean): Spot | null {
    const c = this.spots(min, max).filter(ok);
    return c.length ? c[Math.floor(rnd() * c.length)] : null;
  }

  /** Un pasillo que no se vea desde aqui, a esa distancia. */
  unseen(min: number, max: number): { x: number; z: number } | null {
    const { maze } = this.h.sim, p = this.player, out: { x: number; z: number }[] = [];
    for (let cy = 0; cy < maze.H; cy++) for (let cx = 0; cx < maze.W; cx++) {
      if (!maze.isWalkable(cx, cy)) continue;
      const w = maze.cellToWorld(cx, cy), d = Math.hypot(w.x - p.x, w.z - p.z);
      if (d > min && d < max && !maze.rayClear(p.x, p.z, w.x, w.z)) out.push(w);
    }
    return out.length ? out[Math.floor(rnd() * out.length)] : null;
  }

  /** Un sitio de pie en una bocacalle, en el borde de la pantalla (los centros de celda casi nunca caen ahi). */
  corner(min: number, max: number): Spot | null {
    const c = this.spots(Math.max(0, min - 1), max + 1).flatMap((s) => [[0, 0], [0.62, 0], [-0.62, 0], [0, 0.62], [0, -0.62]].map(([dx, dz]) => ({ ...s, x: s.x + dx, z: s.z + dz, ...this.look(s.x + dx, s.z + dz) })))
      .filter((s) => s.off > 0.6 && s.off < 0.93 && s.dist > min && s.dist < max && this.sees(s.x, s.z));
    return c.length ? c[Math.floor(rnd() * c.length)] : null;
  }

  /** Luz sobre la que se recorta algo puesto ahi: la suya y la de lo que tiene detras, hasta `reach` metros o hasta el muro. */
  backlight(s: { x: number; z: number }, reach: number): number {
    const p = this.player, { maze } = this.h.sim, d = Math.hypot(s.x - p.x, s.z - p.z) || 1, dx = (s.x - p.x) / d, dz = (s.z - p.z) / d;
    let best = 0;
    for (let k = 0; k <= reach; k += 1.2) {
      const x = s.x + dx * k, z = s.z + dz * k;
      if (k && !maze.rayClear(p.x, p.z, x, z)) break;
      best = Math.max(best, this.h.lightAt(x, z));
    }
    return best;
  }

  /** Vecina abierta y lateral a la linea de vision: por donde algo puede cruzar o esconderse. */
  sideOf(s: { x: number; z: number; cx: number; cy: number }): [number, number] | null {
    const { maze } = this.h.sim, p = this.player, vx = s.x - p.x, vz = s.z - p.z, l = Math.hypot(vx, vz) || 1;
    const open = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).filter(([dx, dy]) =>
      maze.inBounds(s.cx + dx, s.cy + dy) && maze.isWalkable(s.cx + dx, s.cy + dy) && Math.abs((vx * dx + vz * dy) / l) < 0.6);
    return open.length ? open[Math.floor(rnd() * open.length)] : null;
  }

  /** Yaw de un fantasma en (x, z) que mira al jugador. */
  facing(x: number, z: number): number { return Math.atan2(this.player.x - x, this.player.z - z); }

  /** Punto a `d` metros en la direccion de la mirada (negativo: a la espalda). */
  ahead(d: number, side = 0): { x: number; z: number } {
    const p = this.player, [fx, fz] = p.viewVec();
    return { x: p.x + fx * d - fz * side, z: p.z + fz * d + fx * side };
  }

  // ---------------------------------------------------------------- figuras

  figure(kind: FaceKind, x: number, z: number, o: FigureLook = {}): GhostLike {
    this.hide();
    const view = this.h.figure(kind);
    view.setShadow(!!o.shadow);
    view.setGhostly(o.ghost ?? 1);
    view.group.visible = true;
    const g: GhostLike = { mode: "chase", x, z, yaw: o.yaw ?? this.facing(x, z), startled: false, frozen: true, pose: o.pose ?? "still", roll: o.roll ?? 0, mood: o.mood, fresh: true };
    this.fake = { view, g };
    return g;
  }

  hide(): void {
    if (!this.fake) return;
    this.fake.view.setShadow(false);
    this.fake.view.group.visible = false;
    this.fake = null;
  }

  // ---------------------------------------------------------------- luces

  lights(v: number, pitch = false): void { this.lightsMul = v; this.h.setLights(v, pitch); }
  beam(v: number): void { this.h.setBeam(v); }

  /** Parpadeo irregular (0..1). Con los sustos suaves no hay estrobo: solo baja despacio. */
  flicker(t: number): number {
    if (this.gentle) return 0.55 + 0.25 * Math.sin(t * 5);
    return Math.sin(t * 61) + Math.sin(t * 37 + 1.7) > 0.15 ? 1 : 0.06;
  }

  get gentle(): boolean { const l = this.h.level(); return l === "off" || l === "reduced"; }

  /** Lamparas vivas que cumplen `ok`, de la mas cercana a (x, z) a la mas lejana. */
  lampsNear(x: number, z: number, max: number, ok: (l: { x: number; z: number }) => boolean = () => true): number[] {
    const { fixtures } = this.h.lamps, d = (i: number) => Math.hypot(fixtures[i].x - x, fixtures[i].z - z);
    return fixtures.flatMap((f, i) => (!f.dead && d(i) <= max && ok(f) ? [i] : [])).sort((a, b) => d(a) - d(b));
  }

  lamp(i: number): { x: number; z: number } { return this.h.lamps.fixtures[i]; }

  /** Pone una lampara a `v`; si se da `secs`, vuelve sola pasado ese tiempo aunque el susto ya haya terminado. */
  cut(i: number, v: number, secs?: number): void {
    if (i < 0) return;
    this.h.lamps.lampCut[i] = v;
    if (secs !== undefined) this.repairs.set(i, secs); else this.repairs.delete(i);
  }

  // ---------------------------------------------------------------- tiempo

  /** Espera `secs`, o hasta que `until` se cumpla (entonces devuelve true). */
  *wait(secs: number, until?: (dt: number, t: number) => boolean): Generator<void, boolean, number> {
    for (let t = 0; t < secs;) {
      const dt = yield;
      t += dt;
      if (until?.(dt, t)) return true;
    }
    return false;
  }

  /** La lampara `i` (o todas las luces si es -1) falla durante `secs`. */
  *stutter(secs: number, i = -1): Generator<void, void, number> {
    yield* this.wait(secs, (_dt, t) => { const v = this.flicker(t); if (i < 0) this.lights(v); else this.cut(i, v); return false; });
    if (i < 0) this.lights(1); else this.cut(i, 1);
  }

  /** Lo que sigue su curso aunque no haya susto en marcha: lamparas que vuelven y pintadas que se borran sin testigos. */
  tick(dt: number): void {
    for (const [i, left] of this.repairs) {
      const t = left - dt;
      if (t <= 0) { this.repairs.delete(i); this.h.lamps.lampCut[i] = 1; continue; }
      this.repairs.set(i, t);
      if (t < 0.5) this.h.lamps.lampCut[i] = this.flicker(t) * 0.8;
    }
    const w = this.h.writing.at;
    if (!w) return;
    this.hidWriting -= dt;
    if (this.hidWriting <= 0 && !this.sees(w.x, w.z, 1.3)) this.h.writing.hide();
  }

  /** Escribe en un muro fuera de la vista; dura `secs` y despues se borra en cuanto no se mire. */
  write(secs: number): boolean {
    const { maze } = this.h.sim, p = this.player;
    if (!this.h.writing.show((x, z) => this.look(x, z).off > 1.5 && maze.rayClear(p.x, p.z, x, z))) return false;
    this.hidWriting = secs;
    return true;
  }

  /** Recoge el escenario. `all`: tambien lo que deberia quedarse un rato (lamparas apagadas, pintadas). */
  clear(all = false): void {
    this.hide();
    this.h.eyes.setAlpha(0);
    this.h.radar.fake = null;
    this.lights(1);
    this.beam(1);
    if (all) { this.repairs.clear(); this.h.writing.hide(); }
    // una lampara que fallaba a medias no puede quedarse apagada para siempre
    const { lampCut } = this.h.lamps;
    for (let i = 0; i < lampCut.length; i++) if (!this.repairs.has(i)) lampCut[i] = 1;
  }
}
