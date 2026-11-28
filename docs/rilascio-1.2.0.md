# Rilascio in produzione della 1.2.0

Tutte le azioni per portare in produzione la 1.2.0, in ordine. I dettagli di ogni punto stanno nella voce indicata di [changelog-1.2.0.md](changelog-1.2.0.md).

Produzione oggi: versione 1.1.1, dietro nginx (un sottodominio per app, server condiviso), solo admin e manager; nessun socio inserito; i visitatori installano la PWA da soli. Il dominio non è scritto qui: `<dominio di produzione>` indica l'indirizzo pubblico dell'app.

**Nessun utente viene disconnesso** al rilascio (voce 12) e **nessuna migrazione parte da sola**. L'unica migrazione (001) è da lanciare a mano dopo il deploy.

---

## 1. Prima del deploy: controlli in sola lettura sul DB di produzione

In `mongosh`, dopo `use mtcevents`. Restituiscono solo conteggi.

| Controllo | Voce | Se il risultato non è 0 / vuoto |
|---|---|---|
| Orari, link, titoli, slug e colori non validi in eventi, generatori, ASD | 7 | Quei documenti non si salvano dal form finché il manager non corregge il campo indicato nell'errore. Correggerli prima o dopo, a mano o dal form. |
| Email in coda per tipo e stato (`db.email_queue.aggregate(...)`) | 8 | Gli inviti ai soci della 1.1.x in `failed` non vengono ritentati: reinviarli dalla pagina soci. |
| Giorni doppi dello stesso generatore | 13 | Cancellare a mano i doppioni (uno per giorno); altrimenti l'indice unico del rolling non si crea (log `[ROLLING]`). |

E dal PC, con la `MONGODB_URI` di produzione (anche tramite tunnel SSH):

```powershell
node scripts/audit/check-uploads.mjs
```

Elenca i file caricati fuori whitelist (png, jpg, webp, pdf, svg senza script): dalla 1.2.0 si scaricano invece di aprirsi nella pagina. Se ce ne sono, ricaricarli in un formato ammesso (voce 9).

## 2. Backup

Sul server, prima di tutto il resto:

```bash
mongodump --uri "<MONGODB_URI>" --db mtcevents --out backup-prima-della-1.2.0
```

Conservare anche una copia della cartella attuale dell'app (la 1.1.1), per poter tornare indietro.

## 3. Configurazione

### Variabili d'ambiente (`.env` di produzione)

| Variabile | Azione | Voce |
|---|---|---|
| `PUBLIC_BASE_URL` | **Nuova, obbligatoria.** `https://<dominio di produzione>`, senza `/` finale. Senza: inviti e notifiche di prova rispondono 503 e all'avvio il log scrive `[CONFIG] PUBLIC_BASE_URL mancante`. | 8 |
| `TRUST_PROXY_HOPS` | **Nuova, da impostare a `1`** (nginx davanti). Senza, tutti i client condividono i limiti per IP e pochi errori bloccano tutti per 15 minuti. | 5 |
| `CRON_SECRET` | Controllare che abbia **almeno 16 caratteri**, altrimenti i cron rispondono 503. | 3 |
| `EMAIL_FROM_DOMAIN` | Facoltativa: dominio dei mittenti, se diverso da quello di `PUBLIC_BASE_URL`. Deve essere verificato su Resend. | 8 |
| `EMAIL_DAILY_LIMIT`, `EMAIL_MONTHLY_LIMIT` | Facoltative (default 90 e 2800). | 8 |
| `UPLOAD_MAX_MB` | Facoltativa (default 10). | 9 |
| `APP_TIMEZONE` | Facoltativa (default `Europe/Rome`). | 13 |
| `BLIND_INDEX_KEY` | Facoltativa: se manca è derivata da `ENCRYPTION_KEY`. Se la si imposta, farlo **prima** della migrazione 001. | 11 |
| `LOG_LEVEL` | Facoltativa (default `info` in produzione). | 17 |

`ENCRYPTION_KEY`, `NUXT_SESSION_PASSWORD`, `MONGODB_URI`, `RESEND_API_KEY`, `FIREBASE_SERVICE_ACCOUNT` e `NUXT_PUBLIC_FIREBASE_*` restano **invariate**: cambiare `NUXT_SESSION_PASSWORD` disconnetterebbe tutti, cambiare `ENCRYPTION_KEY` renderebbe illeggibili email e cognomi dei soci.

### nginx (blocco del sottodominio di mtc-events)

| Cosa | Perché | Voce |
|---|---|---|
| `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (o `$remote_addr`) | Con `TRUST_PROXY_HOPS=1` il server legge l'IP del client da questo header; se nginx non lo imposta, il client potrebbe falsificarlo. | 5 |
| `client_max_body_size 10m;` (almeno `UPLOAD_MAX_MB`) | Il default di nginx è 1 MB: file più grandi vengono rifiutati prima di arrivare all'app. | 9 |
| Facoltativo: `location /api/cron/ { allow 127.0.0.1; deny all; ... }` | Dietro nginx sulla stessa macchina ogni richiesta sembra locale, quindi il controllo «solo locale» di `/api/cron/rolling` non distingue le chiamate esterne. La protezione resta `CRON_SECRET`; il blocco in nginx è un livello in più. | 3, 5 |

Dopo la modifica: `nginx -t` e poi `systemctl reload nginx` (o il comando in uso sul server).

### Scheduler dei cron

Gli URL non cambiano. Ogni chiamata deve avere `Authorization: Bearer <CRON_SECRET>` e partire dal server stesso (`http://127.0.0.1:<porta>/api/cron/...` oppure tramite nginx locale):

