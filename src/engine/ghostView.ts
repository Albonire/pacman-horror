// Modelo 3D de los fantasmas: silueta clasica de sabana con dobladillo ondulante, cara en parche
// esferico, pupilas que siguen al jugador, brazos y estados (dormido, persiguiendo, asustado, comido).

import * as THREE from "three";
import { WALL_H } from "../config/constants";
import { drawGhostFace, FACE_COLORS, type FaceKind, type FaceMood } from "../gfx/faces";
import { buildCloth, foldAt, foldPhase, laceTexture } from "../gfx/ghostCloth";
import { hash2, mix, smoothstep } from "../gfx/noise";
import { disposeTexSet, makeCanvas, toTexture, type TexSet } from "../gfx/texkit";
import type { GhostMode } from "../sim/ghost";
import { applyLightField, type FieldOptions } from "./lightField";
import { emberMaterial, sharedUniforms } from "./materials";
import { curve, Sculpt } from "./sculpt";

interface Spec {
  r: number; // radio del domo
  ry: number; // radio vertical del domo
  H: number; // altura total
  hemBase: number;
  flare: number;
  waves: number;
  amp: number;
  body: [number, number, number];
  armLen: number;
  armed: boolean;
  translucent: boolean;
}

/** Brillo propio de la tela: casi nada. El volumen lo dan el campo de luz, la linterna y el contorno (`uRim`). */
const BODY_GLOW = 0.035;

const SPECS: Record<FaceKind, Spec> = {
  0: { r: 0.5, ry: 0.62, H: 2.5, hemBase: 0.18, flare: 0.1, waves: 7, amp: 0.32, body: [132, 14, 14], armLen: 1.05, armed: true, translucent: false },
  1: { r: 0.54, ry: 0.6, H: 1.95, hemBase: 0.12, flare: 0.34, waves: 9, amp: 0.2, body: [208, 148, 166], armLen: 0, armed: false, translucent: false },
  2: { r: 0.5, ry: 0.58, H: 2.15, hemBase: 0.3, flare: 0.14, waves: 11, amp: 0.46, body: [52, 150, 160], armLen: 0, armed: false, translucent: true },
  3: { r: 0.48, ry: 0.56, H: 1.95, hemBase: 0.14, flare: 0.12, waves: 5, amp: 0.1, body: [208, 124, 48], armLen: 0.72, armed: true, translucent: false },
};

const CLOTH_CACHE = new Map<number, TexSet>();
function clothTexture(kind: FaceKind): TexSet {
  let t = CLOTH_CACHE.get(kind);
  if (!t) { t = buildCloth(kind, SPECS[kind].body, SPECS[kind].waves); CLOTH_CACHE.set(kind, t); }
  return t;
}
let lace: THREE.Texture | null = null;

/**
 * Sabana sobre una cabeza: domo, hombros y una falda con pliegues de verdad que se abren hacia el bajo. `from` y `to`
 * recortan un sector (el velo de Pinky), `puff` lo separa del cuerpo y `reach` dice hasta donde baja.
 */
