// Prueba de humo de extremo a extremo sobre la compilacion (dist/index.html).
// Uso: npm run build && npm run smoke [juego|audio|descenso]   (sin argumento, las tres partes a la vez)
// Necesita Playwright con Chromium, que no es dependencia del proyecto: npx playwright install chromium
//
// juego:    advertencia, menu, dificultad, ficha, teclado real, pausa, escondite, luces, los sustos del director, muerte, fin de partida y victoria
// audio:    recuperacion del contexto, curas, registro F9 y tamano de buffer
// descenso: racha, cinta, archivo, pisos, pactos, rango y marcas guardadas
// Falla ante cualquier error de consola o excepcion.

import fs from "fs";
import http from "http";
import path from "path";
import { spawn } from "child_process";
import { createRequire } from "module";

const PARTS = ["juego", "audio", "descenso"];
const part = process.argv[2];
if (!part) {
  // cada parte abre su navegador: juntas tardan lo que la mas lenta
  const codes = await Promise.all(PARTS.map((p) => new Promise((res) => {
    const c = spawn(process.execPath, [process.argv[1], p]);
    let out = "";
    c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { out += d; });
    c.on("close", (code) => { console.log(`\n== ${p} ==\n${out.trim()}`); res(code ?? 1); });
  })));
  process.exit(codes.some((c) => c) ? 1 : 0);
}
if (!PARTS.includes(part)) { console.error(`Parte desconocida: ${part}. Usa ${PARTS.join(", ")}.`); process.exit(2); }

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch {
  console.error("Falta Playwright: npm i --no-save playwright && npx playwright install chromium");
  process.exit(2);
}

const dist = path.resolve("dist");
if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("No existe dist/index.html. Ejecuta `npm run build` primero.");
  process.exit(2);
}

const server = http.createServer((req, res) => {
  const p = req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
  fs.readFile(path.join(dist, p), (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    "--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const waitFn = (fn, opt, arg) => page.waitForFunction(fn, arg, opt);
// calidad baja y advertencia sin aceptar: SwiftShader (GPU por software) es lento
await page.addInitScript(() => {
  try { localStorage.setItem("umbral.settings.v1", JSON.stringify({ quality: "low" })); } catch { /* sin almacenamiento */ }
});
// cuenta las peticiones de pantalla completa (el navegador sin cabeza no concede pantalla completa real)
await page.addInitScript(() => {
  window.__fsCalls = 0;
  Element.prototype.requestFullscreen = function () { window.__fsCalls++; return Promise.resolve(); };
});
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push("consola: " + m.text()); });
page.on("pageerror", (e) => errors.push("excepcion: " + (e.stack || e.message)));

let step = 0;
const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok });
  console.log(`${ok ? "OK  " : "FALLA"} ${++step}. ${name}${detail && (!ok || detail.length < 90) ? " (" + detail + ")" : ""}`);
}
const phase = () => page.evaluate(() => window.__umbral.phase);
const waitPhase = (p, timeout = 60000) =>
  waitFn((x) => window.__umbral.phase === x, { timeout }, p).then(() => true, () => false);
/** Mantiene teclas pulsadas hasta que la simulacion avance `seconds` (el render por software va a pocos fps). */
async function holdFor(keys, seconds) {
  const t0 = await page.evaluate(() => window.__umbral.sim.time);
  for (const k of keys) await page.keyboard.down(k);
  await waitFn(([t, s]) => window.__umbral.sim.time >= t + s, { timeout: 60000 }, [t0, seconds]).catch(() => {});
  const snap = await page.evaluate(() => { const p = window.__umbral.sim.player; return { running: p.running, stamina: p.stamina, speed: p.speed }; });
  for (const k of keys.slice().reverse()) await page.keyboard.up(k);
  return snap;
}
const clickText = (text) =>
  page.evaluate((t) => {
    const els = [...document.querySelectorAll("button, [role=button]")];
    const el = els.find((e) => e.textContent && e.textContent.includes(t));
    if (!el) return false;
    el.click();
    return true;
  }, text);

