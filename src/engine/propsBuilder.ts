// Utileria por tema: se coloca contra las paredes de tramos rectos de pasillo (sin bloquear intersecciones)
// y registra cajas de colision en la simulacion. Los modelos estan en `propModels.ts`.

import * as THREE from "three";
import type { ThemeId } from "../config/campaign";
import { CELL } from "../config/constants";
import type { AABB } from "../sim/collision";
import { mulberry32 } from "../sim/rng";
import type { Simulation } from "../sim/simulation";
import type { Kit } from "./kit";
import { makeProp, type PropKind } from "./propModels";

export interface PropsResult {
  group: THREE.Group;
  vents: { x: number; z: number }[];
  glands: THREE.Mesh[];
  /** Objetos que emiten luz propia (pantallas, neones, charcos, nodulos): alimentan el campo de luz. */
  lamps: PropLamp[];
  /** Lo que cuelga de un muro, con ese muro y su celda: si el laberinto los cambia, no puede quedarse en el aire. */
  hung: { obj: THREE.Object3D; cells: [number, number][] }[];
}

export interface PropLamp {
  x: number;
  z: number;
  color: THREE.Color;
  level: number;
  /** Indice en `kit.screens` si parpadea con una pantalla, o -1. */
  screen: number;
}

const THEME_PROPS: Record<ThemeId, { kind: PropKind; weight: number }[]> = {
  offices: [{ kind: "cabinet", weight: 3 }, { kind: "boxes", weight: 3 }, { kind: "chair", weight: 2.4 }, { kind: "cooler", weight: 1.4 }],
  pool: [{ kind: "lifebuoy", weight: 3 }, { kind: "sign", weight: 1.8 }, { kind: "cone", weight: 1.2 }, { kind: "duck", weight: 1.2 }],
  arcade: [{ kind: "arcade", weight: 7 }],
  boiler: [{ kind: "barrel", weight: 3 }, { kind: "pipe", weight: 3.6 }, { kind: "furnace", weight: 1.2 }],
  ward: [{ kind: "gurney", weight: 2.6 }, { kind: "iv", weight: 1.8 }, { kind: "wheelchair", weight: 1.8 }],
  stomach: [{ kind: "villi", weight: 4 }, { kind: "nodule", weight: 4 }],
};

