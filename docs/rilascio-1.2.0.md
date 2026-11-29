# Rilascio in produzione della 1.2.0

Tutte le azioni per portare in produzione la 1.2.0, in ordine. I dettagli di ogni punto stanno nella voce indicata di [changelog-1.2.0.md](changelog-1.2.0.md).

Produzione prima del rilascio: versione 1.1.1 con PM2 (file `ecosystem`), dietro nginx (un sottodominio per app, server condiviso), solo admin e manager; i visitatori installano la PWA da soli. Esito e cose rimandate al punto 8. Il repository è pubblico: dominio, percorsi e porta del server non sono scritti qui. `<dominio di produzione>`, `<cartella app>` (cartella dell'app sul server), `<file ecosystem>` (file di PM2 con le variabili), `<script di deploy>`, `<file nginx>` (configurazione del sito) e `<porta>` (porta interna dell'app) indicano i valori reali, annotati fuori dal repository.

**Nessun utente viene disconnesso** al rilascio (voce 12) e **nessuna migrazione parte da sola**. L'unica migrazione (001) è da lanciare a mano dopo il deploy.

---

## 1. Prima del deploy: controlli in sola lettura sul DB di produzione

Tutti i controlli di questo punto **leggono soltanto** e restituiscono conteggi o elenchi senza dati personali. Si incollano nella shell di **MongoDB Compass** (scheda «MONGOSH» in basso) già collegata e autenticata al DB di produzione, oppure in `mongosh`: non servono URI, password né il progetto. Prima di tutto:

```js
use mtcevents
```

**1a. Documenti che il form non salverebbe più (voce 7)**

```js
const t = { $nin: [null, ""], $not: /^\d{1,2}:\d{2}(:\d{2})?$/ }
const l = /^\s*(?!(https?|mailto|tel):)[a-z][a-z0-9+.-]*:/i
const links = ["link_registration", "link_flyer", "image_url", "link_map", "map_url", "registration_sections.link"]
for (const c of ["events", "generators"]) print(c, JSON.stringify({
  orari: db[c].countDocuments({ $or: [{ start_time: t }, { end_time: t }, { program: { $elemMatch: { $or: [{ start_time: t }, { end_time: t }] } } }] }),
  link: db[c].countDocuments({ $or: links.map(f => ({ [f]: l })) }),
  senzaTitolo: db[c].countDocuments({ $or: [{ title: { $exists: false } }, { title: "" }, { title: null }] })
}))
print("asd", db.associations.countDocuments({ $or: [{ slug: { $not: /^[a-z0-9][a-z0-9_-]*$/ } }, { theme_color: { $nin: [null, ""], $not: /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,30})$/ } }] }))
```

Atteso: tutti 0. Altrimenti quei documenti non si salvano dal form finché il manager non corregge il campo indicato nell'errore.

**1b. Email in coda per tipo e stato (voce 8)**

```js
db.email_queue.aggregate([{ $group: { _id: { type: "$type", status: "$status" }, n: { $sum: 1 } } }])
```

Le email `failed` della 1.1.x non vengono ritentate. Gli inviti ai soci (`type: "invite"`) falliti vanno reinviati dalla pagina soci, se il socio esiste ancora.

**1c. Giorni doppi dello stesso generatore (voce 13)**

```js
db.events.aggregate([{ $match: { generator_id: { $exists: true } } }, { $group: { _id: { g: "$generator_id", d: { $dateToString: { format: "%Y-%m-%d", date: "$start_date", timezone: "Europe/Rome" } } }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $count: "giorni_doppi" }])
```

Atteso: nessun risultato. Altrimenti cancellare a mano i doppioni (uno per giorno), o l'indice unico del rolling non si crea (log `[ROLLING]`).

**1d. Tessere: stato e scadenza (voci 10, 11, 15)**

```js
db.memberships.find({}, { _id: 0, status: 1, expiry_date: 1, has_email_hash: { $toBool: "$email_hash" } })
```

Dalla 1.2.0 una tessera conta solo se `status` è `active` e `expiry_date` è nel futuro: le altre risultano chiuse (si rinnovano dalla pagina soci). `has_email_hash` è `null` finché non si lancia la migrazione 001 (punto 5).

**1e. File caricati (voce 9)**

