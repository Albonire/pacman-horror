// Marcas de los muros: que hay en cada nivel, cuantas y donde. Los dibujos estan en gfx/marks.ts.

import * as THREE from "three";
import { CELL, WALL_H } from "../config/constants";
import { chaseMark, eyesMark, handMark, messageMark, neonMark, scratchMark, signMark, slimeMark, smearMark, soreMark, warningMark } from "../gfx/marks";
import { buildPigmentPalette } from "../gfx/pigment";
import type { Maze } from "../sim/maze";
import { mulberry32 } from "../sim/rng";
import type { Simulation } from "../sim/simulation";
import { addLiteRelief, sharedUniforms } from "./materials";

export { buildPigmentPalette };

/** Las marcas van pegadas al muro: se dibujan antes que todo lo translucido, o se verian a traves del vapor y de los velos. */
export const MARK_ORDER = -2;

export type DecalKind = "hand" | "smear" | "scratch" | "scribble" | "eyes" | "pacman" | "warning" | "sign" | "neon" | "drip" | "sore";

export interface DecalSpec {
  kind: DecalKind;
  /** Color del pigmento, del yeso que asoma bajo el aranazo, de la banda del cartel o del tubo. */
  color: string;
  weight: number;
  /** Textos posibles (scribble, sign, neon). */
  texts?: string[];
  /** Cuanto tapa el pigmento (la sangre, 3.1). */
  cover?: number;
  /** Altura del centro (m), donde el muro lleva una franja en la que no se leeria. */
  y?: readonly [number, number];
}

/** Medidas de cada clase: alto (m), ancho respecto al alto, altura del centro (m), giro maximo (rad) y dibujos distintos. */
const SHAPES: Record<DecalKind, { h: readonly [number, number]; aspect: number; y: readonly [number, number]; turn: number; variants: number }> = {
  hand: { h: [0.82, 1.24], aspect: 0.75, y: [0.85, 2.35], turn: 0.33, variants: 3 },
  smear: { h: [0.4, 0.66], aspect: 2, y: [0.75, 2.1], turn: 0.05, variants: 2 },
  scratch: { h: [0.72, 1.3], aspect: 1, y: [0.85, 2.3], turn: 0.3, variants: 2 },
  scribble: { h: [0.74, 0.98], aspect: 3.2, y: [0.85, 2.35], turn: 0.045, variants: 1 },
  eyes: { h: [0.5, 0.75], aspect: 2, y: [1, 2.35], turn: 0.045, variants: 1 },
  pacman: { h: [0.46, 0.6], aspect: 4, y: [0.8, 2.2], turn: 0.045, variants: 1 },
  warning: { h: [0.46, 0.66], aspect: 1, y: [1.3, 2.2], turn: 0.05, variants: 2 },
  sign: { h: [0.4, 0.56], aspect: 3.2, y: [1.9, 2.45], turn: 0.03, variants: 1 },
  neon: { h: [0.46, 0.62], aspect: 3.2, y: [2.45, 2.8], turn: 0.03, variants: 1 },
  drip: { h: [0.72, 1.3], aspect: 1, y: [0, 0], turn: 0, variants: 1 },
  sore: { h: [0.8, 1.5], aspect: 1, y: [1.1, 2.5], turn: 0.08, variants: 2 },
};

/** Tramo recto de muro a la vista: empieza en (x, z), sigue `len` metros hacia la tangente y mira hacia (nx, nz). */
export interface WallRun { x: number; z: number; nx: number; nz: number; len: number; taken: { s: number; y: number; w: number; h: number }[] }

export function wallRuns(maze: Maze): WallRun[] {
  const out: WallRun[] = [];
  const isFace = (x: number, y: number, nx: number, nz: number) => x >= 0 && y >= 0 && x < maze.W && y < maze.H && maze.rows[y][x] === "#" && y + nz >= 0 && y + nz < maze.H && x + nx >= 0 && x + nx < maze.W && maze.isWalkable(x + nx, y + nz)
    && Math.abs(x - maze.exit[0]) + Math.abs(y - maze.exit[1]) > 1;
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
    const tx = nz, tz = -nx; // la tangente es el eje x del plano ya girado
    for (let y = 0; y < maze.H; y++) for (let x = 0; x < maze.W; x++) {
      if (!isFace(x, y, nx, nz) || isFace(x - tx, y - tz, nx, nz)) continue;
      let n = 1;
      while (isFace(x + tx * n, y + tz * n, nx, nz)) n++;
      const c = maze.cellToWorld(x, y), off = CELL / 2 + 0.012;
      out.push({ x: c.x + nx * off - (tx * CELL) / 2, z: c.z + nz * off - (tz * CELL) / 2, nx, nz, len: n * CELL, taken: [] });
    }
  }
  return out;
}

