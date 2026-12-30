// Texturas de la utileria: dos superficies de uso general (chapa pintada y tela o carton) y los dibujos propios de cada
// objeto. Se generan la primera vez que hacen falta y se quedan en memoria para los niveles siguientes.

import type * as THREE from "three";
import { crackField, fbmField, hash2, smoothstep } from "./noise";
import { Surface, blendPx, makeCanvas, shadePx, toTexture, type TexSet } from "./texkit";

const TAU = Math.PI * 2;
type Ctx = CanvasRenderingContext2D;

function once<K extends string | number | void, T>(make: (k: K) => T): (k: K) => T {
  const seen = new Map<K, T>();
  return (k) => { let t = seen.get(k); if (t === undefined) seen.set(k, (t = make(k))); return t; };
}

/** Chapa pintada o plastico: aranazos, abolladuras, mugre que chorrea y pintura saltada con oxido. Una tesela = 1 metro. */
export const wornTexture = once((): TexSet => {
  const N = 512, S = new Surface(N, N, [232, 230, 224], 0.56, 0.55);
  S.both((ctx, isH) => {
    ctx.lineCap = "round";
    for (let k = 0; k < 90; k++) {
      const x = hash2(k, 1, 3) * N, y = hash2(k, 2, 3) * N, a = (hash2(k, 3, 3) - 0.5) * 1.2 + (k % 4 === 0 ? Math.PI / 2 : 0), l = 6 + hash2(k, 4, 3) ** 2 * 90;
      ctx.lineWidth = 0.5 + hash2(k, 5, 3) * 1.1;
      ctx.strokeStyle = isH ? "rgba(0,0,0,0.3)" : k % 3 ? "rgba(40,34,28,0.4)" : "rgba(255,255,255,0.7)";
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
  });
  const dirt = fbmField(N, N, 4, 4, 5, 701), rust = fbmField(N, N, 6, 6, 6, 703), drip = fbmField(N, N, 44, 2, 3, 705), fine = fbmField(N, N, 64, 64, 2, 707), dent = fbmField(N, N, 3, 3, 3, 709);
  S.pass((i, x, y, d, hg, rg) => {
    shadePx(d, i, 1 + (fine[i] - 0.5) * 0.18 - smoothstep(0.5, 0.74, dirt[i]) * 0.36 - smoothstep(0.58, 0.72, drip[i]) * 0.26);
    const r = rust[i], bare = smoothstep(0.625, 0.64, r), halo = smoothstep(0.56, 0.63, r) * (1 - bare), g = 0.75 + hash2(x >> 1, y >> 1, 5) * 0.5;
    blendPx(d, i, 150, 98, 62, halo * 0.55);
    blendPx(d, i, 104 * g, 58 * g, 34 * g, bare * 0.9);
    hg[i] += (dent[i] - 0.5) * 0.5 + (fine[i] - 0.5) * 0.08 - bare * 0.14;
    rg[i] = 0.42 + dirt[i] * 0.3 + bare * 0.4;
  });
  return S.build(1.6, { cavity: 0.7 });
});

/** Globo ocular en polares: arriba (y = 0) el centro de la pupila, abajo la nuca. */
export const eyeballTexture = once((): THREE.Texture => {
  const W = 512, H = 256, { c, ctx } = makeCanvas(W, H), PUPIL = 17, IRIS = 43;
  const back = ctx.createLinearGradient(0, 0, 0, H);
  back.addColorStop(0, "#d9cfb4"); back.addColorStop(0.42, "#cbb796"); back.addColorStop(0.72, "#99523e"); back.addColorStop(1, "#4a1210");
  ctx.fillStyle = back; ctx.fillRect(0, 0, W, H);
  // venas: nacen detras y se ramifican hacia el iris
  const vein = (x: number, y: number, w: number, end: number, seed: number) => {
    let a = -Math.PI / 2;
    for (let k = 0; y > end && k < 60; k++) {
      a = -Math.PI / 2 + (hash2(k, seed, 811) - 0.5) * 2;
      const nx = x + Math.cos(a) * 7, ny = y + Math.sin(a) * 7;
      ctx.lineWidth = Math.max(0.6, w * smoothstep(end - 30, H, y)); ctx.strokeStyle = `rgba(${128 - (seed % 5) * 9},14,16,${0.35 + 0.45 * smoothstep(end, H, y)})`;
      for (const o of [0, -W, W]) { ctx.beginPath(); ctx.moveTo(x + o, y); ctx.lineTo(nx + o, ny); ctx.stroke(); }
      if (w > 1.4 && hash2(k, seed, 813) > 0.78) vein(nx, ny, w * 0.55, end + 22, seed * 7 + k);
      x = nx; y = ny;
    }
  };
  ctx.lineCap = "round";
  for (let k = 0; k < 30; k++) vein((k / 30) * W + hash2(k, 1, 815) * 12, H, 2.2 + hash2(k, 2, 815) * 2.6, IRIS + 6 + hash2(k, 3, 815) ** 2 * 80, k + 1);
  // iris: fibras, collarete claro junto a la pupila y borde oscuro
  for (let x = 0; x < W; x++) {
    const f = 0.45 + 0.75 * hash2(x >> 1, 4, 817), deep = PUPIL + 7 + hash2(x >> 2, 5, 817) * 9;
    const g = ctx.createLinearGradient(0, PUPIL - 3, 0, IRIS + 5);
    g.addColorStop(0, "#050302"); g.addColorStop(0.14, `rgb(${150 * f},${132 * f},${44 * f})`); g.addColorStop((deep - PUPIL + 3) / (IRIS - PUPIL + 8), `rgb(${52 * f},${116 * f},${54 * f})`);
    g.addColorStop(0.82, `rgb(${18 * f},${50 * f},${30 * f})`); g.addColorStop(0.93, "#0a120c"); g.addColorStop(1, "rgba(10,18,12,0)");
    ctx.fillStyle = g; ctx.fillRect(x, PUPIL - 3, 1, IRIS - PUPIL + 8);
  }
  ctx.fillStyle = "#050302"; ctx.fillRect(0, 0, W, PUPIL - 2);
  return toTexture(c, true);
});

/** Franjas de peligro gastadas; se repite en vertical. */
export const hazardTexture = once((): THREE.Texture => {
  const W = 64, H = 128, { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = "#8f7014"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#11100c";
  for (let y = -W; y < H + W; y += 64) { ctx.beginPath(); ctx.moveTo(0, y + 64); ctx.lineTo(W, y); ctx.lineTo(W, y + 32); ctx.lineTo(0, y + 96); ctx.fill(); }
  distress(ctx, W, H, 61, 1.6);
  return toTexture(c, true);
});

/** Plastico viejo: descolorido, rozado y con algas en las zonas humedas. */
export const plasticTexture = once((): TexSet => {
  const N = 512, S = new Surface(N, N, [230, 228, 220], 0.56, 0.4);
  const sun = fbmField(N, N, 3, 3, 4, 781), algae = fbmField(N, N, 5, 5, 6, 783), grime = fbmField(N, N, 24, 24, 4, 785), scuff = fbmField(N, N, 9, 70, 3, 787), cracks = crackField(N, N, 6, 6, 789, 0.35, 0.03);
  S.pass((i, x, y, d, hg, rg) => {
    const pale = smoothstep(0.5, 0.7, sun[i]), al = smoothstep(0.56, 0.7, algae[i]);
    blendPx(d, i, 214, 208, 196, pale * 0.3);
    shadePx(d, i, 1 - (grime[i] - 0.4) * 0.5 - smoothstep(0.64, 0.78, scuff[i]) * 0.26 + (hash2(x, y, 3) - 0.5) * 0.05);
    blendPx(d, i, 92, 116, 74, al * (0.35 + grime[i] * 0.5));
    if (cracks[i] > 0) { shadePx(d, i, 1 - cracks[i] * 0.5); hg[i] -= cracks[i] * 0.14; }
    hg[i] += (grime[i] - 0.5) * 0.1 + al * 0.05;
    rg[i] = 0.34 + pale * 0.25 + al * 0.3;
  });
  return S.build(1.4, { cavity: 0.6 });
});

/** Tela, espuma o carton: trama, arrugas y manchas. Una tesela = 1 metro. */
export const softTexture = once((): TexSet => {
  const N = 512, S = new Surface(N, N, [226, 222, 214], 0.5, 0.95);
  const stain = fbmField(N, N, 4, 4, 6, 721), fold = fbmField(N, N, 5, 3, 4, 723), fine = fbmField(N, N, 90, 90, 2, 725), crease = crackField(N, N, 8, 8, 727, 0.7, 0.05);
  S.pass((i, x, y, d, hg) => {
    const weave = Math.sin(x * 1.57) * Math.sin(y * 1.57), s = stain[i], ring = smoothstep(0.55, 0.575, s) - smoothstep(0.575, 0.62, s);
    const f = 1 - Math.abs(2 * fold[i] - 1);
    shadePx(d, i, 1 + weave * 0.05 + (fine[i] - 0.5) * 0.22 - smoothstep(0.85, 1, f) * 0.12);
    blendPx(d, i, 128, 98, 62, smoothstep(0.56, 0.7, s) * 0.42 + ring * 0.34);
    shadePx(d, i, 1 - crease[i] * 0.22);
    hg[i] += f * 0.2 + weave * 0.05 + (fine[i] - 0.5) * 0.14 - crease[i] * 0.12;
  });
  return S.build(1.6, { cavity: 0.6 });
});

/** Rozaduras y mugre sobre un dibujo ya pintado. */
function distress(ctx: Ctx, w: number, h: number, seed: number, k = 1): void {
  for (let i = 0; i < 70 * k; i++) {
    const x = hash2(i, 1, seed) * w, y = hash2(i, 2, seed) * h, a = hash2(i, 3, seed) * TAU, l = 3 + hash2(i, 4, seed) ** 2 * w * 0.3;
    ctx.strokeStyle = i % 3 ? "rgba(8,6,8,0.5)" : "rgba(210,205,195,0.28)";
    ctx.lineWidth = 0.6 + hash2(i, 5, seed) * 1.6;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.5); ctx.stroke();
  }
  for (let i = 0; i < 26 * k; i++) {
    const x = hash2(i, 6, seed) * w, y = hash2(i, 7, seed) * h, r = 4 + hash2(i, 8, seed) * w * 0.16, g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(10,6,4,0.4)"); g.addColorStop(1, "rgba(10,6,4,0)");
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function ghost(ctx: Ctx, x: number, y: number, r: number, color: string, eyes = "#fff"): void {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, Math.PI, 0); ctx.lineTo(x + r, y + r * 1.25);
  for (let k = 0; k < 6; k++) ctx.lineTo(x + r - ((k + 1) * r) / 3, y + r * (k % 2 ? 1.25 : 0.95));
  ctx.closePath(); ctx.fill();
  for (const s of [-1, 1]) {
    ctx.fillStyle = eyes; ctx.beginPath(); ctx.ellipse(x + s * r * 0.38, y - r * 0.05, r * 0.24, r * 0.32, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#050208"; ctx.beginPath(); ctx.arc(x + s * r * 0.38, y + r * 0.06, r * 0.1, 0, TAU); ctx.fill();
  }
}

function chomper(ctx: Ctx, x: number, y: number, r: number, color: string, teeth: boolean): void {
  const a = 0.62;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(x - r * 0.2, y); ctx.arc(x, y, r, a, TAU - a); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#07040a"; ctx.beginPath(); ctx.arc(x + r * 0.08, y - r * 0.55, r * 0.12, 0, TAU); ctx.fill();
  if (!teeth) return;
  ctx.fillStyle = "#efe6c8";
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) {
    const t = 0.18 + k * 0.17, px = x - r * 0.2 + Math.cos(a) * r * 1.2 * t, py = y + s * Math.sin(a) * r * t * 1.05, h = r * 0.2;
    ctx.beginPath(); ctx.moveTo(px - r * 0.07, py); ctx.lineTo(px + r * 0.07, py + s * r * 0.04); ctx.lineTo(px, py - s * h); ctx.fill();
  }
}

export interface ArcadeArt { hue: number; side: THREE.Texture; marquee: THREE.Texture }
const GAMES = [
  { name: "NODO-MAN", hue: "#ffd21a", a: "#20288c", b: "#3a0a5a" },
  { name: "WAKA WAKA", hue: "#ff2fa0", a: "#5c0c46", b: "#160a3c" },
  { name: "HAMBRE", hue: "#ff5a2a", a: "#6a1608", b: "#160406" },
  { name: "CAZA 84", hue: "#2ee6ff", a: "#08465a", b: "#0c0a30" },
] as const;
export const ARCADE_GAMES = GAMES.length;

/** Lateral y marquesina de una maquina recreativa. */
export const arcadeArt = once((v: number): ArcadeArt => {
  const g = GAMES[v], paint = (ctx: Ctx, w: number, h: number, dx: number, dy: number) => {
    const bg = ctx.createLinearGradient(0, 0, dx, dy);
    bg.addColorStop(0, g.a); bg.addColorStop(1, g.b);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  };
  const W = 192, H = 448, s = makeCanvas(W, H), c = s.ctx;
  paint(c, W, H, 0, H);
  for (let k = 0; k < 6; k++) {
    c.strokeStyle = k % 2 ? g.hue : "#f4ead0"; c.globalAlpha = k % 2 ? 0.85 : 0.5; c.lineWidth = k % 2 ? 15 : 5;
    c.beginPath(); c.moveTo(-20, 420 - k * 17); c.lineTo(W + 20, 270 - k * 17); c.stroke();
  }
  c.globalAlpha = 1;
  if (v === 0) { chomper(c, 88, 190, 56, g.hue, true); for (const x of [150, 178]) { c.fillStyle = "#ffe9b0"; c.beginPath(); c.arc(x, 190, 6, 0, TAU); c.fill(); } }
  else if (v === 1) { ghost(c, 96, 176, 54, g.hue); chomper(c, 60, 96, 24, "#ffd21a", false); }
  else if (v === 2) { chomper(c, 100, 184, 66, "#e8a020", true); }
  else { ghost(c, 66, 150, 34, "#ff3b3b"); ghost(c, 128, 200, 40, g.hue); ghost(c, 60, 236, 24, "#ffb852"); }
  distress(c, W, H, 31 + v, 1.4);

  const m = makeCanvas(256, 64), t = m.ctx;
  paint(t, 256, 64, 256, 0);
  t.strokeStyle = g.hue; t.lineWidth = 4; t.strokeRect(4, 4, 248, 56);
  t.font = "italic 900 34px Impact, 'Arial Black', sans-serif"; t.textAlign = "center"; t.textBaseline = "middle"; t.lineJoin = "round";
  t.lineWidth = 8; t.strokeStyle = "#0a0410"; t.strokeText(g.name, 128, 34, 232);
  t.fillStyle = g.hue; t.fillText(g.name, 128, 34, 232);
  t.fillStyle = "rgba(255,255,255,0.55)"; t.fillRect(8, 8, 240, 4);
  distress(t, 256, 64, 51 + v, 0.25);
  return { hue: parseInt(g.hue.slice(1), 16), side: toTexture(s.c, true, false), marquee: toTexture(m.c, true, false) };
});

export const SCREENS = 6;
/** Pantallas: 0 a 4 encendidas; la 5 esta rota. */
export const screenTexture = once((v: number): THREE.Texture => {
  const W = 160, H = 128, { c, ctx } = makeCanvas(W, H), rnd = (i: number, j: number) => hash2(i, j, 61 + v);
  ctx.fillStyle = v === 5 ? "#050507" : "#03030c"; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 20px monospace";
  if (v === 0) {
    ghost(ctx, 80, 34, 14, "#ff3b3b");
    ctx.fillStyle = "#ffd21a"; ctx.fillText("INSERTE", 80, 74); ctx.fillText("MONEDA", 80, 98);
  } else if (v === 1) {
    // nieve con una cara que casi no se ve
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const face = Math.exp(-(((x - 80) / 34) ** 2 + ((y - 62) / 44) ** 2)), hole = Math.min(Math.hypot((x - 66) / 9, (y - 52) / 7), Math.hypot((x - 94) / 9, (y - 52) / 7), Math.hypot((x - 80) / 13, (y - 88) / 13)) < 1 ? 0.2 : 1;
      const k = rnd(x, y) * (50 + 170 * face * hole); ctx.fillStyle = `rgb(${k},${k},${k * 1.08})`; ctx.fillRect(x, y, 2, 2);
    }
  } else if (v === 2) {
    ctx.strokeStyle = "#2a3cff"; ctx.lineWidth = 4;
    for (const [x, y, w, h] of [[8, 8, 144, 112], [30, 30, 36, 22], [94, 30, 36, 22], [52, 74, 56, 24]]) ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "#ffe0a0"; for (let i = 0; i < 9; i++) ctx.fillRect(18 + i * 15, 62, 4, 4);
    chomper(ctx, 40, 64, 9, "#ffd21a", false); ghost(ctx, 118, 62, 8, "#ff3b3b");
  } else if (v === 3) {
    ctx.fillStyle = "#ff2a2a"; ctx.font = "bold 26px monospace"; ctx.fillText("GAME", 80, 48); ctx.fillText("OVER", 80, 78);
    ctx.fillStyle = "#7a1010"; ctx.font = "bold 11px monospace"; ctx.fillText("JUGADOR 1: DEVORADO", 80, 106);
  } else if (v === 4) {
    ctx.fillStyle = "#e8e8ff"; ctx.fillText("CONTINUAR?", 80, 34);
    ctx.fillStyle = "#ff3b3b"; ctx.font = "bold 58px monospace"; ctx.fillText("3", 80, 82);
  } else {
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * TAU + rnd(k, 1) * 0.3; let x = 98, y = 50;
      ctx.strokeStyle = `rgba(190,205,220,${0.25 + rnd(k, 2) * 0.5})`; ctx.lineWidth = 0.6 + rnd(k, 3);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 1; j < 7; j++) { x += Math.cos(a + (rnd(k, j + 9) - 0.5) * 0.9) * 15; y += Math.sin(a + (rnd(k, j + 19) - 0.5) * 0.9) * 15; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(98, 50, 9, 0, TAU); ctx.fill();
  }
  if (v < 5) for (let y = 0; y < H; y += 3) { ctx.fillStyle = "rgba(0,0,0,0.34)"; ctx.fillRect(0, y, W, 1); }
  // tubo curvo: las esquinas se apagan
  const vg = ctx.createRadialGradient(80, 64, 40, 80, 64, 104);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.85)");
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  return toTexture(c, true, false);
});

