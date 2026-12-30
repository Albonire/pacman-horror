// Telas de los fantasmas. Cada uno lleva la suya: terciopelo empapado (Blinky), encaje enmohecido (Pinky), el sudario de un
// ahogado (Inky) y saco remendado (Clyde). La altura viaja en el alfa y un cero es un agujero: la malla lo recorta.

import * as THREE from "three";
import { fbmField, hash2, smoothstep, valueNoise } from "./noise";
import { blendPx, makeCanvas, shadePx, Surface, toTexture, type Rgb, type TexSet } from "./texkit";
import type { FaceKind } from "./faces";

/** Pliegue de la tela en el angulo `phi`: 1 en la cresta, -1 en el valle. La malla y la textura usan el mismo. */
export function foldAt(waves: number, phi: number): number {
  const p = foldPhase(waves, phi);
  return 0.72 * Math.cos(waves * p) + 0.28 * Math.cos(2 * waves * p + 1.3 + Math.sin(phi * 3));
}
/** Angulo con los pliegues repartidos a mano alzada: ninguno mide lo mismo que el de al lado. */
export function foldPhase(waves: number, phi: number): number { return phi + 0.13 * Math.sin(2 * phi + waves) + 0.05 * Math.sin(5 * phi + waves * 2); }

const N = 512, TAU = Math.PI * 2;
/** El frente de la cara cae en u = 0.25; la cara acaba hacia v = 0.32 y el bajo esta en v = 1. */
const FRONT = 0.25;

/** Trazos que no salen de un ruido: chorretones (rojo), hilo (verde) y costuras (azul). */
function marks(kind: FaceKind): Uint8ClampedArray {
  const { ctx } = makeCanvas(N, N), r = (a: number, b: number) => hash2(a, b, 300 + kind);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, N, N);
  ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
  const drip = (u: number, v: number, len: number, w: number, k: number) => {
    const x = u * N, y = v * N, l = len * N, g = ctx.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, `rgba(255,0,0,${0.15 * k})`); g.addColorStop(0.25, `rgba(255,0,0,${0.85 * k})`); g.addColorStop(1, `rgba(255,0,0,${k})`);
    ctx.strokeStyle = g; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + (r(u * 999, 1) - 0.5) * 9, y + l * 0.35, x + (r(u * 999, 2) - 0.5) * 9, y + l * 0.7, x + (r(u * 999, 3) - 0.5) * 6, y + l); ctx.stroke();
    ctx.fillStyle = `rgba(255,0,0,${k})`; ctx.beginPath(); ctx.ellipse(x + (r(u * 999, 3) - 0.5) * 6, y + l, w * 0.75, w * 1.3, 0, 0, TAU); ctx.fill();
  };
  /** Costura a grandes puntadas por un camino. */
  const sew = (pts: readonly (readonly [number, number])[], step: number, size: number) => {
    ctx.strokeStyle = "rgb(0,0,255)"; ctx.lineWidth = 2.4;
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * N, y * N) : ctx.moveTo(x * N, y * N))); ctx.stroke();
    ctx.strokeStyle = "rgb(0,255,0)"; ctx.lineWidth = 2;
    for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1][0] * N, ay = pts[i - 1][1] * N, dx = pts[i][0] * N - ax, dy = pts[i][1] * N - ay, l = Math.hypot(dx, dy), n = Math.max(1, Math.round(l / step));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, s = size * (0.75 + r(i * 40 + k, 5) * 0.5), a = Math.atan2(dy, dx) + Math.PI / 2 + (r(i * 40 + k, 6) - 0.5) * 0.7, x = ax + dx * t, y = ay + dy * t;
        ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * s, y - Math.sin(a) * s); ctx.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); ctx.stroke();
      }
    }
  };
  if (kind === 0) {
    for (let k = 0; k < 17; k++) drip(FRONT + (r(k, 1) - 0.5) * 0.3, 0.3 + r(k, 2) * 0.1, 0.1 + r(k, 3) ** 2 * 0.5, 2 + r(k, 4) * 4, 0.95);
    sew([[0.145, 0.47], [0.2, 0.53], [0.27, 0.565], [0.365, 0.655]], 17, 8);
    sew([[0.75, 0.4], [0.745, 0.7], [0.755, 0.93]], 24, 7);
  } else if (kind === 1) {
    // rimel corrido desde los dos ojos
    for (const e of [-0.052, 0.052]) for (let k = 0; k < 4; k++) drip(FRONT + e + (k - 1.5) * 0.009, 0.3, 0.1 + r(k, e * 99 + 9) * 0.32, 1.6 + r(k, 8) * 2, 0.75);
    for (const u of [0.1, 0.4, 0.6, 0.9]) sew([[u, 0.4], [u + 0.004, 0.68], [u, 0.9]], 30, 3);
  } else if (kind === 2) {
    for (let k = 0; k < 26; k++) drip(r(k, 1), 0.34 + r(k, 2) * 0.35, 0.08 + r(k, 3) * 0.3, 1.5 + r(k, 4) * 2.5, 0.5);
  } else {
    // remiendos de otra tela, cosidos deprisa
    for (const [x, y, w, h, a] of [[0.17, 0.52, 0.1, 0.13, 0.12], [0.34, 0.69, 0.12, 0.12, -0.16], [0.6, 0.48, 0.13, 0.14, 0.1], [0.82, 0.66, 0.11, 0.15, -0.08], [0.25, 0.86, 0.09, 0.08, 0.2]]) {
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([i, j]) => [x + (Math.cos(a) * i * w - Math.sin(a) * j * h) / 2, y + (Math.sin(a) * i * w + Math.cos(a) * j * h) / 2] as const);
      ctx.fillStyle = "rgba(0,0,110,1)"; ctx.beginPath(); for (const [px, py] of q) ctx.lineTo(px * N, py * N); ctx.fill();
      sew(q, 13, 6);
    }
    sew([[0.505, 0.4], [0.5, 0.66], [0.51, 0.94]], 20, 8);
    for (let k = 0; k < 6; k++) drip(FRONT + (r(k, 1) - 0.5) * 0.16, 0.31, 0.05 + r(k, 3) * 0.2, 2 + r(k, 4) * 3, 0.7);
  }
  return ctx.getImageData(0, 0, N, N).data;
}