/** True si ahi caben `w` x `h` metros (centro a `at` del principio del tramo) sin pisar otra marca ni quedar tras un mueble. */
export function fitsOn(run: WallRun, at: number, y: number, w: number, h: number, solid: readonly THREE.Box3[]): boolean {
  if (run.taken.some((t) => Math.abs(t.s - at) < (t.w + w) * 0.44 && Math.abs(t.y - y) < (t.h + h) * 0.42)) return false;
  // el hueco desde el que se mira, hasta 75 cm del muro
  FIT_BOX.setFromCenterAndSize(FIT_MID.set(run.x + run.nz * at + run.nx * 0.35, y, run.z - run.nx * at + run.nz * 0.35), FIT_SIZE.set(run.nx ? 0.8 : w * 0.92, h * 0.9, run.nz ? 0.8 : w * 0.92));
  return !solid.some((b) => b.intersectsBox(FIT_BOX));
}
const FIT_BOX = new THREE.Box3(), FIT_MID = new THREE.Vector3(), FIT_SIZE = new THREE.Vector3();

export interface PlacedMark { kind: number; x: number; y: number; z: number; nx: number; nz: number; w: number; h: number; turn: number }

/**
 * Reparte `count` marcas. Ninguna sobresale de su tramo de muro (colgaria en el aire o se meteria en otro), ninguna pisa a
 * otra y ninguna queda detras de una de las cajas `solid` (muebles, taquillas, tuberias).
 */
export function placeMarks(runs: WallRun[], kinds: readonly { kind: DecalKind; weight: number; y?: readonly [number, number] }[], count: number, rng: () => number, solid: readonly THREE.Box3[] = []): PlacedMark[] {
  const out: PlacedMark[] = [], total = kinds.reduce((a, k) => a + k.weight, 0), metres = runs.reduce((a, r) => a + r.len, 0), M = 0.05;
  if (!total || !metres) return out;
  const put = (run: WallRun, i: number, h: number, s: number, y: number): boolean => {
    const { aspect, turn } = SHAPES[kinds[i].kind], fit = Math.min(1, (run.len - 2 * M) / (h * aspect));
    if (fit < 0.68) return false;
    const w = h * aspect * fit, hh = h * fit, at = Math.max(M + w / 2, Math.min(run.len - M - w / 2, s)), x = run.x + run.nz * at, z = run.z - run.nx * at;
    const yy = kinds[i].kind === "drip" ? WALL_H - hh / 2 - 0.01 : Math.max(hh / 2 + 0.12, Math.min(WALL_H - hh / 2 - 0.1, y));
    if (!fitsOn(run, at, yy, w, hh, solid)) return false;
    run.taken.push({ s: at, y: yy, w, h: hh });
    out.push({ kind: i, x, y: yy, z, nx: run.nx, nz: run.nz, w, h: hh, turn: (rng() - 0.5) * 2 * turn });
    return true;
  };
  for (let n = 0; n < count && out.length < count; n++) {
    let r = rng() * total, i = 0;
    for (; i < kinds.length - 1; i++) { r -= kinds[i].weight; if (r <= 0) break; }
    const { h: [h0, h1] } = SHAPES[kinds[i].kind], [y0, y1] = kinds[i].y ?? SHAPES[kinds[i].kind].y, h = h0 + rng() * (h1 - h0), y = y0 + rng() * (y1 - y0);
    for (let t = 0; t < 14; t++) {
      let d = rng() * metres, k = 0;
      while (k < runs.length - 1 && d > runs[k].len) d -= runs[k++].len;
      if (!put(runs[k], i, h, d, y)) continue;
      // donde hay una mano suele haber otra: quien fuera se apoyaba al huir
      if (kinds[i].kind === "hand" && rng() < 0.45) {
        const near = kinds.flatMap((q, j) => (q.kind === "hand" ? [j] : []));
        put(runs[k], near[Math.floor(rng() * near.length)], h * (0.85 + rng() * 0.2), d + (rng() < 0.5 ? -1 : 1) * h * (0.72 + rng() * 0.5), y + (rng() - 0.3) * 0.7);
      }
      break;
    }
  }
  return out;
}

interface Drawing { spec: DecalSpec; kind: DecalKind; weight: number; text: string; variant: number; y?: DecalSpec["y"] }

