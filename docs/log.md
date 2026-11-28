# Log

Cosa scrive l'applicazione nei log e come aggiungere un log senza esporre dati. Introdotto nella 1.2.0 (`feat/1.2.0-log-hygiene`).

## La regola

Nei log **non** vanno mai:

- email e cognomi (dei soci, dei manager, degli admin);
- codici di accesso (codice socio a 6 caratteri, codice manager a 9, `join_token`), token FCM, token di sessione o cookie;
- password, hash, salt, segreti (`CRON_SECRET`, `NUXT_SESSION_PASSWORD`, `ENCRYPTION_KEY`, chiavi API), il service account di Firebase;
- oggetti interi di sessione, utente, socio, manager o risposte di servizi esterni (FCM, Resend), che contengono i dati qui sopra;
- oggetti d'errore interi: possono contenere la richiesta, gli header (cookie) o l'URI del database con la password.

Vale anche per il codice in `app/`: store, middleware e componenti girano anche nel **rendering lato server**, quindi i loro `console.log` finiscono nei log di produzione, non solo nella console del browser.

Si possono scrivere: ID (`_id` di MongoDB), slug, nomi dei file, conteggi, stati (`loggedIn: true`, `isAdmin: false`), codici d'errore.

## Scrivere un errore

Sul server gli errori si scrivono con `safeError` (`server/utils/safe-log.ts`, disponibile ovunque in `server/` senza import):

```ts
try {
  // ...
} catch (err) {
  console.error('[EMAIL] Errore invio', mail._id, safeError(err))
}
```

`safeError` restituisce solo nome, codice e messaggio dell'errore, e dal testo toglie:

| Cosa | Diventa |
|---|---|
| credenziali negli URI (`mongodb://utente:password@host`) | `mongodb://***@host` |
| `Bearer …` / `Basic …` | `Bearer ***` |
| chiavi private PEM | `[chiave privata]` |
| email | `***@dominio` |
| sequenze di 32 o più caratteri senza spazi né `/` (token FCM, JWT, hash, chiavi API) | `[redatto]` |

Gli ObjectId (24 caratteri) e i percorsi dei file restano leggibili. `redactSensitive(testo)` applica le stesse sostituzioni a un testo qualsiasi.

Eccezione: l'errore di inizializzazione di Firebase scrive solo il codice, perché il messaggio di un JSON non valido può contenere un pezzo della chiave privata.

## Il controllo automatico

`tests/server/log-hygiene.test.ts` (eseguito con `npm test`) legge tutti i file di `server/` e `app/` e fallisce se:

- un `console.*` riceve una variabile o un'espressione il cui nome contiene `email`, `token`, `password`, `salt`, `secret`, `credential`, `cookie`, `session`, `payload`, `identities`, oppure un oggetto `….auth` intero;
- sul server un `console.*` riceve direttamente `e`, `err` o `error` invece di `safeError(...)`.

Il testo fisso delle stringhe non conta (`'Email inviata'` va bene), le espressioni dentro `${…}` sì. I log nei commenti vengono ignorati.

Il controllo guarda i **nomi**: un oggetto sensibile con un nome innocuo (`data`, `result`) non viene riconosciuto. Prima di stampare un oggetto, stampare solo i campi che servono.

## Log rimasti

Restano log informativi senza dati personali, soprattutto nello store utente e nei middleware (`[STORE INIT]`, `[MIDDLEWARE LOAD]`), utili per il debug delle sessioni. Si possono ridurre in futuro con un livello di log configurabile (intervento `tooling`).
