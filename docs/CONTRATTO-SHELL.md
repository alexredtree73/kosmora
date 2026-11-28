# Il contratto della shell (versione 1)

Una **shell** è il modo in cui l'utente vede e usa Kosmora: la schermata principale, come si aprono e si alternano le app, dove "vive" Kosmora. In Kosmora la shell si può cambiare, e chiunque può crearne una e pubblicarla nella galleria.

Il contratto stabilisce cosa ogni shell **deve** offrire, cosa **non può** fare e cosa trova **già pronto**. In tutto il resto (forma, layout, animazioni, multitasking) la shell è libera.

Esempi inclusi:
- `ui/shells/orbita/`: il nucleo pulsante al centro e le app in orbita (shell predefinita);
- `ui/shells/terminale/`: tutto testo; Kosmora è la riga di stato e le app sono schede.

---

## 1. Cosa ogni shell deve offrire

Queste tre cose vanno dichiarate nel manifest con `"provides": ["presence", "input", "queue"]`.

| Elemento | Cosa significa | Orbita | Terminale |
|---|---|---|---|
| **presence**: dov'è Kosmora e in che stato è | Sempre visibile. Deve mostrare i 5 stati (`idle`, `listening`, `thinking`, `speaking`, `error`) con i colori e il ritmo della firma | il nucleo pulsante | `● KOSMORA in ascolto` nella riga di stato |
| **input**: come le si parla | Un modo per scriverle e uno per farla ascoltare (`assistant.listen`). `Ctrl+Spazio` deve sempre far ascoltare Kosmora | tocco sul nucleo, barra sotto il nucleo | prompt `kosmora ›` |
| **queue**: cosa aspetta l'utente | Mostra il numero di azioni degli agenti da approvare (`agents.state` → `pendingTotal`) e porta alla superficie dell'agente | chip «N da approvare» e badge sulle icone | `[N da approvare]` |

## 2. Cosa nessuna shell può fare

- **Rispondere alle conferme.** Le richieste di conferma (comandi, alimentazione, invio di email, aggiunte al profilo) non arrivano mai alla shell. Le disegna lo **strato di sistema** (`ui/system/overlay.*`), in una vista separata sempre sopra la shell. La risposta torna all'host da un canale riservato (`kosmorasys`). Nella shell non esiste un metodo `assistant.confirm`.
- **Approvare da sola un'azione di un agente.** `agents.approve` chiamato dalla shell o da un'app non esegue nulla: l'host mostra prima nello strato di sistema *esattamente* cosa partirà (destinatario, oggetto, testo) e procede solo con il sì dell'utente.
- **Aggirare i permessi delle app.** Le chiamate delle app passano da `sdk/app-host.js`, che controlla i permessi del manifest. Una shell deve usarlo così com'è.
- **Coprire lo strato di sistema** o imitarne l'aspetto. Lo strato di sistema ha uno stile fisso (chiaro, con l'intestazione «KOSMORA · SISTEMA»), uguale in ogni shell, perché l'utente impari a riconoscerlo.

## 3. Cosa la shell trova già pronto (SDK)

| File | A cosa serve |
|---|---|
| `sdk/shell-bridge.js` | `KosmoraBridge.call(method, params)` e `KosmoraBridge.on(evento, fn)`: il ponte con il sistema (e il sistema simulato della demo) |
| `sdk/kosmora-core.js` | `KosmoraSignature` (la firma, sotto) e `KosmoraCore`, la sfera pulsante, se la shell vuole riusarla |
| `sdk/app-host.js` | `KosmoraAppHost({...})`: ospita le app in iframe isolati e ne controlla i permessi |
| `sdk/icons.js` | le icone di sistema |

**Eventi principali da ascoltare:** `state`, `transcript`, `reply`, `notify`, `open_app`, `agents`, `agent_log`, `assistant`, `browser`, `key`.

**Metodi principali:** `apps.list`, `assistant.ask`, `assistant.listen`, `agents.state`, `system.status`, `system.power` (chiede conferma), `kv.get/set`, `shells.list/select`, e per il browser `browser.open/place/navigate/action/snapshot/close`.

## 4. La firma di Kosmora

È ciò che rende Kosmora riconoscibile in ogni shell e su ogni dispositivo (PC, telefono, tablet). È definita in `KosmoraSignature`:

- **5 stati**, con nomi fissi: a riposo, in ascolto, sto pensando, parlo, errore.
- **Colore per stato**, come scostamento dalla tinta scelta dall'utente: ascolto = la tinta più luminosa, pensiero = +70°, parola = −25°, errore = +160°. Si ottiene con `KosmoraSignature.color(stato, tinta, alfa)`.
- **Respiro:** un ciclo ogni 4,8 secondi quando Kosmora è a riposo, con `KosmoraSignature.breathAt(t)`.
- **Suono di attivazione:** un tono breve a 880 Hz quando Kosmora inizia ad ascoltare (lo emette l'assistente, uguale per tutti).

Una shell può disegnare Kosmora come vuole (sfera, onda, cursore, personaggio), ma deve usare questi stati, colori e ritmo.

## 5. Il manifest

```json
{
  "id": "terminale",
  "name": "Terminale",
  "author": "Kosmora",
  "version": "0.4.0",
  "description": "Una shell testuale, da tastiera.",
  "contract": 1,
  "provides": ["presence", "input", "queue"],
  "license": "MIT"
}
```

- Le shell senza `"contract": 1` non compaiono nella scelta.
- I file stanno in `ui/shells/<id>/` (in futuro anche in `~/.local/share/kosmora/shells/<id>/` per quelle installate dalla galleria), con un `index.html` come punto d'ingresso.
- L'utente sceglie la shell da *Sistema → Aspetto*, oppure, nel Terminale, con `:shell <nome>`.

## 6. Limiti attuali e prossimi passi

- **Permessi delle app.** Oggi il controllo avviene in `app-host.js`, cioè nello stesso processo della shell. Una shell malevola potrebbe quindi chiamare il sistema direttamente. Per questo, in questa fase, le shell della galleria devono passare una **revisione** ed essere **firmate**. Il passo successivo è dare a ogni app la propria vista WebKit e il proprio canale verso l'host: così i permessi li controllerà l'host, qualunque sia la shell.
- **Verifica del contratto.** Il manifest dichiara il contratto, ma il sistema non verifica che la shell mostri davvero presenza, input e coda. Si controlla durante la revisione in galleria. Un controllo automatico (test con la shell avviata in modalità prova) è in programma.
