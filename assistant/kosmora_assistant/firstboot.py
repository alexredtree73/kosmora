"""Configurazione guidata al primo accesso (finestre zenity)."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys

from .config import Config, save_api_key

TITLE = "Benvenuto in Kosmora"


def zenity(*args: str) -> tuple[int, str]:
    proc = subprocess.run(["zenity", "--title", TITLE, "--width", "520", *args],
                          capture_output=True, text=True)
    return proc.returncode, proc.stdout.strip()


def is_live_session() -> bool:
    try:
        with open("/proc/cmdline") as fh:
            return "boot=live" in fh.read().split()
    except OSError:
        return False


def check_api_key(key: str) -> str | None:
    """None se la chiave funziona, altrimenti un messaggio d'errore."""
    try:
        import anthropic

        anthropic.Anthropic(api_key=key).models.list(limit=1)
    except Exception as exc:
        if type(exc).__name__ == "AuthenticationError":
            return "La chiave non è valida. Controlla di averla copiata per intero."
        return f"Non riesco a verificare la chiave ({type(exc).__name__}). Sei connesso a internet?"
    return None


def ask_api_key() -> str | None:
    while True:
        rc, key = zenity(
            "--entry", "--hide-text",
            "--text",
            "Kosmora usa Claude di Anthropic per capire e rispondere.\n\n"
            "Incolla la tua chiave API (la trovi su console.anthropic.com → API Keys).\n"
            "Resta salvata solo su questo computer.",
        )
        if rc != 0:
            return None
        key = key.strip()
        if not key:
            continue
        error = check_api_key(key)
        if error is None:
            return key
        rc, _ = zenity("--question", "--text", f"{error}\n\nVuoi salvarla comunque?",
                       "--ok-label", "Salva comunque", "--cancel-label", "Riprova")
        if rc == 0:
            return key


def ask_whisper_model(default: str) -> str:
    rows = [
        ("tiny", "Velocissimo, meno preciso (~75 MB)"),
        ("base", "Bilanciato, consigliato (~150 MB)"),
        ("small", "Più preciso, serve un PC recente (~500 MB)"),
    ]
    args = ["--list", "--radiolist", "--height", "300",
            "--text", "Qualità del riconoscimento vocale:",
            "--column", "", "--column", "Modello", "--column", "Descrizione"]
    for name, desc in rows:
        args += ["TRUE" if name == default else "FALSE", name, desc]
    rc, choice = zenity(*args)
    return choice if rc == 0 and choice else default


def download_models() -> bool:
    downloader = subprocess.Popen([sys.executable, "-m", "kosmora_assistant.models"], stdout=subprocess.PIPE)
    progress = subprocess.Popen(
        ["zenity", "--progress", "--pulsate", "--auto-close", "--no-cancel", "--title", TITLE,
         "--width", "520", "--text", "Scarico i modelli vocali..."],
        stdin=downloader.stdout,
    )
    downloader.stdout.close()
    code = downloader.wait()
    progress.wait()
    return code == 0


def set_shortcut() -> None:
    """Super+Spazio = "Kosmora, ascolta" (desktop XFCE)."""
    if shutil.which("xfconf-query"):
        subprocess.run(
            ["xfconf-query", "-c", "xfce4-keyboard-shortcuts", "-p", "/commands/custom/<Super>space",
             "-n", "-t", "string", "-s", "kosmora-listen"],
            check=False,
        )


def main() -> int:
    if not os.environ.get("DISPLAY") and not os.environ.get("WAYLAND_DISPLAY"):
        print("kosmora-firstboot richiede un desktop grafico.", file=sys.stderr)
        return 1

    cfg = Config.load()
    intro = (
        "Kosmora è l'assistente vocale di questo sistema.\n\n"
        f"Di' «{cfg.wake_words[0]}» (o premi Super+Spazio) e chiedi quello che vuoi:\n"
        "aprire programmi, regolare il volume, cercare informazioni, gestire file...\n\n"
        "Prima di modificare qualcosa sul computer, Kosmora ti chiede sempre conferma."
    )
    if is_live_session():
        intro += "\n\nSei nella modalità di prova: le impostazioni verranno perse allo spegnimento."
    rc, _ = zenity("--question", "--text", intro, "--ok-label", "Configura", "--cancel-label", "Più tardi")
    if rc != 0:
        return 1

    key = ask_api_key()
    if key is None:
        return 1
    cfg.whisper_model = ask_whisper_model(cfg.whisper_model)

    save_api_key(key)
    cfg.save()

    if not download_models():
        zenity("--warning", "--text",
               "Non sono riuscito a scaricare i modelli vocali.\n"
               "Kosmora riproverà al prossimo avvio (serve la connessione a internet).")
    set_shortcut()
    zenity("--info", "--text",
           f"Tutto pronto!\n\nDi' «{cfg.wake_words[0]}» oppure premi Super+Spazio per parlare con {cfg.name}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
