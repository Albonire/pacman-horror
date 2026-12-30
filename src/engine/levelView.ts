// Vista 3D de un nivel: entorno (suelo, techo, paredes, luminarias), puntos, pellets, puerta y polvo.

import * as THREE from "three";
import { CELL, COLORS, WALL_H } from "../config/constants";
import { fbmField, hash2 } from "../gfx/noise";
import { Surface } from "../gfx/texkit";
import type { ThemeTextures, ThemeVisual } from "../gfx/themes";
import { mulberry32 } from "../sim/rng";
import type { Simulation } from "../sim/simulation";
import { haloMaterial, surfaceMaterial, sharedUniforms, withTime } from "./materials";
import { applyLightField, LF_FOG_GLSL, LF_GLSL, lfUniforms, LightField, type FieldOptions } from "./lightField";
import type { PropLamp } from "./propsBuilder";
import { InteractViews } from "./interactViews";
import { buildDecals, DECALS } from "./decals";
import { buildProps } from "./propsBuilder";
import { buildWallGeometry } from "./wallGeometry";
import { makeExitDoor, type ExitView } from "./exitView";
import type { Quality } from "./settings";

interface FixtureState {
  x: number;
  z: number;
  dead: boolean;
  broken: boolean;
  phase: number;
  speed: number;
  level: number;
  color: THREE.Color;
  baseColor: THREE.Color;
  /** Zona oscura a la que pertenece (-1 ninguna) y si esta en su borde (parpadea en vez de apagarse del todo). */
  zone: number;
  edge: boolean;
  /** Zona mas cercana para apagones generales de sector (con radio ampliado). */
  sectorZone: number;
}

export interface PelletView {
  group: THREE.Group;
  core: THREE.Mesh;
  halo: THREE.Sprite;
  rings: THREE.Mesh[];
  x: number;
  z: number;
  eaten: boolean;
  fade: number;
}

export interface LevelViewUpdate {
  time: number;
  dt: number;
  /** Posicion de la camara: las luminarias se atenuan al pasar por debajo. */
  playerX: number;
  playerZ: number;
  lightsMul: number; // 0 = apagon
  powered: boolean;
  exitUnlocked: boolean;
  /** Segundos de luz que le quedan a cada zona oscura. */
  zoneLit: readonly number[];
  /** Segundos restantes de parpadeo previo a un apagon de zona. */
  zoneFlicker?: readonly number[];
  /** Zonas en apagon general de sector. */
  sectorOutage?: readonly boolean[];
  /** Estado de las valvulas de vapor dinamicas. */
  steamVents?: readonly { state: "idle" | "warning" | "erupting" }[];
  /** Fantasmas peligrosos: apagan y hacen parpadear las luminarias cercanas. */
  ghosts: readonly { x: number; z: number }[];
}

function disposeMaterial(m: THREE.Material): void {
  // las texturas de los materiales (decals, pantallas de props) tambien son del nivel
  for (const v of Object.values(m as unknown as Record<string, unknown>)) {
    if (v instanceof THREE.Texture) v.dispose();
  }
  m.dispose();
}

function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach(disposeMaterial);
    else if (mat) disposeMaterial(mat);
  });
}

/** Luz en el suelo bajo una luminaria por unidad de `fixtureIntensity` del tema. */
const FIXTURE_GAIN = 0.12;

/** Coste del campo de luz segun la calidad (ver `lightField.ts`). */
export function fieldOptions(q: Quality): FieldOptions {
  return { dir: true, steps: q === "high" ? 6 : q === "medium" ? 4 : 2 };
}

export class LevelView {
  readonly group = new THREE.Group();
  readonly theme: ThemeVisual;
  readonly exit: ExitView;
  readonly pellets: PelletView[] = [];
  /** Mapa de luz del nivel: lo alimentan luminarias, pellets, puerta y objetos; el Game anade fantasmas y linterna. */
  readonly field: LightField;
  readonly fixtures: FixtureState[] = [];
  private interact: InteractViews;

