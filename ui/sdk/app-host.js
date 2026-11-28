/* KosmoraAppHost — la parte comune a tutte le shell che ospita le app (iframe isolati).
 *
 * Riceve le chiamate dell'SDK delle app, controlla i permessi dichiarati nel manifest
 * e le inoltra al sistema. Ogni shell lo usa così com'è: il controllo dei permessi
 * non va riscritto (né indebolito) da chi crea una shell.
 *
 *   const host = KosmoraAppHost({ findWin, onTitle, onClose, onOpen, getPrefs, setPrefs });
 *   host.post(win, { type: "args", args });
 *
 * Una "finestra" per l'host è qualunque oggetto con { id, app, iframe }.
 */
(function () {
  "use strict";

  // metodo → permesso richiesto (null = sempre consentito)
  const APP_METHODS = {
    "fs.list": "fs", "fs.read": "fs", "fs.readDataUrl": "fs", "fs.write": "fs", "fs.mkdir": "fs", "fs.rename": "fs", "fs.trash": "fs",
    "system.status": null, "system.notify": null, "system.info": "system", "system.setVolume": "system", "system.power": "system",
    "config.get": "system", "config.set": "system",
    "profile.get": "system", "profile.save": "system", "providers.list": null,
    "shells.list": "system", "shells.select": "system",
    "assistant.ask": "assistant",
    "agents.state": "agents", "agents.surface": "agents", "agents.run": "agents", "agents.approve": "agents",
    "agents.discard": "agents", "agents.configure": "agents",
    "browser.navigate": "browser", "browser.action": "browser",
  };

  function need(perms, perm) {
    if (perm && !perms.includes(perm)) throw new Error(`Permesso "${perm}" non concesso a questa app`);
  }

  window.KosmoraAppHost = function (opts) {
    const Bridge = window.KosmoraBridge;
    const noop = () => {};
    const o = Object.assign({ onTitle: noop, onClose: noop, onOpen: noop, getPrefs: () => ({}), setPrefs: noop }, opts);

    function post(w, event) {
      if (w && w.iframe && w.iframe.contentWindow) w.iframe.contentWindow.postMessage({ kosmoraEvent: event }, "*");
    }

    async function handle(w, method, p) {
      const perms = w.app.permissions || [];
      w.native = w.native || { opened: false, key: "", visible: false };
      switch (method) {
        case "app.setTitle": o.onTitle(w, p.title || ""); return {};
        case "app.close": o.onClose(w); return {};
        case "app.open": o.onOpen(p.app, p.args); return {};
        case "storage.get": return Bridge.call("kv.get", { key: `app:${w.app.id}:${p.key}` });
        case "storage.set": return Bridge.call("kv.set", { key: `app:${w.app.id}:${p.key}`, value: p.value });
        case "browser.setViewport": w.viewport = p.rect; w.native.key = ""; return {};
        case "shell.getPrefs": return o.getPrefs();
        case "shell.setPrefs":
          need(perms, "system");
          return o.setPrefs(p);
      }
      if (!(method in APP_METHODS)) throw new Error("Metodo non disponibile: " + method);
      need(perms, APP_METHODS[method]);
      if (method === "browser.navigate") {
        if (!w.native.opened) {
          const r = await Bridge.call("browser.open", { win: w.id });
          w.native.opened = !(r && r.demo);
          if (r && r.demo) return { demo: true };
        }
        return Bridge.call("browser.navigate", { win: w.id, url: p.url });
      }
      if (method === "browser.action") return Bridge.call("browser.action", { win: w.id, action: p.action });
      return Bridge.call(method, p);
    }

    window.addEventListener("message", async (e) => {
      const w = o.findWin(e.source);
      const m = e.data;
      if (!w || !m || m.kosmora !== 1 || typeof m.method !== "string") return;
      const reply = (result, error) => e.source.postMessage({ kosmoraReply: 1, id: m.id, result, error }, "*");
      try {
        reply(await handle(w, m.method, m.params || {}));
      } catch (err) {
        reply(null, err.message || String(err));
      }
    });

    return {
      post,
      // inoltra un evento a tutte le app che hanno un certo permesso (o a tutte, senza permesso)
      broadcast(wins, event, perm) {
        wins.forEach((w) => (!perm || (w.app.permissions || []).includes(perm)) && post(w, event));
      },
    };
  };
})();
