"""Ciclo principale: ascolta (o ricevi testo dalla shell) → capisci → rispondi a voce.

Ogni passaggio viene annunciato alla Kosmora Shell, che lo mostra nel nucleo pulsante.
"""

from __future__ import annotations

import argparse
import logging
import os
import sys

from .brain import Brain
from .config import DATA_DIR, Config, load_secrets
from .confirm import ShellConfirmer, notify
from .ipc import Hub
from .tools import ToolExecutor

log = logging.getLogger("kosmora")


def _friendly_error(exc: Exception) -> str:
    name = type(exc).__name__
    if name == "AuthenticationError":
        return "La chiave API non è valida. Aprimi da Sistema, sezione Kosmora, per inserirne una nuova."
    if name in ("APIConnectionError", "APITimeoutError"):
        return "Non riesco a collegarmi a Claude. Controlla la connessione a internet."
    if name == "RateLimitError":
        return "Ho fatto troppe richieste in poco tempo. Riprova tra un momento."
    return "Si è verificato un errore. Riprova tra poco."


class VoiceLoop:
    def __init__(self, cfg: Config, brain: Brain, hub: Hub):
        self.cfg, self.brain, self.hub = cfg, brain, hub
        self.speaker = None
        self.transcriber = None
        self.detector = None

    def load(self) -> None:
        from .models import ensure_models, models_ready, vosk_path, voice_path, whisper_dir
        from .tts import Speaker

        if not models_ready(self.cfg):
            self.hub.publish({"type": "notify", "title": "Kosmora", "body": "Scarico i modelli vocali…"})
            try:
                ensure_models(self.cfg, log.info)
            except Exception:
                log.exception("Download dei modelli fallito: funziono solo con il testo")
        self.speaker = Speaker(voice_path(self.cfg), self.cfg.language, self.cfg.voice_pitch, self.cfg.voice_speed)
        try:
            from .stt import Transcriber
            from .wakeword import WakeWordDetector

            self.transcriber = Transcriber(self.cfg.whisper_model, self.cfg.language, whisper_dir())
            self.detector = WakeWordDetector(vosk_path(self.cfg), self.cfg.wake_words)
        except Exception:
            log.exception("Riconoscimento vocale non disponibile: funziono solo con il testo")
            self.hub.publish({"type": "notify", "title": "Kosmora",
                              "body": "Il microfono non è disponibile: puoi scrivermi sotto il nucleo."})

    def answer(self, text: str) -> str:
        self.hub.state("thinking")
        try:
            reply = self.brain.handle(text)
        except Exception as exc:
            log.exception("Errore nella richiesta a Claude")
            reply = _friendly_error(exc)
        log.info("Kosmora: %s", reply)
        self.hub.publish({"type": "reply", "text": reply})
        self.hub.state("speaking")
        self.speaker.speak(reply)
        self.hub.state("idle")
        return reply

    def run(self) -> int:
        self.load()
        notify(f"{self.cfg.name} è pronta", f"Di' «{self.cfg.wake_words[0]}» oppure premi Ctrl+Spazio")
        if self.detector is None or self.transcriber is None:
            return self._text_only()

        from .audio import Microphone, beep, record_utterance

        with Microphone() as mic:
            follow_up = False
            while True:
                if not follow_up:
                    self.detector.wait(mic, self.hub.trigger)
                follow_up = False

                text = self.hub.pop_ask()
                if text is None:
                    self.hub.state("listening")
                    beep()
                    mic.flush()
                    audio = record_utterance(mic, start_timeout=4.0)
                    if audio is None:
                        self.hub.state("idle")
                        continue
                    self.hub.state("thinking")
                    text = self.transcriber.transcribe(audio)
                    if not text:
                        self.hub.publish({"type": "reply", "text": "Scusa, non ho capito."})
                        self.hub.state("speaking")
                        self.speaker.speak("Scusa, non ho capito.")
                        self.hub.state("idle")
                        continue
                    self.hub.publish({"type": "transcript", "text": text})
                log.info("Utente: %s", text)
                reply = self.answer(text)
                mic.flush()  # non ascoltare la propria voce
                # se Kosmora ha fatto una domanda, ascolta la risposta senza parola di attivazione
                follow_up = reply.rstrip().endswith("?") and self.hub.pop_ask() is None

    def _text_only(self) -> int:
        while True:
            self.hub.trigger.wait()
            self.hub.trigger.clear()
            text = self.hub.pop_ask()
            if text:
                self.answer(text)
            else:
                self.hub.publish({"type": "reply", "text": "Il microfono non è disponibile. Scrivimi qui sotto."})


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="kosmora-assistant", description="Assistente vocale di Kosmora")
    parser.add_argument("--text", help="fai una domanda scritta (senza microfono) e stampa la risposta")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    load_secrets()
    cfg = Config.load()
    from .providers import key_env

    env = key_env(cfg.provider)
    if env and not os.environ.get(env):
        msg = "Manca la chiave API. Configurala da Sistema → Kosmora (o con 'kosmora-firstboot')."
        notify("Kosmora non configurata", msg)
        print(msg, file=sys.stderr)
        return 2

    if args.text:
        brain = Brain(cfg, ToolExecutor(ShellConfirmer(None, cfg.confirm_timeout)))
        print(brain.handle(args.text))
        return 0

    hub = Hub().start()
    core = build_core(cfg, hub)
    executor = ToolExecutor(ShellConfirmer(hub, cfg.confirm_timeout), hub=hub, core=core)
    return VoiceLoop(cfg, Brain(cfg, executor), hub).run()


def build_core(cfg: Config, hub: Hub):
    """Kosmora Core con gli agenti di sistema; la shell lo interroga tramite il canale locale."""
    from .agents.posta import PostaAgent
    from .core import KosmoraCore
    from .providers import make_provider

    core = KosmoraCore(DATA_DIR / "core", publish=hub.publish)
    core.register(PostaAgent(core, lambda: make_provider(cfg.provider), lambda: cfg.model))
    hub.on_call = core.call
    core.start_scheduler()
    return core


if __name__ == "__main__":
    sys.exit(main())
