"""Strumenti con cui Claude può agire sul sistema.

Regola di sicurezza: tutto ciò che può modificare il sistema passa da una
conferma esplicita dell'utente sullo schermo. Solo pochi comandi di sola
lettura, senza caratteri speciali della shell, partono senza chiedere.
"""

from __future__ import annotations

import configparser
import os
import platform
import shlex
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .confirm import Confirmer, notify

MAX_OUTPUT = 4000

# Comandi di sola lettura eseguibili senza conferma
SAFE_COMMANDS = {
    "ls", "df", "free", "uptime", "date", "whoami", "hostname", "uname",
    "lsblk", "lscpu", "lsusb", "lspci", "id", "pwd", "echo", "cal",
}
SHELL_METACHARS = set(";&|<>`$(){}[]*?!~\\\n'\"")

DESKTOP_DIRS = [
    Path.home() / ".local/share/applications",
    Path("/usr/local/share/applications"),
    Path("/usr/share/applications"),
]

TOOL_SPECS: list[dict] = [
    {
        "name": "run_command",
        "description": (
            "Esegue un comando bash sul computer dell'utente e restituisce l'output. "
            "Per comandi che modificano il sistema l'utente vede una finestra di conferma. "
            "Per operazioni da amministratore usa 'pkexec' (chiede la password in modo grafico), mai 'sudo'. "
            "Non usare comandi interattivi."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "command": {"type": "string", "description": "Il comando bash da eseguire"},
                "reason": {"type": "string", "description": "Spiegazione breve, in italiano, mostrata all'utente"},
            },
            "required": ["command", "reason"],
        },
    },
    {
        "name": "open_application",
        "description": (
            "Apre un'applicazione di Kosmora per nome. App di sistema: 'Archivio' (file e cartelle), "
            "'Note' (appunti), 'Orizzonte' (browser web), 'Sistema' (impostazioni). "
            "Puoi anche aprire una costellazione salvata dall'utente scrivendo 'costellazione <nome>'."
        ),
        "input_schema": {
            "type": "object",
            "properties": {"name": {"type": "string"}},
            "required": ["name"],
        },
    },
    {
        "name": "open_url",
        "description": "Apre un indirizzo web (http o https) nel browser predefinito.",
        "input_schema": {
            "type": "object",
            "properties": {"url": {"type": "string"}},
            "required": ["url"],
        },
    },
    {
        "name": "set_volume",
        "description": "Imposta il volume delle casse (0-150) oppure attiva/disattiva il muto.",
        "input_schema": {
            "type": "object",
            "properties": {
                "percent": {"type": "integer", "minimum": 0, "maximum": 150},
                "mute": {"type": "boolean"},
            },
        },
    },
    {
        "name": "system_info",
        "description": "Restituisce informazioni sul computer: sistema, memoria, disco, batteria, rete.",
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "agents_overview",
        "description": "Stato degli agenti di Kosmora (es. Posta): cosa hanno trovato e quante azioni attendono l'approvazione dell'utente.",
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "run_agent",
        "description": "Fa lavorare subito un agente (es. 'posta' per controllare la posta). Le sue proposte andranno in approvazione.",
        "input_schema": {"type": "object", "properties": {"agent": {"type": "string"}}, "required": ["agent"]},
    },
    {
        "name": "propose_profile_update",
        "description": (
            "Propone di aggiungere al profilo dell'utente (utente.md) un'informazione stabile e utile "
            "(una preferenza, un progetto, un orario). L'utente vede la proposta e decide. "
            "Mai dati sensibili né cose che l'utente ha chiesto di non ricordare."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "fact": {"type": "string", "description": "L'informazione, in una frase breve in prima persona dell'utente"},
                "reason": {"type": "string", "description": "Perché è utile ricordarla"},
            },
            "required": ["fact"],
        },
    },
    {
        "name": "show_notification",
        "description": "Mostra una notifica sul desktop (utile per testi lunghi da leggere, es. un elenco).",
        "input_schema": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "body": {"type": "string"}},
            "required": ["title"],
        },
    },
]