Copiare tutto il contenuto di `scripts/audit/check-uploads.mongosh.js` e incollarlo nella shell. Atteso: `totale: N` con `nonAmmessi`, `tipoDiverso`, `troppoGrandi` e `senzaDati` vuoti. I file `nonAmmessi` dalla 1.2.0 si scaricano invece di aprirsi nella pagina: ricaricarli in PNG, JPG, WEBP o PDF. In alternativa, dal PC con la `MONGODB_URI` di produzione: `node scripts/audit/check-uploads.mjs`.

> Se incollando un blocco compare `Identifier '…' has already been declared`, le costanti di un blocco precedente sono rimaste nella sessione: chiudere e riaprire la shell. Lo script 1e non ha questo problema.

## 2. Backup

Sul server, prima di tutto il resto. `mongodump` è un client: **non serve `sudo`**, e i file restano nella home. Host e porta si scrivono esplicitamente e la password la chiede il comando, così l'URI con la password non finisce nella cronologia:

```bash
mongodump --host 127.0.0.1 --port 27017 --username <utente> --authenticationDatabase <db di autenticazione> --db mtcevents --out ~/backup-prima-della-1.2.0
```

`<db di autenticazione>` è quello in cui l'utente è stato creato, non il suo ruolo. Dall'URI dell'app: il valore di `authSource=` se c'è, altrimenti il database nel percorso (`mongodb://utente:pwd@host:porta/QUESTO`), altrimenti `admin`. Basta un utente con lettura su `mtcevents`. Controllo: `~/backup-prima-della-1.2.0/mtcevents/` contiene i file `.bson` delle collezioni.

Poi la copia dell'app e del pacchetto in uso, per tornare indietro:

```bash
sudo cp -a <cartella app> <cartella app>-1.1.1
```

```bash
mv ~/mtc-events/build.zip ~/mtc-events/build-1.1.1.zip
```

## 3. Configurazione

### Variabili d'ambiente (PM2: `<file ecosystem>`, blocco `env`)

In produzione l'app gira con PM2 e le variabili stanno nel file `ecosystem`, non in un `.env`. Per vedere quali sono impostate senza stamparne i valori segreti, dalla cartella del file:

```bash
node -e '
const cfg = require(require("path").resolve("<file ecosystem>"))
const SAFE = ["NODE_ENV","PORT","NITRO_PORT","HOST","NITRO_HOST","TRUST_PROXY_HOPS","APP_TIMEZONE","LOG_LEVEL","EMAIL_DAILY_LIMIT","EMAIL_MONTHLY_LIMIT","UPLOAD_MAX_MB"]
for (const app of cfg.apps || [cfg]) for (const [k, v] of Object.entries(app.env || {})) {
  const s = String(v)
  console.log(k, "=", SAFE.includes(k) ? s : /^(https?|mongodb(\+srv)?):\/\//.test(s) ? s.split("://")[0] + "://… (" + s.length + " caratteri)" : "(" + s.length + " caratteri)")
}'
```

