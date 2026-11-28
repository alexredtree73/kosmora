/* Note — appunti salvati come file di testo in ~/Note */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const I = window.KosmoraIcons;
  const DIR = "~/Note";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  let notes = [];          // {name, path, mtime, title, preview, text}
  let current = null;
  let saveTimer = null;
  let dirty = false;

  $("#new").innerHTML = I.plus;
  $("#del").innerHTML = I.trash;

  const titleOf = (name) => name.replace(/\.(md|txt)$/i, "");
  const safeName = (t) => (t.replace(/[\/\\:*?"<>|]+/g, " ").trim() || "Senza titolo").slice(0, 80);
  const when = (t) => {
    const d = new Date(t * 1000), now = new Date();
    return d.toDateString() === now.toDateString() ? d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  };

  async function load() {
    let list = [];
    try { list = await kosmora.fs.list(DIR); } catch (e) { await kosmora.fs.mkdir(DIR).catch(() => {}); }
    const files = list.filter((e) => !e.dir && /\.(md|txt)$/i.test(e.name));
    notes = await Promise.all(files.map(async (f) => {
      const text = await kosmora.fs.read(f.path).catch(() => "");
      return { name: f.name, path: f.path, mtime: f.mtime, title: titleOf(f.name), text };
    }));
    notes.sort((a, b) => b.mtime - a.mtime);
    renderList();
    if (!current && notes.length) open(notes[0]);
    if (!notes.length) await create();
  }

  function renderList() {
    const q = $("#search").value.trim().toLowerCase();
    const shown = notes.filter((n) => !q || n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q));
    $("#list").innerHTML = shown.length ? shown.map((n) => {
      const preview = n.text.replace(/\s+/g, " ").trim().slice(0, 80) || "Vuota";
      return `<button class="note-item ${current === n ? "sel" : ""}" data-path="${esc(n.path)}"><b>${esc(n.title)}</b><span>${esc(preview)}</span><i>${when(n.mtime)}</i></button>`;
    }).join("") : '<div class="hint" style="padding:12px">Nessuna nota trovata.</div>';
  }

  function open(n) {
    flush();
    current = n;
    $("#title").value = n.title;
    $("#text").value = n.text;   // il titolo è il nome del file, il testo è il contenuto
    $("#saved").textContent = "Salvata · " + when(n.mtime);
    kosmora.app.setTitle(n.title);
    renderList();
  }

  async function create() {
    flush();
    const names = new Set(notes.map((n) => n.title));
    let t = "Nuova nota", i = 2;
    while (names.has(t)) t = `Nuova nota ${i++}`;
    const path = `${DIR}/${t}.md`;
    const n = { name: t + ".md", path, mtime: Date.now() / 1000, title: t, text: "" };
    await kosmora.fs.write(path, "");
    notes.unshift(n);
    open(n);
    $("#title").focus();
    $("#title").select();
  }

  function scheduleSave() {
    dirty = true;
    $("#saved").textContent = "Modifiche in corso…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 700);
  }

  async function flush() {
    clearTimeout(saveTimer);
    if (!current || !dirty) return;
    dirty = false;
    const n = current;
    const newTitle = safeName($("#title").value);
    n.text = $("#text").value;
    if (newTitle !== n.title) {
      const newPath = `${DIR}/${newTitle}.md`;
      if (!notes.some((x) => x !== n && x.title === newTitle)) {
        await kosmora.fs.rename(n.path, newPath).catch(() => {});
        n.path = newPath; n.title = newTitle; n.name = newTitle + ".md";
        kosmora.app.setTitle(newTitle);
      }
    }
    await kosmora.fs.write(n.path, n.text);
    n.mtime = Date.now() / 1000;
    $("#saved").textContent = "Salvata · " + when(n.mtime);
    renderList();
  }

  $("#title").addEventListener("input", scheduleSave);
  $("#text").addEventListener("input", scheduleSave);
  $("#title").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#text").focus(); } });
  $("#search").addEventListener("input", renderList);
  $("#new").addEventListener("click", create);
  $("#list").addEventListener("click", (e) => {
    const b = e.target.closest(".note-item");
    if (b) open(notes.find((n) => n.path === b.dataset.path));
  });
  $("#del").addEventListener("click", async () => {
    if (!current) return;
    const btn = $("#del");
    if (!btn.dataset.armed) {
      btn.dataset.armed = "1";
      btn.style.color = "#ffb3c2";
      btn.title = "Clicca di nuovo per eliminare";
      setTimeout(() => { delete btn.dataset.armed; btn.style.color = ""; btn.title = "Elimina nota"; }, 2500);
      return;
    }
    delete btn.dataset.armed;
    btn.style.color = "";
    dirty = false;
    await kosmora.fs.trash(current.path).catch(() => {});
    notes = notes.filter((n) => n !== current);
    current = null;
    notes.length ? open(notes[0]) : create();
  });
  $("#ask").addEventListener("click", () => {
    const text = $("#text").value.trim();
    if (!text) return;
    kosmora.assistant.ask(`Riassumi in due frasi questa mia nota intitolata "${$("#title").value}":\n\n${text.slice(0, 6000)}`);
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "n") { e.preventDefault(); create(); }
    if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); dirty = true; flush(); }
  });
  window.addEventListener("beforeunload", flush);

  load();
})();
