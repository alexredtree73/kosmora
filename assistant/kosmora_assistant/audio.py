"""Microfono, registrazione di una frase e segnali acustici."""

from __future__ import annotations

import queue

import numpy as np
import sounddevice as sd

RATE = 16000
BLOCK = 1600  # 100 ms


class Microphone:
    """Flusso continuo dal microfono predefinito (PipeWire) a blocchi di 100 ms, int16 mono."""

    def __init__(self):
        self._queue: queue.Queue[bytes] = queue.Queue(maxsize=300)
        self._stream: sd.RawInputStream | None = None

    def __enter__(self) -> "Microphone":
        self._stream = sd.RawInputStream(
            samplerate=RATE, blocksize=BLOCK, dtype="int16", channels=1, callback=self._callback
        )
        self._stream.start()
        return self

    def __exit__(self, *exc) -> None:
        if self._stream is not None:
            self._stream.stop()
            self._stream.close()

    def _callback(self, indata, frames, time_info, status) -> None:
        try:
            self._queue.put_nowait(bytes(indata))
        except queue.Full:
            pass

    def read(self, timeout: float = 0.5) -> bytes | None:
        try:
            return self._queue.get(timeout=timeout)
        except queue.Empty:
            return None

    def flush(self) -> None:
        """Scarta l'audio accumulato (es. mentre Kosmora stava parlando)."""
        while not self._queue.empty():
            try:
                self._queue.get_nowait()
            except queue.Empty:
                break


def rms(block: bytes) -> float:
    samples = np.frombuffer(block, dtype=np.int16).astype(np.float32)
    return float(np.sqrt(np.mean(samples**2))) if samples.size else 0.0


def record_utterance(
    mic: Microphone,
    max_seconds: float = 12.0,
    start_timeout: float = 5.0,
    silence_seconds: float = 1.0,
) -> np.ndarray | None:
    """Registra finché l'utente parla; si ferma dopo `silence_seconds` di silenzio.

    Restituisce l'audio float32 a 16 kHz, oppure None se l'utente non ha detto niente.
    """
    block_s = BLOCK / RATE
    blocks: list[bytes] = []
    noise_levels: list[float] = []
    speaking = False
    silent_for = 0.0
    elapsed = 0.0

    while elapsed < max_seconds:
        block = mic.read(timeout=1.0)
        if block is None:
            continue
        elapsed += block_s
        level = rms(block)
        if len(noise_levels) < 3:  # i primi 300 ms servono a misurare il rumore di fondo
            noise_levels.append(level)
            blocks.append(block)
            continue
        threshold = max(np.median(noise_levels) * 2.5, 300.0)
        blocks.append(block)
        if level > threshold:
            speaking, silent_for = True, 0.0
        elif speaking:
            silent_for += block_s
            if silent_for >= silence_seconds:
                break
        elif elapsed > start_timeout:
            return None

    if not speaking:
        return None
    audio = np.frombuffer(b"".join(blocks), dtype=np.int16).astype(np.float32) / 32768.0
    return audio


def beep(freq: float = 880.0, seconds: float = 0.12, volume: float = 0.25) -> None:
    """Segnale "ti sto ascoltando"."""
    rate = 22050
    t = np.linspace(0, seconds, int(rate * seconds), endpoint=False)
    envelope = np.minimum(1.0, np.minimum(t, seconds - t) * 40)  # niente click
    tone = (np.sin(2 * np.pi * freq * t) * envelope * volume).astype(np.float32)
    sd.play(tone, rate)
    sd.wait()
