/* Orizzonte — browser web di Kosmora.
 * L'interfaccia è un'app Kosmora; la pagina vera è una vista WebKit nativa che l'host
 * disegna esattamente sopra #viewport (la shell calcola la posizione). */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const I = window.KosmoraIcons;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const SEARCH = "https://duckduckgo.com/?kl=it-it&q=";
  const QUICK = [
    ["W", "Wikipedia", "https://it.wikipedia.org"],
    ["N", "Notizie", "https://news.google.com/?hl=it"],
    ["M", "Mappe", "https://www.openstreetmap.org"],
    ["☁", "Meteo", "https://www.ilmeteo.it"],
  ];

  $("#back").innerHTML = I.back;
  $("#fwd").innerHTML = I.forward;
  $("#reload").innerHTML = I.reload;
  $("#home").innerHTML = I.orizzonte;

  let started = false;

  function startPage() {
    started = false;
    $("#viewport").innerHTML = `<div class="start">
      <div class="glyph">${I.orizzonte}</div><h1>Orizzonte</h1>
      <form id="search-form"><input id="q" placeholder="Cerca nel web…" autocomplete="off"></form>
      <div class="quick">${QUICK.map(([g, n, u]) => `<button data-url="${u}"><b>${g}</b>${n}</button>`).join("")}</div></div>`;
    $("#search-form").onsubmit = (e) => { e.preventDefault(); go($("#q").value); };
    $(".quick").onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.url); };
    $("#addr").value = "";
    kosmora.app.setTitle("");
    setTimeout(() => $("#q") && $("#q").focus(), 100);
  }

  function toUrl(text) {
    text = text.trim();
    if (!text) return null;
    if (/^https?:\/\//i.test(text)) return text;
    if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text) && !/\s/.test(text)) return "https://" + text;
    return SEARCH + encodeURIComponent(text);
  }

  async function go(text) {
    const url = toUrl(text);
    if (!url) return;
    $("#addr").value = url;
    reportViewport();
    const r = await kosmora.browser.navigate(url).catch((e) => ({ error: e.message }));
    if (r && r.demo) return demoPage(url);
    if (r && r.error) return;
    started = true;
    $("#viewport").innerHTML = "";   // la pagina vera appare qui sopra, disegnata da WebKit
  }

  function demoPage(url) {
    $("#viewport").innerHTML = `<div class="start"><div class="glyph">${I.orizzonte}</div>
      <p class="demo-note">Nella demo il browser non può aprire pagine.<br>Nel sistema reale, qui il motore WebKit mostrerebbe<br><code>${esc(url)}</code></p>
      <button class="btn" id="dm-back">Torna alla pagina iniziale</button></div>`;
    $("#dm-back").onclick = startPage;
  }

  function reportViewport() {
    const r = $("#viewport").getBoundingClientRect();
    kosmora.browser.setViewport({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  new ResizeObserver(reportViewport).observe($("#viewport"));

  kosmora.on("browser", (e) => {
    if (e.url && document.activeElement !== $("#addr")) $("#addr").value = e.url;
    if (e.title != null) kosmora.app.setTitle(e.title);
    $("#back").disabled = !e.canBack;
    $("#fwd").disabled = !e.canForward;
    const p = $("#progress");
    if (e.progress != null) {
      p.style.opacity = e.progress < 1 ? 1 : 0;
      p.style.transform = `scaleX(${e.progress})`;
    }
  });

  $("#addr-form").onsubmit = (e) => { e.preventDefault(); go($("#addr").value); $("#addr").blur(); };
  $("#addr").addEventListener("focus", () => $("#addr").select());
  $("#back").onclick = () => kosmora.browser.action("back");
  $("#fwd").onclick = () => kosmora.browser.action("forward");
  $("#reload").onclick = () => (started ? kosmora.browser.action("reload") : null);
  $("#home").onclick = () => { if (started) kosmora.browser.action("hide"); startPage(); };
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "l") { e.preventDefault(); $("#addr").focus(); }
  });

  kosmora.on("args", (e) => e.args && e.args.url && go(e.args.url));
  startPage();
  if (kosmora.args && kosmora.args.url) go(kosmora.args.url);
})();
