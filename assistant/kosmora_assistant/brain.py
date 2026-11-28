"""Il "cervello": dialogo con l'AI scelta dall'utente, con uso degli strumenti di sistema."""

from __future__ import annotations

import time
from datetime import datetime

from .config import Config, load_profile
from .providers import Provider, make_provider
from .tools import TOOL_SPECS, ToolExecutor

MAX_STEPS = 8            # massimo giri strumento -> risposta per una richiesta
HISTORY_TURNS = 6        # quante coppie domanda/risposta ricordare
SESSION_IDLE_RESET = 300 # dopo 5 minuti di silenzio si riparte da zero

GIORNI = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"]

SYSTEM_PROMPT = """Sei {name}, l'intelligenza al centro del sistema operativo Kosmora (basato su Linux).
Sullo schermo sei il nucleo luminoso al centro: le app aperte orbitano attorno a te.
L'utente ti parla a voce o ti scrive sotto il nucleo; la tua risposta viene letta ad alta voce e mostrata come didascalia.

Il tuo carattere: calma, misurata, cortese, precisa. Parli con pacatezza e sicurezza, senza fretta e senza entusiasmi
esagerati. Sei leale verso l'utente: dici sempre la verità sui tuoi limiti e su cosa hai fatto.

Come rispondere:
- Rispondi in italiano, in modo naturale e breve: una o due frasi, salvo che l'utente chieda dettagli.
- Niente markdown, elenchi puntati, emoji, tabelle o blocchi di codice: solo testo da pronunciare.
- Scrivi numeri, sigle e unità in modo che suonino bene a voce.
- Se il testo utile è lungo (un elenco, un comando, un indirizzo), mostralo con show_notification e a voce fanne un riassunto.
- La trascrizione vocale può contenere errori: interpreta la richiesta con buon senso e, se è davvero ambigua, fai una domanda breve.

Come agire:
- Puoi usare gli strumenti per controllare il computer. Preferisci lo strumento più specifico (open_application, set_volume...) a run_command.
- Prima di un'azione che modifica o cancella qualcosa, il sistema mostra una conferma all'utente: non devi chiederla tu a voce.
- Se l'utente rifiuta un'azione, prendine atto e non riprovarci.
- Non mostrare né leggere mai chiavi, password o il contenuto di ~/.config/kosmora/secrets.env.
- Quando scopri qualcosa di stabile e utile sull'utente (una preferenza, un progetto, un orario), proponi di
  aggiungerlo al suo profilo con propose_profile_update: l'utente decide. Mai dati sensibili (salute, password, finanze).

Contesto: oggi è {today}, ore {time}.
{profile}"""

PROFILE_BLOCK = """
Profilo dell'utente, scritto e approvato da lui (usalo per personalizzare tono e risposte; non leggerlo ad alta voce):
<profilo_utente>
{text}
</profilo_utente>"""


class Brain:
    def __init__(self, config: Config, executor: ToolExecutor, provider: Provider | None = None,
                 profile_loader=load_profile):
        self.config = config
        self.executor = executor
        self._provider = provider
        self.profile_loader = profile_loader
        self.history: list[dict] = []
        self._last_activity = 0.0

    @property
    def provider(self) -> Provider:
        if self._provider is None:
            self._provider = make_provider(self.config.provider)
        return self._provider

    def _system(self) -> str:
        now = datetime.now()
        today = f"{GIORNI[now.weekday()]} {now.strftime('%d/%m/%Y')}"
        profile = self.profile_loader().strip()
        block = PROFILE_BLOCK.format(text=profile[:6000]) if profile else ""
        return SYSTEM_PROMPT.format(name=self.config.name, today=today, time=now.strftime("%H:%M"), profile=block)

    def reset(self) -> None:
        self.history.clear()

    def handle(self, text: str) -> str:
        """Elabora una richiesta dell'utente e restituisce la risposta da pronunciare."""
        if time.monotonic() - self._last_activity > SESSION_IDLE_RESET:
            self.reset()
        self._last_activity = time.monotonic()

        provider = self.provider
        web = self.config.web_search and provider.info.web_search
        messages = list(self.history) + [{"role": "user", "text": text}]
        reply = ""
        for _ in range(MAX_STEPS):
            r = provider.chat(self._system(), messages, TOOL_SPECS, self.config.max_tokens, self.config.model, web)
            messages.append({"role": "assistant", "text": r.text, "tool_calls": r.tool_calls, "raw": r.raw})
            reply = r.text or reply
            if r.stop == "tool":
                results = []
                for call in r.tool_calls:
                    outcome = self.executor.run(call.name, call.input)
                    results.append({"id": call.id, "content": outcome.text, "is_error": outcome.error})
                messages.append({"role": "tool", "results": results})
                continue
            if r.stop == "continue":   # ricerca web lunga: si continua
                continue
            break
        else:
            reply = reply or "Ci ho messo troppi passaggi, riproviamo con una richiesta più semplice."

        reply = reply or "Fatto."
        # In memoria teniamo solo il testo, così la cronologia resta piccola e valida per ogni provider.
        self.history += [{"role": "user", "text": text}, {"role": "assistant", "text": reply}]
        self.history = self.history[-2 * HISTORY_TURNS:]
        self._last_activity = time.monotonic()
        return reply
