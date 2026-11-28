"""Scaricamento dei modelli vocali offline (al primo avvio, per tenere piccola la ISO).

Uso da terminale: kosmora-download-models
Le righe che iniziano con "# " sono lette dalla barra di avanzamento di zenity.
"""

from __future__ import annotations

import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path
from typing import Callable

from .config import MODELS_DIR, Config

VOSK_URL = "https://alphacephei.com/vosk/models/{name}.zip"
PIPER_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main/{lang}/{locale}/{speaker}/{quality}/{voice}{ext}"


def vosk_path(cfg: Config) -> Path:
    return MODELS_DIR / "vosk" / cfg.vosk_model


def voice_path(cfg: Config) -> Path:
    return MODELS_DIR / "piper" / f"{cfg.voice}.onnx"


def whisper_dir() -> Path:
    return MODELS_DIR / "whisper"


def piper_urls(voice: str) -> list[str]:
    """'it_IT-paola-medium' -> URL di .onnx e .onnx.json su Hugging Face."""
    locale, speaker, quality = voice.split("-", 2)
    lang = locale.split("_")[0]
    return [
        PIPER_URL.format(lang=lang, locale=locale, speaker=speaker, quality=quality, voice=voice, ext=ext)
        for ext in (".onnx", ".onnx.json")
    ]


def _download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(url, timeout=60) as resp, tmp.open("wb") as fh:
        shutil.copyfileobj(resp, fh, length=1 << 20)
    tmp.replace(dest)


def ensure_models(cfg: Config, progress: Callable[[str], None]) -> None:
    if not vosk_path(cfg).is_dir():
        progress("Scarico il riconoscimento della parola di attivazione...")
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / "vosk.zip"
            _download(VOSK_URL.format(name=cfg.vosk_model), archive)
            with zipfile.ZipFile(archive) as zf:
                zf.extractall(vosk_path(cfg).parent)

    if not voice_path(cfg).exists():
        progress(f"Scarico la voce ({cfg.voice})...")
        onnx_url, json_url = piper_urls(cfg.voice)
        _download(json_url, voice_path(cfg).with_suffix(".onnx.json"))
        _download(onnx_url, voice_path(cfg))

    progress(f"Scarico il riconoscimento vocale (Whisper {cfg.whisper_model})...")
    from faster_whisper.utils import download_model

    download_model(cfg.whisper_model, cache_dir=str(whisper_dir()))
    progress("Modelli pronti.")


def models_ready(cfg: Config) -> bool:
    return vosk_path(cfg).is_dir() and voice_path(cfg).exists()


def main() -> int:
    def progress(msg: str) -> None:
        print(f"# {msg}", flush=True)

    try:
        ensure_models(Config.load(), progress)
    except Exception as exc:
        print(f"# Errore: {exc}", flush=True)
        print(f"Errore durante il download: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
