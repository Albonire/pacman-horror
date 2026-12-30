// Pac-Man visto desde fuera (3a persona). La boca en primera persona esta en `jaws.ts`.
//
// El cuerpo es una esfera completa cuya cuña frontal se recorta en el shader (descarta
// fragmentos con |angulo| < apertura/2 alrededor del eje Z en el plano YZ). Las caras internas
// de la cuña son dos semidiscos que giran con cada mandibula, junto con sus dientes.

import * as THREE from "three";
import { COLORS } from "../config/constants";
import { hash2 } from "../gfx/noise";
import { mouthFlesh, pacmanSkin } from "../gfx/pacmanTex";
import { disposeTexSet, type TexSet } from "../gfx/texkit";
import { glowTexture } from "./materials";
import { teethRow, toothMaterial, type Tooth } from "./teeth";

const R = 0.46;

function cutWedge(mat: THREE.MeshStandardMaterial, uHalf: { value: number }, key: string): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHalf = uHalf;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj;\nuniform float uHalf;")
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        if (vObj.z > 0.0 && abs(atan(vObj.y, vObj.z)) < uHalf) discard;`)
      // brillo propio con volumen: mas vivo de frente que en el contorno, y nada por debajo
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          float pf = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          totalEmissiveRadiance *= (0.12 + 0.75 * pf * pf) * (0.35 + 0.65 * smoothstep(-0.45, 0.4, vObj.y));
        }`);
  };
  mat.customProgramCacheKey = () => key;
}

/** Dientes del borde del semidisco de la boca, mas grandes al frente. */
function rimTeeth(upper: boolean, seed: number): THREE.BufferGeometry {
  const list: Tooth[] = [], n = 15, rnd = (i: number, k: number) => hash2(i, k, seed);
  for (let i = 0; i < n; i++) {
    if (rnd(i, 1) > 0.93) continue; // falta
    const gamma = Math.PI * (0.07 + 0.86 * ((i + 0.5) / n)), front = Math.sin(gamma), fang = i === 4 || i === n - 5;
    const w = (0.055 + 0.022 * front) * (0.85 + 0.3 * rnd(i, 2));
    list.push({
      w, h: (fang ? 0.15 : 0.075 + 0.03 * front) * (0.8 + 0.35 * rnd(i, 3)), sharp: fang ? 0.95 : 0.25 + 0.5 * rnd(i, 4), seed: seed * 100 + i, broken: !fang && rnd(i, 5) > 0.86,
      at: new THREE.Vector3(Math.cos(gamma) * R * 0.93, upper ? 0.012 : -0.012, Math.sin(gamma) * R * 0.93),
      yaw: Math.PI / 2 - gamma + Math.PI, roll: (rnd(i, 6) - 0.5) * 0.2, pitch: 0.12,
    });
  }
  return teethRow(list, upper);
}

export class PacManBody {
  readonly group = new THREE.Group();
  readonly uHalf = { value: 0.3 };
  private upper = new THREE.Group();
  private lower = new THREE.Group();
  private tongue: THREE.Mesh;
  private eyes: THREE.Group;
  private pupils: THREE.Mesh[] = [];
  private contact: THREE.Mesh;
  private skin: TexSet;
  private flesh: TexSet;
  private skinMat: THREE.MeshStandardMaterial;
  private body: THREE.Group = new THREE.Group();
  mouth = 0.5; // apertura total en radianes
  private chompT = 0;
  private chompDepth = 0.9;
  private phase = 0;
  glow = 0;

