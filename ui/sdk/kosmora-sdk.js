/* Kosmora SDK — l'API con cui le app parlano con il sistema.
 * Le app girano isolate (iframe sandbox, origine opaca): tutto passa dalla shell,
 * che controlla i permessi dichiarati in manifest.json.
 *
 *   await kosmora.fs.list("~/Documenti")
 *   await kosmora.fs.write("~/Note/idea.md", "testo")
 *   kosmora.app.setTitle("Idea")
 *   kosmora.on("args", ({ args }) => ...)
 */
(function () {
  "use strict";
  const params = new URLSearchParams(location.hash.slice(1));
  const pending = new Map();
  const handlers = {};
  let seq = 0;

  window.addEventListener("message", (e) => {
    if (e.source !== window.parent) return;
    const m = e.data || {};
    if (m.kosmoraReply) {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      m.error ? p.reject(new Error(m.error)) : p.resolve(m.result);
    } else if (m.kosmoraEvent) {
      (handlers[m.kosmoraEvent.type] || []).forEach((fn) => fn(m.kosmoraEvent));
    }
  });

  function call(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      window.parent.postMessage({ kosmora: 1, id, method, params: params || {} }, "*");
    });
  }

  let args = null;
  try { args = params.get("args") ? JSON.parse(params.get("args")) : null; } catch (e) { args = null; }

  window.kosmora = {
    win: params.get("win"),
    appId: params.get("app"),
    args,
    call,
    on(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    fs: {
      list: (path) => call("fs.list", { path }),
      read: (path) => call("fs.read", { path }),
      readDataUrl: (path) => call("fs.readDataUrl", { path }),
      write: (path, text) => call("fs.write", { path, text }),
      mkdir: (path) => call("fs.mkdir", { path }),
      rename: (path, to) => call("fs.rename", { path, to }),
      trash: (path) => call("fs.trash", { path }),
    },
    storage: {
      get: (key) => call("storage.get", { key }),
      set: (key, value) => call("storage.set", { key, value }),
    },
    system: {
      status: () => call("system.status"),
      info: () => call("system.info"),
      notify: (title, body) => call("system.notify", { title, body }),
      setVolume: (percent) => call("system.setVolume", { percent }),
      power: (action) => call("system.power", { action }),
    },
    config: {
      get: () => call("config.get"),
      set: (values) => call("config.set", { values }),
    },
    shell: {
      getPrefs: () => call("shell.getPrefs"),
      setPrefs: (prefs) => call("shell.setPrefs", prefs),
    },
    assistant: { ask: (text) => call("assistant.ask", { text }) },
    agents: {
      state: () => call("agents.state"),
      surface: (agent) => call("agents.surface", { agent }),
      run: (agent) => call("agents.run", { agent }),
      approve: (action, edits) => call("agents.approve", { action, edits }),
      discard: (action) => call("agents.discard", { action }),
      configure: (agent, values) => call("agents.configure", { agent, values }),
    },
    profile: {
      get: () => call("profile.get"),
      save: (text) => call("profile.save", { text }),
    },
    providers: { list: () => call("providers.list") },
    shells: {
      list: () => call("shells.list"),
      select: (id) => call("shells.select", { id }),
    },
    app: {
      setTitle: (title) => call("app.setTitle", { title }),
      close: () => call("app.close"),
      open: (app, args) => call("app.open", { app, args }),
    },
    browser: {
      navigate: (url) => call("browser.navigate", { url }),
      action: (action) => call("browser.action", { action }),
      setViewport: (rect) => call("browser.setViewport", { rect }),
    },
    icon: (name) => (window.KosmoraIcons && window.KosmoraIcons[name]) || "",
  };

  // Le app seguono automaticamente il colore scelto in Sistema → Aspetto
  const setHue = (p) => p && p.hue != null && document.documentElement.style.setProperty("--hue", p.hue);
  call("shell.getPrefs").then(setHue).catch(() => {});
  window.kosmora.on("prefs", setHue);
})();