try {
  await page.goto(`http://127.0.0.1:${port}/?debug`, { waitUntil: "load", timeout: 60000 });
  check("el motor arranca y llega al menu", await waitFn(() => window.__umbral && window.__umbral.phase === "menu", { timeout: 120000 }).then(() => true, () => false));

  // clic real del raton (con pointerdown), como el de una persona
  const rect = await page.evaluate(() => {
    const el = [...document.querySelectorAll("button")].find((e) => e.textContent && e.textContent.includes("ENTIENDO"));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const warned = !!rect && (await page.mouse.click(rect.x, rect.y), true);
  check("la advertencia de contenido se acepta", warned);
  check("el primer clic pide pantalla completa", await page.evaluate(() => window.__fsCalls) === 1, String(await page.evaluate(() => window.__fsCalls)));
  check("menu principal visible", await page.evaluate(() => document.body.innerText.includes("JUGAR")));

  if (part === "descenso") {
    const g = (fn, arg) => page.evaluate(fn, arg);
    check("DESCENSO abre su pantalla con el modo libre y el del dia", await clickText("DESCENSO") && await g(() => /BAJAR/.test(document.body.innerText) && /EL DE HOY/.test(document.body.innerText)));
    check("BAJAR genera el piso -1", await clickText("BAJAR") && await waitPhase("briefing") && await g(() => window.__umbral.level.subtitle === "PISO -1"));
    await clickText("ENTRAR");
    await waitPhase("playing");
    // en este recorrido no hay fantasmas despiertos: se prueban el piso, la racha, las cintas y los pactos
    const calm = () => g(() => { const s = window.__umbral.sim; for (const x of s.ghosts) { x.mode = "dormant"; x.wakeTimer = 1e9; } s.player.invuln = 1e9; });
    await calm();
    await g(() => { const s = window.__umbral.sim; s.streak = 27; s.streakT = 2; });
    await holdFor(["KeyW"], 1.4);
    check("comer nodos seguidos sube la racha y el HUD la muestra", await waitFn(() => { const e = document.querySelector('[data-hud="streak"]'); return e.dataset.on === "1" && /x[2-5]/.test(e.textContent); }, { timeout: 15000 }).then(() => true, () => false));
    // al centro de su celda: la cinta esta pegada al muro, donde un cuerpo no cabe
    await g(() => { const s = window.__umbral.sim, w = s.maze.cellToWorld(...s.tapes[0].cell); s.hideSpots = []; s.switches = []; s.player.x = w.x; s.player.z = w.z; s.player.vx = s.player.vz = 0; });
    check("junto a la cinta la pista es recogerla", await waitFn(() => window.__umbral.sim.interactHint === "tape", { timeout: 15000 }).then(() => true, () => false));
    await page.keyboard.press("KeyE");
    check("E recoge la cinta, la muestra y la guarda en el acto", await waitFn(() => document.querySelector('[data-hud="tape"]').dataset.on === "1" && JSON.parse(localStorage.getItem("umbral.progress.v1")).tapes.length === 1, { timeout: 15000 }).then(() => true, () => false));
    const finish = () => g(() => {
      const s = window.__umbral.sim; s.ghosts.length = 0; s.exitUnlocked = true; s.maze.exitUnlocked = true;
      const w = s.maze.cellToWorld(s.maze.exit[0], s.maze.exit[1]); s.player.x = w.x; s.player.z = w.z;
    });
    for (let floor = 1; floor <= 3; floor++) {
      if (floor > 1) { await clickText("ENTRAR"); await waitPhase("playing"); await calm(); }
      await finish();
      const cards = await waitPhase("levelclear") && await waitFn(() => document.querySelectorAll(".pact").length === 3, { timeout: 20000 }).then(() => true, () => false);
      check(`el piso -${floor} se supera y ofrece tres pactos`, cards);
      const before = await g(() => ({ lives: window.__umbral.sim.lives, delta: window.__umbral.summary().offers[0].lives ?? 0, rest: window.__umbral.summary().restLife }));
      await g(() => document.querySelector(".pact").click());
      const next = await waitFn((n) => window.__umbral.phase === "briefing" && window.__umbral.level.subtitle === `PISO -${n}`, { timeout: 40000 }, floor + 1).then(() => true, () => false);
      const after = await g(() => ({ n: window.__umbral.run.pacts.length, lives: window.__umbral.sim.lives }));
      check(`el pacto se firma y se baja al piso -${floor + 1}`, next && after.n === floor);
      check("las vidas cuadran con el pacto y con el premio por no morir", after.lives === Math.max(1, before.lives + (before.rest ? 1 : 0) + before.delta) && before.rest === (before.lives < 6), JSON.stringify({ before, after }));
    }
    const d = await g(() => JSON.parse(localStorage.getItem("umbral.progress.v1")));
    check("la marca del descenso se guarda sin tocar la campana", d.descent.bestDepth === 3 && d.descent.bestScore > 0 && d.unlocked === 0 && d.highScore === 0, JSON.stringify(d.descent));
    check("MENU vuelve al menu", await clickText("MENÚ") && await waitPhase("menu"));
    check("ARCHIVO muestra la cinta recogida", await clickText("ARCHIVO") && await g(() => document.querySelectorAll('.tape-card[data-have="1"]').length === 1));
  } else {
  check("pulsar JUGAR abre la dificultad", await clickText("JUGAR") && await page.evaluate(() => document.body.innerText.includes("PESADILLA")));
  check("elegir dificultad", await clickText("NORMAL"));
  check("DESCENDER carga el nivel y muestra la ficha", await clickText("DESCENDER") && await waitPhase("briefing"));
  check("ENTRAR comienza la partida", await clickText("ENTRAR") && await waitPhase("playing"));
  check("la pantalla completa se pide una sola vez en toda la sesion", await page.evaluate(() => window.__fsCalls) === 1);

  if (part === "juego") {
  // controles con teclado real
  await page.evaluate(() => { const g = window.__umbral; g.sim.player.invuln = 99; window.__t0 = { x: g.sim.player.x, z: g.sim.player.z }; });
  await holdFor(["KeyW"], 1.6);
  const moved = await page.evaluate(() => { const p = window.__umbral.sim.player; return Math.hypot(p.x - window.__t0.x, p.z - window.__t0.z); });
  check("W mueve al jugador hacia delante", moved > 1.5, moved.toFixed(2) + " u");

  const run = await holdFor(["KeyW", "ShiftLeft"], 0.8);
  check("Shift activa el sprint y gasta resistencia", run.running === true && run.stamina < 100, "stamina " + run.stamina.toFixed(0) + ", " + run.speed.toFixed(1) + " u/s");

  await page.keyboard.press("KeyF");
  const lightOff = await page.evaluate(() => window.__umbral.sim.player.lightOn === false);
  await page.keyboard.press("KeyF");
  check("F apaga y enciende la linterna", lightOff);

  // nodos: se comen dos de cada tres, el laberinto cambia varias veces y lo dibujado (leido de la malla) es lo que queda
  const nodes = await page.evaluate(() => {
    const g = window.__umbral, s = g.sim, m = s.maze, home = { x: s.player.x, z: s.player.z };
    const run = (n) => { for (let i = 0; i < n; i++) g.advance(1 / 30, false); };
    const at = (c) => m.cellToWorld(c % m.W, Math.floor(c / m.W));
    s.player.invuln = 1e9;
    let eaten = 0, shifts = 0, ghosts = 0, missing = 0;
    for (let c = 0; c < s.dotGrid.length; c++) {
      if (!s.dotGrid[c] || c % 3 === 0) continue;
      Object.assign(s.player, at(c)); run(1); eaten++;
    }
    Object.assign(s.player, home);
    for (let k = 0; k < 12; k++) {
      if (s.tryMazeShift(true)) shifts++;
      run(10);
      const { mesh } = g.view.dots, a = mesh.instanceMatrix.array, drawn = new Set();
      for (let i = 0; i < mesh.count * 16; i += 16) if (Math.hypot(a[i], a[i + 1], a[i + 2]) > 0.01) { const [x, y] = m.worldToCell(a[i + 12], a[i + 14]); drawn.add(y * m.W + x); }
      for (let c = 0; c < s.dotGrid.length; c++) { if (drawn.has(c) && !s.dotGrid[c]) ghosts++; if (!drawn.has(c) && s.dotGrid[c]) missing++; }
    }
    s.player.invuln = 99;
    return { eaten, shifts, ghosts, missing };
  });
  check("ningun nodo comido vuelve a verse aunque cambien los pasillos", nodes.eaten > 50 && nodes.shifts > 3 && nodes.ghosts === 0 && nodes.missing === 0, JSON.stringify(nodes));

  // director: todas las sospechas y los golpes, de uno en uno y hasta el final, buscandoles sitio por el mapa
  const kinds = await page.evaluate(() => {
    const g = window.__umbral, s = g.sim;
    window.__home = { x: s.player.x, z: s.player.z };
    g.director.debugHold = true;
    for (const x of s.ghosts) { x.mode = "dormant"; x.wakeTimer = 1e9; }
    return [...g.director.debugKinds];
  });
  const unplayed = [], dirty = [];
  for (const kind of kinds) {
    const r = await page.evaluate((kind) => {
      const g = window.__umbral, s = g.sim, m = s.maze, p = s.player, D = g.director, run = (n) => { for (let i = 0; i < n; i++) g.advance(1 / 20, false); };
      const spots = s.hideSpots, places = kind === "slit" ? spots.map((h) => ({ x: h.x, z: h.z, yaw: 0, h })) : [];
      if (!places.length) for (let c = 0; c < m.W * m.H; c++) {
        const k = (c * 7919) % (m.W * m.H), x = k % m.W, y = Math.floor(k / m.W);
        if (m.inBounds(x, y) && m.isWalkable(x, y)) for (let q = 0; q < 4; q++) places.push({ ...m.cellToWorld(x, y), yaw: (q * Math.PI) / 2 });
      }
      let started = false;
      for (const at of places) {
        s.hidden = null; s.hideCd = 0;
        p.x = at.x; p.z = at.z; p.vx = p.vz = 0; p.yaw = p.viewYaw = at.yaw; p.lightOn = true; p.battery = 100;
        if (at.h) g.interactReq = true;
        run(2);
        if (kind === "blip") p.sonarOpen = true;
        if ((started = D.debugTrigger(kind))) break;
      }
      for (let i = 0; i < 80 && D.debugActive; i++) run(10); // el mas largo, una llamada a la que nadie acude, dura medio minuto
      const stuck = !!D.debugActive;
      D.cancel(); s.hidden = null;
      const clean = !stuck && !D.fake && ![...g.apparitions.values()].some((v) => v.group.visible) && g.lightsMul === 1 && g.beamMul === 1 && !g.pitchDark && !g.radar.fake && g.view.lampCut.every((v) => v === 1);
      return { started, clean };
    }, kind);
    if (!r.started) unplayed.push(kind);
    if (!r.clean) dirty.push(kind);
  }
  await page.evaluate(() => { const g = window.__umbral; Object.assign(g.sim.player, window.__home); g.director.debugHold = false; g.sim.player.invuln = 99; });
  check("cada sospecha y cada golpe del director encuentra sitio, termina y recoge", kinds.length >= 29 && !unplayed.length && !dirty.length, JSON.stringify({ kinds: kinds.length, unplayed, dirty }));
  }

  if (part === "audio") {
  // audio: el contexto suspendido por el navegador se recupera solo, y un grafo roto se reconstruye
  const audioState = () => page.evaluate(() => window.__umbral.audio.S && window.__umbral.audio.S.ctx.state);
  const ctxRunning = await waitFn(() => window.__umbral.audio.S && window.__umbral.audio.S.ctx.state === "running", { timeout: 20000 }).then(() => true, () => false);
  check("el audio esta sonando durante la partida", ctxRunning, String(await audioState()));
  await page.evaluate(() => window.__umbral.audio.S.ctx.suspend());
  check("un contexto de audio suspendido se reanuda solo", await waitFn(() => window.__umbral.audio.S.ctx.state === "running", { timeout: 15000 }).then(() => true, () => false));
  // el grafo se rehace sobre el MISMO contexto: uno nuevo creado sin un gesto naceria bloqueado en moviles
  await page.evaluate(() => { const S = window.__umbral.audio.S; window.__before = S; window.__ctxBefore = S.ctx; S.master.disconnect(); });
  check("si el grafo se rompe (silencio absoluto) se rehace sin cambiar de contexto", await waitFn(() => { const S = window.__umbral.audio.S; return S && S !== window.__before && S.ctx === window.__ctxBefore && S.ctx.state === "running"; }, { timeout: 30000 }).then(() => true, () => false));

  // un reloj que deja de avanzar (el contexto dice "running") se detecta, y con el siguiente gesto se monta un contexto nuevo
  const rebuilds0 = await page.evaluate(() => window.__umbral.audio.diag().rebuilds);
  await page.evaluate(() => { const c = window.__umbral.audio.S.ctx; const t = c.currentTime; window.__stuck = c; Object.defineProperty(c, "currentTime", { get: () => t, configurable: true }); });
  const noticed = await waitFn(() => !!window.__umbral.audio.wantsFresh || window.__umbral.audio.S.ctx !== window.__stuck, { timeout: 20000 }).then(() => true, () => false);
  await page.keyboard.press("KeyG");
  check("un reloj de audio parado se detecta y el siguiente gesto lo reconstruye", noticed && await waitFn((b) => window.__umbral.audio.diag().rebuilds > b && window.__umbral.audio.S.ctx.state === "running", { timeout: 15000 }, rebuilds0).then(() => true, () => false), await page.evaluate(() => JSON.stringify(window.__umbral.audio.diag())));

  // autocuracion: una ganancia colapsada se restaura sola, sin reconstruir el contexto
  const healBase = await page.evaluate(() => { const A = window.__umbral.audio; window.__ctxHeal = A.S.ctx; return A.diag().heals; });
  await new Promise((r) => setTimeout(r, 2200));
  await page.evaluate(() => { const S = window.__umbral.audio.S; const t = S.ctx.currentTime; S.master.gain.cancelScheduledValues(t); S.master.gain.setValueAtTime(0.0005, t); S.sfx.gain.cancelScheduledValues(t); S.sfx.gain.setValueAtTime(0, t); });
  // el valor leido en el hilo principal tarda un instante en reflejar el colapso: primero se espera a verlo
  await waitFn(() => window.__umbral.audio.S.master.gain.value < 0.1, { timeout: 3000, polling: 50 }).catch(() => {});
  const healed = await waitFn(() => { const S = window.__umbral.audio.S; return S.master.gain.value > 0.5 && S.sfx.gain.value > 1; }, { timeout: 8000, polling: 200 }).then(() => true, () => false);
  check("una ganancia colapsada (master y sfx) se cura sola en pocos segundos", healed && await page.evaluate((b) => window.__umbral.audio.diag().heals > b, healBase), await page.evaluate(() => JSON.stringify(window.__umbral.audio.diag())));
  check("la cura no reconstruye el contexto", await page.evaluate(() => window.__umbral.audio.S.ctx === window.__ctxHeal));
  check("el listener de gestos temprano se desactiva con el contexto en marcha", await page.evaluate(() => window.__umbral.audio.earlyBound === false));
  check("los sonidos frecuentes y los golpes de susto quedan pre-renderizados", await waitFn(() => window.__umbral.audio.diag().baked >= 10, { timeout: 20000 }).then(() => true, () => false), String(await page.evaluate(() => window.__umbral.audio.diag().baked)));

  // si el navegador se niega a crear contextos (dos veces), el motor no se queda sin grafo y se recupera solo
  await page.evaluate(() => {
    const Orig = window.AudioContext; let n = 0;
    window.__ctxFailBefore = window.__umbral.audio.S.ctx;
    window.AudioContext = function (o) { if (n++ < 2) throw new Error("fallo simulado"); window.AudioContext = Orig; return new Orig(o); };
    window.__ctxFailBefore.close();
  });
  const recovered = await waitFn(() => { const S = window.__umbral.audio.S; return S && S.ctx !== window.__ctxFailBefore && S.ctx.state === "running"; }, { timeout: 40000 }).then(() => true, () => false);
  check("si falla la creacion del contexto (2 veces) el audio se recupera solo", recovered, await page.evaluate(() => JSON.stringify(window.__umbral.audio.diag())));

  // microcortes del reloj de audio (se para y se pone al dia, como en un equipo real): se cuentan y se anotan, pero el buffer no cambia solo
  await waitFn(() => window.__umbral.audio.S.ctx.currentTime > 8, { timeout: 30000, polling: 250 });
  await page.evaluate(() => {
    const c = window.__umbral.audio.S.ctx; window.__ctxChoppy = c;
    const get = Object.getOwnPropertyDescriptor(AudioContext.prototype, "currentTime") || Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime");
    Object.defineProperty(c, "currentTime", { get: () => Math.max(0, get.get.call(c) - (Math.floor(performance.now() / 1000) % 2 ? 0.3 : 0)), configurable: true });
  });
  const noted = await waitFn(() => window.__umbral.audio.diag().log.some((l) => l.includes("microcortes del reloj de audio")) || window.__umbral.audio.diag().hiccups >= 4, { timeout: 40000, polling: 500 }).then(() => true, () => false);
  check("los microcortes del reloj de audio se cuentan y no cambian el buffer por su cuenta", noted && await page.evaluate(() => window.__umbral.audio.S.ctx === window.__ctxChoppy && window.__umbral.audio.diag().latency === "playback"), await page.evaluate(() => JSON.stringify({ h: window.__umbral.audio.diag().hiccups, l: window.__umbral.audio.diag().latency })));

  // panel F9: el buffer de salida se elige a mano y se reconstruye el contexto con el
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F9" })));
  const pressBuf = (label) => page.evaluate((l) => { window.__ctxBefore2 = window.__umbral.audio.S.ctx; const b = [...document.querySelectorAll("[data-audio-log] button")].find((x) => x.textContent === l); if (b) b.click(); return !!b; }, label);
  check("el panel F9 ofrece las opciones de buffer", await pressBuf("Buffer largo"));
  const wide = await waitFn(() => window.__umbral.audio.S.ctx !== window.__ctxBefore2 && window.__umbral.audio.S.ctx.baseLatency > 0.1, { timeout: 30000, polling: 250 }).then(() => true, () => false);
  check("Buffer largo reconstruye el contexto con mas latencia base y se recuerda", wide && await page.evaluate(() => localStorage.getItem("umbral.audio.latency.v2") === "0.2"));
  await pressBuf("Buffer corto");
  const shortb = await waitFn(() => window.__umbral.audio.S.ctx !== window.__ctxBefore2 && window.__umbral.audio.S.ctx.baseLatency < 0.05, { timeout: 30000, polling: 250 }).then(() => true, () => false);
  check("Buffer corto vuelve al buffer pequeno y borra la preferencia", shortb && await page.evaluate(() => localStorage.getItem("umbral.audio.latency.v2") === null));
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F9" })));

  // registro de vuelo: F9 abre el panel con lineas del contexto y se guarda para sobrevivir a una recarga
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F9" })));
  const logTxt = await page.evaluate(() => document.querySelector("[data-audio-log] pre")?.textContent ?? "");
  check("F9 abre el registro de audio con lineas del contexto y los eventos", /Registro de audio/.test(await page.evaluate(() => document.querySelector("[data-audio-log]")?.textContent ?? "")) && /st=running/.test(logTxt) && /reconstruccion fallida/.test(logTxt), logTxt.slice(-300));
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F9" })));
  check("F9 vuelve a cerrar el registro", await page.evaluate(() => !document.querySelector("[data-audio-log]")));
  // abrir el registro libera el puntero y el juego se pausa: se reanuda desde el menu de pausa
  if (await page.evaluate(() => window.__umbral.phase) === "paused") await clickText("REANUDAR");
  await waitPhase("playing", 10000);
  const stored = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem("umbral.audiolog.v1") || "null"); } catch { return null; } });
  check("el registro se guarda en localStorage", !!stored && stored.lines.length >= 5, stored ? String(stored.lines.length) : "vacio");

  }

  if (part === "juego") {
  // pausa y ajustes
  await page.keyboard.press("Escape");
  check("Escape pausa", await waitPhase("paused", 10000));
  check("el panel de ajustes se abre desde la pausa", await clickText("AJUSTES") && await page.evaluate(() => /sensibilidad/i.test(document.body.innerText)));
  check("un clic en el menu de pausa no reanuda el audio", await page.evaluate(() => window.__umbral.audio.diag().wantRunning === false));
  await clickText("LISTO");
  check("se puede reanudar", await clickText("REANUDAR") && await waitPhase("playing", 10000));

  // escondites e interruptores con E (sin pointer lock, como en modo teclado)
  const hidePrep = await page.evaluate(() => {
    const g = window.__umbral, s = g.sim;
    // el fallo original: en modo solo teclado E giraba en vez de interactuar
    g.applySettings({ ...g.settings, controlMode: "keyboard" }, false);
    for (const gh of s.ghosts) { gh.mode = "dormant"; gh.wakeTimer = 9999; }
    s.zoneLit.fill(5);
    const h = s.hideSpots[0];
    s.player.x = h.x; s.player.z = h.z;
    s.player.vx = 0; s.player.vz = 0;
    s.hideCd = 0;
    return { hint: s.interactHint, spots: s.hideSpots.length };
  });
  check("junto al armario la pista es esconderse", hidePrep.spots > 0 && hidePrep.hint === "hide", hidePrep.hint ?? "sin pista");
  await page.keyboard.press("KeyE");
  check("E se esconde en el armario en modo teclado", await waitFn(() => window.__umbral.sim.hidden !== null, { timeout: 10000 }).then(() => true, () => false));

  await page.evaluate(() => { window.__umbral.rig.mode = "tp"; });
  check("dentro del escondite la camara se fuerza en primera persona", await waitFn(() => window.__umbral.rig.forceFp === true, { timeout: 10000 }).then(() => true, () => false));
  await page.keyboard.press("KeyC");
  check("C no cambia la camara dentro del escondite", await page.evaluate(() => window.__umbral.rig.mode === "tp"));
  const hideHud = await page.evaluate(() => {
    const el = document.querySelector('[data-hud="hide"]');
    return el ? el.style.opacity : "-";
  });
  check("el HUD muestra la vision por las ranuras", hideHud === "1", hideHud);

  // contener el aliento con Espacio dentro del armario
  const st0 = await page.evaluate(() => window.__umbral.sim.player.stamina);
  await page.keyboard.down("Space");
  const held = await waitFn(() => window.__umbral.sim.holdingBreath === true, { timeout: 15000 }).then(() => true, () => false);
  await waitFn((t) => window.__umbral.sim.time >= t + 0.8, { timeout: 30000 }, await page.evaluate(() => window.__umbral.sim.time)).catch(() => {});
  const st1 = await page.evaluate(() => window.__umbral.sim.player.stamina);
  await page.keyboard.up("Space");
  check("Espacio contiene el aliento dentro del armario y gasta aliento", held && st1 < st0, st0.toFixed(0) + " -> " + st1.toFixed(0));

  await page.keyboard.press("KeyE");
  check("E vuelve a salir del escondite", await waitFn(() => window.__umbral.sim.hidden === null, { timeout: 10000 }).then(() => true, () => false));

  const swPrep = await page.evaluate(() => {
    const s = window.__umbral.sim;
    const sw = s.switches[0];
    s.zoneLit[sw.zone] = 0;
    s.player.x = sw.x; s.player.z = sw.z;
    s.player.vx = 0; s.player.vz = 0;
    s.hideCd = 0;
    // aparta los armarios para que no roben la interaccion
    window.__savedHideSpots = s.hideSpots;
    s.hideSpots = [];
    return { zone: sw.zone, hint: s.interactHint };
  });
  check("junto al interruptor la pista es encender la luz", swPrep.hint === "switch", swPrep.hint ?? "sin pista");
  await page.keyboard.press("KeyE");
  check("E enciende la luz de la zona", await waitFn((z) => window.__umbral.sim.zoneLit[z] > 5, { timeout: 10000 }, swPrep.zone).then(() => true, () => false));
  await page.evaluate(() => {
    const s = window.__umbral.sim;
    s.hideSpots = window.__savedHideSpots;
    delete window.__savedHideSpots;
  });

  // muerte: un fantasma despierto encima del jugador
  const died = await page.evaluate(() => {
    window.__scareSeen = false;
    setInterval(() => { for (const el of document.querySelectorAll("canvas")) if (el.style.opacity === "1" && el.width > 300) window.__scareSeen = true; }, 40);
    const g = window.__umbral, s = g.sim, p = s.player;
    p.invuln = 0;
    const gh = s.ghosts[0];
    gh.mode = "chase";
    p.x = gh.x; p.z = gh.z; // el jugador pisa al fantasma
    return true;
  });
  check("preparar la muerte", died);
  // se muestrea el analizador cada 20 ms (el medidor del motor se actualiza cada 0,5 s y puede perder el golpe)
  await page.evaluate(() => { window.__peak = 0; const buf = new Float32Array(1024); setInterval(() => { const S = window.__umbral.audio.S; if (!S) return; S.analyser.getFloatTimeDomainData(buf); for (const v of buf) window.__peak = Math.max(window.__peak, Math.abs(v)); }, 20); });
  check("el fantasma atrapa y empieza el susto de muerte", await waitPhase("dying", 40000));
  check("el screamer 2D se muestra durante la muerte", await waitFn(() => window.__scareSeen === true, { timeout: 60000 }).then(() => true, () => false));
  check("el grito del susto de muerte suena (pico de salida > 0,15)", await page.evaluate(() => window.__peak) > 0.15, String(await page.evaluate(() => window.__peak)));
  check("tras el susto se pierde una vida y se reaparece", await waitPhase("playing", 120000) && await page.evaluate(() => window.__umbral.sim.lives < window.__umbral.sim.diff.lives));

  // la ultima vida, con el ajuste SIN CARAS
  await page.keyboard.press("Escape");
  await waitPhase("paused", 10000);
  const faceless = await clickText("AJUSTES") && await clickText("SIN CARAS") && await clickText("LISTO") && await clickText("REANUDAR") && await waitPhase("playing", 10000);
  await page.evaluate(() => {
    window.__scareSeen = false;
    const s = window.__umbral.sim, p = s.player, gh = s.ghosts[0];
    s.lives = 1; p.invuln = 0;
    gh.mode = "chase";
    p.x = gh.x; p.z = gh.z;
  });
  check("sin mas vidas se llega al fin de la partida", faceless && await waitPhase("dying", 40000) && await waitPhase("gameover", 120000));
  check("con SIN CARAS no llena la pantalla ninguna cara, ni al morir ni despues", await page.evaluate(() => !window.__scareSeen && /FIN DE LA PARTIDA/.test(document.body.innerText) && !document.querySelector(".killer")));
  check("REINTENTAR vuelve a la ficha del mismo nivel, con sus vidas", await clickText("REINTENTAR") && await waitPhase("briefing") && await clickText("ENTRAR") && await waitPhase("playing") && await page.evaluate(() => window.__umbral.sim.lives === window.__umbral.sim.diff.lives));

  // flecha de la salida con la salida abierta y el jugador lejos
  await page.evaluate(() => {
    const s = window.__umbral.sim; s.player.invuln = 99; s.exitUnlocked = true; s.maze.exitUnlocked = true;
    const w = s.maze.cellToWorld(s.layout.player[0], s.layout.player[1]);
    s.player.x = w.x; s.player.z = w.z;
  });
  check("con la salida abierta aparece la flecha que la indica", await waitFn(() => document.querySelector('[data-hud="exitArrow"]')?.dataset.on === "1", { timeout: 40000 }).then(() => true, () => false));

  // victoria
  await page.evaluate(() => {
    const g = window.__umbral, s = g.sim;
    s.ghosts.length = 0;
    s.exitUnlocked = true; s.maze.exitUnlocked = true;
    const w = s.maze.cellToWorld(s.maze.exit[0], s.maze.exit[1]);
    s.player.x = w.x; s.player.z = w.z;
  });
  check("llegar a la salida completa el nivel", await waitPhase("levelclear", 60000));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("umbral.progress.v1") || "{}"));
  check("el progreso se guarda, desbloquea el siguiente nivel y conserva la advertencia aceptada", saved.unlocked >= 1 && saved.highScore > 0 && saved.warningAccepted === true, JSON.stringify(saved));
  }
  }
} catch (e) {
  errors.push("script: " + (e.stack || e.message));
}

check("sin errores de consola ni excepciones", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server.close();

const failed = checks.filter((c) => !c.ok);
console.log(failed.length ? `\n${failed.length} comprobaciones fallaron` : "\nTodas las comprobaciones pasaron");
process.exit(failed.length ? 1 : 0);