| Variabile | Azione | Voce |
|---|---|---|
| `PUBLIC_BASE_URL` | **Nuova, obbligatoria.** `https://<dominio di produzione>`, senza `/` finale. Senza: inviti e notifiche di prova rispondono 503 e all'avvio il log scrive `[CONFIG] PUBLIC_BASE_URL mancante`. | 8 |
| `TRUST_PROXY_HOPS` | **Nuova, da impostare a `1`** (nginx davanti). Senza, tutti i client condividono i limiti per IP e pochi errori bloccano tutti per 15 minuti. | 5 |
| `HOST` | **Da `0.0.0.0` a `127.0.0.1`.** Con `0.0.0.0` l'app risponde anche sulla sua porta all'IP pubblico, saltando nginx: niente HTTPS e, con `TRUST_PROXY_HOPS=1`, un client potrebbe falsificare `X-Forwarded-For` e aggirare i limiti ai tentativi. Richiede che `proxy_pass` di nginx punti a `127.0.0.1` o `localhost`. | 5 |
| `NUXT_MONGODB_URI` | È il nome usato in produzione (Nuxt lo legge al posto di `MONGODB_URI`). Host `127.0.0.1` invece di `0.0.0.0`: stesso effetto, ma esplicito. | — |
| `CRON_SECRET` | Almeno **16 caratteri**, altrimenti i cron rispondono 503. Deve coincidere con quello usato dallo scheduler (`~/.cron_env`). | 3 |
| `EMAIL_FROM_DOMAIN` | Facoltativa: dominio dei mittenti, se diverso da quello di `PUBLIC_BASE_URL`. Deve essere verificato su Resend. | 8 |
| `EMAIL_DAILY_LIMIT`, `EMAIL_MONTHLY_LIMIT` | Facoltative (default 90 e 2800, sotto il piano gratuito di Resend). | 8 |
| `UPLOAD_MAX_MB`, `APP_TIMEZONE`, `LOG_LEVEL` | Facoltative (default 10, `Europe/Rome`, `info`). | 9, 13, 17 |
| `BLIND_INDEX_KEY` | Facoltativa: se manca è derivata da `ENCRYPTION_KEY`. Se la si imposta, farlo **prima** della migrazione 001. | 11 |
| `NODE_ENV` | Non indispensabile: la build è già in modalità produzione. | — |
| `RESEND_TEST_RECIPIENT`, `ALGORITHM` | Ignorate in produzione (la prima vale solo fuori produzione, la seconda non è usata dal codice). | — |

`ENCRYPTION_KEY`, `NUXT_SESSION_PASSWORD`, `RESEND_API_KEY`, `FIREBASE_SERVICE_ACCOUNT` e `NUXT_PUBLIC_FIREBASE_*` restano **invariate**: cambiare `NUXT_SESSION_PASSWORD` disconnetterebbe tutti, cambiare `ENCRYPTION_KEY` renderebbe illeggibili email e cognomi dei soci.

Le modifiche al file entrano in uso quando PM2 lo rilegge: lo script di deploy fa `pm2 delete` + `pm2 start` del file. Per applicarle senza deploy: `sudo pm2 delete mtc-events && sudo pm2 start <file ecosystem> && sudo pm2 save` (`pm2 restart --update-env` prenderebbe le variabili della shell, non quelle del file).

### nginx (`<file nginx>`)

| Cosa | Perché | Voce |
|---|---|---|
| `proxy_pass http://127.0.0.1:<porta>;` | Necessario con `HOST=127.0.0.1`. | 5 |
| `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` | Con `TRUST_PROXY_HOPS=1` il server legge l'IP del client da questo header. | 5 |
| `client_max_body_size 10m;` nel blocco `server` HTTPS, dopo `server_name` | Il default di nginx è 1 MB: file più grandi vengono rifiutati prima di arrivare all'app. **Mancava** ed è stato aggiunto con la 1.2.0. | 9 |

Procedura: copia del file (`sudo cp <file nginx> <file nginx>.bak-1.1.1`), modifica, `sudo nginx -t` (gli avvisi `protocol options redefined` di altri siti sono preesistenti e innocui), `sudo systemctl reload nginx`.

### Scheduler dei cron (crontab dell'utente)

Le chiamate partono dal server stesso, con il segreto letto da `~/.cron_env`:

| Orario | Endpoint |
|---|---|
| ogni giorno alle 5:00 | `http://127.0.0.1:<porta>/api/cron/rolling` |
| ogni giorno alle 8:30 | `http://127.0.0.1:<porta>/api/cron/flush-email` |

Una volta al giorno basta anche per la coda email: inviti ed email di prova partono subito, in coda restano solo i nuovi tentativi dopo un errore e le email oltre la quota. La frequenza non cambia il consumo delle quote (la pagina di stato avvisa oltre 26 ore).

## 4. Deploy

