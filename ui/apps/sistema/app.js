/* Sistema — impostazioni di Kosmora e del computer */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const I = window.KosmoraIcons;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const SECTIONS = [
    ["kosmora", "Kosmora", "mic"],
    ["profilo", "Il mio profilo", "note"],
    ["aspetto", "Aspetto", "sistema"],
    ["suono", "Suono", "volume"],
    ["info", "Informazioni", "file"],
    ["energia", "Alimentazione", "power"],
  ];
  const HUES = [[190, "Ghiaccio"], [160, "Aurora"], [265, "Nebulosa"], [32, "Sole"], [330, "Quasar"], [215, "Abisso"]];
  const MODELS = [["claude-haiku-5-5", "Haiku — rapidissimo (consigliato per la voce)"], ["claude-sonnet-5-5", "Sonnet — più capace"], ["claude-opus-5-5", "Opus — il più potente, più lento"]];
  const WHISPER = [["tiny", "Rapido"], ["base", "Bilanciato"], ["small", "Preciso"]];

  let section = "kosmora";

  $("#nav").innerHTML = '<div class="section-title">Impostazioni</div>' + SECTIONS.map(([id, n, ic]) =>
    `<button class="side-item" data-id="${id}"><span class="ic">${I[ic]}</span>${n}</button>`).join("");
  $("#nav").addEventListener("click", (e) => { const b = e.target.closest(".side-item"); if (b) show(b.dataset.id); });

  function flash(text) {
    const t = document.createElement("div");
    t.className = "toast-inline"; t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  function show(id) {
    section = id;
    document.querySelectorAll(".side-item").forEach((b) => b.classList.toggle("sel", b.dataset.id === id));
    kosmora.app.setTitle(SECTIONS.find((s) => s[0] === id)[1]);
    ({ kosmora: showKosmora, profilo: showProfilo, aspetto: showAspetto, suono: showSuono, info: showInfo, energia: showEnergia })[id]();
  }

  // ------------------------------------------------------------ Kosmora
  async function showKosmora() {
    const [cfg, st, provs] = await Promise.all([kosmora.config.get(), kosmora.system.status(), kosmora.providers.list()]);
    const provOpts = provs.map((p) => `<option value="${p.id}" ${p.id === cfg.provider ? "selected" : ""} ${p.available ? "" : "disabled"}>${esc(p.name)} (${esc(p.company)})${p.available ? "" : " — in arrivo"}</option>`).join("");
    const cur = provs.find((p) => p.id === cfg.provider) || provs[0];
    const opt = (list, v) => list.map(([k, n]) => `<option value="${k}" ${k === v ? "selected" : ""}>${n}</option>`).join("");
    $("#main").innerHTML = `<h2>Kosmora</h2><div class="hint"><span class="dot ${st.assistant ? "on" : ""}"></span>${st.assistant ? "L'assistente è attivo" : "L'assistente non è attivo"}</div>
      <div class="card">
        <div class="line"><div class="lbl"><b>Intelligenza</b><span id="pnote">${esc(cur ? cur.dataNote : "")}</span></div><select id="provider">${provOpts}</select></div>
        <div class="line"><div class="lbl"><b>Chiave API</b><span>${cfg.api_key_set ? "Impostata. Inseriscine una nuova per sostituirla." : "Non impostata."}</span></div><input type="password" id="key" placeholder="sk-ant-…"></div>
        <div class="line"><div class="lbl"><b>Modello</b><span>Il "cervello" che usa Kosmora</span></div>${cfg.provider === "anthropic" ? `<select id="model">${opt(MODELS, cfg.model)}</select>` : `<input type="text" id="model" value="${esc(cfg.model)}">`}</div>
        <div class="line"><div class="lbl"><b>Parole di attivazione</b><span>Separate da virgola</span></div><input type="text" id="wake" value="${esc((cfg.wake_words || []).join(", "))}"></div>
        <div class="line"><div class="lbl"><b>Riconoscimento vocale</b><span>Gira sul computer, offline</span></div><select id="whisper">${opt(WHISPER, cfg.whisper_model)}</select></div>
        <div class="line"><div class="lbl"><b>Ricerca sul web</b><span>Kosmora può cercare informazioni aggiornate</span></div><label class="toggle"><input type="checkbox" id="web" ${cfg.web_search ? "checked" : ""}><span></span></label></div>
      </div>
      <div class="card">
        <h3>La voce di Kosmora</h3><p>Calma e misurata. Abbassa il tono e rallenta per una voce più grave e solenne.</p>
        <div class="line"><div class="lbl"><b>Tono</b></div><input type="range" id="pitch" min="0.75" max="1.1" step="0.01" value="${cfg.voice_pitch ?? 0.9}"><span class="val" id="pitch-v"></span></div>
        <div class="line"><div class="lbl"><b>Velocità</b></div><input type="range" id="speed" min="0.7" max="1.2" step="0.01" value="${cfg.voice_speed ?? 0.9}"><span class="val" id="speed-v"></span></div>
      </div>
      <div class="row"><button class="btn primary" id="save">Salva e riavvia Kosmora</button></div>`;
    const upd = () => { $("#pitch-v").textContent = (+$("#pitch").value).toFixed(2); $("#speed-v").textContent = (+$("#speed").value).toFixed(2); };
    $("#pitch").oninput = upd; $("#speed").oninput = upd; upd();
    $("#provider").onchange = () => { const p = provs.find((x) => x.id === $("#provider").value); $("#pnote").textContent = p ? p.dataNote : ""; };
    $("#save").onclick = async () => {
      const values = {
        provider: $("#provider").value,
        model: $("#provider").value === cfg.provider ? $("#model").value : (provs.find((p) => p.id === $("#provider").value) || {}).defaultModel,
        wake_words: $("#wake").value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
        whisper_model: $("#whisper").value,
        web_search: $("#web").checked,
        voice_pitch: +$("#pitch").value,
        voice_speed: +$("#speed").value,
      };
      const key = $("#key").value.trim();
      if (key) values.api_key = key;
      try { await kosmora.config.set(values); flash("Salvato. Kosmora si sta riavviando."); setTimeout(showKosmora, 2500); }
      catch (e) { flash(e.message); }
    };
  }

  // ------------------------------------------------------------ Profilo (utente.md)
  async function showProfilo() {
    const text = await kosmora.profile.get();
    $("#main").innerHTML = `<h2>Il mio profilo</h2><div class="hint">Quello che Kosmora sa di te. Resta su questo computer; Kosmora può solo proporti aggiunte.</div>
      <div class="card"><textarea id="md" spellcheck="false" style="width:100%;height:46vh;padding:14px;font:13px/1.6 var(--mono);resize:vertical">${esc(text)}</textarea></div>
      <div class="row"><button class="btn primary" id="save-md">Salva il profilo</button></div>`;
    $("#save-md").onclick = async () => {
      try { await kosmora.profile.save($("#md").value); flash("Profilo salvato"); } catch (e) { flash(e.message); }
    };
  }

  // ------------------------------------------------------------ Aspetto
  async function showAspetto() {
    const [prefs, shells] = await Promise.all([kosmora.shell.getPrefs(), kosmora.shells.list().catch(() => [])]);
    $("#main").innerHTML = `<h2>Aspetto</h2><div class="hint">La shell, il colore e il movimento.</div>
      <div class="card"><h3>Shell</h3><p>La shell è il modo in cui vedi e usi Kosmora. Ognuna mostra dove si trova Kosmora, come parlarle e cosa aspetta la tua approvazione; le conferme restano sempre quelle del sistema.</p>
        ${shells.map((sh) => `<div class="line"><div class="lbl"><b>${esc(sh.name)}</b><span>${esc(sh.description || "")} · di ${esc(sh.author || "?")}</span></div><button class="btn" data-shell="${esc(sh.id)}">Usa questa</button></div>`).join("")}
      </div>
      <div class="card">
        <div class="line"><div class="lbl"><b>Colore</b></div><div class="swatches">${HUES.map(([h, n]) =>
          `<button class="sw ${h === prefs.hue ? "sel" : ""}" data-h="${h}" title="${n}" style="background:hsl(${h} 100% 66%);box-shadow:0 0 14px hsl(${h} 100% 60% / .5)"></button>`).join("")}</div></div>
        <div class="line"><div class="lbl"><b>Tinta personalizzata</b></div><input type="range" id="hue" min="0" max="359" value="${prefs.hue}"><span class="val" id="hue-v">${prefs.hue}</span></div>
        <div class="line"><div class="lbl"><b>Riduci il movimento</b><span>Ferma le orbite e accorcia le animazioni</span></div><label class="toggle"><input type="checkbox" id="rm" ${prefs.reduceMotion ? "checked" : ""}><span></span></label></div>
      </div>`;
    const setHue = (h) => { kosmora.shell.setPrefs({ hue: +h }); $("#hue").value = h; $("#hue-v").textContent = h; document.querySelectorAll(".sw").forEach((s) => s.classList.toggle("sel", +s.dataset.h === +h)); };
    document.querySelectorAll(".sw").forEach((s) => (s.onclick = () => setHue(s.dataset.h)));
    $("#hue").oninput = () => setHue($("#hue").value);
    $("#rm").onchange = () => kosmora.shell.setPrefs({ reduceMotion: $("#rm").checked });
    document.querySelectorAll("[data-shell]").forEach((b) => (b.onclick = async () => {
      try { await kosmora.shells.select(b.dataset.shell); flash("Cambio shell…"); } catch (e) { flash(e.message); }
    }));
  }

  // ------------------------------------------------------------ Suono
  async function showSuono() {
    const st = await kosmora.system.status();
    $("#main").innerHTML = `<h2>Suono</h2><div class="hint">Uscita audio predefinita.</div>
      <div class="card"><div class="line"><div class="lbl"><b>Volume</b></div><input type="range" id="vol" min="0" max="150" step="5" value="${st.volume ?? 50}"><span class="val" id="vol-v">${st.volume ?? "–"}%</span></div></div>`;
    $("#vol").oninput = () => { $("#vol-v").textContent = $("#vol").value + "%"; kosmora.system.setVolume(+$("#vol").value); };
  }

  // ------------------------------------------------------------ Informazioni
  async function showInfo() {
    const info = await kosmora.system.info();
    $("#main").innerHTML = `<h2>Informazioni</h2><div class="hint">Questo computer.</div>
      <div class="card"><dl class="kv">${Object.entries(info).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>`;
  }

  // ------------------------------------------------------------ Alimentazione
  function showEnergia() {
    $("#main").innerHTML = `<h2>Alimentazione</h2><div class="hint">Ti verrà chiesta una conferma.</div>
      <div class="pgrid"><button class="btn" data-a="suspend">Sospendi</button><button class="btn" data-a="logout">Esci</button>
      <button class="btn" data-a="reboot">Riavvia</button><button class="btn danger" data-a="poweroff">Spegni</button></div>`;
    document.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => kosmora.system.power(b.dataset.a).catch((e) => flash(e.message))));
  }

  kosmora.on("args", (e) => e.args && e.args.section && show(e.args.section));
  show(kosmora.args && kosmora.args.section ? kosmora.args.section : section);
})();
