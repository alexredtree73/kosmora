/* La firma di Kosmora e il Nucleo.
 *
 * KosmoraSignature = ciò che rende Kosmora riconoscibile in QUALSIASI shell (vedi docs/CONTRATTO-SHELL.md):
 *   - gli stati e i loro nomi
 *   - il colore di ogni stato, come scostamento dalla tinta scelta dall'utente
 *   - il ritmo del "respiro" (4,8 secondi)
 * Ogni shell lo usa per mostrare Kosmora, comunque la disegni (sfera, cursore, onda, personaggio…).
 *
 * KosmoraCore = la forma predefinita: la sfera pulsante disegnata su canvas. */
(function () {
  "use strict";

  const SIGNATURE = Object.freeze({
    breath: 4.8,                     // secondi di un respiro a riposo
    states: Object.freeze({
      idle:      { label: "a riposo",     dh: 0,   s: 100, l: 70, glow: 0.55, speed: 1.0 },
      listening: { label: "in ascolto",   dh: 0,   s: 100, l: 82, glow: 0.95, speed: 2.2 },
      thinking:  { label: "sto pensando", dh: 70,  s: 90,  l: 72, glow: 0.8,  speed: 3.4 },
      speaking:  { label: "parlo",        dh: -25, s: 95,  l: 74, glow: 0.85, speed: 1.6 },
      error:     { label: "errore",       dh: 160, s: 85,  l: 66, glow: 0.7,  speed: 1.2 },
    }),
    // colore CSS di uno stato, data la tinta dell'utente
    color(state, hue, alpha) {
      const st = this.states[state] || this.states.idle;
      return `hsla(${(hue || 190) + st.dh}, ${st.s}%, ${st.l}%, ${alpha == null ? 1 : alpha})`;
    },
    // intensità del respiro (0..1) al tempo t, in secondi
    breathAt(t) {
      return Math.sin((t / this.breath) * Math.PI * 2) * 0.5 + 0.5;
    },
  });
  window.KosmoraSignature = SIGNATURE;

  const PALETTE = {};
  Object.keys(SIGNATURE.states).forEach((k) => {
    const st = SIGNATURE.states[k];
    PALETTE[k] = { h: st.dh, s: st.s, l: st.l, glow: st.glow, speed: st.speed };
  });

  class Core {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.state = "idle";
      this.hue = 190;           // tinta base (impostabile da Sistema → Aspetto)
      this.mix = { ...PALETTE.idle };
      this.energy = 0;          // 0..1, sale quando ascolta/parla
      this.t = 0;
      this.ripples = [];
      this.particles = Array.from({ length: 70 }, () => ({
        a: Math.random() * Math.PI * 2,
        r: 0.55 + Math.random() * 0.5,
        v: (0.15 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1),
        s: 0.4 + Math.random() * 1.4,
      }));
      this.reduceMotion = false;
      this._last = performance.now();
      this._resize = this._resize.bind(this);
      new ResizeObserver(this._resize).observe(canvas);
      this._resize();
      requestAnimationFrame(this._frame.bind(this));
    }

    setState(state) {
      if (!PALETTE[state]) state = "idle";
      if (state === "speaking" && this.state !== "speaking") this.ripples.length = 0;
      this.state = state;
    }

    setHue(h) { this.hue = h; }

    _resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = this.canvas.getBoundingClientRect();
      this.canvas.width = Math.max(1, Math.round(r.width * dpr));
      this.canvas.height = Math.max(1, Math.round(r.height * dpr));
      this.dpr = dpr;
    }

    _frame(now) {
      const dt = Math.min(0.05, (now - this._last) / 1000);
      this._last = now;
      const target = PALETTE[this.state];
      const k = 1 - Math.exp(-dt * 4);
      for (const key of ["h", "s", "l", "glow", "speed"]) this.mix[key] += (target[key] - this.mix[key]) * k;
      const wantEnergy = this.state === "idle" ? 0 : this.state === "listening" ? 1 : 0.7;
      this.energy += (wantEnergy - this.energy) * k;
      this.t += dt * (this.reduceMotion ? 0.3 : 1) * this.mix.speed;
      this._draw(dt);
      requestAnimationFrame(this._frame.bind(this));
    }

    _color(dh, l, a) {
      return `hsla(${this.hue + this.mix.h + dh}, ${this.mix.s}%, ${l}%, ${a})`;
    }

    _draw(dt) {
      const { ctx, canvas } = this;
      const W = canvas.width, H = canvas.height;
      const cx = W / 2, cy = H / 2;
      const R = Math.min(W, H) / 2;           // raggio disponibile
      const t = this.t;
      const breath = Math.sin(t * 1.3) * 0.5 + 0.5;
      const e = this.energy;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";

      // alone esterno
      const haloR = R * (0.78 + breath * 0.06 + e * 0.12);
      let g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, haloR);
      g.addColorStop(0, this._color(0, 70, 0.32 * this.mix.glow));
      g.addColorStop(0.5, this._color(-20, 55, 0.12 * this.mix.glow));
      g.addColorStop(1, this._color(-40, 40, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, haloR, 0, Math.PI * 2); ctx.fill();

      // plasma: forme polari sovrapposte
      const base = R * (0.3 + breath * 0.025 + e * 0.05);
      for (let layer = 0; layer < 4; layer++) {
        ctx.beginPath();
        const steps = 96;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const wob =
            Math.sin(a * 3 + t * (1.1 + layer * 0.37)) * 0.06 +
            Math.sin(a * 5 - t * (0.8 + layer * 0.21)) * 0.04 +
            Math.sin(a * 7 + t * 1.7 + layer) * 0.025 * (1 + e * 2);
          const rr = base * (1 + wob * (0.7 + e * 1.3) + layer * 0.05);
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        g = ctx.createRadialGradient(cx, cy, 0, cx, cy, base * 1.3);
        g.addColorStop(0, this._color(layer * 12, 92, 0.22));
        g.addColorStop(0.6, this._color(-15 + layer * 10, 62, 0.12));
        g.addColorStop(1, this._color(-30, 45, 0));
        ctx.fillStyle = g;
        ctx.fill();
      }

      // cuore luminoso
      const coreR = base * (0.42 + e * 0.08 + Math.sin(t * 2.6) * 0.02);
      g = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(0.35, this._color(10, 90, 0.75));
      g.addColorStop(1, this._color(0, 70, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, Math.PI * 2); ctx.fill();

      ctx.globalCompositeOperation = "source-over";
      ctx.lineCap = "round";

      // anello di ascolto: barre radiali che vibrano
      if (e > 0.02 && this.state === "listening") {
        const bars = 72, inner = R * 0.47;
        ctx.strokeStyle = this._color(0, 85, 0.75 * e);
        ctx.lineWidth = Math.max(1, R * 0.008);
        ctx.beginPath();
        for (let i = 0; i < bars; i++) {
          const a = (i / bars) * Math.PI * 2;
          const amp = (Math.sin(t * 9 + i * 0.9) * 0.5 + 0.5) * (Math.sin(t * 3.1 + i * 0.27) * 0.5 + 0.5);
          const len = R * (0.02 + amp * 0.09) * e;
          ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
          ctx.lineTo(cx + Math.cos(a) * (inner + len), cy + Math.sin(a) * (inner + len));
        }
        ctx.stroke();
      }

      // anelli orbitali tratteggiati
      const rings = [
        { r: 0.58, w: 0.006, dash: [0.02, 0.05], spin: 0.25, a: 0.55 },
        { r: 0.66, w: 0.004, dash: [0.3, 0.12, 0.05, 0.12], spin: -0.12, a: 0.4 },
        { r: 0.74, w: 0.003, dash: [0.005, 0.03], spin: 0.06, a: 0.3 },
      ];
      const thinkBoost = this.state === "thinking" ? 4 : 1;
      rings.forEach((ring, idx) => {
        const rr = R * ring.r * (1 + e * 0.03);
        const circ = 2 * Math.PI * rr;
        ctx.setLineDash(ring.dash.map((d) => d * circ));
        ctx.lineDashOffset = -t * ring.spin * thinkBoost * circ * 0.1;
        ctx.strokeStyle = this._color(idx * 15, 75, ring.a);
        ctx.lineWidth = Math.max(1, R * ring.w);
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      });
      ctx.setLineDash([]);

      // archi di elaborazione
      if (this.state === "thinking") {
        for (let i = 0; i < 3; i++) {
          const rr = R * (0.5 + i * 0.05);
          const start = t * (1.4 + i * 0.6) * (i % 2 ? -1 : 1);
          ctx.strokeStyle = this._color(40 + i * 20, 80, 0.8);
          ctx.lineWidth = Math.max(1.5, R * 0.012);
          ctx.beginPath(); ctx.arc(cx, cy, rr, start, start + 0.9 + i * 0.3); ctx.stroke();
        }
      }

      // onde quando parla
      if (this.state === "speaking") {
        if (!this.ripples.length || this.ripples[this.ripples.length - 1].r > 0.12) this.ripples.push({ r: 0 });
      }
      this.ripples.forEach((rp) => (rp.r += dt * 0.35));
      this.ripples = this.ripples.filter((rp) => rp.r < 0.55);
      this.ripples.forEach((rp) => {
        const rr = R * (0.36 + rp.r);
        ctx.strokeStyle = this._color(-10, 80, 0.5 * (1 - rp.r / 0.55));
        ctx.lineWidth = Math.max(1, R * 0.006);
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      });

      // particelle in orbita
      ctx.fillStyle = this._color(0, 88, 0.8);
      this.particles.forEach((p) => {
        p.a += p.v * dt * (0.4 + e * 1.5) * (this.reduceMotion ? 0.2 : 1);
        const rr = R * p.r * (0.92 + Math.sin(t + p.a * 3) * 0.03);
        const x = cx + Math.cos(p.a) * rr, y = cy + Math.sin(p.a) * rr * 0.96;
        ctx.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(t * 0.7 + p.r * 10));
        ctx.beginPath(); ctx.arc(x, y, p.s * this.dpr * (R > 120 ? 1 : 0.6), 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
    }
  }

  window.KosmoraCore = Core;
})();
