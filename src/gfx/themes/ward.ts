// Tema "El Sanatorio": azulejo hospitalario verde, linoleo en damero y techo sucio con tubos.

import { crackField, fbmField, hash2, smoothstep } from "../noise";
import { Surface, blendPx, shadePx, type Rgb, type TexSet } from "../texkit";
import { edgeDist, mortar, tileLoss } from "./common";

const CEMENT: Rgb = [116, 108, 94];

export function wardWall(): TexSet {
  const W = 1024, H = 704, T = 32;
  const S = new Surface(W, H, [206, 206, 180], 0.5, 0.75);
  const stain = fbmField(W, H, 6, 5, 5, 411);
  const peel = fbmField(W, H, 11, 9, 6, 413);
  const damp = fbmField(W, H, 10, 7, 4, 415);
  const grime = fbmField(W, H, 36, 26, 3, 417);
  const streak = fbmField(W, H, 84, 2, 3, 421);
  const cracks = crackField(W, H, 14, 10, 419, 0.6, 0.04);
  const split = 416; // tope de azulejo, en junta

  S.pass((i, x, y, d, hg, rg) => {
    const v = y / H, cr = cracks[i];
    if (y > split) {
      // azulejo verde palido
      const tx = Math.floor(x / T), ty = Math.floor((y - split) / T), lx = x % T, ly = (y - split) % T;
      const grout = edgeDist(lx, ly, T) < 1.1, id = hash2(tx, ty, 5), sh = (0.9 + id * 0.14) * (1.03 - 0.06 * (ly / T));
      d[i * 4] = (grout ? 140 : 150) * sh; d[i * 4 + 1] = (grout ? 150 : 196) * sh; d[i * 4 + 2] = (grout ? 134 : 172) * sh;
      hg[i] = grout ? 0.28 : 0.55 + (id - 0.5) * 0.03; rg[i] = grout ? 0.85 : 0.2;
      if (!grout) {
        if (cr > 0) { shadePx(d, i, 1 - cr * 0.55); hg[i] -= cr * 0.22; }
        const h = hash2(tx, ty, 9);
        const loss = tileLoss(lx, ly, T, grime[i], h > 0.982, h < 0.06 ? 1 + (Math.floor(h * 66) % 4) : 0);
        if (loss > 0) mortar(d, hg, rg, i, x, y, CEMENT, loss);
      } else blendPx(d, i, 58, 60, 44, smoothstep(0.6, 1, v) * 0.6);
    } else {
      // pintura crema que salta en escamas: primero la capa verde vieja, luego el yeso
      const n = (hash2(x, y, 3) - 0.5) * 8;
      d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
      const p = peel[i] + cr * 0.02, old = smoothstep(0.585, 0.6, p), bare = smoothstep(0.655, 0.67, p);
      const g = 0.9 + hash2(x >> 1, y >> 1, 9) * 0.2;
      blendPx(d, i, 126 * g, 142 * g, 118 * g, old);
      blendPx(d, i, 148 * g, 138 * g, 118 * g, bare);
      hg[i] -= old * 0.09 + bare * 0.09;
      rg[i] += old * 0.15;
      if (cr > 0) { shadePx(d, i, 1 - cr * 0.55); hg[i] -= cr * 0.16; }
      const s = stain[i], ring = smoothstep(0.55, 0.575, s) - smoothstep(0.575, 0.62, s);
      blendPx(d, i, 116, 88, 40, smoothstep(0.54, 0.72, s) * 0.34 + ring * 0.3);
    }
    // liston esmaltado con canto
    const rail = Math.abs(y - split);
    if (rail < 8) { const k = y < split - 5 ? 1.25 : y > split + 5 ? 0.6 : 1; d[i * 4] = 78 * k; d[i * 4 + 1] = 90 * k; d[i * 4 + 2] = 72 * k; hg[i] = 0.84; rg[i] = 0.35; }
    // humedad, chorreones y mugre
    shadePx(d, i, 1 - smoothstep(0.55, 0.74, damp[i]) * smoothstep(0.25, 1, v) * 0.42);
    blendPx(d, i, 74, 60, 36, smoothstep(0.6, 0.74, streak[i]) * smoothstep(0.55, 0, v) * 0.5);
    shadePx(d, i, 1 - (grime[i] - 0.5) * 0.24);
    // zocalo oscuro con su canto
    if (y > H - 26) { shadePx(d, i, y < H - 22 ? 0.95 : 0.5); hg[i] = 0.66; }
    shadePx(d, i, 0.8 + 0.2 * smoothstep(0, 0.06, v));
  });
  return S.build(2.0, { cavity: 0.8, top: 0.8 });
}