  private dots: THREE.InstancedMesh;
  private dotIndex = new Map<number, number>();
  private fixtureMesh: THREE.InstancedMesh | null = null;
  private fixtureCol = new THREE.Color();
  private curtains: THREE.Mesh[] = [];
  private noGlow: THREE.Texture | null = null;
  private readonly wallGlow = { value: 1.2 };
  private readonly tunnelAmbient = new THREE.Color(0, 0, 0);
  private tmpM = new THREE.Matrix4();
  private zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  private lamps: PropLamp[] = [];
  private decals: THREE.Group;
  private steamSpots: { x: number; z: number }[] = [];
  private readonly pelletGlow = new THREE.Color(0xffa22e);
  private readonly warnGlow = new THREE.Color(0xffa030);
  private readonly eruptGlow = new THREE.Color(0xff5a2a);
  private readonly fieldGain: number;
  private readonly deadGlow: number;
  private walls: THREE.Mesh;
  private wallMat: THREE.MeshStandardMaterial;
  private waterMat: THREE.MeshStandardMaterial | null = null;
  private waterNormal: THREE.Texture | null = null;
  private screens: THREE.MeshBasicMaterial[] = [];
  private glands: THREE.Mesh[] = [];
  private exitSeen = false;
  private exitCell: readonly [number, number];
  private steamValveMats: THREE.MeshBasicMaterial[] = [];
  /** Salidas de vapor (Subsuelo): el Game emite humo desde aqui. */
  vents: { x: number; z: number }[] = [];

