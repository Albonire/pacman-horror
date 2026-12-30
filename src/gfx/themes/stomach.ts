// Tema "El Hambre": el laberinto es el interior de una criatura. Pliegues humedos, venas, grasa y bilis.

import { fbmField, hash2, mix, smoothstep, valueNoise, voronoiField } from "../noise";
import { Surface, blendPx, shadePx, type TexSet } from "../texkit";

function fleshPass(S: Surface, seed: number, opts: { bile: boolean; folds: number }): void {
  const { w: W, h: H } = S, fx = Math.round(W / 128), fy = Math.round(H / 128);
  const warp = fbmField(W, H, fx >> 1, fy >> 1 || 1, 4, seed);
  const mott = fbmField(W, H, fx * 2, fy * 2, 5, seed + 7);
  const vein = fbmField(W, H, fx, fy, 5, seed + 11);
  const fine = fbmField(W, H, fx * 3, fy * 3, 4, seed + 13);
  const bile = opts.bile ? fbmField(W, H, Math.max(2, fx >> 1), Math.max(2, fy >> 1), 5, seed + 23) : fine;
  const lobes = voronoiField(W, H, fx * 5, fy * 5, seed + 29);
  S.pass((i, x, y, d, hg, rg) => {
    const u = x / W, v = y / H, m = mott[i];
    // pliegues redondeados separados por surcos estrechos
    const f = Math.abs(Math.sin((u * opts.folds + warp[i] * 3.2 + Math.sin(v * Math.PI * 4) * 0.06) * Math.PI));
    const fold = Math.pow(f, 0.55), top = smoothstep(0.55, 1, fold);
    // del surco amoratado al lomo rosado
    d[i * 4] = mix(52, 142, fold) + (m - 0.5) * 50; d[i * 4 + 1] = mix(13, 54, fold) + (m - 0.5) * 26; d[i * 4 + 2] = mix(21, 56, fold) + (m - 0.5) * 24;
    blendPx(d, i, 182, 112, 104, smoothstep(0.56, 0.8, m) * top * 0.5);
    blendPx(d, i, 84, 32, 58, smoothstep(0.52, 0.34, m) * 0.5);
    // venas en relieve, gruesas y capilares
    const r1 = 1 - Math.abs(2 * vein[i] - 1), r2 = 1 - Math.abs(2 * fine[i] - 1);
    const v1 = smoothstep(0.93, 0.985, r1), v2 = smoothstep(0.965, 0.995, r2) * smoothstep(0.45, 0.6, warp[i]);
    blendPx(d, i, 66, 10, 34, v1 * 0.8);
    blendPx(d, i, 88, 12, 26, v2 * 0.55);
    // racimos de grasa: globulos con volumen, agrupados
    const lobe = 1 - smoothstep(0.12, 0.52, lobes.f1[i]), fat = lobe * smoothstep(0.55, 0.62, fine[i] * 0.4 + warp[i] * 0.6);
    blendPx(d, i, 150 + lobe * 34, 100 + lobe * 34, 66 + lobe * 22, fat * 0.62);
    hg[i] = 0.24 + fold * 0.4 + v1 * 0.13 + v2 * 0.05 + fat * 0.16 + (valueNoise(u, v, 96, 72, 3) - 0.5) * 0.05;
    rg[i] = 0.2 + (m - 0.5) * 0.2 + (1 - fold) * 0.15;
    // brillo humedo en los lomos
    if (hash2(x >> 1, y >> 1, seed) > 0.985) blendPx(d, i, 236, 196, 184, top * 0.35);
    // bilis amarillo-verdosa con borde oscuro
    if (opts.bile) {
      const b = smoothstep(0.56, 0.585, bile[i]), rim = b - smoothstep(0.585, 0.63, bile[i]), deep = smoothstep(0.58, 0.76, bile[i]);
      blendPx(d, i, mix(112, 62, deep) + m * 26, mix(112, 74, deep) + m * 26, 26, b * 0.9);
      shadePx(d, i, 1 - rim * 0.3);
      rg[i] = rg[i] * (1 - b) + 0.05 * b;
      hg[i] += (0.34 - hg[i]) * b * 0.92;
      // burbujas y espuma en la orilla
      const bub = lobes.id[i] > 0.8 - rim * 0.45 ? 1 - Math.abs(lobes.f1[i] - 0.2 - lobes.id[i] * 0.12) / 0.07 : 0;
      if (bub > 0) { blendPx(d, i, 168, 166, 84, bub * b * 0.3); hg[i] += bub * b * 0.12; }
    }
  });
}

export function stomachWall(): TexSet {
  const S = new Surface(1024, 704, [150, 46, 54], 0.5, 0.25);
  fleshPass(S, 511, { bile: false, folds: 14 });
  // las mismas venas brillan un poco (se pulsan en el motor)
  const em = S.emit, vein = fbmField(S.w, S.h, 8, 6, 5, 522);
  const img = em.getImageData(0, 0, S.w, S.h);
  for (let i = 0; i < S.w * S.h; i++) {
    const e = smoothstep(0.93, 0.985, 1 - Math.abs(2 * vein[i] - 1));
    img.data[i * 4] = e * 104; img.data[i * 4 + 1] = e * 10; img.data[i * 4 + 2] = e * 26; img.data[i * 4 + 3] = 255;
  }
  em.putImageData(img, 0, 0);
  return S.build(3.4, { cavity: 0.75, top: 0.7 });
}

export function stomachFloor(): TexSet {
  const S = new Surface(1024, 1024, [140, 44, 52], 0.5, 0.2);
  fleshPass(S, 611, { bile: true, folds: 9 });
  return S.build(2.8, { cavity: 0.75 });
}

export function stomachCeiling(): TexSet {
  const S = new Surface(512, 512, [120, 38, 48], 0.5, 0.22);
  fleshPass(S, 711, { bile: false, folds: 8 });
  return S.build(3.0, { cavity: 0.8 });
}
