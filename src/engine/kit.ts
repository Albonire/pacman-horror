// Los materiales con los que se construye todo lo que se puede tocar en un nivel: uno de cada clase, creado la primera vez
// que un modelo lo pide. Asi el desgaste y el relieve son los mismos en una puerta, un armario o una silla.

import * as THREE from "three";
import { plasticTexture, softTexture, wornTexture } from "../gfx/propTex";
import type { TexSet } from "../gfx/texkit";
import { mulberry32 } from "../sim/rng";
import { surfaceMaterial, withGlow, withSway, type LiteLook } from "./materials";

export interface Kit {
  /** Azar de los modelos: solo cambia su aspecto, nunca donde estan. */
  rng: () => number;
  /** Materiales que parpadean como una pantalla. */
  readonly screens: THREE.MeshBasicMaterial[];
  /** Chapa pintada; plastico; tela, espuma o carton; carne del propio nivel (con o sin vaiven). Todos con color por vertice. */
  readonly worn: THREE.Material;
  readonly plastic: THREE.Material;
  readonly soft: THREE.Material;
  readonly flesh: THREE.Material;
  readonly swaying: THREE.Material;
  /** Piel de fruta, nervio, gusano: humeda, y pone algo de luz propia para que se adivine a oscuras. */
  readonly pulp: THREE.Material;
  /** Lo que brilla por si mismo, con color por vertice. */
  readonly glow: THREE.Material;
}

export function makeKit(seed: number, flesh: TexSet, low: boolean): Kit {
  const made = new Map<string, THREE.Material>();
  const get = (key: string, make: () => THREE.Material) => { let m = made.get(key); if (!m) made.set(key, (m = make())); return m; };
  const skin = (t: TexSet, look: LiteLook) => surfaceMaterial(t, [1, 1], { vertexColors: true }, undefined, 0.8, low ? look : undefined);
  const wet: LiteLook = { deep: 0.6, high: 0.36, bump: 0.014 };
  return {
    rng: mulberry32(seed), screens: [],
    get worn() { return get("worn", () => skin(wornTexture(), { deep: 0.95, high: 0.5, bump: 0.012 })); },
    get plastic() { return get("plastic", () => skin(plasticTexture(), { deep: 0.8, high: 0.36, bump: 0.01 })); },
    get soft() { return get("soft", () => skin(softTexture(), { deep: 1, high: 0.92, bump: 0.014 })); },
    get flesh() { return get("flesh", () => skin(flesh, wet)); },
    get swaying() { return get("swaying", () => withSway(skin(flesh, wet))); },
    get pulp() { return get("pulp", () => withGlow(skin(plasticTexture(), { deep: 0.58, high: 0.3, bump: 0.004 }), 0.14)); },
    get glow() { return get("glow", () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); },
  };
}

export const pick = <T>(rng: () => number, list: readonly T[]): T => list[Math.floor(rng() * list.length)];

/** Colores que se repiten en casi todo. */
export const STEEL = 0x8d908c, IRON = 0x3a3c3a, BLACK = 0x0c0c0b, PAPER = 0xcdc3a2, RED = 0x8c1c14, DARK = 0x1a1b16;
