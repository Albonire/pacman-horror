import * as THREE from "three";
import type { TexSet } from "../gfx/texkit";

export const sharedUniforms = {
  uTime: { value: 0 },
};

interface MacroOpts {
  scale?: number; // frecuencia espacial del ruido macro
  strength?: number; // 0..1
  vertical?: boolean; // incluye la altura (paredes)
  /** Detalle de alta frecuencia (0..1) que se desvanece con la distancia a la camara. */
  detail?: number;
}

/** Anade variacion de color de baja frecuencia en espacio mundo para disimular el tileado. */
export function addMacroVariation(mat: THREE.MeshStandardMaterial, opts: MacroOpts = {}): void {
  const scale = opts.scale ?? 0.16;
  const strength = opts.strength ?? 0.35;
  const vertical = opts.vertical ? "1" : "0";
  const detail = opts.detail ?? 0;
  // el detalle fino solo se ve de cerca: a distancia produce aliasing con el mipmap
  const detailBlock = detail > 0
    ? `{
        float mdist = distance(vMacroPos, cameraPosition);
        float nearK = 1.0 - smoothstep(3.0, 12.0, mdist);
        float dv = mNoise(mp * 6.3 + 3.0) * 0.6 + mNoise(mp * 14.7 + 17.0) * 0.4;
        diffuseColor.rgb *= 1.0 + (dv - 0.5) * ${(detail * 2).toFixed(3)} * nearK;
      }`
    : "";
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vMacroPos;`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 macroP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          macroP = instanceMatrix * macroP;
        #endif
        vMacroPos = (modelMatrix * macroP).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vMacroPos;
        float mHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float mNoise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          vec2 mp = ${vertical} == 1 ? vec2(vMacroPos.x + vMacroPos.z, vMacroPos.y * 0.6) : vMacroPos.xz;
          float mv = mNoise(mp * ${scale.toFixed(3)}) * 0.6 + mNoise(mp * ${(scale * 4.1).toFixed(3)} + 11.0) * 0.4;
          diffuseColor.rgb *= 1.0 - ${strength.toFixed(3)} + ${strength.toFixed(3)} * 2.0 * mv;
          ${detailBlock}
        }`,
      );
  };
  mat.customProgramCacheKey = () => `macro_${scale}_${strength}_${vertical}_${detail}`;
}

export function surfaceMaterial(
  t: TexSet,
  repeat: [number, number],
  extra: THREE.MeshStandardMaterialParameters = {},
  macro?: MacroOpts,
  normalScale = 1,
  /** Calidad baja: relieve y brillo salen de la altura que viaja en el alfa del color (dos lecturas de textura menos). */
  lite?: LiteLook,
): THREE.MeshStandardMaterial {
  for (const tex of lite ? [t.map] : [t.map, t.normal, t.rough]) tex.repeat.set(repeat[0], repeat[1]);
  const m = new THREE.MeshStandardMaterial({
    map: t.map,
    ...(lite ? {} : { normalMap: t.normal, roughnessMap: t.rough }),
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughness: 1,
    metalness: 0,
    ...extra,
  });
  if (t.emissive) {
    m.emissiveMap = t.emissive;
    t.emissive.repeat.set(repeat[0], repeat[1]);
    if (!extra.emissive) m.emissive = new THREE.Color(0xffffff);
    if (extra.emissiveIntensity === undefined) m.emissiveIntensity = 1.2;
  }
  if (macro) addMacroVariation(m, lite ? { ...macro, detail: 0 } : macro);
  if (lite) addLiteRelief(m, lite);
  return m;
}

/** Aspecto de una superficie en calidad baja. */
export interface LiteLook {
  /** Rugosidad en lo hondo (juntas, grietas) y en lo alto (la cara del azulejo). */
  deep: number;
  high: number;
  /** Altura del relieve, en unidades del mundo. */
  bump: number;
  /** Alturas entre las que se pasa de lo hondo a lo alto. */
  band?: readonly [number, number];
}

/**
 * Relieve de Mikkelsen con la altura que ya se leyo junto al color: las derivadas de pantalla dan la pendiente, asi que
 * no cuesta ancho de banda (el cuello de botella de una GPU integrada).
 */
