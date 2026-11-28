/* Shell "Terminale" — rispetta il contratto della shell con una forma tutta testuale:
 *   presenza  → la riga di stato in alto (colore e "respiro" dalla firma di Kosmora)
 *   input     → il prompt in basso, Ctrl+Spazio per parlare
 *   coda      → [N da approvare] nella riga di stato
 * Le app sono schede (Alt+1…9), la console è la scheda 0. */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const Bridge = window.KosmoraBridge;
  const Sig = window.KosmoraSignature;
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

  const S = { apps: [], tabs: [], active: null, state: "idle", hue: 190, queue: { pendingTotal: 0, agents: [] }, next: 1, online: false };

  // ------------------------------------------------------------ console
  function line(kind, text, typed) {
    const el = document.createElement("div");
    el.className = "l " + kind;
    $("#console").appendChild(el);
    if (!typed) el.textContent = text;
    else {
      let i = 0;
      const t = setInterval(() => { i += 3; el.textContent = text.slice(0, i); scroll(); if (i >= text.length) clearInterval(t); }, 16);
    }
    scroll();
  }
  const scroll = () => { const c = $("#console"); c.scrollTop = c.scrollHeight; };

  // ------------------------------------------------------------ presenza (firma di Kosmora)
  function setState(st) {
    S.state = Sig.states[st] ? st : "idle";
    $("#state").textContent = Sig.states[S.state].label;
  }
  function animate(now) {
    const t = now / 1000;
    const k = S.state === "idle" ? Sig.breathAt(t) : 0.5 + 0.5 * Math.abs(Math.sin(t * Math.PI * (S.state === "thinking" ? 3 : 2)));
    $("#dot").style.color = Sig.color(S.state, S.hue, 0.35 + 0.65 * k);
    $("#presence").style.color = Sig.color(S.state, S.hue, 1);
    requestAnimationFrame(animate);
  }

  // ------------------------------------------------------------ schede (app)
  function findApp(q) {
    q = norm(q).replace(/^(l'|la |il |lo |app )/, "");
    return S.apps.find((a) => [a.id, a.name, ...(a.keywords || [])].map(norm).includes(q)) ||
      S.apps.find((a) => [a.id, a.name, ...(a.keywords || [])].map(norm).some((n) => n.startsWith(q)));
  }

  function openApp(app, args) {
    if (typeof app === "string") app = S.apps.find((a) => a.id === app) || findApp(app);
    if (!app) return null;
    let tab = S.tabs.find((t) => t.app.id === app.id);
    if (tab) { if (args) host.post(tab, { type: "args", args }); return activate(tab); }
    const id = "t" + S.next++;
    const pane = document.createElement("section");
    pane.className = "pane";
    pane.innerHTML = `<iframe sandbox="allow-scripts allow-forms" title="${app.name}"></iframe><img class="snap" hidden alt="">`;
    const iframe = pane.querySelector("iframe");
    const hash = new URLSearchParams({ win: id, app: app.id });
    if (args) hash.set("args", JSON.stringify(args));
    iframe.src = `${Bridge.base}apps/${app.id}/index.html#${hash}`;
    $("#panes").appendChild(pane);
    tab = { id, app, iframe, pane, title: "", native: { opened: false, key: "", visible: false } };
    S.tabs.push(tab);
    line("sys", `${app.name} aperta nella scheda ${S.tabs.length}`);
    return activate(tab);
  }

  function activate(tab) {
    S.active = tab;
    document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("active", tab ? p === tab.pane : p.id === "console"));
    renderTabs();
    if (tab) setTimeout(() => tab.iframe.focus(), 50); else $("#cmd").focus();
    return tab;
  }

  function closeTab(tab) {
    if (!tab) return;
    if (tab.native.opened) Bridge.call("browser.close", { win: tab.id }).catch(() => {});
    tab.pane.remove();
    S.tabs = S.tabs.filter((t) => t !== tab);
    line("sys", `${tab.app.name} chiusa`);
    activate(null);
  }

  function renderTabs() {
    const tabs = [`<button class="tab ${S.active ? "" : "active"}" data-i="0"><b>0</b>console</button>`]
      .concat(S.tabs.map((t, i) => `<button class="tab ${t === S.active ? "active" : ""}" data-i="${i + 1}"><b>${i + 1}</b>${t.app.name.toLowerCase()}${t.title ? " · " + t.title : ""}</button>`));
    $("#tabs").innerHTML = tabs.join("");
  }
  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest(".tab");
    if (b) activate(+b.dataset.i ? S.tabs[+b.dataset.i - 1] : null);
  });

  const host = window.KosmoraAppHost({
    findWin: (source) => S.tabs.find((t) => t.iframe.contentWindow === source),
    onTitle: (t, title) => { t.title = title; renderTabs(); },
    onClose: closeTab,
    onOpen: (app, args) => openApp(app, args),
    getPrefs: () => ({ hue: S.hue, reduceMotion: false }),
    setPrefs: (p) => {
      if (p.hue != null) applyHue(+p.hue);
      const prefs = { hue: S.hue, reduceMotion: !!p.reduceMotion };
      Bridge.call("kv.set", { key: "shell.prefs", value: prefs });
      host.broadcast(S.tabs, { type: "prefs", ...prefs });
      return prefs;
    },
  });

  function applyHue(h) {
    S.hue = h;
    document.documentElement.style.setProperty("--hue", h);
  }

  // pagina web nativa (Orizzonte) sopra la scheda attiva
  function placeBrowsers() {
    if (Bridge.native) {
      S.tabs.forEach((t) => {
        if (!t.native.opened || !t.viewport) return;
        const visible = t === S.active;
        const r = t.iframe.getBoundingClientRect();
        const rect = { x: Math.round(r.left + t.viewport.x), y: Math.round(r.top + t.viewport.y), w: Math.round(t.viewport.w), h: Math.round(t.viewport.h) };
        const key = visible ? `${rect.x},${rect.y},${rect.w},${rect.h}` : "hidden";
        if (key === t.native.key) return;
        t.native.key = key;
        Bridge.call("browser.place", visible ? { win: t.id, visible: true, ...rect } : { win: t.id, visible: false });
      });
    }
    requestAnimationFrame(placeBrowsers);
  }

  // ------------------------------------------------------------ coda delle conferme
  function updateQueue(st) {
    if (!st) return;
    S.queue = st;
    const q = $("#queue");
    q.hidden = !st.pendingTotal;
    q.textContent = `[${st.pendingTotal} da approvare]`;
  }
  $("#queue").onclick = () => openApp(((S.queue.agents || []).find((a) => a.pending) || { id: "posta" }).id);

  // ------------------------------------------------------------ comandi
  const HELP = [
    "apri <app>        apre un'app in una nuova scheda (es. apri posta)",
    "Alt+0…9           passa alla console o a una scheda",
    "Ctrl+Spazio       parla con Kosmora",
    ":chiudi           chiude la scheda attiva",
    ":app              elenca le app",
    ":shell <nome>     cambia shell (es. :shell orbita)",
    "qualsiasi altro testo viene chiesto a Kosmora",
  ];

  let lastTyped = "";
  async function run(text) {
    if (!text) return;
    line("you", text);
    lastTyped = text;
    const [cmd, ...rest] = text.trim().split(/\s+/);
    const arg = rest.join(" ");
    if (cmd === ":aiuto" || cmd === ":help") return HELP.forEach((h) => line("sys", h));
    if (cmd === ":app") return S.apps.forEach((a) => line("sys", `${a.id.padEnd(12)} ${a.description || ""}`));
    if (cmd === ":chiudi" || cmd === ":q") return closeTab(S.active);
    if (cmd === ":shell") {
      const shells = await Bridge.call("shells.list").catch(() => []);
      const sh = shells.find((s) => norm(s.id) === norm(arg) || norm(s.name) === norm(arg));
      if (!sh) return line("sys", "shell disponibili: " + shells.map((s) => s.id).join(", "));
      line("sys", `passo alla shell ${sh.name}…`);
      return Bridge.call("shells.select", { id: sh.id });
    }
    const open = text.match(/^(apri|avvia|lancia|mostra)\s+(.+)$/i);
    const app = findApp(open ? open[2] : text);
    if (app && (open || text.split(/\s+/).length <= 2)) return openApp(app);
    if (Bridge.native && !S.online) return line("err", "Kosmora non è attiva. Configurala da: apri sistema");
    Bridge.call("assistant.ask", { text }).catch((e) => line("err", e.message));
  }

  $("#prompt").addEventListener("submit", (e) => { e.preventDefault(); const v = $("#cmd").value; $("#cmd").value = ""; run(v); });

  function listen() {
    if (Bridge.native && !S.online) return line("err", "Kosmora non è attiva.");
    Bridge.call("assistant.listen").catch((e) => line("err", e.message));
  }
  $("#presence").onclick = listen;

  function handleKey(e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === " " || e.key === "Spacebar")) { listen(); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key === "k") { activate(null); return true; }
    if (e.altKey && /^[0-9]$/.test(e.key)) { const i = +e.key; activate(i ? S.tabs[i - 1] || S.active : null); return true; }
    if (e.key === "Escape" || e.key === "Super") { activate(null); return true; }
    return false;
  }
  document.addEventListener("keydown", (e) => { if (handleKey(e)) e.preventDefault(); });

  // ------------------------------------------------------------ eventi dal sistema
  Bridge.on("state", (e) => setState(e.state));
  Bridge.on("transcript", (e) => { if (e.text !== lastTyped) line("you", e.text); lastTyped = ""; });
  Bridge.on("reply", (e) => line("kosmora", e.text, true));
  Bridge.on("notify", (e) => line("sys", `${e.title}: ${e.body || ""}`));
  Bridge.on("open_app", (e) => openApp(e.query || e.app || "", e.args) || line("sys", `app non trovata: ${e.query}`));
  Bridge.on("agents", (e) => { updateQueue(e.state); host.broadcast(S.tabs, e, "agents"); });
  Bridge.on("agent_log", (e) => host.broadcast(S.tabs, e, "agents"));
  Bridge.on("browser", (e) => { const t = S.tabs.find((x) => x.id === e.win); if (t) host.post(t, e); });
  Bridge.on("assistant", (e) => { S.online = !!e.connected; line("sys", e.connected ? "Kosmora è collegata" : "Kosmora si è scollegata"); });
  Bridge.on("key", (e) => handleKey({ ...e, preventDefault() {} }));

  // ------------------------------------------------------------ avvio
  setInterval(() => ($("#clock").textContent = new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })), 1000);

  (async function boot() {
    const prefs = (await Bridge.call("kv.get", { key: "shell.prefs" }).catch(() => null)) || {};
    applyHue(prefs.hue || 190);
    S.apps = await Bridge.call("apps.list").catch(() => []);
    const st = await Bridge.call("system.status").catch(() => ({}));
    S.online = !!st.assistant;
    renderTabs();
    requestAnimationFrame(animate);
    requestAnimationFrame(placeBrowsers);
    line("sys", "Kosmora · shell Terminale · scrivi :aiuto per i comandi");
    const setup = await Bridge.call("setup.status").catch(() => ({ configured: true }));
    if (!setup.configured) line("sys", "Kosmora non è ancora configurata: :shell orbita per il primo avvio guidato.");
    updateQueue(await Bridge.call("agents.state").catch(() => null));
    setInterval(async () => updateQueue(await Bridge.call("agents.state").catch(() => null)), 30000);
    $("#cmd").focus();
  })();
})();
