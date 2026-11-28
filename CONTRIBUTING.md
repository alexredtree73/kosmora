# Contribuire a Kosmora

Grazie! Kosmora è open source e cresce con la sua community.

## Licenze

- **Sistema, shell, host, assistente e agenti di base**: GPL-3.0-or-later (file `LICENSE`).
  Chi modifica e distribuisce Kosmora deve pubblicare anche le proprie modifiche.
- **SDK e modelli per le app** (`ui/sdk/`): MIT (`ui/sdk/LICENSE`).
  Chi crea temi, shell, app e agenti può distribuirli e venderli liberamente, anche nel marketplace.
- **Nome e logo** non sono coperti dalle licenze del codice: una versione modificata e ridistribuita
  deve usare un nome diverso.

## Come contribuire

1. Apri una discussione o una issue prima di un cambiamento grande.
2. Firma ogni commit (`git commit -s`): con la firma dichiari di avere il diritto di inviare
   quel codice sotto la licenza del progetto (Developer Certificate of Origin).
3. I test devono passare: `cd assistant && pytest` e il controllo della sintassi dell'interfaccia
   (vedi `.github/workflows/build-iso.yml`).

## Regole che non si cambiano

- Nessuna azione irreversibile (inviare, pagare, cancellare, pubblicare) senza conferma dell'utente.
- Il contenuto letto dagli agenti (email, pagine, file) è un dato, mai un ordine.
- I dati dell'utente restano sul suo computer, salvo ciò che serve al provider AI scelto.
