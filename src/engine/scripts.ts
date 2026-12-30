// Los sustos, uno a uno. Cada `make` mira si hay sitio y momento; si no, devuelve null y el director prueba con otro.
//
//   sospechas  cosas pequenas, dudosas y sin castigo: una lampara que cae, un paso de mas cuando te paras. Casi nunca traen
//              nada, y por eso funcionan.
//   golpes     lo que llega cuando la sospecha ya ha hecho su trabajo. Solo tres son caras a pantalla completa (`loud`) y
//              el director las espacia: el resto asusta por lo que no termina de verse.
//
// Reglas: nada mata, nada deslumbra (los golpes acaban a oscuras, nunca en blanco) y una figura no aparece ni se va
// mientras se la mira de frente, salvo que se apague la luz.

import { CELL } from "../config/constants";
import type { FaceKind } from "../gfx/faces";
import { between, type Script, type Spot, type Stage } from "./stage";

export type OmenKind = "lamp" | "echo" | "steps" | "farEyes" | "sputter" | "blip" | "hush" | "writing" | "knock" | "bang" | "whisper" | "peripheral" | "breath" | "call";
export type StrikeKind = "apparition" | "behind" | "blackout" | "face" | "rush" | "glimpse" | "shadow" | "eyes" | "peek" | "hang" | "stalker" | "lampwalk" | "strobe" | "slit" | "lookback";
export type EventKind = OmenKind | StrikeKind;

/** Lo que esta haciendo el jugador cuando se elige. */
export interface Moment {
  dark: boolean;
  hidden: boolean;
  light: boolean;
  sonar: boolean;
  /** Segundos desde la ultima vez que miro atras con Z. */
  sinceLookBack: number;
}

export interface Act {
  kind: EventKind;
  role: "omen" | "strike";
  /** Cara a pantalla completa: se espacian y no se cortan a medias. */
  loud?: boolean;
  /** Ajuste de sustos a partir del cual sale: 0 siempre, 1 reducidos, 2 sin pantalla completa, 3 completos. */
  min: 0 | 1 | 2 | 3;
  weight: (m: Moment) => number;
  make: (s: Stage) => Script | null;
}

const rnd = Math.random;
const anyKind = (): FaceKind => Math.floor(rnd() * 4) as FaceKind;
/** Los que tienen brazos. */
const armed = (): FaceKind => (rnd() < 0.55 ? 0 : 3);
const shuffled = <T,>(a: T[]): T[] => a.map((v) => [rnd(), v] as const).sort((x, y) => x[0] - y[0]).map(([, v]) => v);
/** Luminancia del suelo: por debajo, dos ojos se ven y un cuerpo no; por encima, una silueta se recorta. */
const DARK = 0.07, LIT = 0.1;
const ease = (t: number): number => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

// ------------------------------------------------------------------------------------------------ sospechas

/** Una lampara a la vista falla y se queda apagada un rato. A veces, despues, cae otra mas cerca. */
function lamp(s: Stage): Script | null {
  const p = s.player, near = (max: number) => shuffled(s.lampsNear(p.x, p.z, max, (l) => { const q = s.look(l.x, l.z); return q.dist > 2.2 && s.sees(l.x, l.z, 0.85); }))[0];
  const first = near(15);
  if (first === undefined) return null;
  return (function* () {
    const a = s.lamp(first);
    s.audio.playAt("lamp", a.x, 3, a.z);
    yield* s.stutter(between(0.35, 0.8), first);
    s.cut(first, 0, between(6, 16));
    if (rnd() < 0.4) {
      yield* s.wait(between(0.9, 1.9));
      const next = near(s.look(a.x, a.z).dist - 0.8);
      if (next !== undefined && next !== first) { const b = s.lamp(next); s.audio.playAt("lamp", b.x, 3, b.z); s.cut(next, 0, between(5, 12)); }
    }
    yield* s.wait(0.5);
  })();
}

/** Te paras, y los pasos que creias tuyos (o los mordiscos) tardan un poco mas en pararse. */
function echo(s: Stage): Script | null {
  const p = s.player;
  return (function* () {
    let walked = 0;
    const stopped = yield* s.wait(11, (dt) => { if (p.moving) { walked += dt; return false; } return walked > 1.3; });
    if (!stopped) return;
    yield* s.wait(0.2);
    if (rnd() < 0.3) { const q = s.ahead(-between(4, 6), between(-2, 2)); s.audio.playDread("chew", [q.x, 0.8, q.z]); yield* s.wait(between(1.2, 2.2)); s.audio.hushDread(); return; }
    for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) {
      const q = s.ahead(-(3.7 - k * 0.8), between(-0.4, 0.4));
      s.audio.playAt("step", q.x, 0.1, q.z);
      yield* s.wait(between(0.4, 0.52));
    }
  })();
}

