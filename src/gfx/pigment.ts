// Sangre, limo o pintura sobre un muro. Se pinta CUANTO pigmento hay en cada punto (0 = nada, 1 = cuajaron) y de ahi salen
// el color y la opacidad: una pelicula fina es parda y translucida; un borde o una gota, oscuros y opacos. El material de
// las marcas lee la opacidad como altura, asi que lo espeso ademas brilla y hace relieve.

import * as THREE from "three";
import { fbmField, hash2, mix, smoothstep } from "./noise";
import { dataTexture } from "./texkit";

export type P2 = readonly [number, number];
export type Bytes = readonly [number, number, number];

export interface PigmentPalette {
  /** Borde coagulado, casi negro. */
  crust: string;
  /** Cuerpo. */
  base: string;
  /** Lo mas fresco. */
  wet: string;
  /** Lo que absorbe el muro. */
  stain: string;
  rgb: [number, number, number];
  /** Cuanto tapa: la sangre deja ver el muro (3.1); la pintura y las algas, bastante menos. */
  cover?: number;
}

/** Paleta de cuatro tonos a partir de un color CSS (#rgb o #rrggbb). */
export function buildPigmentPalette(hex: string): PigmentPalette {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16), ok = Number.isFinite(n);
  const r = ok ? (n >> 16) & 255 : 125, g = ok ? (n >> 8) & 255 : 11, b = ok ? n & 255 : 14;
  const clamp8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const crust = [clamp8(r * 0.42), clamp8(g * 0.32), clamp8(b * 0.32)];
  return {
    crust: `rgb(${crust})`,
    base: `rgb(${r},${g},${b})`,
    wet: `rgb(${clamp8(r * 1.32 + 12)},${clamp8(g * 0.85 + 2)},${clamp8(b * 0.85 + 2)})`,
    stain: `rgba(${crust},0.26)`,
    rgb: [r, g, b],
  };
}

const bytes = (css: string): Bytes => css.match(/\d+/g)!.slice(0, 3).map(Number) as unknown as Bytes;

/** Ruidos teselables que comparten todas las marcas, sea cual sea su tamano: cada uno se calcula una sola vez. */
const tiles = new Map<string, Float32Array>();
export function noiseTile(...a: Parameters<typeof fbmField>): Float32Array {
  const key = a.join();
  let f = tiles.get(key);
  if (!f) tiles.set(key, (f = fbmField(...a)));
  return f;
}