1. **In locale**, dall'ultima versione di `release/1.2.0`: `npm ci`, `npm test`, `npm run build`. Il `postbuild` (`scripts/build/package-build.mjs`) crea `build.zip` con `.output` e un `mtc-events-deps.json` **completo**. Annotare l'impronta: `(Get-FileHash build.zip -Algorithm SHA256).Hash`.
2. **Caricamento:** `scp build.zip <utente>@<server>:~/mtc-events/build.zip`, poi sul server `sha256sum ~/mtc-events/build.zip` deve dare la stessa impronta (in minuscolo).
3. **Deploy:** `bash <script di deploy> 2>&1 | tee ~/deploy-1.2.0.log`. Lo script estrae lo zip in `<cartella app>` (`rsync --delete`), installa le dipendenze in `.output/server` con `npm install --omit=dev`, applica la patch di protobufjs e riavvia con PM2 (`delete` + `start` del file `ecosystem`). L'app resta ferma per circa un minuto.
4. **Controllo:** `sudo pm2 list` (colonna `↺` ferma a 0), `sudo pm2 logs mtc-events --lines 30 --nostream` (`[FIREBASE ADMIN] ✅`, `Listening on http://127.0.0.1:<porta>`, `Successfully connected to MongoDB`, nessuna riga `[CONFIG]`), `curl -s http://127.0.0.1:<porta>/api/health` → `{"ok":true}`.
5. **Se l'app non parte:** `sudo pm2 delete mtc-events; sudo rsync -a --delete <cartella app>-1.1.1/ <cartella app>/; sudo pm2 start <file ecosystem>; sudo pm2 save`.

Messaggi attesi e innocui durante il deploy: `find: '<cartella app>/public/': No such file or directory` e `cp: cannot create regular file './package.json': Permission denied`. Il secondo vuol dire che lo script, senza `sudo` su quel `cp`, non copia `mtc-events-deps.json` e `npm install` usa il `package.json` che Nitro mette nella build, che elenca comunque tutte le dipendenze con versioni esatte (da correggere nello script). L'avviso `DEP0060 util._extend` nel log viene da una libreria esterna.

**Perché `mtc-events-deps.json` è cambiato (1.2.0).** `npm install` toglie da `node_modules` tutto ciò che il `package.json` non elenca. Fino alla 1.1.1 l'elenco era scritto a mano, con versioni `latest`: al deploy npm installava le versioni più recenti, diverse da quelle della build, e toglieva i pacchetti non elencati. La 1.2.0, deployata così, non partiva (mancavano `zod`, `node-forge`, `svix`, `jose`, `@grpc/proto-loader`...). Ora il `postbuild` mette nello zip l'elenco completo che Nitro genera per la build (`.output/server/package.json`, versioni esatte) più le voci di `mtc-events-deps.json` del progetto, che resta l'elenco delle librerie inserite nel bundle, con versioni fissate. Inoltre `.output` viene copiata seguendo i collegamenti (junction) che Nitro crea in `node_modules` e che `Compress-Archive` ignorava.

Le nuove collezioni (`rate_limits`, `sessions`, `cron_runs`) e i loro indici si creano da sole al primo uso.

## 5. Subito dopo il deploy

### Migrazione 001 (impronta delle email dei soci)

Va lanciata anche con poche tessere: finché manca l'impronta, una tessera non si trova per email e non si collega al manager (voce 11). Si usa `mongosh` da riga di comando sul server (**non** la shell di Compass, che non può leggere le chiavi). Copiare lo script: `scp scripts/migrations/001-email-blind-index.mongosh.js <utente>@<server>:~/mtc-events/`.

`ENCRYPTION_KEY` si legge direttamente dal file `ecosystem` e si passa solo al comando: nella cronologia resta il comando, non la chiave. La password di MongoDB la chiede `mongosh`. Prima la prova, senza scritture:

```bash
ENCRYPTION_KEY="$(node -p "require('<file ecosystem>').apps[0].env.ENCRYPTION_KEY")" mongosh "mongodb://127.0.0.1:27017/<db di autenticazione>" --username <utente> --file ~/mtc-events/001-email-blind-index.mongosh.js
```

Se il riepilogo dice «Email non decifrabili: 0», si applica con l'indice:

```bash
MIGRATION_APPLY=1 MIGRATION_INDEX=1 ENCRYPTION_KEY="$(node -p "require('<file ecosystem>').apps[0].env.ENCRYPTION_KEY")" mongosh "mongodb://127.0.0.1:27017/<db di autenticazione>" --username <utente> --file ~/mtc-events/001-email-blind-index.mongosh.js
```

È idempotente: rilanciarla non cambia nulla. Le email uguali tra soci (genitore e figlio) sono ammesse. Controllo in Compass: `db.memberships.find({}, { _id: 0, has_email_hash: { $toBool: "$email_hash" } })` → `true` per tutte. Con un file `.env` si può usare `MIGRATION_ENV_FILE=/percorso/.env` al posto di `ENCRYPTION_KEY=...`.

