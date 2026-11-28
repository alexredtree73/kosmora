"""Canale locale tra l'assistente e la shell (socket Unix in $XDG_RUNTIME_DIR/kosmora.sock).

Protocollo a righe di testo:
  listen                      → Kosmora ascolta subito (come "ehi Kosmora")
  ask {"text": "..."}         → domanda scritta
  confirm {"id": "...", "answer": true}
  call {"id": "...", "method": "agents.state", "params": {}}   → risposta come evento {"type": "result", "id", "result"|"error"}
  subscribe                   → la connessione resta aperta e riceve eventi JSON, uno per riga:
      {"type": "state", "state": "idle|listening|thinking|speaking|error"}
      {"type": "transcript", "text": ...}   {"type": "reply", "text": ...}
      {"type": "confirm", "id": ..., "text": ..., "command": ...}
      {"type": "open_app", "query": ..., "args": {...}}
      {"type": "notify", "title": ..., "body": ...}
"""

from __future__ import annotations

import json
import logging
import os
import queue
import socket
import sys
import threading
import uuid
from pathlib import Path

log = logging.getLogger(__name__)


def socket_path() -> Path:
    runtime = os.environ.get("XDG_RUNTIME_DIR") or f"/tmp/kosmora-{os.getuid()}"
    return Path(runtime) / "kosmora.sock"


class Hub:
    """Server degli eventi: un thread per connessione, eventi inviati a tutti gli iscritti."""

    def __init__(self, path: Path | None = None):
        self.path = path or socket_path()
        self.trigger = threading.Event()
        self._asks: queue.Queue[str] = queue.Queue()
        self._subs: list[socket.socket] = []
        self._lock = threading.Lock()
        self._pending: dict[str, list] = {}
        self.on_call = None    # funzione (method, params) -> risultato, impostata da main (Kosmora Core)

    # ------------------------------------------------------------ server
    def start(self) -> "Hub":
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.path.unlink(missing_ok=True)
        self._server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self._server.bind(str(self.path))
        os.chmod(self.path, 0o600)   # solo l'utente può parlare con il suo assistente
        self._server.listen(8)
        threading.Thread(target=self._accept_loop, daemon=True, name="kosmora-hub").start()
        return self

    def _accept_loop(self) -> None:
        while True:
            conn, _ = self._server.accept()
            threading.Thread(target=self._serve, args=(conn,), daemon=True).start()

    def _serve(self, conn: socket.socket) -> None:
        try:
            with conn, conn.makefile("r", encoding="utf-8") as lines:
                for line in lines:
                    self.handle_line(line.strip(), conn)
        except OSError:
            pass
        finally:
            with self._lock:
                if conn in self._subs:
                    self._subs.remove(conn)

    def handle_line(self, line: str, conn: socket.socket | None = None) -> None:
        cmd, _, rest = line.partition(" ")
        try:
            payload = json.loads(rest) if rest else {}
        except json.JSONDecodeError:
            payload = {}
        if cmd == "listen":
            self.trigger.set()
        elif cmd == "ask" and str(payload.get("text", "")).strip():
            self._asks.put(str(payload["text"]).strip())
            self.trigger.set()
        elif cmd == "confirm":
            self._resolve(str(payload.get("id")), bool(payload.get("answer")))
        elif cmd == "call":
            threading.Thread(target=self._call, args=(payload,), daemon=True).start()
        elif cmd == "subscribe" and conn is not None:
            with self._lock:
                self._subs.append(conn)
        elif cmd:
            log.debug("Comando sconosciuto: %s", cmd)

    def _call(self, payload: dict) -> None:
        cid = payload.get("id")
        try:
            if self.on_call is None:
                raise ValueError("Kosmora Core non disponibile")
            self.publish({"type": "result", "id": cid, "result": self.on_call(str(payload.get("method")), payload.get("params") or {})})
        except Exception as exc:  # l'errore torna alla shell, in italiano
            self.publish({"type": "result", "id": cid, "error": str(exc)})

    # ------------------------------------------------------------ eventi
    @property
    def has_shell(self) -> bool:
        with self._lock:
            return bool(self._subs)

    def publish(self, event: dict) -> None:
        data = (json.dumps(event, ensure_ascii=False) + "\n").encode()
        with self._lock:
            for conn in list(self._subs):
                try:
                    conn.sendall(data)
                except OSError:
                    self._subs.remove(conn)

    def state(self, state: str) -> None:
        self.publish({"type": "state", "state": state})

    def pop_ask(self) -> str | None:
        try:
            return self._asks.get_nowait()
        except queue.Empty:
            return None

    # ------------------------------------------------------------ conferme
    def request_confirmation(self, text: str, command: str | None, timeout: float) -> bool:
        cid = uuid.uuid4().hex
        waiter = threading.Event()
        self._pending[cid] = [waiter, False]
        self.publish({"type": "confirm", "id": cid, "text": text, "command": command})
        waiter.wait(timeout)
        _, answer = self._pending.pop(cid, [None, False])
        return answer

    def _resolve(self, cid: str, answer: bool) -> None:
        entry = self._pending.get(cid)
        if entry:
            entry[1] = answer
            entry[0].set()


def send_command(line: str) -> None:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.connect(str(socket_path()))
        client.sendall((line + "\n").encode())


def listen_cli() -> int:
    """Comando `kosmora-listen`: chiede a Kosmora di ascoltare subito."""
    try:
        send_command("listen")
    except OSError:
        from .confirm import notify

        notify("Kosmora non è attivo", "Configuralo da Sistema → Kosmora")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(listen_cli())
