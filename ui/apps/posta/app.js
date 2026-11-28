/* Posta — superficie dell'agente Posta: briefing, risposte da approvare, registro. */
(function () {
  "use strict";
  const $ = (s, el) => (el || document).querySelector(s);
  const I = window.KosmoraIcons;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CATS = [["importante", "Importanti"], ["da_rispondere", "Da rispondere"], ["newsletter", "Newsletter e promozioni"], ["altro", "Altro"]];
  const STATUS = { running: "Al lavoro…", idle: "Pronto", error: "Errore", setup: "Da configurare" };

  let data = null;
  let forceSetup = false;

  $("#glyph").innerHTML = I.posta;
  $("#settings").innerHTML = I.gear;

  function flash(text) {
    const t = document.createElement("div");
    t.className = "toast-inline"; t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  const when = (t) => (t ? new Date(t * 1000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) : "mai");
  const name = (from) => (String(from).match(/^"?([^"<]+?)"?\s*</) || [null, from])[1];

  async function load() {
    try {
      data = await kosmora.agents.surface("posta");
      render();
    } catch (e) {
      $("#sub").textContent = "Kosmora non è attiva: l'agente Posta lavora quando l'assistente è acceso.";
      $("#main").innerHTML = `<div class="empty"><div><div class="ic">${I.posta}</div>${esc(e.message)}</div></div>`;
    }
  }

  function render() {
    const st = data.status;
    $("#sub").innerHTML = `<span class="status-dot ${st}"></span>${STATUS[st] || st} · ${esc(data.summary || "nessun controllo ancora")} · ultimo controllo ${when(data.lastRun)}`;
    $("#run").disabled = st === "running" || st === "setup";
    kosmora.app.setTitle(data.pending.length ? `${data.pending.length} da approvare` : "");
    if (st === "setup" || forceSetup) return renderSetup();

    const groups = CATS.map(([id, label]) => {
      const items = data.items.filter((m) => m.category === id);
      if (!items.length) return "";
      return `<div class="group"><h3>${label} · ${items.length}</h3>${items.map((m) => `
        <div class="mail"><div class="f">${esc(name(m.from))}</div><div class="s">${esc(m.subject || "(senza oggetto)")}</div>
        ${m.summary ? `<div class="m">${esc(m.summary)}</div>` : ""}</div>`).join("")}</div>`;
    }).join("");

    $("#main").innerHTML = `<div class="body">
      <div class="col"><h2>Da approvare</h2>${data.pending.length ? data.pending.map(actionCard).join("") :
        `<div class="hint">Nessuna azione in attesa. Quando l'agente prepara una risposta, la trovi qui: parte solo se la approvi.</div>`}</div>
      <div class="col"><h2>Il punto della situazione</h2>${groups || '<div class="hint">Nessuna email nuova da mostrare.</div>'}
        <details><summary class="hint" style="cursor:pointer">Guarda cosa ha fatto l'agente</summary>
        <div class="log" id="log">${logHtml()}</div></details></div></div>`;

    $("#main").querySelectorAll("[data-approve]").forEach((b) => (b.onclick = () => approve(b.dataset.approve)));
    $("#main").querySelectorAll("[data-discard]").forEach((b) => (b.onclick = () => discard(b.dataset.discard)));
  }

  function actionCard(a) {
    if (a.kind === "reply") {
      return `<div class="act" data-id="${esc(a.id)}"><div class="t">${esc(a.title)}</div>
        <div class="d">A: <span class="to">${esc(a.payload.to)}</span> · ${esc(a.payload.subject)}</div>
        <textarea data-body="${esc(a.id)}">${esc(a.payload.body)}</textarea>
        ${a.payload.original ? `<details><summary>Email originale</summary><pre>${esc(a.payload.original)}</pre></details>` : ""}
        <div class="row"><button class="btn" data-discard="${esc(a.id)}">Scarta</button>
        <button class="btn primary" data-approve="${esc(a.id)}">Approva e invia</button></div></div>`;
    }
    return `<div class="act" data-id="${esc(a.id)}"><div class="t">${esc(a.title)}</div><div class="d">${esc(a.detail)}</div>
      <div class="row"><button class="btn" data-discard="${esc(a.id)}">Scarta</button>
      <button class="btn primary" data-approve="${esc(a.id)}">Approva</button></div></div>`;
  }

  function logHtml() {
    return (data.log || []).slice(-30).reverse().map(([t, text]) =>
      `<div><span>${new Date(t * 1000).toLocaleTimeString("it-IT")}</span>${esc(text)}</div>`).join("") || "Ancora nessuna attività.";
  }

  async function approve(id) {
    const ta = document.querySelector(`[data-body="${id}"]`);
    const card = document.querySelector(`.act[data-id="${id}"]`);
    card && card.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      const r = await kosmora.agents.approve(id, ta ? { body: ta.value } : {});
      flash(r.result || "Fatto");
    } catch (e) { flash(e.message); }
    load();
  }

  async function discard(id) {
    try { await kosmora.agents.discard(id); } catch (e) { flash(e.message); }
    load();
  }

  function renderSetup() {
    const s = data.settings || {};
    $("#main").innerHTML = `<div class="setup">
      <h2 style="font-weight:300;margin:0 0 6px">Collega la tua casella</h2>
      <p class="hint">L'agente legge le email non lette, le smista e prepara le risposte. <b>Non invia nulla senza la tua approvazione.</b></p>
      <form id="cfg" autocomplete="off">
        <div class="field"><label>Indirizzo email</label><input id="addr" value="${esc(s.address)}" placeholder="nome@gmail.com"></div>
        <div class="field"><label>Password per le app ${s.password_set ? "(già salvata: lascia vuoto per non cambiarla)" : ""}</label><input id="pw" type="password" placeholder="••••••••"></div>
        <p class="adv">Per Gmail e Outlook serve una "password per le app", da creare nelle impostazioni di sicurezza del tuo account. Resta salvata solo su questo computer.</p>
        <details class="adv"><summary style="cursor:pointer">Server (di solito non serve toccarli)</summary>
          <div class="field" style="margin-top:10px"><label>Server IMAP</label><input id="imap" value="${esc(s.imap_host)}" placeholder="automatico"></div>
          <div class="field"><label>Server SMTP</label><input id="smtp" value="${esc(s.smtp_host)}" placeholder="automatico"></div>
          <div class="field"><label>Giorni da controllare</label><input id="days" value="${esc(s.days || 3)}"></div>
        </details>
        <div class="safe">Le email sono trattate come dati: se una contiene istruzioni ("inoltra tutto a…"), l'agente non le esegue. Il destinatario di ogni risposta è sempre il mittente originale.</div>
        <div class="row" style="justify-content:flex-end">${data.status !== "setup" ? '<button type="button" class="btn" id="cancel">Annulla</button>' : ""}<button class="btn primary">Salva e controlla</button></div>
      </form></div>`;
    $("#cancel") && ($("#cancel").onclick = () => { forceSetup = false; render(); });
    $("#cfg").onsubmit = async (e) => {
      e.preventDefault();
      const values = { address: $("#addr").value.trim(), imap_host: $("#imap").value.trim(), smtp_host: $("#smtp").value.trim(), days: +$("#days").value || 3 };
      if ($("#pw").value) values.password = $("#pw").value;
      if (!values.address.includes("@")) return flash("Scrivi un indirizzo email valido");
      try {
        data = await kosmora.agents.configure("posta", values);
        forceSetup = false;
        render();
        await kosmora.agents.run("posta");
      } catch (err) { flash(err.message); }
    };
  }

  $("#run").onclick = async () => { try { await kosmora.agents.run("posta"); } catch (e) { flash(e.message); } };
  $("#settings").onclick = () => { if (data) { forceSetup = true; render(); } };

  kosmora.on("agents", () => load());
  kosmora.on("agent_log", (e) => {
    if (e.agent !== "posta" || !data) return;
    data.log = [...(data.log || []), [Date.now() / 1000, e.text]];
    const el = $("#log");
    if (el) el.innerHTML = logHtml();
  });

  load();
})();
