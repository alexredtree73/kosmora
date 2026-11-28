"""Conferma delle azioni da parte dell'utente con una finestra sullo schermo."""

from __future__ import annotations

import shutil
import subprocess


class Confirmer:
    def __init__(self, timeout: int = 30):
        self.timeout = timeout

    def ask(self, title: str, text: str, command: str | None = None) -> bool:
        """True solo se l'utente preme "Sì". Timeout, errore o assenza di schermo = no."""
        if command:
            text = f"{text}\n\n{command}"
        if not shutil.which("zenity"):
            return False
        try:
            result = subprocess.run(
                [
                    "zenity", "--question", "--title", title, "--text", text,
                    "--ok-label", "Sì, procedi", "--cancel-label", "No",
                    "--timeout", str(self.timeout), "--width", "460", "--no-markup",
                ],
                timeout=self.timeout + 5,
            )
        except (subprocess.SubprocessError, OSError):
            return False
        return result.returncode == 0


def notify(title: str, body: str = "") -> None:
    if shutil.which("notify-send"):
        subprocess.Popen(["notify-send", "-a", "Kosmora", "-i", "audio-input-microphone", title, body])


class ShellConfirmer(Confirmer):
    """Chiede conferma nel nucleo della Kosmora Shell; senza shell usa la finestra classica."""

    def __init__(self, hub, timeout: int = 30):
        super().__init__(timeout)
        self.hub = hub

    def ask(self, title: str, text: str, command: str | None = None) -> bool:
        if self.hub is not None and self.hub.has_shell:
            return self.hub.request_confirmation(text, command, self.timeout)
        return super().ask(title, text, command)