/** Curva que pasa por todos los puntos (Catmull-Rom), con una muestra cada `step` pixeles aproximadamente. */
export function trace(pts: readonly P2[], step = 0.7): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.ceil((Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 1.08) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export interface SwipeOptions {
  seed: number;
  /** Cuanto pigmento lleva el dedo. */
  load?: number;
  /** Lo seco que llega al final: 0 = mojado, 1 = casi nada. */
  dry?: number;
  /** Temblor lateral, en anchos. */
  shake?: number;
}

export class Pigment {
  readonly t: Float32Array;
  /** Trazo en curso: dentro de el manda el maximo; al cerrarlo se acumula sobre lo que ya habia. */
  private readonly wip: Float32Array;
  private x0 = 1e9; private x1 = -1; private y0 = 1e9; private y1 = -1;

  constructor(readonly w: number, readonly h: number) { this.t = new Float32Array(w * h); this.wip = new Float32Array(w * h); }

  private put(x: number, y: number, a: number): void {
    const ix = Math.round(x), iy = Math.round(y);
    if (a <= 0 || ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const i = iy * this.w + ix;
    if (a > this.wip[i]) this.wip[i] = a;
    if (ix < this.x0) this.x0 = ix; if (ix > this.x1) this.x1 = ix;
    if (iy < this.y0) this.y0 = iy; if (iy > this.y1) this.y1 = iy;
  }

  private flush(): this {
    for (let y = this.y0; y <= this.y1; y++) for (let x = this.x0; x <= this.x1; x++) {
      const i = y * this.w + x, a = this.wip[i], b = this.t[i];
      if (a === 0) continue;
      this.t[i] = Math.min(1.3, Math.max(a, b) + 0.35 * Math.min(a, b));
      this.wip[i] = 0;
    }
    this.x0 = this.y0 = 1e9; this.x1 = this.y1 = -1;
    return this;
  }

  /** Suma otro pigmento del mismo tamano. */
  add(o: Pigment): this {
    for (let i = 0; i < this.t.length; i++) if (o.t[i] > 0) this.t[i] = Math.min(1.3, Math.max(this.t[i], o.t[i]) + 0.35 * Math.min(this.t[i], o.t[i]));
    return this;
  }

  /** Dedo mojado que se arrastra: empuja el pigmento hacia los lados, deja vetas y se queda seco por el camino. */
  swipe(path: readonly P2[], width: number, { seed, load = 0.8, dry = 0.5, shake = 0.1 }: SwipeOptions): this {
    const pts = trace(path), n = pts.length, rows = Math.max(3, Math.ceil(width / 0.7)), cells = Math.max(2, Math.ceil(n / 26));
    // cada cerda lleva su propia carga, que cambia despacio a lo largo del trazo
    const lane = new Float32Array((rows + 1) * (cells + 2));
    for (let j = 0; j <= rows; j++) for (let c = 0; c < cells + 2; c++) lane[j * (cells + 2) + c] = 0.55 * hash2(j >> 1, c, seed) + 0.45 * hash2(Math.floor(j / 6), c + 90, seed);
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 3)], b = pts[Math.min(n - 1, i + 3)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, s = i / (n - 1), d = i * 0.7, back = (n - 1 - i) * 0.7;
      const cp = s * cells, c = Math.floor(cp), f = smoothstep(0, 1, cp - c);
      const wob = (mix(hash2(c, 5, seed), hash2(c + 1, 5, seed), f) - 0.5) * shake * width;
      // la yema apoya redonda, y al levantarse se afina
      const r = width * 0.5, land = d < r ? Math.sqrt(1 - (1 - d / r) ** 2) : 1, lift = back < r * 1.6 ? 0.35 + 0.65 * Math.sqrt(back / (r * 1.6)) : 1;
      const hw = r * land * lift * (0.92 + 0.16 * hash2(c, 7, seed)), thirst = dry * Math.pow(s, 1.5), thumb = 0.3 * smoothstep(r * 1.5, 0, d);
      for (let j = 0; j <= rows; j++) {
        const u = (j / rows) * 2 - 1, au = Math.abs(u), q = j * (cells + 2) + c, v = mix(lane[q], lane[q + 1], f);
        const film = (0.42 + 0.5 * au * au * au) * (0.55 + 0.9 * v) + thumb;
        this.put(pts[i][0] + nx * (u * hw + wob), pts[i][1] + ny * (u * hw + wob), load * film * smoothstep(thirst - 0.16, thirst + 0.2, v) * smoothstep(1.02, 0.86, au));
      }
    }
    return this.flush();
  }

  /** Almohadilla apretada contra el muro (capsula de `a` a `b`): el pigmento escapa hacia el borde y quedan las crestas de la piel. */
  pad(a: P2, ra: number, b: P2, rb: number, load: number, ridges = 0): this {
    const R = Math.max(ra, rb) + 2, dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy || 1;
    for (let y = Math.floor(Math.min(a[1], b[1]) - R); y <= Math.max(a[1], b[1]) + R; y++) for (let x = Math.floor(Math.min(a[0], b[0]) - R); x <= Math.max(a[0], b[0]) + R; x++) {
      const k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / ll)), dist = Math.hypot(x - a[0] - dx * k, y - a[1] - dy * k), d = dist / mix(ra, rb, k);
      if (d > 1.05) continue;
      const skin = ridges ? 1 - ridges * (0.5 + 0.5 * Math.sin(dist * 1.9 + Math.sin(k * 5 + x * 0.05) * 1.4)) : 1;
      this.put(x, y, load * (0.6 + 0.42 * d * d * d) * skin * smoothstep(1.05, 0.9, d));
    }
    return this.flush();
  }

  dot(x: number, y: number, r: number, load = 1): this { return this.pad([x, y], r, [x, y + 0.01], r, load); }

  /** Quita pigmento a lo largo de una linea: pliegues de la palma, ojos vaciados. */
  wipe(path: readonly P2[], width: number, k: number): this {
    const r = width / 2, seen = new Uint8Array(this.w * this.h);
    for (const [px, py] of trace(path, 1)) for (let y = Math.floor(py - r); y <= py + r; y++) for (let x = Math.floor(px - r); x <= px + r; x++) {
      const i = y * this.w + x;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h || seen[i] || Math.hypot(x - px, y - py) > r) continue;
      seen[i] = 1; this.t[i] *= 1 - k;
    }
    return this;
  }

  /** Multiplica por `fn(x, y)`: la mano no apoya igual en todas partes. */
  shade(fn: (x: number, y: number) => number): this {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const i = y * this.w + x; if (this.t[i] > 0) this.t[i] *= fn(x, y); }
    return this;
  }

  /** Chorreon: cae serpenteando, adelgaza y acaba en una gota que no llego a soltarse. */
  drip(x: number, y: number, len: number, width: number, seed: number): this {
    const n = Math.max(4, Math.ceil(len / 0.8)), r = width * 0.5, bead = r * (1.1 + 0.4 * hash2(1, 3, seed));
    let cx = x, vx = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n, left = (n - i) * 0.8;
      vx = vx * 0.93 + (hash2(i >> 3, 1, seed) - 0.5) * 0.035; cx += vx;
      // embudo al salir de la mancha, hilo, y la gota al final
      const neck = r * (0.6 + 0.16 * hash2(i >> 4, 2, seed)) + r * 0.9 * smoothstep(0.12, 0, t), drop = left < bead ? Math.sqrt(Math.max(0, bead * bead - (bead - left) ** 2)) : bead * smoothstep(bead * 5, bead, left);
      const hw = Math.max(left < bead ? 0 : neck, drop), full = smoothstep(bead * 3.4, bead, left);
      for (let u = -hw; u <= hw; u += 0.6) { const k = u / (hw || 1); this.put(cx + u, y + i * 0.8, mix(0.5 + 0.36 * k * k, 0.92 - 0.22 * k * k, full) * smoothstep(1.05, 0.7, Math.abs(k))); }
    }
    return this.flush();
  }

  /** `n` chorreones que nacen donde ya hay pigmento, dentro de la caja dada. */
  drips(n: number, box: readonly [number, number, number, number], len: number, width: number, seed: number): this {
    for (let k = 0; k < n; k++) {
      const x = Math.round(mix(box[0], box[2], hash2(k, 11, seed)));
      let y = Math.min(this.h - 1, Math.round(box[3]));
      while (y > box[1] && this.t[y * this.w + x] < 0.5) y--;
      if (y <= box[1]) continue;
      const long = Math.min(this.h - y - 8, len * (0.18 + 0.82 * hash2(k, 12, seed) ** 1.6));
      if (long > 8) this.drip(x, y - 2, long, width * (0.6 + 0.6 * hash2(k, 13, seed)), seed + k * 7);
    }
    return this;
  }

  /** Salpicadura: muchas gotas finas y pocas gruesas, alargadas en la direccion en que salieron. */
  splash(cx: number, cy: number, rx: number, ry: number, n: number, size: number, seed: number): this {
    for (let k = 0; k < n; k++) {
      const ang = hash2(k, 21, seed) * Math.PI * 2, far = 0.35 + 0.75 * Math.sqrt(hash2(k, 22, seed)), r = 0.5 + size * hash2(k, 23, seed) ** 5, l = r * (1 + 1.6 * hash2(k, 24, seed));
      const x = cx + Math.cos(ang) * rx * far, y = cy + Math.sin(ang) * ry * far;
      this.pad([x, y], r, [x + Math.cos(ang) * l, y + Math.sin(ang) * l], r * 0.45, 0.95);
    }
    return this;
  }

  /** Bytes RGBA sin premultiplicar. `soak`: lo que absorbe el muro alrededor. */
  bytes(pal: PigmentPalette, soak = 0.2): Uint8Array {
    const { w, h, t } = this, cover = -(pal.cover ?? 3.1), out = new Uint8Array(w * h * 4);
    // el poro del muro, dos deformaciones suaves y el tono
    const grain = noiseTile(256, 256, 51, 51, 2, 911), warpX = noiseTile(256, 256, 10, 10, 3, 913), warpY = noiseTile(256, 256, 10, 10, 3, 915), tone = noiseTile(256, 256, 4, 4, 3, 917);
    const crust = bytes(pal.crust), base = bytes(pal.base), wet = bytes(pal.wet);
    const film: Bytes = [base[0] * 0.74 + 8, base[1] * 0.8 + 9, base[2] * 0.7 + 5];
    const halo = soft(t, w, h, 7);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = i * 4, n = ((y & 255) << 8) | (x & 255), g = grain[n];
      if (halo[i] < 0.0015) { out[o] = film[0]; out[o + 1] = film[1]; out[o + 2] = film[2]; continue; }
      // contorno organico: se lee el campo un poco desplazado
      const sx = Math.max(0, Math.min(w - 1.001, x + (warpX[n] - 0.5) * 7)), sy = Math.max(0, Math.min(h - 1.001, y + (warpY[n] - 0.5) * 7));
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy, q = iy * w + ix;
      let T = t[q] + (t[q + 1] - t[q]) * fx + (t[q + w] - t[q]) * fy + (t[q] - t[q + 1] - t[q + w] + t[q + w + 1]) * fx * fy;
      // el poro del muro se lo come primero donde hay poco
      T -= (g - 0.36) * 0.62 * smoothstep(0.62, 0.05, T) * (T > 0 ? 1 : 0);
      T = Math.max(0, T);
      const a = 1 - Math.exp(cover * T), s = halo[i] * soak * (0.5 + g), k1 = smoothstep(0.05, 0.4, T), k2 = smoothstep(0.34, 0.6, T) * smoothstep(0.86, 0.62, T) * 0.5, k3 = smoothstep(0.58, 1.1, T), lum = 0.84 + 0.32 * tone[n] + (g - 0.5) * 0.12;
      for (let c = 0; c < 3; c++) out[o + c] = Math.max(0, Math.min(255, mix(mix(mix(film[c], base[c], k1), wet[c], k2), crust[c], k3) * lum * mix(0.6, 1, smoothstep(0, 0.12, a - s))));
      out[o + 3] = Math.min(255, Math.max(a, s) * 255 + 0.5);
    }
    return out;
  }

  build(pal: PigmentPalette, soak?: number): THREE.DataTexture { return dataTexture(this.bytes(pal, soak), this.w, this.h); }
}

/** Desenfoque de caja en dos pasadas, sin envoltura. */
function soft(src: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = src;
  const sum = new Float32Array(w);
  for (let pass = 0; pass < 2; pass++) {
    const mid = new Float32Array(w * h), out = new Float32Array(w * h), k = 1 / (2 * r + 1);
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = 0; x < r; x++) s += a[o + x]; for (let x = 0; x < w; x++) { s += (x + r < w ? a[o + x + r] : 0) - (x - r - 1 >= 0 ? a[o + x - r - 1] : 0); mid[o + x] = s * k; } }
    // en vertical, por filas: recorrer columnas cuesta el triple
    sum.fill(0);
    for (let y = 0; y < r; y++) for (let x = 0; x < w; x++) sum[x] += mid[y * w + x];
    for (let y = 0; y < h; y++) {
      const o = y * w, add = (y + r) * w, sub = (y - r - 1) * w;
      if (y + r < h) for (let x = 0; x < w; x++) sum[x] += mid[add + x];
      if (sub >= 0) for (let x = 0; x < w; x++) sum[x] -= mid[sub + x];
      for (let x = 0; x < w; x++) out[o + x] = sum[x] * k;
    }
    a = out;
  }
  return a;
}
