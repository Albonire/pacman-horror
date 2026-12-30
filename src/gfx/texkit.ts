// Utilidades para fabricar superficies (color + normal + rugosidad) con Canvas 2D y pasadas por pixel.

import * as THREE from "three";

export interface TexSet {
  /** Color. Si se hornea relieve, el alfa lleva la altura: en calidad baja se lee de ahi (ver `surfaceMaterial`). */
  readonly map: THREE.Texture;
  /** Normal y rugosidad se generan la primera vez que se piden; en calidad baja no se piden nunca. */
  readonly normal: THREE.Texture;
  readonly rough: THREE.Texture;
  /** Mapa emisivo opcional (neones, venas brillantes, estrellas). */
  readonly emissive?: THREE.Texture;
  /** Las que ya existen: para ajustarlas o liberarlas sin generar las que faltan. */
  readonly live: readonly THREE.Texture[];
}

/** Sombreado que se hornea en el color a partir de la altura. */
export interface Relief {
  /** Oscurece huecos (juntas, grietas, desconchones) y aclara salientes. */
  cavity: number;
  /** Luz que cae desde arriba: solo en paredes, donde "arriba" significa algo. */
  top?: number;
}

export function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  return { c, ctx };
}

/** Anisotropia con la que se crean las texturas nuevas (la fija la calidad grafica; en GPU integrada cuesta mucho ancho de banda). */
let anisotropy = 8;
export function setAnisotropy(n: number): void { anisotropy = n; }

export function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat = true): THREE.CanvasTexture {
  return setup(new THREE.CanvasTexture(c), srgb, repeat);
}

function setup<T extends THREE.Texture>(t: T, srgb: boolean, repeat: boolean): T {
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

/** Textura de color a partir de bytes RGBA sin premultiplicar, con la primera fila arriba. */
export function dataTexture(d: Uint8Array, w: number, h: number, repeat = false): THREE.DataTexture {
  const t = setup(new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.UnsignedByteType), true, repeat);
  t.flipY = true;
  t.needsUpdate = true;
  return t;
}

/** Media en una ventana de lado 2r + 1, con envoltura. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[o + ((x + w) % w)];
    for (let x = 0; x < w; x++) { tmp[o + x] = s * k; s += src[o + ((x + r + 1) % w)] - src[o + ((x - r + w) % w)]; }
  }
  const sum = new Float32Array(w);
  for (let y = -r; y <= r; y++) { const o = ((y + h) % h) * w; for (let x = 0; x < w; x++) sum[x] += tmp[o + x]; }
  for (let y = 0; y < h; y++) {
    const o = y * w, a = ((y + r + 1) % h) * w, b = ((y - r + h) % h) * w;
    for (let x = 0; x < w; x++) { out[o + x] = sum[x] * k; sum[x] += tmp[a + x] - tmp[b + x]; }
  }
  return out;
}

function bakeRelief(d: Uint8ClampedArray, hgt: Float32Array, w: number, h: number, { cavity, top = 0 }: Relief): void {
  const near = boxBlur(hgt, w, h, 2), wide = boxBlur(near, w, h, 8);
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : y) * w, down = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = (hgt[i] - near[i]) * 0.9 + (near[i] - wide[i]) * 1.5;
      const k = 1 + Math.max(-0.62, Math.min(0.3, c * cavity * 1.6)) + Math.max(-0.35, Math.min(0.35, (hgt[down + x] - hgt[up + x]) * top));
      d[i * 4] *= k; d[i * 4 + 1] *= k; d[i * 4 + 2] *= k;
    }
  }
}

export type Rgb = [number, number, number];

export function hexToRgb(hex: number): Rgb { return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]; }

export function css(c: Rgb, a = 1): string {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
}

/**
 * Superficie con dos lienzos 2D (color y altura). Se dibujan formas con la API de Canvas,
 * se aplican pasadas por pixel con ruido y al final se genera el mapa normal desde la altura.
 */
export class Surface {
  readonly w: number;
  readonly h: number;
  readonly color: CanvasRenderingContext2D;
  readonly height: CanvasRenderingContext2D;
  private colorC: HTMLCanvasElement;
  rough: Float32Array;
  private emitC: HTMLCanvasElement | null = null;
  private emitCtx: CanvasRenderingContext2D | null = null;

  /** Lienzo emisivo (negro = no emite). Se crea al usarlo por primera vez. */
  get emit(): CanvasRenderingContext2D {
    if (!this.emitCtx) {
      const e = makeCanvas(this.w, this.h);
      e.ctx.fillStyle = "#000"; e.ctx.fillRect(0, 0, this.w, this.h);
      this.emitC = e.c; this.emitCtx = e.ctx;
    }
    return this.emitCtx;
  }

