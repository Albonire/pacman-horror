// Lo que hay en los muros: manos, arrastres, aranazos, mensajes, pintadas, carteles y neones. Cada funcion devuelve una
// textura con alfa; donde se cuelga cada una lo decide engine/decals.ts.

import type * as THREE from "three";
import { hash2, mix, smoothstep, valueNoise } from "./noise";
import { buildPigmentPalette, noiseTile, Pigment, type P2, type PigmentPalette } from "./pigment";
import { dataTexture, makeCanvas, toTexture } from "./texkit";

const BLOOD = buildPigmentPalette("#7d0b0e");
const rad = Math.PI / 180;

// ------------------------------------------------------------------------------------------------ sangre

/** Mano derecha tal como queda en el muro. Origen en el centro de la palma, y hacia abajo; `a` en grados desde la vertical. */
const FINGERS = [
  { x: -50, y: -64, a: -11, len: 124, w: 31 },
  { x: -17, y: -77, a: -3, len: 140, w: 32 },
  { x: 17, y: -72, a: 5, len: 130, w: 31 },
  { x: 48, y: -52, a: 16, len: 102, w: 26 },
] as const;
/** Pliegues de la palma: ahi la piel no toca. */
const CREASES: readonly (readonly P2[])[] = [
  [[62, -30], [22, -44], [-20, -48], [-42, -62]],
  [[-64, -20], [-18, -13], [30, 6], [52, 20]],
  [[-62, -26], [-26, -4], [-8, 38], [-15, 82]],
];

function press(p: Pigment, cx: number, cy: number, turn: number, side: 1 | -1, load: number, seed: number): void {
  const q = new Pigment(p.w, p.h), cos = Math.cos(turn), sin = Math.sin(turn);
  const at = (x: number, y: number): P2 => [cx + x * side * cos - y * sin, cy + x * side * sin + y * cos];
  const open = 0.8 + 0.7 * hash2(1, 1, seed);
  const pads = (x: number, y: number, a: number, len: number, w: number, parts: readonly (readonly [number, number, number, number])[]) => {
    const dx = Math.sin(a * rad), dy = -Math.cos(a * rad);
    parts.forEach(([s0, s1, kw, k], n) => {
      const r = (w / 2) * kw, m = (s0 + s1) / 2 * len, half = Math.max(0, ((s1 - s0) * len) / 2 - r * (n === parts.length - 1 ? 0.8 : 0.56)), from = m - half, to = m + half;
      q.pad(at(x + dx * from, y + dy * from), r, at(x + dx * to, y + dy * to), r * (n === parts.length - 1 ? 0.88 : 0.97), load * k * (0.8 + 0.35 * hash2(n, len, seed)), 0.2);
    });
    // los pliegues de las articulaciones no tocan el muro
    for (const [, s1] of parts.slice(0, -1)) { const c = (k: number, up: number) => at(x + dx * (s1 * len + up) - dy * k * w * 0.62, y + dy * (s1 * len + up) + dx * k * w * 0.62); q.wipe([c(-1, 2.5), c(0, -1), c(1, 2.5)], 3.4, 0.88); }
  };
  for (const f of FINGERS) pads(f.x, f.y, f.a * open + (hash2(f.x, 3, seed) - 0.5) * 6, f.len * (0.95 + 0.1 * hash2(f.x, 4, seed)), f.w, [[0, 0.36, 1, 0.74], [0.36, 0.665, 0.95, 0.84], [0.665, 1, 0.92, 1.05]]);
  pads(-64, 20, -50 * (0.85 + 0.2 * open), 104, 35, [[0, 0.48, 1, 0.78], [0.48, 1, 0.98, 1]]);
  for (const f of FINGERS) q.pad(at(f.x, f.y + 27), f.w * 0.64, at(f.x * 0.88, f.y + 46), f.w * 0.62, load * 0.86, 0.12);
  q.pad(at(-26, -10), 26, at(28, -4), 26, load * 0.62, 0.1).pad(at(-47, 20), 28, at(-24, 66), 26, load * 0.95, 0.12);
  q.pad(at(44, -4), 23, at(33, 64), 25, load * 0.9, 0.12).pad(at(-16, 84), 15, at(24, 84), 15, load * 0.8, 0.12);
  for (const c of CREASES) q.wipe(c.map(([x, y]) => at(x, y)), 3.6, 0.85);
  // no toda la mano aprieta igual, y el hueco de la palma casi no toca
  const [hx, hy] = at(4, 14), wide = noiseTile(256, 256, 5, 5, 1, 941), tight = noiseTile(256, 256, 13, 13, 1, 943), ox = Math.floor(hash2(5, 1, seed) * 256), oy = Math.floor(hash2(5, 2, seed) * 256);
  const grip = (x: number, y: number) => { const n = (((y + oy) & 255) << 8) | ((x + ox) & 255); return 0.4 + 0.72 * smoothstep(0.3, 0.6, 0.62 * wide[n] + 0.38 * tight[n]); };
  q.shade((x, y) => grip(x, y) * (1 - 0.66 * Math.exp(-(((x - hx) / 21) ** 2) - ((y - hy) / 25) ** 2)));
  p.add(q);
}

