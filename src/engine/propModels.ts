// Modelos de la utileria de cada tema. Origen en el suelo, x a lo largo de la pared, +z hacia el pasillo. Cada mueble son
// una o dos mallas (chapa y tela), mas lo que brille.

import * as THREE from "three";
import { hash2, mix, smoothstep } from "../gfx/noise";
import { ARCADE_GAMES, arcadeArt, puddleTexture, SCREENS, screenTexture, toxicLabelTexture, wetFloorTexture } from "../gfx/propTex";
import { BLACK, IRON, type Kit, PAPER, pick, STEEL } from "./kit";
import { emberMaterial } from "./materials";
import { curve, elbows, Sculpt, type V3 } from "./sculpt";

export interface Prop {
  obj: THREE.Object3D;
  w: number; // ancho a lo largo de la pared
  d: number; // profundidad hacia el pasillo
  collide: boolean;
  /** Colgado de la pared: se ignora la profundidad. */
  wall?: boolean;
  /** Luz que emite: color y nivel. */
  lamp?: { color: number; level: number };
}

type Factory = (k: Kit) => Prop;

const tmp = new THREE.Color();
const mul = (c: number, k: number): number => tmp.set(c).multiplyScalar(k).getHex();
const group = (...parts: THREE.Object3D[]): THREE.Group => { const g = new THREE.Group(); g.add(...parts); return g; };
const plane = (w: number, h: number, mat: THREE.Material, at: V3, rx = 0, ry = 0): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(...at); m.rotation.set(rx, ry, 0);
  return m;
};

