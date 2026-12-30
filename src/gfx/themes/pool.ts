// Tema "Las Piscinas" (Poolrooms): azulejos brillantes con moho, cenefa de mosaico, suelo con causticas y techo humedo.

import { crackField, fbmField, hash2, smoothstep } from "../noise";
import { Surface, blendPx, shadePx, type Rgb, type TexSet } from "../texkit";
import { edgeDist, mortar, tileLoss } from "./common";

const CEMENT: Rgb = [122, 124, 114];
const MOSAIC: Rgb[] = [[44, 104, 136], [66, 146, 172], [30, 78, 112], [118, 178, 186], [58, 128, 142]];

export function poolWall(): TexSet {
  const W = 1024, H = 704, T = 64;
  const S = new Surface(W, H, [176, 214, 214], 0.55, 0.2);
  const stain = fbmField(W, H, 6, 4, 5, 111);
  const algae = fbmField(W, H, 12, 9, 5, 113);
  const grime = fbmField(W, H, 32, 22, 3, 117);
  const streak = fbmField(W, H, 90, 2, 3, 119);
  const cracks = crackField(W, H, 14, 10, 121, 0.62, 0.05);

  S.pass((i, x, y, d, hg, rg) => {
    const v = y / H, band = y >= T * 4 && y < T * 5, t = band ? 16 : T;
    const tx = Math.floor(x / t), ty = Math.floor(y / t), lx = x % t, ly = y % t;
    const edge = edgeDist(lx, ly, t), grout = edge < (band ? 0.9 : 1.5);
    const id = hash2(tx, ty, 7), shade = 0.92 + id * 0.13;
    if (grout) { d[i * 4] = 150; d[i * 4 + 1] = 164; d[i * 4 + 2] = 160; hg[i] = 0.26; rg[i] = 0.85; }
    else {
      const c = band ? MOSAIC[Math.floor(hash2(tx, ty, 3) * MOSAIC.length)] : [176, 214, 214];
      // esmalte abombado: un poco mas claro arriba, canto rebajado
      const k = shade * (1.035 - 0.07 * (ly / t));
      d[i * 4] = c[0] * k; d[i * 4 + 1] = c[1] * k; d[i * 4 + 2] = c[2] * k;
      hg[i] = 0.56 - (edge < 5 && !band ? (5 - edge) * 0.02 : 0) + (id - 0.5) * 0.03;
      rg[i] = 0.14 + id * 0.1;
      const cr = cracks[i];
      if (cr > 0) { shadePx(d, i, 1 - cr * 0.6); hg[i] -= cr * 0.24; }
      const h = hash2(tx, ty, 13);
      if (!band) {
        const loss = tileLoss(lx, ly, t, grime[i], h > 0.984, h < 0.07 ? 1 + Math.floor(h * 42) % 4 : 0);
        if (loss > 0) mortar(d, hg, rg, i, x, y, CEMENT, loss);
      }
    }

    // humedad y algas hacia abajo
    const al = smoothstep(0.48, 0.92, v) * smoothstep(0.52, 0.7, algae[i]);
    blendPx(d, i, 38, 86, 50, al * 0.7);
    rg[i] = rg[i] * (1 - al) + 0.35 * al;
    // marca de cal donde estuvo el agua
    const line = 0.8 + (stain[i] - 0.5) * 0.05;
    blendPx(d, i, 214, 222, 200, (smoothstep(line - 0.012, line, v) - smoothstep(line, line + 0.05, v)) * 0.4 * (0.4 + grime[i]));
    blendPx(d, i, 96, 112, 78, smoothstep(line, line + 0.06, v) * 0.36);
    // moho en las juntas
    if (grout) blendPx(d, i, 44, 66, 48, smoothstep(0.35, 0.95, v + (grime[i] - 0.5) * 0.5) * 0.75);
    // manchas, chorreones minerales bajo la cenefa y suciedad
    shadePx(d, i, 1 - smoothstep(0.55, 0.75, stain[i]) * 0.24);
    blendPx(d, i, 128, 104, 70, smoothstep(0.6, 0.76, streak[i]) * smoothstep(0.44, 0.47, v) * smoothstep(0.85, 0.5, v) * 0.5);
    shadePx(d, i, 1 - smoothstep(0.6, 0.72, streak[i]) * smoothstep(0.34, 0, v) * 0.35);
    shadePx(d, i, 1 - (grime[i] - 0.5) * 0.2);
    shadePx(d, i, 0.82 + 0.18 * smoothstep(0, 0.06, v));
  });
  return S.build(2.4, { cavity: 0.8, top: 0.9 });
}

