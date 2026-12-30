// Tema "El Subsuelo": bloques de hormigon pintados, herrumbre, chapa con remaches, tapas de acero y vigas.

import { crackField, fbmField, hash2, smoothstep } from "../noise";
import { Surface, blendPx, shadePx, type TexSet } from "../texkit";
import { edgeDist } from "./common";

export function boilerWall(): TexSet {
  const W = 1024, H = 704, BW = 64, BH = 32;
  const S = new Surface(W, H, [108, 124, 108], 0.5, 0.88);
  const rust = fbmField(W, H, 10, 8, 5, 311);
  const streak = fbmField(W, H, 88, 2, 3, 313);
  const peel = fbmField(W, H, 14, 10, 6, 317);
  const wet = fbmField(W, H, 12, 6, 4, 319);
  const chip = fbmField(W, H, 60, 42, 3, 323);
  const cracks = crackField(W, H, 12, 9, 321, 0.5, 0.05);
  const strapY = 176, strapH = 30, kerb = H - 46;

  S.pass((i, x, y, d, hg, rg) => {
    const v = y / H, row = Math.floor(y / BH), off = row % 2 ? BW / 2 : 0;
    const bx = Math.floor((x + off) / BW) % (W / BW), lx = (x + off) % BW, ly = y % BH;
    // cantos comidos: la junta no es una linea recta
    const edge = edgeDist(lx, ly, BW, BH) - (chip[i] - 0.5) * 5, mortar = 1 - smoothstep(1.2, 2.6, edge);
    const id = hash2(bx, row, 7), shade = 0.86 + id * 0.24;
    d[i * 4] = (108 + 14 * mortar) * shade; d[i * 4 + 1] = (124 + 4 * mortar) * shade; d[i * 4 + 2] = (108 + 8 * mortar) * shade;
    hg[i] = 0.54 + (id - 0.5) * 0.08 + (hash2(x, y, 3) - 0.5) * 0.05 - mortar * 0.28 + (chip[i] - 0.5) * 0.06;
    rg[i] = 0.72 + mortar * 0.23;

    // pintura descascarada: deja ver hormigon, y debajo el ladrillo
    const p = peel[i], pe = smoothstep(0.585, 0.6, p), brick = smoothstep(0.66, 0.675, p) * (1 - mortar);
    const g = 0.86 + hash2(x >> 1, y >> 1, 15) * 0.24;
    blendPx(d, i, 116 * g, 111 * g, 102 * g, pe * 0.92);
    blendPx(d, i, 122 * g, 64 * g, 46 * g, brick * 0.85);
    hg[i] -= pe * 0.07 + brick * 0.05;
    rg[i] = rg[i] * (1 - pe) + 0.97 * pe;
    const cr = cracks[i];
    if (cr > 0) { shadePx(d, i, 1 - cr * 0.65); hg[i] -= cr * 0.24; }

    // pletina de acero remachada, con el oxido que chorrea de cada remache
    const s = y - strapY, rx = ((x + 64) % 128) - 64, inStrap = s >= 0 && s < strapH;
    if (inStrap) {
      const k = 0.8 + chip[i] * 0.4, rim = s < 3 || s > strapH - 4 ? 0.72 : 1, dome = 1 - Math.hypot(rx, s - strapH / 2) / 7;
      d[i * 4] = 74 * k * rim; d[i * 4 + 1] = 72 * k * rim; d[i * 4 + 2] = 68 * k * rim;
      hg[i] = 0.74 + (dome > 0 ? Math.sqrt(dome) * 0.24 : 0); rg[i] = 0.5;
      blendPx(d, i, 128, 62, 28, smoothstep(0.44, 0.66, rust[i]) * 0.8);
    } else {
      const under = s >= strapH ? Math.exp(-(s - strapH) / 90) * Math.exp(-(rx * rx) / (40 + (s - strapH) * 0.5)) : 0;
      blendPx(d, i, 104, 50, 22, Math.min(1, under * (0.5 + chip[i])) * 0.8);
      if (s >= strapH && s < strapH + 10) shadePx(d, i, 0.55 + 0.045 * (s - strapH)); // sombra de la pletina
    }
    // oxido, chorreones y humedad
    blendPx(d, i, 142, 72, 32, smoothstep(0.55, 0.78, rust[i]) * (0.4 + 0.6 * smoothstep(0.2, 0.9, v)) * 0.55);
    blendPx(d, i, 104, 50, 24, smoothstep(0.6, 0.74, streak[i]) * smoothstep(0.85, 0.2, v) * 0.45);
    const we = smoothstep(0.56, 0.74, wet[i]) * smoothstep(0.3, 1, v);
    shadePx(d, i, 1 - we * 0.5);
    rg[i] = Math.min(rg[i], 0.78 - we * 0.5);

    // bordillo de hormigon con la pintura de peligro casi perdida. El galon es simetrico en cada celda
    if (y >= kerb) {
      const u = Math.abs((x % 512) - 256), stripe = (u + y) % 64 < 32, left = smoothstep(0.5, 0.56, peel[i] * 0.5 + chip[i] * 0.5);
      const c = stripe ? [158, 122, 26] : [26, 24, 22], k = 0.84 + chip[i] * 0.3;
      d[i * 4] = 78 * k; d[i * 4 + 1] = 74 * k; d[i * 4 + 2] = 68 * k;
      blendPx(d, i, c[0] * k, c[1] * k, c[2] * k, (1 - left) * 0.8);
      hg[i] = y < kerb + 4 ? 0.9 : 0.72 - left * 0.06 + (chip[i] - 0.5) * 0.08; rg[i] = 0.75;
      shadePx(d, i, (1 - smoothstep(0.5, 0.75, rust[i]) * 0.5) * (1 - smoothstep(kerb + 8, H, y) * 0.55));
    }
    shadePx(d, i, 0.78 + 0.22 * smoothstep(0, 0.07, v));
  });
  return S.build(2.4, { cavity: 0.85, top: 0.8 });
}

