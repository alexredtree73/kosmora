"""Collegamento permanente tra la shell e l'assistente (si riconnette da solo)."""

from __future__ import annotations

import json
import logging
import socket
import threading
import time
import uuid
from typing import Callable

from kosmora_assistant.ipc import socket_path

log = logging.getLogger(__name__)


class AssistantLink(threading.Thread):
    def __init__(self, on_event: Callable[[dict], None]):
        super().__init__(daemon=True, name="kosmora-link")
        self.on_event = on_event
        self._sock: socket.socket | None = None
        self._lock = threading.Lock()
        self._waiting: dict[str, list] = {}

    @property
    def connected(self) -> bool:
        return self._sock is not None

    def send(self, cmd: str, payload: dict | None = None) -> None:
        line = cmd + (" " + json.dumps(payload, ensure_ascii=False) if payload is not None else "") + "\n"
        with self._lock:
            if self._sock is None:
                raise OSError("assistente non collegato")
            self._sock.sendall(line.encode())

    def request(self, method: str, params: dict | None = None, timeout: float = 60):
        """Chiamata al Kosmora Core (nell'assistente) con attesa della risposta."""
        rid = uuid.uuid4().hex
        waiter = [threading.Event(), None]
        self._waiting[rid] = waiter
        try:
            self.send("call", {"id": rid, "method": method, "params": params or {}})
            if not waiter[0].wait(timeout):
                raise TimeoutError("L'assistente non ha risposto in tempo.")
        finally:
            self._waiting.pop(rid, None)
        event = waiter[1]
        if event.get("error"):
            raise RuntimeError(event["error"])
        return event.get("result")

    def _dispatch(self, event: dict) -> None:
        if event.get("type") == "result" and event.get("id") in self._waiting:
            waiter = self._waiting[event["id"]]
            waiter[1] = event
            waiter[0].set()
            return
        self.on_event(event)

    def run(self) -> None:
        while True:
            try:
                sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                sock.connect(str(socket_path()))
                sock.sendall(b"subscribe\n")
                with self._lock:
                    self._sock = sock
                self.on_event({"type": "assistant", "connected": True})
                with sock.makefile("r", encoding="utf-8") as lines:
                    for line in lines:
                        try:
                            self._dispatch(json.loads(line))
                        except ValueError:
                            log.warning("Evento non valido: %r", line)
            except OSError:
                pass
            if self._sock is not None:
                with self._lock:
                    self._sock = None
                self.on_event({"type": "assistant", "connected": False})
            time.sleep(2)