  constructor() {
    this.skin = pacmanSkin();
    this.flesh = mouthFlesh();
    this.skinMat = new THREE.MeshStandardMaterial({
      map: this.skin.map, normalMap: this.skin.normal, roughnessMap: this.skin.rough, roughness: 1,
      color: 0xffffff, emissive: COLORS.pacman, emissiveIntensity: 0.2,
    });
    cutWedge(this.skinMat, this.uHalf, "pm_skin");
    const fleshMat = new THREE.MeshStandardMaterial({
      map: this.flesh.map, normalMap: this.flesh.normal, roughnessMap: this.flesh.rough, roughness: 1,
      side: THREE.BackSide, emissive: 0x240305, emissiveIntensity: 0.6,
    });
    cutWedge(fleshMat, this.uHalf, "pm_flesh");

    const sphereGeo = new THREE.SphereGeometry(R, 40, 28);
    const outer = new THREE.Mesh(sphereGeo, this.skinMat);
    outer.castShadow = true;
    const inner = new THREE.Mesh(sphereGeo, fleshMat);
    this.body.add(outer, inner);

    // caras internas de la cuña
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.flesh.map, normalMap: this.flesh.normal, roughness: 0.5, side: THREE.DoubleSide, emissive: 0x2a0508, emissiveIntensity: 0.7,
    });
    const upFace = new THREE.Mesh(new THREE.CircleGeometry(R, 40, 0, Math.PI).rotateX(Math.PI / 2), faceMat);
    const loFace = new THREE.Mesh(new THREE.CircleGeometry(R, 40, Math.PI, Math.PI).rotateX(-Math.PI / 2), faceMat);
    const teethMat = toothMaterial();
    this.upper.add(upFace, new THREE.Mesh(rimTeeth(true, 13), teethMat));
    this.lower.add(loFace, new THREE.Mesh(rimTeeth(false, 47), teethMat));

    // lengua en la mandibula inferior
    this.tongue = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.55, 18, 12),
      new THREE.MeshStandardMaterial({ color: 0x8a2230, roughness: 0.35, emissive: 0x200408, emissiveIntensity: 0.6 }),
    );
    this.tongue.scale.set(0.8, 0.22, 1.1);
    this.tongue.position.set(0, 0.02, R * 0.4);
    this.lower.add(this.tongue);

    this.body.add(this.upper, this.lower);

    // ojos
    this.eyes = new THREE.Group();
    for (const sx of [-1, 1]) {
      const eye = new THREE.Group();
      const dir = new THREE.Vector3(sx * 0.42, 0.55, 0.72).normalize().multiplyScalar(R * 0.99);
      eye.position.copy(dir);
      eye.lookAt(dir.clone().multiplyScalar(2));
      const sclera = new THREE.Mesh(
        new THREE.SphereGeometry(0.105, 18, 14),
        new THREE.MeshStandardMaterial({ color: 0xf2e6dc, roughness: 0.3, emissive: 0x330c0c, emissiveIntensity: 0.5 }),
      );
      sclera.scale.set(1, 1.15, 0.6);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), new THREE.MeshStandardMaterial({ color: 0x050303, roughness: 0.1 }));
      pupil.position.z = 0.045;
      eye.add(sclera, pupil);
      this.pupils.push(pupil);
      this.eyes.add(eye);
    }
    this.body.add(this.eyes);

    this.body.position.y = R + 0.02;
    this.group.add(this.body);
    // sombra de contacto: sin mapa de sombras (calidad baja) el cuerpo parecia flotar
    this.contact = new THREE.Mesh(
      new THREE.PlaneGeometry(R * 3.2, R * 3.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glowTexture().clone(), color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false, fog: false }),
    );
    this.contact.position.y = 0.015;
    this.group.add(this.contact);
    this.setMouth(0.5);
  }

  /** Apertura total de la boca en radianes (0 cerrada). */
  setMouth(total: number): void {
    this.mouth = total;
    const half = Math.max(0.001, total / 2);
    this.uHalf.value = half;
    this.upper.rotation.x = -half;
    this.lower.rotation.x = half;
  }

  /** Dispara un mordisco rapido (cierra y reabre). */
  chomp(depth = 0.9): void { this.chompT = 1; this.chompDepth = depth; }

  update(dt: number, s: { moving: boolean; speed: number; running: boolean; powered: boolean; fear: number; time: number; exhausted: boolean }): void {
    this.phase += dt * (s.moving ? 3 + s.speed * 1.4 : 1.2);
    // mascada continua al moverse (clasica) + respiracion
    let open = s.moving ? 0.15 + 0.7 * Math.abs(Math.sin(this.phase)) : 0.32 + 0.1 * Math.sin(this.phase * 1.3);
    if (s.exhausted) open = 0.55 + 0.25 * Math.sin(s.time * 14);
    if (s.powered) open = 0.9 + 0.1 * Math.sin(s.time * 9);
    if (this.chompT > 0) { this.chompT = Math.max(0, this.chompT - dt * 6); open *= 1 - Math.sin(this.chompT * Math.PI) * this.chompDepth; }
    this.setMouth(open);
    this.tongue.position.y = 0.02 + Math.sin(s.time * 6) * 0.01 * (s.powered || s.exhausted ? 3 : 1);
    this.tongue.rotation.x = -0.1 + Math.sin(s.time * 4 + 1) * 0.06;
    // balanceo del cuerpo
    const bob = s.moving ? Math.abs(Math.sin(this.phase)) * 0.045 : Math.sin(s.time * 1.3) * 0.01;
    this.body.position.y = R + 0.02 + bob;
    this.body.scale.set(1 + (s.moving ? 0.03 * Math.sin(this.phase * 2) : 0), 1 - (s.moving ? 0.03 * Math.sin(this.phase * 2) : 0), 1);
    // pupilas dilatadas por el miedo
    for (const p of this.pupils) p.scale.setScalar(0.85 + s.fear * 0.7);
    this.skinMat.emissiveIntensity = 0.24 + (s.powered ? 0.55 + 0.25 * Math.sin(s.time * 10) : 0) + this.glow;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else if (mat) mat.dispose();
    });
    disposeTexSet(this.skin); disposeTexSet(this.flesh);
  }
}