/** 0 = plantada, 1 = resbalo hacia abajo, 2 = dos veces en el mismo sitio. */
export function handMark(pal: PigmentPalette, seed: number, variant: number): THREE.DataTexture {
  const W = 384, H = 512, p = new Pigment(W, H), side = hash2(2, 2, seed) > 0.5 ? 1 : -1, cx = W / 2 + side * 14, cy = variant === 1 ? 222 : 246;
  if (variant === 2) press(p, cx - side * 26, cy + 34, -0.2 * side, side, 0.5, seed + 5);
  if (variant === 1) {
    for (const [k, f] of FINGERS.entries()) {
      const x = cx + f.x * side * 0.94, len = 150 + 90 * hash2(k, 6, seed), sway = (hash2(k, 7, seed) - 0.5) * 26;
      p.swipe([[x, cy + 26], [x + sway * 0.3, cy + 26 + len * 0.5], [x + sway, cy + 26 + len]], f.w * 0.95, { seed: seed + k * 9, load: 0.62, dry: 0.92 });
    }
    p.swipe([[cx - 34 * side, cy + 60], [cx - 30 * side, cy + 130], [cx - 40 * side, cy + 196]], 44, { seed: seed + 77, load: 0.5, dry: 1 });
  }
  press(p, cx, cy, 0, side, variant === 1 ? 0.8 : 0.92, seed);
  p.drips(variant === 1 ? 4 : 8, [cx - 66, cy - 10, cx + 66, cy + 104], variant === 1 ? 70 : 150, 6.5, seed + 31).drips(3, [cx - 70, cy - 210, cx + 70, cy - 90], 60, 4.5, seed + 47);
  p.splash(cx, cy, 160, 190, 34, 3.4, seed + 61);
  return p.build(pal);
}

/** 0 = cuatro dedos, 1 = algo mas grande que se llevaron a rastras. */
export function smearMark(pal: PigmentPalette, seed: number, variant: number): THREE.DataTexture {
  const W = 512, H = 256, p = new Pigment(W, H), bow = (hash2(1, 1, seed) - 0.5) * 44, fall = 10 + 26 * hash2(2, 1, seed);
  const path = (x: number, y: number, k: number): P2[] => [[x, y], [170, y + bow * 0.6 + fall * 0.2 * k], [320, y + bow * 0.8 + fall * 0.6], [472 - 30 * hash2(k * 9, 3, seed), y + fall]];
  if (variant === 1) {
    p.splash(76, 104, 66, 70, 40, 5, seed + 3);
    p.swipe(path(64, 104, 1), 104, { seed, load: 0.86, dry: 0.9, shake: 0.06 }).swipe(path(120, 70, 0.6), 34, { seed: seed + 5, load: 0.7, dry: 1 }).swipe(path(96, 142, 0.8), 30, { seed: seed + 7, load: 0.7, dry: 0.95 });
    return p.drips(9, [36, 60, 330, 190], 84, 7, seed + 11).build(pal);
  }
  // el dedo corazon llega mas lejos que los demas
  [[58, 30], [40, 32], [48, 31], [70, 25]].forEach(([x, w], k) => {
    const y = 52 + k * 35;
    p.swipe(path(x, y, k / 3), w, { seed: seed + k * 13, load: 0.82, dry: 0.72 + 0.28 * hash2(k, 5, seed) }).pad([x - 4, y], w * 0.48, [x + 14, y], w * 0.5, 0.9, 0.2);
  });
  return p.drips(9, [36, 50, 400, 180], 92, 6, seed + 11).splash(90, 104, 90, 80, 26, 3, seed + 23).build(pal);
}

/** Unas en el yeso: el surco, la pintura que salto alrededor y lo que quedo de las yemas. `tally`: alguien contaba. */
export function scratchMark(plaster: string, seed: number, tally: boolean): THREE.DataTexture {
  const N = 384, chips = new Pigment(N, N), cut = new Pigment(N, N), blood = new Pigment(N, N), nails: P2[][] = [];
  if (tally) {
    for (let k = 0; k < 4; k++) { const x = 96 + k * 58 + (hash2(k, 1, seed) - 0.5) * 16; nails.push([[x, 64 + 26 * hash2(k, 2, seed)], [x + (hash2(k, 3, seed) - 0.5) * 12, 190], [x + (hash2(k, 4, seed) - 0.5) * 18, 292 + 28 * hash2(k, 5, seed)]]); }
    nails.push([[58, 262], [190, 184 + (hash2(9, 1, seed) - 0.5) * 24], [322, 104]]);
  } else {
    const lean = (hash2(8, 1, seed) - 0.5) * 90;
    for (let k = 0; k < 4; k++) { const x = 98 + k * 52 + (hash2(k, 1, seed) - 0.5) * 12, up = [34, 0, 10, 46][k]; nails.push([[x, 52 + up], [x + lean * 0.35 + 8, 170 + up * 0.5], [x + lean, 306 - 40 * hash2(k, 5, seed)]]); }
  }
  nails.forEach((path, k) => {
    chips.swipe(path, 17, { seed: seed + k * 17, load: 1.1, dry: 0.45, shake: 0.7 });
    cut.swipe(path, 6.2, { seed: seed + k * 19, load: 1.6, dry: 0.12, shake: 0.9 });
    const [ex, ey] = path[path.length - 1], [mx, my] = path[path.length - 2], x = ex + (mx - ex) * 0.3, y = ey + (my - ey) * 0.3;
    blood.swipe([[x, y], [ex, ey], [ex + (ex - x) * 0.4, ey + (ey - y) * 0.4]], 9, { seed: seed + k * 23, load: 0.6, dry: 0.7 });
  });
  blood.drips(5, [60, 200, 330, 340], 40, 4, seed + 5);
  const flake = noiseTile(N, N, 40, 40, 3, 921), tone = noiseTile(N, N, 9, 9, 4, 923), rgb = buildPigmentPalette(plaster).rgb, out = blood.bytes(BLOOD, 0.1);
  const bare = (i: number) => smoothstep(0.52, 0.62, chips.t[i] * 0.8 + (flake[i] - 0.5) * 1.5);
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x, o = i * 4, c = bare(i) * (chips.t[i] > 0 ? 1 : 0), d = smoothstep(0.25, 0.7, cut.t[i]);
    if (c === 0 && d === 0) continue;
    // la luz entra por arriba: el labio de arriba hace sombra y el de abajo la recoge
    const slope = (cut.t[i + N] - cut.t[i - N] + cut.t[i + 1] - cut.t[i - 1]) * 0.5 + (bare(i + N) - bare(i - N)) * 0.35, k = Math.max(0.25, (0.7 + 0.42 * tone[i]) * (1 - slope * 0.7)) * (1 - 0.86 * d), a = Math.max(c * 0.92, d);
    for (let j = 0; j < 3; j++) out[o + j] = mix(out[o + j], Math.min(255, rgb[j] * k), a * (1 - 0.55 * (out[o + 3] / 255)));
    out[o + 3] = Math.max(out[o + 3], a * 255);
  }
  return dataTexture(out, N, N);
}