/** Cada frase y cada variante es un dibujo aparte; los mensajes cortos de siempre salen algo mas. */
function drawings(specs: readonly DecalSpec[]): Drawing[] {
  return specs.flatMap((spec) => {
    const { kind, texts, y } = spec, n = SHAPES[kind].variants;
    if (!texts?.length) return Array.from({ length: n }, (_, variant) => ({ spec, kind, y, weight: spec.weight / n, text: "", variant }));
    const boost = (t: string) => (t === "CORRE" || t === "AYUDA" || t === "ÉL TE VE" ? 1.45 : 1), sum = texts.reduce((a, t) => a + boost(t), 0);
    return texts.map((text) => ({ spec, kind, y, weight: (spec.weight * boost(text)) / sum, text, variant: 0 }));
  });
}

function paint({ spec, kind, text, variant }: Drawing, seed: number): THREE.Texture {
  const pal = { ...buildPigmentPalette(spec.color), cover: spec.cover };
  switch (kind) {
    case "hand": return handMark(pal, seed, variant);
    case "smear": return smearMark(pal, seed, variant);
    case "scratch": return scratchMark(spec.color, seed, variant === 1);
    case "scribble": return messageMark(text, pal, seed);
    case "eyes": return eyesMark(pal, seed);
    case "pacman": return chaseMark(pal, seed);
    case "warning": return warningMark(seed, variant);
    case "sign": return signMark(text, spec.color, seed);
    case "neon": return neonMark(text, spec.color, seed);
    case "drip": return slimeMark(pal, seed);
    case "sore": return soreMark(pal, seed + variant * 7);
  }
}

