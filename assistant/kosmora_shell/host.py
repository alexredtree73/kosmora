"""Host nativo della Kosmora Shell: una finestra GTK4 a schermo intero con WebKit.

- serve l'interfaccia dallo schema kosmora:// (file in /usr/share/kosmora/ui)
- espone le funzioni di sistema a JavaScript (window.webkit.messageHandlers.kosmora)
- disegna le pagine del browser Orizzonte con viste WebKit native, dove la shell indica
- inoltra gli eventi dell'assistente vocale al nucleo
- disegna lo STRATO DI SISTEMA (conferme e permessi) in una vista separata, sempre sopra la shell:
  la shell non riceve mai le richieste di conferma e non può rispondere al posto dell'utente
"""

from __future__ import annotations

import base64
import itertools
import json
import logging
import mimetypes
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote, urlparse

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
gi.require_version("WebKit", "6.0")
gi.require_version("JavaScriptCore", "6.0")
from gi.repository import Gdk, Gio, GLib, Gtk, JavaScriptCore, WebKit  # noqa: E402

from .api import Api, ApiError, is_live_session  # noqa: E402
from .link import AssistantLink  # noqa: E402

log = logging.getLogger("kosmora-shell")

UI_ROOT = Path(os.environ.get("KOSMORA_UI_ROOT", "/usr/share/kosmora/ui")).resolve()
SYSTEM_URI = "kosmora://ui/system/overlay.html"
FORWARDED_KEYS = {"Escape", "space", "k", "Tab"}


class BrowserView:
    """Una pagina web nativa, posizionata sopra l'area #viewport dell'app Orizzonte."""

    def __init__(self, host: "ShellHost", win: str):
        self.host, self.win = host, win
        self.rect = (0, 0, 1, 1)
        self.wanted = False      # la shell la vuole visibile (finestra al centro e ferma)
        self.hidden = True       # l'app ha chiesto la pagina iniziale
        self.view = WebKit.WebView()
        s = self.view.get_settings()
        s.set_enable_smooth_scrolling(True)
        s.set_enable_back_forward_navigation_gestures(True)
        self.view.set_halign(Gtk.Align.START)
        self.view.set_valign(Gtk.Align.START)
        self.view.set_visible(False)
        for prop in ("uri", "title", "estimated-load-progress"):
            self.view.connect(f"notify::{prop}", self._changed)
        self.view.connect("create", self._on_create)
        host.overlay.add_overlay(self.view)

    def _on_create(self, view, action):
        # i link "apri in una nuova finestra" si aprono nella stessa vista
        view.load_request(action.get_request())
        return None

    def _changed(self, *_):
        v = self.view
        self.host.emit({
            "type": "browser", "win": self.win, "url": v.get_uri() or "", "title": v.get_title() or "",
            "progress": v.get_estimated_load_progress(), "canBack": v.can_go_back(), "canForward": v.can_go_forward(),
        })

    def apply(self):
        visible = self.wanted and not self.hidden
        if visible:
            x, y, w, h = self.rect
            self.view.set_margin_start(max(0, x))
            self.view.set_margin_top(max(0, y))
            self.view.set_size_request(max(1, w), max(1, h))
        self.view.set_visible(visible)

    def close(self):
        self.host.overlay.remove_overlay(self.view)


