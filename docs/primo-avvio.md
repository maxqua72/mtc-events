# mtc-events: primo avvio da database vuoto

Questa guida configura un'istanza di mtc-events partendo da un MongoDB vuoto, fino al primo socio attivo.
Vale per l'ambiente locale di test e, con le avvertenze indicate, anche per una nuova installazione.

Fa riferimento al branch `release/1.2.0` (in sviluppo); dove la produzione (1.1.1, branch `main`) si comporta diversamente è indicato.
Gli interventi ancora da fare (sessioni con revoca, ecc.) cambieranno alcuni passi: la guida viene aggiornata con ciascuno di essi.

Documenti collegati: [README](README.md) (indice), [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md), [test.md](test.md), [changelog-1.2.0.md](changelog-1.2.0.md).

## Indice

0. [Prerequisiti e variabili d'ambiente](#0-prerequisiti-e-variabili-dambiente)
1. [Creazione del profilo admin](#1-creazione-del-profilo-admin)
2. [Creazione della prima ASD (bootstrap)](#2-creazione-della-prima-asd-bootstrap)
3. [Primo accesso come admin](#3-primo-accesso-come-admin)
4. [Pubblicazione dei documenti legali](#4-pubblicazione-dei-documenti-legali)
5. [Configurazione dell'ASD e nomina del manager](#5-configurazione-dellasd-e-nomina-del-manager)
6. [Primo accesso del manager](#6-primo-accesso-del-manager)
7. [Eventi, generatori e soci](#7-eventi-generatori-e-soci)
8. [Attività pianificate (cron)](#8-attività-pianificate-cron)
9. [Notifiche push (opzionale)](#9-notifiche-push-opzionale)
10. [Indici consigliati (opzionale)](#10-indici-consigliati-opzionale)
11. [Problemi noti durante il primo avvio](#11-problemi-noti-durante-il-primo-avvio)

---

## 0. Prerequisiti e variabili d'ambiente

Servono:

- Node.js, una versione compatibile con Nuxt 4;
- un'istanza MongoDB raggiungibile;
- `mongosh`, oppure la shell integrata di MongoDB Compass;
- facoltativo: un account Resend per le email e un progetto Firebase per le push.

Installa le dipendenze:

```powershell
npm install
```

### Variabili d'ambiente

Si mettono in `.env` (o `.env.local`), nella root del progetto. Il file non va mai committato.

| Variabile | Obbligatoria | Contenuto |
|---|---|---|
| `MONGODB_URI` | sì | URI di connessione, ad esempio `mongodb://127.0.0.1:27017`. Senza questa variabile il server usa `mongodb://127.0.0.1:27017/mtc_events`. In produzione con PM2 si può usare `NUXT_MONGODB_URI`, che Nuxt legge al posto di questa. |
| `ENCRYPTION_KEY` | sì | **Esattamente 32 caratteri.** Cifra email e cognomi dei soci (AES-256-GCM). Senza questa variabile il server non parte. |
| `NUXT_SESSION_PASSWORD` | sì | Almeno 32 caratteri. Sigilla il cookie di sessione `nuxt-session`. |
| `CRON_SECRET` | sì | Segreto che protegge gli endpoint `/api/cron/*`. |
| `TRUST_PROXY_HOPS` | se c'è un proxy | **1.2.0.** Numero di proxy fidati davanti all'app (nginx, IIS, Apache...), di solito `1`. Serve ai limiti sui tentativi per riconoscere l'IP dei client da `X-Forwarded-For`. Senza proxy non va impostata: un valore sbagliato permette di falsificare l'IP. Vedi [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#limiti-ai-tentativi-120). |
| `PUBLIC_BASE_URL` | sì in produzione | **1.2.0.** Indirizzo pubblico dell'app, ad esempio `https://<dominio di produzione>` (senza `/` finale). Serve a costruire i link nelle email, i QR e le notifiche. In produzione, se manca, inviti e notifiche di prova rispondono 503 e all'avvio compare `[CONFIG] PUBLIC_BASE_URL mancante`. In sviluppo, se manca, vale `http://localhost:3000`. |
| `EMAIL_FROM_DOMAIN` | no | **1.2.0.** Dominio dei mittenti (`invito@…`, `sistema@…`). Se manca si usa quello di `PUBLIC_BASE_URL`. Deve essere verificato su Resend. |
| `EMAIL_DAILY_LIMIT`, `EMAIL_MONTHLY_LIMIT` | no | **1.2.0.** Quote di invio, default 90 al giorno e 2800 al mese (sotto i limiti del piano gratuito di Resend). |
| `BLIND_INDEX_KEY` | no | **1.2.0.** Chiave (almeno 32 caratteri) per l'impronta dell'email dei soci (`email_hash`). Se manca è derivata da `ENCRYPTION_KEY`. Se la imposti o la cambi dopo aver inserito soci, rilancia la migrazione 001 con `MIGRATION_APPLY=1`. |
| `APP_TIMEZONE` | no | **1.2.0.** Fuso orario del calendario delle ASD per gli eventi ricorrenti (giorni della settimana, «oggi»). Default `Europe/Rome`, indipendente dal fuso del server. |
| `UPLOAD_MAX_MB` | no | **1.2.0.** Dimensione massima di un file caricato, default 10. Con nginx davanti, anche `client_max_body_size` deve essere almeno così (il default di nginx è 1 MB). |
| `LOG_LEVEL` | no | **1.2.0.** Quanto scrive il server nei log: `debug`, `info`, `warn`, `error`. Default `info` in produzione, `debug` in sviluppo. Vedi [log.md](log.md#livelli-di-log-120). |
| `RESEND_API_KEY` | per le email | Chiave API di Resend. Dalla 1.2.0 l'app parte anche senza: le email non partono e restano con stato `failed`. |
| `RESEND_TEST_RECIPIENT` | in sviluppo | Fuori produzione **tutte** le email vengono deviate su questo indirizzo. |
| `FIREBASE_SERVICE_ACCOUNT` | per le push | JSON del service account Firebase, su una sola riga. |
| `NUXT_PUBLIC_FIREBASE_*` | per le push | `API_KEY`, `AUTH_DOMAIN`, `PROJECT_ID`, `MESSAGING_SENDER_ID`, `APP_ID`, `VAPID_KEY`. |

> **Nome del database.** Il codice usa sempre il database `mtcevents` (`server/utils/db.ts:12`) e ignora il nome eventualmente scritto nell'URI.
> Tutte le operazioni in mongosh di questa guida vanno quindi fatte dopo `use mtcevents`.

### Generare i segreti

Ognuno di questi comandi stampa un valore casuale:

```powershell
node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))"
```

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

- **`ENCRYPTION_KEY`**: usa il primo comando, che produce 32 caratteri esadecimali.
- **`NUXT_SESSION_PASSWORD`** e **`CRON_SECRET`**: usa il secondo, che produce 64 caratteri.

> ⚠️ `ENCRYPTION_KEY` non si può cambiare dopo aver inserito dei soci: i dati cifrati con la vecchia chiave diventerebbero illeggibili.
> Conservala in un posto sicuro, separata dai backup del database.

### Avvio

```powershell
npm run dev
```

L'app risponde su `http://localhost:3000`. Le collezioni MongoDB vengono create da sole alla prima scrittura: non c'è nessuno schema da inizializzare.

Per i test automatici (`npm test`) non servono né MongoDB né il server avviato: vedi [test.md](test.md).

---

## 1. Creazione del profilo admin

Nessun endpoint e nessuna pagina crea un admin: va inserito direttamente nel database.

### 1.1 Formato atteso dal login

Il login (`server/api/auth/login.post.ts`) cerca in `users` un documento con questi campi:

- `credentials.username`: lo username con cui si accede;
- `credentials.salt`: 16 byte casuali in esadecimale, cioè 32 caratteri;
- `credentials.password_hash`: `scrypt(password, salt, 64)` in esadecimale, cioè 128 caratteri.

Lo stesso algoritmo è in `hashInternalPassword` (`server/utils/crypto-utils.ts`).

> Attenzione: come salt si usa **la stringa esadecimale**, non i byte che rappresenta.

### 1.2 Generare salt e hash

Lancia questo comando dalla root del progetto. Chiede la password in modo interattivo, così non finisce nella cronologia della shell. Mentre la digiti, però, è visibile.

```powershell
node -e "const c=require('node:crypto');const rl=require('node:readline').createInterface({input:process.stdin,output:process.stdout});rl.question('Password: ',p=>{rl.close();const s=c.randomBytes(16).toString('hex');console.log(JSON.stringify({salt:s,password_hash:c.scryptSync(p,s,64).toString('hex')}))})"
```

L'output è una riga di questo tipo: `{"salt":"…","password_hash":"…"}`.

Scegli una password robusta, di almeno 12 caratteri. Oggi il server non applica né una policy sulle password né un limite ai tentativi.

### 1.3 Inserire l'admin

In mongosh:

```js
use mtcevents

// Verifica che lo username sia libero
db.users.findOne({ "credentials.username": "admin" })

db.users.insertOne({
  email: "admin@example.org",        // minuscolo; in `users` l'email è salvata in chiaro
  name: "Nome",
  surname: "Cognome",
  is_admin: true,                     // booleano, non la stringa "true"
  must_change_password: false,        // vedi la nota sotto
  credentials: {
    username: "admin",
    salt: "<salt dal passo 1.2>",
    password_hash: "<password_hash dal passo 1.2>"
  },
  managed_asds: [],
  created_at: new Date()
})
```

> **Perché `must_change_password: false`.** In 1.1.x il cambio password obbligatorio è rotto: in `join.vue`, `confirmPasswordChange` chiama `userStore.setAuth`, che non esiste, e il server non apre una sessione dopo il cambio.
> La password cambia, ma l'utente vede un errore e non resta connesso. Dalla 1.2.0 funziona sia da `/login` sia da `/<slug>/join`, e si può usare `must_change_password: true` con una password provvisoria (la nuova deve avere almeno 8 caratteri).

### 1.4 Reimpostare la password più avanti

Genera un nuovo salt e un nuovo hash come al passo 1.2, poi:

```js
db.users.updateOne(
  { "credentials.username": "admin" },
  { $set: {
      "credentials.salt": "<nuovo salt>",
      "credentials.password_hash": "<nuovo hash>",
      must_change_password: false,
      updated_at: new Date()
  } }
)
```

> **Rimozione di `is_admin`:** dalla 1.1.1 ha effetto subito sulle API, perché il server rilegge il ruolo dal DB a ogni richiesta.
> **Cambio di password:** dalla 1.2.0 il cambio da `/login` o `/<slug>/join` chiude tutte le altre sessioni dell'utente. Se invece la reimposti a mano nel DB come qui sopra, le sessioni già aperte restano valide: per chiuderle, `db.sessions.updateMany({ user_id: "<_id dell'utente>", revoked_at: null }, { $set: { revoked_at: new Date() } })`.

---

## 2. Creazione della prima ASD (bootstrap)

> **Dalla 1.2.0 (branch `feat/1.2.0-admin-login`) questo passo non serve più:** l'admin entra da `/login` anche senza ASD e crea la prima dal pannello `/admin`.
> Resta necessario solo sulla versione 1.1.x, dove il form di login dell'admin esiste solo nella pagina `/<slug>/join`, che risponde 404 se l'ASD non esiste.

Su 1.1.x, quindi, **la prima ASD va creata a mano**. Le successive si creano dall'interfaccia admin.

Usa lo stesso formato di `server/api/admin/associations/index.post.ts`:

```js
use mtcevents

db.associations.insertOne({
  name: "Circolo Scacchi Esempio",
  slug: "circolo-esempio",          // minuscolo, senza spazi: diventa l'URL /circolo-esempio
  theme_color: "#3b82f6",
  logo_url: null,
  created_at: new Date(),
  updated_at: new Date()
})
```

Può essere la vera prima ASD oppure un'ASD tecnica da rimuovere in seguito. Logo e altri dati si completano dopo, dal pannello admin.

---

## 3. Primo accesso come admin

**Dalla 1.2.0:** apri `http://localhost:3000/login`, inserisci username e password e clicca **Accedi**. Arrivi su `/admin`.
Anche aprire `/admin` senza sessione rimanda a `/login`. Se l'utente ha `must_change_password: true`, la pagina chiede la nuova password e poi completa l'accesso.

**Su 1.1.x:**

1. Apri `http://localhost:3000/circolo-esempio/join`.
2. Clicca **«Hai un codice a 9 caratteri?»**.
3. Clicca **«Hai le credenziali di accesso?»**.
4. Inserisci username e password del passo 1, poi clicca **Accedi**.
5. Il server imposta il cookie `nuxt-session` e reindirizza a `/circolo-esempio/events`.
6. Apri `http://localhost:3000/admin`, oppure `http://localhost:3000/`, che reindirizza l'admin su `/admin`.

Se l'accesso fallisce, controlla:

- che `is_admin` sia il booleano `true`;
- che lo username coincida esattamente, maiuscole e minuscole comprese;
- che hash e salt siano stati copiati per intero (128 e 32 caratteri).

---

## 4. Pubblicazione dei documenti legali

**Va fatto prima di invitare manager o soci.** Durante l'attivazione con codice, la pagina `join` legge `terms`, `privacy` e `cookies` da `/api/legal/active-docs`. Se mancano, va in errore al momento dell'accettazione (`join.vue:367-376`).

I file sono già nel repository, in `public/legal/<tipo>/<tipo>_v1_0.pdf` e `.html`, per tutti e tre i tipi.

1. Dal pannello admin apri **Documenti legali** (voce della barra laterale o pulsante in cima a `/admin`, dalla 1.2.0), cioè `http://localhost:3000/admin/legal`.
2. Sincronizza i tre documenti, `terms`, `privacy` e `cookies`, con versione `1.0`.
3. Per ciascuno il server calcola l'hash SHA-256 del PDF, salva l'HTML in `legal_documents` e disattiva le versioni precedenti dello stesso tipo.

Verifica:

```js
db.legal_documents.find({ is_active: true }, { type: 1, version: 1, hash: 1 })
```

Devi trovare tre documenti attivi.

**Pubblicare una nuova versione.** Aggiungi in `public/legal/<tipo>/` i file `<tipo>_v1_1.pdf` e `<tipo>_v1_1.html`, poi sincronizza con versione `1.1`.

---

## 5. Configurazione dell'ASD e nomina del manager

Dal pannello `/admin`:

1. **Completa l'ASD** creata al passo 2: logo, colore, nome. Da qui puoi anche creare altre ASD.
2. **Aggiungi un manager** all'ASD con nome, cognome ed email:
   - se l'email non esiste ancora, viene creato un utente in `users` con `is_admin: false`;
   - in `managers` viene creato il legame utente–ASD, con un `manager_token` di 9 caratteri.
3. **Invia l'invito**. L'email contiene il codice nel formato `XXX-XXX-XXX` e il link `/<slug>/join`.

### Email in sviluppo

Fuori produzione (`NODE_ENV !== 'production'`):

- il mittente è `onboarding@resend.dev`;
- il destinatario è sempre `RESEND_TEST_RECIPIENT`.

Con il piano gratuito di Resend, questo indirizzo deve essere quello dell'account Resend.

### Senza Resend

L'email resta comunque nella coda, e il codice si può leggere dal database:

```js
db.email_queue.find({ type: "manager_invite" }).sort({ created_at: -1 }).limit(1)
db.managers.find({}, { user_id: 1, association_id: 1, manager_token: 1 })
```

> In produzione il mittente è `"<nome ASD>" <sistema@<dominio>>` per i manager e `"<nome ASD>" <invito@<dominio>>` per i soci. Dalla 1.2.0 il dominio viene da `EMAIL_FROM_DOMAIN` o da `PUBLIC_BASE_URL` e deve essere verificato su Resend.
> I link nelle email (`/<slug>/join?t=…`) e l'immagine del QR (`/api/qr/…`) usano `PUBLIC_BASE_URL`, mai l'host della richiesta: in 1.1.x chi chiamava l'API con un header `Host` falso poteva far arrivare un'email vera con un link verso il proprio sito.
> Quote: `EMAIL_DAILY_LIMIT` (default 90) e `EMAIL_MONTHLY_LIMIT` (default 2800). Oltre, l'invio va confermato e l'email resta in coda per il giorno o il mese successivo.

### Coda email (1.2.0)

Ogni email passa da `email_queue`. Stati:

| Stato | Significato |
|---|---|
| `pending` | Da inviare dal momento `scheduled_at` in poi (subito, oppure dopo una quota piena o un errore temporaneo). |
| `sending` | Presa in carico da un processo. Se il processo si interrompe, dopo 10 minuti torna disponibile. |
| `sent` | Inviata (`sent_at`), contata nelle quote tramite `email_logs`. |
| `failed` | Non inviata: errore sui dati (indirizzo o mittente non validi) oppure 5 tentativi falliti. `last_error` dice perché (senza email né token). |

- Gli inviti dal pannello inviano subito la propria email; il resto lo invia il cron `/api/cron/flush-email` (priorità 2 compresa).
- **Errori temporanei** (rete, limiti di frequenza di Resend, chiave mancante o non valida): nuovo tentativo dopo 5 min, 15 min, 45 min, 2 h 15, 6 h 45; al quinto errore `failed`.
- **Nessun doppio invio:** ogni email è presa in carico da un solo processo, e a Resend si passa l'ID dell'email come chiave di idempotenza.
- Per ritentare a mano un'email `failed` (ad esempio dopo aver corretto il mittente): `db.email_queue.updateOne({ _id: ObjectId("<id>") }, { $set: { status: "pending", attempts: 0, scheduled_at: new Date() } })`, poi il cron o un nuovo invito.

---

## 6. Primo accesso del manager

1. Apri `/<slug>/join`, poi clicca **«Hai un codice a 9 caratteri?»**.
2. Inserisci il codice manager e accetta i documenti legali.
3. Il server crea la sessione e il manager raggiunge `/<slug>/manager/dashboard`.

Il manager non ha username e password: entra solo con il codice. Se lo perde, l'admin può rigenerarlo e reinviarlo dal pannello.

> Per provare da solo entrambi i ruoli, usa due profili del browser, oppure una finestra in incognito. Il cookie di sessione è uno solo per browser: un nuovo accesso sostituisce quello precedente.

---

## 7. Eventi, generatori e soci

Tutte queste operazioni si fanno dalla dashboard del manager, `/<slug>/manager/…`.

- **Risorse** (`resources`): carica immagini e locandine, che vengono salvate in GridFS.
- **Eventi** (`events`): crea un evento e pubblicalo. Gli eventi pubblicati sono visibili a tutti, senza login, su `/<slug>/events`.
- **Generatori** (`generators`): modelli di eventi ricorrenti, che il task `rolling` trasforma in eventi (vedi il passo 8). Dalla 1.2.0:
  - `start_date` / `end_date` del generatore sono il **periodo di validità**: nessun evento prima dell'inizio né dopo la fine, e mai nel passato;
  - ogni evento dura un giorno, con gli orari e il programma del generatore (le date del programma diventano quella dell'evento);
  - **Giorni di generazione** (`rolling_days`): fin dove arriva la «scorta» di eventi da oggi; **Anticipo** (`rolling_trigger_days`): il task notturno rigenera quando mancano questi giorni alla fine della scorta; i pulsanti di rolling manuale generano subito;
  - un rolling ripetuto (manuale e notturno insieme, o due clic) non crea doppioni.
- **Soci** (`memberships`): inserisci nome, cognome ed email. Email e cognome vengono cifrati con `ENCRYPTION_KEY`.
  - Con **Invia invito**, il socio riceve un'email con un codice di 6 caratteri, il link e il QR.
  - In sviluppo l'email arriva comunque a `RESEND_TEST_RECIPIENT`.

**Attivazione del socio.** Il socio apre `/<slug>/join` (oppure il link o il QR), inserisce il codice di 6 caratteri e accetta i documenti legali. Non crea credenziali.

> Il codice di un socio si legge anche dal database (`db.memberships.find({}, { short_token: 1, join_token: 1 })`). Email e cognome lì appaiono cifrati, ed è normale.

---

## 8. Attività pianificate (cron)

L'app non pianifica nulla da sola: i task Nitro vanno richiamati dall'esterno.

| Endpoint | Task | Frequenza consigliata | Vincoli |
|---|---|---|---|
| `GET /api/cron/flush-email` | `email/flush`: invia le email rimaste in coda | una volta al giorno (o più spesso, se si vuole) | header `Authorization: Bearer <CRON_SECRET>` |
| `GET /api/cron/rolling` | `generators/rolling`: genera gli eventi dei generatori | una volta per notte | stesso header; **solo dalla stessa macchina** |

Risposte (dalla 1.2.0):

| Codice | Significato |
|---|---|
| 200 | Task eseguito. |
| 401 | Header `Authorization` mancante o segreto sbagliato. |
| 403 | Solo `rolling`: la connessione non arriva dalla macchina stessa. |
| 503 | `CRON_SECRET` non impostato o più corto di 16 caratteri: **nessuna** chiamata viene accettata. |

«Dalla stessa macchina» vuol dire che conta l'indirizzo reale della connessione (`127.0.0.1` o `::1`), **non** l'header `X-Forwarded-For`, che un client può falsificare. Quindi:

- lo scheduler deve chiamare direttamente il processo Node (`http://127.0.0.1:<porta>/api/cron/rolling`) oppure un reverse proxy sulla stessa macchina;
- con un reverse proxy su un'altra macchina, `rolling` risponde sempre 403;
- in sviluppo (`npm run dev`) il server sta dietro il proxy di `nuxi`, che non passa l'indirizzo del socket: in quel caso, e solo in sviluppo, si usa l'**ultimo** valore di `X-Forwarded-For`, quello scritto dal proxy.

La frequenza della coda email non cambia il numero di email inviate né il consumo delle quote: ogni email parte una sola volta (chiave di idempotenza), il controllo delle quote giornaliera e mensile avviene a ogni passaggio, e gli inviti e l'email di prova non aspettano il cron. In coda restano solo i nuovi tentativi dopo un errore temporaneo (al massimo 5) e le email oltre la quota del giorno.

Lancio manuale in locale, da PowerShell:

```powershell
$h = @{ Authorization = "Bearer $env:CRON_SECRET" }; Invoke-RestMethod -Uri http://localhost:3000/api/cron/flush-email -Headers $h
```

```powershell
$h = @{ Authorization = "Bearer $env:CRON_SECRET" }; Invoke-RestMethod -Uri http://localhost:3000/api/cron/rolling -Headers $h
```

`$env:CRON_SECRET` va impostato nella sessione PowerShell con lo stesso valore di `.env`.

In produzione si usa lo scheduler del server, ad esempio Task Scheduler o cron, che chiama gli stessi URL dalla stessa macchina.

### Controllare che i cron girino (1.2.0)

Ogni esecuzione, dallo scheduler o dalla pagina di stato, viene registrata nella collezione `cron_runs` (data, durata, esito, breve riepilogo; le voci si cancellano da sole dopo 90 giorni). La pagina **`/admin/stato`** (barra laterale → «Stato del server») mostra per ogni task l'ultima esecuzione, l'ultima riuscita e un avviso se è passato troppo tempo (più di 26 ore per entrambi), segno che lo scheduler non è configurato o non raggiunge l'app. Il pulsante «Esegui ora» lancia il task subito, senza `CRON_SECRET`.

La stessa pagina mostra la configurazione (solo se ogni variabile c'è ed è valida, mai il valore), lo stato del database, la coda email con le quote, i dispositivi registrati per le notifiche, e ha due prove:

- **Email di prova:** al proprio indirizzo o a quello scritto nel campo; in sviluppo arriva comunque a `RESEND_TEST_RECIPIENT`. Passa dalla coda, quindi rispetta le quote; la pagina dice se è partita o l'errore di Resend.
- **Notifica di prova:** ai dispositivi dell'admin che la manda. Prima bisogna attivare le notifiche dal profilo su quel dispositivo.

Per un monitoraggio esterno (ad esempio un servizio di uptime) c'è `GET /api/health`, pubblica: 200 `{ "ok": true }` se il database risponde, 503 altrimenti.

> ⚠️ **Su 1.1.x**, se `CRON_SECRET` manca, il controllo accetta l'header letterale `Bearer undefined`: tienilo sempre impostato. Dalla 1.2.0 un segreto mancante o più corto di 16 caratteri blocca i cron (503). Generalo con il comando del passo 0.

---

## 9. Notifiche push (opzionale)

1. Crea un progetto su Firebase e aggiungi una Web App.
2. Copia la configurazione nelle variabili `NUXT_PUBLIC_FIREBASE_*`.
3. Genera la chiave VAPID in *Cloud Messaging → Web Push certificates* e mettila in `NUXT_PUBLIC_FIREBASE_VAPID_KEY`.
4. Genera un service account (*Impostazioni progetto → Account di servizio*) e mettine il JSON, su una sola riga, in `FIREBASE_SERVICE_ACCOUNT`.

Note:

- usa progetti Firebase separati per sviluppo e produzione;
- in sviluppo il PWA plugin è disattivato (`pwa.disable: process.dev`), quindi l'esperienza da app installata va provata con `npm run build` seguito da `npm run start:local`;
- in 1.1.x le push ai soci non funzionavano (token registrati con l'email mascherata, ricerca su email cifrata): risolto nella 1.2.0.

### Come funzionano (1.2.0)

- **Attivazione:** il socio (o il manager) apre il profilo (icona in alto a destra) e tocca **«Attiva notifiche»**. Il permesso si chiede solo così: su iPhone una richiesta senza un tocco dell'utente viene rifiutata. Se il permesso è già concesso, l'app registra il dispositivo da sola a ogni ASD visitata.
- **iPhone:** le notifiche web arrivano solo con l'app **installata sulla schermata Home** (iOS 16.4 o successivo) e aperta da lì; in Safari la riga «Notifiche» spiega come fare.
- **Registrazione:** il token del dispositivo va sulla tessera del socio di quell'ASD (o sull'utente admin/manager), per ogni ASD seguita; al massimo 10 dispositivi, i più vecchi vengono dimenticati. I token che Firebase rifiuta (app disinstallata, permesso revocato) vengono tolti al primo invio.
- **App chiusa:** le mostra lo script `/firebase-messaging-sw.js` (generato dal server con la configurazione pubblica di Firebase), caricato dal service worker della PWA. Il tocco sulla notifica apre la pagina eventi dell'ASD.
- **Prova:** pagina soci del manager → icona campanella sul socio → messaggio. La risposta dice quanti dispositivi l'hanno ricevuta.

### Procedura di prova su telefono

Va fatta con la **build di produzione** (in sviluppo la PWA è disattivata), ad esempio sul server di prova o con `npm run build` e `npm run start:local`, raggiungibile in HTTPS dal telefono. Attenzione: è la build di produzione, quindi le email partono davvero verso i destinatari reali.

1. **Android (Chrome):** apri `/<slug>/installa`, installa l'app, aprila dall'icona, inserisci il codice socio con «Sei socio?», apri il profilo e tocca «Attiva notifiche» → consenti.
2. **iPhone (Safari, iOS 16.4+):** apri `/<slug>/installa` e segui i passi (Condividi → Aggiungi alla schermata Home), apri l'app **dall'icona**, inserisci il codice, profilo → «Attiva notifiche» → Consenti.
3. Dal PC, come manager: pagina soci → campanella sul socio di prova → invia un messaggio.
4. Controlla, per ciascun telefono:
   - **app aperta:** compare la notifica;
   - **app chiusa** (o telefono bloccato): compare **una sola** notifica, con il logo dell'ASD;
   - toccandola si apre la pagina eventi dell'ASD.
5. Disinstalla l'app da un telefono e rimanda la notifica: la risposta indica un invio fallito; al successivo il token non c'è più.

### Prova della pagina di installazione

Anche questa richiede la build di produzione, in HTTPS. Apri `/<slug>/installa` (1.2.1):

1. **Android, Chrome:** compare «Installa l'app». Rifiuta la conferma: appaiono le istruzioni. Ricarica, accetta: «Fatto!» e l'icona con nome e logo dell'ASD.
2. **Android, Firefox o Samsung Internet:** pulsante o istruzioni, coerenti con il menu di quel browser.
3. **iPhone, Safari e Chrome:** i passi corrispondono alle voci che vedi; l'app installata ha nome e logo dell'ASD.
4. **Link aperto da Instagram o Facebook:** invito ad aprire in Chrome o Safari; «Copia il link» funziona.
5. **Computer:** il QR apre la stessa pagina sul telefono.
6. In `/<slug>/events`, il pulsante «Installa» in basso si comporta come nella 1.2.0: conferma del browser su Android, finestra con i passi su iPhone.

---

## 10. Indici consigliati (opzionale)

Il codice oggi non crea indici. Su un database vuoto si possono aggiungere subito, senza rischio di conflitti:

```js
use mtcevents
db.associations.createIndex({ slug: 1 }, { unique: true })
db.users.createIndex(
  { "credentials.username": 1 },
  { unique: true, partialFilterExpression: { "credentials.username": { $exists: true } } }
)
db.managers.createIndex({ user_id: 1, association_id: 1 }, { unique: true })
db.managers.createIndex({ manager_token: 1 })
db.events.createIndex({ association_id: 1, start_date: 1 })
db.memberships.createIndex({ association_id: 1 })
db.email_queue.createIndex({ status: 1, priority: 1, scheduled_at: 1 })
```

> Su un database di produzione già popolato, gli indici `unique` vanno creati solo dopo aver controllato che non ci siano duplicati.

---

## 11. Problemi noti durante il primo avvio

Tutti questi problemi sono documentati nell'analisi. Quelli ancora aperti verranno risolti nella 1.2.0; per lo stato aggiornato vedi [changelog-1.2.0.md](changelog-1.2.0.md).

| Sintomo | Causa |
|---|---|
| `/<slug>/join` risponde 404 con il database vuoto | Su 1.1.x il login dell'admin è solo nella pagina `join` di un'ASD: vedi il passo 2. Dalla 1.2.0 usa `/login`. |
| Login con errore «Errore di connessione», e nel log del server `Command find requires authentication` | MongoDB ha l'autenticazione attiva, ma `MONGODB_URI` non contiene utente e password: usa `mongodb://utente:password@host:27017/?authSource=admin`. |
| Errore all'attivazione di un manager o di un socio, oppure «Conferma e attiva» non fa nulla | Mancano i documenti legali attivi: vedi il passo 4. |
| Dopo il cambio password obbligatorio, da `/<slug>/join`, non si resta connessi | Solo in 1.1.x: vedi il passo 1.3. Risolto nella 1.2.0. |
| «Troppi tentativi. Riprova tra N minuti.» (429) al login o con un codice | Troppi errori dallo stesso IP (1.2.0). Si aspetta, oppure si azzerano i contatori con `db.rate_limits.deleteMany({})`. Se capita a tutti insieme, l'app è dietro un proxy e manca `TRUST_PROXY_HOPS`: vedi il passo 0. |
| Il socio perde la tessera quando riapre l'app (1.1.x) | Due bug: il client sovrascriveva il profilo salvato con quello «Visitatore» del server a ogni ricaricamento, e `sync-status` cercava il socio con l'email mascherata. Risolto nella 1.2.0: il socio è riconosciuto dalla sessione. |
| Dopo l'aggiornamento alla 1.2.0 un socio torna «Visitatore» | Tessera attivata con la 1.1.x, senza sessione sul server: reinserire una volta il codice da «Sei socio?». |
| Le push ai soci non arrivano (1.1.x) | Token registrato con l'email mascherata e notifica di prova cercata per email cifrata. Risolto nella 1.2.0. |
| `/<slug>/auth` e `/<slug>/membership` rispondono 404 | Pagine legacy rimosse in 1.2.0 (`cleanup-legacy`): il socio entra solo da `/<slug>/join`. In produzione (1.1.1) esistono ancora ma non vanno usate, come il vecchio `/login`. |
| Un admin o un manager entrato con username e password vede «Permesso negato» sulle pagine `/<slug>/manager/...` | Il login con credenziali mette nella sessione le ASD dal vecchio campo `users.managed_asds`, non dalla collezione `managers`. I manager entrano con il codice a 9 caratteri; l'admin non ha questo problema. |
| Inviti o notifica di prova rispondono 503 «Indirizzo pubblico non configurato» | In produzione manca `PUBLIC_BASE_URL` (1.2.0): vedi il passo 0. |
| L'invito a un socio non arriva (1.1.x) | In 1.1.x il destinatario era l'email **cifrata** del socio: l'invio falliva. Risolto nella 1.2.0. |
| Caricando un file: «Tipo di file non ammesso» (415) | Dalla 1.2.0 si accettano solo PNG, JPG, WEBP, PDF e SVG senza script, riconosciuti dal contenuto. Un file rinominato non passa. |
| Caricando un file: 413 | File oltre `UPLOAD_MAX_MB` (default 10 MB), oppure oltre `client_max_body_size` di nginx (default 1 MB): in quel caso la risposta arriva da nginx. |
| Un'azione risponde 403 «Origine della richiesta non ammessa» | La pagina è aperta da un indirizzo diverso da quello del server o di `PUBLIC_BASE_URL` (1.2.0). Aprire l'app dal suo indirizzo. |
| I cron rispondono 503 | `CRON_SECRET` manca o ha meno di 16 caratteri (1.2.0): vedi il passo 8. |
| `/api/cron/rolling` risponde 403 anche con il segreto giusto | La chiamata non arriva dalla stessa macchina (ad esempio passa da un proxy remoto): vedi il passo 8. |
| Durante il lavoro nel pannello si finisce su `/login` o su «Permesso negato» | Comportamento voluto (1.2.0): un'API ha risposto 401 (sessione non più valida) o 403 (permesso revocato). Vedi [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md). |
| Il server stampa email e sessioni nei log | Solo in 1.1.x: risolto nella 1.2.0 (vedi [log.md](log.md)). I log della 1.1.x vanno comunque trattati come riservati. |
| Le API admin e manager rispondono 401/403 | Comportamento corretto dalla 1.1.1: serve una sessione con il ruolo giusto, vedi [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md). Restano altri punti aperti (validazione dei dati, upload): **non esporre un'istanza di test su Internet.** |