/** Pasos que vienen, cada vez mas deprisa, y se paran antes de llegar. */
function steps(s: Stage): Script | null {
  const from = s.ahead(-9, between(-3, 3)), p = s.player;
  return (function* () {
    s.audio.duck?.(0.18, 4);
    const n = 6 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const t = (k / (n - 1)) * 0.68;
      s.audio.playAt("step", from.x + (p.x - from.x) * t, 0.1, from.z + (p.z - from.z) * t);
      yield* s.wait(0.56 - k * 0.035);
    }
    if (rnd() < 0.4) { yield* s.wait(1.2); s.audio.playDread("scrape", [from.x, 1, from.z]); }
  })();
}

/** Dos ojos al fondo, donde no llega la luz. Se cierran en cuanto se les mira. */
function farEyes(s: Stage): Script | null {
  const c = s.pick(8, 19, (q) => q.off < 0.85 && s.backlight(q, 16) < DARK);
  if (!c) return null;
  const kind = anyKind(), p = s.player, y = between(0.9, 1.7);
  return (function* () {
    const E = s.h.eyes;
    let met = 0;
    yield* s.wait(between(4, 7), (dt, t) => {
      E.place(c.x, y, c.z, p.x, p.z, kind);
      E.setAlpha(Math.min(1, t / 0.7) * (t % 2.7 > 2.58 ? 0 : 1));
      met = s.sees(c.x, c.z, 0.16) ? met + dt : 0;
      return met > 0.5 || s.look(c.x, c.z).dist < 6;
    });
    yield* s.wait(0.12, (_dt, t) => { E.setAlpha(1 - t / 0.12); return false; });
  })();
}

/** La linterna falla, se apaga un segundo y vuelve. No habia nada. */
function sputter(s: Stage): Script | null {
  if (!s.player.lightOn) return null;
  return (function* () {
    yield* s.wait(between(0.4, 0.7), (_dt, t) => { s.beam(s.flicker(t)); return false; });
    s.beam(0); s.audio.playFlashlight(false);
    yield* s.wait(between(0.5, 1.1));
    s.audio.playFlashlight(true);
    yield* s.wait(0.3, (_dt, t) => { s.beam(s.flicker(t + 3)); return false; });
  })();
}

/** Con el sonar abierto: un contacto de mas que viene por los pasillos hacia ti y se borra al llegar. */
function blip(s: Stage): Script | null {
  const { maze } = s.h.sim, p = s.player, here = () => maze.worldToCell(p.x, p.z);
  let field = maze.distanceField([here()]);
  const cells: [number, number][] = [];
  for (let y = 0; y < maze.H; y++) for (let x = 0; x < maze.W; x++) if (maze.isWalkable(x, y)) { const d = field[y * maze.W + x]; if (d >= 6 && d <= 9) cells.push([x, y]); }
  if (!p.sonarOpen || !cells.length) return null;
  let at = cells[Math.floor(rnd() * cells.length)];
  const kind = anyKind();
  return (function* () {
    for (let k = 0; k < 12; k++) {
      const w = maze.cellToWorld(at[0], at[1]);
      s.h.radar.fake = { x: w.x, z: w.z, kind };
      if (yield* s.wait(0.62, () => !p.sonarOpen)) break;
      field = maze.distanceField([here()], field);
      const d = (c: [number, number]) => field[c[1] * maze.W + c[0]];
      if (d(at) <= 1) { s.audio.playDread("behind"); break; }
      const step = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]): [number, number] => [at[0] + dx, at[1] + dy]).filter(([x, y]) => maze.inBounds(x, y) && maze.isWalkable(x, y)).sort((a, b) => d(a) - d(b))[0];
      if (step) at = step;
    }
    s.h.radar.fake = null;
  })();
}

/** Se calla todo. Luego, o un solo paso muy cerca, o nada. */
function hush(s: Stage): Script | null {
  return (function* () {
    s.audio.duck?.(0.02, 5);
    yield* s.wait(between(3, 4.2));
    if (rnd() < 0.55) { const q = s.ahead(-between(1.6, 2.6), between(-0.6, 0.6)); s.audio.playAt("step", q.x, 0.1, q.z); }
    yield* s.wait(1);
  })();
}

/** Alguien escribe en un muro a tu espalda. Se oye el dedo; cuando dejes de mirarlo, ya no estara. */
function writing(s: Stage): Script | null {
  if (s.h.writing.at || !s.write(between(14, 26))) return null;
  const at = s.h.writing.at!;
  return (function* () { s.audio.playDread("scratch", [at.x, 1.3, at.z]); yield* s.wait(1.2); })();
}

/** Tres golpes desde dentro del armario mas cercano, o de la pared. */
function knock(s: Stage): Script | null {
  const p = s.player, h = s.h.sim.hideSpots.filter((q) => q !== s.h.sim.hidden).map((q) => ({ x: q.x, z: q.z, d: Math.hypot(q.x - p.x, q.z - p.z) })).filter((q) => q.d < 8).sort((a, b) => a.d - b.d)[0] ?? s.ahead(-between(2, 3), between(-2, 2));
  return (function* () {
    s.audio.duck?.(0.15, 3);
    s.audio.playDread("knock", [h.x, 1.1, h.z]);
    yield* s.wait(1.6);
  })();
}

