// Tema "Salon Recreativo": mural de los 80 descolorido, tubos de neon con sus soportes, friso acolchado, moqueta de
// confeti y techo estrellado.

import { crackField, fbmField, hash2, smoothstep } from "../noise";
import { Surface, blendPx, shadePx, type TexSet } from "../texkit";

const NEON = ["#ff2fa0", "#2ee6ff", "#ffe14a", "#8a4cff", "#3dff9a", "#ff7a2f"];
const TAU = Math.PI * 2;

/** Repite un dibujo en los bordes para que la textura siga teselando. */
function wrapped(W: number, H: number, draw: (ox: number, oy: number) => void, vertical = true): void {
  for (const ox of [-W, 0, W]) for (const oy of vertical ? [-H, 0, H] : [0]) draw(ox, oy);
}

function memphis(ctx: CanvasRenderingContext2D, t: number, s: number): void {
  ctx.beginPath();
  if (t === 0) { ctx.moveTo(-s, s * 0.8); ctx.lineTo(0, -s); ctx.lineTo(s, s * 0.8); ctx.closePath(); ctx.stroke(); }
  else if (t === 1) { for (let q = -3; q <= 3; q++) ctx.lineTo(q * s * 0.35, q % 2 ? s * 0.4 : -s * 0.4); ctx.stroke(); }
  else if (t === 2) { ctx.arc(0, 0, s * 0.7, 0, TAU); ctx.stroke(); }
  else if (t === 3) { ctx.rect(-s * 0.5, -s * 0.5, s, s); ctx.fill(); }
  else { ctx.moveTo(-s, -s * 0.5); ctx.lineTo(s * 0.2, -s * 0.5); ctx.lineTo(s * 0.2, s * 0.5); ctx.stroke(); }
}

