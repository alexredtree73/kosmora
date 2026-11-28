"""Configurazione dell'assistente: ~/.config/kosmora/config.toml e secrets.env."""

from __future__ import annotations

import os
import tomllib
from dataclasses import asdict, dataclass, field, fields
from pathlib import Path


def _xdg(var: str, default: str) -> Path:
    return Path(os.environ.get(var) or Path.home() / default)


CONFIG_DIR = _xdg("XDG_CONFIG_HOME", ".config") / "kosmora"
DATA_DIR = _xdg("XDG_DATA_HOME", ".local/share") / "kosmora"
CONFIG_FILE = CONFIG_DIR / "config.toml"
SECRETS_FILE = CONFIG_DIR / "secrets.env"
PROFILE_FILE = CONFIG_DIR / "utente.md"
MODELS_DIR = DATA_DIR / "models"


@dataclass
class Config:
    name: str = "Kosmora"
    language: str = "it"
    wake_words: list[str] = field(default_factory=lambda: ["ehi kosmora", "ok kosmora"])
    provider: str = "anthropic"      # vedi providers.PROVIDERS
    model: str = "claude-haiku-5-5"  # veloce: ideale per la voce
    max_tokens: int = 1024
    web_search: bool = True
    whisper_model: str = "base"  # tiny | base | small | medium
    vosk_model: str = "vosk-model-small-it-0.22"
    voice: str = "it_IT-paola-medium"
    voice_pitch: float = 0.9   # <1 = più grave (la voce calma e misurata di Kosmora)
    voice_speed: float = 0.9   # <1 = più lenta
    confirm_timeout: int = 30  # secondi per confermare un'azione

    @classmethod
    def load(cls, path: Path | None = None) -> "Config":
        path = path or CONFIG_FILE
        if not path.exists():
            return cls()
        with path.open("rb") as fh:
            data = tomllib.load(fh)
        flat: dict = {}
        for section in data.values():
            if isinstance(section, dict):
                flat.update(section)
        known = {f.name for f in fields(cls)}
        return cls(**{k: v for k, v in flat.items() if k in known})

    def save(self, path: Path | None = None) -> None:
        path = path or CONFIG_FILE
        path.parent.mkdir(parents=True, exist_ok=True)
        lines = ["# Configurazione di Kosmora (rigenerata da kosmora-firstboot)", "[assistant]"]
        for key, value in asdict(self).items():
            lines.append(f"{key} = {_toml_value(value)}")
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _toml_value(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, list):
        return "[" + ", ".join(_toml_value(v) for v in value) + "]"
    escaped = str(value).replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def save_secret(name: str, value: str, path: Path | None = None) -> None:
    """Aggiunge o sostituisce NOME=valore in secrets.env, leggibile solo dall'utente (permessi 600)."""
    path = path or SECRETS_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = [l for l in (path.read_text().splitlines() if path.exists() else []) if not l.startswith(name + "=")]
    lines.append(f"{name}={value.strip()}")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as fh:
        fh.write("\n".join(lines) + "\n")
    os.chmod(path, 0o600)
    os.environ[name] = value.strip()


def read_secret(name: str, path: Path | None = None) -> str | None:
    path = path or SECRETS_FILE
    if not path.exists():
        return None
    for line in path.read_text().splitlines():
        if line.startswith(name + "="):
            return line.partition("=")[2].strip()
    return None


def save_api_key(key: str, path: Path | None = None, env: str = "ANTHROPIC_API_KEY") -> None:
    save_secret(env, key, path)


def load_profile(path: Path | None = None) -> str:
    """Il profilo dell'utente (utente.md); vuoto se non esiste ancora."""
    path = path or PROFILE_FILE
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


def load_secrets(path: Path | None = None) -> None:
    """Carica secrets.env nell'ambiente (utile se non avviato da systemd)."""
    path = path or SECRETS_FILE
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip())
