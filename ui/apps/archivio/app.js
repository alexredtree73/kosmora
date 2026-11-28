/* Archivio — gestore dei file di Kosmora */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const I = window.KosmoraIcons;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const PLACES = [
    ["", "Home", "home"], ["Documenti", "Documenti", "file"], ["Immagini", "Immagini", "image"],
    ["Musica", "Musica", "music"], ["Scaricati", "Scaricati", "download"], ["Note", "Note", "note"],
  ];
  const TEXT = /\.(txt|md|json|csv|log|conf|ini|toml|ya?ml|py|js|ts|html|css|sh|xml)$/i;
  const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;

  let cwd = "";
  let entries = [];
  let selected = null;
  let pendingTrash = null;

  $("#up").innerHTML = I.back;
  $("#new-folder").innerHTML = I.folder;
  $("#new-file").innerHTML = I.plus;

  const places = $("#places");
  places.innerHTML = '<div class="section-title">Luoghi</div>' + PLACES.map(([p, n, ic]) =>
    `<button class="side-item" data-path="${p}"><span class="ic">${I[ic]}</span>${n}</button>`).join("");
  places.addEventListener("click", (e) => { const b = e.target.closest(".side-item"); if (b) go(b.dataset.path); });

  const join = (a, b) => (a ? a + "/" + b : b);
  const parent = (p) => p.split("/").slice(0, -1).join("/");
  const size = (n) => (n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB");
  const date = (t) => new Date(t * 1000).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const iconFor = (e) => (e.dir ? I.folder : IMAGE.test(e.name) ? I.image : /\.(mp3|ogg|flac|wav)$/i.test(e.name) ? I.music : I.file);

  function flash(text) {
    const t = document.createElement("div");
    t.className = "toast-inline"; t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  async function go(path) {
    try {
      entries = await kosmora.fs.list("~/" + path);
      cwd = path;
      selected = null;
      $("#preview").hidden = true;
      $("#filter").value = "";
      render();
      kosmora.app.setTitle(path || "Home");
    } catch (err) { flash(err.message); }
  }

  function render() {
    const crumbs = [["", "Home"]];
    cwd.split("/").filter(Boolean).reduce((acc, part) => { const p = join(acc, part); crumbs.push([p, part]); return p; }, "");
    $("#crumbs").innerHTML = crumbs.map(([p, n], i) => (i ? '<span class="sep">/</span>' : "") + `<button class="crumb" data-path="${esc(p)}">${esc(n)}</button>`).join("");
    $("#up").disabled = !cwd;
    places.querySelectorAll(".side-item").forEach((b) => b.classList.toggle("sel", b.dataset.path === cwd));

    const q = $("#filter").value.trim().toLowerCase();
    const list = entries.filter((e) => !e.name.startsWith(".") && (!q || e.name.toLowerCase().includes(q)))
      .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, "it"));
    if (!list.length) {
      $("#main").innerHTML = `<div class="empty"><div><div class="ic">${I.folder}</div>${q ? "Nessun risultato" : "Cartella vuota"}</div></div>`;
      return;
    }
    $("#main").innerHTML = `<table><thead><tr><th>Nome</th><th>Dimensione</th><th>Modificato</th></tr></thead><tbody>${
      list.map((e) => `<tr class="${e.dir ? "dir" : ""} ${selected && selected.path === e.path ? "sel" : ""}" data-path="${esc(e.path)}">
        <td class="name"><span class="ic">${iconFor(e)}</span>${esc(e.name)}</td>
        <td class="meta">${e.dir ? "—" : size(e.size)}</td><td class="meta">${date(e.mtime)}</td></tr>`).join("")
    }</tbody></table>`;
  }

  $("#crumbs").addEventListener("click", (e) => { const b = e.target.closest(".crumb"); if (b) go(b.dataset.path); });
  $("#up").addEventListener("click", () => go(parent(cwd)));
  $("#filter").addEventListener("input", render);

  const find = (path) => entries.find((e) => e.path === path);
  $("#main").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-path]");
    if (!tr) return;
    selected = find(tr.dataset.path);
    render();
    showPreview(selected);
  });
  $("#main").addEventListener("dblclick", (e) => {
    const tr = e.target.closest("tr[data-path]");
    if (!tr) return;
    const entry = find(tr.dataset.path);
    if (entry.dir) go(entry.path.replace(/^~\/?/, ""));
  });

  async function showPreview(entry) {
    const pv = $("#preview");
    pv.hidden = false;
    let bodyHtml = "";
    const isText = !entry.dir && (TEXT.test(entry.name) || (entry.size < 64 * 1024 && !/\.\w+$/.test(entry.name)));
    if (entry.dir) bodyHtml = `<p class="hint">Cartella. Doppio clic per aprirla.</p>`;
    else if (isText) bodyHtml = `<textarea id="pv-text" spellcheck="false">Caricamento…</textarea>`;
    else if (IMAGE.test(entry.name)) bodyHtml = `<img id="pv-img" alt="">`;
    else bodyHtml = `<p class="hint">Anteprima non disponibile per questo tipo di file.</p>`;
    pv.innerHTML = `<div class="pv-head"><h2>${esc(entry.name)}</h2><div class="hint">${entry.dir ? "Cartella" : size(entry.size)} · ${date(entry.mtime)}</div></div>
      <div class="pv-body">${bodyHtml}</div>
      <div class="pv-actions">
        ${isText ? '<button class="btn primary" id="pv-save">Salva</button>' : ""}
        <button class="btn" id="pv-rename">Rinomina</button>
        <button class="btn danger" id="pv-trash">Cestina</button>
      </div>`;
    const ta = $("#pv-text");
    if (ta) {
      kosmora.fs.read(entry.path).then((t) => (ta.value = t)).catch((err) => (ta.value = "Impossibile leggere: " + err.message));
      $("#pv-save") && ($("#pv-save").onclick = async () => { await kosmora.fs.write(entry.path, ta.value); flash("Salvato"); go(cwd).then(() => { selected = find(entry.path); render(); }); });
    }
    const img = $("#pv-img");
    if (img) kosmora.fs.readDataUrl(entry.path).then((u) => (img.src = u)).catch((err) => img.replaceWith(Object.assign(document.createElement("p"), { className: "hint", textContent: err.message })));
    $("#pv-rename").onclick = () => rename(entry);
    $("#pv-trash").onclick = () => askTrash(entry);
  }

  function rename(entry) {
    const pv = $("#preview .pv-head");
    pv.innerHTML = `<form id="rn"><input id="rn-name" value="${esc(entry.name)}" style="width:100%"></form>`;
    const inp = $("#rn-name");
    inp.focus(); inp.select();
    $("#rn").onsubmit = async (e) => {
      e.preventDefault();
      const name = inp.value.trim();
      if (name && name !== entry.name && !name.includes("/")) {
        try { await kosmora.fs.rename(entry.path, join(parent(entry.path), name)); } catch (err) { flash(err.message); }
      }
      go(cwd);
    };
    inp.onblur = () => $("#rn").requestSubmit();
  }

  function askTrash(entry) {
    pendingTrash = entry;
    $("#confirm-text").textContent = `Spostare «${entry.name}» nel cestino?`;
    $("#confirm-bar").classList.add("show");
  }
  $("#confirm-no").onclick = () => { pendingTrash = null; $("#confirm-bar").classList.remove("show"); };
  $("#confirm-yes").onclick = async () => {
    const e = pendingTrash;
    $("#confirm-bar").classList.remove("show");
    if (!e) return;
    try { await kosmora.fs.trash(e.path); flash("Spostato nel cestino"); } catch (err) { flash(err.message); }
    go(cwd);
  };

  async function uniqueName(base, ext) {
    const names = new Set(entries.map((e) => e.name));
    let n = base + ext, i = 2;
    while (names.has(n)) n = `${base} ${i++}${ext}`;
    return n;
  }
  $("#new-folder").onclick = async () => { await kosmora.fs.mkdir("~/" + join(cwd, await uniqueName("Nuova cartella", ""))); go(cwd); };
  $("#new-file").onclick = async () => {
    const name = await uniqueName("Senza titolo", ".txt");
    const path = "~/" + join(cwd, name);
    await kosmora.fs.write(path, "");
    await go(cwd);
    const entry = entries.find((e) => e.name === name);
    if (entry) { selected = entry; render(); showPreview(entry); }
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Delete" && selected && document.activeElement.tagName !== "TEXTAREA" && document.activeElement.tagName !== "INPUT") askTrash(selected);
    if (e.key === "Backspace" && document.activeElement === document.body && cwd) go(parent(cwd));
  });

  kosmora.on("args", (e) => e.args && e.args.path != null && go(String(e.args.path).replace(/^~\/?/, "")));
  go(kosmora.args && kosmora.args.path ? String(kosmora.args.path).replace(/^~\/?/, "") : "");
})();