/** Un golpe seco en algun sitio, y la lampara de encima que lo acusa. */
function bang(s: Stage): Script | null {
  const a = rnd() * Math.PI * 2, d = between(6, 12), x = s.player.x + Math.cos(a) * d, z = s.player.z + Math.sin(a) * d, i = s.lampsNear(x, z, 7)[0] ?? -1;
  return (function* () {
    s.audio.playAt("bang", x, 1.2, z);
    s.h.addTrauma(0.22);
    if (i >= 0) yield* s.stutter(0.8, i);
  })();
}

/** Un susurro pegado al oido. */
function whisper(s: Stage): Script | null {
  const q = s.ahead(-0.3, rnd() < 0.5 ? -0.9 : 0.9);
  return (function* () { s.audio.playAt("whisper", q.x, 0.9, q.z); yield* s.wait(0.6); })();
}

/** Alguien de pie en el borde de lo que ves. Si giras la cabeza, no hay nadie. */
function peripheral(s: Stage): Script | null {
  const c = s.corner(3, 13);
  if (!c) return null;
  return (function* () {
    const g = s.figure(anyKind(), c.x, c.z, { ghost: 0.55, roll: between(-0.1, 0.1) });
    let met = 0;
    yield* s.wait(8, (dt) => {
      g.yaw = s.facing(c.x, c.z);
      const q = s.look(c.x, c.z);
      met = q.off < 0.42 ? met + dt : 0;
      return met > 0.1 || q.dist < 1.7;
    });
  })();
}

/** Alguien respira pegado a tu nuca. Se calla en el instante en que te giras. */
function breath(s: Stage): Script | null {
  const q = s.ahead(-0.9);
  return (function* () {
    s.audio.duck?.(0.12, 5);
    s.audio.playDread("behind", [q.x, 1, q.z]);
    if (yield* s.wait(7, () => s.turned(q))) { s.audio.hushDread(); yield* s.wait(1); }
  })();
}

/**
 * Lo que es de este lugar llama desde otro pasillo: un telefono, un monitor, alguien que golpea una tuberia. Se puede ir a
 * buscarlo; al llegar se calla, la lampara de encima se apaga y lo siguiente se oye a la espalda.
 */
function call(s: Stage): Script | null {
  const c = s.unseen(6, 12.5);
  if (!c) return null;
  return (function* () {
    for (let k = 0, n = 3 + Math.floor(rnd() * 2); k < n; k++) {
      s.audio.playDread("call", [c.x, 1.1, c.z]);
      if (!(yield* s.wait(between(5.2, 7.5), () => s.look(c.x, c.z).dist < (s.sees(c.x, c.z) ? 6 : 2.6)))) continue;
      s.audio.hushDread();
      const i = s.lampsNear(c.x, c.z, 4.5)[0] ?? -1;
      if (i >= 0) { const l = s.lamp(i); s.audio.playAt("lamp", l.x, 3, l.z); s.cut(i, 0, between(6, 11)); }
      yield* s.wait(between(1.3, 2.4));
      if (rnd() < 0.5) s.audio.playDread("behind"); else { const q = s.ahead(-3.2, between(-0.5, 0.5)); s.audio.playAt("step", q.x, 0.1, q.z); }
      yield* s.wait(0.5);
      return;
    }
  })();
}

// ------------------------------------------------------------------------------------------------ golpes

/** La lampara del fondo falla y, cuando vuelve, hay alguien debajo. Cuanto mas se le mira, mas ladea la cabeza. */
function apparition(s: Stage): Script | null {
  const c = s.pick(6.8, 14, (q) => q.off < 0.65);
  if (!c) return null;
  const i = s.lampsNear(c.x, c.z, 4.5)[0] ?? -1, side = rnd() < 0.5 ? -1 : 1;
  return (function* () {
    s.audio.duck?.(0.1, 3);
    yield* s.stutter(0.45, i);
    const g = s.figure(anyKind(), c.x, c.z);
    s.audio.playStinger(0.4);
    let met = 0;
    yield* s.wait(7, (dt) => {
      g.yaw = s.facing(c.x, c.z);
      if (s.sees(c.x, c.z, 0.3)) met += dt;
      g.roll = side * 0.42 * ease(met / 1.3);
      return met > 1.6 || s.look(c.x, c.z).dist < 4.6;
    });
    if (i >= 0) s.cut(i, 0, between(3, 7)); else s.lights(0.05);
    s.hide();
    if (rnd() < 0.5) s.audio.playAt("whisper", c.x, 1.4, c.z);
    yield* s.wait(0.35);
  })();
}