export const wetFloorTexture = once((): THREE.Texture => {
  const W = 128, H = 240, { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = "#c99a16"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = ctx.fillStyle = "#15120c"; ctx.lineWidth = 5; ctx.strokeRect(8, 8, W - 16, H - 16);
  ctx.textAlign = "center"; ctx.font = "900 19px 'Arial Black', Impact, sans-serif";
  ctx.fillText("CUIDADO", 64, 42, 100); ctx.fillText("PISO", 64, 194, 100); ctx.fillText("MOJADO", 64, 216, 100);
  // quien resbala tiene la boca abierta
  ctx.save(); ctx.translate(62, 92); ctx.rotate(-0.5); chomper(ctx, 0, 0, 24, "#15120c", false); ctx.restore();
  ctx.lineCap = "round"; ctx.lineWidth = 7;
  for (const p of [[70, 112, 92, 130, 108, 120], [58, 114, 72, 140, 96, 150], [44, 104, 24, 118, 20, 134]]) { ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[2], p[3]); ctx.lineTo(p[4], p[5]); ctx.stroke(); }
  ctx.lineWidth = 3; for (const x of [30, 58, 86]) { ctx.beginPath(); ctx.moveTo(x, 164); ctx.quadraticCurveTo(x + 7, 158, x + 14, 164); ctx.stroke(); }
  distress(ctx, W, H, 71, 1.2);
  return toTexture(c, true, false);
});