  constructor(w: number, h: number, base: Rgb, baseHeight = 0.5, baseRough = 0.85) {
    this.w = w; this.h = h;
    const a = makeCanvas(w, h), b = makeCanvas(w, h);
    this.colorC = a.c; this.color = a.ctx;
    this.height = b.ctx;
    this.color.fillStyle = css(base); this.color.fillRect(0, 0, w, h);
    const g = Math.round(baseHeight * 255);
    this.height.fillStyle = `rgb(${g},${g},${g})`; this.height.fillRect(0, 0, w, h);
    this.rough = new Float32Array(w * h).fill(baseRough);
  }

  /** Dibuja con la misma funcion en el lienzo de color y el de altura (gris). */
  both(draw: (ctx: CanvasRenderingContext2D, isHeight: boolean) => void): void {
    draw(this.color, false);
    draw(this.height, true);
  }

  /**
   * Pasada por pixel. `fn(i, x, y, rgba, hgt)` muta los arrays: rgba es el ImageData de color (0-255)
   * y hgt la altura en [0,1] (0.5 = plano).
   */
  pass(fn: (i: number, x: number, y: number, d: Uint8ClampedArray, hgt: Float32Array, rough: Float32Array) => void): void {
    const { w, h } = this;
    const cimg = this.color.getImageData(0, 0, w, h);
    const himg = this.height.getImageData(0, 0, w, h);
    const hgt = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) hgt[i] = himg.data[i * 4] / 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fn(y * w + x, x, y, cimg.data, hgt, this.rough);
    this.color.putImageData(cimg, 0, 0);
    const out = this.height.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = Math.max(0, Math.min(255, Math.round(hgt[i] * 255)));
      out.data[i * 4] = v; out.data[i * 4 + 1] = v; out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255;
    }
    this.height.putImageData(out, 0, 0);
  }

  private heights(): Float32Array {
    const d = this.height.getImageData(0, 0, this.w, this.h).data, out = new Float32Array(this.w * this.h);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
    return out;
  }

  /** Color con el sombreado horneado y la altura en el alfa. Va como datos: un canvas perderia color al premultiplicar. */
  private colorTexture(relief?: Relief): THREE.Texture {
    if (!relief) return toTexture(this.colorC, true);
    const { w, h } = this, hgt = this.heights(), d = this.color.getImageData(0, 0, w, h).data;
    bakeRelief(d, hgt, w, h, relief);
    for (let i = 0; i < hgt.length; i++) d[i * 4 + 3] = hgt[i] * 255 + 0.5;
    return dataTexture(new Uint8Array(d.buffer), w, h, true);
  }

  /** Genera el mapa normal (tangente) desde la altura, con envoltura. */
  private normalCanvas(strength: number): HTMLCanvasElement {
    const { w, h } = this, H = this.heights();
    const { c, ctx } = makeCanvas(w, h);
    const out = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const row = y * w, up = ((y + h - 1) % h) * w, down = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        // v de textura crece hacia arriba, y del canvas hacia abajo: se invierte dy
        const nx = -(H[row + ((x + 1) % w)] - H[row + ((x + w - 1) % w)]) * strength, ny = (H[down + x] - H[up + x]) * strength;
        const k = 127.5 / Math.sqrt(nx * nx + ny * ny + 1), o = (row + x) * 4;
        out.data[o] = nx * k + 127.5;
        out.data[o + 1] = ny * k + 127.5;
        out.data[o + 2] = k + 127.5;
        out.data[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    return c;
  }

  private roughCanvas(): HTMLCanvasElement {
    const { w, h } = this;
    const { c, ctx } = makeCanvas(w, h);
    const out = ctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = Math.max(0, Math.min(255, Math.round(this.rough[i] * 255)));
      out.data[i * 4] = v; out.data[i * 4 + 1] = v; out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    return c;
  }

  build(normalStrength = 3, relief?: Relief): TexSet {
    const live: THREE.Texture[] = [];
    const keep = (t: THREE.Texture) => { live.push(t); return t; };
    const bump = () => keep(toTexture(this.normalCanvas(normalStrength), false)), gloss = () => keep(toTexture(this.roughCanvas(), false));
    let normal: THREE.Texture | undefined, rough: THREE.Texture | undefined;
    return {
      map: keep(this.colorTexture(relief)),
      emissive: this.emitC ? keep(toTexture(this.emitC, true)) : undefined,
      get normal() { return (normal ??= bump()); },
      get rough() { return (rough ??= gloss()); },
      live,
    };
  }
}

export function disposeTexSet(t: TexSet | undefined): void {
  for (const x of t?.live ?? []) x.dispose();
}

/** Mezcla un color hacia otro por t (0..1) en el buffer rgba en la posicion i*4. */
export function blendPx(d: Uint8ClampedArray, i: number, r: number, g: number, b: number, t: number): void {
  const o = i * 4;
  d[o] += (r - d[o]) * t;
  d[o + 1] += (g - d[o + 1]) * t;
  d[o + 2] += (b - d[o + 2]) * t;
}

export function shadePx(d: Uint8ClampedArray, i: number, k: number): void {
  const o = i * 4;
  d[o] *= k; d[o + 1] *= k; d[o + 2] *= k;
}