class ShellHost(Gtk.Application):
    def __init__(self):
        super().__init__(application_id="org.kosmora.Shell", flags=Gio.ApplicationFlags.NON_UNIQUE)
        self.pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="kosmora-api")
        self.browsers: dict[str, BrowserView] = {}
        self._replies: set = set()
        self.link = AssistantLink(self.emit_threadsafe)
        self.api = Api(UI_ROOT, emit=self.emit_threadsafe, assistant=self.link,
                       on_logout=lambda: GLib.idle_add(lambda: (self.quit(), False)[1]))
        self._super_alone = False
        self._sys_pending: dict[str, callable] = {}
        self._sys_ids = itertools.count(1)

    def shell_uri(self) -> str:
        return f"kosmora://ui/shells/{self.api.shells_current()}/index.html"

    # ------------------------------------------------------------ avvio
    def do_activate(self):
        ctx = WebKit.WebContext.get_default()
        ctx.register_uri_scheme("kosmora", self._on_scheme)
        sm = ctx.get_security_manager()
        sm.register_uri_scheme_as_secure("kosmora")
        sm.register_uri_scheme_as_cors_enabled("kosmora")

        ucm = WebKit.UserContentManager()
        ucm.register_script_message_handler_with_reply("kosmora", None)
        ucm.connect("script-message-with-reply-received::kosmora", self._on_message)

        self.view = WebKit.WebView(user_content_manager=ucm)
        settings = self.view.get_settings()
        settings.set_enable_developer_extras(bool(os.environ.get("KOSMORA_DEBUG")))
        settings.set_enable_back_forward_navigation_gestures(False)
        self.view.set_background_color(Gdk.RGBA(red=0.01, green=0.02, blue=0.04, alpha=1))
        self.view.connect("decide-policy", self._on_policy)
        self.view.load_uri(self.shell_uri())

        self.overlay = Gtk.Overlay()
        self.overlay.set_child(self.view)

        # Strato di sistema: vista separata, con il SUO canale ("kosmorasys"), mostrata solo quando serve
        sys_ucm = WebKit.UserContentManager()
        sys_ucm.register_script_message_handler("kosmorasys", None)
        sys_ucm.connect("script-message-received::kosmorasys", self._on_system_message)
        self.sysview = WebKit.WebView(user_content_manager=sys_ucm)
        self.sysview.set_background_color(Gdk.RGBA(red=0, green=0, blue=0, alpha=0))
        self.sysview.connect("decide-policy", self._on_policy)
        self.sysview.load_uri(SYSTEM_URI)
        self.sysview.set_visible(False)
        self.overlay.add_overlay(self.sysview)

        self.window = Gtk.ApplicationWindow(application=self, title="Kosmora")
        self.window.set_child(self.overlay)
        self.window.set_default_size(1440, 900)
        keys = Gtk.EventControllerKey()
        keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
        keys.connect("key-pressed", self._on_key_pressed)
        keys.connect("key-released", self._on_key_released)
        self.window.add_controller(keys)
        if not os.environ.get("KOSMORA_WINDOWED"):
            self.window.fullscreen()
        self.window.present()

        self.link.start()
        self.pool.submit(self._session_start)

    def _session_start(self):
        try:
            self.api.start_assistant()
            if is_live_session() and "kosmora.install" in Path("/proc/cmdline").read_text().split():
                self.api.session_install()
        except Exception:
            log.exception("Avvio sessione")

    # ------------------------------------------------------------ schema kosmora://
    def _on_scheme(self, request: WebKit.URISchemeRequest):
        uri = urlparse(request.get_uri())
        try:
            if uri.netloc != "ui":
                raise FileNotFoundError(uri.netloc)
            path = (UI_ROOT / unquote(uri.path).lstrip("/")).resolve()
            if UI_ROOT not in path.parents or not path.is_file():
                raise FileNotFoundError(uri.path)
            data = path.read_bytes()
            mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            if mime.startswith("text/") or mime in ("application/javascript", "application/json"):
                mime += "; charset=utf-8"
            stream = Gio.MemoryInputStream.new_from_bytes(GLib.Bytes.new(data))
            request.finish(stream, len(data), mime)
        except (OSError, ValueError) as exc:
            request.finish_error(GLib.Error.new_literal(Gio.io_error_quark(), f"Non trovato: {exc}", Gio.IOErrorEnum.NOT_FOUND))

    def _on_policy(self, view, decision, kind):
        # la shell non naviga mai fuori da kosmora:// (i link esterni si aprono in Orizzonte)
        if kind == WebKit.PolicyDecisionType.NAVIGATION_ACTION:
            uri = decision.get_navigation_action().get_request().get_uri()
            if not uri.startswith("kosmora://"):
                decision.ignore()
                self.emit({"type": "open_app", "query": "orizzonte", "args": {"url": uri}})
                return True
        return False

    # ------------------------------------------------------------ JS → Python
    def _on_message(self, ucm, value: JavaScriptCore.Value, reply: WebKit.ScriptMessageReply):
        self._replies.add(reply)
        ctx = value.get_context()
        try:
            msg = json.loads(value.to_json(0))
            method, params = msg["method"], msg.get("params") or {}
        except (ValueError, KeyError, TypeError):
            self._reply(reply, ctx, error="Messaggio non valido")
            return True

        respond = lambda result=None, error=None: self._reply(reply, ctx, result, error)  # noqa: E731
        if method.startswith("browser."):
            try:
                self._browser_call(method, params, lambda result: respond(result))
            except Exception as exc:
                respond(error=str(exc))
            return True
        if method == "system.power":
            return self._confirm_power(params, respond)
        if method == "agents.approve":
            return self._confirm_agent_action(params, respond)
        self._run_api(method, params, respond)
        if method == "shells.select":
            GLib.timeout_add(400, lambda: (self.view.load_uri(self.shell_uri()), False)[1])
        return True

    def _run_api(self, method: str, params: dict, respond, on_ok=None):
        """Esegue una funzione dell'API in un thread e risponde sul thread principale."""
        future = self.pool.submit(self.api.call, method, params)

        def done(fut):
            try:
                result, error = fut.result(), None
            except ApiError as exc:
                result, error = None, str(exc)
            except Exception as exc:
                log.exception("Errore in %s", method)
                result, error = None, f"Errore interno ({type(exc).__name__})"
            if on_ok and error is None:
                GLib.idle_add(lambda: (on_ok(result), False)[1])
            else:
                GLib.idle_add(lambda: (respond(result, error), False)[1])

        future.add_done_callback(done)

    def _reply(self, reply, ctx, result=None, error=None):
        payload = {"error": error} if error else {"result": result}
        reply.return_value(JavaScriptCore.Value.new_from_json(ctx, json.dumps(payload)))
        self._replies.discard(reply)
        return False

    # ------------------------------------------------------------ Python → JS
    def emit(self, event: dict):
        script = f"window.KosmoraBridge && window.KosmoraBridge._emit({json.dumps(event)});"
        self.view.evaluate_javascript(script, -1, None, None, None, None, None)
        return False

    def emit_threadsafe(self, event: dict):
        GLib.idle_add(self._route_event, event)

    def _route_event(self, event: dict):
        if event.get("type") == "confirm":   # richiesta dell'assistente: mai alla shell
            cid = event.get("id")
            self.system_confirm(
                {"title": "Conferma richiesta", "text": event.get("text", ""), "command": event.get("command"), "timeout": 30},
                lambda answer: self.pool.submit(self._answer_assistant, cid, answer))
            return False
        return self.emit(event)

    def _answer_assistant(self, cid, answer: bool):
        try:
            self.link.send("confirm", {"id": cid, "answer": bool(answer)})
        except OSError:
            log.warning("Assistente non raggiungibile per la conferma %s", cid)

    # ------------------------------------------------------------ strato di sistema
    def system_confirm(self, request: dict, callback):
        """Mostra una conferma nello strato di sistema; callback(bool) riceve la risposta dell'utente."""
        rid = f"s{next(self._sys_ids)}"
        self._sys_pending[rid] = callback
        # sempre in cima: anche sopra le viste del browser aperte dopo
        self.overlay.remove_overlay(self.sysview)
        self.overlay.add_overlay(self.sysview)
        self.sysview.set_visible(True)
        self.sysview.grab_focus()
        script = f"window.KosmoraSystemUI && window.KosmoraSystemUI.show({json.dumps({**request, 'id': rid})});"
        self.sysview.evaluate_javascript(script, -1, None, None, None, None, None)

    def _on_system_message(self, ucm, value: JavaScriptCore.Value):
        try:
            msg = json.loads(value.to_json(0))
        except (ValueError, TypeError):
            return
        if msg.get("method") == "answer":
            callback = self._sys_pending.pop(str(msg.get("id")), None)
            if callback:
                callback(msg.get("answer") is True)
        elif msg.get("method") == "idle" and not self._sys_pending:
            self.sysview.set_visible(False)
            self.view.grab_focus()

    def _confirm_power(self, params: dict, respond) -> bool:
        labels = {"poweroff": "Spegnere il computer?", "reboot": "Riavviare il computer?",
                  "suspend": "Sospendere il computer?", "logout": "Uscire dalla sessione?"}
        action = str(params.get("action", ""))
        if action not in labels:
            respond(error="Azione non valida.")
            return True

        def answered(ok: bool):
            if ok:
                self._run_api("system.power", {"action": action}, respond)
            else:
                respond({"cancelled": True})

        self.system_confirm({"title": labels[action], "text": "Le app aperte verranno chiuse.", "yes": "Conferma",
                             "danger": action == "poweroff"}, answered)
        return True

    def _confirm_agent_action(self, params: dict, respond) -> bool:
        """Il sì definitivo a un'azione di un agente lo dà lo strato di sistema, mostrando cosa partirà davvero."""

        def show(desc: dict):
            p = desc.get("payload", {})
            reply = desc.get("kind") == "reply"
            request = {
                "title": "Inviare questa risposta?" if reply else f"{desc.get('title', 'Azione')}?",
                "text": f"L'agente {desc.get('agent', '')} ha preparato questa azione. Parte solo se confermi.",
                "fields": [["A", p.get("to", "")], ["Oggetto", p.get("subject", "")]] if reply else [["Dettagli", desc.get("detail", "")]],
                "body": p.get("body", "") if reply else "",
                "yes": "Invia" if reply else "Conferma",
            }

            def answered(ok: bool):
                if ok:
                    self._run_api("agents.approve", params, respond)
                else:
                    respond({"status": "cancelled", "result": "Annullato: non è partito nulla."})

            self.system_confirm(request, answered)

        self._run_api("agents.describe", {"action": params.get("action", ""), "edits": params.get("edits") or {}},
                      respond, on_ok=show)
        return True

    # ------------------------------------------------------------ browser nativo
    def _browser_call(self, method: str, p: dict, respond):
        win = str(p.get("win", ""))
        bv = self.browsers.get(win)
        if method == "browser.open":
            if bv is None:
                self.browsers[win] = BrowserView(self, win)
            return respond({})
        if bv is None:
            return respond({})
        if method == "browser.navigate":
            url = str(p.get("url", ""))
            if not url.startswith(("http://", "https://")):
                raise ValueError("Indirizzo non valido")
            bv.view.load_uri(url)
            bv.hidden = False
            bv.apply()
        elif method == "browser.place":
            bv.wanted = bool(p.get("visible"))
            if bv.wanted:
                bv.rect = tuple(int(p.get(k, 0)) for k in ("x", "y", "w", "h"))
            bv.apply()
        elif method == "browser.action":
            action = p.get("action")
            {"back": bv.view.go_back, "forward": bv.view.go_forward, "reload": bv.view.reload,
             "stop": bv.view.stop_loading}.get(action, lambda: None)()
            if action == "hide":
                bv.hidden = True
                bv.apply()
        elif method == "browser.close":
            bv.close()
            del self.browsers[win]
        elif method == "browser.snapshot":
            if not bv.view.get_visible():
                return respond(None)

            def finished(view, res):
                try:
                    texture = view.get_snapshot_finish(res)
                    png = texture.save_to_png_bytes().get_data()
                    respond("data:image/png;base64," + base64.b64encode(png).decode())
                except GLib.Error:
                    respond(None)

            bv.view.get_snapshot(WebKit.SnapshotRegion.VISIBLE, WebKit.SnapshotOptions.NONE, None, finished)
            return None
        return respond({})

    # ------------------------------------------------------------ tastiera
    def _focus_in_browser(self) -> bool:
        focus = self.window.get_focus()
        return any(focus is not None and (focus is b.view or focus.is_ancestor(b.view)) for b in self.browsers.values())

    def _on_key_pressed(self, ctrl, keyval, keycode, state):
        name = Gdk.keyval_name(keyval) or ""
        if name in ("Super_L", "Super_R"):
            self._super_alone = True
            return True
        self._super_alone = False
        mods = state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.SUPER_MASK)
        if self._focus_in_browser() and name in FORWARDED_KEYS and (mods or name == "Escape"):
            # le scorciatoie della shell funzionano anche mentre si naviga
            self.emit({
                "type": "key", "key": " " if name == "space" else name,
                "ctrlKey": bool(state & Gdk.ModifierType.CONTROL_MASK), "altKey": bool(state & Gdk.ModifierType.ALT_MASK),
                "shiftKey": bool(state & Gdk.ModifierType.SHIFT_MASK), "metaKey": bool(state & Gdk.ModifierType.SUPER_MASK),
            })
            self.view.grab_focus()
            return True
        return False

    def _on_key_released(self, ctrl, keyval, keycode, state):
        name = Gdk.keyval_name(keyval) or ""
        if name in ("Super_L", "Super_R") and self._super_alone:
            self.emit({"type": "key", "key": "Super"})
        self._super_alone = False


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    if not (UI_ROOT / "shells" / "orbita" / "index.html").exists():
        print(f"Interfaccia non trovata in {UI_ROOT} (imposta KOSMORA_UI_ROOT)", file=sys.stderr)
        return 1
    return ShellHost().run([])


if __name__ == "__main__":
    sys.exit(main())