/** Pasos que llegan hasta tu espalda y alguien que respira. Al girarte esta ahi, o no esta... y al volver a mirar, si. */
function behind(s: Stage): Script | null {
  const b = s.pick(2.4, 6.5, (q) => q.ang > 140), p = s.player;
  if (!b) return null;
  const kind = anyKind();
  return (function* () {
    s.audio.duck?.(0.1, 7);
    for (let k = 0; k < 4; k++) { const q = s.ahead(-(7.2 - k * 1.5), between(-0.3, 0.3)); s.audio.playAt("step", q.x, 0.1, q.z); yield* s.wait(0.46 + k * 0.05); }
    yield* s.wait(0.5);
    s.audio.playDread("behind");
    const [fx, fz] = p.viewVec(), facingFront = () => { const [x, z] = p.viewVec(); return x * fx + z * fz; };
    if (!(yield* s.wait(7, () => s.look(b.x, b.z).ang < 72))) return;
    s.audio.hushDread();
    if (rnd() < 0.5) {
      s.figure(kind, b.x, b.z);
      s.audio.playStinger(0.95);
      s.h.addTrauma(0.35);
      yield* s.wait(0.34);
    } else {
      // no hay nadie. Lo que venia ya ha pasado de largo
      const c = shuffled(s.spots(2.3, 5).filter((q) => (q.x - p.x) * fx + (q.z - p.z) * fz > q.dist * 0.9))[0];
      if (!c || !(yield* s.wait(6, () => facingFront() > 0.35))) return;
      s.figure(kind, c.x, c.z, { mood: "scream" });
      s.audio.playStinger(1.1);
      s.h.addTrauma(0.45);
      yield* s.wait(0.3);
    }
    s.hide();
    s.lights(0.05);
    yield* s.wait(0.28);
  })();
}

/** Se va la luz, tambien la tuya. Algo se mueve mientras no ves. */
function blackout(s: Stage): Script | null {
  const c = s.pick(4.5, 9, (q) => q.off < 0.4), close = s.pick(2.2, 3.4, (q) => q.off < 0.35), kind = anyKind(), p = s.player;
  return (function* () {
    s.audio.duck?.(0.05, 5.5);
    s.audio.playBlackout(false);
    yield* s.wait(0.25, (_dt, t) => { const v = s.flicker(t); s.lights(v); s.beam(v); return false; });
    s.lights(0, true); s.beam(0);
    yield* s.wait(between(0.9, 1.5));
    if (c && rnd() < 0.55) {
      const E = s.h.eyes;
      E.place(c.x, between(1, 1.6), c.z, p.x, p.z, kind);
      yield* s.wait(between(0.7, 1.1), (_dt, t) => { E.setAlpha(Math.min(1, t / 0.15)); return false; });
      E.setAlpha(0);
      s.audio.playDread("inhale");
    } else {
      const from = c ?? s.ahead(7);
      for (let k = 0; k < 5; k++) { const t = k * 0.2; s.audio.playAt("step", from.x + (p.x - from.x) * t, 0.1, from.z + (p.z - from.z) * t); yield* s.wait(0.24); }
    }
    yield* s.wait(between(0.5, 0.9));
    if (close && rnd() < 0.45) {
      // la linterna vuelve antes que las luces: un instante, y no estas solo
      const near = s.spots(2, 3.6).find((q) => q.cx === close.cx && q.cy === close.cy) ?? null;
      if (near && near.off < 0.7) { s.figure(kind, near.x, near.z, { mood: "scream" }); s.beam(1); s.audio.playScareHit(0.85); s.h.addTrauma(0.5); yield* s.wait(0.26); s.hide(); s.beam(0); yield* s.wait(0.4); }
    }
    s.beam(1);
    yield* s.wait(0.45);
    s.audio.playBlackout(true);
    yield* s.stutter(0.4);
  })();
}

/** Silencio, y la cara. */
function face(s: Stage): Script | null {
  const kind = anyKind();
  return (function* () {
    s.audio.duck?.(0.04, 1.4);
    yield* s.wait(between(0.7, 1.2));
    s.h.scare.flashFace(kind, 0.32);
    yield* s.wait(0.6);
  })();
}

/** Una cara tan breve que se duda de ella; una, dos o tres veces, nunca con el mismo compas. */
function glimpse(s: Stage): Script | null {
  const kind = anyKind();
  return (function* () {
    for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) {
      yield* s.wait(between(0.3, k ? 1.4 : 0.7));
      s.h.scare.flashFace(k === n - 1 ? kind : anyKind(), between(0.07, 0.16), 0.24);
    }
    yield* s.wait(0.5);
  })();
}

