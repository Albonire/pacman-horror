// Ruido procedural teselable (periodico) para texturas sin costuras.

export function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function pmod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/** Ruido de valor periodico con `fx` x `fy` celdas por tesela. u, v en [0,1). */
export function valueNoise(u: number, v: number, fx: number, fy: number, seed: number): number {
  const x = u * fx, y = v * fy;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const tx = x - x0, ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const ix0 = pmod(x0, fx), ix1 = pmod(x0 + 1, fx), iy0 = pmod(y0, fy), iy1 = pmod(y0 + 1, fy);
  const a = hash2(ix0, iy0, seed), b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed), d = hash2(ix1, iy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** fBm teselable normalizado a [0,1] aprox. Devuelve un campo w*h. */
export function fbmField(
  w: number, h: number, fx: number, fy: number, octaves: number, seed: number, gain = 0.5,
): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) { total += amp; amp *= gain; }
  amp = 1;
  let cfx = fx, cfy = fy;
  const x0 = new Int32Array(w), x1 = new Int32Array(w), sx = new Float64Array(w);
  for (let o = 0; o < octaves; o++) {
    // la rejilla de valores se calcula una vez por octava: el bucle por pixel solo lee e interpola
    const s = seed + o * 101, grid = new Float64Array(cfx * cfy);
    for (let j = 0; j < cfy; j++) for (let i = 0; i < cfx; i++) grid[j * cfx + i] = hash2(i, j, s);
    for (let x = 0; x < w; x++) {
      const p = (x / w) * cfx, i = Math.floor(p), t = p - i;
      x0[x] = i % cfx; x1[x] = (i + 1) % cfx; sx[x] = t * t * (3 - 2 * t);
    }
    for (let y = 0; y < h; y++) {
      const p = (y / h) * cfy, j = Math.floor(p), t = p - j, sy = t * t * (3 - 2 * t);
      const r0 = (j % cfy) * cfx, r1 = ((j + 1) % cfy) * cfx, row = y * w;
      for (let x = 0; x < w; x++) {
        const a = grid[r0 + x0[x]], b2 = grid[r0 + x1[x]], c = grid[r1 + x0[x]], d = grid[r1 + x1[x]], k = sx[x];
        out[row + x] += amp * (a + (b2 - a) * k + (c - a) * sy + (a - b2 - c + d) * k * sy);
      }
    }
    amp *= gain;
    cfx *= 2; cfy *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export interface VoronoiField {
  f1: Float32Array; // distancia al punto mas cercano (normalizada por el tamano de celda)
  f2: Float32Array; // distancia al segundo mas cercano
  id: Float32Array; // id aleatorio [0,1) de la celda mas cercana
}

/** Ruido celular periodico con `cx` x `cy` celdas por tesela. */
export function voronoiField(w: number, h: number, cx: number, cy: number, seed: number, jitter = 0.9): VoronoiField {
  const f1 = new Float32Array(w * h), f2 = new Float32Array(w * h), id = new Float32Array(w * h);
  const px = new Float32Array(cx * cy), py = new Float32Array(cx * cy);
  for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    px[j * cx + i] = i + 0.5 + (hash2(i, j, seed) - 0.5) * jitter;
    py[j * cx + i] = j + 0.5 + (hash2(i, j, seed + 77) - 0.5) * jitter;
  }
  // por celdas: los nueve candidatos son los mismos para todos los pixeles de una celda
  const nx = new Float64Array(9), ny = new Float64Array(9), nid = new Float64Array(9);
  for (let gj = 0; gj < cy; gj++) for (let gi = 0; gi < cx; gi++) {
    let n = 0;
    for (let oj = -1; oj <= 1; oj++) for (let oi = -1; oi <= 1; oi++) {
      const k = pmod(gj + oj, cy) * cx + pmod(gi + oi, cx);
      nx[n] = px[k] + Math.floor((gi + oi) / cx) * cx;
      ny[n] = py[k] + Math.floor((gj + oj) / cy) * cy;
      nid[n++] = hash2(k, 7, seed + 5);
    }
    const xa = Math.ceil((gi * w) / cx), xb = Math.ceil(((gi + 1) * w) / cx), ya = Math.ceil((gj * h) / cy), yb = Math.ceil(((gj + 1) * h) / cy);
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
      const fx = (x / w) * cx, fy = (y / h) * cy;
      let d1 = 9, d2 = 9, best = 0;
      for (let k = 0; k < 9; k++) {
        const dx = nx[k] - fx, dy = ny[k] - fy, d = dx * dx + dy * dy;
        if (d < d1) { d2 = d1; d1 = d; best = k; } else if (d < d2) d2 = d;
      }
      const i = y * w + x;
      f1[i] = Math.sqrt(d1); f2[i] = Math.sqrt(d2);
      id[i] = nid[best];
    }
  }
  return { f1, f2, id };
}

/**
 * Grietas: red celular deformada a dos escalas (ningun tramo recto), con grosor desigual, y que solo aflora por zonas,
 * asi que las lineas nacen y mueren en vez de cerrar poligonos. Devuelve la profundidad en [0,1].
 * `cover`: fraccion aproximada de superficie con grietas. `width`: grosor respecto al tamano de celda.
 */
export function crackField(w: number, h: number, cx: number, cy: number, seed: number, cover = 0.45, width = 0.045): Float32Array {
  const { f1, f2 } = voronoiField(w, h, cx, cy, seed);
  const wx = fbmField(w, h, cx, cy, 5, seed + 301, 0.62), wy = fbmField(w, h, cx, cy, 5, seed + 307, 0.62);
  const zone = fbmField(w, h, Math.max(1, cx >> 1), Math.max(1, cy >> 1), 3, seed + 311);
  const out = new Float32Array(w * h), amp = (w / cx) * 1.5;
  const edge = (x: number, y: number) => { const i = pmod(y, h) * w + pmod(x, w); return f2[i] - f1[i]; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, z = smoothstep(0.62 - cover * 0.3, 0.72 - cover * 0.3, zone[i]);
    if (z <= 0) continue;
    const sx = x + (wx[i] - 0.5) * amp, sy = y + (wy[i] - 0.5) * amp;
    const ix = Math.floor(sx), iy = Math.floor(sy), tx = sx - ix, ty = sy - iy;
    const a = edge(ix, iy), b = edge(ix + 1, iy), c = edge(ix, iy + 1), d = edge(ix + 1, iy + 1);
    const e = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    out[i] = 1 - smoothstep(0, width * (0.35 + 0.9 * z), e / Math.max(0.35, z));
  }
  return out;
}

/** Ruido 3D de tres octavas en [0, 1]: para tenir modelos sin costuras ni polos. */
export function fbm3(x: number, y: number, z: number, seed: number): number {
  let sum = 0, amp = 0.55;
  for (let o = 0; o < 3; o++) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = smoothstep(0, 1, x - ix), fy = smoothstep(0, 1, y - iy), fz = smoothstep(0, 1, z - iz);
    const at = (a: number, b: number, c: number) => hash2(ix + a + (iz + c) * 57, iy + b + (iz + c) * 131, seed + o);
    const layer = (c: number) => mix(mix(at(0, 0, c), at(1, 0, c), fx), mix(at(0, 1, c), at(1, 1, c), fx), fy);
    sum += amp * mix(layer(0), layer(1), fz);
    amp *= 0.5; x *= 2.1; y *= 2.1; z *= 2.1;
  }
  return sum / 0.9625;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
export function mix(a: number, b: number, t: number): number { return a + (b - a) * t; }