/** Zumbido y algun corte breve, distintos en cada rotulo. */
function neonMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = sharedUniforms.uTime;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vBuzz;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vBuzz = fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23))) * 43758.5);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vBuzz;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        float nt = uTime + vBuzz * 50.0, cyc = fract(nt / (8.0 + vBuzz * 9.0));
        diffuseColor.rgb *= (0.95 + 0.05 * sin(nt * 40.0)) * (1.0 - 0.7 * step(cyc, 0.011) - 0.45 * step(abs(cyc - 0.027), 0.005));`);
  };
  m.customProgramCacheKey = () => "neon_buzz";
  return m;
}

export function markMaterial(kind: DecalKind, map: THREE.Texture, matte: boolean): THREE.Material {
  if (kind === "neon") return neonMaterial(map);
  const plate = kind === "sign" || kind === "warning";
  const m = new THREE.MeshStandardMaterial({
    map, transparent: true, depthWrite: false, roughness: plate ? 0.5 : 1, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, alphaTest: plate ? 0.4 : 0.012,
  });
  // la opacidad hace de altura: la pelicula seca es mate, lo espeso brilla y abulta; un aranazo se hunde
  if (!plate) addLiteRelief(m, kind === "scratch" ? { deep: 0.95, high: 0.85, bump: -0.006 } : { deep: 0.9, high: matte ? 0.36 : 0.2, bump: 0.007, band: [0.55, 0.93] });
  return m;
}

export interface Decals {
  group: THREE.Group;
  /** Tramos de muro con lo que ya tienen puesto, y las cajas de lo que hay apoyado en ellos. */
  runs: WallRun[];
  solid: THREE.Box3[];
}

/** Coloca las marcas del nivel (siempre las mismas para la misma semilla). `solid`: lo que ya esta apoyado en los muros. */
export function buildDecals(sim: Simulation, specs: readonly DecalSpec[], density = 1, solid: readonly THREE.Object3D[] = []): Decals {
  const group = new THREE.Group(), { maze } = sim, rng = mulberry32(sim.level.seed ^ 0xdec41);
  const list = drawings(specs), runs = wallRuns(maze), spawn = maze.cellToWorld(sim.layout.player[0], sim.layout.player[1]);
  // el sitio en el que se nace queda limpio
  const start = new THREE.Box3(new THREE.Vector3(spawn.x - 4.5, 0, spawn.z - 4.5), new THREE.Vector3(spawn.x + 4.5, WALL_H, spawn.z + 4.5)), at = new THREE.Vector3();
  let faces = 0;
  for (const r of runs) for (let s = CELL / 2; s < r.len; s += CELL) if (!start.containsPoint(at.set(r.x + r.nz * s, 1, r.z - r.nx * s))) faces++;
  const boxes = solid.map((o) => new THREE.Box3().setFromObject(o));
  const placed = placeMarks(runs, list, Math.round((faces / 7) * density), rng, [start, ...boxes]);
  const plane = new THREE.PlaneGeometry(1, 1), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), pos = new THREE.Vector3(), size = new THREE.Vector3();
  list.forEach((d, i) => {
    const mine = placed.filter((p) => p.kind === i);
    if (!mine.length) return;
    const mesh = new THREE.InstancedMesh(plane, markMaterial(d.kind, paint(d, (sim.level.seed % 997) + 17 + i * 13), (d.spec.cover ?? 0) > 5), mine.length);
    mine.forEach((p, k) => mesh.setMatrixAt(k, m4.compose(pos.set(p.x, p.y, p.z), q.setFromEuler(e.set(0, Math.atan2(p.nx, p.nz), p.turn)), size.set(p.w, p.h, 1))));
    mesh.frustumCulled = false;
    mesh.renderOrder = MARK_ORDER;
    mesh.name = d.text ? `${d.kind}: ${d.text}` : `${d.kind} ${d.variant}`;
    group.add(mesh);
  });
  return { group, runs, solid: boxes };
}

const BLOOD = "#7d0b0e", OXIDE = "#8c2417", TEAL = "#1d5a78", MINT = "#2f6a52";

export const DECALS: Record<string, DecalSpec[]> = {
  offices: [
    { kind: "hand", color: BLOOD, weight: 3 },
    { kind: "smear", color: BLOOD, weight: 2 },
    { kind: "scratch", color: "#d8d0a8", weight: 2 },
    { kind: "scribble", color: BLOOD, weight: 3.5, texts: ["CORRE", "NO MIRES ATRÁS", "ÉL TE VE", "WAKA WAKA", "HAMBRE", "NO HAY SALIDA", "SIGUE COMIENDO", "ESTÁN AQUÍ"] },
    { kind: "pacman", color: "#1f130a", weight: 1.5, cover: 6 },
  ],
  pool: [
    { kind: "hand", color: "#163a20", weight: 2, cover: 6 },
    { kind: "scribble", color: "#1b4022", weight: 3, cover: 7, y: [0.75, 1.3], texts: ["NO RESPIRES", "BAJO EL AGUA", "ELLOS ESCUCHAN", "NADA", "SIGUE NADANDO"] },
    { kind: "drip", color: "#2a5a3a", weight: 3, cover: 5 },
    { kind: "eyes", color: "#0d2c26", weight: 1.5, cover: 7, y: [0.95, 1.45] },
    { kind: "sign", color: TEAL, weight: 1, texts: ["PROFUNDIDAD 2M", "PROHIBIDO CORRER", "CERRADO"] },
  ],
  arcade: [
    { kind: "neon", color: "#ff2fa0", weight: 2, texts: ["INSERT COIN", "GAME OVER", "1UP", "HI-SCORE ???"] },
    { kind: "neon", color: "#2ee6ff", weight: 2, texts: ["NO PARES", "READY?", "WAKA WAKA"] },
    { kind: "eyes", color: "#ff2fa0", weight: 1.5 },
    { kind: "pacman", color: "#ffd21a", weight: 2 },
    { kind: "hand", color: BLOOD, weight: 2, cover: 4.2, y: [0.75, 1] },
    { kind: "scribble", color: BLOOD, weight: 2, y: [0.7, 0.95], texts: ["CORRE", "HAMBRE", "TE VEO", "JUEGA CONMIGO"] },
  ],
  boiler: [
    { kind: "warning", color: OXIDE, weight: 3 },
    { kind: "sign", color: OXIDE, weight: 2.5, texts: ["PELIGRO", "NO ENTRAR", "VÁLVULA 3", "ALTA PRESIÓN"] },
    { kind: "hand", color: "#4a0808", weight: 2, cover: 5 },
    { kind: "smear", color: "#5c0909", weight: 1.5, cover: 5 },
    { kind: "scribble", color: BLOOD, weight: 2, texts: ["CORRE", "CALOR", "ABAJO", "NO SUBAS", "AÚN LATE"] },
  ],
  ward: [
    { kind: "smear", color: BLOOD, weight: 3 },
    { kind: "hand", color: BLOOD, weight: 3 },
    { kind: "sign", color: MINT, weight: 2.5, texts: ["SALA 7", "SILENCIO", "CUARENTENA", "ALA NORTE"] },
    { kind: "scribble", color: BLOOD, weight: 3, texts: ["CORRE", "AYUDA", "NO LOS DESPIERTES", "PACIENTE 000", "TODOS JUGAMOS"] },
    { kind: "scratch", color: "#cfd8c8", weight: 1.5 },
  ],
  stomach: [
    { kind: "sore", color: "#83813a", weight: 4, cover: 2.3 },
    // sobre carne roja la sangre no se ve: manos quemadas por el acido y palabras cicatrizadas
    { kind: "hand", color: "#1c0708", weight: 2.5, cover: 6 },
    { kind: "scribble", color: "#cfae84", weight: 2, cover: 6, texts: ["CORRE", "HAMBRE", "DENTRO"] },
  ],
};