/** Espera quieto al fondo... y echa a correr hacia ti. */
function rush(s: Stage): Script | null {
  const c = s.pick(8, 13.5, (q) => q.off < 0.35), p = s.player;
  if (!c) return null;
  const kind = anyKind(), side = rnd() < 0.5 ? -1 : 1;
  return (function* () {
    s.audio.duck?.(0.05, 4);
    yield* s.stutter(0.4);
    s.lights(0.3);
    const g = s.figure(kind, c.x, c.z);
    s.audio.playStinger(0.35);
    yield* s.wait(between(1.1, 2.1), (_dt, t) => { g.yaw = s.facing(g.x, g.z); g.roll = side * 0.3 * ease(t); return false; });
    g.pose = "lunge"; g.mood = "scream"; g.roll = 0;
    s.audio.playDread("rushing", [g.x, 1.2, g.z]);
    let v = 5;
    const hit = yield* s.wait(1.8, (dt) => {
      const dx = p.x - g.x, dz = p.z - g.z, d = Math.hypot(dx, dz) || 1;
      v = Math.min(19, v + 26 * dt);
      const step = Math.min(d, v * dt);
      g.x += (dx / d) * step; g.z += (dz / d) * step; g.yaw = Math.atan2(dx, dz);
      return d < 1.4;
    });
    // si te has metido por otro pasillo, se estrella contra el muro y se acabo
    if (hit && !s.h.scare.flashFace(kind, 0.24)) s.audio.playScareHit(1);
    s.hide();
    s.h.addTrauma(hit ? 0.8 : 0.2);
    s.lights(0, true);
    yield* s.wait(0.4);
  })();
}

/** Una silueta negra cruza el pasillo de lado a lado sin mirarte. */
function shadow(s: Stage): Script | null {
  const c = shuffled(s.spots(5.5, 13).filter((q) => q.off < 0.45 && s.backlight(q, 4) > LIT)).map((q) => [q, s.sideOf(q)] as const).find(([, d]) => d);
  if (!c || !c[1]) return null;
  const [q, [dx, dz]] = c, { maze } = s.h.sim, through = maze.inBounds(q.cx - dx, q.cy - dz) && maze.isWalkable(q.cx - dx, q.cy - dz), i = s.lampsNear(q.x, q.z, 5)[0] ?? -1;
  return (function* () {
    s.audio.duck?.(0.1, 4);
    if (i >= 0) yield* s.stutter(0.4, i);
    // con bocacalle a los dos lados cruza entera; si no, sale del pasillo por la unica que hay
    const from = through ? 1.9 : 0.2, len = from + 2, speed = between(1.3, 2.1);
    const g = s.figure(anyKind(), q.x - dx * from, q.z - dz * from, { pose: "walk", shadow: true, yaw: Math.atan2(dx, dz) });
    let next = 0;
    yield* s.wait(len / speed, (dt, t) => {
      g.x += dx * speed * dt; g.z += dz * speed * dt;
      if (t >= next) { next += 0.62; s.audio.playAt("step", g.x, 0.1, g.z); }
      return s.look(g.x, g.z).dist < 3.6;
    });
  })();
}

/** Dos brasas que se cierran si las miras y se abren mas cerca. */
function eyes(s: Stage): Script | null {
  const c = s.pick(6, 12.5, (q) => q.off < 0.6 && s.backlight(q, 16) < DARK), p = s.player;
  if (!c) return null;
  const kind = anyKind(), E = s.h.eyes, y = between(1.4, 1.8);
  let { x, z } = c, met = 0, hops = 0;
  return (function* () {
    s.audio.duck?.(0.12, 4);
    E.place(x, y, z, p.x, p.z, kind);
    yield* s.wait(0.5, (_dt, t) => { E.setAlpha(t / 0.35); return false; });
    s.audio.playDread("inhale");
    for (let t = 0; t < 9;) {
      const dt: number = yield;
      t += dt;
      E.setAlpha(t % 1.9 > 1.82 ? 0 : 1);
      const q = s.look(x, z);
      if (q.dist < 3.2 || !s.h.sim.maze.rayClear(p.x, p.z, x, z)) break;
      met = q.off < 0.32 ? met + dt : Math.max(0, met - dt * 0.5);
      if (met < 0.85) continue;
      E.setAlpha(0);
      yield* s.wait(between(0.22, 0.5));
      const d = Math.hypot(p.x - x, p.z - z), step = Math.min(3, Math.max(0, d - 1.9));
      x += ((p.x - x) / d) * step; z += ((p.z - z) / d) * step;
      hops++; met = 0;
      E.place(x, y, z, p.x, p.z, kind);
      s.audio.playStinger(0.25 + hops * 0.16);
    }
    E.setAlpha(0);
    yield* s.wait(0.7);
    const q = s.ahead(-0.4, 0.8);
    if (hops > 1) s.audio.playDread("behind"); else s.audio.playAt("whisper", q.x, 0.9, q.z);
    yield* s.wait(0.3);
  })();
}

