# Changelog e stato degli interventi

Un paragrafo per ogni intervento chiuso: cosa cambia, impatto sugli utenti, **compatibilità con i dati di produzione**, come verificarlo.
Il piano completo e le priorità sono in `analisi-mtc-events.md` (sezioni 7 e 8).

## Stato

| # | Intervento | Branch | Stato |
|---|---|---|---|
| H | Autorizzazione lato server (hotfix) | `hotfix/1.1.1-auth` | ✅ in `main` (1.1.1) e in `release/1.2.0` |
| H2 | Versione 1.1.1 | `hotfix/1.1.1-version` | ✅ in `main` e in `release/1.2.0` |
| — | Login admin su `/login` | `feat/1.2.0-admin-login` | ✅ in `release/1.2.0` |
| — | Link admin ai documenti legali | `feat/1.2.0-admin-legal-link` | ✅ in `release/1.2.0` |
| 1 | Test automatici | `feat/1.2.0-test-setup` | ✅ in `release/1.2.0` |
| 2 | Pulizia del codice legacy | `feat/1.2.0-cleanup-legacy` | ✅ in `release/1.2.0` |
| 3 | auth-server (cron, 401 lato client) | `feat/1.2.0-auth-server` | ✅ in `release/1.2.0` |
| 4 | public-api (proiezioni) | `feat/1.2.0-public-api` | ✅ in `release/1.2.0` |
| 5 | rate-limit e token | `feat/1.2.0-rate-limit` | ✅ in `release/1.2.0` |
| 6 | log-hygiene | `feat/1.2.0-log-hygiene` | ✅ in `release/1.2.0` |
| 7 | input-validation | `feat/1.2.0-input-validation` | ✅ in `release/1.2.0` |
| 8 | public-base-url ed email | `feat/1.2.0-public-base-url` | ✅ in `release/1.2.0` |
| 9 | uploads e header di sicurezza | `feat/1.2.0-uploads-headers` | ✅ in `release/1.2.0` |
| 10 | member-session | `feat/1.2.0-member-session` | ✅ in `release/1.2.0` |
| 11 | blind-index email | `feat/1.2.0-blind-index` | ✅ in `release/1.2.0` |
| 12 | session-registry | `feat/1.2.0-session-registry` | ✅ in `release/1.2.0` |
| 13 | rolling-fix | `feat/1.2.0-rolling-fix` | ✅ in `release/1.2.0` |
| 14 | email-queue | `feat/1.2.0-email-queue` | ✅ in `release/1.2.0` |
| 15 | asd-lifecycle | `feat/1.2.0-asd-lifecycle` | ✅ in `release/1.2.0` |
| 16 | fcm-sw | `feat/1.2.0-fcm-sw` | ✅ in `release/1.2.0` |
| 17 | tooling (lint, log, pagina di stato) | `feat/1.2.0-tooling` | ✅ in `release/1.2.0` |
| — | Guida di rilascio e versione 1.2.0 | `feat/1.2.0-rilascio` | 🔄 in revisione (1.2.0 rilasciata in produzione il 29/11/2026) |

---

## H — Autorizzazione lato server (1.1.1)

- Middleware `server/middleware/auth.ts`: `/api/admin/**` solo admin, `/api/manager/{slug}/**` solo manager di quello slug o admin. Ruoli riletti dal DB a ogni richiesta. Dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md).
- `users/search` e `auth/permissions` non espongono più dati altrui; ricerca e `/api/events/{id}` non mostrano bozze e soci ai visitatori.
- Rimosse le API `admin/associations1`, `admin/managers1`, `asd/{slug}/verify-token copy`.

**Utenti:** visitatori e soci non toccati; manager e admin con sessione valida non devono rientrare.

**Compatibilità con i dati di produzione:** ✅ nessuna migrazione. Funziona con:
- `users.is_admin` booleano **o** stringa `"true"`;
- manager presenti in `managers` (`user_id` e `association_id` come ObjectId) **o** solo nel vecchio `users.managed_asds` (per slug).

⚠️ Un manager che esiste solo come `managed_asds` nel **cookie** ma non nel DB (né in `managers` né in `users.managed_asds`) perde l'accesso alle API: è il comportamento voluto, ma se in produzione ci sono legami salvati solo nel cookie quei manager vanno ricollegati dal pannello admin.

**Verifica:** `/api/admin/associations` in incognito → 401.

## — Login admin su `/login` (1.2.0)

- `/login` riscritta: username e password, nessuna ASD necessaria, gestione del cambio password obbligatorio, `?redirect=` solo interno.
- `/admin` senza sessione → `/login`. Logout del manager: chiude davvero la sessione.

**Compatibilità con i dati di produzione:** ✅ usa gli stessi campi `users.credentials` (`username`, `salt`, `password_hash`) e `must_change_password`.

**Verifica:** [primo-avvio.md](primo-avvio.md), passo 3.

## 1 — Test automatici (1.2.0)

- vitest, `npm test`, 44 test su autorizzazione, middleware e cifratura. Guida: [test.md](test.md).

**Compatibilità con i dati di produzione:** ✅ non tocca il codice dell'app né il DB; solo una dipendenza di sviluppo.

## 2 — Pulizia del codice legacy (1.2.0)

- Rimosse le pagine `/<slug>/join copy`, `/<slug>/join-old`, `/<slug>/events/<id>.old` e i componenti `AppHeader copy.vue`, `DocumentViewer copy.vue` (non usati, ma le pagine erano raggiungibili).
- Rimosso l'accesso socio con la sola email: pagine `/<slug>/auth`, `/<slug>/membership` e API `GET /api/asd/{slug}/membership?email=`, che restituiva l'intero documento del socio (token compresi) a chiunque conoscesse l'email.

**Utenti:** chi avesse un segnalibro su `/<slug>/auth` o `/<slug>/membership` riceve 404. Nessun link nell'app porta lì. Il socio entra da `/<slug>/join`.