export const toxicLabelTexture = once((): THREE.Texture => {
  const N = 128, { c, ctx } = makeCanvas(N, N);
  ctx.fillStyle = "#b98a14"; ctx.fillRect(0, 0, N, N);
  ctx.fillStyle = "#14110b"; ctx.fillRect(0, 98, N, 30);
  ctx.beginPath(); ctx.ellipse(64, 40, 27, 25, 0, 0, TAU); ctx.fill(); ctx.fillRect(48, 56, 32, 20);
  ctx.lineWidth = 9; ctx.strokeStyle = "#14110b"; ctx.lineCap = "round";
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(64 - s * 42, 66); ctx.lineTo(64 + s * 42, 90); ctx.stroke(); }
  ctx.fillStyle = "#b98a14";
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(64 + s * 11, 42, 7, 9, s * 0.3, 0, TAU); ctx.fill(); }
  ctx.beginPath(); ctx.moveTo(64, 50); ctx.lineTo(59, 60); ctx.lineTo(69, 60); ctx.fill();
  for (let k = 0; k < 4; k++) ctx.fillRect(50 + k * 8, 66, 2, 10);
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "900 21px 'Arial Black', Impact, sans-serif"; ctx.fillText("TÓXICO", 64, 114, 112);
  distress(ctx, N, N, 83, 1.5);
  return toTexture(c, true, false);
});