export function poolFloor(): TexSet {
  const N = 1024, T = 64;
  const S = new Surface(N, N, [164, 204, 210], 0.5, 0.2);
  const caus = crackField(N, N, 11, 11, 131, 2, 0.26);
  const caus2 = crackField(N, N, 17, 17, 137, 2, 0.22);
  const algae = fbmField(N, N, 4, 4, 6, 141);
  const dirt = fbmField(N, N, 14, 14, 5, 143);
  const cracks = crackField(N, N, 8, 8, 145, 0.35, 0.03);
  S.pass((i, x, y, d, hg, rg) => {
    const tx = Math.floor(x / T), ty = Math.floor(y / T), lx = x % T, ly = y % T;
    const grout = edgeDist(lx, ly, T) < 1.6, h = hash2(tx, ty, 19);
    const shade = 0.88 + hash2(tx, ty, 17) * 0.16;
    d[i * 4] = (grout ? 122 : 164) * shade; d[i * 4 + 1] = (grout ? 146 : 204) * shade; d[i * 4 + 2] = (grout ? 146 : 210) * shade;
    hg[i] = grout ? 0.26 : 0.55 + (h - 0.5) * 0.04;
    rg[i] = grout ? 0.8 : 0.18;
    if (!grout) {
      const cr = cracks[i];
      if (cr > 0) { shadePx(d, i, 1 - cr * 0.55); hg[i] -= cr * 0.2; }
      const loss = tileLoss(lx, ly, T, dirt[i], h > 0.982, h < 0.05 ? 1 + (Math.floor(h * 80) % 4) : 0);
      if (loss > 0) mortar(d, hg, rg, i, x, y, CEMENT, loss);
    }
    // causticas: red de luz deformada, con nudos mas vivos donde se cruzan dos
    const c = caus[i] * 0.55 + caus2[i] * 0.3 + caus[i] * caus2[i] * 0.5;
    blendPx(d, i, 206, 250, 246, Math.min(1, c) * 0.34);
    // algas y suciedad
    blendPx(d, i, 40, 96, 60, smoothstep(0.55, 0.72, algae[i]) * 0.62);
    shadePx(d, i, 1 - (dirt[i] - 0.5) * 0.4);
  });
  return S.build(1.8, { cavity: 0.7 });
}

export function poolCeiling(): TexSet {
  const N = 512, T = 128;
  const S = new Surface(N, N, [204, 214, 212], 0.5, 0.5);
  const stain = fbmField(N, N, 4, 4, 5, 151);
  const mold = fbmField(N, N, 12, 12, 4, 153);
  S.pass((i, x, y, d, hg, rg) => {
    const edge = edgeDist(x % T, y % T, T), frame = edge < 4;
    if (frame) { d[i * 4] = 150; d[i * 4 + 1] = 160; d[i * 4 + 2] = 160; rg[i] = 0.4; }
    const n = (hash2(x, y, 23) - 0.5) * 12;
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
    const s = stain[i], ring = smoothstep(0.54, 0.575, s) - smoothstep(0.575, 0.62, s);
    blendPx(d, i, 150, 140, 90, smoothstep(0.56, 0.7, s) * 0.42 + ring * 0.4);
    blendPx(d, i, 52, 84, 60, smoothstep(0.62, 0.78, mold[i]) * 0.66);
    hg[i] = frame ? 0.72 : 0.5 + (hash2(x, y, 29) - 0.5) * 0.05 - (edge < 8 ? 0.1 : 0);
    // gotas de condensacion
    if (hash2(x >> 2, y >> 2, 31) > 0.992) { blendPx(d, i, 250, 255, 255, 0.7); rg[i] = 0.05; }
  });
  return S.build(1.6, { cavity: 0.8 });
}
