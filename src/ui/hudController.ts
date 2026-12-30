// Controlador imperativo del HUD: el motor llama a update() cada frame; solo se toca el DOM cuando cambia un valor.

import type { Tape } from "../config/tapes";
import type { HudApi, HudState } from "../engine/types";

const pad = (n: number, w = 6) => String(Math.max(0, Math.floor(n))).padStart(w, "0");

function q<T extends HTMLElement>(root: HTMLElement, name: string): T {
  const el = root.querySelector<T>(`[data-hud="${name}"]`);
  if (!el) throw new Error(`HUD: falta [data-hud="${name}"]`);
  return el;
}

function qOpt<T extends HTMLElement>(root: HTMLElement, name: string): T | null {
  return root.querySelector<T>(`[data-hud="${name}"]`);
}

export class HudController implements HudApi {
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private optEl: Record<string, HTMLElement | null> = {};
  private last: Partial<Record<string, string>> = {};
  private msgTimer: number | null = null;
  private flashTimer: number | null = null;
  private lastLives = -1;
  private lastMaxLives = -1;
  /** Ultima vez que cada barra tuvo algo que contar, y si entonces habia luz. */
  private busyAt = { stamina: performance.now(), battery: performance.now(), bite: performance.now() };
  private lit = true;

  constructor(root: HTMLElement) {
    this.root = root;
    for (const n of ["score", "high", "level", "nodes", "lives", "stamina", "battery", "bite", "staminaLabel", "batteryLabel",
      "power", "powerFill", "message", "hint", "radar", "popups", "vignette", "flash", "exit", "fruit", "mute", "cam",
      "crosshair", "hide", "heartGame", "hideTitle", "heartLabel", "heartStress", "heartZone", "heartCursor", "exitArrow",
      "streak", "streakMult", "streakTime", "streakNext", "eye", "tape", "tapeHead", "tapeText"]) {
      this.el[n] = q(root, n);
    }
    for (const n of ["touchInteractLabel", "touchSonarLabel"]) {
      this.optEl[n] = qOpt(root, n);
    }
  }

  private set(key: string, name: string, value: string, fn: (v: string) => void): void {
    if (this.last[key] === value) return;
    this.last[key] = value;
    fn(value);
    void name;
  }

  /** Una barra que no pide nada se atenua: lo que no hace falta mirar, que no estorbe. */
  private rest(name: "stamina" | "battery" | "bite", quiet: boolean): void {
    const now = performance.now();
    if (!quiet) this.busyAt[name] = now;
    this.set(`rest-${name}`, name, now - this.busyAt[name] > 2600 ? "1" : "0", (v) => {
      const group = this.el[name].closest<HTMLElement>(".hud-bar-group");
      if (group) group.dataset.rest = v;
    });
  }

  setVisible(v: boolean): void {
    this.root.style.opacity = v ? "1" : "0";
    this.root.dataset.active = v ? "1" : "0";
  }

