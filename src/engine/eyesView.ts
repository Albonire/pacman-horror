// Un par de ojos brillantes en la oscuridad (susto ambiental): no hay cuerpo, solo dos brasas rasgadas que parpadean.

import * as THREE from "three";
import { FACE_COLORS, type FaceKind } from "../gfx/faces";
import { disposeObject, emberMaterial, haloMaterial } from "./materials";

export class EyesView {
  readonly group = new THREE.Group();
  private readonly ember = emberMaterial(0xffffff);
  private readonly glow = haloMaterial(0xffffff, 0.4);
  /** Cada ojo se cierra aplastandose, como un parpado. */
  private readonly lids: THREE.Group[] = [];

  constructor() {
    const ball = new THREE.SphereGeometry(0.05, 18, 12), slit = new THREE.SphereGeometry(0.02, 10, 8), black = new THREE.MeshBasicMaterial({ color: 0x040201 });
    for (const sx of [-1, 1]) {
      const lid = new THREE.Group(), eye = new THREE.Mesh(ball, this.ember), pupil = new THREE.Mesh(slit, black), halo = new THREE.Sprite(this.glow);
      eye.scale.set(1.45, 0.86, 0.6);
      pupil.position.z = 0.026; pupil.scale.set(0.42, 1.75, 0.5);
      halo.scale.setScalar(0.42);
      lid.add(eye, pupil);
      lid.position.x = halo.position.x = sx * 0.17;
      lid.rotation.z = sx * 0.3; // el lagrimal mas bajo: ceno fruncido
      this.lids.push(lid);
      this.group.add(lid, halo);
    }
    this.group.visible = false;
  }

  /** Coloca el par de ojos mirando hacia (tx, tz). `kind` elige el color (el del fantasma). */
  place(x: number, y: number, z: number, tx: number, tz: number, kind: FaceKind): void {
    this.group.position.set(x, y, z);
    this.group.rotation.y = Math.atan2(tx - x, tz - z);
    // de lejos crecen un poco: al tamano real, a doce metros serian dos pixeles
    this.group.scale.setScalar(Math.max(1, Math.min(2.1, Math.hypot(tx - x, tz - z) / 5.5)));
    this.ember.color.set(FACE_COLORS[kind].glow).multiplyScalar(3);
    this.glow.color.set(FACE_COLORS[kind].glow);
  }

  /** Los trae a una fraccion `f` de la distancia a la camara sin que se note, para que no los tape lo que haya en medio. */
  nearer(cam: { x: number; y: number; z: number }, f: number): void {
    const { position: p, scale } = this.group;
    p.set(cam.x + (p.x - cam.x) * f, cam.y + (p.y - cam.y) * f, cam.z + (p.z - cam.z) * f);
    scale.multiplyScalar(f);
  }

  /** 0 = cerrados, 1 = abiertos. */
  setAlpha(a: number): void {
    const open = Math.max(0, Math.min(1, a));
    this.group.visible = open > 0.01;
    for (const l of this.lids) l.scale.y = Math.max(0.02, open);
    this.glow.opacity = 0.4 * open;
  }

  get visible(): boolean { return this.group.visible; }

  dispose(): void { disposeObject(this.group); }
}
