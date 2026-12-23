# Test automatici

Introdotti nella 1.2.0 con l'intervento `feat/1.2.0-test-setup`. Su `main` (1.1.1) non ci sono test.

## Eseguire i test

```powershell
npm install
```

```powershell
npm test
```

| Comando | Cosa fa |
|---|---|
| `npm test` | Esegue tutti i test una volta (`vitest run`). Esce con codice diverso da 0 se un test fallisce: adatto a CI e pre-commit. |
| `npm run test:watch` | Riesegue i test a ogni modifica dei file (`vitest`). |
| `npx vitest run tests/server/auth.test.ts` | Esegue un solo file. |
| `npx vitest run -t "admin"` | Esegue solo i test il cui nome contiene «admin». |

**Non servono** MongoDB, il server Nuxt avviato né un file `.env`: i test girano in Node puro, con dati in memoria.

Prima di ogni merge in `release/1.2.0` devono passare sia `npm test` sia `npm run build`.

## Struttura

```
vitest.config.ts            configurazione (ambiente node, file tests/**/*.test.ts)
tests/
  setup.ts                  ambiente comune: ENCRYPTION_KEY di test, funzioni globali h3/Nitro
  helpers/
    fake-db.ts              DB in memoria minimo (findOne con filtri di uguaglianza) ed evento h3 finto
  server/
    auth.test.ts            helper di autorizzazione (server/utils/auth.ts)
    auth-middleware.test.ts middleware server/middleware/auth.ts
    cron-auth.test.ts       protezione dei cron (server/utils/cron-auth.ts)
    public-api.test.ts      campi pubblici di ASD ed eventi (server/utils/public-fields.ts e due handler)
    input-validation.test.ts schemi zod, whitelist dei campi, isolamento tra ASD negli handler manager/admin
    public-url.test.ts      PUBLIC_BASE_URL, mittenti, quote, HTML delle email, invito al socio
    uploads-headers.test.ts tipi dei file caricati, file serviti, header di sicurezza, controllo Origin
    member-session.test.ts  sessione del socio: join, sync-status, token FCM, push di prova
    blind-index.test.ts     impronta dell'email dei soci e suo uso nelle API
    session-registry.test.ts registro delle sessioni: registrazione, rinnovo, revoca
    rolling.test.ts         eventi ricorrenti: calendario, periodo del generatore, campi, idempotenza, trigger
    email-queue.test.ts     coda email: presa in carico atomica, idempotenza, tentativi, quote
    asd-lifecycle.test.ts   ASD archiviate e chiusura delle tessere
    fcm.test.ts             token push (limite, doppioni, pulizia) e script delle notifiche ad app chiusa
    system-status.test.ts   registro dei cron, controlli di configurazione, livelli di log
    log-hygiene.test.ts     niente dati sensibili nei console.* di server/ e app/ (vedi log.md)
    rate-limit.test.ts      limiti ai tentativi, IP del client, codici casuali, password, login e cambio password
    crypto-utils.test.ts    cifratura, mascheramento, hash password (server/utils/crypto-utils.ts)
  app/
    api-auth-errors.test.ts gestione client dei 401/403 (app/utils/api-auth-errors.ts)
    install-device.test.ts  dispositivo e browser per la pagina di installazione (app/utils/install-device.ts)
```

I test in `tests/app/` coprono solo **funzioni pure** del client (niente componenti Vue né ambiente Nuxt): la logica da testare va messa in `app/utils/` e importata con un percorso relativo.

## Come funzionano le simulazioni

Nitro rende **globali** alcune funzioni (auto-import): `getDb`, `getUserSession`, `createError`, `defineEventHandler`, `getRequestURL` e tutte le funzioni esportate da `server/utils/*`. Il codice server le usa senza `import`, quindi nei test vanno definite su `globalThis`:

- `tests/setup.ts` definisce una volta per tutte `createError` e `defineEventHandler` (quelli veri di h3) e una versione semplificata di `getRequestURL` che, come h3 1.15, comprime gli slash iniziali (`//api/...` → `/api/...`).
- Nei singoli test si usa `vi.stubGlobal(...)` per `getDb` (con `createFakeDb`) e `getUserSession` (utente della sessione a scelta). `restoreMocks: true` in `vitest.config.ts` ripulisce i mock tra un test e l'altro.
- `ENCRYPTION_KEY` di test è impostata in `tests/setup.ts` **prima** che venga importato `crypto-utils.ts`, che la legge al caricamento.