  constructor(sim: Simulation, theme: ThemeVisual, tex: ThemeTextures, quality: Quality) {
    this.theme = theme;
    const { maze } = sim;
    const mazeW = maze.worldWidth, mazeD = maze.worldDepth;
    const lite = quality === "low";
    this.field = new LightField(maze);
    this.field.bind();
    this.fieldGain = theme.fixtureIntensity * FIXTURE_GAIN;
    this.deadGlow = theme.fixtureStyle === "orb" ? 0.16 : 0.05; // un orbe muerto no debe verse como un agujero negro

    // ---- suelo y techo ----
    const margin = CELL * 2;
    const planeGeo = new THREE.PlaneGeometry(mazeW + margin, mazeD + margin);
    const fr = theme.floorCells;
    const rep: [number, number] = [(mazeW + margin) / CELL / fr, (mazeD + margin) / CELL / fr];
    const floor = new THREE.Mesh(planeGeo, surfaceMaterial(tex.floor, rep, {}, { scale: 0.12, strength: 0.4, detail: 0.16 }, 1, lite));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    const ceil = new THREE.Mesh(planeGeo.clone(), surfaceMaterial(tex.ceiling, rep, {}, { scale: 0.1, strength: 0.3, detail: 0.12 }, 1, lite));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_H;
    this.group.add(ceil);

    // ---- paredes ----
    const wallGeo = buildWallGeometry(maze, { withConnectors: true });
    const wallMat = surfaceMaterial(tex.wall, [1, 1], { vertexColors: true }, { scale: 0.2, strength: 0.38, vertical: true, detail: 0.2 }, theme.wallBump, lite);
    const walls = new THREE.Mesh(wallGeo, wallMat);
    walls.castShadow = true;
    walls.receiveShadow = true;
    this.group.add(walls);
    this.walls = walls;
    this.wallMat = wallMat;

    // ---- agua baja sobre el suelo (Piscinas) ----
    if (theme.water) {
      const ws = new Surface(256, 256, [128, 128, 128], 0.5, 0.1);
      const f1 = fbmField(256, 256, 6, 6, 4, 901), f2 = fbmField(256, 256, 11, 11, 3, 903);
      ws.pass((i, _x, _y, _d, hg) => { hg[i] = 0.5 + (f1[i] - 0.5) * 0.7 + (f2[i] - 0.5) * 0.35; });
      const wt = ws.build(3.2);
      wt.normal.repeat.set(mazeW / 7, mazeD / 7);
      this.waterNormal = wt.normal;
      wt.map.dispose(); wt.rough.dispose();
      this.waterMat = new THREE.MeshStandardMaterial({
        color: 0x2a7f8c, transparent: true, opacity: 0.5, roughness: 0.05, metalness: 0.15,
        normalMap: wt.normal, normalScale: new THREE.Vector2(0.55, 0.55), depthWrite: false,
      });
      const water = new THREE.Mesh(new THREE.PlaneGeometry(mazeW + margin, mazeD + margin), this.waterMat);
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.06;
      water.renderOrder = 1;
      this.group.add(water);
    }

    // ---- decals y utileria ----
    this.decals = buildDecals(sim, DECALS[theme.id] ?? [], quality === "low" ? 0.6 : 1);
    this.group.add(this.decals);
    const props = buildProps(sim, theme.id);
    this.group.add(props.group);
    this.screens = props.screens;
    this.vents = props.vents;
    this.glands = props.glands;
    this.lamps = props.lamps;
    this.interact = new InteractViews(sim);
    this.group.add(this.interact.group);
    this.buildSteamValves(sim);

    // ---- fondo del tunel: un pasillo que sigue y se apaga. No hay geometria: el shader traza el rayo dentro de la caja ----
    const dark = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    dark.needsUpdate = true;
    this.noGlow = dark;
    const curtainMat = new THREE.ShaderMaterial({
      uniforms: {
        uWallGlow: { value: tex.wall.emissive ?? dark }, uFloorGlow: { value: tex.floor.emissive ?? dark },
        uGlow: { value: wallMat.emissive }, uGlowK: this.wallGlow, uFloorOff: { value: new THREE.Vector2(rep[0] / 2, rep[1] / 2) },
        uAmb: { value: this.tunnelAmbient }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 },
        uVoid: { value: new THREE.Color(theme.voidColor) }, uLift: { value: theme.lift || 1 },
        uWall: { value: tex.wall.map }, uFloor: { value: tex.floor.map }, uCeil: { value: tex.ceiling.map },
        uMid: { value: maze.cellToWorld(0, maze.tunnelRow).z }, uFloorScale: { value: 1 / (CELL * fr) }, ...lfUniforms,
      },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        #define LF_STEPS 4
        uniform vec3 uVoid, uGlow, uAmb, fogColor; uniform float fogDensity; uniform vec2 uFloorOff; uniform float uLift, uMid, uFloorScale, uGlowK;
        uniform sampler2D uWall, uFloor, uCeil, uWallGlow, uFloorGlow; varying vec3 vW;
        ${LF_GLSL}
        ${LF_FOG_GLSL}
        void main(){
          vec3 ray = normalize(vW - cameraPosition);
          // distancia desde la boca hasta la pared, el suelo o el techo del tramo inventado
          float tz = ((ray.z > 0.0 ? ${(CELL / 2).toFixed(2)} : -${(CELL / 2).toFixed(2)}) - (vW.z - uMid)) / (abs(ray.z) < 1e-4 ? 1e-4 : ray.z);
          float ty = ((ray.y > 0.0 ? ${WALL_H.toFixed(2)} : 0.0) - vW.y) / (abs(ray.y) < 1e-4 ? 1e-4 : ray.y);
          float t = min(abs(tz), abs(ty));
          vec3 p = vW + ray * t, nor, alb, glow = vec3(0.0);
          if (abs(tz) < abs(ty)) { nor = vec3(0.0, 0.0, -sign(ray.z)); vec2 q = vec2(p.x / ${CELL.toFixed(2)} + 0.5, p.y / ${WALL_H.toFixed(2)}); alb = texture2D(uWall, q).rgb; glow = texture2D(uWallGlow, q).rgb * uGlow * uGlowK; }
          else if (ray.y > 0.0) { nor = vec3(0.0, -1.0, 0.0); alb = texture2D(uCeil, p.xz * uFloorScale + uFloorOff).rgb; }
          else { nor = vec3(0.0, 1.0, 0.0); vec2 q = vec2(p.x, -p.z) * uFloorScale + uFloorOff; alb = texture2D(uFloor, q).rgb; glow = texture2D(uFloorGlow, q).rgb * 1.2; }
          vec3 toL = uBeamPos - p; float d = length(toL); toL /= d;
          vec3 lit = uBeamCol * beamProfile(dot(-toL, uBeamDir), uBeamCos) * max(0.0, dot(nor, toL)) * pow(max(d, 0.6), -1.4) * 0.318;
          // la luz de la sala entra por la boca y el haz rebota un poco en todo
          lit += lfAt(vW.xz - vec2(sign(ray.x) * ${(CELL * 0.75).toFixed(2)}, 0.0)).rgb * uLfGain.x * 0.4 + uBeamCol * 0.006 + uAmb;
          vec3 c = uVoid * 0.5 + (alb * uLift * lit + glow) * exp(-t * 0.3);
          gl_FragColor = vec4(lfFogged(c, vW, length(vW - cameraPosition), fogColor, fogDensity), 1.0);
        }`,
      fog: true,
    });
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL, WALL_H), curtainMat);
      m.position.set(side * maze.tunnelLimit, WALL_H / 2, maze.cellToWorld(0, maze.tunnelRow).z);
      m.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.group.add(m);
      this.curtains.push(m);
    }

    // ---- luminarias ----
    this.buildFixtures(sim, theme);

    // ---- puntos ----
    const dotGeo = new THREE.SphereGeometry(0.085, 12, 10);
    const dotMat = new THREE.MeshStandardMaterial({ color: COLORS.dot, emissive: COLORS.dot, emissiveIntensity: 0.9, roughness: 0.32 });
    withTime(dotMat, `
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 1.3;
        transformed.y += sin(uTime * 2.2 + ph) * 0.045;
        transformed *= 0.92 + 0.08 * sin(uTime * 3.0 + ph);
      #endif`, "dots", true);
    const cells: number[] = [];
    for (let y = 0; y < maze.H; y++) for (let x = 0; x < maze.W; x++) if (sim.dotGrid[y * maze.W + x]) cells.push(y * maze.W + x);
    this.dots = new THREE.InstancedMesh(dotGeo, dotMat, cells.length);
    cells.forEach((ci, i) => {
      const x = ci % maze.W, y = (ci - x) / maze.W;
      const w = maze.cellToWorld(x, y);
      this.tmpM.makeTranslation(w.x, 0.46, w.z);
      this.dots.setMatrixAt(i, this.tmpM);
      this.dotIndex.set(ci, i);
    });
    this.dots.instanceMatrix.needsUpdate = true;
    this.dots.frustumCulled = false;
    this.group.add(this.dots);

    // ---- pellets de poder ----
    for (const p of sim.pellets) this.pellets.push(this.makePellet(p.x, p.z));

    // ---- salida ----
    this.exitCell = maze.exit;
    this.exit = makeExitDoor(maze, theme);
    this.group.add(this.exit.group);

    if (theme.lift) for (const m of [floor, ceil, walls]) (m.material as THREE.MeshStandardMaterial).color.setScalar(theme.lift);
    // todo lo que tiene material estandar recibe el campo de luz. En calidad baja las superficies grandes hacen una
    // sola consulta; los objetos (pocos pixeles) deducen siempre la direccion de la luz para no verse planos
    const opt = fieldOptions(quality);
    const big: FieldOptions = lite ? { dir: false, steps: opt.steps } : opt;
    for (const m of [floor, ceil, walls]) applyLightField(m, big);
    applyLightField(this.group, opt);
  }

  private buildFixtures(sim: Simulation, theme: ThemeVisual): void {
    const { maze } = sim;
    const rng = mulberry32(sim.level.seed ^ 0xabc123);
    const spots: { x: number; z: number; alongX: boolean }[] = [];
    for (let y = 1; y < maze.H - 1; y += 2) {
      for (let x = 1; x < maze.W - 1; x += 2) {
        if (maze.rows[y][x] === "#") continue;
        const rx = (x - 1) / 2, ry = (y - 1) / 2;
        if ((rx + ry) % theme.fixtureEvery !== 0) continue;
        const w = maze.cellToWorld(x, y);
        const horiz = maze.isWalkable(x - 1, y) || maze.isWalkable(x + 1, y);
        const vert = maze.isWalkable(x, y - 1) || maze.isWalkable(x, y + 1);
        spots.push({ x: w.x, z: w.z, alongX: horiz || !vert });
      }
    }
    // tambien la fila del tunel (cada 4 celdas) para evitar un pasillo central a oscuras
    const ty = maze.tunnelRow;
    for (let x = 2; x < maze.W - 2; x += 4) {
      const w = maze.cellToWorld(x, ty);
      spots.push({ x: w.x, z: w.z, alongX: true });
    }
    const orb = theme.fixtureStyle === "orb";
    const w = theme.fixtureStyle === "tube" ? 1.5 : 0.9;
    const d = theme.fixtureStyle === "tube" ? 0.34 : 0.9;
    const glowGeo = orb ? new THREE.SphereGeometry(0.24, 14, 10) : new THREE.BoxGeometry(w, 0.03, d);
    const frameGeo = orb ? new THREE.CylinderGeometry(0.05, 0.12, 0.3, 8) : new THREE.BoxGeometry(w + 0.16, 0.07, d + 0.16);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x5a554a, roughness: 0.7, metalness: 0.3 });
    const glow = new THREE.InstancedMesh(glowGeo, glowMat, spots.length);
    const frame = new THREE.InstancedMesh(frameGeo, frameMat, spots.length);
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    spots.forEach((sp, i) => {
      const dead = rng() < theme.deadChance;
      const broken = !dead && rng() < theme.brokenChance;
      const col = new THREE.Color(theme.fixtureColors ? theme.fixtureColors[Math.floor(rng() * theme.fixtureColors.length)] : theme.fixtureColor);
      let zone = -1, edge = false, sectorZone = -1;
      sim.layout.zones.forEach((z, zi) => {
        const zw = maze.cellToWorld(z.cell[0], z.cell[1]);
        const d = Math.hypot(zw.x - sp.x, zw.z - sp.z) / CELL;
        if (d <= z.r + 0.5 && zone < 0) { zone = zi; edge = d > z.r - 0.9; }
        if (d <= z.r * 1.85 + 0.5 && sectorZone < 0) { sectorZone = zi; }
      });
      this.fixtures.push({ x: sp.x, z: sp.z, dead, broken, phase: rng() * 6.28, speed: 5 + rng() * 9, level: 1, color: col, baseColor: col.clone(), zone, edge, sectorZone });
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sp.alongX ? 0 : Math.PI / 2);
      this.tmpM.compose(new THREE.Vector3(sp.x, orb ? WALL_H - 0.5 : WALL_H - 0.045, sp.z), q, s);
      glow.setMatrixAt(i, this.tmpM);
      this.tmpM.compose(new THREE.Vector3(sp.x, orb ? WALL_H - 0.18 : WALL_H - 0.03, sp.z), q, s);
      frame.setMatrixAt(i, this.tmpM);
      glow.setColorAt(i, this.fixtureCol.copy(col).multiplyScalar(dead ? 0.06 : 2.2));
    });
    glow.instanceMatrix.needsUpdate = true;
    frame.instanceMatrix.needsUpdate = true;
    glow.frustumCulled = false;
    frame.frustumCulled = false;
    this.group.add(frame, glow);
    this.fixtureMesh = glow;

    this.field.setFixtures(spots);
  }

  private makePellet(x: number, z: number): PelletView {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const coreMat = new THREE.MeshStandardMaterial({ color: 0xffe6a0, emissive: 0xffa022, emissiveIntensity: 1.25, roughness: 0.25 });
    withTime(coreMat, "", "pellet", true);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 18), coreMat);
    core.position.y = 0.75;
    group.add(core);
    const halo = new THREE.Sprite(haloMaterial(0xff8a1e, 0.5));
    halo.position.y = 0.75;
    group.add(halo);
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(
        new THREE.TorusGeometry(0.46 + i * 0.1, 0.012, 6, 40),
        new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      r.position.y = 0.75;
      r.rotation.x = Math.PI / 2 + i * 0.7;
      r.rotation.y = i * 1.2;
      group.add(r);
      rings.push(r);
    }
    this.group.add(group);
    return { group, core, halo, rings, x, z, eaten: false, fade: 1 };
  }

  private buildSteamValves(sim: Simulation): void {
    if (!sim.steamVents.length) return;
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x4b3b30, roughness: 0.65, metalness: 0.55 });
    const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x2c241e, roughness: 0.5, metalness: 0.7 });
    const pipeGeo = new THREE.CylinderGeometry(0.055, 0.055, WALL_H, 8);
    const nozzleGeo = new THREE.CylinderGeometry(0.08, 0.06, 0.22, 8);
    const gaugeGeo = new THREE.SphereGeometry(0.055, 8, 6);

    for (const v of sim.steamVents) {
      this.steamSpots.push({ x: v.x + v.wall[0] * 0.5, z: v.z + v.wall[1] * 0.5 });
      const g = new THREE.Group();
      const wx = v.x + v.wall[0] * (CELL * 0.43);
      const wz = v.z + v.wall[1] * (CELL * 0.43);
      g.position.set(wx, 0, wz);

      const pipe = new THREE.Mesh(pipeGeo, pipeMat);
      pipe.position.y = WALL_H / 2;
      g.add(pipe);

      const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
      nozzle.position.set(-v.wall[0] * 0.08, 1.15, -v.wall[1] * 0.08);
      nozzle.rotation.z = v.wall[0] * (Math.PI / 2);
      nozzle.rotation.x = -v.wall[1] * (Math.PI / 2);
      g.add(nozzle);

      const indMat = new THREE.MeshBasicMaterial({ color: 0x3a281c });
      const gauge = new THREE.Mesh(gaugeGeo, indMat);
      gauge.position.set(-v.wall[0] * 0.14, 1.32, -v.wall[1] * 0.14);
      g.add(gauge);
      this.steamValveMats.push(indMat);
      this.group.add(g);
    }
  }

  /** Reconstruye la malla 3D de muros cuando un pasillo cambia de estructura (geometria no euclidiana). */
  rebuildWalls(maze: Simulation["maze"], changed: readonly (readonly [number, number])[] = []): void {
    this.field.refresh(changed);
    this.walls.geometry.dispose();
    this.walls.geometry = buildWallGeometry(maze, { withConnectors: true });
    // lo que colgaba de un muro que ya no esta (o quedo dentro de uno nuevo) desaparece con el
    const cells = new Set(changed.map(([x, y]) => y * maze.W + x));
    const inChanged = (x: number, z: number) => { const [cx, cy] = maze.worldToCell(x, z); return cells.has(cy * maze.W + cx); };
    this.lamps = this.lamps.filter((l) => !inChanged(l.x, l.z));
    for (const m of this.decals.children as THREE.InstancedMesh[]) {
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, this.tmpM);
        const e = this.tmpM.elements, len = Math.hypot(e[8], e[10]) || 1;
        if (!inChanged(e[12] - (e[8] / len) * 0.2, e[14] - (e[10] / len) * 0.2)) continue;
        m.setMatrixAt(i, this.zeroM);
        m.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /** Reubica un nodo si un cambio de pasillo lo traslado a la nueva abertura. */
  moveDot(fromCellIndex: number, toCellIndex: number, x: number, z: number): void {
    const i = this.dotIndex.get(fromCellIndex);
    if (i === undefined) return;
    this.dotIndex.delete(fromCellIndex);
    this.dotIndex.set(toCellIndex, i);
    this.tmpM.makeTranslation(x, 0.46, z);
    this.dots.setMatrixAt(i, this.tmpM);
    this.dots.instanceMatrix.needsUpdate = true;
  }

  eatDot(cellIndex: number): void {
    const i = this.dotIndex.get(cellIndex);
    if (i === undefined) return;
    this.dots.setMatrixAt(i, this.zeroM);
    this.dots.instanceMatrix.needsUpdate = true;
  }

  eatPellet(index: number): void {
    const p = this.pellets[index];
    if (p) p.eaten = true;
  }

  update(u: LevelViewUpdate): void {
    sharedUniforms.uTime.value = u.time;
    const t = u.time;
    const field = this.field;
    field.begin();
    if (u.exitUnlocked && !this.exitSeen) { this.exitSeen = true; field.refresh([this.exitCell]); }
    this.interact.update(u.time, u.zoneLit, field);
    for (const l of this.lamps) {
      const flick = l.screen >= 0 ? 0.45 + 0.55 * this.screens[l.screen].color.r : 1;
      field.add(l.x, l.z, l.color, l.level * flick * (0.35 + 0.65 * u.lightsMul));
    }

    if (u.steamVents) {
      for (let i = 0; i < this.steamValveMats.length && i < u.steamVents.length; i++) {
        const st = u.steamVents[i].state;
        const m = this.steamValveMats[i];
        const spot = this.steamSpots[i];
        if (st === "erupting") {
          m.color.setHex(0xff4818);
          field.add(spot.x, spot.z, this.eruptGlow, 0.34);
        } else if (st === "warning") {
          const on = Math.sin(t * 28 + i) > 0;
          m.color.setHex(on ? 0xffb020 : 0x552208);
          if (on) field.add(spot.x, spot.z, this.warnGlow, 0.3);
        } else {
          m.color.setHex(0x3a281c);
        }
      }
    }

    // fluctuacion de luminarias
    const mesh = this.fixtureMesh;
    for (let i = 0; i < this.fixtures.length; i++) {
      const f = this.fixtures[i];
      let lv = 1;
      if (f.dead) lv = 0;
      else if (f.broken) {
        const fl = Math.sin(t * f.speed + f.phase) + Math.sin(t * f.speed * 2.7 + f.phase * 1.7);
        lv = fl > 1.3 ? 0.04 : fl > 0.9 ? 0.45 : 0.85 + 0.15 * Math.sin(t * 40 + f.phase);
        if (hash2(Math.floor(t * 20), i, 5) < 0.04) lv *= 0.2;
      } else {
        lv = 0.94 + 0.06 * Math.sin(t * 100 + f.phase);
      }
      const sz = f.sectorZone;
      const flickering = sz >= 0 && (u.zoneFlicker?.[sz] ?? 0) > 0;
      const outage = sz >= 0 && (u.sectorOutage?.[sz] ?? false);

      if (flickering && !f.dead) {
        f.color.copy(f.baseColor);
        lv *= hash2(Math.floor(t * 36), i, 13) > 0.48 ? 1.15 : 0.04;
      } else if ((f.zone >= 0 || outage) && !f.dead) {
        const zIdx = f.zone >= 0 ? f.zone : sz;
        const lit = u.zoneLit[zIdx] ?? 0;
        if (lit <= 0) {
          // luz de emergencia tenue y roja en las zonas oscuras o en apagon de sector
          const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + f.phase);
          lv = f.edge ? 0.08 + 0.12 * pulse : 0.04 + 0.08 * pulse;
          f.color.setHex(0xb82818);
        } else if (lit < 2.5 || lit > 13.2) {
          f.color.copy(f.baseColor);
          lv *= hash2(Math.floor(t * 28), i, 9) > 0.45 ? 1 : 0.15; // chisporrotea al encender y al apagarse
        } else {
          f.color.copy(f.baseColor);
        }
      }
      for (const g of u.ghosts) {
        const gd = Math.hypot(g.x - f.x, g.z - f.z);
        if (gd < 8 && hash2(Math.floor(t * 14), i, 11) < ((8 - gd) / 8) * 0.6) lv *= 0.06;
      }
      lv *= u.lightsMul;
      if (u.lightsMul < 0.25 && !f.dead) {
        // apagon: tenue luz de emergencia de evacuacion
        f.color.setHex(0xa62014);
        lv = Math.max(lv, 0.06 + 0.08 * (0.5 + 0.5 * Math.sin(t * 3.2 + f.phase)));
      } else if (!flickering && !outage && (f.zone < 0 || (u.zoneLit[f.zone] ?? 0) > 0)) {
        f.color.copy(f.baseColor);
      }
      if (u.powered) lv = lv * 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 9 + f.phase));
      f.level = lv;
      field.addFixture(i, f.color, lv * this.fieldGain);
      if (mesh) {
        // la luminaria se atenua al acercarse a la camara: evita el disco blanco que satura el bloom
        const dx = f.x - u.playerX, dz = f.z - u.playerZ;
        const near = Math.min(1, Math.max(0, (Math.sqrt(dx * dx + dz * dz) - 1.0) / 3.6));
        const nearGain = 0.28 + 0.72 * near * near * (3 - 2 * near);
        mesh.setColorAt(i, this.fixtureCol.copy(f.color).multiplyScalar(f.dead ? this.deadGlow : 0.05 + lv * 2.2 * nearGain));
      }
    }
    if (mesh && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    // pellets
    for (const p of this.pellets) {
      if (p.eaten) {
        p.fade = Math.max(0, p.fade - u.dt * 3);
        p.group.visible = p.fade > 0.01;
        p.group.scale.setScalar(Math.max(0.01, p.fade));
        continue;
      }
      const pulse = 1 + 0.12 * Math.sin(t * 4.2);
      p.core.scale.setScalar(pulse);
      p.core.position.y = 0.75 + Math.sin(t * 1.7) * 0.06;
      p.halo.scale.setScalar(1.9 + 0.25 * Math.sin(t * 3.1 + 1));
      this.field.add(p.x, p.z, this.pelletGlow, 0.62 + 0.14 * Math.sin(t * 4.2));
      p.rings[0].rotation.z = t * 1.2;
      p.rings[1].rotation.z = -t * 0.9;
    }

    // efectos por tema
    const th = this.theme;
    if (th.pulse) {
      const k = 0.5 + 0.5 * Math.sin(t * th.pulse.speed);
      const beat = Math.pow(Math.max(0, Math.sin(t * th.pulse.speed * 2)), 6);
      this.wallMat.emissive.setHex(th.pulse.color);
      this.wallMat.emissiveIntensity = 0.25 + th.pulse.amount * (0.35 * k + 0.9 * beat);
    } else if (th.id === "arcade") {
      this.wallMat.emissiveIntensity = 1.25 + 0.2 * Math.sin(t * 7) + (hash2(Math.floor(t * 12), 3, 9) > 0.96 ? -0.6 : 0);
    }
    this.wallGlow.value = this.wallMat.emissiveIntensity;
    for (let i = 0; i < this.screens.length; i++) {
      this.screens[i].color.setScalar(0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * 17 + i * 2.3)) * (hash2(Math.floor(t * 15), i, 7) > 0.1 ? 1 : 0.3));
    }
    for (let i = 0; i < this.glands.length; i++) this.glands[i].scale.setScalar(1 + 0.18 * Math.sin(t * 2.1 + i));
    if (this.waterNormal) this.waterNormal.offset.set(t * 0.012, t * 0.007);

    this.exit.update(u.dt, u.exitUnlocked, t);
    field.add(this.exit.glow.x, this.exit.glow.z, this.exit.glow.color, this.exit.glow.level);
  }

  /** La luz ambiente de la escena, para el fondo del tunel (su material no es de three y no la recibe solo). */
  setAmbient(hemi: THREE.HemisphereLight, ambient: THREE.AmbientLight): void {
    const c = this.tunnelAmbient.copy(hemi.color).add(hemi.groundColor).multiplyScalar(hemi.intensity * 0.5);
    c.r += ambient.color.r * ambient.intensity; c.g += ambient.color.g * ambient.intensity; c.b += ambient.color.b * ambient.intensity;
    c.multiplyScalar(1 / Math.PI);
  }

  dispose(): void {
    disposeObject(this.group);
    this.noGlow?.dispose();
    this.group.clear();
    this.waterNormal?.dispose();
    this.field.dispose();
  }
}
