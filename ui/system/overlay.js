/* Strato di sistema di Kosmora: le finestre di conferma e dei permessi.
 *
 * Nel sistema reale gira in una vista separata, SOPRA la shell: nessuna shell né app può
 * coprirla, leggerla o rispondere al posto dell'utente. L'host la mostra solo quando serve.
 *   - l'host chiama KosmoraSystemUI.show({ id, title, text, command, fields, body, yes, no, danger, timeout })
 *   - la risposta torna all'host da qui (handler "kosmorasys"), mai dalla shell
 * Nella demo nel browser è inclusa nella stessa pagina e usata direttamente dal ponte simulato. */
(function () {
  "use strict";
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.kosmorasys;
  const SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>';
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const queue = [];
  let current = null;
  let timer = null;

  function root() {
    let el = document.getElementById("kosmora-system");
    if (!el) {
      el = document.createElement("div");
      el.id = "kosmora-system";
      el.hidden = true;
      document.body.appendChild(el);
    }
    return el;
  }

  function request(req) {
    return new Promise((resolve) => {
      queue.push({ req: req || {}, resolve });
      next();
    });
  }

  function next() {
    if (current || !queue.length) return;
    current = queue.shift();
    render(current.req);
  }

  function render(r) {
    const el = root();
    const fields = (r.fields || []).filter((f) => f && f[1]);
    el.innerHTML = `<div class="sys-backdrop"><div class="sys-dialog" role="alertdialog" aria-modal="true" aria-labelledby="sys-title">
      <div class="sys-head">${SHIELD}KOSMORA · SISTEMA</div>
      <h2 id="sys-title">${esc(r.title || "Conferma richiesta")}</h2>
      ${r.text ? `<p>${esc(r.text)}</p>` : ""}
      ${fields.length ? `<dl class="sys-fields">${fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
      ${r.command ? `<pre>${esc(r.command)}</pre>` : ""}
      ${r.body ? `<pre>${esc(r.body)}</pre>` : ""}
      <div class="sys-why">${SHIELD}<span>Questa finestra la mostra il sistema: nessuna shell, app o agente può rispondere al posto tuo.</span></div>
      <div class="sys-row"><span class="sys-timer" id="sys-timer"></span>
        <button class="no" id="sys-no">${esc(r.no || "No")}</button>
        <button class="yes ${r.danger ? "danger" : ""}" id="sys-yes">${esc(r.yes || "Sì, procedi")}</button></div>
    </div></div>`;
    el.hidden = false;
    el.querySelector("#sys-no").onclick = () => answer(false);
    el.querySelector("#sys-yes").onclick = () => answer(true);
    el.querySelector("#sys-no").focus();   // il default sicuro è "No"
    let left = r.timeout || 0;
    if (left > 0) {
      const t = el.querySelector("#sys-timer");
      const tick = () => {
        t.textContent = `Si annulla da sola tra ${left} s`;
        if (left-- <= 0) answer(false);
      };
      tick();
      timer = setInterval(tick, 1000);
    }
  }

  function answer(value) {
    if (!current) return;
    clearInterval(timer);
    const c = current;
    current = null;
    root().hidden = true;
    root().innerHTML = "";
    c.resolve(value);
    if (handler) handler.postMessage({ method: "answer", id: c.req.id, answer: value });
    if (!queue.length && handler) handler.postMessage({ method: "idle" });
    next();
  }

  document.addEventListener("keydown", (e) => {
    if (current && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); answer(false); }
  }, true);

  window.KosmoraSystemUI = { request, show: request };
})();