export function wardFloor(): TexSet {
  const N = 1024, T = 128;
  const S = new Surface(N, N, [180, 186, 168], 0.5, 0.4);
  const worn = fbmField(N, N, 4, 4, 6, 431);
  const dirt = fbmField(N, N, 12, 12, 5, 433);
  const scuff = fbmField(N, N, 6, 90, 3, 435);
  const cracks = crackField(N, N, 10, 10, 437, 0.5, 0.035);
  S.pass((i, x, y, d, hg, rg) => {
    const tx = Math.floor(x / T), ty = Math.floor(y / T), lx = x % T, ly = y % T, h = hash2(tx, ty, 11);
    const dark = (tx + ty) % 2 === 0, sh = 0.92 + hash2(tx, ty, 3) * 0.12;
    // jaspeado del linoleo
    const m = (hash2(x >> 1, y >> 2, 21) - 0.5) * 16;
    d[i * 4] = (dark ? 84 : 184) * sh + m; d[i * 4 + 1] = (dark ? 104 : 192) * sh + m; d[i * 4 + 2] = (dark ? 88 : 170) * sh + m;
    const edge = edgeDist(lx, ly, T);
    hg[i] = edge < 1.2 ? 0.32 : 0.54 - (h > 0.86 && edge < 9 ? -0.05 * (1 - edge / 9) : 0);
    rg[i] = 0.3 + (hash2(x, y, 5) - 0.5) * 0.1;
    // losetas levantadas o que faltan: pegamento viejo y cemento
    const loss = tileLoss(lx, ly, T, dirt[i], h < 0.03, h > 0.9 ? 1 + (Math.floor(h * 90) % 4) : 0);
    if (loss > 0) { mortar(d, hg, rg, i, x, y, [104, 88, 60], loss); }
    const cr = cracks[i] * (1 - loss);
    if (cr > 0) { shadePx(d, i, 1 - cr * 0.5); hg[i] -= cr * 0.14; }
    const w = smoothstep(0.55, 0.72, worn[i]);
    blendPx(d, i, 134, 128, 106, w * 0.5);
    rg[i] = rg[i] * (1 - w) + 0.7 * w;
    // rozaduras de ruedas y suciedad acumulada en las juntas
    shadePx(d, i, 1 - smoothstep(0.66, 0.78, scuff[i]) * 0.3);
    shadePx(d, i, 1 - (1 - smoothstep(0, 7, edge)) * 0.3 * dirt[i]);
    shadePx(d, i, 1 - (dirt[i] - 0.5) * 0.36);
    // sangre seca
    blendPx(d, i, 62, 14, 12, smoothstep(0.71, 0.78, dirt[i]) * 0.72);
  });
  return S.build(1.6, { cavity: 0.7 });
}

export function wardCeiling(): TexSet {
  const N = 512, T = 128;
  const S = new Surface(N, N, [190, 192, 176], 0.5, 0.8);
  const stain = fbmField(N, N, 4, 4, 5, 441);
  const mold = fbmField(N, N, 11, 11, 4, 443);
  const cracks = crackField(N, N, 7, 7, 445, 0.5, 0.05);
  S.pass((i, x, y, d, hg, rg) => {
    const edge = edgeDist(x % T, y % T, T), frame = edge < 3.5;
    if (frame) { d[i * 4] = 170; d[i * 4 + 1] = 170; d[i * 4 + 2] = 160; rg[i] = 0.5; }
    const n = (hash2(x, y, 7) - 0.5) * 12;
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
    const s = stain[i], ring = smoothstep(0.55, 0.58, s) - smoothstep(0.58, 0.62, s);
    blendPx(d, i, 130, 100, 40, smoothstep(0.56, 0.7, s) * 0.46 + ring * 0.4);
    blendPx(d, i, 44, 60, 44, smoothstep(0.62, 0.78, mold[i]) * 0.6);
    hg[i] = frame ? 0.72 : 0.5 + (hash2(x, y, 9) - 0.5) * 0.06 - (edge < 7 ? 0.1 : 0);
    if (!frame) { shadePx(d, i, 1 - cracks[i] * 0.4); hg[i] -= cracks[i] * 0.14; }
  });
  return S.build(1.6, { cavity: 0.8 });
}
