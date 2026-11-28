# Kosmora

Kosmora è un sistema operativo costruito sopra Linux, come Android e ChromeOS. Il kernel, i driver, l'audio e la rete vengono da **Debian 13**. Tutto quello che l'utente vede è invece nuovo e scritto da zero:

- **Kosmora Shell**: un'interfaccia "centrica", con un nucleo luminoso e pulsante al centro dello schermo;
- **multitasking a orbite**: le app aperte ruotano attorno al nucleo come lune;
- **app di sistema proprie**: Archivio, Note, Orizzonte (browser) e Sistema;
- **Kosmora**, l'assistente vocale in italiano, con l'AI scelta dall'utente (oggi Claude di Anthropic);
- **agenti** che lavorano per te e ti consegnano risultati da approvare: il primo è **Posta**;
- un **profilo personale** (`utente.md`), creato con un'intervista al primo avvio.

Kosmora è **open source** (GPL-3.0; l'SDK per le app è MIT). Il piano completo (mercato, guadagno, roadmap) è nel documento *Kosmora — Piano di progetto v2*.

Si distribuisce come una singola ISO avviabile, che funziona su PC sia con BIOS sia con UEFI. All'accensione compare un menu: *Prova Kosmora*, *Installa Kosmora sul disco*, *Opzioni avanzate*.

> **Nome:** "Kosmora" è un nome provvisorio. Per distribuire il sistema non usare "Claude" o "Anthropic" nel nome o nel logo, perché sono marchi registrati. Puoi scrivere che il sistema *usa* Claude.

---

## Novità della v0.4: il contratto della shell

La shell ora si può cambiare, ma alcune garanzie restano fisse.

- **Contratto della shell** ([docs/CONTRATTO-SHELL.md](docs/CONTRATTO-SHELL.md)). Ogni shell deve mostrare dove si trova Kosmora e in che stato è, un modo per parlarle e la coda delle conferme. La forma è libera.
- **Due shell incluse:**
  - **Orbita**, il nucleo pulsante (predefinita);
  - **Terminale**, tutta testo e tastiera: Kosmora è la riga di stato, le app sono schede.

  Si cambia da *Sistema → Aspetto*, oppure con `:shell orbita` nel Terminale.
- **Strato di sistema** (`ui/system/`). Conferme di comandi, alimentazione, invio di email e aggiunte al profilo compaiono in una vista separata, sempre sopra la shell, con uno stile fisso e riconoscibile. La shell non riceve mai le richieste di conferma e non può rispondere. Approvare un'azione di un agente mostra *esattamente* cosa partirà (destinatario, oggetto, testo) prima del sì definitivo.
- **SDK condiviso** (`ui/sdk/`). Il controllo dei permessi delle app (`app-host.js`) è unico per tutte le shell.
- **Firma di Kosmora** (`KosmoraSignature`): stati, colori per stato e ritmo del respiro uguali in ogni shell e su ogni dispositivo.

## Novità della v0.3

**Primo avvio, dentro la shell:**
1. benvenuto;
2. **scelta dell'intelligenza**: Claude oggi; ChatGPT, Gemini, DeepSeek e un modello locale (Ollama) sono già previsti e compaiono come "in arrivo". Per ognuno si vede dove finiscono i dati;
3. chiave API;
4. **intervista** di 10 domande, tutte facoltative;
5. revisione del profilo `utente.md`;
6. scelta degli agenti;
7. voce.

**Profilo `utente.md`:** è salvato in `~/.config/kosmora/`, e Kosmora lo usa a ogni richiesta per adattare tono e risposte. Si modifica da *Sistema → Il mio profilo*. Kosmora può solo **proporre** aggiunte («lo aggiungo al profilo?») e decidi tu.

**Livello provider:** un'unica interfaccia, con due adattatori. Il primo è per Anthropic. Il secondo serve tutte le API compatibili con OpenAI: ChatGPT, DeepSeek, Gemini e Ollama. Cambiare AI è un'impostazione e non richiede di riscrivere nulla.

**Kosmora Core:** il punto unico da cui passano tutti gli agenti. Raccoglie le loro proposte, tiene la coda delle conferme e un registro passo per passo di ciò che fanno, e salva lo stato su disco.

**Agente Posta** (IMAP/SMTP, funziona con Gmail, Outlook, Libero, iCloud e le altre caselle):
- ogni 30 minuti legge le email non lette senza segnarle come lette;
- le smista in importanti, da rispondere, newsletter e altro, con un riassunto per ciascuna;
- prepara le **bozze di risposta**, che puoi modificare;
- propone di segnare come lette le newsletter;
- **non invia nulla senza approvazione**.

Le email sono trattate come dati non fidati: il modello che le legge non ha strumenti a disposizione, e il destinatario di ogni risposta viene sempre dall'intestazione dell'email originale, mai dal modello.

**Coda delle conferme:**
- un chip «N da approvare» in alto e un badge sull'icona dell'agente;
- si apre la superficie dell'agente, dove approvi, modifichi o scarti ogni proposta;
- «Guarda cosa ha fatto l'agente» mostra il registro.

A voce: «Kosmora, come va la posta?», «controlla la posta».

## La shell

```
                         ◯ ◯ ◯ ◯            ← la Corona: le app installate
       [luna]                                   [luna]   ← le app aperte, in orbita
                          ✺  NUCLEO          ← Kosmora: tocca per parlare
                    «didascalia di Kosmora»
                 [ Chiedi a Kosmora o apri un'app… ]
  costellazioni                                 [luna]
```

**Il nucleo** è Kosmora. Cambia forma secondo quello che sta facendo:
- **respira** quando è a riposo;
- **vibra** con un anello di onde quando ascolta;
- **fa girare** archi viola mentre pensa;
- **emette** cerchi concentrici quando parla.

Le risposte compaiono anche come didascalia sotto il nucleo.

**Il multitasking a orbite:**
- **Orbita.** Le app aperte sono "lune" che ruotano lentamente attorno al nucleo, collegate a lui da fili di luce. Ogni luna è un'anteprima dal vivo dell'app.
- **Fuoco.** Se tocchi una luna, l'app arriva al centro a tutto schermo. Il nucleo scende in basso e resta lì a pulsare, con le altre app accanto come piccoli satelliti.
- **Fusione.** Trascina un satellite sull'app al centro: le due si affiancano. Puoi affiancarne fino a tre.
- **Costellazioni.** Salvi un gruppo di app aperte con un nome, per esempio "Lavoro". Lo riapri con un clic o dicendo «apri la costellazione lavoro».

**Comandi:**

| Azione | Come |
|---|---|
| Parlare con Kosmora | «ehi Kosmora», tocco sul nucleo, o `Ctrl+Spazio` |
| Scrivere a Kosmora o aprire un'app | inizia a scrivere quando sei in orbita, oppure `Ctrl+K` |
| Passare tra orbita e app al centro | tasto `Super` (da solo), oppure tocco sul nucleo in basso |
| App successiva | `Alt+Tab` |
| Tornare in orbita | `Esc` |

**La voce di Kosmora** è originale: calma, lenta e misurata, più grave del normale. Il tono e la velocità si regolano da *Sistema → Kosmora*. Non imita la voce di nessun attore o personaggio esistente.

**Le app di sistema:**

| App | Cosa fa |
|---|---|
| **Archivio** | file e cartelle: anteprima ed editing dei testi, anteprima delle immagini, rinomina, cestino recuperabile |
| **Note** | appunti con salvataggio automatico in `~/Note` e ricerca; "Chiedi a Kosmora di riassumere" |
| **Orizzonte** | browser web con il motore **WebKit** e un'interfaccia propria |
| **Sistema** | Kosmora (chiave, modello, voce, parole di attivazione), colore del sistema, suono, informazioni, alimentazione |

---

## Architettura

```
 ┌──────────────────────── Kosmora Shell (HTML/CSS/JS, ui/) ───────────────────────┐
 │  nucleo · orbite · corona · costellazioni · didascalie · primo avvio          │
 │  ┌ app in iframe isolati ───────────────────────────────┐                     │
 │  │ Archivio · Note · Orizzonte · Sistema   (kosmora-sdk.js) │ ← permessi dal      │
 │  └───────────────────────────────────────────────────────┘   manifest.json    │
 └──────────────▲─────────────────────────────────────────────────────┬────────────┘
                │ window.webkit.messageHandlers.kosmora                  │ pagine web
 ┌──────────────┴── Host nativo kosmora-shell (Python, GTK 4, WebKitGTK 6) ┴────────────┐
 │  schema kosmora://  ·  API (file, sistema, config)  ·  viste WebKit native           │
 └──────────────▲────────────────────────────────────────────────────────────────────┘
                │ socket Unix (eventi: stato, risposta, conferme, apri app)
 ┌──────────────┴── Assistente kosmora-assistant (servizio utente) ──────────────────────┐
 │  Vosk "ehi Kosmora" → Whisper → Claude + strumenti → voce Piper                       │
 └─────────────────────────────────────────────────────────────────────────────────────┘
        cage (compositor Wayland in modalità kiosk) · Debian 13 · kernel Linux
```

**Sicurezza delle app:**
- Ogni app gira in un iframe isolato e può chiedere al sistema solo quello che dichiara nel suo `manifest.json`: `fs`, `system`, `assistant` o `browser`.
- L'accesso ai file è limitato alla cartella personale: i tentativi di uscirne, anche tramite link simbolici, vengono bloccati.
- Prima di eseguire comandi che modificano il sistema, Kosmora chiede conferma con una finestra della shell.

Il browser funziona in modo diverso dalle altre app. L'interfaccia di Orizzonte (barra degli indirizzi e pulsanti) è un'app Kosmora; la pagina web vera è una vista WebKit nativa. L'host la disegna esattamente sopra l'area dell'app, nella posizione che gli indica la shell. Quando l'app va in orbita, la shell mostra al suo posto un'istantanea della pagina.

**La sessione:**
- LightDM avvia la sessione *Kosmora Shell*, che consiste nel compositor `cage` più `kosmora-shell`.
- La sessione **XFCE** resta installata come modalità classica di riserva.
- Se all'avvio hai scelto "Installa", la shell apre direttamente l'installer.

---

## Struttura del progetto

```
kosmora/
├── ui/                          # TUTTA l'interfaccia, scritta da zero
│   ├── shells/                  #   orbita/ (predefinita) e terminale/: ognuna con manifest.json
│   ├── system/                  #   strato di sistema: conferme e permessi (sopra ogni shell)
│   ├── sdk/                     #   shell-bridge, kosmora-core (firma + nucleo), app-host, kosmora-sdk, icone
│   └── apps/                    #   posta/ (superficie agente) archivio/ note/ orizzonte/ sistema/
├── assistant/
│   ├── kosmora_assistant/          # assistente: voce, cervello, providers.py, profile.py, core.py, agents/
│   ├── kosmora_shell/              # host nativo GTK4/WebKit (host.py) e API di sistema (api.py)
│   └── tests/                   # 31 test
├── live/                        # configurazione della ISO (live-build)
│   └── config/includes.chroot_after_packages/
│       ├── usr/share/wayland-sessions/kosmora.desktop
│       ├── usr/local/bin/kosmora-shell-session     # cage + kosmora-shell, si riavvia se si blocca
│       └── etc/lightdm/lightdm.conf.d/50-kosmora.conf
├── bootloader/grub.cfg          # menu di avvio
├── docs/CONTRATTO-SHELL.md     # cosa ogni shell deve offrire e non può fare
├── LICENSE                      # GPL-3.0-or-later (ui/sdk/LICENSE: MIT)
├── CONTRIBUTING.md
├── build.sh                     # genera la ISO
└── scripts/  build-in-container.sh · test-vm.sh · make-demo.sh
```

---

## Provare la shell subito (senza ISO)

```bash
./scripts/make-demo.sh
cd out/demo && python3 -m http.server 8000
# http://localhost:8000              shell Orbita  (aggiungi ?onboarding per il primo avvio)
# http://localhost:8000/terminale.html  shell Terminale
# prova: scrivi «cancella i file temporanei», oppure approva una risposta in Posta
```

Nella demo il sistema è simulato: i file sono finti, Kosmora non è collegata a Claude e il browser non apre le pagine.

## Generare la ISO

```bash
./build.sh                       # serve Docker, ~25 GB liberi, 20–60 minuti
./scripts/test-vm.sh             # la prova in QEMU (aggiungi --uefi per UEFI)
```

In alternativa, con GitHub: *Actions → Build Kosmora → Run workflow*. Con un tag `v*` la ISO viene anche pubblicata nelle Releases (limite di GitHub: 2 GB per file).

## Sviluppare la shell su un PC Linux

```bash
sudo apt install python3-gi gir1.2-gtk-4.0 gir1.2-webkit-6.0 libportaudio2
cd assistant && python3 -m venv --system-site-packages .venv && . .venv/bin/activate
pip install -e . pytest && pytest
KOSMORA_UI_ROOT=../ui KOSMORA_WINDOWED=1 KOSMORA_DEBUG=1 kosmora-shell      # la shell in una finestra
kosmora-assistant -v                                              # in un altro terminale
```

`KOSMORA_DEBUG=1` attiva l'ispettore web: tasto destro → *Ispeziona elemento*.

### Scrivere una nuova app

1. Crea `ui/apps/<id>/` con `manifest.json` (nome, icona, parole chiave, permessi) e `index.html`.
2. Includi `../../sdk/kosmora-sdk.js` e `../../sdk/kosmora-app.css`.
3. Usa le API: `kosmora.fs.*`, `kosmora.storage.*`, `kosmora.system.*`, `kosmora.app.setTitle()`, `kosmora.assistant.ask()`.
4. Aggiungi l'id in `ui/apps/apps.json`.

Questo formato è la base della futura **libreria di app**. Le app che Claude genererà su richiesta dell'utente avranno la stessa struttura e gli stessi permessi.

---

## Stato

**Versione 0.4.**

Verificato:
- 31 test che passano. Coprono la scelta delle shell (quelle senza contratto sono escluse), il divieto per la shell di confermare, i nomi dei metodi che non permettono di aggirare le conferme, e inoltre: adattatori Anthropic e OpenAI-compatibile, profilo e proposte, Kosmora Core, agente Posta con server di posta finti (nessuna azione senza approvazione, destinatario mai deciso dal modello, una mail con istruzioni nascoste non cambia nulla), API della shell, protocollo shell↔assistente.
- Una prova d'integrazione: API della shell → socket reale → Kosmora Core.
- La shell, il primo avvio e lo strato di sistema nella demo, con Chrome headless, in entrambe le shell.

**Non ancora verificato:**
- host nativo GTK/WebKit e ISO completa (come nella v0.2);
- agente Posta su una casella vera;
- provider diversi da Claude, che restano "in arrivo" finché non vengono provati.

## Prossimi passi

Seguono la roadmap del piano di progetto:

- **v0.4 Community:**
  - galleria di temi, shell e agenti, con voti, remix e firme;
  - agenti Agenda e Documenti;
  - secondo provider AI provato e reso disponibile.
- **v0.5 Sostenibile:** Kosmora Plus, crediti Energia, backup cifrato, vendite in galleria.
- **v1.0:** stabilità, elenco dei PC provati, licenze per scuole e aziende, lancio pubblico.