Il rate limit usa MongoDB; nei test si passa `memoryRateLimitStore()` (opzione `store` di `withRateLimit`, `assertRateLimit`, `recordRateLimitFailure`, `resetRateLimit`), come in `rate-limit.test.ts`.

`createFakeDb` (1.2.0) supporta filtri con uguaglianza, `$in`, `$ne`, `$gt`, `$or` e chiavi annidate (`metadata.x`), `find().sort().toArray()`, `insertOne`, `updateOne`/`updateMany` con `$set`, `$setOnInsert`, `$addToSet` e `upsert`, `findOneAndUpdate`, `deleteOne`; i dati restano leggibili in `db.data`. Come MongoDB, `{ campo: null }` trova anche i documenti senza il campo e `$ne: null` li esclude. Gli `ObjectId` sono confrontati come stringhe. Le funzioni globali usate da molti handler (`createError`, `defineEventHandler`, `getRequestURL`, `ACTIVE_ASD`, `isAsdArchived`) sono definite in `tests/setup.ts`. Per altro (`aggregate`, altri operatori) estendere l'helper oppure valutare `mongodb-memory-server` (non ancora installato).

Nei test degli handler, gli helper di `server/utils` usati come globali (`validateBody`, `getManagedAsd`, `routeObjectId`, gli schemi...) si simulano con le funzioni vere; `validateBody` legge il body da una variabile del test. Gli schemi vanno definiti in `server/utils`, non a livello di modulo nell'handler, altrimenti non si possono simulare. Esempio: `tests/server/input-validation.test.ts`.

## Cosa è coperto