/** Media cabeza que asoma por una esquina y se retira cuando la descubres. */
function peek(s: Stage): Script | null {
  const { maze } = s.h.sim, p = s.player;
  for (const c of shuffled(s.spots(4.4, 9.5).filter((q) => q.off < 0.6))) {
    const side = s.sideOf(c);
    if (!side) continue;
    // de pie detras de la esquina mas cercana: recto no se le ve, inclinado asoma la cabeza
    const [dx, dz] = side, ax = dx ? 0 : Math.sign(p.x - c.x), az = dx ? Math.sign(p.z - c.z) : 0;
    const x = c.x + dx * (CELL / 2 + 0.6) + ax * 0.52, z = c.z + dz * (CELL / 2 + 0.6) + az * 0.52, hx = c.x + dx * 0.95 + ax * 0.52, hz = c.z + dz * 0.95 + az * 0.52;
    if (maze.rayClear(p.x, p.z, x, z) || !maze.rayClear(p.x, p.z, hx, hz)) continue;
    const yaw = s.facing(x, z), lean = -Math.sign(-dx * Math.cos(yaw) + dz * Math.sin(yaw)) * 0.44, i = s.lampsNear(hx, hz, 4.5)[0] ?? -1;
    return (function* () {
      s.audio.duck?.(0.12, 5);
      if (i >= 0) { const l = s.lamp(i); s.audio.playAt("lamp", l.x, 3, l.z); s.cut(i, 0.45, between(9, 14)); yield* s.wait(0.6); }
      const g = s.figure(armed(), x, z, { pose: "peek", yaw });
      let met = 0;
      yield* s.wait(9, (dt, t) => {
        g.roll = lean * ease(t / 1.5);
        if (t > 0.7 && s.sees(hx, hz, 0.4)) met += dt;
        return met > 0.75 || s.look(x, z).dist < 3;
      });
      const r0 = g.roll ?? 0;
      s.audio.playDread("scurry", [x, 0.4, z]);
      yield* s.wait(0.17, (_dt, t) => { g.roll = r0 * (1 - ease(t / 0.17)); return false; });
    })();
  }
  return null;
}

/** Cae del techo cabeza abajo y se queda colgando delante de ti. */
function hang(s: Stage): Script | null {
  const c = s.pick(2.9, 6.2, (q) => q.off < 0.35);
  if (!c) return null;
  return (function* () {
    s.audio.duck?.(0.06, 3);
    s.audio.playDread("creak", [c.x, 3.2, c.z]);
    yield* s.wait(between(1, 1.7));
    const g = s.figure(armed(), c.x, c.z, { pose: "hang", mood: "scream" });
    g.lift = 2.7;
    s.audio.playStinger(1);
    s.h.addTrauma(0.35);
    yield* s.wait(1.5, (_dt, t) => {
      g.yaw = s.facing(c.x, c.z);
      g.lift = t < 0.17 ? 2.7 * (1 - ease(t / 0.17)) : 0.34 * Math.exp(-(t - 0.17) * 5) * Math.abs(Math.sin((t - 0.17) * 14));
      g.roll = 0.16 * Math.exp(-t) * Math.sin(t * 6);
      return s.look(c.x, c.z).dist < 1.5;
    });
    s.lights(0, true);
    s.hide();
    yield* s.wait(0.3);
  })();
}

/** Un, dos, tres: solo avanza cuando no lo miras. Y si no dejas de mirarlo, parpadea la luz. */
function stalker(s: Stage): Script | null {
  const c = s.pick(9, 18, (q) => q.off < 0.5), { maze } = s.h.sim, p = s.player;
  if (!c) return null;
  const kind = anyKind();
  return (function* () {
    s.audio.duck?.(0.18, 3);
    const g = s.figure(kind, c.x, c.z);
    let away = 0, stare = 0, hops = 0;
    for (let t = 0; t < 20;) {
      const dt: number = yield;
      t += dt;
      const d = Math.hypot(p.x - g.x, p.z - g.z), clear = maze.rayClear(p.x, p.z, g.x, g.z), seen = clear && s.look(g.x, g.z).off < 1.05;
      if (!clear && away > 1.2) return; // le has dado esquinazo
      if (seen) { away = 0; stare += dt; } else away += dt;
      if (seen && d < 3 && stare > 0.22) {
        g.mood = "scream";
        s.audio.playScareHit(0.8);
        s.h.addTrauma(0.5);
        yield* s.wait(0.2);
        s.hide();
        s.lights(0, true);
        yield* s.wait(0.5);
        return;
      }
      const blink = stare > between(2.4, 3.4);
      if (!blink && away < 0.28) continue;
      if (blink) { s.lights(0, true); s.beam(0); yield* s.wait(0.16); }
      const step = Math.min(between(2.6, 3.8), Math.max(0, d - 2.1)), x = g.x + ((p.x - g.x) / d) * step, z = g.z + ((p.z - g.z) / d) * step;
      if (clear && step > 0.2) { g.x = x; g.z = z; g.yaw = s.facing(x, z); g.roll = between(-0.22, 0.22); hops++; }
      if (blink) { yield* s.wait(0.08); s.lights(1); s.beam(1); }
      stare = 0; away = 0;
      s.audio.playDread("tick", [g.x, 1, g.z]);
      if (hops > 6) return;
    }
  })();
}