export function arcadeWall(): TexSet {
  const W = 1024, H = 704, rail = 404, kick = H - 60;
  const S = new Surface(W, H, [24, 16, 48], 0.5, 0.7);
  const grime = fbmField(W, H, 8, 6, 5, 211);
  const dirt = fbmField(W, H, 36, 26, 3, 213);
  const peel = fbmField(W, H, 10, 7, 6, 215);
  const cracks = crackField(W, H, 14, 10, 217, 0.6, 0.045);

  // mural: figuras grandes de los 80, apagadas
  for (let k = 0; k < 17; k++) {
    const x = hash2(k, 1, 41) * W, y = 40 + hash2(k, 2, 41) * 230, s = 26 + hash2(k, 4, 41) * 44, rot = hash2(k, 5, 41) * TAU;
    wrapped(W, H, (ox) => {
      S.color.save();
      S.color.globalAlpha = 0.34; S.color.translate(x + ox, y); S.color.rotate(rot);
      S.color.strokeStyle = S.color.fillStyle = NEON[k % NEON.length]; S.color.lineWidth = 7 + hash2(k, 7, 41) * 5; S.color.lineJoin = "round";
      memphis(S.color, Math.floor(hash2(k, 6, 41) * 5), s);
      S.color.restore();
    }, false);
  }
  // estrellas sueltas
  for (let k = 0; k < 220; k++) {
    const x = hash2(k, 1, 5) * W, y = hash2(k, 2, 5) * 380, r = 0.6 + hash2(k, 3, 5) * 1.3;
    for (const c of [S.color, S.emit]) {
      c.fillStyle = `rgba(190,200,255,${0.2 + hash2(k, 4, 5) * 0.5})`;
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }
  }

  // friso de tablas acolchadas, con su moldura y el rodapie
  S.color.fillStyle = "rgb(17,11,34)"; S.color.fillRect(0, rail, W, H - rail);
  for (let x = 0; x < W; x += 64) {
    for (const [ctx, lo, hi] of [[S.color, "rgba(0,0,0,0.62)", "rgba(150,120,230,0.12)"], [S.height, "rgb(56,56,56)", "rgb(150,150,150)"]] as const) {
      ctx.fillStyle = lo; ctx.fillRect(x, rail, 4, H - rail);
      ctx.fillStyle = hi; ctx.fillRect(x + 4, rail, 3, H - rail); ctx.fillRect(x + 61, rail, 3, H - rail);
    }
  }
  for (const [y, h, c, g] of [[rail, 4, "rgb(82,66,128)", 240], [rail + 4, 9, "rgb(46,34,78)", 214], [rail + 13, 3, "rgb(5,4,10)", 70], [kick, 4, "rgb(58,50,84)", 230], [kick + 4, 50, "rgb(15,12,24)", 196], [H - 6, 6, "rgb(4,3,8)", 90]] as const) {
    S.color.fillStyle = c; S.color.fillRect(0, y, W, h);
    S.height.fillStyle = `rgb(${g},${g},${g})`; S.height.fillRect(0, y, W, h);
  }

  // tubos: tramo apagado de vidrio gris, tramo vivo con nucleo claro, y soportes
  const tube = (y: number, color: string, w: number, off: readonly [number, number], zig = 0) => {
    const path = (ctx: CanvasRenderingContext2D, a: number, b: number) => {
      ctx.beginPath();
      for (let x = a; x <= b; x += zig ? 32 : 64) ctx.lineTo(x, y + (zig ? ((x / 32) % 2 ? zig : -zig) : 0));
      ctx.stroke();
    };
    const spans = [[-64, off[0]], [off[1], W + 64]] as const;
    S.height.save(); S.height.strokeStyle = "rgb(224,224,224)"; S.height.lineWidth = w; path(S.height, -64, W + 64); S.height.restore();
    S.color.save(); S.color.strokeStyle = "rgb(74,70,92)"; S.color.lineWidth = w; path(S.color, -64, W + 64); S.color.restore();
    for (const [ctx, glow] of [[S.color, 16], [S.emit, 24]] as const) for (const [a, b] of spans) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = "round"; ctx.strokeStyle = ctx.shadowColor = color; ctx.lineWidth = w; ctx.shadowBlur = glow;
      path(ctx, a, b);
      ctx.shadowBlur = 0; ctx.globalAlpha = 0.55; ctx.strokeStyle = "#fff"; ctx.lineWidth = w * 0.3;
      path(ctx, a, b);
      ctx.restore();
    }
    if (!zig) for (let x = 32; x < W; x += 128) for (const [ctx, c] of [[S.color, "rgb(34,30,46)"], [S.height, "#fff"], [S.emit, "#000"]] as const) { ctx.fillStyle = c; ctx.fillRect(x, y - w * 0.9, 7, w * 1.8); }
  };
  tube(292, NEON[0], 7, [384, 512]);
  tube(322, NEON[1], 5, [832, 896]);
  tube(366, NEON[3], 3, [160, 224], 14);
  tube(kick - 5, NEON[3], 3, [640, 704]);

  S.pass((i, x, y, d, hg, rg) => {
    const v = y / H, n = (hash2(x, y, 3) - 0.5) * 7;
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
    hg[i] += (hash2(x, y, 9) - 0.5) * 0.04;
    if (y < 280) {
      // la pintura del mural salta y deja ver el yeso gris
      const p = peel[i], bare = smoothstep(0.62, 0.635, p), g = 0.8 + hash2(x >> 1, y >> 1, 15) * 0.4;
      blendPx(d, i, 50 * g, 46 * g, 62 * g, bare);
      hg[i] -= bare * 0.12;
      const cr = cracks[i];
      if (cr > 0) { shadePx(d, i, 1 - cr * 0.55); hg[i] -= cr * 0.18; }
      rg[i] = 0.66 + bare * 0.28;
    } else if (y > rail) {
      // rozaduras claras a la altura de las rodillas
      blendPx(d, i, 70, 60, 100, smoothstep(0.66, 0.8, dirt[i]) * smoothstep(rail, rail + 90, y) * 0.3);
      rg[i] = 0.6 + (dirt[i] - 0.5) * 0.4;
    }
    shadePx(d, i, 1 - smoothstep(0.5, 0.75, grime[i]) * 0.4);
    shadePx(d, i, 1 - (dirt[i] - 0.5) * 0.3 * smoothstep(0.4, 1, v));
    shadePx(d, i, 0.8 + 0.2 * smoothstep(0, 0.06, v));
  });
  return S.build(1.8, { cavity: 0.8, top: 0.7 });
}