| File | Copertura |
|---|---|
| `auth.test.ts` (17 test) | 401 senza sessione, id di sessione non valido, utente cancellato dal DB; admin anche con `is_admin: "true"` stringa; manager della propria ASD sì, di un'altra no; manager storici con `users.managed_asds`; ruoli falsificati nel cookie (`is_admin`, `managed_asds`) ignorati; admin su slug inesistente. |
| `auth-middleware.test.ts` (20 test) | Percorsi `/api/admin/**` e `/api/manager/{slug}/**` protetti, anche con slash doppi, maiuscole, caratteri codificati (`%61dmin`); percorsi pubblici non toccati (`/api/administrator`, `/api/managers`, API pubbliche); 400 su codifica non valida; propagazione degli errori. |
| `cron-auth.test.ts` (14 test) | Segreto corretto; `bearer` minuscolo; 401 senza header, con segreto sbagliato, troncato, allungato o senza `Bearer`; 503 con `CRON_SECRET` mancante, vuoto o corto (anche `Bearer undefined`); indirizzo locale dal socket (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`); `X-Forwarded-For` falsificato ignorato; in sviluppo conta solo l'ultimo valore dell'header. |
| `api-auth-errors.test.ts` (7 test) | Solo 401/403 e solo API admin/manager; destinazione del 401 secondo la pagina (admin → `/login?redirect=`, manager → `/<slug>/join`); 403 → «Permesso negato»; URL assoluti, `Request`, slash doppi e maiuscole. |
| `public-api.test.ts` (9 test) | `toPublicAsd`/`toPublicEvent` tengono solo i campi in whitelist; gli handler `GET /api/asd/{slug}` e `GET /api/events/{id}` non restituiscono campi riservati, nemmeno al manager che vede una bozza; 404 per ASD inesistente e bozza vista da altri; 400 per ID non valido. |
| `input-validation.test.ts` (18 test) | Schemi: campi extra scartati, null storici accettati, 400 per tipi sbagliati e operatori Mongo, link `javascript:`/`data:` rifiutati, email mascherata rifiutata, slug normalizzato, niente percorsi nei documenti legali. Handler: PUT/GET/DELETE di un evento, PATCH/DELETE di un generatore e modifica di un socio di un'altra ASD danno 404 senza modifiche; ID non valido 400; `association_id` sempre dalla rotta; immagine di un'altra ASD rifiutata; publish-batch solo sull'ASD; generatore storico con `association_id` stringa; `last_rolling_date` non sovrascrivibile; ASD admin con whitelist e slug unico. |
| `public-url.test.ts` (14 test) | `PUBLIC_BASE_URL`: default in sviluppo, 503 in produzione se manca o non è http(s), normalizzazione, link con slug e token codificati; mittente dal dominio configurato e nome ASD che non altera l'header; quote da variabili d'ambiente; `nextSendTime`; HTML con escaping di nomi e link, oggetto su una riga; handler dell'invito socio: destinatario decifrato, link dalla configurazione anche con un header `Host` falso, 503 senza configurazione e nessuna email in coda. |
| `uploads-headers.test.ts` (12 test) | PNG, JPG, WEBP, PDF riconosciuti dai primi byte; SVG solo senza script, handler, `javascript:` o `foreignObject`; HTML e SVG con script rifiutati anche se chiamati `.png` (415); limite di dimensione anche dal `Content-Length` (413); nome file ripulito; file serviti inline con CSP sandbox per le immagini, non per i PDF, tipi non ammessi in download; header di sicurezza, HSTS solo in produzione, CSP in sola segnalazione; controllo `Origin` (stesso host, `PUBLIC_BASE_URL`, altro sito, `null`, senza header, GET); upload di un HTML travestito rifiutato prima di aprire il DB. |
| `member-session.test.ts` (14 test) | `join`: la tessera entra in `session.secure.memberships`, si somma a una sessione manager, codice sbagliato 401 senza sessione, IP del consenso dalla connessione e non da `X-Forwarded-For`; `sync-status`: senza sessione non attivo anche con `x-user-email`, profilo con email mascherata, tessera di un'altra ASD ignorata, tessera disattivata = accesso perso; `sync-fcm-token`: socio, manager, 401 senza sessione, email nel body ignorata, 400 con un oggetto; push di prova solo a un socio dell'ASD scelto per ID. |
| `blind-index.test.ts` (8 test) | Impronta deterministica e indipendente da maiuscole e spazi; chiave derivata da `ENCRYPTION_KEY` con HKDF come nella migrazione 001; `BLIND_INDEX_KEY` esplicita e troppo corta; stessa email per due soci della stessa ASD ammessa (genitore e figlio) con la stessa impronta; impronta ricalcolata quando cambia l'email; `pickOwnMembership` (unica tessera, unica con lo stesso nome, altrimenti nessuna); `verify-token` del manager trova la sua tessera anche se l'email è condivisa con il figlio e la mette in sessione. |
| `session-registry.test.ts` (9 test) | Visitatore senza cookie e file statici ignorati; cookie senza identità non registrato; sessione storica registrata e rinnovata senza disconnessione; sessione del solo socio registrata; rinnovo al massimo una volta al giorno con scadenza che riparte; sessione revocata cancellata e cookie tolto dal resto della richiesta; `user_id` aggiornato dopo un login; `revokeUserSessions` chiude tutte le sessioni dell'utente tranne quella indicata. In `rate-limit.test.ts`: il cambio password chiude le altre sessioni. |
| `rolling.test.ts` (14 test) | Giorno nel fuso dell'ASD e non del server; giorni della settimana, domenica = 7, cambio dell'ora legale, fine anno; martedì da oggi alla data obiettivo; niente eventi prima dell'inizio del generatore né nel passato; stop alla fine del generatore; ripartenza dopo l'ultimo giorno coperto; giorni non validi ignorati; evento con i soli campi dell'evento, programma con la data dell'occorrenza, `association_id` stringa convertito; pubblicazione solo con `direct_publish`; rolling ripetuto senza doppioni e date esistenti saltate; `last_rolling_date` = ultimo giorno coperto; task notturno solo quando la scorta sta per finire. |
| `email-queue.test.ts` (9 test) | Resend simulato (`vi.mock('resend')`). Invio e registrazione con chiave di idempotenza = ID dell'email; due elaborazioni contemporanee inviano una volta sola; errore temporaneo rimesso in coda più tardi con messaggio senza email; errore sui dati subito `failed`; `failed` dopo il numero massimo di tentativi; email bloccata in `sending` ripresa dopo il lock; `onlyId`, priorità e quota giornaliera; classificazione degli errori e attese crescenti. |
| `asd-lifecycle.test.ts` (8 test) | ASD archiviata invisibile al pubblico con i suoi eventi; manager 403, admin ammesso; archiviare e riattivare senza cancellare nulla (e senza cambiare la data se già archiviata); ID delle ASD archiviate come ObjectId e stringa; tessera chiusa ora e conservata; tessera già scaduta non allungata; socio di un'altra ASD 404; tessera chiusa = socio non riconosciuto, rinnovata = riconosciuto di nuovo. |
| `fcm.test.ts` (6 test) | Token senza doppioni (torna in fondo); al massimo `MAX_FCM_TOKENS` dispositivi; dopo un invio tolti solo i token rifiutati come non validi (non quelli con errori temporanei); `/firebase-messaging-sw.js` con la versione di Firebase dell'app, configurazione come JSON (niente iniezione), `no-cache`, niente notifiche doppie, gestione del tocco, nessuna inizializzazione senza configurazione. |
| `log-hygiene.test.ts` (8 test) | `safeError`/`redactSensitive` tolgono credenziali negli URI, Bearer, chiavi private, email e token lunghi, lasciando ObjectId e percorsi; lo scanner riconosce i log sbagliati e ignora testo fisso e commenti; nessun `console.*` di `server/` e `app/` stampa variabili sensibili; sul server nessun errore passato intero. Regole in [log.md](log.md). |
| `rate-limit.test.ts` (22 test) | 429 dopo il limite di errori con `Retry-After`; i successi e gli errori 500 non contano; scadenza della finestra e azzeramento; limiti separati per IP; IP dal socket, da `X-Forwarded-For` solo con `TRUST_PROXY_HOPS`; codici soci e manager sull'alfabeto leggibile; policy e verifica della password; handler di login e cambio password: niente `temp_token`, sessione aperta, 400 con operatori Mongo, 429 dopo 5 errori anche con la password giusta, stessa risposta per utente inesistente e password sbagliata, contatori condivisi. |
| `crypto-utils.test.ts` (7 test) | encrypt/decrypt reversibili, IV casuale, formato `iv:tag:testo`, dati in chiaro passano invariati, dato manomesso rifiutato, mascheramento email/cognome, hash password compatibile con il login. |

| `system-status.test.ts` (11 test) | Registro dei cron: esecuzione riuscita con riepilogo, errore ripulito (niente email) e rilanciato, task sconosciuto rifiutato senza eseguirlo; ultima esecuzione, ultima riuscita e ritardo; controlli di configurazione: tutto ok senza mai riportare i valori, errori e avvisi in produzione (anche senza `NODE_ENV` nell'ambiente, come con PM2), tolleranze in sviluppo; logger: livello di default e `LOG_LEVEL`, niente scrittura sotto il livello. |

Totale: 227 test.

## Lint e controllo prima del commit (1.2.0)

`npm run lint` esegue ESLint con la configurazione di `@nuxt/eslint` (Vue, TypeScript, auto-import di Nuxt e Nitro), in `eslint.config.mjs`. Gli **errori** bloccano; gli **avvisi** (variabili inutilizzate, props senza tipo, props modificate dai componenti) segnalano codice esistente da migliorare un po' alla volta. Le regole solo di stile sui template sono spente.

Con `npm run hooks:install` (una volta per clone) git esegue `npm run check` (lint + test) prima di ogni commit e lo blocca se qualcosa fallisce. In casi eccezionali si salta con la variabile `SKIP_SIMPLE_GIT_HOOKS=1`.

**Testare un handler di API.** Si importa il file (`import handler from '../../server/api/...'`) e lo si chiama con un evento finto: `await handler(fakeEvent('/percorso'))`. Le funzioni globali che usa (`getDb`, `getRouterParam`, `getSessionDbUser`, le funzioni di `server/utils`...) vanno simulate con `vi.stubGlobal`. Esempio: `tests/server/public-api.test.ts`.

**Non coperto (ancora):** le singole API, le pagine Vue, il plugin client nel browser (verificato a mano), il flusso completo con un DB reale. Ogni intervento successivo aggiunge i test per il codice che modifica.

## Aggiungere un test

1. Creare `tests/server/<nome>.test.ts` (o `tests/<area>/...`).
2. Importare il modulo da testare con un percorso relativo (`../../server/utils/...`).
3. Simulare con `vi.stubGlobal` le funzioni globali che il modulo usa.
4. Eseguire `npm test`.

Verifica che un test serva davvero: introdurre di proposito l'errore che il test dovrebbe intercettare (ad esempio togliere il controllo `isAdminFlag` in `requireAdmin`) e controllare che fallisca.
