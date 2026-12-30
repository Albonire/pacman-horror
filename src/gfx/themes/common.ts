// Piezas compartidas por los temas: azulejo caido, esquinas desportilladas y pintura gastada.

import { clamp01, hash2, smoothstep } from "../noise";
import { blendPx, type Rgb } from "../texkit";

/** Distancia al borde mas cercano dentro de una pieza de `tw` x `th`. */
export function edgeDist(lx: number, ly: number, tw: number, th = tw): number {
  return Math.min(lx, tw - 1 - lx, ly, th - 1 - ly);
}

/**
 * Cuanto falta de un azulejo en ese pixel (0 entero, 1 hueco). `gone`: se cayo casi entero y quedan esquirlas en el borde;
 * si no, solo le falta un pico en la esquina `corner`.
 */
export function tileLoss(lx: number, ly: number, t: number, noise: number, gone: boolean, chip: number): number {
  if (gone) return smoothstep(0, 1.6, edgeDist(lx, ly, t) - 9 * clamp01((noise - 0.42) * 4));
  if (chip <= 0) return 0;
  const cx = chip & 1 ? t - 1 : 0, cy = chip & 2 ? t - 1 : 0;
  return 1 - smoothstep(-1, 1, Math.abs(lx - cx) + Math.abs(ly - cy) - t * (0.1 + 0.5 * noise * noise));
}

/** Cemento con los surcos de la llana que queda detras de un azulejo caido. */
export function mortar(d: Uint8ClampedArray, hg: Float32Array, rg: Float32Array, i: number, x: number, y: number, tone: Rgb, k: number): void {
  const comb = Math.sin(x * 0.62 + Math.sin(y * 0.11) * 1.8) * 0.5 + 0.5, n = 0.78 + comb * 0.22 + (hash2(x, y, 91) - 0.5) * 0.16;
  blendPx(d, i, tone[0] * n, tone[1] * n, tone[2] * n, k);
  hg[i] += (0.16 + comb * 0.07 - hg[i]) * k;
  rg[i] += (0.96 - rg[i]) * k;
}