type Seg = readonly [number, number, number, number];
/** Letras de quien escribe con el dedo y con prisa: trazos en una caja de 1 x 1. */
const GLYPHS: Record<string, readonly Seg[]> = {
  A: [[0.08, 0.98, 0.48, 0.04], [0.48, 0.04, 0.92, 0.98], [0.18, 0.62, 0.84, 0.58]],
  B: [[0.14, 0.04, 0.12, 0.96], [0.12, 0.06, 0.78, 0.16], [0.78, 0.16, 0.82, 0.44], [0.82, 0.44, 0.14, 0.5], [0.14, 0.5, 0.86, 0.62], [0.86, 0.62, 0.84, 0.88], [0.84, 0.88, 0.1, 0.96]],
  C: [[0.88, 0.14, 0.28, 0.06], [0.28, 0.06, 0.1, 0.48], [0.1, 0.48, 0.24, 0.9], [0.24, 0.9, 0.9, 0.86]],
  D: [[0.14, 0.04, 0.12, 0.96], [0.12, 0.06, 0.74, 0.18], [0.74, 0.18, 0.88, 0.52], [0.88, 0.52, 0.72, 0.86], [0.72, 0.86, 0.1, 0.96]],
  E: [[0.16, 0.04, 0.12, 0.96], [0.12, 0.08, 0.9, 0.04], [0.14, 0.5, 0.78, 0.46], [0.1, 0.94, 0.92, 0.9]],
  F: [[0.16, 0.04, 0.12, 0.98], [0.12, 0.08, 0.9, 0.04], [0.14, 0.5, 0.78, 0.46]],
  G: [[0.86, 0.14, 0.26, 0.06], [0.26, 0.06, 0.1, 0.5], [0.1, 0.5, 0.26, 0.92], [0.26, 0.92, 0.86, 0.86], [0.86, 0.86, 0.84, 0.52], [0.84, 0.52, 0.48, 0.54]],
  H: [[0.14, 0.04, 0.12, 0.98], [0.86, 0.02, 0.84, 0.98], [0.1, 0.52, 0.9, 0.46]],
  I: [[0.5, 0.04, 0.48, 0.96], [0.22, 0.06, 0.78, 0.04], [0.2, 0.96, 0.8, 0.94]],
  J: [[0.78, 0.04, 0.76, 0.78], [0.76, 0.78, 0.48, 0.94], [0.48, 0.94, 0.14, 0.76]],
  K: [[0.14, 0.04, 0.12, 0.98], [0.88, 0.06, 0.16, 0.52], [0.24, 0.46, 0.9, 0.96]],
  L: [[0.16, 0.04, 0.12, 0.96], [0.1, 0.94, 0.9, 0.9]],
  M: [[0.08, 0.98, 0.14, 0.04], [0.14, 0.04, 0.5, 0.62], [0.5, 0.62, 0.86, 0.04], [0.86, 0.04, 0.92, 0.98]],
  N: [[0.12, 0.98, 0.14, 0.04], [0.14, 0.04, 0.86, 0.96], [0.86, 0.96, 0.88, 0.02]],
  O: [[0.48, 0.04, 0.12, 0.28], [0.12, 0.28, 0.14, 0.76], [0.14, 0.76, 0.52, 0.96], [0.52, 0.96, 0.88, 0.72], [0.88, 0.72, 0.84, 0.24], [0.84, 0.24, 0.48, 0.04]],
  P: [[0.14, 0.04, 0.12, 0.98], [0.12, 0.06, 0.82, 0.14], [0.82, 0.14, 0.86, 0.46], [0.86, 0.46, 0.12, 0.54]],
  Q: [[0.48, 0.04, 0.12, 0.28], [0.12, 0.28, 0.14, 0.76], [0.14, 0.76, 0.52, 0.94], [0.52, 0.94, 0.88, 0.7], [0.88, 0.7, 0.84, 0.24], [0.84, 0.24, 0.48, 0.04], [0.54, 0.64, 0.96, 1.02]],
  R: [[0.14, 0.04, 0.12, 0.98], [0.12, 0.06, 0.82, 0.14], [0.82, 0.14, 0.84, 0.44], [0.84, 0.44, 0.14, 0.52], [0.34, 0.48, 0.92, 0.98]],
  S: [[0.86, 0.14, 0.24, 0.06], [0.24, 0.06, 0.12, 0.38], [0.12, 0.38, 0.86, 0.58], [0.86, 0.58, 0.78, 0.9], [0.78, 0.9, 0.1, 0.88]],
  T: [[0.06, 0.08, 0.94, 0.04], [0.5, 0.04, 0.48, 0.98]],
  U: [[0.14, 0.04, 0.16, 0.78], [0.16, 0.78, 0.5, 0.96], [0.5, 0.96, 0.84, 0.76], [0.84, 0.76, 0.86, 0.04]],
  V: [[0.08, 0.04, 0.48, 0.96], [0.48, 0.96, 0.92, 0.04]],
  W: [[0.04, 0.04, 0.26, 0.96], [0.26, 0.96, 0.5, 0.38], [0.5, 0.38, 0.74, 0.96], [0.74, 0.96, 0.96, 0.04]],
  X: [[0.1, 0.04, 0.9, 0.96], [0.9, 0.04, 0.1, 0.96]],
  Y: [[0.1, 0.04, 0.5, 0.52], [0.9, 0.04, 0.5, 0.52], [0.5, 0.52, 0.48, 0.98]],
  Z: [[0.1, 0.08, 0.9, 0.04], [0.9, 0.04, 0.1, 0.94], [0.1, 0.94, 0.92, 0.9]],
  "0": [[0.48, 0.04, 0.14, 0.28], [0.14, 0.28, 0.16, 0.76], [0.16, 0.76, 0.52, 0.96], [0.52, 0.96, 0.86, 0.72], [0.86, 0.72, 0.82, 0.24], [0.82, 0.24, 0.48, 0.04], [0.22, 0.78, 0.78, 0.22]],
  "!": [[0.5, 0.04, 0.48, 0.68], [0.48, 0.86, 0.5, 0.96]],
  "?": [[0.18, 0.22, 0.5, 0.06], [0.5, 0.06, 0.84, 0.24], [0.84, 0.24, 0.48, 0.56], [0.48, 0.56, 0.48, 0.7], [0.48, 0.86, 0.5, 0.96]],
};
const TILDE: Seg = [0.68, -0.14, 0.44, 0.01];