/** Coloca utileria en tramos rectos de pasillo y registra colisiones en `sim.colliders`. */
export function buildProps(sim: Simulation, theme: ThemeId, kit: Kit): PropsResult {
  const group = new THREE.Group();
  group.name = "utileria";
  const vents: { x: number; z: number }[] = [];
  const glands: THREE.Mesh[] = [];
  const lamps: PropLamp[] = [];
  const hung: PropsResult["hung"] = [];
  const { maze, layout } = sim;
  const rng = mulberry32(sim.level.seed ^ 0x9209);
  const list = THEME_PROPS[theme];
  const total = list.reduce((a, p) => a + p.weight, 0);

  // lejos de donde se nace o se escapa; junto a lo que se usa basta con no pegarse
  const clear: [number, number][] = [layout.player, layout.exit, ...layout.ghosts];
  const beside: [number, number][] = [layout.fruit, ...layout.pellets, ...layout.batteries, ...layout.hideSpots.map((h) => h.cell), ...layout.switches.map((w) => w.cell), ...sim.tapes.map((t) => t.cell), ...sim.steamVents.map((v) => v.cell)];
  const within = (list: [number, number][], x: number, y: number, r: number) => list.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < r);
  const cands: { cx: number; cy: number; nx: number; nz: number }[] = [];
  for (let cy = 1; cy < maze.H - 1; cy++) for (let cx = 3; cx < maze.W - 3; cx++) {
    if (!maze.isWalkable(cx, cy) || maze.rows[cy][cx] === "S") continue;
    if (within(clear, cx, cy, 2.6) || within(beside, cx, cy, 1.8)) continue;
    const wN = !maze.isWalkable(cx, cy - 1), wS = !maze.isWalkable(cx, cy + 1), wW = !maze.isWalkable(cx - 1, cy), wE = !maze.isWalkable(cx + 1, cy);
    // pasillo recto: solo dos paredes opuestas
    if (wN && wS && !wW && !wE) { cands.push({ cx, cy, nx: 0, nz: 1 }); cands.push({ cx, cy, nx: 0, nz: -1 }); }
    else if (wW && wE && !wN && !wS) { cands.push({ cx, cy, nx: 1, nz: 0 }); cands.push({ cx, cy, nx: -1, nz: 0 }); }
  }
  const target = Math.min(cands.length, Math.max(6, Math.round(cands.length * 0.07)));
  const used = new Set<string>();
  const placed = list.map(() => 0);

  for (let n = 0, guard = 0; n < target && guard < target * 12; guard++) {
    const c = cands[Math.floor(rng() * cands.length)];
    const key = `${c.cx},${c.cy}`;
    if (used.has(key)) continue;
    // separacion con vecinos ya usados
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (used.has(`${c.cx + dx},${c.cy + dy}`)) { near = true; break; }
    if (near) continue;
    // sale el que va mas por debajo de su cuota, con algo de azar: asi ningun nivel repite siempre el mismo mueble
    let pickAt = 0, best = -Infinity;
    list.forEach((p, i) => { const s = (p.weight / total) * (n + 1) - placed[i] + rng() * 0.8; if (s > best) { best = s; pickAt = i; } });
    placed[pickAt]++;
    const kind = list[pickAt].kind;
    const screens0 = kit.screens.length;
    const prop = makeProp(kind, kit);
    used.add(key);
    n++;
    const w = maze.cellToWorld(c.cx, c.cy);
    // la cara de la pared esta en el lado opuesto a la normal que apunta al pasillo
    const wallX = w.x - c.nx * (CELL / 2), wallZ = w.z - c.nz * (CELL / 2);
    const slide = (rng() - 0.5) * Math.max(0, CELL - prop.w - 0.25);
    const tx = c.nz, tz = -c.nx; // tangente a la pared
    const dist = prop.wall ? 0.02 : prop.d / 2 + 0.03;
    const px = wallX + c.nx * dist + tx * slide, pz = wallZ + c.nz * dist + tz * slide;
    prop.obj.name = kind;
    prop.obj.position.set(px, 0, pz);
    prop.obj.rotation.y = Math.atan2(c.nx, c.nz);
    if (kind === "pipe") prop.obj.position.set(wallX + c.nx * 0.02, 0, wallZ + c.nz * 0.02);
    if (prop.wall) hung.push({ obj: prop.obj, cells: [[c.cx, c.cy], [c.cx - c.nx, c.cy - c.nz]] });
    group.add(prop.obj);
    if (prop.collide) {
      const alongX = c.nz !== 0; // pared norte/sur: el ancho va a lo largo de X
      const hx = (alongX ? prop.w : prop.d) / 2, hz = (alongX ? prop.d : prop.w) / 2;
      const box2: AABB = { minX: px - hx, maxX: px + hx, minZ: pz - hz, maxZ: pz + hz };
      sim.colliders.push(box2);
    }
    if (prop.lamp) {
      // la fuente se adelanta hacia el pasillo para que el muro de detras no la tape
      lamps.push({ x: px + c.nx * 0.35, z: pz + c.nz * 0.35, color: new THREE.Color(prop.lamp.color), level: prop.lamp.level, screen: kit.screens.length > screens0 ? screens0 : -1 });
    }
    if (kind === "pipe" && rng() < 0.5) vents.push({ x: wallX + c.nx * 0.5, z: wallZ + c.nz * 0.5 });
    prop.obj.traverse((o) => { if ((o as THREE.Mesh).userData.gland) glands.push(o as THREE.Mesh); });
  }
  return { group, vents, glands, lamps, hung };
}