@dataclass
class ToolResult:
    text: str
    error: bool = False


def is_safe_command(command: str) -> bool:
    """Vero solo per comandi semplici di sola lettura, senza pipe, redirect o variabili."""
    if not command.strip() or any(ch in SHELL_METACHARS for ch in command):
        return False
    try:
        parts = shlex.split(command)
    except ValueError:
        return False
    return bool(parts) and parts[0] in SAFE_COMMANDS


def _truncate(text: str) -> str:
    text = text.strip()
    return text if len(text) <= MAX_OUTPUT else text[:MAX_OUTPUT] + "\n[...output troncato]"


class ToolExecutor:
    def __init__(self, confirmer: Confirmer, runner: Callable = subprocess.run, hub=None, core=None):
        self.confirmer = confirmer
        self.core = core
        self.hub = hub   # se la Kosmora Shell è collegata, le app si aprono lì
        self.runner = runner
        self._handlers = {
            "run_command": self.run_command,
            "open_application": self.open_application,
            "open_url": self.open_url,
            "set_volume": self.set_volume,
            "system_info": self.system_info,
            "show_notification": self.show_notification,
            "propose_profile_update": self.propose_profile_update,
            "agents_overview": self.agents_overview,
            "run_agent": self.run_agent,
        }

    def run(self, name: str, args: dict) -> ToolResult:
        handler = self._handlers.get(name)
        if handler is None:
            return ToolResult(f"Strumento sconosciuto: {name}", error=True)
        try:
            return handler(**(args or {}))
        except TypeError as exc:
            return ToolResult(f"Parametri non validi: {exc}", error=True)
        except Exception as exc:  # non far cadere l'assistente per un errore di uno strumento
            return ToolResult(f"Errore: {exc}", error=True)

    # --- strumenti ---------------------------------------------------------

    def run_command(self, command: str, reason: str = "") -> ToolResult:
        if is_safe_command(command):
            argv = shlex.split(command)
        else:
            text = f"Kosmora vuole eseguire un comando. Motivo: {reason or 'non indicato'}"
            if not self.confirmer.ask("Conferma azione", text, command=command):
                return ToolResult("L'utente NON ha autorizzato il comando. Non riprovare senza chiederglielo.", error=True)
            argv = ["bash", "-c", command]
        proc = self.runner(argv, capture_output=True, text=True, timeout=120)
        out = (proc.stdout or "") + (("\n[stderr]\n" + proc.stderr) if proc.stderr else "")
        return ToolResult(_truncate(f"exit code {proc.returncode}\n{out}"), error=proc.returncode != 0)

    def _shell(self) -> bool:
        return self.hub is not None and self.hub.has_shell

    def open_application(self, name: str) -> ToolResult:
        if self._shell():
            self.hub.publish({"type": "open_app", "query": name})
            return ToolResult(f"Ho chiesto alla shell di aprire '{name}'.")
        desktop_id = find_application(name)
        if not desktop_id:
            return ToolResult(f"Nessuna applicazione trovata per '{name}'.", error=True)
        subprocess.Popen(["gtk-launch", desktop_id], start_new_session=True,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return ToolResult(f"Aperta: {desktop_id}")

    def open_url(self, url: str) -> ToolResult:
        if not url.startswith(("http://", "https://")):
            return ToolResult("Sono ammessi solo indirizzi http o https.", error=True)
        if self._shell():
            self.hub.publish({"type": "open_app", "query": "orizzonte", "args": {"url": url}})
            return ToolResult(f"Aperto {url} in Orizzonte")
        subprocess.Popen(["xdg-open", url], start_new_session=True,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return ToolResult(f"Aperto {url}")

    def set_volume(self, percent: int | None = None, mute: bool | None = None) -> ToolResult:
        if mute is not None:
            self.runner(["pactl", "set-sink-mute", "@DEFAULT_SINK@", "1" if mute else "0"], check=False)
        if percent is not None:
            percent = max(0, min(150, int(percent)))
            self.runner(["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{percent}%"], check=False)
        return ToolResult("Volume aggiornato.")

    def system_info(self) -> ToolResult:
        info = [f"Sistema: {platform.platform()}", f"Utente: {os.environ.get('USER', '?')}"]
        try:
            meminfo = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
            info.append(f"RAM totale: {meminfo['MemTotal'].strip()}, disponibile: {meminfo['MemAvailable'].strip()}")
        except (OSError, KeyError, ValueError):
            pass
        du = shutil.disk_usage("/")
        info.append(f"Disco /: {du.free // 2**30} GB liberi su {du.total // 2**30} GB")
        for bat in Path("/sys/class/power_supply").glob("BAT*"):
            try:
                info.append(f"Batteria: {(bat / 'capacity').read_text().strip()}% ({(bat / 'status').read_text().strip()})")
            except OSError:
                pass
        if shutil.which("nmcli"):
            proc = self.runner(["nmcli", "-t", "-f", "DEVICE,STATE,CONNECTION", "device"],
                               capture_output=True, text=True, check=False)
            info.append("Rete:\n" + (proc.stdout or "").strip())
        return ToolResult(_truncate("\n".join(info)))

    def agents_overview(self) -> ToolResult:
        if self.core is None:
            return ToolResult("Nessun agente attivo.")
        lines = []
        for a in self.core.agents.values():
            state = "da configurare" if not a.configured() else a.status
            lines.append(f"{a.name}: {state}. {a.summary or 'Nessun risultato ancora'}. "
                         f"In attesa di approvazione: {len(self.core.pending(a.id))}.")
        return ToolResult("\n".join(lines) or "Nessun agente installato.")

    def run_agent(self, agent: str) -> ToolResult:
        if self.core is None:
            return ToolResult("Nessun agente attivo.", error=True)
        try:
            self.core.run_agent(agent.strip().lower())
        except ValueError as exc:
            return ToolResult(str(exc), error=True)
        if self._shell():
            self.hub.publish({"type": "open_app", "query": agent})
        return ToolResult(f"L'agente {agent} è al lavoro; le proposte appariranno nella sua superficie.")

    def propose_profile_update(self, fact: str, reason: str = "") -> ToolResult:
        from .profile import append_fact

        fact = " ".join(str(fact).split())[:300]
        text = f"Kosmora vorrebbe ricordare nel tuo profilo: «{fact}»" + (f"\nMotivo: {reason}" if reason else "")
        if not self.confirmer.ask("Aggiornare il profilo?", text):
            return ToolResult("L'utente non vuole che questa informazione venga ricordata. Non riproporla.")
        append_fact(fact)
        return ToolResult("Aggiunto al profilo.")

    def show_notification(self, title: str, body: str = "") -> ToolResult:
        if self._shell():
            self.hub.publish({"type": "notify", "title": title, "body": body})
        else:
            notify(title, body)
        return ToolResult("Notifica mostrata.")


def find_application(query: str, dirs: list[Path] = DESKTOP_DIRS) -> str | None:
    """Trova il file .desktop che meglio corrisponde a `query`. Restituisce l'id (es. 'firefox-esr')."""
    query = query.lower().strip()
    best: tuple[int, str] | None = None
    for directory in dirs:
        if not directory.is_dir():
            continue
        for path in directory.glob("*.desktop"):
            parser = configparser.ConfigParser(interpolation=None, strict=False)
            try:
                parser.read(path, encoding="utf-8")
                entry = parser["Desktop Entry"]
            except (configparser.Error, KeyError, UnicodeDecodeError):
                continue
            if entry.get("NoDisplay", "false").lower() == "true":
                continue
            names = [v.lower() for k, v in entry.items() if k.startswith(("name", "genericname"))]
            keywords = " ".join(v.lower() for k, v in entry.items() if k.startswith("keywords"))
            if query in names or query == path.stem.lower():
                score = 3
            elif any(query in n for n in names):
                score = 2
            elif query in keywords or query in path.stem.lower():
                score = 1
            else:
                continue
            if best is None or score > best[0]:
                best = (score, path.stem)
    return best[1] if best else None