/** Las lamparas del pasillo se apagan una a una, hacia ti. */
function lampwalk(s: Stage): Script | null {
  const p = s.player, row = s.lampsNear(p.x, p.z, 20, (l) => s.sees(l.x, l.z, 0.7)).reverse().slice(0, 5);
  if (row.length < 2) return null;
  const close = s.pick(2.2, 3.6, (q) => q.off < 0.3), kind = anyKind();
  return (function* () {
    s.audio.duck?.(0.08, 4 + row.length * 0.6);
    for (const [k, i] of row.entries()) {
      const l = s.lamp(i);
      s.cut(i, 0, 5 + row.length - k + rnd());
      s.audio.playAt("lamp", l.x, 3, l.z);
      yield* s.wait(Math.max(0.34, 0.95 - k * 0.16));
    }
    yield* s.wait(0.3, (_dt, t) => { s.beam(s.flicker(t)); return false; });
    s.lights(0, true); s.beam(0);
    yield* s.wait(0.5);
    s.audio.playDread("behind");
    yield* s.wait(between(1, 1.7));
    if (close && !s.gentle && s.look(close.x, close.z).off < 0.75 && rnd() < 0.55) {
      s.figure(kind, close.x, close.z, { mood: "scream" });
      s.beam(1);
      s.audio.playScareHit(0.9);
      s.h.addTrauma(0.55);
      yield* s.wait(0.24);
      s.hide(); s.beam(0);
      yield* s.wait(0.45);
    }
    s.beam(1);
    yield* s.wait(0.5);
  })();
}

/** La linterna falla tres veces, y cada vez que vuelve hay alguien mas cerca. La cuarta, nadie. */
function strobe(s: Stage): Script | null {
  if (!s.player.lightOn) return null;
  const line = s.spots(2.2, 12).filter((q) => q.off < 0.3).sort((a, b) => b.dist - a.dist), far = line.find((q) => q.dist > 7), mid = line.find((q) => q.dist < 6.4 && q.dist > 3.8), near = line.find((q) => q.dist < 3.7);
  if (!far || !mid || !near) return null;
  const kind = anyKind();
  return (function* () {
    s.audio.duck?.(0.05, 4.5);
    yield* s.wait(0.35, (_dt, t) => { s.beam(s.flicker(t)); return false; });
    const stops: Spot[] = [far, mid, near];
    for (const [k, q] of stops.entries()) {
      s.beam(0); s.lights(0, true);
      yield* s.wait(between(0.42, 0.75));
      s.figure(kind, q.x, q.z, { roll: k ? 0.12 * k : 0, mood: k === 2 ? "scream" : "calm" });
      s.beam(1);
      if (k === 2) { s.audio.playScareHit(0.95); s.h.addTrauma(0.55); } else { s.audio.playFlashlight(true); s.audio.playStinger(0.2 + k * 0.2); }
      yield* s.wait(k === 2 ? 0.2 : 0.3);
      s.hide();
    }
    s.beam(0);
    yield* s.wait(0.7);
    s.beam(1); s.audio.playFlashlight(true);
    yield* s.wait(0.3);
  })();
}

/** Escondido: alguien pasa por delante de la rendija, se para y mira hacia dentro. */
function slit(s: Stage): Script | null {
  const { hidden, maze } = s.h.sim;
  if (!hidden) return null;
  const [wx, wz] = hidden.wall, [cx, cy] = hidden.cell, tx = wz ? 1 : 0, tz = wx ? 1 : 0;
  const open = (k: number) => maze.inBounds(cx + tx * k, cy + tz * k) && maze.isWalkable(cx + tx * k, cy + tz * k);
  if (!open(1) || !open(-1)) return null;
  const dir = rnd() < 0.5 ? -1 : 1, c = maze.cellToWorld(cx, cy), mx = c.x - wx * 0.45, mz = c.z - wz * 0.45, stare = between(1.2, 2.4), stops = rnd() < 0.75;
  return (function* () {
    s.audio.duck?.(0.06, 9);
    let u = -3.2, next = 0;
    const g = s.figure(anyKind(), mx + tx * dir * u, mz + tz * dir * u, { pose: "walk", yaw: Math.atan2(tx * dir, tz * dir) });
    const walk = function* (to: number) {
      yield* s.wait(8, (dt, t) => {
        u += 0.95 * dt;
        g.x = mx + tx * dir * u; g.z = mz + tz * dir * u;
        if (t >= next) { next += 0.8; s.audio.playAt("step", g.x, 0.1, g.z); }
        return u >= to || !s.h.sim.hidden;
      });
      next = 0;
    };
    yield* walk(0);
    if (stops && s.h.sim.hidden) {
      g.pose = "still"; g.faceAt = 9; // de pie: aun no ha notado nada
      yield* s.wait(0.7);
      g.faceAt = s.h.sim.hideEyeHeight(hidden.kind) + 0.1;
      g.yaw = s.facing(g.x, g.z);
      s.audio.playDread("inhale");
      yield* s.wait(stare, (_dt, t) => { g.roll = 0.4 * ease(t / stare); return !s.h.sim.hidden; });
      g.roll = 0; g.pose = "walk"; g.yaw = Math.atan2(tx * dir, tz * dir);
    }
    if (s.h.sim.hidden) yield* walk(3.2);
  })();
}

