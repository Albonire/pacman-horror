import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { bevelBox, elbows, Sculpt, tube } from "./sculpt";

/** Volumen con signo: positivo solo si todas las caras miran hacia fuera y la malla esta cerrada. */
function volume(g: THREE.BufferGeometry): number {
  const p = g.attributes.position, idx = g.index!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(p, idx.getX(i)); b.fromBufferAttribute(p, idx.getX(i + 1)); c.fromBufferAttribute(p, idx.getX(i + 2));
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

describe("piezas de utileria", () => {
  it("la caja biselada es cerrada y mira hacia fuera", () => {
    expect(volume(bevelBox(2, 1, 0.5, 0))).toBeCloseTo(1, 5);
    const v = volume(bevelBox(2, 1, 0.5, 0.05));
    expect(v).toBeLessThan(1);
    expect(v).toBeGreaterThan(0.97);
  });

  it("cada cara de la caja tiene la normal de su plano", () => {
    const g = bevelBox(1, 1, 1, 0.1), p = g.attributes.position, n = g.attributes.normal, idx = g.index!;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(p, idx.getX(i)); b.fromBufferAttribute(p, idx.getX(i + 1)).sub(a); c.fromBufferAttribute(p, idx.getX(i + 2)).sub(a);
      m.fromBufferAttribute(n, idx.getX(i));
      expect(b.cross(c).normalize().dot(m)).toBeCloseTo(1, 5);
    }
  });

  it("el tubo tiene el radio pedido y las caras hacia fuera, tambien tras un codo y en vertical", () => {
    for (const path of [[[0, 0, 0], [0, 2, 0]], [[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1]]] as const) {
      const pts = elbows(path, 0.2), g = tube(pts, 0.05, 10), p = g.attributes.position, v = new THREE.Vector3();
      pts.forEach((c, i) => { for (let k = 0; k < 10; k++) expect(v.fromBufferAttribute(p, i * 11 + k).distanceTo(c)).toBeCloseTo(0.05, 5); });
      const n = g.attributes.normal, idx = g.index!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let i = 0; i < idx.count; i += 3) {
        a.fromBufferAttribute(p, idx.getX(i)); b.fromBufferAttribute(p, idx.getX(i + 1)).sub(a); c.fromBufferAttribute(p, idx.getX(i + 2)).sub(a);
        expect(b.cross(c).dot(v.fromBufferAttribute(n, idx.getX(i)))).toBeGreaterThan(0);
      }
    }
  });

  it("funde las piezas en una malla, con los grupos en su sitio", () => {
    const s = new Sculpt(3);
    s.box([1, 1, 1], 0xffffff, [0, 0.5, 0]);
    s.group({ at: [0, 2, 0], rot: [0, 0, Math.PI / 2] }, () => s.cyl(0.1, 0.1, 1, 0x808080, [1, 0, 0]).ball(0.2, 0x808080));
    const m = s.mesh(new THREE.MeshBasicMaterial());
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!;
    expect(b.min.y).toBeCloseTo(0, 5);
    expect(b.max.y).toBeCloseTo(3.1, 2); // el cilindro, girado, queda en y = 3 y tumbado
    expect(Object.keys(m.geometry.attributes).sort()).toEqual(["color", "normal", "position", "uv"]);
    expect(s.empty).toBe(true);
  });
});
