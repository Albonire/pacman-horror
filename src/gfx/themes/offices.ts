// Tema "Oficinas amarillas" (Backrooms Nivel 0): papel tapiz mostaza, moqueta humeda y techo acustico.

import { crackField, fbmField, hash2, smoothstep } from "../noise";
import { Surface, blendPx, shadePx, type Rgb, type TexSet } from "../texkit";

export const WALL_W = 1024;
export const WALL_H_PX = 720;

export function officesWall(): TexSet {
  const W = WALL_W, H = WALL_H_PX;
  const S = new Surface(W, H, [203, 180, 94], 0.5, 0.9);

  // franjas verticales del papel
  S.color.save();
  for (let x = 0; x < W; x += 32) {
    S.color.fillStyle = (x / 32) % 2 === 0 ? "rgba(232,212,128,0.22)" : "rgba(150,124,52,0.16)";
    S.color.fillRect(x, 0, 16, H);
  }
  S.color.restore();

  // celosia de rombos + flor (estampado de los 70)
  const pw = 128, ph = 120;
  S.both((ctx, isH) => {
    ctx.save();
    for (let b = -1; b <= H / ph + 1; b++) for (let a = -1; a <= W / pw + 1; a++) {
      const cx = pw / 2 + a * pw + ((b & 1) ? pw / 2 : 0), cy = ph / 2 + b * ph;
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = isH ? "rgba(255,255,255,0.35)" : "rgba(128,100,36,0.42)";
      ctx.beginPath();
      ctx.moveTo(cx, cy - 56); ctx.lineTo(cx + 58, cy); ctx.lineTo(cx, cy + 56); ctx.lineTo(cx - 58, cy); ctx.closePath();
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 36); ctx.lineTo(cx + 38, cy); ctx.lineTo(cx, cy + 36); ctx.lineTo(cx - 38, cy); ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = isH ? "rgba(255,255,255,0.45)" : "rgba(122,94,30,0.48)";
      for (let k = 0; k < 4; k++) {
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate((k * Math.PI) / 2);
        ctx.beginPath(); ctx.ellipse(0, -11, 5, 11, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  });

  // zocalo moldurado: canto, bisel, cuerpo y sombra contra el suelo
  const bb = 60;
  for (const [y0, h, c, g] of [[0, 4, "rgb(126,92,58)", 250], [4, 7, "rgb(88,62,38)", 214], [11, 3, "rgb(40,26,15)", 120], [14, 37, "rgb(74,51,31)", 192], [51, 9, "rgb(30,20,12)", 110]] as const) {
    S.color.fillStyle = c; S.color.fillRect(0, H - bb + y0, W, h);
    S.height.fillStyle = `rgb(${g},${g},${g})`; S.height.fillRect(0, H - bb + y0, W, h);
  }

  const stain = fbmField(W, H, 6, 4, 6, 11);
  const streakF = fbmField(W, H, 92, 2, 3, 23);
  const peelF = fbmField(W, H, 9, 7, 6, 37);
  const moldF = fbmField(W, H, 28, 18, 4, 41);
  const wetF = fbmField(W, H, 12, 8, 4, 53);
  const scratch = fbmField(W, H, 10, 90, 3, 57);
  const cracks = crackField(W, H, 14, 10, 59, 0.8, 0.05);

  S.pass((i, x, y, d, hg, rg) => {
    const v = y / H;
    const inBoard = y > H - bb;
    // grano de papel
    const grain = (hash2(x, y, 5) - 0.5) * 9;
    d[i * 4] += grain; d[i * 4 + 1] += grain; d[i * 4 + 2] += grain * 0.8;

    // mancha de humedad grande, con su cerco, y oscurecimiento inferior
    const s = stain[i], st = smoothstep(0.46, 0.7, s), ring = smoothstep(0.505, 0.53, s) - smoothstep(0.53, 0.57, s);
    const lowFactor = smoothstep(0.55, 1, v) * 0.5;
    shadePx(d, i, 1 - st * 0.28 - lowFactor * 0.16 - ring * 0.14);
    blendPx(d, i, 96, 70, 30, st * 0.22 + ring * 0.2);

    // chorreones desde el techo
    const sk = smoothstep(0.58, 0.72, streakF[i]) * smoothstep(0.75, 0.0, v) * 0.9;
    blendPx(d, i, 92, 64, 28, sk * 0.5);
    rg[i] -= sk * 0.2;

    if (!inBoard) {
      // empalme de los rollos de papel
      const seam = x % 256;
      if (seam < 2) { shadePx(d, i, seam < 1 ? 0.72 : 1.1); hg[i] -= seam < 1 ? 0.1 : -0.04; }
      // papel desprendido: labio claro enrollado y, debajo, yeso cuarteado
      const p = peelF[i], pe = smoothstep(0.622, 0.632, p), rim = smoothstep(0.604, 0.62, p) - smoothstep(0.62, 0.632, p);
      if (pe > 0) {
        const tone = (118 + (hash2(x >> 1, y >> 1, 9) - 0.5) * 22) * (0.92 + moldF[i] * 0.2);
        blendPx(d, i, tone, tone * 0.93, tone * 0.78, pe * 0.96);
        shadePx(d, i, 1 - cracks[i] * 0.55 * pe);
        hg[i] -= (0.17 + cracks[i] * 0.16) * pe;
        rg[i] = 0.95;
      }
      if (rim > 0) { blendPx(d, i, 206, 190, 140, rim * 0.6 * (0.25 + 0.75 * smoothstep(0.42, 0.6, moldF[i]))); hg[i] += rim * 0.12; }
    } else {
      // rozaduras claras en la madera
      blendPx(d, i, 138, 108, 74, smoothstep(0.68, 0.8, scratch[i]) * 0.4);
    }

    // moho en la parte baja
    const mo = smoothstep(0.62, 0.74, moldF[i]) * smoothstep(0.45, 0.95, v);
    blendPx(d, i, 50, 62, 40, mo * 0.6);

    // zonas humedas y brillantes
    const wet = smoothstep(0.7, 0.8, wetF[i]) * smoothstep(0.5, 1, v);
    rg[i] = Math.max(0.3, rg[i] - wet * 0.35);
    shadePx(d, i, 1 - wet * 0.1);

    // sombra de oclusion en el borde superior (encuentro con el techo)
    shadePx(d, i, 0.82 + 0.18 * smoothstep(0, 0.07, v));
    hg[i] += (hash2(x, y, 3) - 0.5) * 0.03;
  });
  return S.build(1.5, { cavity: 0.8, top: 0.7 });
}

export function officesFloor(): TexSet {
  const N = 1024, T = 128;
  const S = new Surface(N, N, [138, 114, 52], 0.5, 0.96);
  const stain = fbmField(N, N, 3, 3, 6, 61);
  const tuft = fbmField(N, N, 128, 128, 2, 67);
  const burn = fbmField(N, N, 9, 9, 4, 71);

  S.pass((i, x, y, d, hg, rg) => {
    const tx = Math.floor(x / T), ty = Math.floor(y / T), turn = (tx + ty) % 2;
    const tile = 0.93 + hash2(tx, ty, 17) * 0.12;
    // bucle cosido en filas, girado un cuarto de vuelta en cada loseta
    const rib = Math.sin(((turn ? x : y) / 8) * Math.PI * 2) * 0.5 + 0.5;
    const fiber = (hash2(x, y, 1) - 0.5) * 18 + (tuft[i] - 0.5) * 34 + (rib - 0.5) * 12;
    d[i * 4] = d[i * 4] * tile + fiber;
    d[i * 4 + 1] = d[i * 4 + 1] * tile + fiber * 0.92;
    d[i * 4 + 2] = d[i * 4 + 2] * tile + fiber * 0.7;
    hg[i] = 0.46 + (hash2(x, y, 2) - 0.5) * 0.16 + (tuft[i] - 0.5) * 0.3 + rib * 0.1;
    // juntas de losetas de moqueta
    const mx = Math.min(x % T, T - 1 - (x % T)), my = Math.min(y % T, T - 1 - (y % T));
    const seam = 1 - smoothstep(0, 3, Math.min(mx, my));
    shadePx(d, i, 1 - seam * 0.2);
    hg[i] -= seam * 0.16;
    // manchas de humedad (mas oscuras y brillantes) con cerco
    const s = stain[i], st = smoothstep(0.5, 0.66, s), ring = smoothstep(0.49, 0.51, s) - smoothstep(0.51, 0.54, s);
    shadePx(d, i, 1 - st * 0.42 - ring * 0.16);
    blendPx(d, i, 70, 56, 28, st * 0.3);
    rg[i] = 0.96 - st * 0.4;
    // quemaduras y mugre localizada
    const bu = smoothstep(0.7, 0.77, burn[i]);
    shadePx(d, i, 1 - bu * 0.6);
    hg[i] -= bu * 0.12;
  });
  return S.build(2.2, { cavity: 0.6 });
}

export function officesCeiling(): TexSet {
  const N = 512;
  const S = new Surface(N, N, [184, 176, 150], 0.5, 0.95);
  const stain = fbmField(N, N, 3, 3, 5, 83);
  const torn = fbmField(N, N, 14, 14, 4, 87);
  const cracks = crackField(N, N, 7, 7, 91, 0.5, 0.05);
  const t = 64; // 8 losetas por lado

  S.pass((i, x, y, d, hg, rg) => {
    const tx = Math.floor(x / t), ty = Math.floor(y / t), lx = x % t, ly = y % t, h = hash2(tx, ty, 29);
    const edge = Math.min(lx, t - 1 - lx, ly, t - 1 - ly), isBar = edge < 2.2;
    // alguna loseta falta y otra esta rota en diagonal, con el borde comido
    const gone = h < 0.05 ? 1 : h > 0.95 ? smoothstep(-1, 1.5, lx + ly - t * 0.95 + (torn[i] - 0.5) * 34) : 0;
    const n = (hash2(x, y, 4) - 0.5) * 14;
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n * 0.9;
    // la loseta se comba un poco
    hg[i] = 0.5 + (hash2(x, y, 6) - 0.5) * 0.1 - (edge < 6 ? (6 - edge) * 0.018 : 0);
    if (!isBar) {
      if (hash2(x >> 1, y >> 1, 13) > 0.968) { shadePx(d, i, 0.6); hg[i] -= 0.22; } // agujeros del panel acustico
      shadePx(d, i, 1 - cracks[i] * 0.42); hg[i] -= cracks[i] * 0.12;
    }
    // manchas de agua con borde marcado
    const sv = stain[i], ring = smoothstep(0.55, 0.585, sv) - smoothstep(0.585, 0.63, sv);
    blendPx(d, i, 120, 92, 44, smoothstep(0.58, 0.7, sv) * 0.36 + ring * 0.5);
    if (gone > 0 && !isBar) {
      // falso techo abierto: oscuro, con la sombra del perfil y algo de lana de roca en el fondo
      const w = 0.5 + torn[i], deep = Math.min(1, edge / 14);
      blendPx(d, i, 30 * w * deep, 25 * w * deep, 17 * w * deep, gone);
      hg[i] += (0.12 + torn[i] * 0.1 - hg[i]) * gone;
    }
    // perfil metalico en T
    if (isBar) {
      const k = 0.92 + torn[i] * 0.16;
      d[i * 4] = 198 * k; d[i * 4 + 1] = 192 * k; d[i * 4 + 2] = 176 * k;
      blendPx(d, i, 116, 70, 34, smoothstep(0.6, 0.72, torn[i]) * 0.7);
      hg[i] = 0.74; rg[i] = 0.5;
    }
  });
  return S.build(2.4, { cavity: 0.8 });
}

export const OFFICES_COLORS: { fog: Rgb } = { fog: [18, 15, 6] };
