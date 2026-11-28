"""Sintesi vocale offline: Piper (voce naturale), con espeak-ng come riserva."""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
from pathlib import Path

log = logging.getLogger(__name__)

_URL = re.compile(r"https?://\S+")
_MARKDOWN = re.compile(r"[*_#`>|~]+")


def clean_for_speech(text: str) -> str:
    """Toglie ciò che non va letto ad alta voce (markdown, link)."""
    text = _URL.sub("il link che ti ho mostrato", text)
    text = _MARKDOWN.sub(" ", text)
    text = re.sub(r"^\s*[-•]\s+", "", text, flags=re.MULTILINE)
    return " ".join(text.split())


class Speaker:
    """La voce di Kosmora: calma, misurata, un po' più grave del normale.

    Il tono si abbassa riproducendo l'audio a una frequenza minore (pitch < 1);
    la lentezza si regola con length_scale di Piper, compensando il rallentamento
    dovuto al cambio di tono, così velocità e tono restano indipendenti.
    """

    def __init__(self, voice_path: Path | None, language: str = "it", pitch: float = 0.9, speed: float = 0.9):
        self.language = language
        self.pitch = min(1.3, max(0.6, pitch))
        self.speed = min(1.5, max(0.5, speed))
        self.voice = None
        if voice_path and voice_path.exists():
            try:
                from piper import PiperVoice

                self.voice = PiperVoice.load(str(voice_path))
            except Exception:
                log.exception("Impossibile caricare la voce Piper, uso espeak-ng")

    def speak(self, text: str) -> None:
        text = clean_for_speech(text)
        if not text:
            return
        if self.voice is not None:
            try:
                import sounddevice as sd

                audio, rate = self._synthesize(text)
                sd.play(audio, int(rate * self.pitch))
                sd.wait()
                return
            except Exception:
                log.exception("Errore di Piper, uso espeak-ng")
        if shutil.which("espeak-ng"):
            subprocess.run(["espeak-ng", "-v", self.language, "-p", str(int(50 * self.pitch * 0.8)),
                            "-s", str(int(165 * self.speed)), text], check=False)
        else:
            log.warning("Nessuna sintesi vocale disponibile. Testo: %s", text)

    def _synthesize(self, text: str):
        import numpy as np

        from piper.config import SynthesisConfig

        syn = SynthesisConfig(length_scale=self.pitch / self.speed)
        chunks = list(self.voice.synthesize(text, syn_config=syn))  # piper-tts >= 1.3: sequenza di AudioChunk
        audio = np.concatenate([c.audio_int16_array for c in chunks])
        return audio, chunks[0].sample_rate