export function arcadeFloor(): TexSet {
  const N = 1024;
  const S = new Surface(N, N, [15, 12, 26], 0.5, 0.95);
  const wear = fbmField(N, N, 4, 4, 6, 221);
  const stain = fbmField(N, N, 7, 7, 4, 223);
  const tuft = fbmField(N, N, 128, 128, 2, 227);

  // confeti geometrico de moqueta de salon recreativo
  for (const ctx of [S.color, S.emit]) {
    const alpha = ctx === S.color ? 0.92 : 0.45;
    for (let k = 0; k < 64; k++) wrapped(N, N, (ox, oy) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(hash2(k, 1, 7) * N + ox, hash2(k, 2, 7) * N + oy); ctx.rotate(hash2(k, 5, 7) * TAU);
      ctx.strokeStyle = ctx.fillStyle = NEON[Math.floor(hash2(k, 3, 7) * NEON.length)];
      ctx.lineWidth = 8 + hash2(k, 7, 7) * 6; ctx.lineJoin = ctx.lineCap = "round";
      memphis(ctx, Math.floor(hash2(k, 6, 7) * 5), 36 + hash2(k, 4, 7) * 60);
      ctx.restore();
    });
  }
  const glow = S.emit.getImageData(0, 0, N, N);

  S.pass((i, x, y, d, hg, rg) => {
    // hebras: el dibujo se deshace en puntadas
    const f = (hash2(x >> 1, y >> 1, 5) - 0.5) * 18 + (tuft[i] - 0.5) * 34, k = 0.82 + tuft[i] * 0.36;
    d[i * 4] = d[i * 4] * k + f; d[i * 4 + 1] = d[i * 4 + 1] * k + f; d[i * 4 + 2] = d[i * 4 + 2] * k + f * 1.1;
    hg[i] = 0.46 + (hash2(x, y, 6) - 0.5) * 0.16 + (tuft[i] - 0.5) * 0.34;
    // sendas gastadas: pierde color y brillo
    const w = smoothstep(0.53, 0.7, wear[i]), gray = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    blendPx(d, i, gray * 0.62 + 10, gray * 0.6 + 8, gray * 0.6 + 12, w * 0.72);
    const s = smoothstep(0.6, 0.72, stain[i]), ring = smoothstep(0.575, 0.6, stain[i]) - smoothstep(0.6, 0.64, stain[i]);
    shadePx(d, i, 1 - s * 0.5 - ring * 0.25);
    // chicles pisados
    const gx = x >> 6, gy = y >> 6, gum = hash2(gx, gy, 61) > 0.93 ? Math.hypot((x & 63) - 14 - hash2(gx, gy, 63) * 34, (y & 63) - 14 - hash2(gx, gy, 65) * 34) : 99;
    if (gum < 9) { blendPx(d, i, 26, 24, 28, 0.9 * smoothstep(9, 6.5, gum)); hg[i] = 0.62; }
    const live = (1 - w * 0.85) * (1 - s * 0.6) * (0.6 + tuft[i] * 0.8) * (gum < 9 ? 0.1 : 1);
    glow.data[i * 4] *= live; glow.data[i * 4 + 1] *= live; glow.data[i * 4 + 2] *= live;
    rg[i] = 0.95;
  });
  S.emit.putImageData(glow, 0, 0);
  return S.build(2.0, { cavity: 0.6 });
}

export function arcadeCeiling(): TexSet {
  const N = 512;
  const S = new Surface(N, N, [11, 9, 20], 0.5, 0.9);
  const dirt = fbmField(N, N, 5, 5, 5, 231);
  const drip = fbmField(N, N, 4, 4, 5, 233);
  // reticula de vigas con alma y dos cantos
  for (let k = 0; k <= N; k += 128) for (const [ctx, edge, core] of [[S.color, "rgb(70,58,108)", "rgb(40,33,64)"], [S.height, "#fff", "#c4c4c4"]] as const) {
    for (const [w, c] of [[12, edge], [7, core]] as const) { ctx.fillStyle = c; ctx.fillRect(k - w / 2, 0, w, N); ctx.fillRect(0, k - w / 2, N, w); }
  }
  for (let k = 0; k < 130; k++) {
    const x = hash2(k, 1, 9) * N, y = hash2(k, 2, 9) * N, r = 0.7 + hash2(k, 3, 9) * 1.5;
    const col = k % 9 === 0 ? "#ff6adf" : k % 7 === 0 ? "#6af4ff" : "#dfe6ff";
    for (const c of [S.color, S.emit]) { c.fillStyle = col; c.globalAlpha = 0.5 + hash2(k, 4, 9) * 0.4; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.globalAlpha = 1; }
  }
  S.pass((i, x, y, d, hg) => {
    const n = (hash2(x, y, 4) - 0.5) * 6, s = drip[i];
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
    shadePx(d, i, 1 - (dirt[i] - 0.5) * 0.5);
    blendPx(d, i, 40, 30, 34, (smoothstep(0.54, 0.575, s) - smoothstep(0.575, 0.63, s)) * 0.6);
    hg[i] += (hash2(x, y, 6) - 0.5) * 0.05;
  });
  return S.build(1.6, { cavity: 0.8 });
}