export function boilerFloor(): TexSet {
  const N = 1024, B = 256;
  const S = new Surface(N, N, [96, 94, 88], 0.5, 0.85);
  const oil = fbmField(N, N, 4, 4, 6, 331);
  const dirt = fbmField(N, N, 10, 10, 5, 333);
  const pits = fbmField(N, N, 72, 72, 2, 337);
  const cracks = crackField(N, N, 8, 8, 335, 0.7, 0.04);
  S.pass((i, x, y, d, hg, rg) => {
    const n = (hash2(x, y, 3) - 0.5) * 16 + (pits[i] - 0.5) * 34;
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
    hg[i] = 0.5 + (hash2(x, y, 4) - 0.5) * 0.08 + (pits[i] - 0.5) * 0.22;
    const bx = Math.floor(x / B), by = Math.floor(y / B), lx = x % B, ly = y % B, edge = edgeDist(lx, ly, B);
    if (hash2(bx, by, 41) < 0.3) {
      // tapa de acero estriado, atornillada en las esquinas y con el borde comido por el oxido
      const px = (lx + ly) % 24, py = (lx - ly + 4 * B) % 24, alt = (Math.floor((lx + ly) / 24) + Math.floor((lx - ly + 4 * B) / 24)) % 2;
      const bar = edge > 12 && (alt ? Math.abs(px - 12) < 2.4 && Math.abs(py - 12) < 9 : Math.abs(py - 12) < 2.4 && Math.abs(px - 12) < 9);
      const k = 0.84 + hash2(x >> 3, y >> 3, 7) * 0.12 + dirt[i] * 0.2;
      d[i * 4] = 74 * k; d[i * 4 + 1] = 78 * k; d[i * 4 + 2] = 80 * k;
      hg[i] = bar ? 0.8 : 0.52; rg[i] = bar ? 0.35 : 0.5;
      if (bar) shadePx(d, i, 1.18);
      const bolt = 1 - Math.hypot(Math.min(lx, B - 1 - lx) - 14, Math.min(ly, B - 1 - ly) - 14) / 7;
      if (bolt > 0) { hg[i] = 0.62 + Math.sqrt(bolt) * 0.3; shadePx(d, i, 0.8); }
      blendPx(d, i, 116, 58, 28, smoothstep(26, 2, edge + (dirt[i] - 0.5) * 40) * 0.75);
    } else {
      const cr = cracks[i];
      if (cr > 0) { shadePx(d, i, 1 - cr * 0.6); hg[i] -= cr * 0.2; }
    }
    // manchas de aceite oscuras y brillantes
    const o = smoothstep(0.56, 0.68, oil[i]);
    shadePx(d, i, 1 - o * 0.58);
    rg[i] = rg[i] * (1 - o) + 0.1 * o;
    blendPx(d, i, 128, 64, 28, smoothstep(0.64, 0.8, dirt[i]) * 0.45);
    // junta de dilatacion
    if (edge < 2.4) { shadePx(d, i, 0.5); hg[i] = 0.22; }
  });
  return S.build(2.2, { cavity: 0.85 });
}

export function boilerCeiling(): TexSet {
  const N = 512;
  const S = new Surface(N, N, [52, 50, 48], 0.5, 0.9);
  const soot = fbmField(N, N, 5, 5, 5, 341);
  const rust = fbmField(N, N, 9, 9, 4, 343);
  S.pass((i, x, y, d, hg, rg) => {
    const n = (hash2(x, y, 3) - 0.5) * 12;
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
    // vigas en I cada 128 px, con remaches en las alas
    const bx = x % 128, flange = bx < 26, web = bx > 9 && bx < 17;
    if (flange) {
      const rivet = 1 - Math.hypot((bx < 13 ? bx - 4 : bx - 21) * 1.4, (y % 32) - 16) / 4;
      d[i * 4] = 78; d[i * 4 + 1] = 72; d[i * 4 + 2] = 66;
      hg[i] = web ? 0.94 : 0.76 + (rivet > 0 ? rivet * 0.2 : 0); rg[i] = 0.55;
    } else hg[i] = 0.34 + (hash2(x, y, 5) - 0.5) * 0.1;
    const shade = bx >= 26 && bx < 44 ? 0.5 + (bx - 26) * 0.028 : 1;
    shadePx(d, i, shade * (1 - smoothstep(0.5, 0.75, soot[i]) * 0.5));
    blendPx(d, i, 128, 62, 28, smoothstep(0.58, 0.78, rust[i]) * (flange ? 0.75 : 0.35));
  });
  return S.build(2.2, { cavity: 0.9 });
}