/** Trazos de una letra como los haria el dedo: los tramos seguidos se funden en una curva salvo donde el giro es brusco. */
function strokesOf(ch: string): P2[][] {
  const plain = ch.normalize("NFD"), segs = [...(GLYPHS[plain[0]] ?? GLYPHS.X), ...(plain.length > 1 ? [TILDE] : [])], out: P2[][] = [];
  for (const [ax, ay, bx, by] of segs) {
    const cur = out[out.length - 1], end = cur?.[cur.length - 1];
    if (end && end[0] === ax && end[1] === ay) {
      const prev = cur[cur.length - 2], ux = ax - prev[0], uy = (ay - prev[1]) * 1.8, vx = bx - ax, vy = (by - ay) * 1.8;
      if (ux * vx + uy * vy > -0.25 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) { cur.push([bx, by]); continue; }
    }
    out.push([[ax, ay], [bx, by]]);
  }
  return out;
}

const widthOf = (s: string) => Array.from(s).reduce((n, c) => n + (c === " " ? 0.52 : 1), 0);

/** Una linea, o dos si asi las letras salen bastante mas grandes. */
export function messageLines(text: string): string[] {
  const words = text.split(" ");
  if (widthOf(text) <= 9.5 || words.length < 2) return [text];
  const cuts = words.slice(1).map((_, k) => [words.slice(0, k + 1).join(" "), words.slice(k + 1).join(" ")]);
  return cuts.sort((a, b) => Math.max(...a.map(widthOf)) - Math.max(...b.map(widthOf)))[0];
}

