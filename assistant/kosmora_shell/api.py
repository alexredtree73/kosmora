"""Le funzioni di sistema che la Kosmora Shell può chiamare (file, impostazioni, stato, sessione).

Niente GTK qui: questo modulo si può testare da solo. L'host (host.py) inoltra le chiamate
JavaScript "fs.list", "system.status"... ai metodi fs_list, system_status...
"""

from __future__ import annotations

import base64
import json
import mimetypes
import os
import platform
import re
import shutil
import socket
import subprocess
import time
from dataclasses import asdict
from datetime import datetime
from pathlib import Path
from typing import Callable
from urllib.parse import quote

from kosmora_assistant import config as _cfg
from kosmora_assistant.config import CONFIG_DIR, Config, read_secret, save_secret
from kosmora_assistant.profile import QUESTIONS, build_profile, save_profile
from kosmora_assistant.providers import PROVIDERS, key_env, provider_list

MAX_TEXT = 5 * 1024 * 1024
MAX_DATAURL = 20 * 1024 * 1024
POWER = {
    "poweroff": ["systemctl", "poweroff"],
    "reboot": ["systemctl", "reboot"],
    "suspend": ["systemctl", "suspend"],
}


class ApiError(Exception):
    """Errore mostrato all'utente così com'è (in italiano)."""


def is_live_session() -> bool:
    try:
        return "boot=live" in Path("/proc/cmdline").read_text().split()
    except OSError:
        return False