**Compatibilità con i dati di produzione:** ✅ nessun dato modificato.
- Le chiavi `auth_<slug>` che quelle pagine avevano salvato nel `localStorage` di qualche dispositivo restano lì inutilizzate e innocue (contengono email e nome del socio sul suo stesso dispositivo); non le legge più nessuno.
- Con i dati attuali quelle pagine trovavano il socio solo nei record con email **in chiaro** (record storici precedenti alla cifratura): proprio quei record erano esposti dall'API rimossa.

**Verifica:** `/<slug>/auth` e `/api/asd/<slug>/membership?email=x` → 404; `/<slug>/events`, `/<slug>/join`, `/login` funzionano.

## 3 — Protezione dei cron e gestione dei 401/403 nell'app (1.2.0)

**Server** (`server/utils/cron-auth.ts`, `server/api/cron/*`):
- `requireCronSecret`: se `CRON_SECRET` manca o ha meno di 16 caratteri risponde 503 e non accetta nessuna chiamata (prima `Bearer undefined` passava); confronto del segreto a tempo costante (`timingSafeEqual` sugli hash SHA-256).
- `rolling`: il controllo «solo dalla stessa macchina» usa l'indirizzo del socket e non più `X-Forwarded-For`, che era falsificabile. In sviluppo, dietro il proxy di `nuxi`, conta solo l'ultimo valore dell'header.

**Client** (`app/plugins/api-auth-errors.client.ts`, `app/utils/api-auth-errors.ts`):
- 401 da un'API admin/manager → sessione cancellata e ritorno a `/login` (pagine admin) o `/<slug>/join` (pagine manager);
- 403 → pagina «Permesso negato» con il messaggio del server.
Dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md).

**Utenti:** visitatori e soci non toccati. Un admin o manager revocato, o cancellato dal DB, viene portato fuori dall'area riservata alla prima chiamata invece di vedere errori generici. Nessuna disconnessione di massa: si esce solo se il server ha già rifiutato la sessione.

**Compatibilità con i dati di produzione:** ✅ nessun dato nel DB modificato. ⚠️ Da controllare **sul server di produzione** prima del rilascio:
- `CRON_SECRET` deve essere impostato e lungo almeno 16 caratteri, altrimenti i cron rispondono 503 (email in coda non inviate, eventi ricorrenti non generati);
- lo scheduler deve chiamare `/api/cron/rolling` dalla stessa macchina dell'app (direttamente o tramite un proxy locale). Se oggi passa da un proxy su un'altra macchina e funziona solo grazie a `X-Forwarded-For`, dopo il rilascio riceverà 403.

**Verifica:**
- `curl http://127.0.0.1:3000/api/cron/rolling` → 401; con `-H "Authorization: Bearer undefined"` → 401; col segreto giusto → 200. Senza `CRON_SECRET` nell'ambiente → 503.
- Entrare come admin su `/admin`, togliere `is_admin` all'utente nel DB, fare un'azione nel pannello → «Permesso negato». Cancellare l'utente (di prova) e ripetere → `/login?redirect=%2Fadmin`.

## 4 — Solo campi pubblici nelle API pubbliche (1.2.0)

- Nuovo `server/utils/public-fields.ts`: whitelist dei campi pubblici di ASD ed eventi (`toPublicAsd`, `toPublicEvent`). Elenco completo in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#campi-pubblici-whitelist).
- La applicano `GET /api/asd/{slug}`, `GET /api/asd/{slug}/events`, `GET /api/events/{id}` e gli eventi di `GET /api/asd/{slug}/search`. Prima restituivano il documento intero, compresi i campi arrivati con il body del client o copiati dai generatori.
- Già dalla 1.1.1: niente bozze né soci ai visitatori. Le API dei soci (`verify-token`, `join`, `sync-*`) restano agli interventi `member-session` e `rate-limit`; gli asset (`/api/assets/{id}`) a `uploads`.

**Utenti:** nessun cambiamento visibile se tutti i campi mostrati dalle pagine pubbliche sono nella whitelist (verificato sul codice delle pagine e dal vivo).

**Compatibilità con i dati di produzione:** ✅ nessun dato modificato. ⚠️ Da controllare: in produzione eventi o ASD potrebbero avere campi storici, con nomi diversi da quelli usati oggi dal form, che le pagine pubbliche mostrano. Questi campi sparirebbero dalle pagine. Per verificarlo, query in sola lettura da `mongosh` sul DB di produzione, da confrontare con la whitelist:

```js
use mtcevents
db.events.aggregate([{ $project: { k: { $objectToArray: "$$ROOT" } } }, { $unwind: "$k" }, { $group: { _id: "$k.k", n: { $sum: 1 } } }, { $sort: { _id: 1 } }])
db.associations.aggregate([{ $project: { k: { $objectToArray: "$$ROOT" } } }, { $unwind: "$k" }, { $group: { _id: "$k.k", n: { $sum: 1 } } }, { $sort: { _id: 1 } }])
```

Restituiscono solo i **nomi** dei campi e quanti documenti li hanno, non i valori.

**Esito sul DB di produzione (28/11/2026):** ✅ compatibile, nessun campo mostrato dalle pagine pubbliche resta fuori.

- Eventi (48): tutti i campi sono nella whitelist tranne `asd_slug` (22), `association_id`, `generator_id` (26), `status` (26), `created_at`, `updated_at`. Sono campi interni: nessuna pagina pubblica li legge dall'evento (`asd_slug` lo invia il form di creazione, `status` lo copia il generatore).
- ASD (1): tutti nella whitelist tranne `created_at`, `updated_at` e `managers`. `managers` è un array salvato nel documento dell'ASD e in 1.1.1 esce da `GET /api/asd/{slug}` a chiunque. Il pannello admin non ne ha bisogno: lo ricostruisce da `GET /api/admin/associations`. Con la 1.2.0 non esce più.

**Contenuto di `associations.managers` in produzione:** l'elenco contiene nome, cognome ed email di 2 manager, non codici. In 1.1.1 sono visibili a chiunque da `GET /api/asd/{slug}`; con la 1.2.0 non escono più. Scelto di non fare un hotfix.