/** Mensaje escrito con los dedos: cada trazo empieza cargado y acaba seco, y de donde hay mas cae. */
export function messageMark(text: string, pal: PigmentPalette, seed: number): THREE.DataTexture {
  const W = 768, H = 240, p = new Pigment(W, H), lines = messageLines(text.toUpperCase()), two = lines.length > 1;
  const cell = Math.min(100, (W - 84) / Math.max(...lines.map(widthOf))), gw = cell * 0.76, gh = Math.min(two ? 80 : 122, Math.max(62, cell * 1.42)), thick = Math.max(9.5, Math.min(19, cell * 0.2)), short = text.length <= 6;
  const falls: [number, number, number, number][] = [];
  lines.forEach((line, row) => {
    const full = widthOf(line) * cell, y0 = two ? 20 + row * (gh + 20) : 38;
    let x = (W - full) / 2 + (two ? (hash2(row, 40, seed) - 0.5) * 40 : 0);
    Array.from(line).forEach((ch, n) => {
      const id = row * 40 + n, h = (k: number) => hash2(id, k, seed) - 0.5;
      if (ch === " ") { x += cell * 0.52; return; }
      const lean = h(3) * 0.22, tall = gh * (0.94 + 0.2 * (h(4) + 0.5)), gx = x + h(2) * 6, gy = y0 + h(1) * (two ? 9 : 16);
      // el dedo se vuelve a mojar cada pocas letras
      const ink = 1 - 0.34 * (((id * 0.31 + hash2(3, 3, seed)) % 1));
      strokesOf(ch).forEach((s, k) => {
        const pts = s.map(([a, b], j): P2 => [gx + a * gw - (b - 0.5) * lean * tall + (hash2(id * 9 + k, j + 10, seed) - 0.5) * 5, gy + b * tall + (hash2(id * 9 + k, j + 30, seed) - 0.5) * 5]);
        p.swipe(pts, thick, { seed: seed + id * 31 + k * 7, load: 1.08 * ink, dry: 0.2 + 0.5 * hash2(id, k + 50, seed), shake: 0.22 });
        if (short || hash2(id, k + 60, seed) > 0.62) p.swipe(pts.map(([a, b], j): P2 => [a + (hash2(id * 5 + k, j + 70, seed) - 0.5) * 9, b + (hash2(id * 5 + k, j + 80, seed) - 0.5) * 8]), thick * 0.66, { seed: seed + 401 + id * 19 + k, load: 0.7 * ink, dry: 0.7, shake: 0.3 });
      });
      falls.push([gx, gy + tall * 0.35, gx + gw, gy + tall + 4]);
      p.splash(gx + gw / 2, gy + tall / 2, gw * 0.9, tall * 0.7, 7, 2.6, seed + id * 53);
      x += cell * (0.95 + 0.1 * (h(5) + 0.5));
    });
    if (short) p.swipe([[(W - full) / 2 - 10, y0 + gh + 22], [W / 2, y0 + gh + 14 + (hash2(9, 9, seed) - 0.5) * 8], [(W + full) / 2 + 14, y0 + gh + 12]], thick * 0.9, { seed: seed + 888, load: 0.9, dry: 0.85, shake: 0.2 });
  });
  falls.forEach((box, k) => p.drips(two ? 1 : 2, box, two ? 62 : 92, thick * 0.42, seed + 200 + k * 13));
  return p.build(pal, 0.24);
}

/** Lo que rezuma de la junta con el techo. */
export function slimeMark(pal: PigmentPalette, seed: number): THREE.DataTexture {
  const N = 256, p = new Pigment(N, N);
  for (let x = 0; x < N; x++) {
    const u = x / N, edge = Math.pow(Math.sin(Math.PI * u), 0.55) * (8 + 46 * valueNoise(u, 0.3, 9, 3, seed) * (0.6 + 0.6 * valueNoise(u, 0.7, 23, 3, seed)));
    for (let y = 0; y < edge; y++) p.t[y * N + x] = (0.62 + 0.4 * (y / edge) ** 2) * smoothstep(edge, edge - 5, y);
  }
  return p.drips(15, [14, 1, N - 14, 60], 215, 8, seed + 3).build(pal, 0.3);
}

/** Llaga que supura: el borde hinchado a trozos, pus grumoso y los poros por los que sigue saliendo. */
export function soreMark(pal: PigmentPalette, seed: number): THREE.DataTexture {
  const N = 256, p = new Pigment(N, N), cx = 128, cy = 80, R = 46 + 16 * hash2(1, 1, seed), lumps = noiseTile(256, 256, 22, 22, 3, 951);
  const pores = Array.from({ length: 6 }, (_, k) => [cx + (hash2(k, 8, seed) - 0.5) * R * 1.1, cy + (hash2(k, 9, seed) - 0.5) * R * 0.7, R * (0.05 + 0.11 * hash2(k, 10, seed) ** 2)]);
  for (let y = 0; y < 190; y++) for (let x = 0; x < N; x++) {
    const dx = x - cx, dy = (y - cy) * 1.25, a = Math.atan2(dy, dx) / (Math.PI * 2) + 0.5;
    const d = Math.hypot(dx, dy) / (R * (0.42 + 0.55 * valueNoise(a, 0.4, 7, 2, seed) + 0.4 * valueNoise(a, 0.4, 19, 2, seed + 1)));
    if (d > 1.1) continue;
    let t = 0.16 + 0.62 * lumps[(((y + seed * 31) & 255) << 8) | ((x + seed * 57) & 255)] + 0.75 * smoothstep(0.3, 0.8, valueNoise(a, 0.7, 9, 2, seed + 2)) * Math.exp(-(((d - 0.86) / 0.12) ** 2));
    for (const [px, py, r] of pores) t += 0.8 * smoothstep(r * 1.3, r * 0.6, Math.hypot(x - px, (y - py) * 1.2));
    p.t[y * N + x] = Math.min(1.2, t) * smoothstep(1.08, 0.9, d);
  }
  for (let k = 0; k < 9; k++) { const a = k * 0.7 + hash2(k, 5, seed) * 0.8, r = R * (1.05 + 0.6 * hash2(k, 6, seed)); p.dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 1.6 + 6 * hash2(k, 7, seed) ** 2, 0.7); }
  return p.drips(9, [cx - R, cy, cx + R, cy + R], 160, 8, seed + 3).build(pal, 0.4);
}