class Api:
    def __init__(
        self,
        ui_root: Path,
        home: Path | None = None,
        emit: Callable[[dict], None] = lambda event: None,
        runner: Callable = subprocess.run,
        assistant=None,
        on_logout: Callable[[], None] = lambda: None,
    ):
        self.ui_root = Path(ui_root)
        self.home = (home or Path.home()).resolve()
        self.emit = emit
        self.run = runner
        self.assistant = assistant          # AssistantLink (o None nei test)
        self.on_logout = on_logout
        self.kv_file = CONFIG_DIR / "shell.json"

    # ================================================================ dispatch
    def call(self, method: str, params: dict):
        # solo nomi "gruppo.azione": così l'host può intercettare con certezza i metodi che chiedono
        # una conferma di sistema (es. "agents.approve") senza vie traverse come "agents_approve"
        if not re.fullmatch(r"[a-z]+\.[A-Za-z]+", str(method)):
            raise ApiError(f"Metodo sconosciuto: {method}")
        name = method.replace(".", "_")
        fn = getattr(self, name, None)
        if fn is None or name.startswith("_") or not callable(fn) or name == "call":
            raise ApiError(f"Metodo sconosciuto: {method}")
        return fn(**(params or {}))

    # ================================================================ file (solo nella home)
    def _resolve(self, path: str) -> Path:
        p = str(path or "").strip()
        if p in ("~", ""):
            rel = ""
        elif p.startswith("~/"):
            rel = p[2:]
        elif p.startswith("/"):
            rel = None
        else:
            rel = p
        full = Path(p).resolve() if rel is None else (self.home / rel).resolve()
        if full != self.home and self.home not in full.parents:
            raise ApiError("Le app possono accedere solo alla tua cartella personale.")
        return full

    def _rel(self, full: Path) -> str:
        return str(full.relative_to(self.home)) if full != self.home else ""

    def fs_list(self, path: str = "") -> list[dict]:
        folder = self._resolve(path)
        if not folder.is_dir():
            raise ApiError("Cartella inesistente.")
        out = []
        for entry in folder.iterdir():
            try:
                st = entry.stat()
            except OSError:
                continue
            out.append({
                "name": entry.name, "path": self._rel(entry), "dir": entry.is_dir(),
                "size": 0 if entry.is_dir() else st.st_size, "mtime": st.st_mtime,
            })
        return out

    def fs_read(self, path: str) -> str:
        f = self._resolve(path)
        if not f.is_file():
            raise ApiError("File non trovato.")
        if f.stat().st_size > MAX_TEXT:
            raise ApiError("File troppo grande da aprire come testo.")
        return f.read_text(encoding="utf-8", errors="replace")

    def fs_readDataUrl(self, path: str) -> str:
        f = self._resolve(path)
        if not f.is_file():
            raise ApiError("File non trovato.")
        if f.stat().st_size > MAX_DATAURL:
            raise ApiError("File troppo grande per l'anteprima.")
        mime = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        return f"data:{mime};base64," + base64.b64encode(f.read_bytes()).decode()

    def fs_write(self, path: str, text: str) -> dict:
        f = self._resolve(path)
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_name(f".{f.name}.kosmora-tmp")
        tmp.write_text(str(text), encoding="utf-8")
        tmp.replace(f)                       # scrittura atomica: niente file a metà
        return {}

    def fs_mkdir(self, path: str) -> dict:
        self._resolve(path).mkdir(parents=True, exist_ok=True)
        return {}

    def fs_rename(self, path: str, to: str) -> dict:
        src, dst = self._resolve(path), self._resolve(to)
        if src == self.home:
            raise ApiError("Non si può rinominare la cartella personale.")
        if dst.exists():
            raise ApiError("Esiste già un elemento con questo nome.")
        src.rename(dst)
        return {}

    def fs_trash(self, path: str) -> dict:
        """Sposta nel cestino secondo lo standard freedesktop (recuperabile)."""
        src = self._resolve(path)
        if src == self.home:
            raise ApiError("Non si può cestinare la cartella personale.")
        if not src.exists():
            raise ApiError("File non trovato.")
        trash = self.home / ".local/share/Trash"
        (trash / "files").mkdir(parents=True, exist_ok=True)
        (trash / "info").mkdir(parents=True, exist_ok=True)
        name, n = src.name, 1
        while (trash / "files" / name).exists():
            n += 1
            name = f"{src.stem}.{n}{src.suffix}"
        (trash / "info" / f"{name}.trashinfo").write_text(
            f"[Trash Info]\nPath={quote(str(src))}\nDeletionDate={datetime.now().strftime('%Y-%m-%dT%H:%M:%S')}\n"
        )
        shutil.move(str(src), trash / "files" / name)
        return {}

    # ================================================================ archivio chiave/valore della shell
    def _kv(self) -> dict:
        try:
            return json.loads(self.kv_file.read_text())
        except (OSError, ValueError):
            return {}

    def kv_get(self, key: str):
        return self._kv().get(key)

    def kv_set(self, key: str, value) -> dict:
        data = self._kv()
        data[key] = value
        self.kv_file.parent.mkdir(parents=True, exist_ok=True)
        self.kv_file.write_text(json.dumps(data, ensure_ascii=False, indent=1))
        return {}

    # ================================================================ app
    def apps_list(self) -> list[dict]:
        apps = []
        roots = [self.ui_root / "apps"]
        for root in roots:
            for manifest in sorted(root.glob("*/manifest.json")):
                try:
                    data = json.loads(manifest.read_text())
                except (OSError, ValueError):
                    continue
                data["id"] = manifest.parent.name
                apps.append(data)
        order = {"posta": 0, "archivio": 1, "note": 2, "orizzonte": 3, "sistema": 4}
        return sorted(apps, key=lambda a: (order.get(a["id"], 99), a.get("name", "")))

    # ================================================================ sistema
    def _out(self, argv: list[str]) -> str:
        if not shutil.which(argv[0]):
            return ""
        try:
            return self.run(argv, capture_output=True, text=True, timeout=5).stdout or ""
        except (OSError, subprocess.SubprocessError):
            return ""

    def system_status(self) -> dict:
        battery = None
        for bat in Path("/sys/class/power_supply").glob("BAT*"):
            try:
                battery = {
                    "percent": int((bat / "capacity").read_text().strip()),
                    "charging": (bat / "status").read_text().strip() in ("Charging", "Full"),
                }
            except (OSError, ValueError):
                pass
        network = {"connected": False, "name": ""}
        for line in self._out(["nmcli", "-t", "-f", "NAME,TYPE", "connection", "show", "--active"]).splitlines():
            name, _, kind = line.rpartition(":")
            if kind and kind != "loopback":
                network = {"connected": True, "name": name.replace("\\:", ":")}
                break
        volume = None
        for token in self._out(["pactl", "get-sink-volume", "@DEFAULT_SINK@"]).split():
            if token.endswith("%"):
                volume = int(token[:-1])
                break
        return {
            "time": time.time(), "battery": battery, "network": network, "volume": volume,
            "assistant": bool(self.assistant and self.assistant.connected),
        }

    def system_setVolume(self, percent: int) -> dict:
        percent = max(0, min(150, int(percent)))
        self._out(["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{percent}%"])
        return {"volume": percent}

    def system_power(self, action: str) -> dict:
        if action == "logout":
            self.on_logout()
            return {}
        if action not in POWER:
            raise ApiError("Azione non valida.")
        self.run(POWER[action], check=False)
        return {}

    def system_notify(self, title: str = "", body: str = "") -> dict:
        self.emit({"type": "notify", "title": title, "body": body})
        return {}

    def system_info(self) -> dict:
        info = {"Sistema": "Kosmora 0.4", "Kernel": platform.release(), "Computer": socket.gethostname(),
                "Utente": os.environ.get("USER", "")}
        try:
            mem = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
            info["Memoria"] = f"{int(mem['MemTotal'].split()[0]) // 1024 // 1024 + 1} GB"
        except (OSError, KeyError, ValueError):
            pass
        cpu = next((l.split(":", 1)[1].strip() for l in self._safe_lines("/proc/cpuinfo") if l.startswith("model name")), "")
        if cpu:
            info["Processore"] = cpu
        du = shutil.disk_usage(self.home)
        info["Disco"] = f"{du.free // 2**30} GB liberi su {du.total // 2**30} GB"
        info["Modalità"] = "Prova (live)" if is_live_session() else "Installato"
        return info

    @staticmethod
    def _safe_lines(path: str) -> list[str]:
        try:
            return Path(path).read_text().splitlines()
        except OSError:
            return []

    # ================================================================ configurazione dell'assistente
    def _has_key(self) -> bool:
        cfg = Config.load()
        env = key_env(cfg.provider)
        return env is None or bool(read_secret(env))

    def config_get(self) -> dict:
        data = asdict(Config.load())
        data["api_key_set"] = self._has_key()
        return data

    def config_set(self, values: dict) -> dict:
        values = dict(values or {})
        key = values.pop("api_key", None)
        cfg = Config.load()
        if values.get("provider") and values["provider"] not in PROVIDERS:
            raise ApiError("Provider sconosciuto.")
        provider = values.get("provider", cfg.provider)
        if key:
            self._check_key(key, provider)
            save_secret(key_env(provider) or "UNUSED_KEY", key)
        for k, v in values.items():
            if hasattr(cfg, k):
                setattr(cfg, k, type(getattr(cfg, k))(v) if not isinstance(getattr(cfg, k), list) else list(v))
        cfg.save()
        self.restart_assistant()
        return {"ok": True}

    def restart_assistant(self) -> None:
        if self._has_key() and shutil.which("systemctl"):
            self.run(["systemctl", "--user", "restart", "kosmora-assistant.service"], check=False)

    # ================================================================ scelta dell'AI e profilo
    def providers_list(self) -> list[dict]:
        return provider_list()

    def profile_questions(self) -> list[dict]:
        return QUESTIONS

    def profile_build(self, answers: dict) -> str:
        return build_profile(answers)

    def profile_get(self) -> str:
        try:
            return _cfg.PROFILE_FILE.read_text(encoding="utf-8")
        except OSError:
            return ""

    def profile_save(self, text: str) -> dict:
        if len(text or "") > 20000:
            raise ApiError("Il profilo è troppo lungo (massimo 20.000 caratteri).")
        save_profile(text or "")
        return {"ok": True}

    # ================================================================ agenti (Kosmora Core, dentro l'assistente)
    def _core(self, method: str, params: dict | None = None):
        link = self._link()
        try:
            return link.request(method, params or {})
        except (RuntimeError, TimeoutError, OSError) as exc:
            raise ApiError(str(exc)) from exc

    def agents_state(self) -> dict:
        if not (self.assistant and self.assistant.connected):
            return {"agents": [], "pendingTotal": 0, "offline": True}
        return self._core("agents.state")

    def agents_surface(self, agent: str) -> dict:
        return self._core("agents.surface", {"agent": agent})

    def agents_run(self, agent: str) -> dict:
        return self._core("agents.run", {"agent": agent})

    def agents_approve(self, action: str, edits: dict | None = None) -> dict:
        return self._core("agents.approve", {"action": action, "edits": edits or {}})

    def agents_discard(self, action: str) -> dict:
        return self._core("agents.discard", {"action": action})

    def agents_configure(self, agent: str, values: dict) -> dict:
        return self._core("agents.configure", {"agent": agent, "values": values})

    # ================================================================ primo avvio
    def setup_status(self) -> dict:
        return {"configured": _cfg.CONFIG_FILE.exists() and self._has_key(), "live": is_live_session()}

    @staticmethod
    def _check_key(key: str, provider: str = "anthropic") -> str | None:
        """Errore se la chiave è rifiutata; avviso (non bloccante) se non si può verificare."""
        try:
            if provider == "anthropic":
                import anthropic

                anthropic.Anthropic(api_key=key).models.list(limit=1)
            else:
                import openai

                openai.OpenAI(api_key=key, base_url=PROVIDERS[provider].base_url).models.list()
        except Exception as exc:
            if type(exc).__name__ in ("AuthenticationError", "PermissionDeniedError"):
                raise ApiError("La chiave non è valida. Controlla di averla copiata per intero.") from exc
            return "Non ho potuto verificare la chiave (sei offline?). L'ho salvata comunque."
        return None

    def setup_saveKey(self, key: str, provider: str = "anthropic") -> dict:
        info = PROVIDERS.get(provider)
        if info is None or not info.available:
            raise ApiError("Questo provider non è ancora disponibile.")
        cfg = Config.load()
        if cfg.provider != provider:
            cfg.provider, cfg.model = provider, info.default_model
        cfg.save()
        if info.key_env is None:
            return {"ok": True}
        key = (key or "").strip()
        if not key:
            raise ApiError("Incolla la chiave API.")
        warning = self._check_key(key, provider)
        save_secret(info.key_env, key)
        return {"ok": True, "warning": warning}

    def setup_downloadModels(self) -> dict:
        from kosmora_assistant.models import ensure_models

        try:
            ensure_models(Config.load(), lambda msg: self.emit({"type": "setup", "text": msg}))
        except Exception as exc:
            raise ApiError(f"download non riuscito ({type(exc).__name__})") from exc
        return {"ok": True}

    def setup_finish(self) -> dict:
        if not _cfg.CONFIG_FILE.exists():
            Config().save()
        self.start_assistant()
        return {"ok": True}

    def start_assistant(self) -> None:
        if not (self._has_key() and shutil.which("systemctl")):
            return
        env = [v for v in ("WAYLAND_DISPLAY", "DISPLAY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS") if v in os.environ]
        if env:
            self.run(["systemctl", "--user", "import-environment", *env], check=False)
        self.run(["systemctl", "--user", "start", "kosmora-assistant.service"], check=False)

    # ================================================================ sessione
    def session_info(self) -> dict:
        return {"live": is_live_session(), "demo": False, "user": os.environ.get("USER", ""),
                "hostname": socket.gethostname()}

    def session_install(self) -> dict:
        if not is_live_session():
            raise ApiError("Kosmora è già installato.")
        cmd = ["sudo", "-E", "calamares"] if shutil.which("calamares") else None
        if not cmd:
            raise ApiError("Installer non trovato.")
        subprocess.Popen(cmd, start_new_session=True)
        return {}

    # ================================================================ assistente
    def _link(self):
        if not (self.assistant and self.assistant.connected):
            raise ApiError("L'assistente non è attivo.")
        return self.assistant

    def assistant_listen(self) -> dict:
        self._link().send("listen")
        return {}

    def assistant_ask(self, text: str) -> dict:
        self._link().send("ask", {"text": str(text)[:8000]})
        return {}

    # Nota: non esiste "assistant.confirm" per la shell. Le conferme le dà solo lo strato di sistema
    # (host.py → ui/system/overlay.html), così nessuna shell può rispondere al posto dell'utente.

    def agents_describe(self, action: str, edits: dict | None = None) -> dict:
        return self._core("agents.describe", {"action": action, "edits": edits or {}})

    # ================================================================ shell (contratto: docs/CONTRATTO-SHELL.md)
    def shells_list(self) -> list[dict]:
        shells = []
        for manifest in sorted((self.ui_root / "shells").glob("*/manifest.json")):
            try:
                data = json.loads(manifest.read_text())
            except (OSError, ValueError):
                continue
            if data.get("contract") != 1 or not (manifest.parent / "index.html").exists():
                continue   # shell che non dichiara il contratto: non si può scegliere
            data["id"] = manifest.parent.name
            shells.append(data)
        return shells

    def shells_current(self) -> str:
        chosen = self.kv_get("system.shell") or "orbita"
        return chosen if any(s["id"] == chosen for s in self.shells_list()) else "orbita"

    def shells_select(self, id: str) -> dict:  # noqa: A002
        if not any(s["id"] == id for s in self.shells_list()):
            raise ApiError("Shell non trovata.")
        self.kv_set("system.shell", id)
        return {"ok": True, "id": id}
