/* Ponte tra la shell (JavaScript) e il sistema (host nativo Python/WebKit).
 * Nel sistema reale usa window.webkit.messageHandlers.kosmora.
 * Aperta in un browser normale, parte in "modalità demo" con un sistema simulato. */
(function () {
  "use strict";

  const BASE = window.KOSMORA_BASE || "../../";   // radice della UI vista da ui/shells/<id>/
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.kosmora;
  const native = !!handler;
  const listeners = {};

  function on(type, fn) {
    (listeners[type] = listeners[type] || []).push(fn);
  }

  function emit(event) {
    (listeners[event.type] || []).forEach((fn) => safe(fn, event));
    (listeners["*"] || []).forEach((fn) => safe(fn, event));
  }

  function safe(fn, arg) {
    try { fn(arg); } catch (err) { console.error(err); }
  }

  async function call(method, params) {
    params = params || {};
    if (native) {
      const reply = await handler.postMessage({ method, params });
      if (reply && reply.error) throw new Error(reply.error);
      return reply ? reply.result : null;
    }
    return Demo.call(method, params);
  }

  // ------------------------------------------------------------------ demo
  const Demo = (function () {
    const files = {
      "Documenti": null,
      "Documenti/Benvenuto.txt":
        "Benvenuto in Kosmora.\n\nQuesta è la demo della shell: il file system è simulato e si azzera ricaricando la pagina.",
      "Documenti/Progetto Kosmora.md": "# Progetto Kosmora\n\n- Shell centrica\n- Multitasking a orbite\n- App generate da Claude",
      "Immagini": null,
      "Musica": null,
      "Scaricati": null,
      "Note": null,
      "Note/Idee.md": "Un sistema operativo che si usa parlando.\nLe app nascono quando servono.",
      "Note/Spesa.md": "Pane, caffè, mele, latte",
    };
    const mtimes = {};
    const now = () => Date.now() / 1000;
    Object.keys(files).forEach((k) => (mtimes[k] = now() - Math.random() * 86400 * 5));

    const norm = (p) => String(p || "").replace(/^~\/?/, "").replace(/^\/+|\/+$/g, "");
    const kv = {};
    let volume = 60;

    function list(path) {
      const base = norm(path);
      const prefix = base ? base + "/" : "";
      if (base && !(base in files)) throw new Error("Cartella inesistente");
      const out = [];
      Object.keys(files).forEach((k) => {
        if (!k.startsWith(prefix)) return;
        const rest = k.slice(prefix.length);
        if (!rest || rest.includes("/")) return;
        const dir = files[k] === null;
        out.push({ name: rest, path: k, dir, size: dir ? 0 : files[k].length, mtime: mtimes[k] });
      });
      return out;
    }

    function wait(ms) {
      return new Promise((r) => setTimeout(r, ms));
    }

    async function speak(userText, reply) {
      emit({ type: "state", state: "thinking" });
      if (userText) emit({ type: "transcript", text: userText });
      await wait(900 + Math.random() * 600);
      emit({ type: "state", state: "speaking" });
      emit({ type: "reply", text: reply });
      await wait(Math.min(6000, 1200 + reply.length * 45));
      emit({ type: "state", state: "idle" });
    }

    // Lo strato di sistema (ui/system/overlay.js) disegna le conferme; senza di esso, la risposta è "no".
    const sysConfirm = (req) => (window.KosmoraSystemUI ? window.KosmoraSystemUI.request(req) : Promise.resolve(false));

    function cannedReply(text) {
      const t = text.toLowerCase();
      const d = new Date();
      if (/\b(ore|ora è|che ora)\b/.test(t))
        return `Sono le ${d.getHours()} e ${String(d.getMinutes()).padStart(2, "0")}.`;
      if (/\b(giorno|data|oggi)\b/.test(t))
        return "Oggi è " + d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }) + ".";
      if (/\b(ciao|salve|buongiorno|buonasera)\b/.test(t))
        return "Ciao. Sono Kosmora. In questa demo non sono collegata a Claude, ma nel sistema reale potrei risponderti su qualsiasi cosa.";
      return "Questa è una demo: non sono collegata a Claude. Nel sistema reale qui ascolterei, capirei e agirei. Prova a dirmi: apri note.";
    }

    // ---- agente Posta simulato
    const now0 = Date.now() / 1000;
    const posta = {
      id: "posta", name: "Posta", icon: "posta", status: "idle", lastRun: now0 - 600,
      summary: "1 importante, 2 da rispondere, 9 newsletter",
      settings: { address: "tu@esempio.it", imap_host: "imap.esempio.it", smtp_host: "smtp.esempio.it", days: 3, password_set: true },
      items: [
        { uid: "1", from: "Studio Bianchi <info@studiobianchi.it>", subject: "Scadenza F24 del 16 dicembre", category: "importante", summary: "Il commercialista ricorda il versamento F24 in scadenza il 16 dicembre." },
        { uid: "2", from: "Anna Rossi <anna@cliente.it>", subject: "Preventivo cucina", category: "da_rispondere", summary: "Anna chiede il preventivo aggiornato entro venerdì." },
        { uid: "3", from: "Luca Verdi <luca@amici.it>", subject: "Calcetto giovedì?", category: "da_rispondere", summary: "Luca chiede se giovedì alle 20 ci sei per il calcetto." },
        { uid: "4", from: "Offerte Shop <promo@shop.it>", subject: "Black Friday: -50%", category: "newsletter", summary: "Promozione del Black Friday." },
        { uid: "5", from: "Newsletter Tech <news@tech.it>", subject: "Le notizie della settimana", category: "newsletter", summary: "Rassegna settimanale di tecnologia." },
      ],
      pending: [
        { id: "a1", agent: "posta", kind: "reply", title: "Rispondere a Anna Rossi", detail: "Oggetto: Re: Preventivo cucina",
          payload: { to: "anna@cliente.it", subject: "Re: Preventivo cucina", body: "Ciao Anna,\n\nti mando il preventivo aggiornato entro venerdì.\n\nUn saluto", original: "Ciao, mi mandi il preventivo aggiornato entro venerdì? Grazie, Anna" } },
        { id: "a2", agent: "posta", kind: "reply", title: "Rispondere a Luca Verdi", detail: "Oggetto: Re: Calcetto giovedì?",
          payload: { to: "luca@amici.it", subject: "Re: Calcetto giovedì?", body: "Ciao Luca, ci sono! A giovedì.", original: "Giovedì alle 20 calcetto, ci sei?" } },
        { id: "a3", agent: "posta", kind: "mark_read", title: "Segnare come lette 9 newsletter", detail: "Restano nella casella, solo segnate come lette.", payload: { uids: [] } },
      ],
      log: [[now0 - 610, "Controllo la posta in arrivo"], [now0 - 605, "12 email non lette negli ultimi 3 giorni"], [now0 - 600, "Fatto: 1 importante, 2 da rispondere, 9 newsletter"]],
    };
    const agentState = () => ({ agents: [{ id: "posta", name: "Posta", icon: "posta", status: posta.status, summary: posta.summary, pending: posta.pending.length }], pendingTotal: posta.pending.length });
    const agentsChanged = () => emit({ type: "agents", state: agentState() });
    let profileText = "# Ospite\n\n_Profilo di prova della demo._\n\n## Come parlarmi\n\nBreve e diretto.\n";

    const methods = {
      "apps.list": async () => {
        const ids = await (await fetch(BASE + "apps/apps.json")).json();
        return Promise.all(ids.map(async (id) => ({ id, ...(await (await fetch(`${BASE}apps/${id}/manifest.json`)).json()) })));
      },
      "session.info": () => ({ live: true, demo: true, user: "ospite", hostname: "kosmora" }),
      "shells.list": async () => {
        const ids = ["orbita", "terminale"];
        return Promise.all(ids.map(async (id) => ({ id, ...(await (await fetch(`${BASE}shells/${id}/manifest.json`)).json()) })));
      },
      "shells.select": ({ id }) => {
        try { localStorage.setItem("kosmora:shell", id); } catch (e) { /* ok */ }
        setTimeout(() => (location.href = id === "terminale" ? "terminale.html" : "index.html"), 300);
        return { ok: true };
      },
      "shells.current": () => (/terminale/.test(location.pathname) ? "terminale" : "orbita"),
      "setup.status": () => ({ configured: !/onboarding/.test(location.search), live: true }),
      "setup.saveKey": async () => { await wait(700); return { ok: true }; },
      "setup.downloadModels": async () => {
        for (const step of ["Parola di attivazione", "Voce di Kosmora", "Riconoscimento vocale"]) {
          emit({ type: "setup", text: `Scarico: ${step}…` });
          await wait(900);
        }
        emit({ type: "setup", text: "Modelli pronti.", done: true });
        return { ok: true };
      },
      "setup.finish": () => ({ ok: true }),
      "system.status": () => ({
        time: now(),
        battery: { percent: 76, charging: false },
        network: { connected: true, name: "Rete demo" },
        volume,
        assistant: true,
      }),
      "system.setVolume": ({ percent }) => { volume = percent; return { volume }; },
      "system.power": async ({ action }) => {
        const labels = { poweroff: "Spegnere il computer?", reboot: "Riavviare il computer?", suspend: "Sospendere il computer?", logout: "Uscire dalla sessione?" };
        const ok = await sysConfirm({ title: labels[action] || action, text: "Le app aperte verranno chiuse.", yes: "Conferma", danger: action === "poweroff" });
        if (ok) emit({ type: "notify", title: "Demo", body: `Nel sistema reale qui partirebbe: ${action}.` });
        return ok ? {} : { cancelled: true };
      },
      "system.notify": ({ title, body }) => { emit({ type: "notify", title, body }); return {}; },
      "system.info": () => ({
        Sistema: "Kosmora 0.2 (demo nel browser)",
        Kernel: "Linux (simulato)",
        Memoria: "8 GB",
        Disco: "128 GB liberi su 256 GB",
        Browser: navigator.userAgent.split(") ").pop(),
      }),
      "providers.list": () => [
        { id: "anthropic", name: "Claude", company: "Anthropic", dataNote: "Le richieste vanno ai server di Anthropic (Stati Uniti).", available: true, needsKey: true, defaultModel: "claude-haiku-5-5" },
        { id: "openai", name: "ChatGPT", company: "OpenAI", dataNote: "Le richieste vanno ai server di OpenAI (Stati Uniti).", available: false, needsKey: true },
        { id: "gemini", name: "Gemini", company: "Google", dataNote: "Le richieste vanno ai server di Google.", available: false, needsKey: true },
        { id: "deepseek", name: "DeepSeek", company: "DeepSeek", dataNote: "Secondo la sua informativa i dati sono conservati in Cina.", available: false, needsKey: true },
        { id: "ollama", name: "Modello locale", company: "Ollama", dataNote: "Tutto resta su questo computer.", available: false, needsKey: false },
      ],
      "profile.questions": () => [
        { id: "name", q: "Come ti chiami, e come vuoi che ti chiami?", hint: "Es. Marco, ma chiamami Marco senza formalità" },
        { id: "work", q: "Di cosa ti occupi?", hint: "Es. sono un architetto freelance, lavoro da casa" },
        { id: "tone", q: "Come preferisci che ti parli?", hint: "Es. diretto e breve" },
        { id: "delegate", q: "Cosa ti piacerebbe delegare a Kosmora?", hint: "Es. smistare la posta, ricordarmi le scadenze" },
        { id: "never", q: "Cosa Kosmora non deve mai fare senza chiedertelo?", hint: "Es. rispondere ai clienti" },
      ],
      "profile.build": ({ answers }) => {
        const t = { work: "Lavoro", tone: "Come parlarmi", delegate: "Cosa delego a Kosmora", never: "Mai senza chiedermelo" };
        let md = `# Il mio profilo\n\n_Profilo per Kosmora. Puoi modificarlo quando vuoi._\n`;
        if (answers.name) md += `\n## Come chiamarmi\n\n${answers.name}\n`;
        Object.keys(t).forEach((k) => { if (answers[k]) md += `\n## ${t[k]}\n\n${answers[k]}\n`; });
        return md;
      },
      "profile.get": () => profileText,
      "profile.save": ({ text }) => { profileText = text; return { ok: true }; },
      "agents.state": () => agentState(),
      "agents.surface": () => JSON.parse(JSON.stringify(posta)),
      "agents.run": async () => {
        posta.status = "running"; agentsChanged();
        emit({ type: "agent_log", agent: "posta", text: "Controllo la posta in arrivo" });
        await wait(1500);
        posta.status = "idle"; posta.lastRun = now(); agentsChanged();
        return { running: true };
      },
      "agents.approve": async ({ action, edits }) => {
        const a = posta.pending.find((x) => x.id === action);
        if (!a) throw new Error("Azione non più disponibile.");
        // come nel sistema reale: il sì definitivo lo dà lo strato di sistema, non l'app né la shell
        const body = a.kind === "reply" ? ((edits && edits.body) || a.payload.body) : "";
        const ok = await sysConfirm({ title: a.kind === "reply" ? "Inviare questa risposta?" : a.title + "?",
          text: a.kind === "reply" ? "L'agente Posta ha preparato questa email. Partirà solo se confermi." : a.detail,
          fields: a.kind === "reply" ? [["A", a.payload.to], ["Oggetto", a.payload.subject]] : [], body,
          yes: a.kind === "reply" ? "Invia" : "Conferma" });
        if (!ok) return { status: "cancelled", result: "Annullato: nulla è stato inviato." };
        await wait(500);
        posta.pending = posta.pending.filter((x) => x !== a);
        const result = a.kind === "reply" ? `Risposta inviata a ${a.payload.to} (simulato)` : "Newsletter segnate come lette (simulato)";
        posta.log.push([now(), `${a.title}: ${result}`]);
        agentsChanged();
        return { status: "done", result };
      },
      "agents.discard": ({ action }) => { posta.pending = posta.pending.filter((x) => x.id !== action); agentsChanged(); return { status: "discarded" }; },
      "agents.configure": ({ values }) => { Object.assign(posta.settings, values); return JSON.parse(JSON.stringify(posta)); },
      "config.get": () => ({ provider: "anthropic", ...(kv.__config || { model: "claude-haiku-5-5", whisper_model: "base", voice_pitch: 0.9, voice_speed: 0.9, wake_words: ["ehi kosmora", "ok kosmora"], web_search: true }), api_key_set: true }),
      "config.set": ({ values }) => { kv.__config = { ...methods["config.get"](), ...values }; return { ok: true }; },
      "kv.get": ({ key }) => {
        try { const v = localStorage.getItem("kosmora:" + key); return v === null ? null : JSON.parse(v); } catch (e) { return kv[key] ?? null; }
      },
      "kv.set": ({ key, value }) => {
        try { localStorage.setItem("kosmora:" + key, JSON.stringify(value)); } catch (e) { kv[key] = value; }
        return {};
      },
      "fs.list": ({ path }) => list(path),
      "fs.read": ({ path }) => {
        const p = norm(path);
        if (typeof files[p] !== "string") throw new Error("File non trovato");
        return files[p];
      },
      "fs.readDataUrl": () => { throw new Error("Anteprima immagini non disponibile nella demo"); },
      "fs.write": ({ path, text }) => { const p = norm(path); files[p] = String(text); mtimes[p] = now(); return {}; },
      "fs.mkdir": ({ path }) => { files[norm(path)] = null; mtimes[norm(path)] = now(); return {}; },
      "fs.rename": ({ path, to }) => {
        const p = norm(path), t = norm(to);
        Object.keys(files).forEach((k) => {
          if (k === p || k.startsWith(p + "/")) {
            const nk = t + k.slice(p.length);
            files[nk] = files[k]; mtimes[nk] = mtimes[k];
            delete files[k];
          }
        });
        return {};
      },
      "fs.trash": ({ path }) => {
        const p = norm(path);
        Object.keys(files).forEach((k) => { if (k === p || k.startsWith(p + "/")) delete files[k]; });
        return {};
      },
      "assistant.ask": ({ text }) => {
        if (/\b(cancella|elimina|svuota|pulisci)\b/i.test(text)) {   // esempio di azione che richiede conferma
          (async () => {
            emit({ type: "state", state: "thinking" });
            emit({ type: "transcript", text });
            await wait(700);
            const ok = await sysConfirm({ title: "Eseguire questo comando?", text: "Kosmora vuole liberare spazio eliminando le miniature in cache.",
              command: "rm -rf ~/.cache/thumbnails", timeout: 30 });
            speak("", ok ? "Fatto: ho liberato lo spazio. (Nella demo non è stato cancellato nulla.)" : "D'accordo, non tocco nulla.");
          })();
          return {};
        }
        speak(text, cannedReply(text));
        return {};
      },
      "assistant.listen": async () => {
        emit({ type: "state", state: "listening" });
        await wait(2200);
        speak("", "Nella demo il microfono non è attivo. Scrivimi nella barra sotto di me.");
        return {};
      },
      "browser.open": () => ({ demo: true }),
      "browser.navigate": () => ({}),
      "browser.place": () => ({}),
      "browser.action": () => ({}),
      "browser.close": () => ({}),
      "browser.snapshot": () => null,
    };

    return {
      async call(method, params) {
        const fn = methods[method];
        if (!fn) throw new Error("Metodo sconosciuto: " + method);
        return fn(params);
      },
    };
  })();

  window.KosmoraBridge = { native, call, on, base: BASE, _emit: emit };
})();
