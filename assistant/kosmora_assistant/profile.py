"""Il profilo dell'utente (utente.md): creato con l'intervista del primo avvio, sempre modificabile.

Il file è di proprietà dell'utente: Kosmora lo legge per personalizzarsi, ma può solo *proporre*
aggiunte, che l'utente approva una per una.
"""

from __future__ import annotations

import os
from datetime import date
from pathlib import Path

from . import config as _config

# Le domande dell'intervista (la shell le mostra una per schermata; tutte facoltative)
QUESTIONS: list[dict] = [
    {"id": "name", "q": "Come ti chiami, e come vuoi che ti chiami?", "hint": "Es. Marco, ma chiamami Marco senza formalità"},
    {"id": "work", "q": "Di cosa ti occupi?", "hint": "Es. sono un architetto freelance, lavoro da casa"},
    {"id": "projects", "q": "Su cosa stai lavorando in questo periodo?", "hint": "Es. il progetto di una villa a Como, la tesi di mia figlia"},
    {"id": "tone", "q": "Come preferisci che ti parli?", "hint": "Es. diretto e breve, oppure con calma e spiegandomi le cose"},
    {"id": "languages", "q": "Quali lingue usi?", "hint": "Es. italiano, inglese per lavoro"},
    {"id": "schedule", "q": "Quali sono i tuoi orari tipici?", "hint": "Es. lavoro dalle 9 alle 18, la sera non voglio notifiche"},
    {"id": "delegate", "q": "Cosa ti piacerebbe delegare a Kosmora?", "hint": "Es. smistare la posta, ricordarmi le scadenze, cercare informazioni"},
    {"id": "never", "q": "Cosa Kosmora non deve mai fare senza chiedertelo?", "hint": "Es. rispondere ai clienti, cancellare file"},
    {"id": "private", "q": "C'è qualcosa che Kosmora non deve sapere o ricordare?", "hint": "Es. niente sulla salute, niente sui conti"},
    {"id": "access", "q": "Hai esigenze di accessibilità?", "hint": "Es. testo grande, preferisco la voce alla tastiera"},
]

SECTIONS = [
    ("name", "Come chiamarmi"),
    ("work", "Lavoro"),
    ("projects", "Progetti in corso"),
    ("tone", "Come parlarmi"),
    ("languages", "Lingue"),
    ("schedule", "Orari"),
    ("delegate", "Cosa delego a Kosmora"),
    ("never", "Mai senza chiedermelo"),
    ("private", "Da non sapere né ricordare"),
    ("access", "Accessibilità"),
]


def build_profile(answers: dict) -> str:
    """Trasforma le risposte dell'intervista in un markdown chiaro, che l'utente rivede prima di salvarlo."""
    answers = {k: str(v).strip() for k, v in (answers or {}).items() if str(v or "").strip()}
    lines = ["# Il mio profilo", "",
             f"_Profilo per Kosmora, creato il {date.today().strftime('%d/%m/%Y')}. Puoi modificarlo quando vuoi._", ""]
    for key, title in SECTIONS:
        if key in answers:
            lines += [f"## {title}", "", answers[key], ""]
    return "\n".join(lines).rstrip() + "\n"


def _path(path: Path | None) -> Path:
    return path or _config.PROFILE_FILE


def save_profile(text: str, path: Path | None = None) -> None:
    p = _path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(text.rstrip() + "\n", encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(p)


def append_fact(fact: str, path: Path | None = None) -> None:
    """Aggiunge un'informazione approvata dall'utente nella sezione "Da ricordare"."""
    p = _path(path)
    text = p.read_text(encoding="utf-8") if p.exists() else build_profile({})
    if "## Da ricordare" not in text:
        text = text.rstrip() + "\n\n## Da ricordare\n"
    text = text.rstrip() + f"\n- {fact.strip()} _({date.today().strftime('%d/%m/%Y')})_\n"
    save_profile(text, p)