/** Para quien mira atras con Z: una de las veces, si que habia alguien. */
function lookback(s: Stage): Script | null {
  const p = s.player;
  if (p.viewYaw !== p.yaw) return null; // ya esta mirando
  return (function* () {
    if (!(yield* s.wait(12, () => p.viewYaw !== p.yaw))) return;
    const c = s.spots(2.3, 6).filter((q) => q.off < 0.6).sort((a, b) => a.dist - b.dist)[0];
    if (!c) return;
    s.figure(anyKind(), c.x, c.z, { mood: "scream" });
    s.audio.playStinger(1);
    s.h.addTrauma(0.35);
    yield* s.wait(0.7, () => p.viewYaw === p.yaw);
    s.hide();
    s.lights(0.05);
    yield* s.wait(0.25);
  })();
}

const free = (m: Moment) => !m.hidden;
const inDark = (m: Moment, k: number) => (m.dark ? k : 1);

export const ACTS: readonly Act[] = [
  { kind: "lamp", role: "omen", min: 0, weight: (m) => (free(m) ? 16 : 0), make: lamp },
  { kind: "echo", role: "omen", min: 0, weight: (m) => (free(m) ? 12 : 0), make: echo },
  { kind: "steps", role: "omen", min: 0, weight: () => 9, make: steps },
  { kind: "farEyes", role: "omen", min: 0, weight: (m) => (free(m) ? 9 * inDark(m, 1.8) : 0), make: farEyes },
  { kind: "sputter", role: "omen", min: 0, weight: (m) => (free(m) && m.light ? 9 : 0), make: sputter },
  { kind: "blip", role: "omen", min: 0, weight: (m) => (m.sonar ? 45 : 0), make: blip },
  { kind: "hush", role: "omen", min: 0, weight: () => 9, make: hush },
  { kind: "writing", role: "omen", min: 0, weight: (m) => (free(m) ? 12 : 0), make: writing },
  { kind: "knock", role: "omen", min: 0, weight: (m) => (m.hidden ? 14 : 9), make: knock },
  { kind: "bang", role: "omen", min: 0, weight: () => 8, make: bang },
  { kind: "whisper", role: "omen", min: 0, weight: () => 8, make: whisper },
  { kind: "peripheral", role: "omen", min: 0, weight: (m) => (free(m) ? 9 * inDark(m, 1.6) : 0), make: peripheral },
  { kind: "breath", role: "omen", min: 0, weight: () => 7, make: breath },
  { kind: "call", role: "omen", min: 0, weight: (m) => (free(m) ? 15 : 6), make: call },

  { kind: "apparition", role: "strike", min: 0, weight: (m) => (free(m) ? 13 : 0), make: apparition },
  { kind: "behind", role: "strike", min: 0, weight: (m) => (free(m) ? 14 : 0), make: behind },
  { kind: "blackout", role: "strike", min: 2, weight: (m) => (free(m) ? 11 : 0), make: blackout },
  { kind: "face", role: "strike", loud: true, min: 3, weight: (m) => (m.hidden ? 2 : 5), make: face },
  { kind: "glimpse", role: "strike", loud: true, min: 3, weight: () => 5, make: glimpse },
  { kind: "rush", role: "strike", loud: true, min: 1, weight: (m) => (free(m) ? 9 * inDark(m, 1.5) : 0), make: rush },
  { kind: "shadow", role: "strike", min: 0, weight: (m) => (free(m) ? 12 : 0), make: shadow },
  { kind: "eyes", role: "strike", min: 0, weight: (m) => (free(m) ? 10 * inDark(m, 1.7) : 0), make: eyes },
  { kind: "peek", role: "strike", min: 0, weight: (m) => (free(m) ? 15 : 0), make: peek },
  { kind: "hang", role: "strike", min: 1, weight: (m) => (free(m) ? 10 : 0), make: hang },
  { kind: "stalker", role: "strike", min: 1, weight: (m) => (free(m) ? 13 : 0), make: stalker },
  { kind: "lampwalk", role: "strike", min: 0, weight: (m) => (free(m) ? 13 : 0), make: lampwalk },
  { kind: "strobe", role: "strike", min: 2, weight: (m) => (free(m) && m.light ? 11 : 0), make: strobe },
  { kind: "slit", role: "strike", min: 0, weight: (m) => (m.hidden ? 60 : 0), make: slit },
  { kind: "lookback", role: "strike", min: 1, weight: (m) => (free(m) && m.sinceLookBack < 40 ? 26 : 0), make: lookback },
];
