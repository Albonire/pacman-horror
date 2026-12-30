// Luminarias: lo que brilla y su armazon, con el origen en el techo. Se dibujan todas a la vez (una malla por instancias cada
// parte), asi que cada estilo es una sola geometria con el tono y las partes quemadas en los vertices.

import * as THREE from "three";
import { smoothstep } from "../gfx/noise";
import { diffuserTexture } from "../gfx/propTex";
import type { ThemeVisual } from "../gfx/themes";
import { IRON, type Kit } from "./kit";
import { emberMaterial } from "./materials";
import { curve, Sculpt } from "./sculpt";

export interface FixtureModel {
  glow: THREE.BufferGeometry;
  glowMat: THREE.Material;
  frame: THREE.BufferGeometry;
  frameMat: THREE.Material;
  /** Distancia del centro al anclaje: una muerta puede quedarse colgando de un lado. 0 = no se descuelga. */
  hinge: number;
}

export function fixtureModel(style: ThemeVisual["fixtureStyle"], kit: Kit): FixtureModel {
  const f = new Sculpt(71, false), g = new Sculpt(72, false);
  if (style === "tube") {
    f.box([1.62, 0.05, 0.2], 0x8f8b7e, [0, -0.025, 0], 0.01);
    for (const q of [-1, 1]) {
      f.box([1.6, 0.01, 0.13], 0xa8a498, [0, -0.062, q * 0.145], 0, [q * 0.5, 0, 0]).box([0.035, 0.075, 0.2], IRON, [q * 0.785, -0.085, 0], 0.006);
      // los extremos de un fluorescente viejo estan quemados
      g.lathe([-0.765, -0.7, -0.61, 0.61, 0.7, 0.765].map((y) => [0.019, y] as const), (o, _x, y) => { const k = smoothstep(0.75, 0.6, Math.abs(y)); o.setRGB(0.12 + 0.88 * k, 0.07 + 0.93 * k, 0.05 + 0.95 * k); }, { at: [0, -0.095, q * 0.05], rot: [0, 0, Math.PI / 2] }, 6);
    }
    g.add(new THREE.PlaneGeometry(1.52, 0.2, 10, 1), (o, x) => o.setScalar(0.2 * smoothstep(0.78, 0.4, Math.abs(x))), { at: [0, -0.053, 0], rot: [Math.PI / 2, 0, 0] }, [1, 1]);
    return { glow: g.geometry(), glowMat: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }), frame: f.geometry(), frameMat: kit.worn, hinge: 0.78 };
  }
  if (style === "panel") {
    for (const q of [-1, 1]) f.box([1.0, 0.04, 0.055], 0x9a988c, [0, -0.02, q * 0.4725], 0.01).box([0.055, 0.04, 0.89], 0x9a988c, [q * 0.4725, -0.02, 0], 0.01);
    f.box([0.9, 0.02, 0.9], IRON, [0, 0.0, 0]);
    const plane = new THREE.PlaneGeometry(0.9, 0.9);
    plane.rotateX(Math.PI / 2); plane.translate(0, -0.016, 0);
    return { glow: plane, glowMat: new THREE.MeshBasicMaterial({ map: diffuserTexture() }), frame: f.geometry(), frameMat: kit.worn, hinge: 0.48 };
  }
  // glandula: cuelga de un pedunculo y unos tendones la sujetan por debajo
  const r = 0.22, y = -0.5, s = new Sculpt(73, false, 0.5);
  s.lathe([[0.1, y + r * 0.72], [0.125, y + r * 0.95], [0.075, y + r * 1.25], [0.05, y + r * 1.6], [0.075, -0.09], [0.2, -0.02], [0.32, 0.01]], (o, _x, py) => o.setScalar(0.55 + 0.5 * smoothstep(-0.1, y + r, py)), {}, 12);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * 6.283 + (k % 2) * 0.3, b = a + 0.5, at = (ang: number, e: number, rr: number) => [Math.cos(ang) * Math.cos(e) * rr, y + Math.sin(e) * rr, Math.sin(ang) * Math.cos(e) * rr] as const;
    s.tube(curve([at(a, 1.25, r * 1.1), at(a + 0.1, 0.6, r * 1.03), at((a + b) / 2, 0, r * 1.02), at(b, -0.55 - (k % 3) * 0.2, r * 1.01)], 8), (t) => 0.017 - 0.012 * t, (o) => o.setRGB(0.6, 0.36, 0.42), 3);
  }
  const ball = new THREE.SphereGeometry(r, 16, 11);
  ball.translate(0, y, 0);
  return { glow: ball, glowMat: emberMaterial(0xffffff, true, 0.12), frame: s.geometry(), frameMat: kit.flesh, hinge: 0 };
}