### Verifiche

| Verifica | Come |
|---|---|
| Stato del server | Admin → «Stato del server» (`/admin/stato`): versione 1.2.0, ambiente `production`, database che risponde, tutte le voci di configurazione in verde. |
| Email | Nella stessa pagina, «Email di prova» al proprio indirizzo: deve arrivare, con mittente sul dominio verificato. |
| Cron | «Esegui ora» su entrambi; il giorno dopo, passati gli orari del crontab, l'ultima esecuzione deve risultare «scheduler». Se restano in ritardo, lo scheduler non raggiunge l'app o il segreto è sbagliato (401/503). |
| Monitoraggio | `GET https://<dominio di produzione>/api/health` risponde `{ "ok": true }`. |
| Accessi | Admin: login su `/login`. Manager: l'app resta connessa senza reinserire il codice. Visitatore: pagine pubbliche e PWA come prima. |
| Notifiche push | La «Notifica di prova» va ai dispositivi dell'**utente admin**: sul telefono, nell'app installata, entrare come admin (pagina di attivazione → credenziali), profilo → «Attiva notifiche», poi la prova dal PC. Un telefono in modalità «Visitatore» non registra il token. Per i soci: [primo-avvio.md](primo-avvio.md#procedura-di-prova-su-telefono). |
| CSP (solo report) | Console del browser su pagine pubbliche e gestione: nessun messaggio «Content Security Policy». |
| Versione | In basso nella barra laterale compare `v1.2.0`. |

## 6. Cosa cambia per gli utenti

- **Visitatori:** nulla. Le API pubbliche non espongono più i dati dei manager (nome, cognome, email) che la 1.1.1 includeva nei dati dell'ASD (voce 4).
- **Manager:** restano connessi come manager. Le notifiche si attivano con un tocco dal profilo («Attiva notifiche»), una volta per dispositivo; su iPhone serve l'app installata sulla Home. I soci non si cancellano più: si chiude la tessera.
- **Admin:** nuove voci «Documenti legali» e «Stato del server»; le ASD si archiviano invece di essere cancellate; «Disconnetti da tutti i dispositivi» nella scheda del manager.
- **Soci:** chi aveva attivato la tessera con la 1.1.1 torna «Visitatore» e reinserisce il codice **una volta** (voce 10); poi l'app resta attiva senza scadenza finché la tessera è valida.

## 7. Dopo il rilascio

- **Log della 1.1.x:** quelli già scritti sul server possono contenere email, codici manager e dati FCM. Trattarli come riservati ed eventualmente cancellarli o ruotarli (voce 6).
- **Tornare indietro:** rimettere la cartella della 1.1.1 e riavviare (comando al punto 4). I dati aggiunti dalla 1.2.0 (`email_hash`, `sessions`, `rate_limits`, `cron_runs`, `archived_at`) non danno fastidio alla 1.1.1. Ripristinare il backup del punto 2 solo se serve davvero: si perderebbero i dati inseriti dopo.
- **Rami git:** `feat/1.2.0-rilascio` in `release/1.2.0`, poi `release/1.2.0` in `main` con il tag `v1.2.0`.

## 8. Esito del rilascio (29/11/2026)

Rilasciata la 1.2.0 seguendo questa guida. Controlli del punto 1 tutti puliti (nessun documento bloccato, nessun giorno doppio, file caricati regolari); tessere aggiornate dalla migrazione 001; email di prova, cron, health, pagine pubbliche e CSP verificati. Le note sulla configurazione del server e le verifiche rimandate sono annotate fuori dal repository.

Miglioramenti previsti nel codice (1.2.1):

| Cosa | Dettaglio |
|---|---|
| Pagina di stato | Mostrare anche il messaggio d'errore di Firebase, non solo il codice. |
| Service worker della PWA | `non-precached-url "/"` di workbox (preesistente dalla 1.1.1): togliere `navigateFallback: '/'` da `nuxt.config.ts`, la pagina `/` non è precaricata in un'app SSR. |
| CSP | Se la console resta pulita nelle prossime settimane, passare da Report-Only a CSP attiva (voce 9). |