  update(s: HudState): void {
    const e = this.el;
    this.set("score", "score", pad(s.score), (v) => { e.score.textContent = v; });
    this.set("high", "high", pad(s.highScore), (v) => { e.high.textContent = v; });
    this.set("level", "level", s.levelLabel, (v) => { e.level.textContent = v; });
    this.set("nodes", "nodes", `${s.dotsLeft}|${s.totalDots}`, () => {
      e.nodes.textContent = s.dotsLeft > 0 ? `NODOS ${String(s.dotsLeft).padStart(3, "0")}` : "SALIDA ABIERTA";
      e.nodes.classList.toggle("hud-ok", s.dotsLeft === 0);
    });
    if (this.lastLives !== s.lives || this.lastMaxLives !== s.maxLives) {
      this.lastLives = s.lives; this.lastMaxLives = s.maxLives;
      const total = Math.max(s.lives, s.maxLives);
      let html = "";
      for (let i = 0; i < total; i++) html += `<span class="pac-life ${i < s.lives ? "on" : "off"}"></span>`;
      e.lives.innerHTML = html;
    }
    const st = Math.round(s.stamina * 100), ba = Math.round(s.battery * 100);
    this.set("stamina", "stamina", `${st}|${s.exhausted}`, () => {
      (e.stamina as HTMLElement).style.width = `${st}%`;
      e.stamina.classList.toggle("bar-warn", s.exhausted || st < 25);
    });
    this.set("battery", "battery", `${ba}|${s.lightOn}`, () => {
      (e.battery as HTMLElement).style.width = `${ba}%`;
      e.battery.classList.toggle("bar-warn", ba < 25);
      e.battery.classList.toggle("bar-off", !s.lightOn);
      this.root.dataset.light = s.lightOn ? "1" : "0";
    });
    const bi = Math.round(s.bite * 100);
    this.set("bite", "bite", String(bi), () => {
      (e.bite as HTMLElement).style.width = `${bi}%`;
      e.bite.classList.toggle("bar-ready", bi >= 100);
      this.root.dataset.biteReady = bi >= 100 ? "1" : "0";
    });
    this.rest("stamina", st >= 100 && !s.exhausted);
    this.rest("battery", ba > 35 && s.lightOn === this.lit);
    this.rest("bite", bi >= 100);
    this.lit = s.lightOn;
    this.set("power", "power", s.powerFrac > 0 ? "1" : "0", (v) => { e.power.dataset.on = v; });
    if (s.powerFrac > 0) {
      (e.powerFill as HTMLElement).style.width = `${Math.round(s.powerFrac * 100)}%`;
      e.powerFill.classList.toggle("blink", s.powerLow);
    }
    this.set("fruit", "fruit", s.fruitName ?? "", (v) => {
      e.fruit.textContent = v ? `${v} DISPONIBLE` : "";
      e.fruit.dataset.on = v ? "1" : "0";
    });
    this.set("cam", "cam", `${s.camera}|${s.hidden}|${s.hideKind ?? ""}`, () => {
      const hideTag =
        s.hideKind === "vent" ? "CONDUCTO" :
        s.hideKind === "table" ? "BAJO MESA" :
        "ARMARIO";
      e.cam.textContent = s.hidden ? `ESCONDIDO (${hideTag})` : s.camera === "fp" ? "1ª PERSONA [C]" : "3ª PERSONA [C]";
    });
    this.set("crosshair", "crosshair", s.crosshair ? "1" : "0", (v) => { e.crosshair.style.opacity = v; });
    this.set("hide", "hide", s.hidden ? "1" : "0", (v) => {
      e.hide.style.opacity = v;
      this.root.dataset.hidden = v;
      if (this.optEl.touchSonarLabel) this.optEl.touchSonarLabel.textContent = v === "1" ? "LATIDO" : "SONAR";
    });
    this.set("holding", "hide", s.holding ? "1" : "0", (v) => { e.hide.dataset.holding = v; });
    this.set("hideKind", "hideTitle", s.hideKind ?? "locker", (v) => {
      e.hideTitle.textContent =
        v === "vent" ? "CONDUCTO DE VENTILACIÓN" :
        v === "table" ? "BAJO LA MESA" :
        "ARMARIO METÁLICO";
    });
    this.set("touch", "hide", s.touch ? "1" : "0", (v) => { this.root.dataset.touchMode = v; });
    const interactState = s.hidden ? "leave" : (s.interactHint ?? "");
    this.set("interactState", "hide", interactState, (v) => {
      this.root.dataset.interact = v;
      if (this.optEl.touchInteractLabel) {
        this.optEl.touchInteractLabel.textContent =
          v === "leave" ? "SALIR" :
          v === "switch" ? "LUZ" :
          v === "hide" ? "ESCONDER" :
          v === "tape" ? "CINTA" :
          "USAR";
      }
    });
    this.set("heartGame", "heartGame", s.hidden && s.heartMinigame ? "1" : "0", (v) => {
      e.heartGame.style.opacity = v;
      this.root.dataset.heart = v;
    });
    if (s.hidden && s.heartMinigame) {
      const winPct = Math.round(s.heartWindow * 200);
      this.set("heartZone", "heartZone", String(winPct), (v) => {
        e.heartZone.style.width = `${v}%`;
      });
      const phasePct = Math.round(s.heartPhase * 100);
      this.set("heartCursor", "heartCursor", String(phasePct), (v) => {
        e.heartCursor.style.left = `${v}%`;
      });
      const stressPct = Math.round(s.heartStress * 100);
      this.set("heartStress", "heartStress", String(stressPct), (v) => {
        e.heartStress.style.width = `${v}%`;
      });
      const fb = s.heartFeedback > 0.15 ? "hit" : s.heartFeedback < -0.15 ? "miss" : "idle";
      this.set("heartFb", "heartGame", fb, (v) => {
        e.heartGame.dataset.feedback = v;
        e.heartLabel.textContent =
          v === "hit" ? "LATIDO EN CALMA" :
          v === "miss" ? "¡PULSO DESCOMPASADO!" :
          "PULSA AL RITMO EN EL CENTRO";
      });
    }
    // el miedo sube a saltos de 0,05 para no tocar el DOM en cada frame
    this.set("threat", "hide", (Math.round(s.hideThreat * 20) / 20).toFixed(2), (v) => { e.hide.style.setProperty("--threat", v); });
    // flecha de la salida: se mueve a saltos de 3 grados
    const ed = s.exitDir;
    this.set("exitArrow", "exitArrow", ed === null ? "off" : String(Math.round((ed * 180) / Math.PI / 3) * 3), (v) => {
      e.exitArrow.dataset.on = v === "off" ? "0" : "1";
      if (v !== "off") e.exitArrow.style.transform = `rotate(${v}deg)`;
    });
    // racha: aparece en cuanto hay algo que perder
    const showStreak = s.streakTime > 0 && (s.streakMult > 1 || s.streakNext >= 0.4);
    this.set("streak", "streak", showStreak ? "1" : "0", (v) => { e.streak.dataset.on = v; });
    if (showStreak) {
      this.set("streakMult", "streakMult", String(s.streakMult), (v) => {
        e.streakMult.textContent = `RACHA x${v}`;
        e.streak.dataset.mult = v;
      });
      this.set("streakTime", "streakTime", String(Math.round(s.streakTime * 25) * 4), (v) => { e.streakTime.style.width = `${v}%`; e.streak.dataset.low = Number(v) < 35 ? "1" : "0"; });
      this.set("streakNext", "streakNext", String(Math.round(s.streakNext * 50) * 2), (v) => { e.streakNext.style.width = `${v}%`; });
    }
    // ojo: cuanto mas abierto, desde mas lejos te ven
    this.set("eye", "eye", (Math.round(s.exposure * 10) / 10).toFixed(1), (v) => {
      e.eye.style.setProperty("--open", String(Math.max(0.06, Number(v))));
      e.eye.dataset.seen = Number(v) >= 0.95 ? "1" : "0";
    });
    this.set("mute", "mute", String(s.muted), (v) => { e.mute.style.opacity = v === "true" ? "1" : "0"; });
  }

