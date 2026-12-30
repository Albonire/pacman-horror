// Piel de Pac-Man: amarillo sucio y cuarteado, mugre, quemaduras y salpicaduras junto a la boca.

import { crackField, fbmField, hash2, smoothstep, voronoiField } from "./noise";
import { Surface, blendPx, shadePx, type TexSet } from "./texkit";

export function pacmanSkin(): TexSet {
  const W = 512, H = 256;
  const S = new Surface(W, H, [255, 214, 10], 0.5, 0.35);
  const cracks = crackField(W, H, 12, 6, 5, 1.1, 0.055);
  const dirt = fbmField(W, H, 5, 3, 5, 9);
  const fine = fbmField(W, H, 60, 30, 2, 13);
  const crease = fbmField(W, H, 6, 26, 4, 15);
  const blood = fbmField(W, H, 9, 5, 4, 17);

  // salpicaduras de sangre: grandes manchas alrededor del frente (u ~ 0.25) y chorros
  S.color.save();
  S.color.fillStyle = "rgba(96,8,10,0.82)";
  for (let k = 0; k < 26; k++) {
    const cx = W * (0.14 + hash2(k, 1, 3) * 0.2), cy = H * (0.34 + hash2(k, 2, 3) * 0.4);
    const r = 2 + hash2(k, 3, 3) * 9;
    S.color.beginPath(); S.color.ellipse(cx, cy, r, r * (0.6 + hash2(k, 4, 3) * 0.9), hash2(k, 5, 3) * 3, 0, Math.PI * 2); S.color.fill();
    if (hash2(k, 6, 3) > 0.55) {
      S.color.fillRect(cx - 1.2, cy, 2.4, 14 + hash2(k, 7, 3) * 48);
    }
  }
  S.color.restore();

  S.pass((i, _x, y, d, hg, rg) => {
    const v = y / H;
    // sombreado base: ligeramente mas oscuro hacia los polos
    shadePx(d, i, 0.92 + 0.08 * Math.sin(v * Math.PI));
    // cuarteado, con la carne asomando en lo hondo, y arrugas finas
    const crack = cracks[i];
    blendPx(d, i, 92, 40, 10, crack * 0.6);
    hg[i] -= crack * 0.24;
    const wr = smoothstep(0.93, 1, 1 - Math.abs(2 * crease[i] - 1));
    shadePx(d, i, 1 - wr * 0.16);
    hg[i] -= wr * 0.07;
    // mugre
    const dr = smoothstep(0.45, 0.72, dirt[i]);
    blendPx(d, i, 120, 84, 10, dr * 0.35);
    rg[i] = 0.25 + dr * 0.5;
    // poro fino
    const f = (fine[i] - 0.5) * 0.9;
    hg[i] += f * 0.07;
    shadePx(d, i, 1 + f * 0.1);
    // quemaduras
    const bu = smoothstep(0.76, 0.82, blood[i]) * smoothstep(0.1, 0.35, v) * smoothstep(0.9, 0.6, v);
    blendPx(d, i, 32, 20, 8, bu * 0.7);
    // la sangre existente mejora la rugosidad (humeda)
    const o = i * 4;
    if (d[o] > 70 && d[o + 1] < 40) { rg[i] = 0.3; hg[i] += 0.08; }
  });
  return S.build(1.6, { cavity: 0.5 });
}

/** Encarnadura del interior de la boca: mucosa granulosa y humeda con capilares. */
export function mouthFlesh(): TexSet {
  const N = 512;
  const S = new Surface(N, N, [104, 24, 27], 0.5, 0.35);
  const mott = fbmField(N, N, 5, 5, 5, 25), vein = fbmField(N, N, 4, 4, 6, 27, 0.6), fine = fbmField(N, N, 11, 11, 5, 29, 0.6);
  const buds = voronoiField(N, N, 46, 46, 21);
  S.pass((i, x, y, d, hg, rg) => {
    const m = mott[i] - 0.5, bud = 1 - smoothstep(0.1, 0.62, buds.f1[i]);
    shadePx(d, i, 1 + m * 0.8 + (bud - 0.4) * 0.12);
    blendPx(d, i, 136, 66, 60, smoothstep(0.55, 0.78, mott[i]) * 0.36);
    // venas con grosor desigual, que se hunden y vuelven a salir
    const v1 = smoothstep(0.95, 0.99, 1 - Math.abs(2 * vein[i] - 1)) * smoothstep(0.38, 0.56, mott[i]);
    const v2 = smoothstep(0.965, 0.995, 1 - Math.abs(2 * fine[i] - 1)) * smoothstep(0.42, 0.6, vein[i]);
    blendPx(d, i, 54, 8, 28, v1 * 0.62);
    blendPx(d, i, 82, 10, 20, v2 * 0.4);
    hg[i] += m * 0.2 + bud * 0.1 + v1 * 0.12 + (hash2(x, y, 4) - 0.5) * 0.03;
    rg[i] = 0.24 + (1 - bud) * 0.12;
  });
  return S.build(2.0, { cavity: 0.55 });
}
