"""Kosmora Core: il punto unico da cui passano tutti gli agenti.

- ogni agente *propone* azioni; nessuna azione con effetti all'esterno parte senza approvazione
- un registro passo per passo per ogni agente ("guarda cosa sta facendo")
- stato salvato su disco, così proposte e registri sopravvivono a un riavvio
"""

from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Callable

log = logging.getLogger(__name__)

PENDING, DONE, DISCARDED, FAILED = "pending", "done", "discarded", "failed"


@dataclass
class Action:
    id: str
    agent: str
    kind: str
    title: str
    detail: str
    payload: dict
    editable: list[str] = field(default_factory=list)   # campi che l'utente può correggere prima di approvare
    status: str = PENDING
    created: float = field(default_factory=time.time)
    result: str = ""


class Agent:
    """Base degli agenti. Una sottoclasse implementa run() (lavoro) ed execute() (azione approvata)."""

    id = "agent"
    name = "Agente"
    icon = "solo"
    description = ""
    interval_minutes = 0          # 0 = solo su richiesta

    def __init__(self, core: "KosmoraCore"):
        self.core = core
        self.status = "idle"      # idle | running | error | setup
        self.last_run = 0.0
        self.summary = ""
        self.items: list[dict] = []

    # da implementare
    def configured(self) -> bool:
        return True

    def settings(self) -> dict:
        return {}

    def configure(self, values: dict) -> None:
        pass

    def run(self) -> None:
        raise NotImplementedError

    def execute(self, action: Action) -> str:
        raise NotImplementedError

    # comodità
    def log(self, text: str) -> None:
        self.core.log(self.id, text)

    def propose(self, kind: str, title: str, detail: str, payload: dict, editable: list[str] | None = None) -> Action:
        return self.core.propose(self, kind, title, detail, payload, editable or [])

    def surface(self) -> dict:
        return {"id": self.id, "name": self.name, "icon": self.icon, "description": self.description,
                "status": self.status if self.configured() else "setup", "lastRun": self.last_run,
                "summary": self.summary, "items": self.items, "settings": self.settings(),
                "pending": [asdict(a) for a in self.core.pending(self.id)],
                "log": list(self.core.logs.get(self.id, []))}