  message(text: string, seconds: number, tone: "info" | "warn" | "good" = "info"): void {
    const m = this.el.message;
    m.textContent = text;
    m.dataset.tone = tone;
    m.style.opacity = "1";
    if (this.msgTimer !== null) window.clearTimeout(this.msgTimer);
    this.msgTimer = window.setTimeout(() => { m.style.opacity = "0"; }, seconds * 1000);
  }

  popup(text: string, tone: "points" | "combo" | "bonus" = "points", sx = 0.5, sy = 0.5): void {
    const d = document.createElement("div");
    d.className = `hud-popup hud-popup-${tone}`;
    d.textContent = text;
    d.style.left = `${Math.max(5, Math.min(95, sx * 100))}%`;
    d.style.top = `${Math.max(10, Math.min(85, sy * 100))}%`;
    this.el.popups.appendChild(d);
    window.setTimeout(() => d.remove(), 1300);
  }

  flash(color: string, opacity: number, seconds: number): void {
    const f = this.el.flash;
    f.style.transition = "none";
    f.style.background = color;
    f.style.opacity = String(opacity);
    void f.offsetWidth;
    f.style.transition = `opacity ${seconds}s ease-out`;
    f.style.opacity = "0";
    if (this.flashTimer !== null) window.clearTimeout(this.flashTimer);
  }

  setVignette(opacity: number): void { this.el.vignette.style.opacity = String(opacity); }

  showHint(text: string | null): void {
    this.set("hint", "hint", text ?? "", (v) => {
      this.el.hint.textContent = v;
      this.el.hint.style.opacity = v ? "1" : "0";
    });
  }

  /** Subtitulo de la cinta: entra, se queda lo que dura la lectura y se va. */
  showTape(t: Tape | null, found = 0, total = 0, seconds = 10): void {
    const e = this.el;
    if (this.tapeTimer !== null) window.clearTimeout(this.tapeTimer);
    this.tapeTimer = null;
    e.tape.dataset.on = t ? "1" : "0";
    if (!t) return;
    e.tapeHead.textContent = `CINTA ${found}/${total} · ${t.who} · ${t.title}`;
    e.tapeText.textContent = t.text;
    this.tapeTimer = window.setTimeout(() => { e.tape.dataset.on = "0"; }, seconds * 1000);
  }
  private tapeTimer: number | null = null;

  setSonarVisible(v: boolean): void {
    this.set("radar", "radar", String(v), (x) => { this.el.radar.style.opacity = x === "true" ? "1" : "0"; });
  }
}