**Verifica:** `curl http://localhost:3000/api/asd/<slug>` e `/api/asd/<slug>/events`: nessun `association_id`, `created_at` o campo interno; le pagine `/<slug>/events` e `/<slug>/events/<id>` mostrano titolo, data, luogo, contatti e immagine come prima.

## 5 — Limiti ai tentativi, codici e password (1.2.0)

- Nuovo `server/utils/rate-limit.ts`: conta solo i tentativi **falliti** e, oltre il limite, risponde 429 con `Retry-After`. Lo usano login e cambio password (per IP + username, per IP, per username) e `verify-token` e `join` (per IP e per ASD). Contatori in MongoDB, collezione `rate_limits`, con indice TTL. Limiti e dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#limiti-ai-tentativi-120).
- IP del client dal socket; da `X-Forwarded-For` solo con la nuova variabile `TRUST_PROXY_HOPS`.
- Codici con `crypto.randomInt`: soci nuovi a 6 caratteri su 32 simboli (circa 64 volte più combinazioni), manager a 9 caratteri come prima ma senza `Math.random`; anche il numero di tessera di default.
- Nuovo `server/utils/credentials.ts`: verifica della password, policy (8–128 caratteri, diversa dalla attuale), sessione aperta dopo il cambio password. Niente più `temp_token` fisso nel login con password provvisoria.
- Username, password e codici devono essere stringhe: `{"$ne": null}` dà 400 (in `join` un ID non valido dà 400 invece di 500).
- `/<slug>/join`: il cambio password obbligatorio ora funziona (chiamava `userStore.setAuth`, che non esiste più). Le pagine di login e join mostrano il messaggio del 429.

