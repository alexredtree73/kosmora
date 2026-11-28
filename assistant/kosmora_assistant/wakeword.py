"""Parola di attivazione ("ehi Kosmora") riconosciuta offline con Vosk."""

from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .audio import Microphone

RATE = 16000  # deve coincidere con audio.RATE
log = logging.getLogger(__name__)


# Parole inventate che il modello italiano di Vosk non conosce: le riconosciamo attraverso
# sequenze di parole italiane che suonano uguali ("ehi kosmora" ≈ "ehi cosmo ora").
ALIASES = {"kosmora": ["cosmo ora", "cosmo ra", "cos mora", "cosmora"]}


def expand_phrases(phrases: list[str]) -> list[str]:
    out: list[str] = []
    for phrase in phrases:
        phrase = " ".join(phrase.lower().split())
        variants = [phrase]
        for word, sounds in ALIASES.items():
            if word in phrase.split():
                variants += [phrase.replace(word, s) for s in sounds]
        out += [v for v in variants if v not in out]
    return out


def matches_wake(text: str, phrases: list[str]) -> bool:
    text = " ".join(text.lower().split())
    return bool(text) and any(p in text for p in expand_phrases(phrases))


class WakeWordDetector:
    def __init__(self, model_path: Path, phrases: list[str]):
        from vosk import KaldiRecognizer, Model, SetLogLevel

        SetLogLevel(-1)
        self.phrases = expand_phrases(phrases)
        self._model = Model(str(model_path))
        # La grammatica limita Vosk alle sole frasi di attivazione: più preciso e leggero.
        grammar = json.dumps(self.phrases + ["[unk]"], ensure_ascii=False)
        self._recognizer = KaldiRecognizer(self._model, RATE, grammar)

    def wait(self, mic: "Microphone", trigger: threading.Event) -> str:
        """Blocca finché non sente la parola di attivazione ("wake") o arriva Super+Spazio ("trigger")."""
        mic.flush()
        self._recognizer.Reset()
        while True:
            if trigger.is_set():
                trigger.clear()
                return "trigger"
            data = mic.read(timeout=0.2)
            if data is None:
                continue
            if self._recognizer.AcceptWaveform(data):
                text = json.loads(self._recognizer.Result()).get("text", "")
            else:
                text = json.loads(self._recognizer.PartialResult()).get("partial", "")
            if matches_wake(text, self.phrases):
                log.info("Parola di attivazione: %s", text)
                self._recognizer.Reset()
                return "wake"
