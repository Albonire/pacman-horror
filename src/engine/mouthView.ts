// Bocas: huecos en un muro que siguen hacia dentro sin geometria detras. El shader traza el rayo dentro de un tramo inventado con
// las texturas del nivel, que se apaga con la distancia: el pasillo del tunel y la escalera que baja tras la puerta de salida.

import * as THREE from "three";
import { CELL, WALL_H } from "../config/constants";
import type { ThemeTextures, ThemeVisual } from "../gfx/themes";
import { LF_FOG_GLSL, LF_GLSL, lfUniforms } from "./lightField";
import { WALL_CELLS, wallPhase } from "./wallGeometry";

/** Huella de cada escalon y pendiente de la escalera. */
const TREAD = 0.34, SLOPE = 0.6;

const n = (v: number) => v.toFixed(3);

const VERT = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = `
  #define LF_STEPS 4
  uniform vec4 uMouth; // centro de la boca y direccion hacia dentro
  uniform vec3 uVoid, uGlow, uAmb, fogColor; uniform float fogDensity, uLift, uFloorScale, uGlowK, uSlope, uFade, uRail; uniform vec2 uFloorOff, uPhase;
  uniform sampler2D uWall, uFloor, uCeil, uWallGlow, uFloorGlow; varying vec3 vW;
  ${LF_GLSL}
  ${LF_FOG_GLSL}
  void main(){
    vec3 ray = normalize(vW - cameraPosition);
    vec2 inw = uMouth.zw, side = vec2(-inw.y, inw.x);
    float r = dot(ray.xz, side), v = ray.y + uSlope * dot(ray.xz, inw);
    // distancia desde la boca hasta la pared, el suelo o el techo (los dos ultimos bajan con la pendiente)
    float tw = ((r > 0.0 ? ${n(CELL / 2)} : -${n(CELL / 2)}) - dot(vW.xz - uMouth.xy, side)) / (abs(r) < 1e-4 ? 1e-4 : r);
    float tv = ((v > 0.0 ? ${n(WALL_H)} : 0.0) - vW.y) / (abs(v) < 1e-4 ? 1e-4 : v);
    float t = min(abs(tw), abs(tv)), shade = 1.0;
    vec3 p = vW + ray * t, nor, alb, glow = vec3(0.0);
    float depth = dot(p.xz - uMouth.xy, inw);
    if (abs(tw) < abs(tv)) {
      nor = vec3(side.x, 0.0, side.y) * -sign(r);
      float h = p.y + uSlope * depth;
      vec2 q = vec2((p.x * nor.z - p.z * nor.x) / ${n(CELL * WALL_CELLS)} + (r > 0.0 ? uPhase.x : uPhase.y), h / ${n(WALL_H)});
      alb = texture2D(uWall, q).rgb;
      glow = texture2D(uWallGlow, q).rgb * uGlow * uGlowK;
      // pasamanos, con su sombra debajo
      float rail = uRail * step(abs(h - 0.92), 0.034), under = uRail * smoothstep(0.17, 0.0, 0.886 - h) * step(h, 0.886);
      alb = mix(alb * (1.0 - 0.7 * under), vec3(0.16, 0.13, 0.1) * (1.0 + 1.6 * smoothstep(0.03, 0.0, abs(h - 0.937))) / uLift, rail);
      glow *= 1.0 - rail;
    } else if (v > 0.0) {
      nor = -normalize(vec3(inw.x * uSlope, 1.0, inw.y * uSlope));
      alb = texture2D(uCeil, p.xz * uFloorScale + uFloorOff).rgb;
    } else {
      nor = vec3(0.0, 1.0, 0.0);
      float edge = 0.0;
      if (uSlope > 0.0) {
        // el rayo cruza el plano de los bordes entre dos escalones y cae en la huella del de abajo
        float k = floor(depth / ${n(TREAD)});
        t = (-(k + 1.0) * ${n(TREAD)} * uSlope - vW.y) / min(ray.y, -1e-4);
        p = vW + ray * t;
        float f = dot(p.xz - uMouth.xy, inw) / ${n(TREAD)} - k;
        shade = mix(0.25, 1.0, smoothstep(0.0, 0.6, f));
        edge = smoothstep(0.76, 0.8, f) * (1.0 - smoothstep(0.93, 0.98, f));
      }
      vec2 q = vec2(p.x, -p.z) * uFloorScale + uFloorOff;
      alb = texture2D(uFloor, q).rgb;
      glow = texture2D(uFloorGlow, q).rgb * 1.2 * shade;
      // cinta de aviso gastada en cada borde
      alb = mix(alb, vec3(0.5, 0.36, 0.06) * (0.35 + alb.g) / sqrt(uLift), edge * 0.75);
    }
    vec3 toL = uBeamPos - p; float d = length(toL); toL /= d;
    vec3 lit = uBeamCol * beamProfile(dot(-toL, uBeamDir), uBeamCos) * max(0.0, dot(nor, toL)) * pow(max(d, 0.6), -1.4) * 0.318;
    // la luz de la sala entra por la boca y el haz rebota un poco en todo
    lit += lfAt(vW.xz - inw * ${n(CELL * 0.75)}).rgb * uLfGain.x * 0.4 * exp(-t * (uFade - 0.3) * 3.0) + uBeamCol * 0.006 + uAmb;
    vec3 c = uVoid * 0.5 + (alb * uLift * lit * shade + glow) * exp(-t * uFade);
    gl_FragColor = vec4(lfFogged(c, vW, length(vW - cameraPosition), fogColor, fogDensity), 1.0);
  }`;