/** Un par de ojos pintados que lloran. */
export function eyesMark(pal: PigmentPalette, seed: number): THREE.DataTexture {
  const W = 384, H = 192, p = new Pigment(W, H), gx = (hash2(1, 1, seed) - 0.5) * 22, gy = (hash2(2, 1, seed) - 0.5) * 8;
  [112, 272].forEach((cx, k) => {
    const s = seed + k * 40, j = (n: number) => (hash2(n, k, seed) - 0.5) * 8, cy = 78 + j(1);
    for (const [n, w] of [[0, 11], [1, 7]]) {
      p.swipe([[cx - 60, cy + 6 + j(2 + n)], [cx - 26, cy - 30 + j(4 + n)], [cx + 22, cy - 32 + j(6 + n)], [cx + 60, cy + 2 + j(8 + n)]], w, { seed: s + n, load: 0.95, dry: 0.4, shake: 0.3 });
      p.swipe([[cx + 58, cy + 3], [cx + 20, cy + 31 + j(10 + n)], [cx - 24, cy + 30 + j(12 + n)], [cx - 58, cy + 5]], w, { seed: s + 5 + n, load: 0.85, dry: 0.5, shake: 0.3 });
    }
    // iris a vueltas y pupila clavada en quien mira
    p.swipe(Array.from({ length: 15 }, (_, i): P2 => { const a = i * 0.95, r = 24 - i * 0.95; return [cx + gx + Math.cos(a) * r, cy + gy + Math.sin(a) * r]; }), 5.5, { seed: s + 9, load: 0.8, dry: 0.3 });
    p.dot(cx + gx, cy + gy, 9.5, 1.15);
    p.drips(4, [cx - 46, cy, cx + 46, cy + 44], 84, 6, s + 13);
  });
  return p.splash(192, 84, 190, 80, 16, 2.6, seed + 71).build(pal);
}