/** Charco: borde irregular, fondo oscuro, orilla viva, burbujas y un par de brillos. Se tine con el color del material. */
export const puddleTexture = once((): THREE.Texture => {
  const N = 128, { c, ctx } = makeCanvas(N, N), img = ctx.createImageData(N, N), wob = fbmField(N, N, 3, 3, 4, 741), mott = fbmField(N, N, 7, 7, 3, 743);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, r = Math.hypot(x - 64, y - 64) / 64 + (wob[i] - 0.5) * 0.85, a = 1 - smoothstep(0.68, 0.76, r), rim = smoothstep(0.42, 0.72, r);
    let k = 0.2 + 0.2 * mott[i] + rim * 0.62;
    for (let b = 0; b < 9; b++) {
      const bx = 34 + hash2(b, 1, 9) * 60, by = 34 + hash2(b, 2, 9) * 60, br = 2.5 + hash2(b, 3, 9) * 5, q = Math.hypot(x - bx, y - by) / br;
      if (q < 1.25) k += (1 - smoothstep(0.1, 0.3, Math.abs(q - 0.92))) * 0.4 + (Math.hypot(x - bx + br * 0.35, y - by + br * 0.35) < br * 0.24 ? 0.7 : 0);
    }
    img.data.set([k * 255, k * 255, k * 255, a * 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, true, false);
});

/** Funda de la pila: rayo, polos y una columna de carga que brilla. */
export const batteryTexture = once((): { map: THREE.Texture; glow: THREE.Texture } => {
  const W = 256, H = 128, a = makeCanvas(W, H), b = makeCanvas(W, H);
  a.ctx.fillStyle = "#171a14"; a.ctx.fillRect(0, 0, W, H);
  a.ctx.fillStyle = "#8a7a34"; a.ctx.fillRect(0, 0, W, 30);
  b.ctx.fillStyle = "#000"; b.ctx.fillRect(0, 0, W, H);
  for (const ox of [0, 128]) {
    a.ctx.fillStyle = "#17150c"; a.ctx.font = "900 20px 'Arial Black', Impact, sans-serif"; a.ctx.textAlign = "center"; a.ctx.fillText("+  PILA  +", ox + 64, 23, 116);
    for (const [ctx, on, off] of [[a.ctx, "#52d644", "#1c2a18"], [b.ctx, "#7dff6a", "#000"]] as const) {
      ctx.fillStyle = on;
      ctx.beginPath(); for (const [x, y] of [[40, 40], [20, 78], [34, 78], [26, 112], [54, 68], [39, 68], [50, 40]]) ctx.lineTo(ox + x, y); ctx.fill();
      for (let k = 0; k < 5; k++) { ctx.fillStyle = k === 0 ? off : on; ctx.fillRect(ox + 78, 40 + k * 16, 34, 11); }
    }
  }
  distress(a.ctx, W, H, 97, 0.9);
  return { map: toTexture(a.c, true), glow: toTexture(b.c, true) };
});

/** Difusor de un plafon visto desde abajo: prismas, los dos tubos de detras y bichos muertos en las esquinas. */
export const diffuserTexture = once((): THREE.Texture => {
  const N = 128, { c, ctx } = makeCanvas(N, N), img = ctx.createImageData(N, N), dirt = fbmField(N, N, 4, 4, 4, 761);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, tubes = Math.max(Math.exp(-(((x - 38) / 13) ** 2)), Math.exp(-(((x - 90) / 13) ** 2))), prism = ((x % 8) + (y % 8)) % 8 < 1.5 ? 0.82 : 1;
    const edge = Math.min(x, y, N - 1 - x, N - 1 - y), speck = hash2(x >> 1, y >> 1, 17) > 0.996 - 0.02 * smoothstep(26, 4, edge) ? 0.25 : 1;
    const k = (0.42 + 0.58 * tubes) * prism * speck * (1 - smoothstep(0.52, 0.72, dirt[i]) * 0.45) * smoothstep(-1, 5, edge);
    img.data.set([k * 255, k * 255, k * 255, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, true, false);
});