const FACTORIES = {
  // ---------------------------------------------------------------- oficinas
  cabinet: ({ rng, worn }) => {
    const s = new Sculpt(rng() * 999), c = pick(rng, [0x6d7263, 0x84785c, 0x59605f, 0x74593f]);
    s.box([0.5, 1.28, 0.53], c, [0, 0.69, -0.025], 0.014).box([0.46, 0.06, 0.48], BLACK, [0, 0.03, -0.02]);
    const ajar = rng() < 0.7 ? 1 + Math.floor(rng() * 3) : -1, pull = 0.12 + rng() * 0.14;
    for (let i = 0; i < 4; i++) {
      const y = 0.215 + i * 0.31, out = i === ajar ? pull : rng() * 0.01, z = 0.255;
      s.box([0.464, 0.302, 0.012], BLACK, [0, y, z - 0.012]);
      s.group({ at: [0, y, z + out], rot: i === ajar ? [0.02, 0, (rng() - 0.5) * 0.05] : undefined }, () => {
        if (i === ajar) {
          s.box([0.42, 0.2, pull], mul(c, 0.4), [0, -0.03, -pull / 2]);
          for (let f = 0; f < 6; f++) s.box([0.36 - rng() * 0.05, 0.17 + rng() * 0.05, 0.006], f % 3 ? PAPER : 0xa08a4a, [(rng() - 0.5) * 0.04, 0.045, -pull * (f + 0.6) / 6.6], 0, [-0.12 + rng() * 0.3, 0, (rng() - 0.5) * 0.08]);
        }
        s.box([0.45, 0.288, 0.022], mul(c, 0.95 + rng() * 0.25), [0, 0, 0.004], 0.007);
        s.box([0.12, 0.05, 0.008], STEEL, [0, 0.08, 0.018]).box([0.1, 0.034, 0.004], PAPER, [0, 0.08, 0.0235]);
        s.box([0.14, 0.016, 0.014], 0xb4b2a4, [0, 0.0, 0.04], 0.005);
        for (const x of [-0.06, 0.06]) s.box([0.012, 0.014, 0.03], 0x77766c, [x, 0, 0.025]);
      });
    }
    // encima quedo algo a medio archivar
    if (rng() < 0.7) for (let k = 0; k < 4; k++) s.box([0.3, 0.012 + rng() * 0.02, 0.23], k % 2 ? PAPER : 0x6e3f2c, [(rng() - 0.5) * 0.08, 1.345 + k * 0.026, (rng() - 0.5) * 0.06], 0, [0, (rng() - 0.5) * 0.7, 0]);
    return { obj: s.mesh(worn), w: 0.55, d: 0.6, collide: true };
  },

  boxes: ({ rng, soft }) => {
    const s = new Sculpt(rng() * 999), n = rng() < 0.6 ? 3 : 2, tape = 0xb79a62;
    let y = 0;
    for (let i = 0; i < n; i++) {
      const w = [0.62, 0.5, 0.38][i], h = [0.42, 0.34, 0.27][i], d = [0.5, 0.42, 0.34][i], c = pick(rng, [0x9a744a, 0x84603c, 0xa68558]), open = i === n - 1;
      s.group({ at: [(rng() - 0.5) * 0.09, y + h / 2, (rng() - 0.5) * 0.06], rot: [0, (rng() - 0.5) * 0.42, (rng() - 0.5) * 0.03] }, () => {
        s.box([w, h, d], c, [0, 0, 0], 0.006);
        s.box([0.055, h * 0.36, 0.003], tape, [0, h * 0.33, d / 2 + 0.001]);
        s.box([0.15, 0.09, 0.003], PAPER, [w * 0.24, -h * 0.12, d / 2 + 0.001], 0, [0, 0, (rng() - 0.5) * 0.1]);
        for (const x of [-1, 1]) s.box([0.003, 0.028, 0.1], 0x130d08, [x * (w / 2 + 0.0005), h * 0.2, 0]);
        if (!open) { s.box([0.055, 0.003, d + 0.003], tape, [0, h / 2 + 0.001, 0]); return; }
        // la de arriba esta abierta, con papeles
        s.box([w - 0.03, 0.004, d - 0.03], 0x120c07, [0, h / 2 + 0.001, 0]);
        for (let k = 0; k < 4; k++) s.box([w * 0.55, 0.003, d * 0.6], PAPER, [(rng() - 0.5) * 0.06, h / 2 + 0.008 + k * 0.008, (rng() - 0.5) * 0.06], 0, [(rng() - 0.5) * 0.12, rng() * 1.2, (rng() - 0.5) * 0.12]);
        for (const q of [-1, 1]) {
          const a = 0.35 + rng() * 0.8, b = 0.35 + rng() * 0.8;
          s.group({ at: [(q * w) / 2, h / 2, 0], rot: [0, 0, -q * a] }, () => s.box([0.005, w * 0.42, d - 0.01], c, [0, w * 0.21, 0]));
          s.group({ at: [0, h / 2, (q * d) / 2], rot: [q * b, 0, 0] }, () => s.box([w - 0.01, d * 0.42, 0.005], c, [0, d * 0.21, 0]));
        }
      });
      y += h + 0.004;
    }
    return { obj: s.mesh(soft), w: 0.8, d: 0.7, collide: true };
  },

  /** Silla de oficina: o mira a la pared, o esta volcada. */
  chair: ({ rng, worn, soft }) => {
    const m = new Sculpt(rng() * 999), c = new Sculpt(rng() * 999), cloth = pick(rng, [0x8a5f34, 0x5f7550, 0x56617a]);
    // volcada queda a lo largo del muro: de punta se hundiria en el
    const fallen = rng() < 0.35, turn = (fallen && rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * (fallen ? 0.44 : 0.9);
    const place = fallen ? { at: [Math.cos(turn) * 0.08, 0.27, 0] as V3, rot: [0, turn, Math.PI / 2 - 0.06] as V3 } : { rot: [0, turn, 0] as V3 };
    m.group(place, () => m.group({ at: [0, fallen ? -0.42 : 0, 0] }, () => {
      for (let k = 0; k < 5; k++) m.group({ rot: [0, (k / 5) * Math.PI * 2, 0] }, () => m.box([0.035, 0.03, 0.27], IRON, [0, 0.085, 0.14], 0.008, [0.12, 0, 0]).cyl(0.026, 0.026, 0.03, BLACK, [0, 0.03, 0.265], [0, 0, Math.PI / 2], 10));
      m.cyl(0.028, 0.034, 0.33, STEEL, [0, 0.26, 0], undefined, 10).box([0.2, 0.025, 0.24], IRON, [0, 0.425, 0]).box([0.05, 0.34, 0.018], IRON, [0, 0.6, -0.235], 0.004, [-0.1, 0, 0]);
      for (const x of [-0.24, 0.24]) m.box([0.03, 0.16, 0.03], IRON, [x, 0.55, 0]).box([0.05, 0.028, 0.24], BLACK, [x, 0.64, 0.01], 0.01);
    }));
    c.group(place, () => c.group({ at: [0, fallen ? -0.42 : 0, 0] }, () => {
      c.pad([0.44, 0.085, 0.42], cloth, [0, 0.475, 0], 0.036).pad([0.4, 0.38, 0.07], cloth, [0, 0.82, -0.255], 0.032, [-0.12, 0, 0]);
      // el relleno asoma por un desgarron
      c.box([0.12, 0.02, 0.09], 0xa88f4c, [0.09, 0.512, 0.07], 0.008, [0, 0.6, 0]).box([0.1, 0.13, 0.02], 0xa88f4c, [-0.07, 0.87, -0.227], 0.008, [-0.12, 0, 0.4]);
    }));
    return { obj: group(m.mesh(worn), c.mesh(soft)), w: fallen ? 1.1 : 0.66, d: fallen ? 0.78 : 0.7, collide: true };
  },

  /** Dispensador de agua con el botellon turbio. */
  cooler: ({ rng, worn, plastic }) => {
    const s = new Sculpt(rng() * 999), jug = new Sculpt(rng() * 999), c = 0xb3ab90, level = 0.1 + rng() * 0.16;
    s.box([0.31, 0.93, 0.3], c, [0, 0.475, 0], 0.018).box([0.23, 0.2, 0.02], BLACK, [0, 0.74, 0.143]).box([0.21, 0.015, 0.07], IRON, [0, 0.645, 0.17], 0.003).box([0.27, 0.42, 0.006], mul(c, 0.8), [0, 0.32, 0.151]);
    for (const [x, t] of [[-0.05, 0x8f1f16], [0.05, 0x1f4a78]] as const) s.box([0.028, 0.035, 0.05], t, [x, 0.79, 0.165], 0.005);
    jug.lathe([[0.03, 0], [0.034, 0.05], [0.12, 0.1], [0.132, 0.13], [0.132, 0.2], [0.124, 0.215], [0.132, 0.23], [0.132, 0.33], [0.124, 0.345], [0.132, 0.36], [0.128, 0.41], [0.02, 0.425]],
      (o, x, y) => { o.set(y < level + 0.1 ? 0x2c4630 : 0x7d9b98); if (Math.abs(y - level - 0.1) < 0.03) o.set(0x55603a); if (y > 0.12 && x > 0.09) o.multiplyScalar(1.5); }, { at: [0, 0.93, 0] }, 18);
    return { obj: group(s.mesh(worn), jug.mesh(plastic)), w: 0.36, d: 0.38, collide: true };
  },

  // ---------------------------------------------------------------- piscinas
  lifebuoy: ({ rng, plastic }) => {
    const s = new Sculpt(rng() * 999, false), y = 1.42, tilt = (rng() - 0.5) * 0.5;
    s.group({ at: [0, y, 0.1], rot: [0.06, 0, tilt] }, () => {
      s.add(new THREE.TorusGeometry(0.29, 0.082, 12, 48), (o, px, py) => {
        const a = ((Math.atan2(py, px) / Math.PI) * 2 + 4) % 1;
        o.set(a > 0.32 && a < 0.68 ? 0x9c1f16 : 0xc9c8b6).lerp(tmp.set(0x35502e), smoothstep(0.05, -0.34, py) * 0.6);
      }, {}, [1.8, 0.5]);
      const rope: V3[] = [];
      for (let k = 0; k <= 32; k++) { const a = (k / 32) * Math.PI * 2, r = 0.372 + 0.05 * Math.abs(Math.sin(a * 2)); rope.push([Math.cos(a) * r, Math.sin(a) * r, 0.01 + 0.012 * Math.sin(a * 7)]); }
      s.tube(rope.map((p) => new THREE.Vector3(...p)), 0.011, 0xa8986a, 5);
      for (let k = 0; k < 4; k++) s.group({ rot: [0, 0, (k * Math.PI) / 2] }, () => s.box([0.05, 0.03, 0.175], 0xa8986a, [0.29, 0, 0], 0.01));
    });
    s.cyl(0.014, 0.014, 0.14, STEEL, [Math.sin(-tilt) * 0.2, y + 0.2, 0.07], [Math.PI / 2, 0, 0], 8).box([0.09, 0.09, 0.012], STEEL, [Math.sin(-tilt) * 0.2, y + 0.2, 0.005], 0.004);
    return { obj: s.mesh(plastic), w: 0.9, d: 0.2, collide: false, wall: true };
  },

  cone: ({ rng, plastic }) => {
    const s = new Sculpt(rng() * 999), down = rng() < 0.4;
    s.group(down ? { at: [0, 0.155, 0], rot: [0, (rng() - 0.5) * 1.1 + (rng() < 0.5 ? Math.PI : 0), Math.PI / 2 - 0.22] } : { rot: [0, rng(), 0] }, () => s.group({ at: [0, down ? -0.2 : 0, 0] }, () => {
      s.box([0.36, 0.035, 0.36], 0x8f3a0c, [0, 0.02, 0], 0.012);
      s.lathe([[0.135, 0.03], [0.125, 0.05], [0.098, 0.17], [0.092, 0.19], [0.073, 0.29], [0.067, 0.31], [0.051, 0.4], [0.046, 0.42], [0.026, 0.52], [0.02, 0.525], [0.016, 0.5]],
        (o, _x, py) => { o.set((py > 0.18 && py < 0.3) || (py > 0.305 && py < 0.41 && py > 0.39) ? 0xc9c5b4 : 0xb8480e); if (py < 0.05) o.multiplyScalar(0.7); }, {}, 18);
    }));
    return { obj: s.mesh(plastic), w: 0.42, d: 0.42, collide: true };
  },

  /** Cartel plegable de piso mojado. */
  sign: ({ rng, plastic }) => {
    const s = new Sculpt(rng() * 999), art = new THREE.MeshStandardMaterial({ map: wetFloorTexture(), roughness: 0.6 }), g = new THREE.Group(), lean = 0.2;
    for (const q of [-1, 1]) {
      s.group({ at: [0, 0.62, 0], rot: [-q * lean, 0, 0] }, () => s.box([0.32, 0.62, 0.016], 0x9a7410, [0, -0.31, 0], 0.005).box([0.1, 0.03, 0.02], 0x9a7410, [0, 0.012, 0], 0.006));
      const m = plane(0.29, 0.54, art, [0, 0.62 - 0.32 * Math.cos(lean) + 0.009 * Math.sin(lean), q * (0.32 * Math.sin(lean) + 0.0105)], q > 0 ? -lean : lean, q > 0 ? 0 : Math.PI);
      if (q < 0) m.rotation.set(0, Math.PI, 0), m.rotateX(-lean);
      g.add(m);
    }
    g.add(s.mesh(plastic));
    g.rotation.y = (rng() - 0.5) * 0.8;
    return { obj: group(g), w: 0.4, d: 0.4, collide: true };
  },

  /** Un pato de goma demasiado grande, que mira. */
  duck: ({ rng, plastic }) => {
    const s = new Sculpt(rng() * 999, false);
    const skin = (o: THREE.Color, _x: number, y: number) => { o.set(0xb8921e).lerp(tmp.set(0x2f4a26), smoothstep(0.02, -0.13, y) * 0.85); };
    s.group({ at: [0, 0, 0.035], rot: [0, (rng() - 0.5) * 0.9, (rng() - 0.5) * 0.1] }, () => {
      s.ball(0.2, skin, [0, 0.17, -0.02], [1.05, 0.85, 1.25], 20).ball(0.09, 0xb8921e, [0, 0.27, -0.25], [0.7, 0.9, 1.1], 12);
      for (const q of [-1, 1]) s.add(new THREE.SphereGeometry(0.11, 12, 8), 0xa8841a, { at: [q * 0.19, 0.2, -0.05], scale: [0.35, 0.65, 1.15], rot: [0.2, 0, q * 0.15] }, [0.5, 0.3]);
      s.ball(0.135, 0xbf9820, [0, 0.42, 0.1], [1, 0.98, 1], 18);
      s.add(new THREE.SphereGeometry(0.07, 12, 8), 0xa6400e, { at: [0, 0.395, 0.24], scale: [1, 0.32, 0.95], rot: [-0.18, 0, 0] }, [0.4, 0.2]).add(new THREE.SphereGeometry(0.06, 12, 8), 0x7e2c08, { at: [0, 0.372, 0.225], scale: [0.95, 0.26, 0.9], rot: [0.2, 0, 0] }, [0.4, 0.2]);
      for (const q of [-1, 1]) s.ball(0.036, 0x050404, [q * 0.062, 0.458, 0.2], [1, 1.3, 0.6], 12);
    });
    return { obj: s.mesh(plastic), w: 0.54, d: 0.6, collide: true };
  },

  // ---------------------------------------------------------------- salon recreativo
  arcade: ({ rng, screens, worn, glow }) => {
    const art = arcadeArt(Math.floor(rng() * ARCADE_GAMES)), dead = rng() < 0.28, hw = 0.355, trim = mul(art.hue, 0.8);
    // perfil lateral (z, y): bajo, vuelo del mando, hueco de la pantalla y vuelo de la marquesina
    const PROFILE = [[-0.38, 0], [0.27, 0], [0.31, 0.84], [0.4, 0.93], [0.4, 1.0], [0.15, 1.1], [0.07, 1.5], [0.24, 1.62], [0.24, 1.84], [-0.3, 1.9], [-0.38, 1.82]] as const;
    const shape = new THREE.Shape(PROFILE.map(([z, y]) => new THREE.Vector2(z, y))), sideMat = new THREE.MeshStandardMaterial({ map: art.side, roughness: 0.5 });
    const g = new THREE.Group();
    for (const q of [-1, 1]) {
      const geo = new THREE.ShapeGeometry(shape), uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) { const u = (uv.getX(i) + 0.38) / 0.78; uv.setXY(i, q > 0 ? 1 - u : u, uv.getY(i) / 1.9); }
      const m = new THREE.Mesh(geo, sideMat);
      m.position.x = q * (hw + 0.0135); m.rotation.y = q > 0 ? Math.PI / 2 : -Math.PI / 2;
      if (q > 0) geo.scale(-1, 1, 1), geo.setIndex(Array.from(geo.index!.array).reverse()), geo.computeVertexNormals();
      m.castShadow = true;
      g.add(m);
    }
    const s = new Sculpt(rng() * 999), body = 0x2b2836, slab = (a: readonly [number, number], b: readonly [number, number], c: number, thick = 0.02) => {
      const dz = b[0] - a[0], dy = b[1] - a[1];
      s.box([hw * 2, Math.hypot(dz, dy), thick], c, [0, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2], 0, [Math.atan2(dz, dy), 0, 0]);
    };
    for (let i = 1; i < PROFILE.length - 1; i++) if (i !== 5) slab(PROFILE[i], PROFILE[i + 1], i === 4 ? 0x393548 : body);
    for (const q of [-1, 1]) s.box([0.024, 1.8, 0.6], body, [q * hw, 0.92, -0.06]);
    // frente: puerta de monedas, rejilla y bisagras
    s.box([0.34, 0.4, 0.014], 0x2a2932, [0, 0.42, 0.305], 0.005, [0.047, 0, 0]);
    for (const x of [-0.07, 0.07]) s.box([0.07, 0.1, 0.012], 0x55545c, [x, 0.5, 0.32], 0.004, [0.047, 0, 0]).box([0.012, 0.045, 0.004], BLACK, [x, 0.5, 0.328], 0, [0.047, 0, 0]);
    s.box([0.2, 0.09, 0.006], 0x101014, [0, 0.32, 0.315], 0, [0.047, 0, 0]);
    // marco de la pantalla
    s.box([hw * 2, 0.06, 0.05], 0x08080c, [0, 1.115, 0.12]).box([hw * 2, 0.06, 0.05], 0x08080c, [0, 1.485, 0.05]);
    for (const q of [-1, 1]) s.box([0.075, 0.4, 0.05], 0x08080c, [q * 0.315, 1.3, 0.085], 0, [-0.197, 0, 0]);
    for (let k = 0; k < 5; k++) s.box([0.34, 0.006, 0.01], BLACK, [0, 1.545 + k * 0.014, 0.135 + k * 0.02]);
    // mando: palanca y seis botones sobre el tablero inclinado
    s.group({ at: [0, 1.056, 0.285], rot: [0.38, 0, 0] }, () => {
      s.cyl(0.035, 0.035, 0.006, IRON, [-0.19, 0.012, 0], undefined, 12).cyl(0.008, 0.008, 0.09, 0xa0a0a0, [-0.19, 0.05, 0], [0.12, 0, -0.16], 7).ball(0.027, 0x9c1622, [-0.182, 0.1, 0.006], undefined, 10);
      for (let k = 0; k < 6; k++) s.cyl(0.021, 0.024, 0.016, [0xa01c60, 0x1a86a0, 0xa8861a][k % 3], [0.0 + (k % 3) * 0.078, 0.016, (k < 3 ? -0.035 : 0.038) + (k % 3) * -0.008], undefined, 10);
    });
    g.add(s.mesh(worn));

    const v = dead ? SCREENS - 1 : Math.floor(rng() * (SCREENS - 1)), smat = new THREE.MeshBasicMaterial({ map: screenTexture(v), toneMapped: false });
    if (!dead) screens.push(smat);
    else smat.color.setScalar(0.12);
    g.add(plane(0.56, 0.37, smat, [0, 1.3, 0.1], -0.197));
    g.add(plane(0.69, 0.19, new THREE.MeshBasicMaterial({ map: art.marquee, toneMapped: false, color: new THREE.Color().setScalar(dead ? 0.05 : 0.95) }), [0, 1.73, 0.252]));
    if (!dead) {
      // canto luminoso que recorre el perfil, y los botones de devolucion
      const l = new Sculpt(rng() * 999, false), edge = PROFILE.slice(1, 9).map(([z, y], i) => {
        const [az, ay] = PROFILE[i], [bz, by] = PROFILE[i + 2], n = Math.hypot(bz - az, by - ay);
        return [z + ((by - ay) / n) * 0.009, y - ((bz - az) / n) * 0.009] as const; // hacia fuera del canto
      });
      for (const q of [-1, 1]) l.tube(elbows(edge.map(([z, y]) => [q * (hw + 0.007), Math.max(0.01, y), z]), 0.02), 0.0085, trim, 5);
      for (const x of [-0.07, 0.07]) l.box([0.03, 0.022, 0.006], 0xb02010, [x, 0.44, 0.327], 0, [0.047, 0, 0]);
      const m = l.mesh(glow); m.castShadow = m.receiveShadow = false;
      g.add(m);
    }
    return { obj: g, w: 0.8, d: 0.85, collide: true, lamp: dead ? undefined : { color: art.hue, level: 0.3 } };
  },

  // ---------------------------------------------------------------- subsuelo
  barrel: ({ rng, worn }) => {
    const s = new Sculpt(rng() * 999), n = rng() < 0.5 ? 2 : 1, g = new THREE.Group();
    const PROFILE = [[0, 0.02], [0.27, 0.02], [0.285, 0], [0.297, 0.014], [0.285, 0.034], [0.283, 0.25], [0.3, 0.275], [0.283, 0.3], [0.283, 0.58], [0.3, 0.605], [0.283, 0.63], [0.283, 0.845], [0.297, 0.865], [0.285, 0.882], [0.272, 0.868], [0.268, 0.845], [0, 0.845]] as const;
    let leaks = 0;
    for (let k = 0; k < n; k++) {
      const c = pick(rng, [0x5a3420, 0x264250, 0x55552a, 0x3d4038]), x = k * 0.62 - (n - 1) * 0.31, z = (rng() - 0.5) * 0.08, yaw = Math.sin(rng() * 6.28) * 0.6, dent = 0.02 + rng() * 0.03, da = yaw + 1.3 + rng() * 3.6, dy = 0.3 + rng() * 0.3, tilt = k ? 1 : 0; // la abolladura, lejos de la etiqueta
      const geo = new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 26), p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i), pz = p.getZ(i), py = p.getY(i), a = Math.atan2(px, pz) - da, q = 1 - dent * 3 * Math.exp(-(((Math.atan2(Math.sin(a), Math.cos(a)) / 0.5) ** 2) + ((py - dy) / 0.16) ** 2));
        p.setXYZ(i, px * q, py, pz * q);
      }
      geo.computeVertexNormals();
      s.group({ at: [x, 0, z], rot: [tilt * 0.02, 0, tilt * 0.03] }, () => {
        s.add(geo, (o, px, py, pz) => { o.set(c); if (py > 0.84 && Math.hypot(px, pz) < 0.275) o.multiplyScalar(0.5); if (py < 0.05) o.multiplyScalar(0.6); }, {}, [1.8, 1.4]);
        s.cyl(0.032, 0.032, 0.018, IRON, [0.15, 0.855, 0.06], undefined, 10).cyl(0.02, 0.02, 0.018, IRON, [-0.16, 0.855, -0.06], undefined, 8);
      });
      const label = new THREE.Mesh(new THREE.CylinderGeometry(0.2865, 0.2865, 0.22, 10, 1, true, -0.42, 0.84), new THREE.MeshStandardMaterial({ map: toxicLabelTexture(), roughness: 0.8 }));
      label.position.y = 0.44; label.rotation.y = yaw;
      const stand = group(label);
      stand.position.set(x, 0, z); stand.rotation.set(tilt * 0.02, 0, tilt * 0.03);
      g.add(stand);
      if (rng() < 0.45) {
        leaks++;
        const px = x + (rng() - 0.5) * 0.16, r = 0.26 + rng() * 0.1;
        s.tube([new THREE.Vector3(px, 0.27, z + 0.297), new THREE.Vector3(px + 0.006, 0.12, z + 0.29), new THREE.Vector3(px, 0.01, z + 0.31)], (t) => 0.007 + 0.008 * t, 0x3f7a18, 5);
        const pool = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 1.6), new THREE.MeshBasicMaterial({ map: puddleTexture(), color: 0x6fd83a, transparent: true, depthWrite: false }));
        pool.rotation.set(-Math.PI / 2, 0, rng() * 0.8 - 0.4); pool.position.set(px, 0.013, z + 0.3 + r * 0.55);
        g.add(pool);
      }
    }
    g.add(s.mesh(worn));
    return { obj: g, w: n * 0.62, d: 0.7, collide: true, lamp: leaks ? { color: 0x66ff33, level: 0.13 } : undefined };
  },

  /** Tuberias que salen del muro y vuelven a el, con bajante, valvula y manometro. */
  pipe: ({ rng, worn }) => {
    const s = new Sculpt(rng() * 999, false), c = 0x55524a, x = 0.12 + rng() * 0.4, y = 1.12 + rng() * 0.16;
    s.tube(elbows([[-1.02, 2.86, -0.02], [-1.02, 2.86, 0.17], [1.02, 2.86, 0.17], [1.02, 2.86, -0.02]], 0.12), 0.095, c, 12);
    s.tube(elbows([[-1.08, 2.58, -0.02], [-1.08, 2.58, 0.11], [0.86, 2.58, 0.11], [0.86, 2.58, -0.02]], 0.08), 0.045, 0x6b4028, 9);
    s.tube(elbows([[x, 2.86, 0.17], [x, 0.62, 0.17], [x, 0.62, -0.02]], 0.12), 0.055, c, 10);
    const flange = (at: V3, rot: V3, r: number) => s.group({ at, rot }, () => {
      s.cyl(r, r, 0.022, IRON, [0, 0.014, 0], undefined, 14).cyl(r, r, 0.022, IRON, [0, -0.014, 0], undefined, 14);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; s.cyl(0.011, 0.011, 0.075, STEEL, [Math.cos(a) * r * 0.8, 0, Math.sin(a) * r * 0.8], undefined, 6); }
    });
    for (const q of [-0.62, 0.72]) flange([q, 2.86, 0.17], [0, 0, Math.PI / 2], 0.145);
    flange([x, 2.2, 0.17], [0, 0, 0], 0.09); flange([x, y + 0.2, 0.17], [0, 0, 0], 0.09);
    for (const q of [-1.02, 1.02]) s.cyl(0.14, 0.14, 0.02, IRON, [q, 2.86, 0.01], [Math.PI / 2, 0, 0], 14);
    s.cyl(0.09, 0.09, 0.02, IRON, [x, 0.62, 0.01], [Math.PI / 2, 0, 0], 12);
    // aislante roto en la tuberia fina
    for (const q of [-0.7, -0.35, 0.05]) s.cyl(0.075, 0.075, 0.24 + rng() * 0.1, 0x8a8470, [q, 2.58, 0.11], [0, 0, Math.PI / 2], 10);
    // valvula con su volante de radios
    s.ball(0.085, IRON, [x, y, 0.17], [1, 1.15, 1], 12).cyl(0.022, 0.03, 0.1, STEEL, [x, y, 0.27], [Math.PI / 2, 0, 0], 8);
    s.group({ at: [x, y, 0.325], rot: [0, 0, rng()] }, () => {
      s.ring(0.115, 0.013, 0x8c1c14, [0, 0, 0], undefined, 22).ball(0.024, 0x8c1c14, [0, 0, 0], undefined, 8);
      for (let k = 0; k < 5; k++) s.group({ rot: [0, 0, (k / 5) * 6.283] }, () => s.box([0.012, 0.115, 0.01], 0x8c1c14, [0, 0.057, 0]));
    });
    // manometro clavado en rojo
    const gy = y + 0.46;
    s.cyl(0.014, 0.014, 0.09, STEEL, [x, gy, 0.24], [Math.PI / 2, 0, 0], 7).cyl(0.062, 0.062, 0.035, 0x7a6a3a, [x, gy, 0.29], [Math.PI / 2, 0, 0], 18).cyl(0.053, 0.053, 0.004, 0xd6ceb0, [x, gy, 0.309], [Math.PI / 2, 0, 0], 18);
    s.box([0.05, 0.006, 0.002], 0x1a1714, [x + 0.012, gy + 0.012, 0.312], 0, [0, 0, 0.7]).box([0.022, 0.01, 0.002], 0x9c1a10, [x + 0.036, gy - 0.006, 0.312], 0, [0, 0, 1.4]);
    return { obj: s.mesh(worn), w: 2.4 * 0.9, d: 0.35, collide: false, wall: true };
  },

  /** Caldera pequena: la unica cosa caliente del subsuelo. */
  furnace: ({ rng, screens, worn }) => {
    const s = new Sculpt(rng() * 999), c = pick(rng, [0x4a3a30, 0x3b4440]);
    s.lathe([[0.2, 0.12], [0.31, 0.14], [0.325, 0.18], [0.325, 0.6], [0.335, 0.615], [0.325, 0.63], [0.325, 1.1], [0.335, 1.115], [0.325, 1.13], [0.31, 1.22], [0.2, 1.31], [0.08, 1.34]], c, {}, 24);
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; s.box([0.05, 0.16, 0.05], IRON, [Math.cos(a) * 0.24, 0.08, Math.sin(a) * 0.24]); }
    for (const y of [0.615, 1.115]) for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.283; s.ball(0.013, STEEL, [Math.cos(a) * 0.334, y, Math.sin(a) * 0.334], undefined, 6); }
    s.tube(elbows([[0, 1.3, 0], [0, 3.42, 0]], 0.1), 0.07, IRON, 10).cyl(0.1, 0.1, 0.03, IRON, [0, 1.36, 0], undefined, 12).cyl(0.1, 0.1, 0.03, IRON, [0, 2.3, 0], undefined, 12);
    // puerta con mirilla de rejas
    s.box([0.34, 0.34, 0.05], IRON, [0, 0.4, 0.325], 0.012).box([0.03, 0.09, 0.03], STEEL, [0.13, 0.4, 0.365], 0.006);
    for (const y of [0.3, 0.5]) s.box([0.05, 0.035, 0.03], STEEL, [-0.17, y, 0.34], 0.006);
    for (let k = 0; k < 4; k++) s.box([0.018, 0.17, 0.014], BLACK, [-0.075 + k * 0.042, 0.4, 0.357]);
    s.cyl(0.055, 0.055, 0.03, 0x7a6a3a, [0.05, 0.9, 0.33], [Math.PI / 2, 0, 0], 16).cyl(0.047, 0.047, 0.004, 0xd6ceb0, [0.05, 0.9, 0.347], [Math.PI / 2, 0, 0], 16).box([0.042, 0.006, 0.002], 0x9c1a10, [0.06, 0.905, 0.35], 0, [0, 0, 0.5]);
    const fire = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, vertexColors: true }), geo = new THREE.PlaneGeometry(0.17, 0.17, 6, 6), n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const y = geo.attributes.position.getY(i) / 0.085, h = hash2(i, 3, 5);
      tmp.setHex(0xff3a08).lerp(new THREE.Color(0xffc050), smoothstep(0.7, -0.9, y + (h - 0.5) * 0.8)).multiplyScalar(0.55 + 0.8 * smoothstep(1.1, -0.8, y)).toArray(col, i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const eye = new THREE.Mesh(geo, fire); eye.position.set(-0.012, 0.4, 0.352);
    screens.push(fire);
    return { obj: group(s.mesh(worn), eye), w: 0.72, d: 0.74, collide: true, lamp: { color: 0xff5a18, level: 0.26 } };
  },

  // ---------------------------------------------------------------- sanatorio
  gurney: ({ rng, worn, soft }) => {
    const s = new Sculpt(rng() * 999), c = new Sculpt(rng() * 999), seed = Math.floor(rng() * 99), taken = rng() < 0.7;
    const tube = (r: number, tint: number, ...pts: V3[]) => s.tube(elbows(pts, 0.05), r, tint, 7);
    for (const z of [-0.28, 0.28]) {
      tube(0.015, STEEL, [-0.92, 0.58, z], [0.92, 0.58, z]); tube(0.012, STEEL, [-0.72, 0.24, z], [0.72, 0.24, z]);
      for (const q of [-1, 1]) {
        tube(0.014, STEEL, [q * 0.76, 0.58, z], [q * 0.7, 0.11, z]);
        s.ring(0.045, 0.014, BLACK, [q * 0.7, 0.06, z], undefined, 14).cyl(0.018, 0.018, 0.03, STEEL, [q * 0.7, 0.06, z], [Math.PI / 2, 0, 0], 8);
      }
    }
    for (const q of [-1, 1]) { tube(0.014, STEEL, [q * 0.92, 0.58, -0.28], [q * 0.94, 0.84, -0.28], [q * 0.94, 0.84, 0.28], [q * 0.92, 0.58, 0.28]); s.box([0.014, 0.014, 0.56], STEEL, [q * 0.72, 0.24, 0]); }
    c.pad([1.8, 0.1, 0.55], (o, x, _y, z) => { o.set(0x8f8b74); if (!taken) o.lerp(tmp.set(0x3a0c0a), smoothstep(0.4, 0.1, Math.hypot(x + 0.2, z))); }, [0, 0.635, 0], 0.035);

    if (taken) {
      // sabana sobre un cuerpo: cabeza, hombros, cadera, rodillas y pies
      const BODY = [[-0.9, 0, 0.1], [-0.8, 0.07, 0.09], [-0.69, 0.135, 0.105], [-0.57, 0.06, 0.1], [-0.49, 0.1, 0.2], [-0.33, 0.15, 0.225], [-0.1, 0.1, 0.18], [0.1, 0.12, 0.195], [0.38, 0.09, 0.15], [0.6, 0.06, 0.11], [0.71, 0.1, 0.1], [0.77, 0.14, 0.09], [0.83, 0.03, 0.08], [0.95, 0, 0.08]];
      const NX = 64, NZ = 30, geo = new THREE.PlaneGeometry(1, 1, NX, NZ), p = geo.attributes.position as THREE.BufferAttribute;
      for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
        const x = mix(-0.86, 0.84, i / NX), t = mix(-0.5, 0.5, j / NZ), side = Math.sign(t), edge = 0.285, over = Math.max(0, Math.abs(t) - edge);
        let k = 1; while (k < BODY.length - 1 && x > BODY[k][0]) k++;
        const f = smoothstep(BODY[k - 1][0], BODY[k][0], x), h = mix(BODY[k - 1][1], BODY[k][1], f), hw = mix(BODY[k - 1][2], BODY[k][2], f) * 1.3;
        const wr = (hash2(i, j, seed) - 0.5) * 0.007, fold = Math.sin(x * 19 + seed) * 0.6 + Math.sin(x * 43 + seed * 2) * 0.4;
        const y = 0.693 + h * Math.pow(Math.max(0, 1 - (t / hw) ** 2), 0.75) - over * (1 + 0.12 * fold) + wr;
        p.setXYZ(j * (NX + 1) + i, x, y, over > 0 ? side * (edge + 0.012 + Math.max(0, fold) * over * 0.22) : t);
      }
      geo.computeVertexNormals();
      c.add(geo, (o, x, y, z) => {
        const n = (hash2(Math.round(x * 40), Math.round(z * 40), seed) - 0.5) * 0.05;
        const blood = Math.max(smoothstep(0.17, 0.09, Math.hypot((x + 0.33) * 0.8, z - 0.03) + n), smoothstep(0.075, 0.03, Math.hypot(x + 0.68, z) + n * 0.6), smoothstep(0.1, 0.0, Math.abs(x + 0.28) + n) * smoothstep(0.1, 0.25, z) * 0.8);
        o.set(0x9da08e).multiplyScalar(0.72 + 0.4 * smoothstep(0.45, 0.8, y)).lerp(tmp.set(0x3d0908), blood);
      }, {});
      if (rng() < 0.65) {
        // un brazo cuelga
        const skin = (o: THREE.Color, _x: number, y: number) => { o.set(0x6f7466).lerp(tmp.set(0x3a2f3c), smoothstep(0.5, 0.22, y) * 0.7); };
        c.tube(curve([[-0.36, 0.72, 0.2], [-0.34, 0.69, 0.31], [-0.3, 0.52, 0.36], [-0.27, 0.36, 0.37]], 10), (t) => 0.04 - 0.017 * t, skin, 8);
        c.add(new THREE.SphereGeometry(0.036, 8, 7), skin, { at: [-0.262, 0.318, 0.372], scale: [0.95, 1.2, 0.5] }, [0.2, 0.2]);
        for (let k = 0; k < 5; k++) c.tube(curve([[-0.29 + k * 0.014, 0.3, 0.372], [-0.294 + k * 0.016, 0.262, 0.38], [-0.29 + k * 0.016, 0.215 + Math.abs(k - 2) * 0.012, 0.366]], 5), (t) => 0.0085 - 0.003 * t, 0x453a42, 5);
      }
    } else for (const x of [-0.45, 0.05, 0.5]) {
      // vacia: solo quedan las correas
      c.box([0.06, 0.008, 0.57], 0x3a2616, [x, 0.69, 0], 0.002); s.box([0.05, 0.016, 0.05], STEEL, [x, 0.697, 0.1], 0.005);
      c.box([0.06, 0.16 + rng() * 0.12, 0.007], 0x3a2616, [x, 0.6, 0.285], 0.002, [0, 0, (rng() - 0.5) * 0.3]);
    }
    return { obj: group(s.mesh(worn), c.mesh(soft)), w: 1.95, d: 0.7, collide: true };
  },

  iv: ({ rng, worn, pulp }) => {
    const s = new Sculpt(rng() * 999), sac = new Sculpt(rng() * 999), g = new THREE.Group(), chrome = 0xc4c8c4;
    const stand = { rot: [0, rng() * 1.2, (rng() - 0.5) * 0.08] as V3 };
    s.group(stand, () => {
      s.cyl(0.016, 0.016, 1.5, chrome, [0, 0.9, 0], undefined, 8).cyl(0.024, 0.024, 0.62, STEEL, [0, 0.41, 0], undefined, 9).cyl(0.036, 0.036, 0.06, IRON, [0, 0.74, 0], undefined, 10);
      for (let k = 0; k < 5; k++) s.group({ rot: [0, (k / 5) * 6.283, 0] }, () => s.box([0.028, 0.022, 0.23], chrome, [0, 0.078, 0.115], 0.006, [0.1, 0, 0]).ball(0.028, BLACK, [0, 0.03, 0.225], undefined, 8));
      s.tube(curve([[-0.15, 1.7, 0], [-0.12, 1.65, 0], [0, 1.68, 0], [0.12, 1.65, 0], [0.15, 1.7, 0]], 14), 0.01, chrome, 6);
      s.box([0.04, 0.07, 0.008], 0xa79c90, [0.12, 1.625, 0]).box([0.1, 0.075, 0.003], PAPER, [0.12, 1.445, 0.034]).cyl(0.015, 0.015, 0.07, 0xa39590, [0.12, 1.245, 0], undefined, 7);
    });
    // la bolsa, a medio vaciar, y el tubo que acaba en el suelo
    sac.group(stand, () => sac.pad([0.18, 0.2, 0.062], 0x8e0f10, [0.12, 1.38, 0], 0.028).pad([0.172, 0.14, 0.032], 0xa2796c, [0.12, 1.53, 0], 0.015)
      .tube(curve([[0.12, 1.21, 0], [0.13, 1.0, 0.03], [0.19, 0.6, 0.08], [0.11, 0.32, 0.17], [0.17, 0.05, 0.2], [0.23, 0.014, 0.14], [0.2, 0.014, 0.28]], 30), 0.008, 0x8a1512, 5));
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.28), new THREE.MeshStandardMaterial({ map: puddleTexture(), color: 0x5a0806, roughness: 0.15, transparent: true, depthWrite: false }));
    pool.rotation.set(-Math.PI / 2, 0, rng() * 3); pool.position.set(0.18, 0.012, 0.2);
    g.add(s.mesh(worn), sac.mesh(pulp), pool);
    return { obj: g, w: 0.5, d: 0.5, collide: true };
  },

  wheelchair: ({ rng, worn, soft }) => {
    const s = new Sculpt(rng() * 999), c = new Sculpt(rng() * 999), turn = (rng() - 0.5) * 1.1, hide = 0x2e1d14;
    s.group({ rot: [0, turn, 0] }, () => {
      for (const q of [-1, 1]) {
        const x = q * 0.255;
        s.ring(0.27, 0.017, BLACK, [x, 0.285, -0.06], [0, Math.PI / 2, 0], 30).ring(0.225, 0.007, STEEL, [q * 0.29, 0.285, -0.06], [0, Math.PI / 2, 0], 26).cyl(0.028, 0.028, 0.06, STEEL, [x, 0.285, -0.06], [0, 0, Math.PI / 2], 10);
        for (let k = 0; k < 10; k++) s.group({ at: [x, 0.285, -0.06], rot: [(k / 10) * 6.283, 0, 0] }, () => s.cyl(0.003, 0.003, 0.26, STEEL, [q * 0.008, 0.13, 0], undefined, 4));
        s.ring(0.062, 0.016, BLACK, [q * 0.2, 0.08, 0.27], [0, Math.PI / 2 + 0.3 * q, 0], 14);
        const bar = (...p: V3[]) => s.tube(elbows(p, 0.04), 0.012, STEEL, 7);
        bar([q * 0.215, 0.96, -0.33], [q * 0.215, 0.9, -0.24], [q * 0.215, 0.44, -0.2]); bar([q * 0.215, 0.66, -0.21], [q * 0.215, 0.66, 0.14], [q * 0.215, 0.45, 0.18]);
        bar([q * 0.215, 0.45, -0.2], [q * 0.215, 0.45, 0.22], [q * 0.2, 0.14, 0.3], [q * 0.19, 0.12, 0.36]); bar([q * 0.2, 0.42, 0.22], [q * 0.2, 0.12, 0.27]);
        s.cyl(0.017, 0.017, 0.09, BLACK, [q * 0.215, 0.965, -0.35], [1.0, 0, 0], 8).box([0.14, 0.012, 0.11], IRON, [q * 0.12, 0.115, 0.37], 0.003, [0.1, 0, 0]);
        c.box([0.05, 0.03, 0.26], hide, [q * 0.215, 0.683, -0.03], 0.01);
      }
      s.tube(elbows([[-0.2, 0.2, 0], [0.2, 0.44, 0]], 0.02), 0.009, STEEL, 6).tube(elbows([[0.2, 0.2, 0], [-0.2, 0.44, 0]], 0.02), 0.009, STEEL, 6);
    });
    c.group({ rot: [0, turn, 0] }, () => {
      const worn2 = (o: THREE.Color, x: number, y: number, z: number) => { o.set(hide).lerp(tmp.set(0x120504), smoothstep(0.22, 0.05, Math.hypot(x - 0.03, z - 0.02 + y))); };
      c.pad([0.41, 0.045, 0.42], worn2, [0, 0.458, 0], 0.018).pad([0.41, 0.4, 0.032], worn2, [0, 0.72, -0.215], 0.014, [-0.06, 0, 0]);
      // correas sueltas en los brazos
      for (const q of [-1, 1]) c.tube(curve([[q * 0.215, 0.7, -0.08], [q * 0.25, 0.66, -0.06], [q * 0.262, 0.5, -0.02], [q * 0.25, 0.42, 0.01]], 8), 0.01, 0x5a3c22, 4);
    });
    return { obj: group(s.mesh(worn), c.mesh(soft)), w: 0.72, d: 0.82, collide: true };
  },

  // ---------------------------------------------------------------- el hambre
  /** Racimo de tentaculos que se mecen. */
  villi: ({ rng, swaying }) => {
    const s = new Sculpt(rng() * 999, false, 0.4), n = 7 + Math.floor(rng() * 5);
    s.add(new THREE.SphereGeometry(0.4, 18, 10), (o, _x, y) => { o.setScalar(0.42 + smoothstep(0, 0.4, y) * 0.5); }, { at: [0, -0.02, 0], scale: [1, 0.3, 0.62] }, [2, 1]);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rng(), r = 0.06 + rng() * 0.2, h = 0.4 + rng() * 0.75, x = Math.cos(a) * r * 1.3, z = Math.sin(a) * r * 0.8, bx = Math.cos(a) * (0.05 + rng() * 0.16), bz = Math.sin(a) * (0.03 + rng() * 0.12), r0 = 0.05 + rng() * 0.035, bulb = rng() < 0.55;
      s.tube(curve([[x, 0, z], [x + bx * 0.3, h * 0.35, z + bz * 0.3], [x + bx * 1.1, h * 0.72, z + bz * 1.1], [x + bx * (0.6 + rng()), h, z + bz * (0.4 + rng())]], 34),
        (t) => (bulb && t > 0.86 ? Math.max(mix(r0, r0 * 0.24, Math.pow(t, 0.8)), r0 * 0.95 * Math.sqrt(Math.max(0, 1 - ((t - 0.93) / 0.07) ** 2))) * (t > 0.995 ? 0.1 : 1) : t > 0.995 ? 0.001 : mix(r0, r0 * 0.24, Math.pow(t, 0.8)) * (1 + 0.07 * Math.sin(t * 46))),
        (o, _x, y) => { const t = y / h; o.setScalar(0.5 + 0.7 * t); if (bulb) o.lerp(tmp.setRGB(2.4, 1.7, 0.9), smoothstep(0.86, 0.95, t)); }, 9);
    }
    return { obj: s.mesh(swaying), w: 0.8, d: 0.55, collide: true };
  },

  /** Quiste que late, metido en un cerco de carne. */
  nodule: ({ rng, flesh }) => {
    const col = pick(rng, [0xffc050, 0x9ce860, 0xff5a48]), r = 0.12 + rng() * 0.06, y = 0.95 + rng() * 1.1, s = new Sculpt(rng() * 999, false, 0.62);
    s.group({ at: [0, y, 0], rot: [Math.PI / 2, 0, 0] }, () => {
      s.lathe([[r * 0.8, 0.07], [r * 1.05, 0.105], [r * 1.35, 0.09], [r * 1.8, 0.045], [r * 2.5, 0.012], [r * 3.1, -0.01]].reverse() as [number, number][], (o, px, _py, pz) => { o.setScalar(0.5 + 0.8 * smoothstep(r * 2.6, r, Math.hypot(px, pz))); }, {}, 42);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * 6.283 + rng() * 0.5, l = r * (2.4 + rng() * 1.5), b = a + (rng() - 0.5) * 1.5, m = a - (b - a) * 0.35;
        s.tube(curve([[Math.cos(a) * r, 0.085, Math.sin(a) * r], [Math.cos(m) * r * 1.8, 0.052, Math.sin(m) * r * 1.8], [Math.cos((m + b) / 2) * l * 0.72, 0.012, Math.sin((m + b) / 2) * l * 0.72], [Math.cos(b) * l, -0.006, Math.sin(b) * l]], 14), (t) => 0.018 - 0.013 * t, (o) => { o.setRGB(0.55, 0.3, 0.42); }, 5);
      }
    });
    const cyst = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), emberMaterial(new THREE.Color(col).multiplyScalar(1.15), true));
    cyst.position.set(0, y, 0.055);
    cyst.userData.gland = true;
    // el cerco no acaba en un circulo: se agarra al muro a lobulos
    const ring = s.mesh(flesh), p = ring.geometry.attributes.position, ph = rng() * 6.28;
    for (let i = 0; i < p.count; i++) {
      const dx = p.getX(i), dy = p.getY(i) - y, a = Math.atan2(dy, dx), k = 1 + smoothstep(r * 1.4, r * 3, Math.hypot(dx, dy)) * (0.13 * Math.sin(a * 3 + ph) + 0.06 * Math.sin(a * 7 - ph));
      p.setXY(i, dx * k, y + dy * k);
    }
    return { obj: group(ring, cyst), w: 1.3, d: 0.1, collide: false, wall: true, lamp: { color: col, level: 0.24 } };
  },
} satisfies Record<string, Factory>;

export type PropKind = keyof typeof FACTORIES;
export const makeProp = (kind: PropKind, kit: Kit): Prop => FACTORIES[kind](kit);
