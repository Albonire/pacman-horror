// La boca de Pac-Man vista desde dentro (primera persona): labio, encia, dientes, suelo de la boca y lengua. Se dibuja en
// una escena aparte, encima del mundo, y recibe la luz del sitio donde esta el jugador.

import * as THREE from "three";
import { COLORS } from "../config/constants";
import { hash2, mix, smoothstep } from "../gfx/noise";
import { mouthFlesh, pacmanSkin } from "../gfx/pacmanTex";
import { disposeTexSet, type TexSet } from "../gfx/texkit";
import { teethRow, toothMaterial, type Tooth } from "./teeth";

const DIST = 0.75;

/** Punto del perfil de la boca: `o` hacia fuera (lejos de la cara), `h` hacia arriba, y color. */
type Rim = [o: number, h: number, color: THREE.Color];
type Profile = (x: number, n: number) => Rim[];

/** Arco de la encia: los extremos caen y se acercan a la cara. */
function arc(x: number, w: number): { y: number; z: number; ox: number; oz: number } {
  const u = x / w, slope = (2 * 0.24 * u) / w; // derivada de z
  const l = Math.hypot(slope, 1);
  return { y: -0.085 * u * u, z: 0.24 * u * u, ox: slope / l, oz: -1 / l };
}

/** Barre un perfil a lo largo del arco. En la mandibula de arriba todo va cabeza abajo. `su`, `sv`: teselas por unidad. */
function sweep(w: number, steps: number, profile: Profile, upper: boolean, su: number, sv: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  const s = upper ? -1 : 1;
  let rows = 0;
  for (let i = 0; i <= steps; i++) {
    const x = mix(-w, w, i / steps), a = arc(x, w), rim = profile(x, i);
    rows = rim.length;
    let len = 0; // longitud recorrida del perfil: asi la textura no se estira
    rim.forEach(([o, h, c], j) => {
      if (j > 0) len += Math.hypot(o - rim[j - 1][0], h - rim[j - 1][1]);
      pos.push(x + a.ox * o, s * (a.y + h), a.z + a.oz * o);
      col.push(c.r, c.g, c.b);
      uv.push(x * su, 0.3 + len * sv);
    });
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < rows - 1; j++) {
    const a = i * rows + j, b = a + rows;
    if (upper) idx.push(a, b, a + 1, b, b + 1, a + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Reparte los dientes a lo ancho: palas en el centro, colmillos a los lados, alguno roto y algun hueco. */
function layTeeth(w: number, seed: number): Tooth[] {
  const list: Tooth[] = [];
  const rnd = (k: number, n: number) => hash2(k, n, seed);
  for (const side of [-1, 1]) {
    let x = 0.004;
    for (let k = 0; x < w * 0.97; k++) {
      const fang = k === 3 || k === 7, r = rnd(k * 2 + (side > 0 ? 1 : 0), 1);
      const tw = (fang ? 0.05 : 0.046 + 0.018 * Math.min(1, k / 6)) * (0.86 + 0.3 * r);
      const cx = side * (x + tw / 2);
      x += tw * (0.98 + 0.16 * rnd(k, side + 5));
      const id = k * 2 + (side > 0 ? 1 : 0);
      if (!fang && rnd(id, 2) > 0.9) continue; // falta
      const a = arc(cx, w);
      list.push({
        w: tw, h: (fang ? 0.112 : 0.076) * (0.82 + 0.36 * rnd(id, 3)), sharp: fang ? 0.95 : 0.05 + 0.42 * rnd(id, 4), seed: seed * 100 + id,
        broken: !fang && rnd(id, 6) > 0.84,
        at: new THREE.Vector3(cx, a.y - 0.034, a.z + 0.002 + (rnd(id, 7) - 0.5) * 0.012),
        yaw: Math.atan2(-a.ox, -a.oz) + (rnd(id, 8) - 0.5) * 0.5, roll: (rnd(id, 9) - 0.5) * 0.22, pitch: 0.1 + (rnd(id, 10) - 0.5) * 0.3,
      });
    }
  }
  return list;
}

const LIP = new THREE.Color(1, 1, 1), LIP_EDGE = new THREE.Color(0.3, 0.2, 0.09), LIP_CREASE = new THREE.Color(0.1, 0.03, 0.02);
// multiplican la textura de carne, que es muy oscura: por eso pasan de 1
const GUM = new THREE.Color(1.9, 2.7, 2.3), GUM_PALE = new THREE.Color(2.9, 7.5, 5.6), GUM_DARK = new THREE.Color(1, 1.1, 1.1), THROAT = new THREE.Color(0.4, 0.34, 0.34);

interface Jaw { group: THREE.Group; parts: THREE.Mesh[] }

export interface JawState {
  time: number; speed: number; running: boolean; exhausted: boolean; powered: boolean;
  yawVel: number; pitchVel: number; bobY: number; fear: number; glow: number;
  /** Luz del campo donde esta el jugador y cuanta da su linterna (0..1). */
  light: THREE.Color; lamp: number;
}

export class PovJaws {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly lower: Jaw;
  private readonly upper: Jaw;
  private readonly tongue: THREE.Mesh;
  private readonly skin: TexSet;
  private readonly flesh: TexSet;
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly fleshMat: THREE.MeshStandardMaterial;
  private readonly teethMat = toothMaterial();
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x30180c, 1);
  private readonly lamp = new THREE.PointLight(0xfff0d8, 1, 6, 2);
  private readonly tint = new THREE.Color();
  private readonly stainColor = new THREE.Color();
  private stainK = 0;
  private chompT = 0;
  private chompDepth = 0.6;
  private open = 0.67;
  private aspect: number;
  private builtW = 0;
  private offX = 0;
  private offY = 0;
  private lagX = 0;
  private lagY = 0;
  private panic = 0;

  constructor(aspect: number) {
    this.aspect = aspect;
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.05, 20);
    this.skin = pacmanSkin();
    this.flesh = mouthFlesh();
    this.skinMat = new THREE.MeshStandardMaterial({
      map: this.skin.map, normalMap: this.skin.normal, roughnessMap: this.skin.rough, roughness: 1, vertexColors: true,
      emissive: COLORS.pacman, emissiveIntensity: 0,
    });
    this.fleshMat = new THREE.MeshStandardMaterial({
      map: this.flesh.map, normalMap: this.flesh.normal, normalScale: new THREE.Vector2(0.32, 0.32), roughness: 0.4, vertexColors: true, emissive: 0x2a0509, emissiveIntensity: 0.1,
    });
    this.lower = this.makeJaw();
    this.upper = this.makeJaw();
    // lengua: apenas asoma en reposo, llena el hueco al morder
    const tg = new THREE.SphereGeometry(1, 28, 16);
    const p = tg.attributes.position as THREE.BufferAttribute, uv = tg.attributes.uv as THREE.BufferAttribute, c: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const groove = Math.exp(-(x * x) / 0.02) * smoothstep(0, 0.6, y) * 0.3;
      p.setY(i, y - groove + (hash2(i, 3, 9) - 0.5) * 0.05);
      const k = (0.45 + 0.55 * smoothstep(-0.2, 0.9, y)) * (1 - groove * 1.6) * (0.85 + 0.3 * smoothstep(0.6, -0.8, z));
      uv.setXY(i, x * 0.5, z * 0.5);
      c.push(2.5 * k, 4.6 * k, 3.7 * k);
    }
    tg.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    tg.computeVertexNormals();
    this.tongue = new THREE.Mesh(tg, this.fleshMat);
    this.tongue.scale.set(0.2, 0.05, 0.2);
    this.lower.group.add(this.tongue);
    this.lamp.position.set(0, 0.28, 0.1);
    this.scene.add(this.lower.group, this.upper.group, this.hemi, this.lamp);
    this.layout();
  }

  private makeJaw(): Jaw {
    const group = new THREE.Group();
    const parts = [this.skinMat, this.fleshMat, this.teethMat].map((m) => new THREE.Mesh(new THREE.BufferGeometry(), m));
    for (const m of parts) { m.frustumCulled = false; group.add(m); }
    return { group, parts };
  }

  /** Construye la boca para un ancho dado (solo al cambiar la proporcion de la pantalla). */
  private build(w: number): void {
    this.builtW = w;
    [this.lower, this.upper].forEach((jaw, k) => {
      const up = k === 1, seed = up ? 23 : 11, teeth = layTeeth(w, seed);
      // relieve de la encia: abraza la raiz de cada diente y sube entre dos
      const root = (x: number): number => {
        let best = 9;
        for (const t of teeth) best = Math.min(best, Math.abs(x - t.at.x) / (t.w * 0.55));
        return 1 - smoothstep(0.1, 1.05, best);
      };
      const steps = 180, c = () => new THREE.Color();
      const lip = sweep(w, steps, (x, i) => {
        const n = hash2(i >> 1, 5, seed), wob = Math.sin(x * 23 + seed) * 0.0035 + (n - 0.5) * 0.003;
        const chap = 0.8 + 0.2 * hash2(i >> 2, 9, seed);
        const top = c().copy(LIP).multiplyScalar(chap);
        return [
          [0.085, -0.085, c().copy(LIP_EDGE).multiplyScalar(0.5)], [0.074, -0.038, LIP_EDGE], [0.062, -0.012 + wob, c().copy(LIP).lerp(LIP_EDGE, 0.35)],
          [0.047, wob, top], [0.034, -0.004 + wob, top], [0.024, -0.014, c().copy(top).lerp(LIP_CREASE, 0.45)], [0.016, -0.03, LIP_CREASE],
        ];
      }, up, 1.5, 3);
      const gum = sweep(w, steps, (x, i) => {
        const r = root(x), n = hash2(i, 7, seed), crest = c().copy(GUM).lerp(GUM_PALE, r * 0.6 + n * 0.2);
        return [
          [0.018, -0.036, GUM_DARK], [0.01, -0.024 + 0.008 * (1 - r), GUM_DARK], [-0.004, -0.016 + 0.01 * (1 - r), c().copy(GUM).lerp(GUM_DARK, 0.3 * (1 - r))],
          [-0.018 - 0.008 * r, -0.022, crest], [-0.03 - 0.008 * r, -0.04, crest], [-0.042, -0.064, GUM], [-0.085, -0.1, GUM_DARK],
          [-0.2, -0.19, c().copy(GUM_DARK).lerp(THROAT, 0.5)], [-0.5, -0.5, THROAT],
        ];
      }, up, 2.6, 2.6);
      const row = teethRow(teeth.map((t) => (up ? { ...t, at: t.at.clone().setY(-t.at.y) } : t)), up);
      [lip, gum, row].forEach((g, i) => { jaw.parts[i].geometry.dispose(); jaw.parts[i].geometry = g; });
    });
  }

  setAspect(a: number): void {
    this.aspect = a;
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    this.layout();
  }

  /** Coloca las mandibulas segun la apertura actual (0 cerrada, 1 abierta de par en par). */
  private layout(): void {
    const halfH = DIST * Math.tan((this.camera.fov * Math.PI) / 360);
    const w = halfH * Math.max(1.08, this.aspect) * 1.3;
    if (Math.abs(w - this.builtW) > 0.01) this.build(w);
    // en pantallas verticales el labio inferior baja un poco para despejar los controles tactiles
    const portraitDrop = this.aspect < 1 ? (1 - Math.max(0.45, this.aspect)) * 0.18 : 0;
    const lo = halfH * (-0.05 - 1.16 * this.open - portraitDrop);
    this.lower.group.position.set(this.offX, lo + this.offY, -DIST);
    // la mandibula de arriba solo asoma al morder
    this.upper.group.position.set(this.offX, halfH * (0.12 + 1.5 * this.open) + this.offY, -DIST);
    this.upper.group.visible = this.open < 0.66;
  }

  chomp(depth = 0.6): void { this.chompT = 1; this.chompDepth = depth; }

  /** Mancha los dientes y los labios con lo que se acaba de comer; se va limpiando sola. */
  stain(color: THREE.ColorRepresentation): void { this.stainColor.set(color); this.stainK = 1; }

  update(dt: number, s: JawState): void {
    // apertura base y respiracion
    let open = 0.67 + Math.sin(s.time * 1.4) * 0.025;
    if (s.running) open = 0.74 + Math.sin(s.time * 11) * 0.12;
    if (s.exhausted) open = 0.85 + Math.sin(s.time * 14) * 0.1;
    if (s.powered) open = 0.555 + Math.sin(s.time * 5) * 0.012; // ahora el monstruo eres tu: asoman las dos filas
    this.panic += (s.fear - this.panic) * Math.min(1, dt * 4);
    open += Math.sin(s.time * 33) * 0.012 * this.panic;
    if (this.chompT > 0) {
      this.chompT = Math.max(0, this.chompT - dt * 5.5);
      open -= Math.sin(this.chompT * Math.PI) * this.chompDepth;
    }
    this.open = Math.max(0, Math.min(1, open));
    // inercia al girar la cabeza
    this.lagX += (-s.yawVel * 0.012 - this.lagX) * Math.min(1, dt * 10);
    this.lagY += (s.pitchVel * 0.012 - this.lagY) * Math.min(1, dt * 10);
    this.offX = this.lagX * 0.4;
    this.offY = this.lagY * 0.4 - s.bobY * 0.6;

    // la luz del pasillo la tine y la linterna la roza por arriba: a oscuras solo queda la silueta
    const lum = 0.3 * s.light.r + 0.59 * s.light.g + 0.11 * s.light.b, k = Math.min(1.1, Math.sqrt(lum));
    this.tint.copy(s.light).multiplyScalar(1 / Math.max(0.02, lum)).lerp(this.hemi.color.setHex(0xffe2b4), 0.45);
    this.hemi.color.lerp(this.tint, Math.min(1, lum * 14));
    this.hemi.intensity = 0.4 + 3.4 * k;
    this.lamp.intensity = 1.9 * s.lamp + s.glow * 6 + (s.powered ? 2.2 : 0);
    const pulse = s.powered ? 0.32 + 0.16 * Math.sin(s.time * 10) : 0;
    this.skinMat.emissiveIntensity = pulse + s.glow;
    this.teethMat.emissiveIntensity = s.powered ? 0.6 : 0.03;
    this.stainK = Math.max(0, this.stainK - dt / 14);
    this.teethMat.color.setRGB(1, 1, 1).lerp(this.stainColor, 0.72 * Math.min(1, this.stainK * 1.6));
    this.skinMat.color.setRGB(1, 1, 1).lerp(this.stainColor, 0.3 * Math.min(1, this.stainK * 1.6));

    const lick = s.exhausted || s.powered ? 3 : 1;
    this.tongue.position.set(0, -0.108 + Math.sin(s.time * 3.1) * 0.003 * lick, 0.2);
    this.tongue.rotation.set(0.12 + Math.sin(s.time * 2.3) * 0.02 * lick, 0, Math.sin(s.time * 1.1) * 0.03 * lick);
    this.layout();
  }

  dispose(): void {
    this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of [this.skinMat, this.fleshMat, this.teethMat]) m.dispose();
    disposeTexSet(this.skin); disposeTexSet(this.flesh);
  }
}
