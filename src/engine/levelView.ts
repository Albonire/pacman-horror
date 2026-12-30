// Vista 3D de un nivel: entorno (suelo, techo, paredes, luminarias), puntos, pellets, puerta y polvo.

import * as THREE from "three";
import { CELL, WALL_H } from "../config/constants";
import { fbmField, hash2 } from "../gfx/noise";
import { Surface } from "../gfx/texkit";
import type { ThemeTextures, ThemeVisual } from "../gfx/themes";
import { mulberry32 } from "../sim/rng";
import type { Simulation } from "../sim/simulation";
import { disposeObject, emberMaterial, haloMaterial, surfaceMaterial, sharedUniforms, type LiteLook } from "./materials";
import { applyLightField, LF_FOG_GLSL, LF_GLSL, lfUniforms, LightField, type FieldOptions } from "./lightField";
import { DotField } from "./dots";
import { FruitView } from "./fruitView";
import { fixtureModel } from "./fixtureModel";
import { BLACK, IRON, type Kit, makeKit, RED } from "./kit";
import { elbows, Sculpt } from "./sculpt";
import { InteractViews } from "./interactViews";
import { buildDecals, DECALS } from "./decals";
import { buildProps, type PropLamp, type PropsResult } from "./propsBuilder";
import { buildWallGeometry, WALL_CELLS, wallPhase } from "./wallGeometry";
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
  sparks: THREE.Mesh;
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
  /** Boca de Pac-Man: ahi van a parar los nodos comidos. */
  mouth: THREE.Vector3;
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

  readonly dots: DotField;
  readonly fruit: FruitView;
  private fixtureMesh: THREE.InstancedMesh | null = null;
  private fixtureCol = new THREE.Color();
  private curtains: THREE.Mesh[] = [];
  private noGlow: THREE.Texture | null = null;
  private readonly wallGlow = { value: 1.2 };
  private readonly tunnelAmbient = new THREE.Color(0, 0, 0);
  private tmpM = new THREE.Matrix4();
  private zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  private lamps: PropLamp[] = [];
  private hung: PropsResult["hung"] = [];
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
  private screens: readonly THREE.MeshBasicMaterial[] = [];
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
    const lite = (l: LiteLook) => (quality === "low" ? l : undefined);
    this.field = new LightField(maze);
    this.field.bind();
    this.fieldGain = theme.fixtureIntensity * FIXTURE_GAIN;
    this.deadGlow = theme.fixtureStyle === "orb" ? 0.2 : 0.08; // apagada, pero no un agujero negro

    // ---- suelo y techo ----
    const margin = CELL * 2;
    const planeGeo = new THREE.PlaneGeometry(mazeW + margin, mazeD + margin);
    const fr = theme.floorCells;
    const rep: [number, number] = [(mazeW + margin) / CELL / fr, (mazeD + margin) / CELL / fr];
    const floor = new THREE.Mesh(planeGeo, surfaceMaterial(tex.floor, rep, {}, { scale: 0.12, strength: 0.4, detail: 0.16 }, 1, lite(theme.lite.floor)));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    const ceil = new THREE.Mesh(planeGeo.clone(), surfaceMaterial(tex.ceiling, rep, {}, { scale: 0.1, strength: 0.3, detail: 0.12 }, 1, lite(theme.lite.ceiling)));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_H;
    this.group.add(ceil);

    // ---- paredes ----
    const wallGeo = buildWallGeometry(maze, { withConnectors: true });
    const wallMat = surfaceMaterial(tex.wall, [1, 1], { vertexColors: true }, { scale: 0.2, strength: 0.38, vertical: true, detail: 0.2 }, theme.wallBump, lite(theme.lite.wall));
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
      wt.map.dispose();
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

    // ---- utileria y marcas de los muros ----
    const kit = makeKit(sim.level.seed ^ 0x51ab, tex.wall, quality === "low");
    const props = buildProps(sim, theme.id, kit);
    this.group.add(props.group);
    this.screens = kit.screens;
    this.vents = props.vents;
    this.glands = props.glands;
    this.lamps = props.lamps;
    this.hung = props.hung;
    this.interact = new InteractViews(sim, kit);
    this.group.add(this.interact.group);
    const valves = this.buildSteamValves(sim, kit);
    this.decals = buildDecals(sim, DECALS[theme.id] ?? [], quality === "low" ? 0.6 : 1, [...props.group.children, ...this.interact.group.children, ...valves]);
    this.group.add(this.decals);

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
        uPhase: { value: new THREE.Vector2(...[1, -1].map((nz) => wallPhase(0, nz, 0, maze.cellToWorld(0, maze.tunnelRow).z - nz * CELL))) },
      },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        #define LF_STEPS 4
        uniform vec3 uVoid, uGlow, uAmb, fogColor; uniform float fogDensity; uniform vec2 uFloorOff, uPhase; uniform float uLift, uMid, uFloorScale, uGlowK;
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
          if (abs(tz) < abs(ty)) { nor = vec3(0.0, 0.0, -sign(ray.z)); vec2 q = vec2(p.x * nor.z / ${(CELL * WALL_CELLS).toFixed(2)} + (nor.z > 0.0 ? uPhase.x : uPhase.y), p.y / ${WALL_H.toFixed(2)}); alb = texture2D(uWall, q).rgb; glow = texture2D(uWallGlow, q).rgb * uGlow * uGlowK; }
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
    this.buildFixtures(sim, theme, kit);

    // ---- nodos ----
    this.dots = new DotField(maze, sim.dotGrid);
    this.group.add(this.dots.halo, this.dots.mesh);

    // ---- pellets de poder ----
    for (const p of sim.pellets) this.pellets.push(this.makePellet(p.x, p.z));

    this.fruit = new FruitView(sim.level.fruit, kit);
    this.group.add(this.fruit.group);

    // ---- salida ----
    this.exitCell = maze.exit;
    this.exit = makeExitDoor(maze, kit);
    this.group.add(this.exit.group);

    if (theme.lift) for (const m of [floor, ceil, walls]) (m.material as THREE.MeshStandardMaterial).color.setScalar(theme.lift);
    // todo lo que tiene material estandar recibe el campo de luz. En calidad baja las superficies grandes hacen una
    // sola consulta; los objetos (pocos pixeles) deducen siempre la direccion de la luz para no verse planos
    const opt = fieldOptions(quality);
    const big: FieldOptions = quality === "low" ? { dir: false, steps: opt.steps } : opt;
    for (const m of [floor, ceil, walls]) applyLightField(m, big);
    applyLightField(this.group, opt);
  }

  private buildFixtures(sim: Simulation, theme: ThemeVisual, kit: Kit): void {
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
    const model = fixtureModel(theme.fixtureStyle, kit);
    const glow = new THREE.InstancedMesh(model.glow, model.glowMat, spots.length);
    const frame = new THREE.InstancedMesh(model.frame, model.frameMat, spots.length);
    const q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), tilt = new THREE.Matrix4(), arm = new THREE.Matrix4();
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
      this.tmpM.compose(new THREE.Vector3(sp.x, WALL_H - 0.002, sp.z), q, one);
      // una de cada dos muertas se ha soltado de un lado y cuelga
      const loose = hash2(i, 3, sim.level.seed & 1023);
      if (dead && model.hinge && loose < 0.5) {
        this.tmpM.multiply(tilt.makeTranslation(model.hinge, 0, 0)).multiply(arm.makeRotationZ(0.24 + loose * 0.5)).multiply(tilt.makeTranslation(-model.hinge, 0, 0));
      }
      glow.setMatrixAt(i, this.tmpM);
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
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.21, 24, 18), emberMaterial(new THREE.Color(2.1, 1.12, 0.3), true, 0.5));
    core.position.y = 0.75;
    const halo = new THREE.Sprite(haloMaterial(0xff8a1e, 0.5));
    halo.position.y = 0.75;
    // brasas sueltas que le dan vueltas en dos orbitas
    const s = new Sculpt(5, false);
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + (k % 2) * 0.35, r = 0.35 + (k % 3) * 0.045, tip = k % 2 ? 0.55 : -0.4;
      s.ball(0.013 + (k % 3) * 0.006, 0xffffff, [Math.cos(a) * r, Math.sin(a) * r * Math.sin(tip), Math.sin(a) * r * Math.cos(tip)], undefined, 7);
    }
    const sparks = new THREE.Mesh(s.geometry(), emberMaterial(new THREE.Color(1.9, 0.85, 0.2)));
    sparks.position.y = 0.75;
    group.add(core, halo, sparks);
    this.group.add(group);
    return { group, core, halo, sparks, x, z, eaten: false, fade: 1 };
  }

  /** Bajante con boquilla: el piloto avisa antes de que escupa vapor. */
  private buildSteamValves(sim: Simulation, kit: Kit): THREE.Object3D[] {
    if (!sim.steamVents.length) return [];
    const s = new Sculpt(61), lampGeo = new THREE.SphereGeometry(0.042, 12, 8), pipe = 0x6a5444, side: [number, number, number] = [Math.PI / 2, 0, 0];
    s.tube(elbows([[0, 0, 0.12], [0, WALL_H, 0.12]], 0.1), 0.06, pipe, 12);
    for (const y of [0.42, 0.86, 1.5, 2.5]) {
      for (const q of [-1, 1]) s.cyl(0.098, 0.098, 0.02, IRON, [0, y + q * 0.013, 0.12], undefined, 14);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; s.cyl(0.01, 0.01, 0.066, 0x8d908c, [Math.cos(a) * 0.08, y, 0.12 + Math.sin(a) * 0.08], undefined, 6); }
    }
    for (const y of [0.64, 2.0]) s.box([0.2, 0.05, 0.12], IRON, [0, y, 0.05], 0.008);
    // boquilla acampanada, tiznada por dentro
    s.cyl(0.05, 0.05, 0.12, pipe, [0, 1.15, 0.22], side, 12).cyl(0.092, 0.05, 0.1, 0x7a6250, [0, 1.15, 0.32], side, 14).cyl(0.082, 0.082, 0.004, BLACK, [0, 1.15, 0.3705], side, 14);
    for (let k = 0; k < 3; k++) s.box([0.17, 0.01, 0.01], IRON, [0, 1.11 + k * 0.04, 0.374]);
    s.cyl(0.013, 0.013, 0.12, 0x8d908c, [0.1, 1.15, 0.2], [0, 0, Math.PI / 2], 7).ring(0.06, 0.009, RED, [0.165, 1.15, 0.2], [0, Math.PI / 2, 0], 16).box([0.008, 0.115, 0.012], RED, [0.165, 1.15, 0.2]).box([0.008, 0.012, 0.115], RED, [0.165, 1.15, 0.2]);
    s.box([0.3, 0.3, 0.008], 0x9a8a5a, [0.3, 1.62, 0.006], 0.003).hazard(0.21, [0.3, 1.6, 0.0115]);
    s.cyl(0.055, 0.06, 0.03, IRON, [0, 1.36, 0.185], side, 12);
    const body = s.geometry();
    return sim.steamVents.map((v) => {
      this.steamSpots.push({ x: v.x + v.wall[0] * 0.5, z: v.z + v.wall[1] * 0.5 });
      const g = new THREE.Group(), lampMat = new THREE.MeshBasicMaterial({ color: 0x3a281c }), lamp = new THREE.Mesh(lampGeo, lampMat), mesh = new THREE.Mesh(body, kit.worn);
      mesh.castShadow = mesh.receiveShadow = true;
      lamp.position.set(0, 1.36, 0.21);
      g.add(mesh, lamp);
      g.position.set(v.x + (v.wall[0] * CELL) / 2, 0, v.z + (v.wall[1] * CELL) / 2);
      g.rotation.y = Math.atan2(-v.wall[0], -v.wall[1]);
      this.steamValveMats.push(lampMat);
      this.group.add(g);
      return g;
    });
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
    for (const h of this.hung) if (h.obj.visible && h.cells.some(([x, y]) => cells.has(y * maze.W + x))) {
      h.obj.visible = false;
      const near = (p: { x: number; z: number }) => Math.hypot(p.x - h.obj.position.x, p.z - h.obj.position.z) < 0.9;
      this.vents = this.vents.filter((v) => !near(v));
      this.lamps = this.lamps.filter((l) => !near(l));
    }
    for (const m of this.decals.children as THREE.InstancedMesh[]) {
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, this.tmpM);
        const e = this.tmpM.elements, len = Math.hypot(e[8], e[10]) || 1;
        // en el centro y en los dos extremos: el muro que la sostiene y el hueco desde el que se ve
        const hit = [-0.49, 0, 0.49].some((k) => [-0.2, 0.2].some((d) => inChanged(e[12] + e[0] * k + (e[8] / len) * d, e[14] + e[2] * k + (e[10] / len) * d)));
        if (!hit) continue;
        m.setMatrixAt(i, this.zeroM);
        m.instanceMatrix.needsUpdate = true;
      }
    }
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
    this.interact.update(u.time, u.dt, u.zoneLit, field);
    this.dots.update(u.dt, u.mouth.x, u.mouth.y, u.mouth.z);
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
      const beat = Math.max(0, Math.sin(t * 4.2));
      p.core.scale.setScalar(0.94 + 0.16 * beat * beat); // late como un corazon
      p.core.position.y = p.sparks.position.y = 0.75 + Math.sin(t * 1.7) * 0.06;
      p.halo.scale.setScalar(1.9 + 0.25 * Math.sin(t * 3.1 + 1));
      this.field.add(p.x, p.z, this.pelletGlow, 0.62 + 0.14 * Math.sin(t * 4.2));
      p.sparks.rotation.set(0.2 * Math.sin(t * 0.7), t * 1.1, 0);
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
