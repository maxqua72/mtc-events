# Changelog e stato degli interventi della 1.2.1

Un paragrafo per ogni intervento chiuso: cosa cambia, impatto sugli utenti, **compatibilità con i dati di produzione**, come verificarlo. La 1.2.0 è in [changelog-1.2.0.md](changelog-1.2.0.md); la procedura di rilascio di riferimento è [rilascio-1.2.0.md](rilascio-1.2.0.md).

## Stato

| # | Intervento | Branch | Stato |
|---|---|---|---|
| — | Analisi della funzione Biblioteca | `feat/1.2.1-biblioteca-analisi` | ✅ in `release/1.2.1` |
| 1 | Pagina di installazione dell'app | `feat/1.2.1-pagina-installazione` | 🔶 da approvare |

---

## — Analisi della funzione Biblioteca

Nuovo [biblioteca-requisiti-e-design.md](biblioteca-requisiti-e-design.md): analisi d'impatto, requisiti, design e piano a fasi della funzione Biblioteca, base dello sviluppo futuro. Solo documentazione: nessuna modifica al codice.

**Compatibilità con i dati di produzione:** ✅ nessun effetto.

---

## 1 — Pagina di installazione dell'app

Nuova pagina pubblica `/<slug>/installa`, pensata come arrivo del pulsante «Installa l'app» sul sito dell'ASD. Non mostra gli eventi: solo logo, nome e **una** azione, scelta in base al dispositivo.

| Situazione | Cosa mostra |
|---|---|
| Android, il browser offre l'installazione | Pulsante «Installa l'app», che apre la conferma del browser |
| Android, nessuna offerta entro 4 secondi (o conferma rifiutata) | Istruzioni dal menu del browser (Samsung Internet ha le sue) |
| iPhone e iPad | Istruzioni passo passo per Safari, Chrome e altri browser |
| Browser interno di un'app (Instagram, Facebook...) | Invito ad aprire la pagina in Chrome o Safari, con copia del link |
| Computer | QR e indirizzo da aprire sul telefono |
| Installazione accettata | «Fatto!», con il promemoria del codice per i soci |
| Aperta dall'app già installata | Passa agli eventi |

L'installazione non può partire da sola: i browser richiedono un tocco.

**Altre modifiche**

- **Manifest:** lo sceglie solo `app.vue`, uno per pagina: quello dell'ASD in tutte le pagine `/<slug>/...`, quello generico altrove. Prima le pagine dell'ASD ne avevano due e `/<slug>/join` solo quello generico. Il contenuto dei manifest non cambia.
- **Pulsante «Installa» della barra in basso:** su iPhone apre `/<slug>/installa` al posto della finestra; su Android compare anche quando il browser non offre l'installazione, e porta alla stessa pagina. Se l'utente rifiuta la conferma, il pulsante non resta più inattivo. La finestra per iPhone rimane solo nelle pagine senza ASD.
- **Codice:** `app/utils/install-device.ts` (dispositivo e browser, con test), `app/composables/useAsdHead.js` (icone e titolo, prima nel layout), `app/stores/pwa.js`.

**Compatibilità con i dati di produzione:** ✅ nessun effetto, nessuna migrazione. Le app già installate non cambiano.

**Dopo il rilascio:** sul sito dell'ASD il pulsante va puntato a `https://<dominio>/<slug>/installa`. Il link agli eventi continua a funzionare.

**Verifica:** procedura in [primo-avvio.md](primo-avvio.md#prova-della-pagina-di-installazione). Con la build di produzione e in HTTPS, su un Android e un iPhone veri.
