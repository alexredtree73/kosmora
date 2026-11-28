"""Trascrizione vocale offline con faster-whisper."""

from __future__ import annotations

from pathlib import Path

import numpy as np

# Frasi che Whisper "inventa" sul silenzio o sul rumore (note soprattutto in italiano)
HALLUCINATIONS = (
    "sottotitoli a cura di",
    "sottotitoli creati dalla comunità",
    "amara.org",
    "grazie per la visione",
    "iscriviti al canale",
)


def clean_transcript(text: str) -> str:
    text = text.strip()
    if any(h in text.lower() for h in HALLUCINATIONS):
        return ""
    return text


class Transcriber:
    def __init__(self, model_size: str, language: str, download_root: Path):
        from faster_whisper import WhisperModel

        self.language = language
        self.model = WhisperModel(
            model_size, device="cpu", compute_type="int8", download_root=str(download_root)
        )

    def transcribe(self, audio: np.ndarray) -> str:
        segments, _info = self.model.transcribe(
            audio,
            language=self.language,
            beam_size=1,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        return clean_transcript(" ".join(s.text.strip() for s in segments))