class KosmoraCore:
    def __init__(self, data_dir: Path, publish: Callable[[dict], None] = lambda e: None):
        self.data_dir = Path(data_dir)
        self.publish = publish
        self.agents: dict[str, Agent] = {}
        self.actions: dict[str, Action] = {}
        self.logs: dict[str, deque] = {}
        self._lock = threading.RLock()
        self._load()

    # ------------------------------------------------------------ persistenza
    @property
    def _file(self) -> Path:
        return self.data_dir / "core.json"

    def _load(self) -> None:
        try:
            data = json.loads(self._file.read_text())
        except (OSError, ValueError):
            return
        for a in data.get("actions", []):
            if a.get("status") == PENDING:
                self.actions[a["id"]] = Action(**a)
        for agent_id, lines in data.get("logs", {}).items():
            self.logs[agent_id] = deque(lines, maxlen=200)

    def _save(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        recent = sorted(self.actions.values(), key=lambda a: a.created)[-300:]
        data = {"actions": [asdict(a) for a in recent], "logs": {k: list(v) for k, v in self.logs.items()}}
        tmp = self._file.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False))
        tmp.replace(self._file)

    # ------------------------------------------------------------ agenti
    def register(self, agent: Agent) -> Agent:
        self.agents[agent.id] = agent
        return agent

    def log(self, agent_id: str, text: str) -> None:
        with self._lock:
            self.logs.setdefault(agent_id, deque(maxlen=200)).append([time.time(), text])
        self.publish({"type": "agent_log", "agent": agent_id, "text": text})

    def pending(self, agent_id: str | None = None) -> list[Action]:
        return sorted((a for a in self.actions.values() if a.status == PENDING and (agent_id is None or a.agent == agent_id)),
                      key=lambda a: a.created)

    def propose(self, agent: Agent, kind, title, detail, payload, editable) -> Action:
        action = Action(uuid.uuid4().hex[:12], agent.id, kind, title, detail, payload, editable)
        with self._lock:
            self.actions[action.id] = action
            self._save()
        self.log(agent.id, f"Proposta: {title}")
        return action

    def changed(self) -> None:
        self.publish({"type": "agents", "state": self.state()})

    def state(self) -> dict:
        return {"agents": [{"id": a.id, "name": a.name, "icon": a.icon,
                            "status": a.status if a.configured() else "setup", "summary": a.summary,
                            "pending": len(self.pending(a.id))} for a in self.agents.values()],
                "pendingTotal": len(self.pending())}

    def run_agent(self, agent_id: str, wait: bool = False) -> dict:
        agent = self._agent(agent_id)
        if not agent.configured():
            raise ValueError("Configura prima l'agente.")
        if agent.status == "running":
            return {"running": True}

        def work():
            agent.status = "running"
            self.changed()
            try:
                agent.run()
                agent.status = "idle"
            except Exception as exc:
                log.exception("Agente %s", agent_id)
                agent.status = "error"
                agent.summary = f"Errore: {exc}"
                self.log(agent_id, f"Errore: {exc}")
            agent.last_run = time.time()
            with self._lock:
                self._save()
            self.changed()

        if wait:
            work()
        else:
            threading.Thread(target=work, daemon=True, name=f"agent-{agent_id}").start()
        return {"running": True}

    def approve(self, action_id: str, edits: dict | None = None) -> dict:
        with self._lock:
            action = self.actions.get(action_id)
            if action is None or action.status != PENDING:
                raise ValueError("Azione non più disponibile.")
            for k, v in (edits or {}).items():
                if k in action.editable:
                    action.payload[k] = v
            action.status = "running"
        agent = self._agent(action.agent)
        self.log(agent.id, f"Approvata: {action.title}")
        try:
            action.result = agent.execute(action) or "Fatto."
            action.status = DONE
        except Exception as exc:
            log.exception("Azione %s", action_id)
            action.result, action.status = f"Non riuscita: {exc}", FAILED
        self.log(agent.id, f"{action.title}: {action.result}")
        with self._lock:
            self._save()
        self.changed()
        return {"status": action.status, "result": action.result}

    def describe(self, action_id: str, edits: dict | None = None) -> dict:
        """Cosa farà esattamente un'azione (con le modifiche dell'utente): lo mostra lo strato di sistema."""
        action = self.actions.get(action_id)
        if action is None or action.status != PENDING:
            raise ValueError("Azione non più disponibile.")
        payload = dict(action.payload)
        payload.update({k: v for k, v in (edits or {}).items() if k in action.editable})
        payload.pop("original", None)
        return {"id": action.id, "agent": self._agent(action.agent).name, "kind": action.kind,
                "title": action.title, "detail": action.detail, "payload": payload}

    def discard(self, action_id: str) -> dict:
        with self._lock:
            action = self.actions.get(action_id)
            if action is None or action.status != PENDING:
                raise ValueError("Azione non più disponibile.")
            action.status = DISCARDED
            self._save()
        self.log(action.agent, f"Scartata: {action.title}")
        self.changed()
        return {"status": DISCARDED}

    def _agent(self, agent_id: str) -> Agent:
        if agent_id not in self.agents:
            raise ValueError(f"Agente sconosciuto: {agent_id}")
        return self.agents[agent_id]

    # ------------------------------------------------------------ chiamate dalla shell
    def call(self, method: str, params: dict):
        p = params or {}
        if method == "agents.state":
            return self.state()
        if method == "agents.surface":
            return self._agent(p.get("agent", "")).surface()
        if method == "agents.run":
            return self.run_agent(p.get("agent", ""))
        if method == "agents.describe":
            return self.describe(p.get("action", ""), p.get("edits"))
        if method == "agents.approve":
            return self.approve(p.get("action", ""), p.get("edits"))
        if method == "agents.discard":
            return self.discard(p.get("action", ""))
        if method == "agents.configure":
            agent = self._agent(p.get("agent", ""))
            agent.configure(p.get("values") or {})
            self.changed()
            return agent.surface()
        raise ValueError(f"Metodo sconosciuto: {method}")

    def start_scheduler(self) -> None:
        def loop():
            while True:
                now = time.time()
                for agent in self.agents.values():
                    due = agent.interval_minutes and now - agent.last_run > agent.interval_minutes * 60
                    if due and agent.configured() and agent.status != "running":
                        self.run_agent(agent.id)
                time.sleep(30)

        threading.Thread(target=loop, daemon=True, name="kosmora-scheduler").start()