/** Humedad o mugre de cada tela: color, y el de lo que le chorrea desde la cara. */
const DIRT: Record<FaceKind, { soak: Rgb; drip: Rgb; wet: number; gloss: number }> = {
  0: { soak: [24, 2, 3], drip: [40, 1, 2], wet: 0.85, gloss: 0.3 },
  1: { soak: [84, 74, 48], drip: [16, 12, 16], wet: 0.6, gloss: 0.6 },
  2: { soak: [16, 38, 24], drip: [150, 196, 186], wet: 0.8, gloss: 0.22 },
  3: { soak: [34, 20, 10], drip: [48, 8, 5], wet: 0.7, gloss: 0.75 },
};

export function buildCloth(kind: FaceKind, body: Rgb, waves: number): TexSet {
  const S = new Surface(N, N, body, 0.55, 0.82), M = marks(kind), { soak, drip, wet, gloss } = DIRT[kind];
  const stain = fbmField(N, N, 5, 5, 6, 40 + kind), grime = fbmField(N, N, 22, 18, 4, 50 + kind), rip = fbmField(N, N, 9, 13, 5, 60 + kind), crease = fbmField(N, N, 14, 5, 4, 70 + kind);
  const fold = new Float32Array(N), fray = new Float32Array(N), tide = new Float32Array(N);
  for (let x = 0; x < N; x++) {
    const u = x / N;
    fold[x] = 0.5 + 0.5 * foldAt(waves, u * TAU);
    // el bajo se deshilacha en tiras de largo desigual
    fray[x] = 1 - (kind === 3 ? 0.07 : kind === 1 ? 0.03 : 0.15) * (0.55 * valueNoise(u, 0, 34, 1, 80 + kind) + 0.45 * valueNoise(u, 0, 128, 1, 81 + kind));
    tide[x] = (valueNoise(u, 0, 7, 1, 82 + kind) - 0.5) * 0.12;
  }
  S.pass((i, x, y, d, hg, rg) => {
    const u = x / N, v = y / N, o = i * 4, low = smoothstep(0.36, 0.95, v), g = grime[i] - 0.5;
    const hole = rip[i] + (v > 0.5 ? smoothstep(0.5, 1, v) * 0.09 : -0.2) - (kind === 1 ? 0.05 : kind === 3 ? 0.03 : 0);
    // encaje: la franja del bajo es una red con ondas y ojales
    const lace = kind === 1 && v > 0.8, lu = (u * 32) % 1 - 0.5, lv = ((v - 0.8) * 26) % 1 - 0.5, eye = Math.hypot(lu, lv), cusp = 0.965 + 0.03 * Math.abs(Math.sin(u * Math.PI * 32));
    if (hole > 0.755 || v > fray[x] || (lace && ((eye > 0.2 && eye < 0.33 && Math.abs(Math.sin(Math.atan2(lv, lu) * 3)) > 0.35) || v > cusp))) { hg[i] = 0; shadePx(d, i, 0.3); return; }
    // trama: basta en el saco, fina en lo demas
    const warp = kind === 3 ? ((x >> 1) + (y >> 1)) & 1 ? 1 : -1 : hash2(x, y >> 4, 7) - 0.5, cr = 1 - Math.abs(2 * crease[i] - 1);
    shadePx(d, i, 0.92 + g * 0.5 + warp * (kind === 3 ? 0.1 : 0.07) + smoothstep(0.8, 1, cr) * 0.1);
    hg[i] += g * 0.16 + warp * (kind === 3 ? 0.07 : 0.025) + smoothstep(0.72, 1, cr) * 0.14 * (0.4 + low);
    // el fondo del pliegue apenas recibe luz
    shadePx(d, i, 1 - low * 0.62 * (1 - fold[x]) ** 1.4);
    if (kind === 1) {
      // bordado: ramas verticales en relieve
      const b = Math.abs(((u * 8 + Math.sin(v * 24 + Math.floor(u * 8) * 2) * 0.09) % 1) - 0.5), leaf = Math.hypot((((u * 8) % 1) - 0.5 - 0.13 * (Math.floor(v * 16) % 2 ? 1 : -1)) * 1.5, ((v * 16) % 1) - 0.5);
      const e = v > 0.36 && v < 0.8 ? Math.max(smoothstep(0.03, 0.012, b), smoothstep(0.24, 0.2, leaf)) : 0;
      hg[i] += e * 0.12; shadePx(d, i, 1 + e * 0.12);
    }
    if (kind === 2) for (const t of [0.52, 0.66, 0.79]) { const q = Math.abs(v - t - tide[x]); blendPx(d, i, 164, 186, 160, smoothstep(0.012, 0.0, q) * 0.4); }
    // empapada de abajo arriba, con el borde comido por el ruido
    const wetK = smoothstep(-0.05, 0.18, v - 0.86 + (stain[i] - 0.5) * 0.9 + tide[x]) * wet, spot = smoothstep(0.6, 0.72, stain[i]) * 0.55;
    blendPx(d, i, soak[0], soak[1], soak[2], Math.max(wetK, spot));
    const run = (M[o] / 255) * (0.75 + g);
    blendPx(d, i, drip[0], drip[1], drip[2], Math.min(1, run));
    hg[i] += run * 0.06;
    // costuras: la tela se frunce hacia el hilo
    const seam = M[o + 2] / 255, thread = M[o + 1] / 255;
    if (kind === 3 && seam > 0.3 && seam < 0.6) { blendPx(d, i, 96, 92, 74, 0.55); shadePx(d, i, 0.86 + warp * 0.05); hg[i] += 0.07; }
    if (seam > 0.6) { shadePx(d, i, 0.45); hg[i] -= 0.16; }
    if (thread > 0.4) { blendPx(d, i, kind === 1 ? 196 : 26, kind === 1 ? 170 : 21, kind === 1 ? 160 : 17, 0.9); hg[i] += 0.2; }
    // borde de los rotos: hilos sueltos y mugre
    const lip = smoothstep(0.7, 0.755, hole);
    shadePx(d, i, 1 - lip * 0.55); hg[i] += lip * 0.12;
    hg[i] = Math.max(0.22, hg[i]);
    rg[i] = 0.82 + g * 0.2 - Math.max(wetK, run) * (0.82 - gloss);
  });
  const t = S.build(2.2, { cavity: 0.75 });
  t.map.wrapT = THREE.ClampToEdgeWrapping; // el bajo no debe mezclarse con la coronilla
  return t;
}

/** Velo de Pinky: tul con flores bordadas. El alfa es la tela. */
export function laceTexture(): THREE.Texture {
  const n = 256, { c, ctx } = makeCanvas(n, n);
  ctx.strokeStyle = "rgba(226,206,206,0.42)"; ctx.lineWidth = 1;
  for (let k = -n; k < n * 2; k += 12) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + n, n); ctx.moveTo(k + n, 0); ctx.lineTo(k, n); ctx.stroke(); }
  ctx.fillStyle = "rgba(232,212,206,0.9)"; ctx.strokeStyle = "rgba(232,212,206,0.9)"; ctx.lineWidth = 2;
  for (let k = 0; k < 8; k++) {
    const x = ((k % 4) + 0.5 + (k > 3 ? 0.5 : 0)) * 64 % n, y = k > 3 ? 190 : 62, r = 15 + (k % 3) * 4;
    for (let p = 0; p < 6; p++) { const a = (p / 6) * TAU + k; ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.44, r * 0.22, a, 0, TAU); ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(x, y + r); ctx.quadraticCurveTo(x + 22, y + 38, x + 6, y + 62); ctx.stroke();
  }
  return toTexture(c, true);
}