function sheetGeometry(sp: Spec, segs = 96, from = 0, to = Math.PI * 2, puff = 1, reach = 1): THREE.BufferGeometry {
  const domeBase = sp.H - sp.ry, D = 12, B = 15, rows = D + B + 1;
  const pos: number[] = [], uv: number[] = [], hem: number[] = [], folds: number[] = [], idx: number[] = [];
  for (let k = 0; k < rows; k++) {
    const th = (Math.min(k, D) / D) * (Math.PI / 2), t = (Math.max(0, k - D) / B) * reach;
    for (let s = 0; s <= segs; s++) {
      const phi = from + (s / segs) * (to - from), cos = Math.cos(phi), front = Math.max(0, Math.sin(phi));
      const f = foldAt(sp.waves, phi), hemY = sp.hemBase + sp.amp * (1 - Math.pow(Math.abs(Math.cos((sp.waves * foldPhase(sp.waves, phi)) / 2)), 0.65));
      let r = sp.r * puff, y = domeBase;
      if (k <= D) { r *= Math.max(0.0002, Math.sin(th)); y += sp.ry * puff * Math.cos(th); } else {
        // el pecho queda casi liso y los pliegues crecen hacia abajo
        r *= (1 + sp.flare * Math.pow(t, 1.4)) * (1 + f * 0.13 * Math.pow(t, 0.8) * (1 - 0.6 * front * (1 - t))) + (sp.armed ? 0.13 * cos * cos * Math.exp(-(((t - 0.09) / 0.11) ** 2)) : 0);
        y += (hemY - domeBase) * t;
      }
      pos.push(-cos * r, y, Math.sin(phi) * r);
      uv.push(phi / (Math.PI * 2), 1 - (k <= D ? (k / D) * 0.4 : 0.4 + t * 0.6));
      hem.push(t * t);
      folds.push(f * smoothstep(0, 0.4, t));
    }
  }
  const stride = segs + 1;
  for (let k = 0; k < rows - 1; k++) for (let s = 0; s < segs; s++) { const a = k * stride + s, c = a + stride; idx.push(a, c, a + 1, a + 1, c, c + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("aHem", new THREE.Float32BufferAttribute(hem, 1));
  g.setAttribute("aFold", new THREE.Float32BufferAttribute(folds, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // unir normales de la costura
  const n = g.getAttribute("normal") as THREE.BufferAttribute;
  if (to - from > 6.28) for (let k = 0; k < rows; k++) {
    const a = k * stride, b = a + segs;
    const nx = n.getX(a) + n.getX(b), ny = n.getY(a) + n.getY(b), nz = n.getZ(a) + n.getZ(b), l = Math.hypot(nx, ny, nz) || 1;
    n.setXYZ(a, nx / l, ny / l, nz / l);
    n.setXYZ(b, nx / l, ny / l, nz / l);
  }
  g.computeBoundingSphere();
  return g;
}

/** Brazo en los huesos: hombro, codo y muneca marcados, y una mano de dedos demasiado largos. */
function armGeometry(len: number, skin: number, nail: number, seed: number): { upper: THREE.BufferGeometry; fore: THREE.BufferGeometry; elbow: number } {
  const up = len * 0.5, lo = len * 0.55, u = new Sculpt(seed, false), f = new Sculpt(seed + 1, false), v = (k: number) => 0.8 + hash2(k, 1, seed) * 0.4;
  const flesh = (o: THREE.Color, x: number, y: number, z: number) => { o.set(skin).multiplyScalar(0.72 + 0.5 * hash2(Math.round(x * 90), Math.round(y * 60), Math.round(z * 90) + seed)); };
  u.tube(curve([[0, 0.03, 0], [0.008, -up * 0.5, 0.012], [0, -up, 0]], 10), (t) => mix(0.058, 0.027, smoothstep(0, 0.45, t)) + 0.017 * smoothstep(0.72, 1, t), flesh, 8);
  f.tube(curve([[0, 0.015, 0], [-0.006, -lo * 0.5, -0.008], [0, -lo, 0]], 10), (t) => mix(0.044, 0.021, smoothstep(0, 0.4, t)) + 0.01 * smoothstep(0.82, 1, t), flesh, 8);
  f.add(new THREE.SphereGeometry(0.046, 10, 8), flesh, { at: [0, -lo - 0.035, 0.002], scale: [1, 1.2, 0.5] }, [0.3, 0.3]);
  for (let k = 0; k < 5; k++) {
    const thumb = k === 4, x = thumb ? 0.042 : (k - 1.5) * 0.023, l = thumb ? 0.13 : (0.2 + 0.03 * (1.5 - Math.abs(k - 1.5))) * v(k), y0 = -lo - (thumb ? 0.02 : 0.075);
    f.tube(curve([[x, y0, 0], [x * 1.7, y0 - l * 0.42, 0.024], [x * 2.1, y0 - l * 0.8, 0.012], [x * 2.0, y0 - l * 1.25, -0.03]], 10),
      (t) => (t < 0.72 ? 0.0105 + 0.003 * Math.exp(-(((t - 0.38) / 0.06) ** 2)) : mix(0.0095, 0.0008, (t - 0.72) / 0.28)), (o, _x, y) => { if (y < y0 - l * 0.88) o.set(nail); else o.set(skin).multiplyScalar(0.85); }, 6);
  }
  return { upper: u.geometry(), fore: f.geometry(), elbow: up };
}

const FACE_CACHE = new Map<string, THREE.CanvasTexture>();
function faceTexture(kind: FaceKind, mood: FaceMood): THREE.CanvasTexture {
  const key = kind + mood;
  let t = FACE_CACHE.get(key);
  if (!t) {
    const { c, ctx } = makeCanvas(512, 512);
    drawGhostFace(ctx, kind, mood, 512, true);
    t = toTexture(c, true, false);
    t.anisotropy = 8;
    FACE_CACHE.set(key, t);
  }
  return t;
}

export function disposeFaceCache(): void {
  for (const t of FACE_CACHE.values()) t.dispose();
  FACE_CACHE.clear();
  for (const t of CLOTH_CACHE.values()) disposeTexSet(t);
  CLOTH_CACHE.clear();
  lace?.dispose();
  lace = null;
}

/** Postura de una aparicion. Los fantasmas de verdad no llevan: se mueven segun lo que hagan. */
export type GhostPose = "still" | "walk" | "peek" | "hang" | "lunge";

/** Lo minimo que la vista necesita de un fantasma (la simulacion o una aparicion falsa). */
export interface GhostLike {
  mode: GhostMode;
  x: number;
  z: number;
  yaw: number;
  startled: boolean;
  frozen: boolean;
  stun?: number;
  /** Segundos que le quedan de mirar al jugador al que acaba de descubrir: quieto del todo, con el cuello torcido. */
  stare?: number;
  /** Con postura, `yaw` manda siempre: puede dar la espalda o cruzar de perfil. */
  pose?: GhostPose;
  /** Radianes que ladea la cabeza; asomada o colgando, los que se inclina el cuerpo entero. */
  roll?: number;
  mood?: FaceMood;
  /** Metros que le faltan por caer cuando cuelga del techo. */
  lift?: number;
  /** Altura a la que baja la cara de cerca (por defecto, la de Pac-Man de pie). */
  faceAt?: number;
  /** Recien puesta: se coloca de golpe, sin girar desde donde mirase la vez anterior. */
  fresh?: boolean;
}

/**
 * La tela sigue al cuerpo: la cabeza se ladea sobre el cuello (`uBend.x`, a la altura `uJoint.x`) y el torso se echa hacia
 * delante desde la cintura (`uBend.y`, a la altura `uJoint.y`). Al agacharse (`uBend.z` metros) la falda se arruga contra el suelo.
 */
const BEND_PARS = `uniform vec3 uBend;
uniform vec2 uJoint;
vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
float tiltAt(float y) { return uBend.x * smoothstep(-0.26, 0.1, y - uJoint.x); }
float stoopAt(float y) { return uBend.y * smoothstep(-0.4, 0.35, y - uJoint.y); }`;
const BEND_NORMAL = `#include <beginnormal_vertex>
  objectNormal.xy = turn(objectNormal.xy, tiltAt(position.y));
  objectNormal.yz = turn(objectNormal.yz, stoopAt(position.y));`;
const BEND_POS = `transformed.xy = turn(transformed.xy - vec2(0.0, uJoint.x), tiltAt(position.y)) + vec2(0.0, uJoint.x);
  transformed.yz = turn(transformed.yz - vec2(uJoint.y, 0.0), stoopAt(position.y)) + vec2(uJoint.y, 0.0);
  { float k = clamp(position.y / uJoint.y, 0.0, 1.0); transformed.y -= uBend.z * k; transformed.xz *= 1.0 + uBend.z * 0.55 * k * (1.0 - k); }`;
/** Encorvado del todo: radianes que se inclina, y altura a la que deja la cara (la camara va a la de Pac-Man). */
const STOOP = 0.28, FACE_LOW = 1.16;
/** A un palmo se dobla y baja un poco mas, sin acercarse mas de la cuenta: si no, delante solo queda sabana. */
const CLOSER = { lean: 0.2, face: 0.26, back: 0.34 };

type Phase = "dormant" | "startled" | "hunt" | "frightened" | "eaten" | "frozen";

export class GhostView {
  readonly group = new THREE.Group();
  readonly kind: FaceKind;
  private sp: Spec;
  private body: THREE.Mesh;
  private bodyMat: THREE.MeshStandardMaterial;
  /** De la cintura para arriba: se inclina entero. */
  private readonly torso = new THREE.Group();
  /** Cara y pupilas: giran juntas sobre el cuello. */
  private readonly head = new THREE.Group();
  private readonly armGroup = new THREE.Group();
  private readonly waist: number;
  /** 0..1: cuanto se ha encorvado hacia el jugador. */
  private stoop = 0;
  /** Piel y mangas, para apagarlas en las siluetas. */
  private limbs: { mat: THREE.MeshStandardMaterial; hue: number }[] = [];
  private cloth: TexSet;
  private patch: THREE.Mesh;
  private patchMat: THREE.MeshStandardMaterial;
  private pupils: THREE.Mesh[] = [];
  private pupilMat: THREE.MeshBasicMaterial;
  private readonly pupilHue = new THREE.Color();
  private eyeBalls: THREE.Group;
  private arms: { root: THREE.Group; fore: THREE.Group }[] = [];
  private extras = new THREE.Group();
  private orbs: THREE.Mesh[] = [];
  private readonly tmpC = new THREE.Color();
  private uniforms = {
    uTime: sharedUniforms.uTime, uWaves: { value: 7 }, uSway: { value: 1 }, uTremble: { value: 0 },
    /** Color del contorno y del resplandor que sube desde el bajo de la sabana. */
    uRim: { value: new THREE.Color(0, 0, 0) },
    uInner: { value: 0 },
    /** Cabeza ladeada, torso inclinado y metros que se agacha; alturas del cuello y de la cintura. */
    uBend: { value: new THREE.Vector3() }, uJoint: { value: new THREE.Vector2(1, 1) },
  };
  private phase: Phase = "dormant";
  private yawSmooth = 0;
  private yawInit = false;
  private mood: FaceMood = "calm";
  private bob = Math.random() * 6.28;
  private lookT = { x: 0, y: 0 };
  /** Segundos que lleva quieto porque lo miran, y hacia que lado ladea la cabeza. */
  private stared = 0;
  private side = 1;
  readonly glowColor: THREE.Color;
  private ghostly = 1;
  /** Intensidad de luz que desea este fantasma (la asigna el Game a una luz de la reserva). */
  lightIntensity = 0;
  alertness = 0; // 0..1 cuanto lo "ve" el jugador, para audio/efectos

  constructor(kind: FaceKind, field: FieldOptions = { dir: true, steps: 3 }) {
    this.kind = kind;
    const sp = SPECS[kind];
    this.sp = sp;
    this.glowColor = new THREE.Color(FACE_COLORS[kind].glow);
    this.cloth = clothTexture(kind);
    this.uniforms.uWaves.value = sp.waves;
    const neck = sp.H - sp.ry - 0.1;
    this.waist = sp.H * 0.46;
    this.uniforms.uJoint.value.set(neck, this.waist);
    this.torso.position.y = this.waist;
    this.torso.add(this.head, this.armGroup);
    this.head.position.y = neck - this.waist;
    this.group.rotation.order = "YXZ"; // primero hacia donde mira; luego, inclinado hacia delante o de lado

    this.bodyMat = new THREE.MeshStandardMaterial({
      map: this.cloth.map, normalMap: this.cloth.normal, roughnessMap: this.cloth.rough, roughness: 1,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(FACE_COLORS[kind].glow).multiplyScalar(BODY_GLOW), emissiveIntensity: 1,
      transparent: sp.translucent, opacity: sp.translucent ? 0.8 : 1,
    });
    this.bodyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uWaves = this.uniforms.uWaves;
      shader.uniforms.uSway = this.uniforms.uSway;
      shader.uniforms.uTremble = this.uniforms.uTremble;
      shader.uniforms.uRim = this.uniforms.uRim;
      shader.uniforms.uInner = this.uniforms.uInner;
      shader.uniforms.uBend = this.uniforms.uBend;
      shader.uniforms.uJoint = this.uniforms.uJoint;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aHem, aFold;\nvarying float vHem;\nvarying float vFold;\nuniform float uTime, uWaves, uSway, uTremble;\n" + BEND_PARS)
        .replace("#include <beginnormal_vertex>", BEND_NORMAL)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vHem = aHem; vFold = aFold;
          float ang = atan(position.z, -position.x);
          float w = sin(uTime * 3.4 + ang * uWaves * 0.5 + aHem * 2.0);
          transformed.y += w * 0.07 * aHem * uSway;
          // el aire baja por la falda hinchando los pliegues
          transformed.xz += normal.xz * sin(uTime * 2.6 + ang * 3.0 + position.y * 3.2) * 0.032 * aHem * uSway;
          transformed.x += sin(uTime * 1.7 + position.y * 2.0) * 0.045 * aHem * uSway + sin(uTime * 41.0 + position.y * 9.0) * 0.02 * aHem * uTremble;
          transformed.z += cos(uTime * 1.3 + position.y * 2.4) * 0.045 * aHem * uSway + cos(uTime * 37.0 + position.y * 8.0) * 0.02 * aHem * uTremble;
          ${BEND_POS}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vHem;\nvarying float vFold;\nuniform vec3 uRim;\nuniform float uInner;")
        .replace("#include <map_fragment>", `#include <map_fragment>
          // la altura viaja en el alfa: cero es un roto. El fondo de los pliegues recoge menos luz
          if (sampledDiffuseColor.a < 0.1) discard;
          diffuseColor.a = opacity;
          diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(-0.9, 0.6, vFold);`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          {
            float facing = abs(dot(normalize(vViewPosition), normal));
            float rim = pow(1.0 - facing, 3.2);
            totalEmissiveRadiance += uRim * (rim + uInner * vHem * vHem * (0.35 + 0.65 * hemFace()));
          }`)
        .replace("void main() {", "float hemFace() { return gl_FrontFacing ? 0.25 : 1.0; }\nvoid main() {");
    };
    this.bodyMat.customProgramCacheKey = () => "ghostbody5";
    this.body = new THREE.Mesh(sheetGeometry(sp), this.bodyMat);
    this.body.castShadow = true;
    this.group.add(this.body);

    // parche de la cara sobre el domo
    const A = 1.95, th0 = 0.42, dth = 1.18;
    const patchGeo = new THREE.SphereGeometry(sp.r * 1.012, 28, 20, Math.PI / 2 - A / 2, A, th0, dth);
    this.patchMat = new THREE.MeshStandardMaterial({
      map: faceTexture(kind, "calm"), transparent: true, roughness: 0.55,
      emissive: kind === 2 ? 0xffffff : 0x000000, emissiveMap: kind === 2 ? faceTexture(kind, "calm") : null, emissiveIntensity: kind === 2 ? 0.9 : 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.patch = new THREE.Mesh(patchGeo, this.patchMat);
    this.patch.scale.y = sp.ry / sp.r;
    this.patch.position.y = sp.H - sp.ry - neck;
    this.head.add(this.patch);
    this.group.add(this.torso);

    // pupilas brillantes en las cuencas. Inky las lleva pintadas en la textura: las suyas son tres brasas que solo se
    // encienden de lejos, cuando la cara ya no se distingue
    this.pupilMat = emberMaterial(0xffffff);
    this.pupilHue.copy(this.glowColor).multiplyScalar(1.2).lerp(new THREE.Color(1, 0.86, 0.7), 0.3);
    {
      const sockets: [number, number][] = kind === 2 ? [[256, 130], [200, 235], [312, 235]] : [[170, 205], [342, 205]];
      for (const [cx, cy] of sockets) {
        const phi = Math.PI / 2 - A / 2 + (cx / 512) * A;
        const th = th0 + (cy / 512) * dth;
        const px = -Math.cos(phi) * Math.sin(th) * sp.r * 1.03;
        const py = Math.cos(th) * sp.ry * 1.03 + (sp.H - sp.ry) - neck;
        const pz = Math.sin(phi) * Math.sin(th) * sp.r * 1.03;
        const pu = new THREE.Mesh(new THREE.SphereGeometry(kind === 1 ? 0.035 : kind === 2 ? 0.03 : 0.05, 10, 8), this.pupilMat);
        pu.position.set(px, py, pz);
        pu.userData.baseX = px;
        this.pupils.push(pu);
        this.head.add(pu);
      }
    }

    // modo "comido": solo dos globos oculares
    this.eyeBalls = new THREE.Group();
    for (const sx of [-1, 1]) {
      const e = new Sculpt(7 + sx, false), iris = this.glowColor.clone().multiplyScalar(1.6);
      // el polo de la esfera mira al frente: ahi se juntan los anillos y el iris sale nitido
      e.add(new THREE.SphereGeometry(0.12, 28, 44).rotateX(Math.PI / 2), (o, x, y, z) => {
        const a = Math.acos(Math.min(1, z / 0.12)), n = hash2(Math.round(Math.atan2(y, x) * 4.456), 3, 5);
        if (a < 0.3) o.setRGB(0.01, 0.005, 0.005); else if (a < 0.56) o.copy(iris).multiplyScalar(0.5 + n * 0.7);
        else o.setRGB(0.95, 0.9, 0.8).lerp(this.tmpC.setRGB(0.6, 0.06, 0.05), smoothstep(1.1, 2.4, a + n * 0.7));
      }, { at: [sx * 0.16, 0, 0], rot: [0, sx * 0.06, 0] }, [1, 1]);
      // el nervio arrastra detras
      e.tube(curve([[sx * 0.16, 0, -0.1], [sx * 0.15, -0.05, -0.24], [sx * 0.19, -0.02, -0.38], [sx * 0.13, -0.12, -0.55]], 14), (t) => 0.026 - 0.021 * t, (o) => { o.setRGB(0.5, 0.05, 0.05); }, 6);
      const mat = emberMaterial(0xffffff);
      mat.vertexColors = true;
      this.eyeBalls.add(new THREE.Mesh(e.geometry(), mat));
    }
    this.eyeBalls.position.y = 1.2;
    this.eyeBalls.visible = false;
    this.group.add(this.eyeBalls);

    this.buildExtras(kind);
    this.group.add(this.extras);
    applyLightField(this.group, field);
    this.setPhase("dormant", true);
  }

  private buildExtras(kind: FaceKind): void {
    const sp = this.sp;
    if (sp.armed) {
      const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }), sleeve = new THREE.MeshStandardMaterial({ map: this.cloth.map, normalMap: this.cloth.normal, color: 0xc4c0c0, roughness: 0.85, side: THREE.DoubleSide });
      this.limbs = [{ mat: skin, hue: 0xffffff }, { mat: sleeve, hue: 0xc4c0c0 }];
      const arm = armGeometry(sp.armLen, kind === 0 ? 0x3a1a15 : 0x5a3d28, kind === 0 ? 0x0c0606 : 0xd8c8a0, 90 + kind);
      // manga de la misma tela, con el hombro redondo y el bajo hecho jirones
      const cuff = new THREE.LatheGeometry([[0.004, 0.075], [0.05, 0.062], [0.082, 0.02], [0.088, -0.08], [0.1, -0.5], [0.122, -0.86], [0.135, -1.08]].map(([r, y]) => new THREE.Vector2(r, y > 0 ? y : y * arm.elbow)), 24), p = cuff.attributes.position, uv = cuff.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        const t = Math.max(0, -p.getY(i) / arm.elbow), a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.17 * t * Math.cos(a * 5 + 1);
        p.setXYZ(i, p.getX(i) * k, p.getY(i) - (t > 1 ? 0.15 * hash2((Math.round(a * 3.82) + 24) % 24, 2, kind) : 0), p.getZ(i) * k);
        uv.setXY(i, 0.52 + uv.getX(i) * 0.4, 0.62 - t * 0.2);
      }
      cuff.computeVertexNormals();
      for (const sx of [-1, 1]) {
        const root = new THREE.Group(), fore = new THREE.Group();
        root.position.set(sx * sp.r * 0.97, sp.H - sp.ry - 0.15 - this.waist, 0.02);
        const up = new THREE.Mesh(arm.upper, skin), rag = new THREE.Mesh(cuff, sleeve);
        up.castShadow = rag.castShadow = true;
        fore.position.y = -arm.elbow;
        fore.add(new THREE.Mesh(arm.fore, skin));
        fore.scale.x = sx; // el pulgar, hacia dentro
        root.add(up, rag, fore);
        this.armGroup.add(root);
        this.arms.push({ root, fore });
      }
    }
    if (kind === 1) {
      // velo de novia: cae desde la coronilla y deja la cara al aire
      lace ??= laceTexture();
      const open = 1.0, geo = sheetGeometry(sp, 60, Math.PI / 2 + open, Math.PI * 2.5 - open, 1.075, 0.62), uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 7, uv.getY(i) * 5);
      const veil = new THREE.MeshStandardMaterial({ map: lace, transparent: true, opacity: 0.85, side: THREE.DoubleSide, roughness: 0.85, depthWrite: false });
      veil.onBeforeCompile = (shader) => {
        shader.uniforms.uBend = this.uniforms.uBend;
        shader.uniforms.uJoint = this.uniforms.uJoint;
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\n" + BEND_PARS)
          .replace("#include <beginnormal_vertex>", BEND_NORMAL).replace("#include <begin_vertex>", "#include <begin_vertex>\n  " + BEND_POS);
      };
      veil.customProgramCacheKey = () => "ghostveil2";
      this.extras.add(new THREE.Mesh(geo, veil));
    }
    if (kind === 2) {
      // gotas que no terminan de caer
      const drop = new THREE.SphereGeometry(0.06, 14, 10), mat = emberMaterial(0x7fe6e8);
      mat.transparent = true; mat.opacity = 0.8; mat.blending = THREE.AdditiveBlending; mat.depthWrite = false;
      for (let i = 0; i < 3; i++) { const o = new THREE.Mesh(drop, mat); this.extras.add(o); this.orbs.push(o); }
    }
  }

  private setMood(m: FaceMood): void {
    if (m === this.mood) return;
    this.mood = m;
    const t = faceTexture(this.kind, m);
    this.patchMat.map = t;
    if (this.kind === 2) this.patchMat.emissiveMap = t;
    this.patchMat.needsUpdate = true;
  }

  private setPhase(p: Phase, force = false): void {
    if (p === this.phase && !force) return;
    this.phase = p;
    const showBody = p !== "eaten";
    this.body.visible = showBody;
    this.patch.visible = showBody;
    this.extras.visible = this.armGroup.visible = showBody;
    for (const pu of this.pupils) pu.visible = showBody && p !== "dormant";
    this.eyeBalls.visible = p === "eaten";
    const frightened = p === "frightened";
    this.bodyMat.color.set(frightened ? 0x3a4cc8 : 0xffffff);
    this.bodyMat.emissive.copy(frightened ? new THREE.Color(0x2030a0) : new THREE.Color(FACE_COLORS[this.kind].glow).multiplyScalar(BODY_GLOW));
    this.bodyMat.emissiveIntensity = frightened ? 0.35 : 1;
    this.uniforms.uTremble.value = frightened ? 1 : 0;
    this.uniforms.uSway.value = p === "frozen" ? 0.15 : p === "dormant" ? 0.35 : 1;
    this.setMood(p === "dormant" ? "calm" : p === "frightened" ? "scared" : p === "hunt" || p === "startled" ? "angry" : "calm");
  }

  private nearestWrap(a: number, b: number): number {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  /**
   * Sincroniza el modelo con la simulacion. `px, pz` posicion del jugador; `frightLow` true en los
   * ultimos segundos del poder (parpadeo).
   */
  update(dt: number, time: number, g: GhostLike, px: number, pz: number, frightLow: boolean): void {
    const dx = px - g.x, dz = pz - g.z;
    const dist = Math.hypot(dx, dz);

    // fase visual
    let phase: Phase;
    const mode: GhostMode = g.mode;
    if (mode === "eaten") phase = "eaten";
    else if (mode === "frightened") phase = "frightened";
    else if (mode === "dormant") phase = g.startled ? "startled" : "dormant";
    else phase = g.pose === "lunge" ? "hunt" : g.pose || g.frozen || (g.stun ?? 0) > 0 || (g.stare ?? 0) > 0 ? "frozen" : "hunt";
    this.setPhase(phase);
    const { pose } = g, hang = pose === "hang", spotting = !pose && phase === "frozen" && !g.frozen && (g.stare ?? 0) > 0;
    // gritar cuando esta cerca y es peligroso
    if (pose) this.setMood(g.mood ?? "calm");
    else if (spotting) this.setMood("angry");
    else if (phase === "hunt" && dist < 6.5) this.setMood("scream");
    else if (phase === "hunt") this.setMood("angry");
    else if (phase === "frozen") this.setMood(dist < 8 ? "scream" : "calm");
    else if (phase === "startled") this.setMood("angry");

    // posicion y orientacion
    this.bob += dt * (spotting ? 0 : phase === "dormant" ? 0.9 : 2.2);
    // una aparicion no flota: pisa, o cuelga del techo
    const y = hang ? WALL_H + 0.2 + (g.lift ?? 0) : pose === "walk" ? 0.02 + 0.05 * Math.abs(Math.sin(time * 5.2)) : pose ? 0.03
      : (this.kind === 2 ? 0.28 : 0.12) + Math.sin(this.bob) * (phase === "dormant" ? 0.02 : 0.07);
    const shake = phase === "frightened" ? 0.012 : 0;
    const close = pose || (phase !== "hunt" && phase !== "frozen") ? 0 : this.stoop * (1 - smoothstep(1.1, 2.4, dist)), back = (CLOSER.back * close) / (dist || 1);
    this.group.position.set(g.x + Math.sin(time * 41) * shake - dx * back, y * (1 - 0.8 * this.stoop), g.z + Math.cos(time * 37) * shake - dz * back);
    let targetYaw = g.yaw;
    if (!pose && (phase === "dormant" || phase === "startled" || phase === "frozen" || dist < 6)) targetYaw = Math.atan2(dx, dz);
    const fresh = !this.yawInit || !!g.fresh;
    if (fresh) { this.yawSmooth = targetYaw; this.yawInit = true; g.fresh = false; }
    const turn = this.nearestWrap(this.yawSmooth, targetYaw);
    this.yawSmooth += turn * Math.min(1, dt * (phase === "frozen" ? 20 : 7));
    // de cerca se echa encima, con los brazos por delante
    const reach = pose === "lunge" ? 1 : phase === "hunt" && !pose ? 1 - smoothstep(1.8, 5.2, dist) : 0;
    // y se encorva hasta ponerle la cara delante: de pie, a dos metros, a Pac-Man solo le llega la sabana
    const low = hang || pose === "peek" || pose === "walk" || (phase !== "hunt" && phase !== "frozen") ? 0 : 1 - smoothstep(1.9, 4.8, dist);
    if (fresh) this.stoop = low; else this.stoop += (low - this.stoop) * Math.min(1, dt * (phase === "frozen" && !pose ? 1.2 : 9));
    const bodyRoll = pose === "peek" || hang ? g.roll ?? 0 : 0;
    this.group.rotation.set(0, this.yawSmooth, bodyRoll + (hang ? Math.PI : 0));
    // el que se queda quieto porque lo miran va ladeando la cabeza
    if (phase !== "frozen" || pose) this.stared = 0;
    else { if (!this.stared) this.side = Math.random() < 0.5 ? -1 : 1; this.stared += dt; }
    const tilt = pose ? (bodyRoll ? bodyRoll * -0.35 : g.roll ?? 0) : 0.5 * this.side * (spotting ? 0.9 : smoothstep(0.7, 3.2, this.stared));
    const twitch = phase === "frozen" && hash2(Math.floor(time * 11), this.kind, 5) < 0.045 ? 0.07 : 0;
    const b = this.uniforms.uBend.value, lean = STOOP + CLOSER.lean * close, bentFace = this.waist + (this.faceY - this.waist) * Math.cos(lean);
    const sink = Math.min(this.waist * 0.87, Math.max(0, bentFace - (g.faceAt ?? FACE_LOW - CLOSER.face * close))) * this.stoop;
    this.bend(b.x + (tilt + twitch - b.x) * Math.min(1, dt * (pose || twitch || spotting ? 26 : 7)), lean * this.stoop + 0.07 * reach * (1 - this.stoop), sink);

    // escala
    const baseScale = phase === "frightened" ? 0.88 : hang ? 2.5 / this.sp.H : 1;
    let sc = baseScale;
    if (phase === "startled") sc = 1 + Math.sin(time * 40) * 0.015;
    this.group.scale.setScalar(sc);
    // en 'comido' solo flotan los ojos
    if (phase === "eaten") {
      this.eyeBalls.position.y = 1.0 + Math.sin(time * 6) * 0.1;
    }

    // pupilas siguen al jugador (en el espacio local del fantasma)
    const localYaw = Math.atan2(dx, dz) - this.yawSmooth;
    const lx = Math.sin(this.nearestWrap(0, localYaw)) * 0.012;
    this.lookT.x += (lx - this.lookT.x) * Math.min(1, dt * 10);
    // de lejos el ojo es lo unico que llega: crece con la distancia para no quedarse en un pixel, y de vez en cuando parpadea
    const far = smoothstep(4.5, 15, dist), shut = far > 0.05 && (time * 0.21 + this.kind * 0.37) % 1 > 0.975;
    for (const [i, pu] of this.pupils.entries()) {
      pu.position.x += (pu.userData.baseX + this.lookT.x - pu.position.x) * 0.5;
      const pulse = phase === "hunt" ? 1 + 0.25 * Math.sin(time * 9 + i) : phase === "frightened" ? 0.55 : phase === "startled" ? 1.4 : spotting ? 1.6 : 1;
      const size = pulse * (this.kind === 2 ? far * 3.6 : 1 + far * (this.kind === 1 ? 2.2 : 1.3));
      pu.scale.set(size, shut ? size * 0.12 : size, size);
      if (this.kind === 2) pu.visible = far > 0.02 && phase !== "eaten" && phase !== "dormant";
    }
    this.pupilMat.color.copy(this.pupilHue).multiplyScalar(phase === "frightened" ? 0.9 : phase === "dormant" ? 0 : 2.6 + far * 1.6 + (phase === "hunt" ? Math.sin(time * 7) * 0.5 : 0));

    // brazos
    for (let i = 0; i < this.arms.length; i++) {
      const a = this.arms[i];
      const s = i === 0 ? -1 : 1;
      if (hang) {
        // le cuelgan hacia el suelo, por encima de la cabeza
        a.root.rotation.set(Math.PI - 0.12 + Math.sin(time * 1.6 + i) * 0.06, 0, s * 0.14);
        a.fore.rotation.set(0.12 + twitch * 3, 0, 0);
      } else if (pose === "peek") {
        // la mano del lado al que se inclina agarra la esquina
        const grips = s * bodyRoll < 0;
        a.root.rotation.set(grips ? -0.5 : 0.05, 0, s * (grips ? 1.15 : 0.08));
        a.fore.rotation.set(grips ? -0.95 : 0.1, 0, 0);
      } else if (pose === "still" || pose === "walk" || spotting) {
        // los brazos le cuelgan, demasiado largos
        const low = Math.min(0.85, sink); // agachado le llegarian al suelo: codos atras y manos por delante
        a.root.rotation.set(0.03 + low * 0.9 + (pose === "walk" ? Math.sin(time * 5.2 + i * Math.PI) * 0.22 : 0), 0, s * (0.07 + low * 0.25));
        a.fore.rotation.set(-0.06 - low * 2.6 - twitch * 4, 0, 0);
      } else if (phase === "frozen") {
        // pose de "no me mires": brazos al frente, rigidos
        a.root.rotation.set(-1.45, 0, s * 0.18);
        a.fore.rotation.set(-0.2, 0, 0);
      } else if (phase === "hunt") {
        const sw = Math.sin(time * 5 + i * 3.1);
        a.root.rotation.set(mix(-0.25 + sw * 0.35, -1.5 + Math.sin(time * 8 + i * 2) * 0.12, reach), 0, s * mix(0.2 + 0.1 * Math.sin(time * 3.3), 0.1, reach));
        a.fore.rotation.set(mix(-0.2 - Math.abs(sw) * 0.25, -0.12, reach), 0, 0);
      } else if (phase === "frightened") {
        a.root.rotation.set(-2.5, 0, s * 0.6 + Math.sin(time * 44) * 0.1);
        a.fore.rotation.set(-0.5, 0, 0);
      } else {
        a.root.rotation.set(0.05 + Math.sin(time * 0.9 + i) * 0.04, 0, s * 0.12);
        a.fore.rotation.set(0.1, 0, 0);
      }
    }
    for (let i = 0; i < this.orbs.length; i++) {
      const ang = time * (1.4 + i * 0.4) + i * 2.1;
      this.orbs[i].position.set(Math.cos(ang) * 0.7, 0.9 + Math.sin(time * 2 + i) * 0.5 + i * 0.4, Math.sin(ang) * 0.7);
    }

    // transparencias: parpadeo del poder
    const blink = phase === "frightened" && frightLow ? (Math.sin(time * 16) > 0 ? 1 : 0) : 0;
    this.bodyMat.emissiveIntensity = phase === "frightened" ? 0.35 + blink * 1.6 : 1;
    if (phase === "frightened" && frightLow) this.bodyMat.color.set(blink ? 0xffffff : 0x3a4cc8);

    // sombra: cuerpo negro sin cara ni brillo propio; solo los ojos delatan que mira
    if (this.shadow) {
      this.bodyMat.color.set(0x000000);
      this.bodyMat.emissive.set(0x0e0304); // reborde rojo muy tenue: se adivina el contorno en la oscuridad
      this.bodyMat.emissiveIntensity = 1;
      this.uniforms.uRim.value.setRGB(0.05, 0.006, 0.008);
      this.uniforms.uInner.value = 0;
      this.patch.visible = false;
      this.extras.visible = false;
      this.lightIntensity = 0;
      return;
    }

    // luz deseada
    let li = 0;
    if (phase === "hunt" || spotting) li = 5.5;
    else if (phase === "startled") li = 8 + Math.sin(time * 50) * 4;
    else if (phase === "frightened") li = 2.5;
    else if (phase === "frozen") li = 3;
    else if (phase === "dormant") li = 0.6;
    this.lightIntensity = li;
    // contorno: del color del fantasma, mas vivo cuando caza; azul y palpitante cuando huye
    const rim = phase === "hunt" ? 0.5 + 0.1 * Math.sin(time * 7) : phase === "startled" || spotting ? 0.9 : phase === "frozen" ? 0.4 : phase === "frightened" ? 0.8 + blink : 0.12;
    if (phase === "frightened") this.uniforms.uRim.value.setRGB(0.16, 0.24, 1).multiplyScalar(rim);
    else this.uniforms.uRim.value.copy(this.glowColor).multiplyScalar(rim * this.ghostly);
    this.uniforms.uInner.value = phase === "hunt" ? 0.9 : phase === "startled" ? 1.4 : 0.45;
  }

  /** Altura del centro de la cara respecto al suelo del fantasma. */
  get faceY(): number { return this.sp.H - this.sp.ry * 0.62; }

  /** Coloca cabeza, torso y cintura, los de la tela y los que cuelgan de ella. */
  private bend(tilt: number, stoop: number, sink: number): void {
    this.uniforms.uBend.value.set(tilt, stoop, sink);
    this.head.rotation.z = tilt;
    this.torso.rotation.x = stoop;
    this.torso.position.y = this.waist - sink;
  }

  /** Fuerza el modo grito y lo pone derecho (para el susto de muerte, que coloca la cara a mano). */
  forceScream(): void { this.stoop = 0; this.bend(0, 0, 0); this.group.rotation.x = this.group.rotation.z = 0; this.setPhase("hunt"); this.setMood("scream"); this.lightIntensity = 2.2; }

  private shadow = false;

  /** Silueta negra con solo los ojos visibles (aparicion "sombra" del director). */
  setShadow(on: boolean): void {
    if (on === this.shadow) return;
    this.shadow = on;
    for (const l of this.limbs) l.mat.color.setHex(on ? 0x000000 : l.hue);
    if (!on) this.setPhase(this.phase, true); // restaura colores y cara
  }

  /** Opacidad global (1 = solido). Se usa en las apariciones del director de sustos. */
  setGhostly(a: number): void {
    if (Math.abs(a - this.ghostly) < 0.01) return;
    this.ghostly = a;
    const solid = a >= 0.99;
    this.bodyMat.transparent = solid ? this.sp.translucent : true;
    this.bodyMat.opacity = solid ? (this.sp.translucent ? 0.8 : 1) : a * 0.85;
    this.bodyMat.depthWrite = solid;
    this.patchMat.opacity = a;
    this.pupilMat.transparent = !solid;
    this.pupilMat.opacity = a;
    this.bodyMat.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else if (mat) mat.dispose();
    });
  }
}