export interface MouthShared {
  theme: ThemeVisual;
  tex: ThemeTextures;
  /** Desfase de la textura del suelo del nivel, para que siga sin costura. */
  floorOff: THREE.Vector2;
  /** Color y fuerza del brillo propio de las paredes (cambian con el tiempo). */
  wallGlow: THREE.Color;
  wallGlowK: { value: number };
  ambient: THREE.Color;
}

/** Fabrica de bocas de un nivel: comparten texturas y programa. */
export class Mouths {
  private readonly shared: Record<string, THREE.IUniform>;
  private readonly noGlow = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);

  constructor(private readonly s: MouthShared) {
    const { theme, tex } = s;
    this.noGlow.needsUpdate = true;
    this.shared = {
      uWallGlow: { value: tex.wall.emissive ?? this.noGlow }, uFloorGlow: { value: tex.floor.emissive ?? this.noGlow },
      uGlow: { value: s.wallGlow }, uGlowK: s.wallGlowK, uFloorOff: { value: s.floorOff }, uAmb: { value: s.ambient }, uLift: { value: theme.lift || 1 },
      uWall: { value: tex.wall.map }, uFloor: { value: tex.floor.map }, uCeil: { value: tex.ceiling.map }, uFloorScale: { value: 1 / (CELL * theme.floorCells) }, ...lfUniforms,
    };
  }

  /** Boca centrada en (x, z) que sigue hacia (ix, iz), con las paredes a media celda de ese eje. `stairs`: baja a oscuras. */
  make(x: number, z: number, ix: number, iz: number, stairs = false): THREE.Mesh {
    const sx = -iz, sz = ix, phase = (q: number) => wallPhase(-q * sx, -q * sz, x + q * sx * CELL, z + q * sz * CELL);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL, WALL_H), new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 },
        uMouth: { value: new THREE.Vector4(x, z, ix, iz) }, uSlope: { value: stairs ? SLOPE : 0 }, uFade: { value: stairs ? 0.46 : 0.3 },
        uRail: { value: stairs && this.s.theme.id !== "stomach" ? 1 : 0 },
        uVoid: { value: new THREE.Color(stairs ? 0 : this.s.theme.voidColor) }, uPhase: { value: new THREE.Vector2(phase(1), phase(-1)) },
      },
      vertexShader: VERT, fragmentShader: FRAG, fog: true,
    }));
    m.position.set(x, WALL_H / 2, z);
    m.rotation.y = Math.atan2(-ix, -iz);
    return m;
  }

  dispose(): void { this.noGlow.dispose(); }
}