export function addLiteRelief(m: THREE.MeshStandardMaterial, { deep, high, bump, band = [0.3, 0.56] }: LiteLook): void {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix(${deep.toFixed(3)}, ${high.toFixed(3)}, smoothstep(${band[0].toFixed(3)}, ${band[1].toFixed(3)}, sampledDiffuseColor.a));`)
      .replace("#include <normal_fragment_maps>", `{
        float rh = sampledDiffuseColor.a * ${bump.toFixed(4)};
        vec3 rx = -dFdx(vViewPosition), ry = -dFdy(vViewPosition);
        vec3 r1 = cross(ry, normal), r2 = cross(normal, rx);
        float rd = dot(rx, r1);
        vec3 rg = sign(rd) * (dFdx(rh) * r1 + dFdy(rh) * r2);
        // lo empinado no cabe en un pixel: se tumba y se vuelve mate, o serian puntos blancos que titilan al andar
        float rs = length(rg) / max(abs(rd), 1e-7);
        roughnessFactor = min(1.0, roughnessFactor + 0.55 * smoothstep(0.2, 0.9, rs));
        normal = normalize(abs(rd) * normal - rg / (1.0 + 0.7 * rs));
      }`);
  };
  m.customProgramCacheKey = () => `${prevKey}|lite${deep}_${high}_${bump}_${band}`;
}

let glowTex: THREE.DataTexture | null = null;

/** Resplandor radial suave para sprites (nunca se ve como un disco: la caida llega a cero antes del borde). */
export function glowTexture(): THREE.DataTexture {
  if (glowTex) return glowTex;
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = Math.min(1, Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2));
    const v = Math.pow(1 - r, 2.6);
    const o = (y * S + x) * 4;
    data[o] = data[o + 1] = data[o + 2] = data[o + 3] = Math.round(v * 255);
  }
  glowTex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  glowTex.minFilter = THREE.LinearFilter; glowTex.magFilter = THREE.LinearFilter;
  glowTex.needsUpdate = true;
  return glowTex;
}

export function haloMaterial(color: number, opacity: number): THREE.SpriteMaterial {
  return new THREE.SpriteMaterial({ map: glowTexture().clone(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
}

/** Suma `k` veces su propio color como luz que sale de dentro. */
export function withGlow(m: THREE.MeshStandardMaterial, k: number): THREE.MeshStandardMaterial {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * ${k.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => `${prevKey}|glow${k}`;
  return m;
}

/** Vaiven de lo que crece del suelo: mas cuanto mas alto. */
export function withSway(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(m, shader, renderer);
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        {
          float sw = max(0.0, position.y) * max(0.0, position.y), ph = modelMatrix[3].x * 3.1 + modelMatrix[3].z * 2.3;
          transformed.x += (sin(uTime * 1.3 + ph + position.z * 5.0) + 0.5 * sin(uTime * 2.9 + ph + position.x * 9.0)) * 0.07 * sw;
          transformed.z += sin(uTime * 1.7 + ph + position.x * 6.0) * 0.05 * sw;
        }`);
  };
  m.customProgramCacheKey = () => `${prevKey}|sway`;
  return m;
}

/**
 * Bola incandescente: casi blanca en el centro y oscura en el contorno. `veins`: surcada de venas oscuras, que derivan si
 * `flow` es mayor que cero. Admite instancias (con giro y escala uniforme).
 */
export function emberMaterial(color: THREE.ColorRepresentation, veins = false, flow = 0): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vFace;\nvarying vec3 vEp;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec3 en = normal;
        #ifdef USE_INSTANCING
          en = mat3(instanceMatrix) * en;
        #endif
        vFace = dot(normalize(normalMatrix * en), normalize(-mvPosition.xyz));
        vEp = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vFace;\nvarying vec3 vEp;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          float f = clamp(vFace, 0.0, 1.0);
          diffuseColor.rgb *= mix(vec3(0.3, 0.12, 0.08), vec3(1.0), smoothstep(0.0, 0.8, f)) * (0.42 + 0.78 * f * f);
          ${veins ? `vec3 q = normalize(vEp) * 4.6 + vec3(0.0, -1.0, 0.6) * uTime * ${flow.toFixed(3)};
          float v = abs(sin(q.x + 1.9 * sin(q.y * 1.4 + q.z)) * cos(q.y * 1.2 + 1.5 * sin(q.z * 1.8 + q.x)));
          diffuseColor.rgb *= mix(vec3(0.5, 0.16, 0.1), vec3(1.0), smoothstep(0.02, 0.2, v));` : ""}
        }`);
  };
  m.customProgramCacheKey = () => `ember${veins ? flow.toFixed(3) : "-"}`;
  return m;
}

function disposeMaterial(m: THREE.Material): void {
  // las texturas de los materiales (decals, pantallas de props) tambien son del nivel
  for (const v of Object.values(m as unknown as Record<string, unknown>)) {
    if (v instanceof THREE.Texture) v.dispose();
  }
  m.dispose();
}

/** Libera geometrias, materiales y texturas de todo lo que cuelga de `o`. */
export function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach(disposeMaterial);
    else if (mat) disposeMaterial(mat);
  });
}