| Endpoint | Frequenza |
|---|---|
| `GET /api/cron/flush-email` | ogni 15–60 minuti (la pagina di stato avvisa se passano più di 2 ore) |
| `GET /api/cron/rolling` | una volta per notte (avviso oltre 26 ore) |

## 4. Deploy

1. In locale, dall'ultima versione di `release/1.2.0`: `npm ci`, `npm test`, `npm run build`. Il `postbuild` crea `build.zip` (`.output` + `mtc-events-deps.json`).
2. Le dipendenze di runtime esterne (`mtc-events-deps.json`) **non cambiano** rispetto alla 1.1.1: l'unica nuova dipendenza, `zod`, è già inclusa in `.output`.
3. Sul server: fermare l'app, sostituire i file con il contenuto di `build.zip` come per i rilasci precedenti, aggiornare `.env` (punto 3), riavviare.
4. Nel log di avvio non devono comparire righe `[CONFIG]` di variabili mancanti.

Le nuove collezioni (`rate_limits`, `sessions`, `cron_runs`) e i loro indici si creano da sole al primo uso.

## 5. Subito dopo il deploy

### Migrazione 001 (impronta delle email dei soci)

In produzione oggi le tessere sono poche o nessuna, ma la migrazione va lanciata comunque: finché manca l'impronta, una tessera non si trova per email e non si collega al manager (voce 11). Sul server, con lo stesso `.env` dell'app, dopo aver copiato `scripts/migrations/001-email-blind-index.mongosh.js`:

```bash
MIGRATION_ENV_FILE=/percorso/.env mongosh "<MONGODB_URI>" --file 001-email-blind-index.mongosh.js
```

Se il riepilogo è corretto (nessuna email non decifrabile):

```bash
MIGRATION_ENV_FILE=/percorso/.env MIGRATION_APPLY=1 MIGRATION_INDEX=1 mongosh "<MONGODB_URI>" --file 001-email-blind-index.mongosh.js
```

È idempotente: rilanciarla non cambia nulla. Le email uguali tra soci (genitore e figlio) sono ammesse.

### Verifiche

| Verifica | Come |
|---|---|
| Stato del server | Admin → «Stato del server» (`/admin/stato`): tutte le voci di configurazione in verde, database che risponde. |
| Email | Nella stessa pagina, «Email di prova» al proprio indirizzo: deve arrivare, con mittente sul dominio verificato. |
| Cron | Nella stessa pagina, «Esegui ora» su entrambi; entro un giorno devono comparire esecuzioni «scheduler». Se restano in ritardo, lo scheduler non raggiunge l'app o il segreto è sbagliato (401/503). |
| Monitoraggio | `GET https://<dominio di produzione>/api/health` risponde `{ "ok": true }`. |
| Accessi | Admin: login su `/login`. Manager: l'app resta connessa senza reinserire il codice. Visitatore: pagine pubbliche e PWA come prima. |
| Notifiche push | Procedura di prova su telefono in [primo-avvio.md](primo-avvio.md#procedura-di-prova-su-telefono) (Android e iPhone con app installata), più «Notifica di prova» dalla pagina di stato dopo aver attivato le notifiche dal profilo. |
| CSP (solo report) | Aprire la console del browser su pagine pubbliche, gestione, PWA installata e notifiche: se non compaiono violazioni CSP, in un rilascio successivo la si può attivare davvero (voce 9). |
| Versione | In basso nella barra laterale (e nella pagina di stato) compare `v1.2.0`. |

## 6. Cosa cambia per gli utenti

- **Visitatori:** nulla. Le API pubbliche non espongono più i dati dei manager (nome, cognome, email) che la 1.1.1 includeva nei dati dell'ASD (voce 4).
- **Manager:** restano connessi. Le notifiche si attivano con un tocco dal profilo («Attiva notifiche»), una volta per dispositivo; su iPhone serve l'app installata sulla Home. I soci non si cancellano più: si chiude la tessera.
- **Admin:** nuove voci «Documenti legali» e «Stato del server»; le ASD si archiviano invece di essere cancellate; «Disconnetti da tutti i dispositivi» nella scheda del manager.
- **Soci** (quando verranno inseriti): codice una volta, poi l'app resta attiva senza scadenza finché la tessera è valida.

## 7. Dopo il rilascio

- **Log della 1.1.x:** quelli già scritti sul server possono contenere email, codici manager e dati FCM. Trattarli come riservati ed eventualmente cancellarli o ruotarli (voce 6).
- **Tornare indietro:** rimettere la cartella della 1.1.1 e riavviare. I dati aggiunti dalla 1.2.0 (`email_hash`, `sessions`, `rate_limits`, `cron_runs`, `archived_at`) non danno fastidio alla 1.1.1. Ripristinare il backup del punto 2 solo se serve davvero: si perderebbero i dati inseriti dopo.
- **Rami git:** dopo il rilascio, `release/1.2.0` va unito in `main` e si mette il tag `v1.2.0`.