**Utenti:** nessuno viene disconnesso e nessun codice viene invalidato. Il campo del codice socio resta a 6 caselle; i codici nuovi possono contenere lettere oltre A–F. Chi sbaglia troppe volte aspetta al massimo 15 minuti (un'ora per il limite per ASD).

**Compatibilità con i dati di produzione:** ✅ nessun dato esistente viene modificato e non servono migrazioni. Al primo tentativo fallito il server crea la collezione `rate_limits` e il suo indice TTL. ⚠️ Prima del rilascio va chiarito come arrivano le richieste in produzione:
- l'app riceve le connessioni direttamente: non serve altro;
- c'è un proxy davanti (nginx, IIS, Apache, un bilanciatore): impostare `TRUST_PROXY_HOPS` con il numero di proxy (di solito `1`), altrimenti tutti i client condividono gli stessi limiti per IP e pochi errori bloccano tutti per 15 minuti. Il log avvisa con `[RATE-LIMIT] Richieste da un proxy locale`.

**Produzione:** l'app è dietro nginx, che smista il traffico per sottodominio. Prima del rilascio:
1. impostare `TRUST_PROXY_HOPS=1` nell'ambiente di mtc-events;
2. controllare che il blocco `location` di nginx per mtc-events contenga `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (oppure `$remote_addr`). Se nginx non imposta l'header, con `TRUST_PROXY_HOPS=1` il server userebbe il valore scritto dal client, che si può falsificare.

Nota sui cron: dietro nginx sulla stessa macchina ogni richiesta arriva dall'indirizzo locale, quindi il controllo «solo dalla stessa macchina» di `/api/cron/rolling` non distingue più le chiamate esterne. La protezione resta `CRON_SECRET`. Si può bloccare `/api/cron/` in nginx oppure rafforzare il controllo in un intervento successivo.

**Verifica:**
- `/<slug>/join` con 11 codici sbagliati di fila: l'undicesimo mostra «Troppi tentativi. Riprova tra 15 minuti.». Per ripartire: `db.rate_limits.deleteMany({})`.
- Utente con `must_change_password: true`: da `/<slug>/join` → «Hai le credenziali di accesso?» → nuova password → si resta connessi.
- Un socio e un manager creati o rigenerati dopo il rilascio ricevono codici sull'alfabeto leggibile; i vecchi codici funzionano ancora.

## 6 — Niente dati sensibili nei log (1.2.0)

- Nuovo `server/utils/safe-log.ts`: `safeError(err)` scrive solo nome, codice e messaggio dell'errore, senza credenziali negli URI, Bearer, chiavi private, email e token lunghi. Lo usano tutti i `console.error` del server.
- Tolti i log che scrivevano: il documento del manager **con il codice di accesso** e i codici cercati (`verify-token`), l'email al login, le email di chi apre l'elenco soci, la risposta completa di FCM (con i token dei dispositivi), il destinatario delle email non inviate, i percorsi e i parametri di debug di `sync-legal`.
- L'errore di connessione al DB non scrive più l'oggetto intero (poteva contenere l'URI con la password); quello di Firebase scrive solo il codice (il messaggio poteva contenere un pezzo della chiave privata).
- Client: tolte email, token FCM, identità e oggetto di sessione dai log di store utente, sidebar, gestione FCM, modale ASD e plugin Firebase. Store e middleware girano anche nel rendering lato server, quindi quei log finivano nei log di produzione.
- Nuovo test `tests/server/log-hygiene.test.ts` che blocca il ritorno di log con dati sensibili. Regole in [log.md](log.md).

**Utenti:** nessun cambiamento visibile.

**Compatibilità con i dati di produzione:** ✅ nessun dato modificato. ⚠️ I log già scritti dalla 1.1.x in produzione possono contenere email, codici manager e dati FCM: vanno trattati come riservati ed eventualmente cancellati o ruotati, secondo la politica di conservazione del server.

**Verifica:** avviare l'app, aprire le pagine pubbliche, sbagliare un codice in `/<slug>/join` e un login, entrare come admin e aprire `/admin` e l'elenco soci: nel log del server non devono comparire email, codici o token.

## 7 — Validazione degli input e isolamento tra ASD (1.2.0)

- Nuova dipendenza `zod`. Nuovi `server/utils/validation.ts` (schemi e helper: `validateBody`, `routeObjectId`, `getManagedAsd`, `asdIdFilter`) e `server/utils/event-fields.ts` (date e `resource_id` di eventi e generatori). Regole in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#validazione-degli-input-e-isolamento-tra-asd-120).
- **API manager** (eventi, generatori, soci, risorse): solo i campi del form, mai `$set` dell'intero body; ogni query per ID filtra per l'ASD della rotta. Prima un manager poteva leggere, modificare o cancellare eventi e generatori di un'altra ASD conoscendone l'ID, modificare i soci di un'altra ASD e inviare loro l'invito.
- **Soci:** la modifica con un `_id` inesistente non crea più un documento nuovo; un'email mascherata (vista admin) viene rifiutata invece di essere cifrata e salvata al posto di quella vera.
- **Generatori:** `recurrence.last_rolling_date` la aggiorna solo il server, così salvare un form aperto prima di un rolling non genera eventi doppi.
- **API admin:** ASD con whitelist dei campi e slug unico (prima l'admin poteva salvare qualunque campo, e la PUT dell'`AsdModal` riscriveva anche l'elenco `managers` ricevuto dalla lista); manager con email validate e legati all'ASD della rotta; `sync-legal` accetta solo tipi e versioni ammessi (prima `type` finiva nel percorso del file).
- ID non validi: 400 invece di 500. Link `javascript:`/`data:` negli eventi: 400.
- Evento creato da un generatore o dall'editor: non salva più `asd_slug` (campo inviato dal form, non letto da nessuno).

**Utenti:** nessun cambiamento nei form, provati dal vivo (creazione e modifica evento dall'editor; generatore con rolling manuale; socio; ASD; manager). In caso di dati non validi il form mostra l'errore del server invece di salvarli.

**Compatibilità con i dati di produzione:** ✅ nessun dato modificato, nessuna migrazione. I documenti esistenti restano come sono; i campi non più ammessi non vengono cancellati, semplicemente non si possono più scrivere. ⚠️ Un documento storico con un valore che oggi non passa la validazione (orario non `HH:MM`, link con uno schema strano, titolo vuoto, colore tema non valido) non si potrà salvare dal form finché il manager non corregge quel campo (riceve 400 con il nome del campo). Per contarli, in sola lettura:

```js
use mtcevents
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

Restituiscono solo conteggi. Se sono tutti 0, nessun documento è bloccato.

**Noto, non risolto qui:** la pagina soci chiamava `DELETE /api/manager/{slug}/memberships/{id}`, che non esiste (già in 1.1.1: 404). Risolto con l'intervento 15 («Chiudi tessera»).

**Verifica:**
- Come manager: creare, modificare, pubblicare ed eliminare un evento; creare e modificare un generatore e lanciare il rolling manuale; creare e modificare un socio, rigenerarne il codice.
- Come admin: modificare un'ASD, aggiungere, modificare e rimuovere un manager.
- `curl -X PUT` su `/api/manager/<slug>/events/<id di un evento di un'altra ASD>` (con una sessione manager): 404.

## 8 — Indirizzo pubblico dalla configurazione ed email sicure (1.2.0)

- Nuovo `server/utils/public-url.ts`: `getPublicBaseUrl()` legge `PUBLIC_BASE_URL` **a runtime** (il `build.zip` si crea in locale, quindi non si può fissare al build). In produzione è obbligatorio: senza, le API che costruiscono link rispondono 503. Poi `joinUrl`, `emailSender` (dominio da `EMAIL_FROM_DOMAIN` o da `PUBLIC_BASE_URL`) ed `emailQuota` (`EMAIL_DAILY_LIMIT`, `EMAIL_MONTHLY_LIMIT`).
- Inviti di manager e soci, immagine del QR e notifica di prova non usano più `getRequestHost`: prima un header `Host` falso faceva arrivare un'email vera, con il codice di accesso, contenente un link al sito di chi attacca.
- Nuovo `server/utils/email-templates.ts`: HTML degli inviti con escaping di nomi, codici e link (prima un nome di ASD o di socio con tag HTML finiva così com'era nell'email). Oggetto su una riga, nome del mittente ripulito.
- **Invito ai soci:** il destinatario era l'email **cifrata** del DB, quindi l'invio falliva (e l'elenco soci non mostrava mai «in coda»). Ora si usa l'email decifrata.
- Il dominio di produzione non è più scritto nel codice. Il client Resend si crea al primo invio: l'app parte anche senza `RESEND_API_KEY`.
- Nuovo plugin `server/plugins/config-check.ts`: all'avvio in produzione scrive nel log `[CONFIG] …` se mancano `PUBLIC_BASE_URL` o un `CRON_SECRET` valido (senza stamparne i valori).

**Utenti:** stesse email di prima, con i link verso l'indirizzo configurato. I soci ricevono finalmente l'invito.

**Compatibilità con i dati di produzione:** ✅ nessun dato modificato. ⚠️ **Nuova variabile obbligatoria in produzione:** `PUBLIC_BASE_URL` con l'indirizzo pubblico dell'app (lo stesso dominio verificato su Resend per i mittenti, oppure `EMAIL_FROM_DOMAIN`). Senza, inviti e notifica di prova rispondono 503. ⚠️ In `email_queue` possono esserci inviti a soci della 1.1.x con stato `failed` e destinatario cifrato: non vengono ritentati; basta reinviare l'invito dalla pagina soci. Per contarli, in sola lettura:

```js
use mtcevents
db.email_queue.aggregate([{ $group: { _id: { type: "$type", status: "$status" }, n: { $sum: 1 } } }])
```

**Verifica:**
- In sviluppo, con `RESEND_TEST_RECIPIENT`: inviare l'invito a un manager e a un socio; i link nell'email puntano a `PUBLIC_BASE_URL` (o a `http://localhost:3000`).
- Avviare la build di produzione senza `PUBLIC_BASE_URL`: nel log compare `[CONFIG] PUBLIC_BASE_URL mancante`, e l'invio di un invito risponde 503.

## 9 — File caricati e header di sicurezza (1.2.0)

- **Caricamento:** solo PNG, JPG, WEBP, PDF e SVG senza script, riconosciuti dal contenuto; limite `UPLOAD_MAX_MB` (default 10 MB) controllato prima di leggere il file; nome ripulito. Prima si salvava qualunque file con il tipo dichiarato dal browser: un HTML caricato come immagine veniva poi servito come pagina dal dominio dell'app.
- **SVG:** il piano prevedeva di escluderli, ma il logo dell'ASD locale è un SVG (e i loghi spesso lo sono): escluderli avrebbe nascosto i loghi esistenti. Sono ammessi senza parti attive e serviti con una CSP `sandbox`, che blocca gli script anche aprendo il file direttamente.
- **File serviti:** `nosniff`, tipo solo dalla whitelist, immagini con CSP sandbox, tipi non ammessi solo in download. ID non valido: 400.
- **Header di sicurezza** su tutte le risposte, **HSTS** in produzione, **CSP in sola segnalazione**. **Controllo `Origin`** sulle scritture alle API (403 da un altro sito).
- Nuovo script in sola lettura `scripts/audit/check-uploads.mjs` per i file già caricati. Dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#file-caricati-e-header-di-sicurezza-120).

**Utenti:** nessun cambiamento visibile (verificato dal vivo: logo SVG, pagine pubbliche, gestione, join; nessuna violazione CSP in console). Un file di tipo non ammesso ora viene rifiutato con un messaggio.

**Compatibilità con i dati di produzione:** ✅ nessun dato modificato; i file già caricati restano e vengono serviti in modo sicuro. ⚠️ Prima del rilascio:
- lanciare `node scripts/audit/check-uploads.mjs` con la `MONGODB_URI` di produzione (sola lettura): elenca i file fuori whitelist, che da ora si scaricano invece di aprirsi nella pagina (ad esempio un logo GIF o un SVG con script non si vedrebbe più). Se ce ne sono, vanno ricaricati in un formato ammesso;
- con nginx davanti, `client_max_body_size` deve essere almeno pari a `UPLOAD_MAX_MB` (default nginx: 1 MB, quindi oggi file oltre 1 MB vengono già rifiutati da nginx);
- **HSTS:** dopo il primo accesso in HTTPS il browser userà solo HTTPS su questo sottodominio per 180 giorni (non sugli altri sottodomini). In produzione il sito è già in HTTPS, quindi non cambia nulla per gli utenti;
- **CSP:** dopo il rilascio, controllare la console del browser su pagine pubbliche, gestione, PWA installata e notifiche; se resta pulita, attivarla davvero in un rilascio successivo.

**Verifica:**
- Da `/<slug>/manager/resources` caricare un PNG e un PDF (ok) e un file di testo rinominato `.png` (rifiutato).
- `curl -I http://localhost:3000/<slug>/events`: header `x-content-type-options`, `x-frame-options`, `content-security-policy-report-only`.
- `curl -X POST -H "Origin: https://altro.example" http://localhost:3000/api/auth/login`: 403.

## 10 — Sessione del socio (1.2.0)

- Nuovo `server/utils/member-session.ts`: dopo l'attivazione (`POST /api/asd/{slug}/join`) la tessera entra in `session.secure.memberships[slug]`, che resta sul server. Dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#sessione-del-socio-120).
- `sync-status` e `sync-fcm-token` riconoscono il socio dalla sessione. Prima si fidavano dell'email mandata dal client: chiunque poteva leggere la tessera di un altro o registrare il proprio telefono sulle notifiche di un altro.
- Notifica di prova del manager: il socio si sceglie per ID. Prima la ricerca per email su un campo cifrato non trovava mai nessuno.
- **Bug «il socio perde la tessera»**, due cause: `sync-status` cercava il socio con l'email mascherata; inoltre il client, quando lo store arrivava già inizializzato dal rendering lato server, non leggeva il `localStorage` e lo sovrascriveva con il profilo «Visitatore» a ogni ricaricamento. Ora il `localStorage` viene letto sempre e, se manca la tessera, l'app la ricostruisce dalla sessione.
- L'IP salvato con il consenso legale viene dalla connessione (`getClientIp`), non da `X-Forwarded-For`.

**Utenti:** per i soci, dopo il codice la tessera resta anche riaprendo l'app; le notifiche funzionano. Admin e manager non vedono differenze. Le istruzioni agli utenti («Sei socio?», codice a 6 caratteri, QR solo su Android) restano valide.

**Compatibilità con i dati di produzione:** ✅ nessun dato modificato. ⚠️ Una tessera attivata con la 1.1.x non ha la sessione sul server: dopo l'aggiornamento quel socio torna «Visitatore» e reinserisce il codice una volta. In produzione oggi non ci sono soci (solo admin e manager), quindi non c'è nessuna transizione da gestire; vale solo per un manager che si fosse attivato anche come socio.

**Verifica:**
- In `/<slug>/join` inserire il codice di un socio, accettare i documenti, ricaricare la pagina: la tessera resta (profilo «socio verificato»).
- Disattivare la tessera dal DB o dal pannello e ricaricare: l'app torna «Visitatore».
- `curl -H "x-user-email: <email di un socio>" http://localhost:3000/api/asd/<slug>/sync-status`: `{ "active": false }`.

## — Link admin ai documenti legali (1.2.0)

- La pagina `/admin/legal` (pubblicazione di termini, privacy e cookie) non aveva un collegamento: si raggiungeva solo scrivendo l'indirizzo. Ora c'è la voce «Documenti legali» nella barra laterale dell'admin e un pulsante in cima a `/admin` (utile da mobile, dove la barra laterale non c'è).
- La voce «Gestione ASD» resta evidenziata solo su `/admin`, non anche su `/admin/legal`.

**Utenti:** solo l'admin vede le nuove voci. **Compatibilità con i dati di produzione:** ✅ nessun impatto.

**Verifica:** entrare come admin, aprire `/admin` e cliccare «Documenti legali» dalla barra laterale e dal pulsante.

## 11 — Blind index dell'email dei soci (1.2.0)

- Nuovo `server/utils/blind-index.ts`: `email_hash` = HMAC-SHA256 dell'email normalizzata, con `BLIND_INDEX_KEY` o una chiave derivata da `ENCRYPTION_KEY`. Dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#email-dei-soci-cifratura-e-blind-index-120).
- **Email condivise ammesse:** genitore e figlio minore possono avere la stessa email, quindi l'impronta non è unica e non c'è un controllo dei doppioni. La creazione di un socio con un'email già presente crea una nuova tessera (prima, nelle intenzioni, aggiornava quella esistente; in pratica non la trovava mai).
- Due ricerche cercavano l'email **cifrata** (IV casuale) e quindi non trovavano mai nulla; ora usano l'impronta:
  - **`verify-token` del manager:** la sua tessera da socio non veniva mai trovata (`id_membership` sempre vuoto); ora viene collegata, e messa anche in sessione, se è l'unica con quell'email o l'unica con quell'email e lo stesso nome; altrimenti nessuna (il manager usa il proprio codice socio);
  - **ricerca soci:** per email intera, con tutte le tessere che la condividono.
- Nuova migrazione `scripts/migrations/001-email-blind-index.mongosh.js`, eseguibile con **mongosh** (anche sul server, senza Node né il progetto). Provata in locale: prova senza scritture, applicazione, rilancio idempotente, email condivise contate, impronte identiche a quelle dell'app, errore chiaro senza chiave.

**Utenti:** nessun cambiamento nei form.

**Compatibilità con i dati di produzione:** ✅ la migrazione aggiunge solo il campo `email_hash` (e un indice, se richiesto); non modifica né cancella altro. In produzione oggi le tessere sono poche o nessuna. ⚠️ Da fare dopo il deploy della 1.2.0 (finché manca l'impronta, quelle tessere non si trovano per email e non si collegano al manager). Sul server, in bash, con lo stesso file `.env` dell'app:

```bash
mongodump --uri "<MONGODB_URI>" --db mtcevents --out backup-prima-della-001
```
```bash
MIGRATION_ENV_FILE=/percorso/.env mongosh "<MONGODB_URI>" --file 001-email-blind-index.mongosh.js
```
Se il riepilogo è corretto (nessuna email non decifrabile):
```bash
MIGRATION_ENV_FILE=/percorso/.env MIGRATION_APPLY=1 MIGRATION_INDEX=1 mongosh "<MONGODB_URI>" --file 001-email-blind-index.mongosh.js
```

Il file dello script va copiato sul server (si trova in `scripts/migrations/` del progetto). In alternativa si lancia dal PC verso il DB di produzione, se la porta di MongoDB è raggiungibile solo tramite un tunnel SSH: `ssh -L 27018:127.0.0.1:27017 <utente>@<server>` e poi `mongodb://…@127.0.0.1:27018/…` come URI. Le chiavi devono essere quelle dell'app di produzione, altrimenti le impronte non corrispondono.

**Verifica:** come manager, cercare un socio scrivendo l'email intera: compaiono tutte le tessere con quell'email. Creare due soci con la stessa email: entrambi vengono salvati.

## 12 — Registro delle sessioni: nessuna scadenza e revoca dal server (1.2.0)

Requisito: soci e manager inseriscono il codice una volta e poi usano la PWA come un'app, **senza scadenza**; i visitatori non hanno mai codici.

- **Scadenza:** in 1.1.x il cookie `nuxt-session` scadeva 365 giorni dopo il login anche usando l'app ogni giorno (`rolling: true` in `nuxt.config.ts` non è un'opzione di nuxt-auth-utils e non faceva nulla). Ora dura 400 giorni (il massimo dei browser) e viene rinnovato a ogni uso, al massimo una volta al giorno: chi apre l'app almeno una volta l'anno non deve mai rientrare.
- **Registro:** nuova collezione `sessions` (una voce per sessione, con TTL di 400 giorni dall'ultimo uso). Le sessioni già aperte vengono registrate alla prima richiesta, con l'ID che hanno già: **nessuna disconnessione** al rilascio.
- **Revoca:** logout (una copia del cookie non vale più), cambio password (chiude le altre sessioni), nuovo pulsante admin «Disconnetti da tutti i dispositivi» nella scheda del manager.
- Un errore del registro non blocca l'app: la sessione resta valida come prima. Dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#registro-delle-sessioni-120).

**Utenti:** nessun cambiamento visibile; nessuno deve rientrare; da ora la sessione non scade più finché si usa l'app.

**Compatibilità con i dati di produzione:** ✅ nessun dato esistente modificato; il server crea da solo la collezione `sessions` e i suoi indici al primo uso. Il cookie resta lo stesso (nome e password invariati), quindi le sessioni aperte con la 1.1.1 continuano a funzionare. ⚠️ Fino al primo uso dopo il rilascio, una sessione della 1.1.1 conserva la vecchia scadenza (365 giorni dal login): basta aprire l'app una volta per rinnovarla.

**Verifica (provata dal vivo):**
- `curl -D -` su una pagina con il cookie di sessione: alla prima richiesta `Set-Cookie: nuxt-session=…; Expires=<oggi + 400 giorni>`, poi nessun nuovo cookie per un giorno.
- Login, copia del cookie, logout, richiesta con la copia: 401.
- Admin → scheda manager → «Disconnetti da tutti i dispositivi»: le API del manager rispondono 401; con il codice rientra.
- Un visitatore non riceve cookie di sessione.

## 13 — Eventi ricorrenti (rolling) corretti (1.2.0)

`server/utils/rolling.ts` riscritto; lo usano il task notturno (`/api/cron/rolling`) e i pulsanti di rolling del manager.

| Prima | Ora |
|---|---|
| Partiva da oggi, anche se il generatore iniziava più avanti | Parte dal giorno più avanti tra: il giorno dopo l'ultimo coperto, l'inizio del generatore, oggi |
| Giorni e date con il fuso del server | Giorni di calendario nel fuso dell'ASD (`APP_TIMEZONE`, default `Europe/Rome`); date salvate a mezzogiorno come gli eventi creati a mano |
| L'evento copiava tutto il generatore (`status`, `recurrence`, date di sistema, scadenza iscrizioni fissa, `association_id` anche come stringa) | Solo i campi dell'evento; programma con la data dell'occorrenza; `association_id` sempre ObjectId |
| Doppioni con due rolling contemporanei (cron e pulsante) | Le date già presenti si saltano; indice unico `generator_occurrence_unique` su `{ generator_id, start_date }`, creato dal server al primo rolling |
| `last_rolling_date` = data dell'ultimo evento creato | = ultimo giorno coperto (anche senza eventi in quei giorni) |
| `rolling_trigger_days` mostrato nell'interfaccia ma ignorato: il task rigenerava ogni notte | Il task notturno rigenera solo quando mancano `rolling_trigger_days` giorni alla fine della scorta; i pulsanti manuali generano subito |

Non cambia: ogni evento ricorrente dura un giorno (le date del generatore sono il periodo di validità, non la durata dell'evento).

**Utenti:** i visitatori vedono gli stessi eventi ricorrenti, senza doppioni né date fuori periodo.

**Compatibilità con i dati di produzione:** ✅ nessuna migrazione: gli eventi già generati restano (con i campi in più che avevano); `last_rolling_date` esistente vale come «coperto fino a», quindi il rolling riprende dal giorno dopo. ⚠️ Se in produzione ci sono già eventi doppi dello stesso generatore nello stesso giorno, l'indice unico non si crea (il server lo scrive nel log come `[ROLLING] Indice … non creato`) e il rolling resta comunque senza nuovi doppioni. Per contarli, in sola lettura:

```js
use mtcevents
db.events.aggregate([{ $match: { generator_id: { $exists: true } } }, { $group: { _id: { g: "$generator_id", d: { $dateToString: { format: "%Y-%m-%d", date: "$start_date", timezone: "Europe/Rome" } } }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $count: "giorni_doppi" }])
```

Se il risultato non è vuoto, i doppioni vanno cancellati a mano dalla gestione eventi (tenendone uno per giorno), poi l'indice si crea al rolling successivo.

**Verifica (provata dal vivo):** generatore martedì e domenica dal 10/12: il rolling manuale fino al 31/12 crea 6 eventi dal 13/12; ripetuto non ne crea altri; il cron con scorta sufficiente non genera nulla.

## 14 — Coda email affidabile (1.2.0)

| Prima | Ora |
|---|---|
| Un'email con errore restava `failed` per sempre | Errori temporanei ritentati (5 min, 15 min, 45 min, 2 h 15, 6 h 45); `failed` solo per errori sui dati o dopo 5 tentativi |
| Due richieste contemporanee (doppio clic, invito + cron) potevano inviare due volte la stessa email | Presa in carico atomica (`pending` → `sending`) e chiave di idempotenza verso Resend |
| Un processo interrotto durante l'invio lasciava l'email in sospeso | Un'email `sending` da più di 10 minuti torna disponibile |
| L'invito appena creato poteva non partire subito: si inviava la più vecchia in coda | L'invito invia subito proprio la sua email; se Resend dà errore il pannello dice «verrà ritentato» |
| Nel DB l'errore di Resend com'era | `last_error` ripulito (niente email o token) |

Stati e comandi utili in [primo-avvio.md](primo-avvio.md#coda-email-120).

**Utenti:** nessun cambiamento, salvo il messaggio «Invio non riuscito: verrà ritentato automaticamente» quando Resend non risponde.

**Compatibilità con i dati di produzione:** ✅ nessuna migrazione. Le email già in coda (`pending`) vengono inviate come prima; quelle già `failed` della 1.1.x (ad esempio gli inviti ai soci con il destinatario cifrato) **non** vengono ritentate da sole: vanno reinviate dal pannello.

**Verifica:** i test simulano Resend in tutti i casi. Non provata dal vivo per non inviare email reali; in sviluppo, con `RESEND_TEST_RECIPIENT`, si può inviare un invito e controllare in `email_queue` lo stato `sent`.

## 15 — ASD archiviate e tessere chiuse (1.2.0)

Dal pannello non si cancella più nulla in modo definitivo. Dettagli in [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md#ciclo-di-vita-asd-archiviate-e-tessere-chiuse-120).

- **ASD:** «Elimina» (che cancellava eventi, soci e manager ma lasciava orfani generatori, file ed email in coda) diventa **«Archivia»**. L'ASD archiviata sparisce da pagine e API pubbliche, i manager non la gestiscono (403), i generatori si fermano; i dati restano e l'admin la **riattiva** con un clic. La `DELETE` dell'ASD non esiste più.
- **Soci:** il cestino della pagina soci (che chiamava un'API inesistente) diventa **«Chiudi tessera»**: la validità finisce oggi, la tessera resta nello storico. Una tessera già scaduta non viene allungata.
- **Socio con tessera chiusa o scaduta:** l'app lo riporta a visitatore (vede comunque gli eventi pubblici); se la tessera viene rinnovata, viene riconosciuto di nuovo senza reinserire il codice.
- `closeMembership` è pronta per la futura procedura di aggiornamento periodico dell'elenco soci (chiudere chi ha lasciato l'ASD).

**Utenti:** l'admin vede «Archivia»/«Riattiva» al posto del cestino; il manager vede «Chiudi tessera» (solo sulle tessere ancora valide).

**Compatibilità con i dati di produzione:** ✅ nessuna migrazione: le ASD esistenti non hanno `archived_at` e restano attive. Un socio con la tessera già scaduta, che prima restava «socio verificato» nell'app, ora torna visitatore (in produzione oggi non ci sono soci).

**Verifica (provata dal vivo):** ASD di prova archiviata: API pubblica e pagina `/<slug>/events` 404, nell'elenco admin in grigio con la data; riattivata: di nuovo 200. Tessera chiusa: il socio non è più riconosciuto; richiudendo «era già scaduta»; rinnovata: riconosciuto di nuovo con la stessa sessione.

## 16 — Notifiche push (1.2.0)

| Prima | Ora |
|---|---|
| Il permesso veniva chiesto da solo all'apertura: su iPhone viene rifiutato (serve un tocco) | Pulsante **«Attiva notifiche»** nel profilo; in automatico solo se il permesso è già concesso; su iPhone senza app installata il profilo spiega come fare |
| Il token veniva registrato solo per la prima ASD visitata | Registrato per ogni ASD seguita |
| Ad app chiusa: notifica mostrata due volte (da Firebase e dallo script) e icona `/icon.png` inesistente | Una sola notifica, con il logo dell'ASD; il tocco apre la pagina eventi |
| Script del service worker con Firebase 10.7.1, chiavi incollate senza escaping, risposta in cache | Firebase 12.10.0 come l'app, configurazione come JSON, `no-cache`; `www.gstatic.com` ammesso nella CSP |
| Token accumulati per sempre, anche di app disinstallate | Al massimo 10 per tessera/utente, senza doppioni; quelli rifiutati da Firebase vengono tolti dopo l'invio |

Dettagli e **procedura di prova su telefono** in [primo-avvio.md](primo-avvio.md#procedura-di-prova-su-telefono).

**Utenti:** i soci (e i manager) attivano le notifiche dal profilo con un tocco, una volta per dispositivo; su iPhone serve l'app installata sulla schermata Home.

**Compatibilità con i dati di produzione:** ✅ nessuna migrazione. I token già salvati restano; quelli non più validi spariscono al primo invio. In produzione oggi non ci sono soci.

**Verifica:** in locale provato lo script `/firebase-messaging-sw.js` (versione, intestazioni, configurazione) e la scheda del profilo (nel browser integrato le notifiche sono bloccate: compare il messaggio di come riattivarle). La ricezione reale va provata su telefono con la procedura indicata.

---

## 17 — Lint, livelli di log e pagina di stato (1.2.0)

| Prima | Ora |
|---|---|
| Nessun controllo automatico del codice | ESLint (`@nuxt/eslint`, `npm run lint`); `npm run check` (lint + test) prima di ogni commit con `simple-git-hooks` |
| I log di debug dello store utente e dei middleware finivano nei log di produzione (anche dal rendering lato server) | `debugLog` scrive solo in sviluppo, o nel browser con `localStorage` `mtc-debug` = `1` |
| Log del server sempre tutti attivi | `log.debug/info/warn/error` con `LOG_LEVEL` (default `info` in produzione) |
| Nessun modo di sapere se lo scheduler chiama davvero i cron | Ogni esecuzione registrata in `cron_runs`; avviso nella pagina di stato se un task è in ritardo |
| Per provare email e notifiche serviva un invito vero o una tessera | Pagina **`/admin/stato`**: configurazione (senza valori), database, cron con «Esegui ora», coda email e quote, dispositivi registrati, email di prova e notifica di prova |
| — | `GET /api/health` pubblica per un monitoraggio esterno |

Correzioni trovate dal lint: `isIOS()` in `usePwaUtils` restituiva sempre `true` (residuo di debug; la funzione non è usata, nessun effetto visibile); `process.server`/`process.dev` sostituiti con `import.meta.server`/`import.meta.dev`; alcune variabili `let` mai riassegnate. Gli avvisi restanti (68: variabili inutilizzate, props senza tipo, props modificate da `LoginInput` e `MembershipModal`) non bloccano e si possono ridurre un po' alla volta.

Dettagli: pagina di stato in [primo-avvio.md](primo-avvio.md#controllare-che-i-cron-girino-120), livelli di log in [log.md](log.md#livelli-di-log-120), lint in [test.md](test.md#lint-e-controllo-prima-del-commit-120).

**Utenti:** nessun cambiamento visibile per soci e manager. L'admin ha la nuova voce «Stato del server» nella barra laterale.

**Compatibilità con i dati di produzione:** ✅ nessuna migrazione. Nuova collezione `cron_runs`, creata al primo uso con un indice TTL (90 giorni). La prova email usa la coda come le altre email (tipo `test`) e conta nelle quote.

**Rilascio:** facoltativo `LOG_LEVEL` (senza, in produzione vale `info`). Dopo il rilascio, aprire `/admin/stato`: tutte le voci di configurazione in verde e, entro un giorno, entrambi i cron con un'esecuzione «scheduler».

---

## — Guida di rilascio e versione 1.2.0

Nuovo [rilascio-1.2.0.md](rilascio-1.2.0.md): tutte le azioni per la produzione raccolte dalle voci precedenti, in ordine (controlli in sola lettura, backup, variabili, nginx, scheduler, deploy, migrazione 001, verifiche, cosa cambia per gli utenti, come tornare indietro). Versione dell'app portata a `1.2.0` in `package.json`. Nuovo `scripts/audit/check-uploads.mongosh.js`: il controllo dei file caricati da incollare nella shell di Compass, che non ha `Buffer` né `require` (provato sul DB di produzione: 33 file, nessun problema). Il punto 1 della guida contiene le query già pronte. La pagina di stato considera in ritardo la coda email dopo 26 ore (prima 2): in produzione il cron gira una volta al giorno e basta. Controlli di configurazione corretti quando PM2 non imposta `NODE_ENV`. **Pacchetto di deploy:** `build.zip` ora contiene l'elenco completo delle dipendenze con versioni esatte e i pacchetti che Nitro collega con junction (prima mancavano e la 1.2.0 non partiva dopo lo script di deploy); dettagli nel punto 4 della guida. Firebase: senza `FIREBASE_SERVICE_ACCOUNT` valido il server parte comunque (prima si fermava all'avvio) e le notifiche di prova rispondono 503. La guida riporta la procedura eseguita davvero in produzione (PM2, `ecosystem`, nginx, crontab, script di deploy, migrazione con la chiave letta dal file `ecosystem`) e, al punto 8, l'esito. Percorsi, porta e file del server e i punti aperti della sua configurazione non sono nella guida (il repository è pubblico). Valore di riserva dell'URI di MongoDB: `127.0.0.1` invece di `0.0.0.0`.

**Compatibilità con i dati di produzione:** ✅ solo documentazione e numero di versione.