/** La persecucion de siempre, pintada a dedo. */
export function chaseMark(pal: PigmentPalette, seed: number): THREE.DataTexture {
  const W = 512, H = 128, p = new Pigment(W, H), cx = 66, cy = 62, R = 45, jaw = 34 * rad;
  const rim = Array.from({ length: 13 }, (_, k): P2 => { const a = jaw + (k / 12) * (Math.PI * 2 - jaw * 2), r = R + (hash2(k, 1, seed) - 0.5) * 4; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
  // relleno a brochazos cruzados, sin salirse del circulo
  for (let k = 0; k < 9; k++) {
    const d = -36 + k * 9, half = Math.sqrt(R * R - d * d) - 3, right = Math.abs(d) < 26 ? Math.min(half, Math.abs(d) * 1.45 - 2) : half;
    p.swipe([[cx - half, cy + d + 3], [cx + right, cy + d - 2]], 9.5, { seed: seed + k * 3, load: 0.62, dry: 0.5 });
  }
  p.swipe(rim, 8, { seed: seed + 50, load: 0.95, dry: 0.3, shake: 0.25 });
  for (const q of [rim[0], rim[12]]) p.swipe([q, [cx + 2, cy]], 7, { seed: seed + 51, load: 0.9, dry: 0.2 });
  p.wipe([[cx + 8, cy - 25], [cx + 8.5, cy - 25]], 12, 0.96);
  // colmillos en las dos mandibulas
  for (const q of [-1, 1]) for (let k = 0; k < 3; k++) { const r = 16 + k * 10, x = cx + Math.cos(jaw) * r, y = cy + q * Math.sin(jaw) * r; p.swipe([[x, y], [x + 4, y - q * 9]], 5, { seed: seed + 60 + k, load: 1, dry: 0.1 }); }
  for (let k = 0; k < 5; k++) p.dot(150 + k * 44, cy + (hash2(k, 2, seed) - 0.5) * 7, 6 + 2 * hash2(k, 3, seed), 0.95);
  const gx = 420, hem: P2[] = [[gx - 30, 100], [gx - 20, 88], [gx - 10, 101], [gx, 88], [gx + 10, 101], [gx + 20, 88], [gx + 30, 100]];
  for (let k = 0; k < 6; k++) p.swipe([[gx - (k ? 26 : 16), 37 + k * 10], [gx + (k ? 26 : 16), 34 + k * 10]], 9.5, { seed: seed + 80 + k, load: 0.6, dry: 0.55 });
  p.swipe([[gx - 30, 100], [gx - 32, 60], [gx - 18, 30], [gx + 18, 28], [gx + 32, 58], [gx + 30, 100]], 7.5, { seed: seed + 90, load: 0.95, dry: 0.25 });
  for (let k = 0; k < 6; k++) p.swipe([hem[k], hem[k + 1]], 5.5, { seed: seed + 91 + k, load: 0.95, dry: 0.1 });
  for (const q of [-12, 12]) for (const d of [-1, 1]) p.wipe([[gx + q - 5, 55 - d * 5], [gx + q + 5, 55 + d * 5]], 4.5, 0.95);
  return p.drips(6, [24, 60, 110, 112], 30, 5, seed + 5).drips(4, [390, 60, 450, 106], 24, 5, seed + 7).splash(240, 64, 230, 50, 22, 2.4, seed + 9).build(pal, 0.24);
}

// ------------------------------------------------------------------------------------------------ carteles

/** Chapa esmaltada con anos de humedad. `inside` da la distancia al borde (positiva dentro). */
function weather(ctx: CanvasRenderingContext2D, W: number, H: number, seed: number, screws: readonly P2[], inside: (x: number, y: number) => number): THREE.DataTexture {
  for (const [x, y] of screws) {
    ctx.fillStyle = "#4b463c"; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#17130e"; ctx.lineWidth = 1.8; ctx.beginPath(); const a = hash2(x, y, seed) * 3; ctx.moveTo(x - Math.cos(a) * 4, y - Math.sin(a) * 4); ctx.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4); ctx.stroke();
  }
  const d = ctx.getImageData(0, 0, W, H).data, dx = Math.floor(hash2(1, 1, seed) * 512), dy = Math.floor(hash2(2, 1, seed) * 256);
  // cada chapa mira por una ventana distinta del mismo oxido
  const chip = noiseTile(512, 256, 20, 10, 5, 931), dirt = noiseTile(512, 256, 7, 3, 5, 933), run = noiseTile(512, 256, 60, 1, 3, 935), fine = noiseTile(512, 256, 120, 60, 2, 937), at = (x: number, y: number) => (((y + dy) & 255) << 9) | ((x + dx) & 511);
  const bare = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const e = inside(x, y);
    if (e <= -1) continue;
    let bias = 0.17 * smoothstep(20, 0, e) - 0.05 * smoothstep(24, 46, e);
    for (const [sx, sy] of screws) bias += 0.2 * smoothstep(17, 4, Math.hypot(x - sx, y - sy));
    bare[y * W + x] = smoothstep(0.655, 0.675, chip[at(x, y)] + bias);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, q = at(x, y), e = inside(x, y);
    if (e <= -1) { d[o] = 60; d[o + 1] = 52; d[o + 2] = 42; d[o + 3] = 0; continue; }
    const b = bare[y * W + x], lip = b - bare[Math.max(0, y - 2) * W + Math.max(0, x - 1)], grit = 0.7 + 0.6 * fine[q];
    let tears = 0;
    for (const [sx, sy] of screws) if (y > sy) tears = Math.max(tears, smoothstep(7, 1, Math.abs(x - sx - (run[q] - 0.5) * 6)) * Math.exp(-(y - sy) / 46));
    tears = Math.max(tears * 0.85, smoothstep(0.58, 0.78, run[q]) * 0.5 * smoothstep(0.1, 0.9, y / H));
    // canto redondeado: el de arriba coge luz y el de abajo queda en sombra
    const up = e < 5 ? (inside(x, y + 1) - inside(x, y - 1)) / 2 : 0, edge = smoothstep(4.5, 0.5, e) * (up > 0 ? up * 0.32 - 0.1 : up * 0.35 - 0.1), k = (1.02 - 0.5 * smoothstep(0.42, 0.75, dirt[q]) + (fine[q] - 0.5) * 0.16 + edge) * (1 - 0.35 * Math.max(0, -lip)) + 0.3 * Math.max(0, lip);
    const rust = [104 * grit, 54 * grit, 28 * grit];
    for (let c = 0; c < 3; c++) d[o + c] = mix(mix(d[o + c], rust[c] * 0.9, tears * 0.7), rust[c], b) * k;
    d[o + 3] = 255 * smoothstep(-1, 0.6, e);
  }
  return dataTexture(new Uint8Array(d.buffer), W, H);
}

const roundRect = (W: number, H: number, r: number) => (x: number, y: number): number => {
  const qx = Math.abs(x + 0.5 - W / 2) - W / 2 + r + 1.5, qy = Math.abs(y + 0.5 - H / 2) - H / 2 + r + 1.5;
  return r - Math.hypot(Math.max(0, qx), Math.max(0, qy)) - Math.min(0, Math.max(qx, qy));
};

export function signMark(text: string, accent: string, seed: number): THREE.DataTexture {
  const W = 512, H = 160, { ctx } = makeCanvas(W, H);
  ctx.fillStyle = "#cfcbb6"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = accent; ctx.fillRect(0, 0, W, 26); ctx.fillRect(0, H - 14, W, 14);
  ctx.fillStyle = "#19211d"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  // el rotulo se estrecha, y si no basta encoge: nunca se sale de la chapa
  const room = W - 76, size = 84;
  ctx.font = `bold ${size}px Arial, sans-serif`;
  const k = Math.min(1, room / ctx.measureText(text).width), narrow = Math.max(0.76, k);
  ctx.font = `bold ${Math.floor((size * k) / narrow)}px Arial, sans-serif`;
  ctx.save(); ctx.translate(W / 2, H / 2 + 10); ctx.scale(narrow, 1); ctx.fillText(text, 0, 0); ctx.restore();
  return weather(ctx, W, H, seed, [[18, 14], [W - 18, 14], [18, H - 14], [W - 18, H - 14]], roundRect(W, H, 12));
}

/** Triangulo de peligro: 0 = exclamacion, 1 = rayo. */
export function warningMark(seed: number, variant: number): THREE.DataTexture {
  const N = 256, { ctx } = makeCanvas(N, N), top = 20, low = 226, cx = N / 2;
  ctx.fillStyle = "#14110b"; ctx.fillRect(0, 0, N, N);
  const tri = (inset: number) => { ctx.beginPath(); ctx.moveTo(cx, top + inset * 2); ctx.lineTo(cx + 110 - inset * 1.75, low - inset); ctx.lineTo(cx - 110 + inset * 1.75, low - inset); ctx.closePath(); };
  ctx.lineJoin = "round"; ctx.fillStyle = ctx.strokeStyle = "#c99a10"; ctx.lineWidth = 8; tri(19); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#14110b";
  if (variant === 0) { ctx.beginPath(); ctx.moveTo(cx - 12, 92); ctx.lineTo(cx + 12, 92); ctx.lineTo(cx + 7, 164); ctx.lineTo(cx - 7, 164); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.arc(cx, 184, 10, 0, Math.PI * 2); ctx.fill(); }
  else { ctx.beginPath(); for (const [x, y] of [[14, 82], [-24, 146], [-3, 146], [-15, 200], [24, 132], [4, 132], [22, 82]]) ctx.lineTo(cx + x, y); ctx.closePath(); ctx.fill(); }
  // distancia a los tres lados
  const nx = low - top, ny = 110, nl = Math.hypot(nx, ny);
  return weather(ctx, N, N, seed, [[cx, 42], [44, 212], [N - 44, 212]], (x, y) => Math.min(low - 2 - y, ((y - top) * ny - Math.abs(x + 0.5 - cx) * nx) / nl + 4, y - top - 4));
}

// ------------------------------------------------------------------------------------------------ neones

/** Tubo doblado de cada letra: ancho y trazado en una caja de 14 de alto. */
const TUBES: Record<string, readonly [number, string]> = {
  A: [10, "M0 14L5 0L10 14M2 9L8 9"], C: [10, "M10 3C9 1 7.5 0 5.5 0C2 0 0 3 0 7C0 11 2 14 5.5 14C7.5 14 9 13 10 11"],
  D: [10, "M0 0L0 14L4 14C8 14 10 11 10 7C10 3 8 0 4 0Z"], E: [9, "M9 0L0 0L0 14L9 14M0 7L7 7"],
  G: [10, "M10 3C9 1 7.5 0 5.5 0C2 0 0 3 0 7C0 11 2 14 5.5 14C8 14 10 13 10 11L10 8L6 8"], H: [10, "M0 0L0 14M10 0L10 14M0 7L10 7"],
  I: [1, "M.5 0L.5 14"], K: [10, "M0 0L0 14M9 0L0 8M3 5.6L10 14"], M: [11, "M0 14L0 0L5.5 8L11 0L11 14"], N: [10, "M0 14L0 0L10 14L10 0"],
  O: [10, "M5 0C1.5 0 0 3 0 7C0 11 1.5 14 5 14C8.5 14 10 11 10 7C10 3 8.5 0 5 0Z"], P: [10, "M0 14L0 0L5 0C8.5 0 10 1.5 10 4C10 6.5 8.5 8 5 8L0 8"],
  R: [10, "M0 14L0 0L5 0C8.5 0 10 1.5 10 4C10 6.5 8.5 8 5 8L0 8M5 8L10 14"], S: [10, "M9.5 2.5C8.5 .8 7 0 5 0C2 0 .3 1.5 .3 3.6C.3 8.5 10 5.5 10 10.4C10 12.5 8 14 5 14C2.5 14 1 13 0 11.3"],
  T: [10, "M0 0L10 0M5 0L5 14"], U: [10, "M0 0L0 9C0 12.5 2 14 5 14C8 14 10 12.5 10 9L10 0"], V: [10, "M0 0L5 14L10 0"], W: [13, "M0 0L3 14L6.5 4L10 14L13 0"],
  Y: [10, "M0 0L5 7L10 0M5 7L5 14"], "1": [4, "M0 3L4 0L4 14"], "?": [9, "M0 3C.5 1 2.5 0 4.5 0C7.5 0 9 1.5 9 3.8C9 7 4.5 7 4.5 10M4.5 13.6L4.5 14"], "-": [6, "M0 7L6 7"],
};

/** Rotulo de neon: tubos con el nucleo casi blanco. En algunos ya hay una letra muerta. */
export function neonMark(text: string, color: string, seed: number): THREE.CanvasTexture {
  const W = 512, H = 160, { c, ctx } = makeCanvas(W, H), chars = Array.from(text), gap = 4.4, wide = (ch: string) => (TUBES[ch]?.[0] ?? 5);
  const units = chars.reduce((n, ch) => n + wide(ch) + gap, -gap), k = Math.min((W - 84) / units, 6), dead = hash2(1, 9, seed) < 0.6 ? Math.floor(hash2(2, 9, seed) * chars.length) : -1;
  ctx.lineCap = ctx.lineJoin = "round";
  const word = (pass: (path: Path2D, off: boolean) => void) => {
    let x = (W - units * k) / 2;
    chars.forEach((ch, n) => {
      const t = TUBES[ch];
      if (t) { ctx.save(); ctx.translate(x, H / 2 - 7 * k); ctx.scale(k, k); pass(new Path2D(t[1]), n === dead); ctx.restore(); }
      x += (wide(ch) + gap) * k;
    });
  };
  const stroke = (path: Path2D, style: string, w: number, blur = 0) => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.shadowColor = color; ctx.shadowBlur = blur; ctx.stroke(path); };
  word((path, off) => { if (off) stroke(path, `${color}2e`, 0.9); else { stroke(path, color, 1.35, 34); stroke(path, color, 1.35, 14); } });
  word((path, off) => { if (!off) stroke(path, "#ffffffe0", 0.55); });
  return toTexture(c, true, false);
}
