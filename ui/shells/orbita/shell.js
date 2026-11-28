/* Kosmora Shell — gestione di nucleo, orbite (multitasking), corona delle app,
 * costellazioni, comandi, assistente e primo avvio. */
(function () {
  "use strict";

  const $ = (s, el) => (el || document).querySelector(s);
  const Icons = window.KosmoraIcons;
  const Bridge = window.KosmoraBridge;
  const body = document.body;

  const MAX_SPLIT = 3;
  const ORBIT_PERIOD = 240;      // secondi per un giro completo
  const DOCK = 84;
  const FIELD_TOP = 76;
  const FIELD_BOTTOM = DOCK + 34;

  const S = {
    mode: "orbit",               // "orbit" | "focus"
    apps: [],
    wins: [],
    focus: [],                   // finestre al centro (1..3)
    active: null,
    angle: -Math.PI / 2,
    hoverOrbit: false,
    drag: null,
    nextId: 1,
    session: { live: false },
    prefs: { hue: 190, reduceMotion: false },
    constellations: [],
    assistantOnline: false,
  };

  const W = () => window.innerWidth;
  const H = () => window.innerHeight;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

  // ======================================================================
  // Nucleo
  // ======================================================================
  const core = new window.KosmoraCore($("#core"));
  let assistantState = "idle";

  function setAssistantState(state) {
    assistantState = state;
    core.setState(state);
    body.classList.toggle("kosmora-active", state !== "idle");
    if (state === "idle") {
      clearTimeout(setAssistantState._t);
      setAssistantState._t = setTimeout(() => { if (assistantState === "idle") body.classList.remove("kosmora-active"); }, S.mode === "focus" ? 3500 : 6000);
      body.classList.add("kosmora-active");
    }
  }

  function coreCenter() {
    return S.mode === "focus" ? { x: W() / 2, y: H() - DOCK / 2 - 10 } : { x: W() / 2, y: H() / 2 };
  }

  function coreSize() {
    return Math.min(Math.min(W(), H()) * 0.4, 440);
  }

  $("#core-wrap").addEventListener("click", () => {
    if (S.mode === "focus") setMode("orbit");
    else listen();
  });
  $("#core-wrap").addEventListener("dblclick", (e) => { if (S.mode === "focus") { e.preventDefault(); listen(); } });

  function listen() {
    if (!S.assistantOnline && Bridge.native) {
      toast("Kosmora", "L'assistente vocale non è attivo. Configuralo da Sistema → Kosmora.");
      return;
    }
    setCaption("", "");
    Bridge.call("assistant.listen").catch((e) => toast("Kosmora", e.message));
  }

  // ======================================================================
  // Didascalie (cosa dici tu / cosa dice Kosmora)
  // ======================================================================
  let typeTimer = null;
  function setCaption(user, kosmora) {
    $("#caption-user").textContent = user ? `«${user}»` : "";
    const el = $("#caption-kosmora");
    clearInterval(typeTimer);
    if (!kosmora) { el.textContent = ""; return; }
    let i = 0;
    el.textContent = "";
    typeTimer = setInterval(() => {
      i += 2;
      el.textContent = kosmora.slice(0, i);
      if (i >= kosmora.length) clearInterval(typeTimer);
    }, 18);
  }

  // ======================================================================
  // App: registro e corona
  // ======================================================================
  function findApp(query) {
    const q = norm(query).replace(/^(l'|la |il |lo |le |gli |i |app )/, "");
    if (!q) return null;
    let best = null, score = 0;
    for (const app of S.apps) {
      const names = [app.id, app.name, ...(app.keywords || [])].map(norm);
      let s = 0;
      if (names.includes(q)) s = 3;
      else if (names.some((n) => n.startsWith(q) || q.startsWith(n))) s = 2;
      else if (names.some((n) => n.includes(q) || q.includes(n))) s = 1;
      if (s > score) { score = s; best = app; }
    }
    return best;
  }

  function renderCorona() {
    const nav = $("#corona");
    nav.innerHTML = "";
    const items = S.apps.slice();
    if (S.session.live && !S.session.demo) items.push({ id: "__install", name: "Installa", icon: "installa" });
    items.forEach((app) => {
      const b = document.createElement("button");
      b.className = "corona-app";
      b.dataset.app = app.id;
      b.innerHTML = `${Icons[app.icon] || Icons.solo}<span class="lbl">${esc(app.name)}</span>`;
      b.addEventListener("click", () => (app.id === "__install" ? startInstall() : openApp(app)));
      nav.appendChild(b);
    });
    layoutCorona();
  }

  function layoutCorona() {
    const buttons = Array.from(document.querySelectorAll(".corona-app"));
    const c = { x: W() / 2, y: H() / 2 };
    const r = coreSize() / 2 + 46;
    const n = buttons.length;
    // la "corona" è un arco sopra il nucleo
    const spread = Math.min(Math.PI * 0.85, 0.42 * Math.max(1, n - 1));
    buttons.forEach((b, i) => {
      const a = -Math.PI / 2 + (n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1));
      b.style.left = `${c.x + Math.cos(a) * r}px`;
      b.style.top = `${c.y + Math.sin(a) * r}px`;
      b.classList.toggle("running", S.wins.some((w) => w.app.id === b.dataset.app));
    });
  }

  // ======================================================================
  // Finestre
  // ======================================================================
  function fieldRect() {
    return { x: 28, y: FIELD_TOP, w: W() - 56, h: H() - FIELD_TOP - FIELD_BOTTOM };
  }

  function openApp(app, args) {
    if (typeof app === "string") app = S.apps.find((a) => a.id === app);
    if (!app) return null;
    if (app.single !== false) {
      const existing = S.wins.find((w) => w.app.id === app.id);
      if (existing) { focusSolo(existing); if (args) postToApp(existing, { type: "args", args }); return existing; }
    }
    const w = createWindow(app, args);
    focusSolo(w);
    return w;
  }

  function createWindow(app, args) {
    const id = "w" + S.nextId++;
    const el = document.createElement("section");
    el.className = "win";
    el.innerHTML = `
      <header class="win-bar">
        <span class="win-icon">${Icons[app.icon] || Icons.solo}</span>
        <span class="win-title">${esc(app.name)}</span>
        <div class="win-actions">
          <button data-act="solo" title="Solo questa (doppio clic sulla barra)">${Icons.solo}</button>
          <button data-act="orbit" title="Manda in orbita">${Icons.orbit}</button>
          <button data-act="close" title="Chiudi">${Icons.close}</button>
        </div>
      </header>
      <div class="win-body">
        <iframe sandbox="allow-scripts allow-forms" title="${esc(app.name)}"></iframe>
        <img class="win-snap" alt="" hidden>
      </div>
      <div class="win-shield"><span class="sat-icon">${Icons[app.icon] || Icons.solo}</span></div>`;
    const iframe = $("iframe", el);
    const hash = new URLSearchParams({ win: id, app: app.id });
    if (args) hash.set("args", JSON.stringify(args));
    iframe.src = `${Bridge.base}apps/${app.id}/index.html#${hash}`;

    const c = coreCenter();
    const f = fieldRect();
    const w = {
      id, app, el, iframe, args,
      cur: { x: c.x, y: c.y, w: f.w, h: f.h, s: 0.02, o: 0 },
      tgt: null,
      z: 1,
      label: document.createElement("div"),
      viewport: null,          // area della pagina web (solo browser), relativa all'iframe
      native: { key: "", visible: false, opened: false },
    };
    w.label.className = "moon-label";
    w.label.textContent = app.name;
    $("#labels").appendChild(w.label);
    $("#windows").appendChild(el);
    S.wins.push(w);

    el.querySelector(".win-actions").addEventListener("click", (e) => {
      const act = e.target.closest("button") && e.target.closest("button").dataset.act;
      if (act === "close") closeWindow(w);
      if (act === "orbit") sendToOrbit(w);
      if (act === "solo") focusSolo(w);
    });
    $(".win-bar", el).addEventListener("dblclick", () => focusSolo(w));
    $(".win-bar", el).addEventListener("pointerdown", () => setActive(w));
    $(".win-shield", el).addEventListener("pointerdown", (e) => startDrag(e, w));
    layoutCorona();
    renderConstellations();
    return w;
  }

  function setActive(w) {
    S.active = w;
    S.wins.forEach((x) => x.el.classList.toggle("active", x === w && S.mode === "focus" && S.focus.length > 1));
  }

  function setMode(mode) {
    S.mode = mode;
    body.dataset.mode = mode;
    if (mode === "orbit") { S.focus = []; body.classList.remove("cmd-open"); }
    if (mode === "focus" && assistantState === "idle") body.classList.remove("kosmora-active");  // la didascalia non copre l'app
    setActive(S.active);
    layoutCorona();
  }

  function focusSolo(w) {
    S.focus = [w];
    setMode("focus");
    setActive(w);
    setTimeout(() => w.iframe.focus(), 350);
  }

  function addToFocus(w) {
    if (S.mode !== "focus") return focusSolo(w);
    if (!S.focus.includes(w)) {
      S.focus.push(w);
      if (S.focus.length > MAX_SPLIT) S.focus.shift();
    }
    setActive(w);
  }

  function sendToOrbit(w) {
    S.focus = S.focus.filter((x) => x !== w);
    if (!S.focus.length) setMode("orbit");
    else setActive(S.focus[S.focus.length - 1]);
  }

  function closeWindow(w) {
    if (w.app.id === "orizzonte" || w.native.opened) Bridge.call("browser.close", { win: w.id }).catch(() => {});
    S.focus = S.focus.filter((x) => x !== w);
    S.wins = S.wins.filter((x) => x !== w);
    w.closing = true;
    w.el.classList.add("closing");
    const c = coreCenter();
    w.tgt = { x: c.x, y: c.y, w: w.cur.w, h: w.cur.h, s: 0.02, o: 0 };
    w.label.remove();
    closing.push(w);
    setTimeout(() => { w.el.remove(); closing.splice(closing.indexOf(w), 1); }, 600);
    if (!S.focus.length && S.mode === "focus") setMode("orbit");
    if (S.active === w) S.active = S.focus[0] || null;
    layoutCorona();
    renderConstellations();
  }
  const closing = [];

  function cycleWindows(dir) {
    if (!S.wins.length) return;
    const cur = S.mode === "focus" ? S.wins.indexOf(S.focus[0]) : -1;
    const next = S.wins[(cur + (dir || 1) + S.wins.length) % S.wins.length];
    focusSolo(next);
  }

  // ---------------------------------------------------------------- layout
  function computeTargets() {
    const f = fieldRect();
    const c = coreCenter();

    if (S.mode === "focus") {
      const cells = splitCells(f, S.focus.length);
      S.focus.forEach((w, i) => {
        const cell = cells[i];
        w.tgt = { x: cell.x, y: cell.y, w: cell.w, h: cell.h, s: 1, o: 1 };
        w.z = 10;
      });
      // satelliti: le altre finestre, ai lati del nucleo agganciato in basso
      const rest = S.wins.filter((w) => !S.focus.includes(w));
      rest.forEach((w, i) => {
        const side = i % 2 === 0 ? -1 : 1;
        const slot = Math.floor(i / 2);
        const sw = 78;
        const px = c.x + side * (DOCK / 2 + 30 + sw / 2 + slot * (sw + 14));
        const s = sw / w.cur.w;
        const hh = w.cur.h * s;
        w.tgt = { x: px - sw / 2, y: c.y - hh / 2, w: w.cur.w, h: w.cur.h, s, o: 1 };
        w.z = 5;
      });
    } else {
      // orbita ellittica attorno al nucleo; profondità finta: in basso = più vicino
      const n = S.wins.length;
      const rx = Math.min(W() * 0.37, W() / 2 - 140);
      const ry = Math.min(H() * 0.34, H() / 2 - 110);
      const mw = clamp(W() * 0.12, 140, 230);
      S.wins.forEach((w, i) => {
        const a = S.angle + (i / Math.max(1, n)) * Math.PI * 2;
        const depth = (Math.sin(a) + 1) / 2;           // 0 = dietro, 1 = davanti
        const width = mw * (0.78 + depth * 0.32);
        const base = w.cur.w;
        const s = width / base;
        const px = c.x + Math.cos(a) * rx;
        const py = c.y + Math.sin(a) * ry;
        w.tgt = { x: px - width / 2, y: py - (w.cur.h * s) / 2, w: w.cur.w, h: w.cur.h, s, o: 0.72 + depth * 0.28 };
        w.z = 1 + Math.round(depth * 8);
      });
    }

    if (S.drag && S.drag.moved) {
      const w = S.drag.w;
      const s = Math.min(w.tgt.s, 0.35);
      w.tgt = { ...w.tgt, s, x: S.drag.x - (w.cur.w * s) / 2, y: S.drag.y - (w.cur.h * s) / 2, o: 0.9 };
      w.z = 50;
    }
  }

  function splitCells(f, n) {
    const g = 14;
    if (n <= 1) return [f];
    if (n === 2) {
      const hw = (f.w - g) / 2;
      return [{ x: f.x, y: f.y, w: hw, h: f.h }, { x: f.x + hw + g, y: f.y, w: hw, h: f.h }];
    }
    const lw = (f.w - g) * 0.55, rw = f.w - g - lw, hh = (f.h - g) / 2;
    return [
      { x: f.x, y: f.y, w: lw, h: f.h },
      { x: f.x + lw + g, y: f.y, w: rw, h: hh },
      { x: f.x + lw + g, y: f.y + hh + g, w: rw, h: hh },
    ];
  }

  // ---------------------------------------------------------------- animazione
  let lastT = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (S.mode === "orbit" && !S.hoverOrbit && !S.drag && !S.prefs.reduceMotion) {
      S.angle += (dt * Math.PI * 2) / ORBIT_PERIOD;
    }
    computeTargets();
    const k = 1 - Math.exp(-dt * (S.prefs.reduceMotion ? 30 : 9));
    [...S.wins, ...closing].forEach((w) => applyWindow(w, k));
    drawSpace(now / 1000);
    updateNativeViews();
    requestAnimationFrame(frame);
  }

  function applyWindow(w, k) {
    const c = w.cur, t = w.tgt;
    if (!t) return;
    for (const key of ["x", "y", "w", "h", "s", "o"]) c[key] += (t[key] - c[key]) * k;
    const el = w.el;
    const ww = Math.round(c.w), hh = Math.round(c.h);
    if (el._w !== ww) { el.style.width = ww + "px"; el._w = ww; }
    if (el._h !== hh) { el.style.height = hh + "px"; el._h = hh; }
    el.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0) scale(${c.s.toFixed(4)})`;
    el.style.opacity = c.o.toFixed(3);
    el.style.zIndex = w.z;
    const moon = c.s < 0.6;
    if (moon !== el._moon) { el.classList.toggle("is-moon", moon); el._moon = moon; }
    const sat = c.s < 0.11;   // satellite piccolo accanto al nucleo: mostra l'icona
    if (sat !== el._sat) { el.classList.toggle("is-sat", sat); el._sat = sat; }
    el.style.borderRadius = (moon ? 14 / Math.max(c.s, 0.05) : 16) + "px";
    // etichetta sotto la luna (solo in orbita)
    const showLabel = S.mode === "orbit" && moon && !w.closing;
    w.label.style.opacity = showLabel ? c.o : 0;
    if (showLabel) {
      w.label.style.left = `${c.x + (c.w * c.s) / 2}px`;
      w.label.style.top = `${c.y + c.h * c.s + 8}px`;
    }
  }

  function settled(w) {
    const c = w.cur, t = w.tgt;
    return t && Math.abs(c.x - t.x) < 0.8 && Math.abs(c.y - t.y) < 0.8 && Math.abs(c.s - t.s) < 0.002 &&
      Math.abs(c.w - t.w) < 0.8 && Math.abs(c.h - t.h) < 0.8;
  }

  // ---------------------------------------------------------------- trascinamento
  function startDrag(e, w) {
    e.preventDefault();
    S.drag = { w, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    body.classList.add("dragging-any");
    w.el.setPointerCapture && w.el.setPointerCapture(e.pointerId);
  }

  window.addEventListener("pointermove", (e) => {
    const d = S.drag;
    if (!d) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.moved && Math.hypot(d.x - d.sx, d.y - d.sy) > 7) { d.moved = true; d.w.el.classList.add("dragging"); }
    if (d.moved) body.classList.toggle("drop-target", S.mode === "focus" && inField(d.x, d.y));
  });

  window.addEventListener("pointerup", () => {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    body.classList.remove("dragging-any");
    d.w.el.classList.remove("dragging");
    body.classList.remove("drop-target");
    if (!d.moved) return focusSolo(d.w);
    if (S.mode === "focus" && inField(d.x, d.y)) return addToFocus(d.w);
    const c = coreCenter();
    if (S.mode === "orbit" && Math.hypot(d.x - c.x, d.y - c.y) < coreSize() / 2) return focusSolo(d.w);
  });

  function inField(x, y) {
    const f = fieldRect();
    return x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h;
  }

  document.getElementById("windows").addEventListener("pointerover", (e) => {
    S.hoverOrbit = S.mode === "orbit" && !!e.target.closest(".win");
  });
  document.getElementById("windows").addEventListener("pointerout", () => (S.hoverOrbit = false));

  // l'iframe che riceve il focus diventa la finestra attiva
  window.addEventListener("blur", () => setTimeout(() => {
    const w = S.wins.find((x) => x.iframe === document.activeElement);
    if (w) setActive(w);
  }));

  // ======================================================================
  // Spazio sullo sfondo: stelle, nebulosa, traiettorie
  // ======================================================================
  const space = $("#space");
  const sctx = space.getContext("2d");
  let stars = [];
  function resizeSpace() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    space.width = W() * dpr; space.height = H() * dpr;
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({ length: Math.round((W() * H()) / 5200) }, () => ({
      x: Math.random() * W(), y: Math.random() * H(), r: Math.random() * 1.1 + 0.2,
      p: Math.random() * Math.PI * 2, s: 0.3 + Math.random() * 1.2,
    }));
  }
  let orbitAlpha = 1;
  function drawSpace(t) {
    const w = W(), h = H(), hue = S.prefs.hue;
    sctx.clearRect(0, 0, w, h);
    const neb = sctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.7);
    neb.addColorStop(0, `hsla(${hue + 20}, 80%, 22%, 0.35)`);
    neb.addColorStop(0.5, `hsla(${hue + 50}, 70%, 12%, 0.18)`);
    neb.addColorStop(1, "rgba(0,0,0,0)");
    sctx.fillStyle = neb;
    sctx.fillRect(0, 0, w, h);
    for (const st of stars) {
      sctx.globalAlpha = 0.25 + 0.55 * (Math.sin(t * st.s + st.p) * 0.5 + 0.5);
      sctx.fillStyle = "#dfeaff";
      sctx.fillRect(st.x, st.y, st.r, st.r);
    }
    sctx.globalAlpha = 1;
    orbitAlpha += ((S.mode === "orbit" ? 1 : 0) - orbitAlpha) * 0.08;
    if (orbitAlpha > 0.01) {
      const c = { x: w / 2, y: h / 2 };
      const rx = Math.min(w * 0.37, w / 2 - 140), ry = Math.min(h * 0.34, h / 2 - 110);
      sctx.strokeStyle = `hsla(${hue}, 100%, 75%, ${0.12 * orbitAlpha})`;
      sctx.lineWidth = 1;
      sctx.setLineDash([2, 7]);
      sctx.beginPath(); sctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2); sctx.stroke();
      sctx.setLineDash([]);
      // legami di luce tra il nucleo e le lune
      S.wins.forEach((win) => {
        const mx = win.cur.x + (win.cur.w * win.cur.s) / 2, my = win.cur.y + (win.cur.h * win.cur.s) / 2;
        const g = sctx.createLinearGradient(c.x, c.y, mx, my);
        g.addColorStop(0, `hsla(${hue}, 100%, 75%, ${0.0})`);
        g.addColorStop(0.5, `hsla(${hue}, 100%, 75%, ${0.1 * orbitAlpha})`);
        g.addColorStop(1, `hsla(${hue}, 100%, 75%, ${0.25 * orbitAlpha})`);
        sctx.strokeStyle = g;
        sctx.beginPath(); sctx.moveTo(c.x, c.y); sctx.lineTo(mx, my); sctx.stroke();
      });
    }
  }

  // ======================================================================
  // Browser nativo (WebKit): la shell indica all'host dove disegnare la pagina
  // ======================================================================
  function updateNativeViews() {
    if (!Bridge.native) return;
    const modalOpen = !$("#modal").hidden || !$("#onboarding").hidden;
    S.wins.forEach((w) => {
      if (!w.native.opened || !w.viewport) return;
      const visible = S.mode === "focus" && S.focus.includes(w) && settled(w) && !S.drag && !modalOpen;
      let rect = null;
      if (visible) {
        const r = w.iframe.getBoundingClientRect();
        rect = {
          x: Math.round(r.left + w.viewport.x), y: Math.round(r.top + w.viewport.y),
          w: Math.round(w.viewport.w), h: Math.round(w.viewport.h),
        };
      }
      const key = visible ? `${rect.x},${rect.y},${rect.w},${rect.h}` : "hidden";
      if (key === w.native.key) return;
      const wasVisible = w.native.visible;
      w.native.key = key;
      w.native.visible = visible;
      const snap = $(".win-snap", w.el);
      if (visible) {
        snap.hidden = true;
        Bridge.call("browser.place", { win: w.id, visible: true, ...rect });
      } else if (wasVisible) {
        // prima di nascondere la pagina vera, ne mostriamo un'istantanea
        Bridge.call("browser.snapshot", { win: w.id }).then((url) => {
          if (url) {
            Object.assign(snap.style, { left: w.viewport.x + "px", top: w.viewport.y + "px", width: w.viewport.w + "px", height: w.viewport.h + "px" });
            snap.src = url;
            snap.hidden = false;
          }
        }).finally(() => Bridge.call("browser.place", { win: w.id, visible: false }));
      }
    });
  }

  // ======================================================================
  // App: la parte comune a tutte le shell (permessi inclusi) è in sdk/app-host.js
  // ======================================================================
  const appHost = window.KosmoraAppHost({
    findWin: (source) => S.wins.find((x) => x.iframe.contentWindow === source),
    onTitle: (w, title) => ($(".win-title", w.el).textContent = title ? `${w.app.name} · ${title}` : w.app.name),
    onClose: (w) => closeWindow(w),
    onOpen: (app, args) => openApp(app, args),
    getPrefs: () => ({ ...S.prefs }),
    setPrefs: (p) => {
      applyPrefs({ ...S.prefs, ...p });
      Bridge.call("kv.set", { key: "shell.prefs", value: S.prefs });
      return { ...S.prefs };
    },
  });
  const postToApp = appHost.post;

  // ======================================================================
  // Comandi (barra sotto il nucleo)
  // ======================================================================
  const input = $("#command-input");
  $(".cmd-icon").innerHTML = Icons.mic;

  $("#command").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    input.value = "";
    body.classList.remove("cmd-open");
    runCommand(text);
  });

  function runCommand(text) {
    if (!text) return;
    const open = text.match(/^(apri|avvia|lancia|mostra|vai a|vai su)\s+(.+)$/i);
    const target = open ? open[2] : text;
    const cm = target.match(/^(la\s+)?costellazione\s+(.+)$/i);
    if (cm) {
      const c = S.constellations.find((x) => norm(x.name) === norm(cm[2]));
      if (c) return restoreConstellation(c);
    }
    const app = findApp(target);
    if (app && (open || target.split(/\s+/).length <= 2)) return openApp(app);
    if (/^(https?:\/\/|www\.)\S+$/i.test(text)) return openApp("orizzonte", { url: text });
    if (!S.assistantOnline && Bridge.native) {
      return toast("Kosmora", "L'assistente non è attivo. Aprilo da Sistema → Kosmora.");
    }
    setCaption(text, "");
    Bridge.call("assistant.ask", { text }).catch((err) => toast("Kosmora", err.message));
  }

  function openCommand() {
    if (S.mode === "focus") body.classList.add("cmd-open");
    input.focus();
  }

  input.addEventListener("blur", () => setTimeout(() => body.classList.remove("cmd-open"), 150));

  // ======================================================================
  // Tastiera
  // ======================================================================
  let metaAlone = false;

  // Tasto Super da solo: passa tra orbita e app al centro
  function toggleMode() {
    if (S.mode === "focus") return setMode("orbit");
    if (S.wins.length) focusSolo(S.wins.includes(S.active) ? S.active : S.wins[0]);
  }

  function handleKey(e) {
    const k = e.key;
    if (k === "Super" || (k === "Meta" && e.fromHost)) { toggleMode(); return true; }
    if ((e.ctrlKey || e.metaKey) && (k === " " || k === "Spacebar")) { listen(); return true; }
    if ((e.ctrlKey && k === "k") || (e.metaKey && k === "k")) { openCommand(); return true; }
    if ((e.altKey || e.ctrlKey) && k === "Tab") { cycleWindows(e.shiftKey ? -1 : 1); return true; }
    if (k === "Escape") {
      if (!$("#modal").hidden) { closeModal(); return true; }
      if (body.classList.contains("cmd-open")) { body.classList.remove("cmd-open"); input.blur(); return true; }
      if (S.mode === "focus") { setMode("orbit"); return true; }
    }
    return false;
  }

  document.addEventListener("keydown", (e) => {
    metaAlone = e.key === "Meta" || e.key === "OS";
    if (handleKey(e)) { e.preventDefault(); return; }
    const typing = document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    if (!typing && S.mode === "orbit" && $("#modal").hidden && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      input.focus();
    }
  });
  document.addEventListener("keyup", (e) => {
    if ((e.key === "Meta" || e.key === "OS") && metaAlone) toggleMode();
    metaAlone = false;
  });

  // ======================================================================
  // Costellazioni: gruppi di app salvati e riaperti insieme
  // ======================================================================
  function renderConstellations() {
    const el = $("#constellations");
    el.innerHTML = "<h3>Costellazioni</h3>";
    S.constellations.forEach((c, i) => {
      const b = document.createElement("button");
      b.className = "const-item";
      b.innerHTML = `<span class="ic">${Icons.costellazione}</span>${esc(c.name)}<span class="x" title="Elimina">${Icons.close}</span>`;
      b.addEventListener("click", (e) => {
        if (e.target.closest(".x")) {
          S.constellations.splice(i, 1);
          saveConstellations();
        } else restoreConstellation(c);
      });
      el.appendChild(b);
    });
    if (S.wins.length) {
      const add = document.createElement("button");
      add.className = "const-item";
      add.innerHTML = `<span class="ic">${Icons.plus}</span>Salva le app aperte`;
      add.addEventListener("click", saveCurrentConstellation);
      el.appendChild(add);
    }
    el.hidden = !S.constellations.length && !S.wins.length;
  }

  function saveCurrentConstellation() {
    prompt_("Nuova costellazione", "Dai un nome a questo gruppo di app (es. Lavoro, Studio):", "", (name) => {
      if (!name) return;
      S.constellations = S.constellations.filter((c) => norm(c.name) !== norm(name));
      S.constellations.push({ name, apps: S.wins.map((w) => w.app.id), focus: (S.focus.length ? S.focus : [S.wins[0]]).map((w) => w.app.id) });
      saveConstellations();
      toast("Costellazione salvata", `Di' «apri la costellazione ${name}» per riaprirla.`);
    });
  }

  function saveConstellations() {
    Bridge.call("kv.set", { key: "shell.constellations", value: S.constellations });
    renderConstellations();
  }

  function restoreConstellation(c) {
    const wins = c.apps.map((id) => S.wins.find((w) => w.app.id === id) || (S.apps.find((a) => a.id === id) && createWindow(S.apps.find((a) => a.id === id))));
    const focus = c.focus.map((id) => wins.find((w) => w && w.app.id === id)).filter(Boolean);
    if (!focus.length) return;
    S.focus = focus.slice(0, MAX_SPLIT);
    setMode("focus");
    setActive(S.focus[0]);
  }

  // ======================================================================
  // Notifiche, dialoghi, alimentazione
  // ======================================================================
  function toast(title, text) {
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = `<b>${esc(title || "Kosmora")}</b>${esc(text || "")}`;
    $("#toasts").appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 400); }, 5200);
  }

  let modalClose = null;
  function openModal(html, onClose) {
    const m = $("#modal");
    m.innerHTML = `<div class="dialog">${html}</div>`;
    m.hidden = false;
    modalClose = onClose || null;
    const first = m.querySelector("input, .btn.primary");
    first && setTimeout(() => first.focus(), 50);
    return m;
  }
  function closeModal(value) {
    const m = $("#modal");
    m.hidden = true;
    m.innerHTML = "";
    const cb = modalClose;
    modalClose = null;
    cb && cb(value);
  }
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });

  function prompt_(title, text, value, cb) {
    const m = openModal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><form><input value="${esc(value)}"><div class="row"><button type="button" class="btn" data-v="0">Annulla</button><button class="btn primary">Salva</button></div></form>`);
    const form = $("form", m);
    form.addEventListener("submit", (e) => { e.preventDefault(); const v = $("input", m).value.trim(); modalClose = null; closeModal(); cb(v); });
    $('[data-v="0"]', m).addEventListener("click", () => closeModal());
  }

  $("#st-power").innerHTML = Icons.power;
  $("#st-power").addEventListener("click", () => {
    const m = openModal(`<h2>Alimentazione</h2><div class="power-grid">
      <button class="btn" data-a="suspend">Sospendi</button><button class="btn" data-a="logout">Esci</button>
      <button class="btn" data-a="reboot">Riavvia</button><button class="btn danger" data-a="poweroff">Spegni</button></div>
      <div class="row"><button class="btn" data-a="">Annulla</button></div>`);
    m.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.a;
      closeModal();
      if (a) Bridge.call("system.power", { action: a }).catch((e) => toast("Errore", e.message));
    }));
  });

  // ======================================================================
  // Coda delle conferme: quante azioni degli agenti aspettano l'utente
  // ======================================================================
  S.queue = { pendingTotal: 0, agents: [] };
  function updateQueue(state) {
    if (!state) return;
    S.queue = state;
    const chip = $("#st-queue");
    chip.hidden = !state.pendingTotal;
    chip.innerHTML = `<span class="ic">${Icons.check}</span>${state.pendingTotal} da approvare`;
    document.querySelectorAll(".corona-app").forEach((b) => {
      const a = (state.agents || []).find((x) => x.id === b.dataset.app);
      let badge = b.querySelector(".badge");
      if (a && a.pending) {
        if (!badge) { badge = document.createElement("span"); badge.className = "badge"; b.appendChild(badge); }
        badge.textContent = a.pending;
      } else if (badge) badge.remove();
    });
  }
  $("#st-queue").addEventListener("click", () => {
    const a = (S.queue.agents || []).find((x) => x.pending) || { id: "posta" };
    openApp(a.id);
  });
  async function refreshQueue() {
    try { updateQueue(await Bridge.call("agents.state")); } catch (e) { /* assistente non pronto */ }
  }

  // ======================================================================
  // HUD: orologio e stato
  // ======================================================================
  function tickClock() {
    const d = new Date();
    $("#clock-time").textContent = d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
    $("#clock-date").textContent = d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  }

  async function refreshStatus() {
    try {
      const st = await Bridge.call("system.status");
      S.assistantOnline = !!st.assistant;
      $("#st-assistant").innerHTML = `<span class="dot ${st.assistant ? "on" : ""}"></span>KOSMORA`;
      $("#st-net").innerHTML = `<span class="ic">${Icons.wifi}</span>${st.network && st.network.connected ? esc(st.network.name || "Online") : "Offline"}`;
      $("#st-vol").innerHTML = `<span class="ic">${Icons.volume}</span>${st.volume == null ? "–" : st.volume + "%"}`;
      const bat = $("#st-bat");
      bat.hidden = !st.battery;
      if (st.battery) bat.innerHTML = `<span class="ic">${Icons.battery}</span>${st.battery.percent}%${st.battery.charging ? " ⚡" : ""}`;
    } catch (e) { /* host non pronto */ }
  }

  $("#st-vol").addEventListener("click", () => {
    const m = openModal(`<h2>Volume</h2><input type="range" min="0" max="150" step="5" id="vol-range" style="padding:0"><div class="row"><button class="btn primary" data-v="1">Fatto</button></div>`);
    const r = $("#vol-range", m);
    Bridge.call("system.status").then((st) => (r.value = st.volume || 50));
    r.addEventListener("input", () => Bridge.call("system.setVolume", { percent: +r.value }).then(refreshStatus));
    $("[data-v]", m).addEventListener("click", () => closeModal());
  });

  // ======================================================================
  // Installazione (solo in modalità live)
  // ======================================================================
  function startInstall() {
    Bridge.call("session.install").then(() => toast("Installazione", "Si apre l'installer di Kosmora…"))
      .catch((e) => toast("Installazione", e.message));
  }

  // ======================================================================
  // Primo avvio
  // ======================================================================
  let obCore = null;
  // Primo avvio: scelta dell'AI, chiave, intervista → utente.md, primi agenti, voce.
  function onboarding() {
    return new Promise((done) => {
      const ob = $("#onboarding");
      ob.hidden = false;
      obCore = obCore || new window.KosmoraCore($("#ob-core"));
      obCore.setHue(S.prefs.hue);
      const panel = $("#ob-panel");
      const st = { provider: null, providers: [], questions: [], answers: {}, qi: 0, whisper: "base", posta: true };
      const speak = (ms) => { obCore.setState("speaking"); setTimeout(() => obCore.setState("idle"), ms || 2200); };
      const steps = ["Benvenuto", "Intelligenza", "Accesso", "Conosciamoci", "Profilo", "Agenti", "Voce"];
      const dots = (i) => `<div class="ob-steps">${steps.map((s, k) => `<span class="${k < i ? "done" : k === i ? "now" : ""}" title="${s}"></span>`).join("")}</div>`;

      const welcome = () => {
        speak(2600);
        panel.innerHTML = `${dots(0)}<h1>Ciao. Sono Kosmora.</h1>
          <p>Sono il centro di questo sistema. Ti farò qualche domanda per conoscerti: così lavoro come piace a te.
          Prima di fare qualcosa per tuo conto, ti chiedo sempre conferma.${S.session.live ? "<br><br>Sei in modalità prova: le impostazioni si perdono allo spegnimento." : ""}</p>
          <div class="row"><button class="btn" id="ob-skip">Più tardi</button><button class="btn primary" id="ob-go">Iniziamo</button></div>`;
        $("#ob-go").onclick = chooseProvider;
        $("#ob-skip").onclick = finish;
      };

      const chooseProvider = async () => {
        if (!st.providers.length) st.providers = await Bridge.call("providers.list").catch(() => []);
        st.provider = st.provider || st.providers.find((p) => p.available) || null;
        panel.innerHTML = `${dots(1)}<h1>Quale intelligenza vuoi usare?</h1>
          <p>Kosmora funziona con diversi modelli di AI. Puoi cambiarla quando vuoi da Sistema.</p>
          <div class="ob-providers">${st.providers.map((p) => `<button class="ob-choice ${st.provider && p.id === st.provider.id ? "sel" : ""} ${p.available ? "" : "off"}" data-id="${p.id}" ${p.available ? "" : "disabled"}>
            <b>${esc(p.name)}</b><span>${esc(p.company)}${p.available ? "" : " · in arrivo"}</span></button>`).join("")}</div>
          <p class="ob-note" id="ob-note">${st.provider ? esc(st.provider.dataNote) : ""}</p>
          <div class="row"><button class="btn" id="ob-back">Indietro</button><button class="btn primary" id="ob-next" ${st.provider ? "" : "disabled"}>Continua</button></div>`;
        panel.querySelectorAll(".ob-choice:not(.off)").forEach((b) => (b.onclick = () => {
          st.provider = st.providers.find((p) => p.id === b.dataset.id);
          panel.querySelectorAll(".ob-choice").forEach((x) => x.classList.toggle("sel", x === b));
          $("#ob-note").textContent = st.provider.dataNote;
          $("#ob-next").disabled = false;
        }));
        $("#ob-back").onclick = welcome;
        $("#ob-next").onclick = () => (st.provider.needsKey ? askKey() : saveKeyless());
      };

      const saveKeyless = async () => {
        await Bridge.call("setup.saveKey", { key: "", provider: st.provider.id }).catch((e) => toast("Errore", e.message));
        interview();
      };

      const askKey = () => {
        panel.innerHTML = `${dots(2)}<h1>Collegami a ${esc(st.provider.name)}</h1>
          <p>Incolla la tua chiave API di ${esc(st.provider.company)}. Resta salvata solo su questo computer.
          ${st.provider.id === "anthropic" ? "La trovi su console.anthropic.com, nella sezione API Keys." : ""}<br>
          <small>Presto potrai usare Kosmora anche senza chiave, con i crediti di Kosmora Plus.</small></p>
          <form id="ob-form"><input id="ob-key" type="password" placeholder="Chiave API" autocomplete="off">
          <div class="err" id="ob-err"></div>
          <div class="row"><button type="button" class="btn" id="ob-back">Indietro</button><button class="btn primary">Continua</button></div></form>`;
        $("#ob-back").onclick = chooseProvider;
        $("#ob-key").focus();
        $("#ob-form").onsubmit = async (e) => {
          e.preventDefault();
          const key = $("#ob-key").value.trim();
          if (!key) return;
          obCore.setState("thinking");
          $("#ob-err").textContent = "Verifico la chiave…";
          try {
            const r = await Bridge.call("setup.saveKey", { key, provider: st.provider.id });
            if (r && r.warning) toast("Attenzione", r.warning);
            interview();
          } catch (err) {
            $("#ob-err").textContent = err.message;
          } finally { obCore.setState("idle"); }
        };
      };

      const interview = async () => {
        if (!st.questions.length) st.questions = await Bridge.call("profile.questions").catch(() => []);
        if (!st.questions.length) return agents();
        const q = st.questions[st.qi];
        speak(1400);
        panel.innerHTML = `${dots(3)}<div class="ob-count">Domanda ${st.qi + 1} di ${st.questions.length}</div>
          <h1 class="ob-q">${esc(q.q)}</h1>
          <form id="ob-form"><textarea id="ob-ans" rows="3" placeholder="${esc(q.hint)}">${esc(st.answers[q.id] || "")}</textarea>
          <div class="row"><button type="button" class="btn" id="ob-back">Indietro</button>
          <button type="button" class="btn" id="ob-skipq">Salta</button>
          <button class="btn primary">${st.qi === st.questions.length - 1 ? "Fine" : "Avanti"}</button></div>
          <button type="button" class="linkbtn" id="ob-skipall">Salta l'intervista</button></form>`;
        const ans = $("#ob-ans");
        ans.focus();
        ans.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#ob-form").requestSubmit(); } });
        const go = (delta) => {
          st.answers[q.id] = ans.value.trim();
          st.qi += delta;
          if (st.qi < 0) { st.qi = 0; return chooseProvider(); }
          if (st.qi >= st.questions.length) { st.qi = st.questions.length - 1; return review(); }
          interview();
        };
        $("#ob-form").onsubmit = (e) => { e.preventDefault(); go(1); };
        $("#ob-back").onclick = () => go(-1);
        $("#ob-skipq").onclick = () => { ans.value = ""; go(1); };
        $("#ob-skipall").onclick = () => review();
      };

      const review = async () => {
        const md = await Bridge.call("profile.build", { answers: st.answers }).catch(() => "");
        panel.innerHTML = `${dots(4)}<h1>Ecco come ti ho capito</h1>
          <p>Questo è il tuo profilo: lo uso per lavorare come piace a te. È un semplice file di testo (utente.md) che resta sul tuo computer: correggilo come vuoi, ora o in seguito da Sistema.</p>
          <textarea id="ob-md" class="ob-md" spellcheck="false">${esc(md)}</textarea>
          <div class="row"><button class="btn" id="ob-back">Indietro</button><button class="btn primary" id="ob-save">Va bene così</button></div>`;
        $("#ob-back").onclick = interview;
        $("#ob-save").onclick = async () => {
          try { await Bridge.call("profile.save", { text: $("#ob-md").value }); agents(); }
          catch (e) { toast("Profilo", e.message); }
        };
      };

      const agents = () => {
        speak(2000);
        panel.innerHTML = `${dots(5)}<h1>Posso lavorare per te</h1>
          <p>Gli agenti fanno un compito al posto tuo e ti consegnano il risultato da approvare. Puoi guardarli lavorare e fermarli in ogni momento.</p>
          <div class="ob-agents"><button class="ob-agent ${st.posta ? "sel" : ""}" id="ob-posta"><span class="ic">${Icons.posta}</span>
          <span><b>Posta</b>Smista le email, ti dice cosa è importante e prepara le risposte. Non invia nulla senza il tuo sì.</span>
          <span class="tick">${Icons.check}</span></button></div>
          <p class="ob-note">Altri agenti (Agenda, Documenti) arriveranno con i prossimi aggiornamenti e dalla galleria.</p>
          <div class="row"><button class="btn" id="ob-back">Indietro</button><button class="btn primary" id="ob-next">Continua</button></div>`;
        $("#ob-posta").onclick = () => { st.posta = !st.posta; $("#ob-posta").classList.toggle("sel", st.posta); };
        $("#ob-back").onclick = review;
        $("#ob-next").onclick = voice;
      };

      const voice = () => {
        const opts = [["tiny", "Rapido", "PC datati"], ["base", "Bilanciato", "consigliato"], ["small", "Preciso", "PC recenti"]];
        panel.innerHTML = `${dots(6)}<h1>Come mi ascolti</h1>
          <p>Il riconoscimento della voce avviene su questo computer: l'audio non lascia mai la macchina.</p>
          <div class="ob-choices">${opts.map(([id, t, d]) => `<button class="ob-choice ${id === st.whisper ? "sel" : ""}" data-id="${id}"><b>${t}</b><span>${d}</span></button>`).join("")}</div>
          <div class="ob-progress" id="ob-prog"></div>
          <div class="row"><button class="btn" id="ob-later">Solo testo per ora</button><button class="btn primary" id="ob-dl">Scarica e attiva</button></div>`;
        panel.querySelectorAll(".ob-choice").forEach((b) => (b.onclick = () => {
          st.whisper = b.dataset.id;
          panel.querySelectorAll(".ob-choice").forEach((x) => x.classList.toggle("sel", x === b));
        }));
        $("#ob-later").onclick = ready;
        $("#ob-dl").onclick = async () => {
          $("#ob-dl").disabled = true;
          obCore.setState("thinking");
          try {
            await Bridge.call("config.set", { values: { whisper_model: st.whisper } });
            await Bridge.call("setup.downloadModels");
            ready();
          } catch (err) {
            $("#ob-prog").textContent = "Download non riuscito: " + err.message + " — riproverò al prossimo avvio.";
            $("#ob-dl").disabled = false;
            $("#ob-dl").textContent = "Riprova";
            obCore.setState("error");
          }
        };
      };

      const ready = () => {
        speak(3000);
        const nome = (st.answers.name || "").split(/[ ,]/)[0];
        panel.innerHTML = `<h1>Pronta${nome ? ", " + esc(nome) : ""}.</h1>
          <p>Di' <b>«ehi Kosmora»</b>, tocca il nucleo o premi <b>Ctrl+Spazio</b> per parlarmi.<br>
          Le app aperte orbitano attorno a me: toccane una per portarla al centro, trascinala su un'altra per affiancarle.
          ${st.posta ? "<br>Ora apro Posta per collegare la tua casella." : ""}</p>
          <div class="row"><button class="btn primary" id="ob-end">Entra</button></div>`;
        $("#ob-end").onclick = finish;
      };

      const finish = async () => {
        try { await Bridge.call("setup.finish"); } catch (e) { /* ok */ }
        ob.hidden = true;
        done();
        if (st.posta && st.provider) setTimeout(() => openApp("posta"), 900);
      };

      Bridge.on("setup", (ev) => { const p = $("#ob-prog"); if (p) p.textContent = ev.text; });
      welcome();
    });
  }

  // ======================================================================
  // Eventi dal sistema e dall'assistente
  // ======================================================================
  Bridge.on("state", (e) => setAssistantState(e.state));
  Bridge.on("transcript", (e) => setCaption(e.text, ""));
  Bridge.on("reply", (e) => setCaption($("#caption-user").textContent.replace(/^«|»$/g, ""), e.text));
  Bridge.on("open_app", (e) => {
    const app = findApp(e.query || e.app || "");
    if (app) openApp(app, e.args);
    else if (e.query && norm(e.query).startsWith("costellazione")) runCommand("apri " + e.query);
  });
  // Le conferme ("confirm") NON arrivano alla shell: le disegna lo strato di sistema (ui/system).
  Bridge.on("notify", (e) => toast(e.title, e.body));
  Bridge.on("assistant", (e) => { S.assistantOnline = !!e.connected; refreshStatus(); refreshQueue(); });
  Bridge.on("key", (e) => handleKey({ ...e, preventDefault() {} }));
  const forwardAgents = (e) => appHost.broadcast(S.wins, e, "agents");
  Bridge.on("agents", (e) => { forwardAgents(e); updateQueue(e.state); });
  Bridge.on("agent_log", forwardAgents);
  Bridge.on("browser", (e) => {
    const w = S.wins.find((x) => x.id === e.win);
    if (w) postToApp(w, e);
  });

  function applyPrefs(p) {
    S.prefs = { hue: 190, reduceMotion: false, ...p };
    document.documentElement.style.setProperty("--hue", S.prefs.hue);
    core.setHue(S.prefs.hue);
    core.reduceMotion = S.prefs.reduceMotion;
    body.classList.toggle("reduce-motion", !!S.prefs.reduceMotion);
    S.wins.forEach((w) => postToApp(w, { type: "prefs", ...S.prefs }));
  }

  // ======================================================================
  // Avvio
  // ======================================================================
  window.addEventListener("resize", () => { resizeSpace(); layoutCorona(); });

  async function boot() {
    resizeSpace();
    tickClock();
    setInterval(tickClock, 1000);
    requestAnimationFrame(frame);

    try { S.session = await Bridge.call("session.info"); } catch (e) { S.session = { live: false }; }
    applyPrefs((await Bridge.call("kv.get", { key: "shell.prefs" }).catch(() => null)) || {});
    S.constellations = (await Bridge.call("kv.get", { key: "shell.constellations" }).catch(() => null)) || [];
    S.apps = await Bridge.call("apps.list");
    renderCorona();
    renderConstellations();

    if (S.session.live && !S.session.demo) {
      const chip = $("#install-chip");
      chip.hidden = false;
      chip.innerHTML = `<span class="ic">${Icons.installa}</span>Installa Kosmora`;
      chip.onclick = startInstall;
    }

    refreshStatus();
    setInterval(refreshStatus, 15000);
    refreshQueue();
    setInterval(refreshQueue, 30000);

    const setup = await Bridge.call("setup.status").catch(() => ({ configured: true }));
    if (!setup.configured) await onboarding();

    if (S.session.demo && setup.configured) {
      setTimeout(() => {
        setAssistantState("speaking");
        setCaption("", "Benvenuto. Questa è la demo di Kosmora Shell: tocca un'app nella corona sopra di me, oppure scrivimi qui sotto.");
        setTimeout(() => setAssistantState("idle"), 4200);
      }, 900);
    }
  }

  window.KosmoraShell = { openApp, runCommand, setMode, state: S };
  boot();
})();
