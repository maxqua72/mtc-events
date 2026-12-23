# Accessi e autorizzazioni

Come entrano i diversi utenti, cosa c'è nella sessione e come il server decide chi può fare cosa.
Stato: branch `release/1.2.0`. Le differenze con la produzione (`main`, 1.1.1) sono indicate.

## Ruoli

| Ruolo | Come entra | Credenziali | Cosa può fare |
|---|---|---|---|
| **Visitatore** | Nessun accesso | Nessuna | Consulta ASD ed eventi **pubblicati**. |
| **Socio** | `/<slug>/join` con codice a 6 caratteri, link email o QR | Solo il codice, una volta | Vede la propria tessera; riceve push. Non scrive dati. |
| **Manager** | `/<slug>/join` → «Hai un codice a 9 caratteri?» | Codice manager (collezione `managers`) | Gestisce eventi, generatori, risorse e soci della **sua** ASD. |
| **Admin** | `/login` (1.2.0) oppure `/<slug>/join` → «Hai le credenziali di accesso?» | Username e password (`users.credentials`) | Gestisce tutte le ASD, i manager, i documenti legali. |

## La sessione

È il cookie sigillato `nuxt-session` di nuxt-auth-utils. **Non scade finché si usa l'app** (1.2.0): dura 400 giorni (il massimo ammesso dai browser) e la scadenza riparte da zero a ogni uso, perché il server lo rinnova al massimo una volta al giorno. Chi apre l'app almeno una volta l'anno non deve mai reinserire codice o password. Fino alla 1.1.x il cookie scadeva 365 giorni dopo il login anche usando l'app: l'opzione `rolling` in `nuxt.config.ts` non esiste in nuxt-auth-utils.

Viene creato da:

- `POST /api/auth/login` (admin o utente con credenziali);
- `GET /api/asd/{slug}/verify-token` con codice a 9 caratteri (manager);
- `POST /api/asd/{slug}/join` (socio, vedi sotto).

### Registro delle sessioni (1.2.0)

File: `server/utils/session-registry.ts`, `server/middleware/01.session.ts`, `server/plugins/session-revoke-on-logout.ts`.

Ogni sessione con un'identità (admin, manager o socio) ha una voce nella collezione `sessions`, con chiave l'ID che h3 assegna alla sessione (`session.id`, nel cookie sigillato). A ogni richiesta di pagine o API (non i file statici), se c'è il cookie:

1. la sessione viene **registrata** se manca (anche quelle aperte prima della 1.2.0: nessuno viene disconnesso dal passaggio);
2. se è **revocata**, viene cancellata e la richiesta prosegue da visitatore (401 sulle API di gestione; il socio torna «Visitatore»);
3. una volta al giorno il cookie viene **rinnovato** e la voce aggiorna `last_seen_at` ed `expires_at` (TTL: la voce sparisce 400 giorni dopo l'ultimo uso, come il cookie).

I visitatori non hanno cookie di sessione e non toccano il registro. Lo stato di revoca è tenuto in cache per 30 secondi per processo.

| Revoca | Effetto |
|---|---|
| Logout (`DELETE /api/_auth/session`) | La sessione è revocata: una copia del vecchio cookie non vale più. |
| Cambio password (`PATCH /api/auth/update-password`) | Revocate tutte le **altre** sessioni dell'utente; quella in uso resta. |
| Admin → manager → «Disconnetti da tutti i dispositivi» (`POST /api/admin/associations/{id}/managers/revoke-sessions`) | Revocate tutte le sessioni del manager (telefono perso). Rientra con il codice; il codice resta valido (per cambiarlo c'è «Rigenera»). |
| Manager disattiva o cancella una tessera | Il socio perde subito l'accesso (la tessera è riletta a ogni chiamata). |

Se il registro non risponde (errore del DB), la richiesta prosegue come prima: un guasto del registro non disconnette nessuno.

Contenuto: `{ id, email, is_admin, managed_asds }`.

> **Dalla 1.1.1 il server usa solo `id`.** `is_admin` e `managed_asds` nel cookie servono soltanto all'interfaccia (menu, redirect); i permessi veri vengono riletti dal DB a ogni richiesta.

### Sessione del socio (1.2.0)

Il socio non ha credenziali: entra una volta con il codice a 6 caratteri, il link o il QR dell'email (`/<slug>/join` → `verify-token` → consenso → `POST /api/asd/{slug}/join`). Al termine il server aggiunge alla sessione la sua tessera:

```
session.secure.memberships = { "<slug>": "<_id della tessera>" }
```

- **`secure`** resta sul server: `GET /api/_auth/session` non la restituisce, e la tessera non rende il socio «loggato» come admin o manager (nessun accesso alle API di gestione).
- Si **somma** a quello che c'è già in sessione: un manager che è anche socio tiene entrambi; un socio di più ASD ha una voce per ASD.
- Durata: nessuna scadenza finché si usa l'app (cookie di 400 giorni rinnovato a ogni uso; vedi il registro delle sessioni). Su Android la PWA installata condivide il cookie con Chrome (vale anche il QR aperto prima dell'installazione); su iPhone la PWA ha cookie separati da Safari, quindi il codice va inserito nell'app installata (come già indicato nelle istruzioni agli utenti).
- **Revoca:** il server rilegge la tessera a ogni chiamata (`getSessionMembership`): se il manager la disattiva o la cancella, il socio perde subito l'accesso e l'app lo riporta a visitatore.
- Il logout (pulsante del layout manager) cancella tutta la sessione, tessera compresa.

Sul dispositivo il profilo del socio (nome, scadenza, email mascherata) resta anche nel `localStorage` (`user_data`) per l'interfaccia. A ogni apertura l'app chiede al server lo stato della tessera (`sync-status`): se la sessione la contiene ricostruisce il profilo anche se il dispositivo lo ha perso; se non la contiene (ad esempio una tessera attivata con la 1.1.x) il socio torna visitatore e reinserisce il codice una volta.

**Logout** (1.2.0): `userStore.logout()` chiama `DELETE /api/_auth/session`, che cancella il cookie, e svuota il `localStorage`. Il pulsante di uscita del layout manager riporta a `/<slug>/join`.

## Autorizzazione lato server

File: `server/middleware/auth.ts` (eseguito su ogni richiesta) e `server/utils/auth.ts` (helper).

| Percorso | Controllo | Senza sessione | Sessione senza permesso |
|---|---|---|---|
| `/api/admin/**` | `requireAdmin`: `users.is_admin` vero (anche la stringa `"true"`) | 401 | 403 |
| `/api/manager/{slug}/**` | `requireAsdManager`: admin, oppure documento in `managers` con `user_id` + `association_id` dell'ASD, oppure `users.managed_asds` contiene lo slug (compatibilità con utenti storici) | 401 | 403 |
| `/api/cron/**` | `requireCronSecret` nell'handler (`server/utils/cron-auth.ts`): header `Authorization: Bearer <CRON_SECRET>`, confronto a tempo costante; `rolling` anche `isLocalConnection` | 401 (503 se `CRON_SECRET` manca o ha meno di 16 caratteri) | 403 (`rolling` da un'altra macchina) |
| Tutto il resto | Nessun controllo dal middleware | — | — |

Dettagli:

- L'utente della sessione viene riletto da `users` a ogni richiesta: se è stato cancellato, la risposta è 401.
- **Revoca immediata:** togliere `is_admin` o cancellare il documento in `managers` toglie subito l'accesso alle API, anche con una sessione già aperta.
- Il middleware normalizza il percorso (decodifica, slash doppi, maiuscole) prima del controllo; una codifica non valida dà 400.
- Per le API manager il middleware mette in `event.context.authUser` l'utente e in `event.context.authAsd` l'ASD (null se l'admin usa uno slug inesistente). Le API la leggono con `getManagedAsd(event)` (1.2.0).
- L'admin passa anche sulle API manager: serve, ad esempio, per il caricamento del logo da `AsdModal` (`/api/manager/{slug}/resources`).

### API pubbliche con controlli specifici

| API | Comportamento |
|---|---|
| `GET /api/asd/{slug}` | Solo i campi pubblici dell'ASD (1.2.0). ASD inesistente: 404. |
| `GET /api/asd/{slug}/events` | Solo eventi pubblicati non ancora finiti, con i soli campi pubblici (1.2.0). |
| `GET /api/events/{id}` | Evento pubblicato: a tutti. Bozza: solo a manager dell'ASD e admin, agli altri 404. ID non valido: 400. Sempre con i soli campi pubblici (1.2.0), anche per i manager, che per modificare usano `/api/manager/{slug}/events/{id}`. |
| `GET /api/asd/{slug}/sync-status` | Stato della tessera del socio **in sessione** (1.2.0); senza sessione `{ active: false }`. L'header `x-user-email` della 1.1.x è ignorato. |
| `POST /api/asd/{slug}/sync-fcm-token` | Body `{ token }`. Il token push va sulla tessera del socio in sessione, altrimenti sull'utente admin/manager in sessione; senza sessione 401 (1.2.0). Prima bastava indicare l'email di un altro per ricevere le sue notifiche. |
| `GET /api/asd/{slug}/search` | Bozze e soci solo per manager dell'ASD e admin; i soci senza token. Eventi con i soli campi pubblici (1.2.0). Testo cercato con escaping. ASD inesistente: 404. |
| `GET /api/auth/permissions` | Solo per l'utente in sessione (401 altrimenti); `?email=` ignorato. |
| `GET /api/admin/users/search` | Solo admin; restituisce id, email, nome, cognome. |
| `GET /api/health` | Pubblica (1.2.0), per un monitoraggio esterno: `{ ok: true }` con 200 se il database risponde, `{ ok: false }` con 503 altrimenti. Nessun altro dato. |
| `GET /api/admin/status`, `POST /api/admin/status/run-cron`, `/test-email`, `/test-push` | Solo admin (1.2.0): pagina di stato. Della configurazione dice solo se c'è ed è valida, mai il valore. `run-cron` accetta solo i task in elenco; la notifica di prova va solo ai dispositivi dell'admin che la manda. |

### Campi pubblici (whitelist)

ASD ed eventi vengono salvati con i campi inviati dal client, quindi possono contenere di tutto. Le API pubbliche restituiscono solo i campi elencati in `server/utils/public-fields.ts` (`toPublicAsd`, `toPublicEvent`); ogni altro campo resta nel DB.

| Oggetto | Campi pubblici |
|---|---|
| ASD | `_id`, `name`, `slug`, `theme_color`, `logo_url`, `icon_180_url`, `icon_192_url`, `icon_512_url`, `has_members`, `has_library` |
| Evento | `_id`, `title`, `description`, `category`, `circuit`, `is_published`, `start_date`, `end_date`, `start_time`, `end_time`, `registration_time`, `program`, `location`, `address`, `city`, `province`, `country`, `link_map`, `map_url`, `contact_name`, `contact_phone`, `contact_email`, `link_registration`, `link_flyer`, `registration_sections`, `image_url`, `resource_id` |

Non escono, ad esempio: `association_id`, `generator_id`, `created_at`, `updated_at` e qualunque campo interno o copiato da un generatore.

> **Se aggiungi un campo a un evento o a un'ASD che deve comparire nelle pagine pubbliche, aggiungilo alla whitelist**, altrimenti la pagina pubblica non lo riceve. Il test `tests/server/public-api.test.ts` verifica che non escano campi fuori elenco.

I contatti dell'evento (`contact_*`) sono pubblici per scelta: li inserisce il manager perché i visitatori possano contattare l'organizzazione.

### Limiti ai tentativi (1.2.0)

File: `server/utils/rate-limit.ts`. Si contano **solo i tentativi falliti**: chi entra al primo colpo non consuma nulla. Superato il limite, l'API risponde **429** «Troppi tentativi. Riprova tra N minuti.» con l'header `Retry-After`, anche se il tentativo successivo sarebbe giusto. La finestra parte dal primo errore.

| API | Errore che conta | Limiti |
|---|---|---|
| `POST /api/auth/login` e `PATCH /api/auth/update-password` (contatori condivisi) | 401 | 5 per IP + username in 15 minuti; 20 per IP in 15 minuti; 30 per username in un'ora |
| `GET /api/asd/{slug}/verify-token` e `POST /api/asd/{slug}/join` (contatori condivisi) | 403 (`verify-token`), 401 (`join`) | 10 per IP in 15 minuti; 200 per ASD in un'ora |

- Un login riuscito azzera il contatore IP + username.
- Il limite per ASD frena chi prova codici da molti IP diversi. Il rovescio: superato quel limite, per il resto dell'ora nessun nuovo socio o manager di quell'ASD riesce a entrare con il codice. Chi è già entrato non è toccato.
- I contatori stanno nella collezione `rate_limits` (`_id` = hash SHA-256 della chiave, quindi niente IP né username in chiaro; `count`; `expires_at`). L'indice TTL `expires_at_ttl` li cancella alla scadenza; il server lo crea da solo al primo uso. Valgono anche con più istanze e dopo un riavvio.
- Per sbloccare subito qualcuno: `db.rate_limits.deleteMany({})` azzera tutti i contatori.

**IP del client.** Di default si usa l'indirizzo della connessione: `X-Forwarded-For` si può falsificare e viene ignorato. Se davanti all'app c'è un proxy (nginx, IIS, Apache...), tutte le richieste arrivano dal suo indirizzo e i limiti per IP diventerebbero comuni a tutti. In quel caso va impostato `TRUST_PROXY_HOPS` (vedi [primo-avvio.md](primo-avvio.md#variabili-dambiente)): con `1` si usa l'ultimo valore di `X-Forwarded-For`, quello scritto dal proxy. Se il server riceve `X-Forwarded-For` da un indirizzo locale senza questa variabile, scrive un avviso nel log una volta sola.

**Codici di accesso (1.2.0).** Generati con `crypto.randomInt` sull'alfabeto `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (niente 0, 1, I, O):

| Codice | Formato | Combinazioni |
|---|---|---|
| Socio (`memberships.short_token`) | 6 caratteri, `ABC-DEF` | circa 1,07 miliardi (prima: 16,7 milioni, esadecimale) |
| Manager (`managers.manager_token`) | 9 caratteri, `ABC-DEF-GHJ` | circa 3,5 × 10^13 (prima con `Math.random`) |

I codici già emessi restano validi: valgono quelli nuovi creati o rigenerati dalla 1.2.0.

**Password (1.2.0).**
- `PATCH /api/auth/update-password` chiede la password attuale (anche quella provvisoria), non una sessione. La nuova password deve avere da 8 a 128 caratteri, non solo spazi, ed essere diversa dalla attuale. Se riesce, apre subito la sessione.
- Il login con password provvisoria (`must_change_password`) non apre la sessione e non restituisce più il `temp_token` fisso.
- Username e password devono essere stringhe: un oggetto come `{"$ne": null}` dà 400. Lo stesso vale per il codice in `verify-token` e `join`.

### Validazione degli input e isolamento tra ASD (1.2.0)

File: `server/utils/validation.ts` (schemi zod e helper) e `server/utils/event-fields.ts`.

- **Solo i campi ammessi.** Ogni API di scrittura legge il body con `validateBody(event, schema)`: i campi fuori schema vengono scartati, quelli sbagliati danno **400** con l'elenco dei problemi (`message`, ad esempio «Dati non validi. start_date: data non valida»). Non si fa mai `$set` dell'intero body.
- **Isolamento tra ASD.** Nelle API `/api/manager/{slug}/**` ogni query per ID (eventi, generatori, soci, risorse) filtra anche per `association_id` dell'ASD della rotta. Un ID di un'altra ASD dà **404**, come un ID inesistente. `asdIdFilter` accetta l'ID sia come ObjectId sia come stringa (alcuni generatori storici lo hanno salvato così).
- **ID.** Gli ID nella rotta o nel body devono essere 24 caratteri esadecimali: altrimenti **400** (prima spesso 500).
- **Tipi.** Testi, date (`YYYY-MM-DD`), orari (`HH:MM`), booleani e numeri devono avere il tipo giusto: un oggetto come `{"$ne": null}` non arriva mai a MongoDB.
- **Link.** I link degli eventi (iscrizione, locandina, immagine, mappa, sezioni) accettano `http(s)`, `mailto:`, `tel:`, percorsi relativi (`/api/assets/...`) e indirizzi senza schema (`www...`). `javascript:`, `data:` e gli altri schemi danno 400.

| Oggetto | Campi salvati | Note |
|---|---|---|
| Evento | quelli della [whitelist pubblica](#campi-pubblici-whitelist) tranne `_id` | `association_id` sempre dalla rotta; `generator_id`, `created_at` non modificabili. L'immagine (`resource_id`) deve essere un file della stessa ASD. |
| Generatore | campi dell'evento + `recurrence` (`days_of_week` 1–7, `rolling_days`, `rolling_trigger_days`, `direct_publish`) | `recurrence.last_rolling_date` la aggiorna solo il server durante il rolling: un form aperto prima non la riporta indietro. |
| Socio | `name`, `surname`, `email` (formato valido), `member_code`, `start_date`, `expiry_date`, `status` | Con `_id` modifica solo un socio di quell'ASD; un `_id` inesistente dà 404 (prima creava un documento nuovo). Un'email mascherata (`m***@...`, vista admin) viene rifiutata invece di finire cifrata nel DB. Più soci della stessa ASD possono avere la stessa email (genitore e figlio minore). |
| ASD (admin) | `name`, `slug`, `theme_color`, `logo_url`, `icon_180_url`, `icon_192_url`, `icon_512_url`, `has_members`, `has_library` | Slug in minuscolo, unico (409 se già usato); se il form rimanda lo slug attuale non viene toccato. |
| Manager (admin) | `email`, `name`, `surname` | Modifica, rigenerazione codice e rimozione solo per un manager di quell'ASD. |
| Documento legale (admin) | `type` (`terms`, `privacy`, `cookies`), `version` (`1`, `1.0`, `1.0.2`) | Finiscono nel percorso del file: niente `../`. |

Per aggiungere un campo a un form: aggiungerlo allo schema in `validation.ts` (e, se va mostrato ai visitatori, alla whitelist pubblica), altrimenti il server lo scarta senza errori.

### File caricati e header di sicurezza (1.2.0)

**Caricamento** (`POST /api/manager/{slug}/resources`, usato da logo e icone dell'ASD, immagini degli eventi, archivio risorse). File: `server/utils/upload.ts`.

| Regola | Dettaglio |
|---|---|
| Tipi ammessi | PNG, JPG, WEBP, PDF e SVG, riconosciuti dal **contenuto** (primi byte), non dall'estensione né dal tipo dichiarato dal browser. Altrimenti **415**. |
| SVG | Ammesso solo senza `<script>`, handler di eventi (`onload=`…), link `javascript:`, `<foreignObject>`, `<iframe>`, `<embed>`, `<object>`; massimo 512 KB. |
| Dimensione | `UPLOAD_MAX_MB` (default 10). Oltre: **413**, rifiutato prima di leggere il file in memoria. |
| Nome | Ripulito (niente percorsi) e con l'estensione del tipo reale. |

**File serviti** (`GET /api/assets/{id}`): `X-Content-Type-Options: nosniff`; tipi ammessi `inline`, immagini (SVG compreso) con `Content-Security-Policy: … sandbox`, che impedisce qualunque script anche aprendo il file direttamente; tipi non ammessi (file storici) solo in download come `application/octet-stream`. I PDF non hanno la sandbox perché Chrome non li mostrerebbe. Limite noto: un file è leggibile da chiunque ne conosca l'ID (gli ID sono difficili da indovinare, non segreti).

**Header su tutte le risposte** (`server/middleware/00.security.ts`, `server/utils/security-headers.ts`):

| Header | Valore |
|---|---|
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `SAMEORIGIN` (l'app non può essere incorporata in siti altrui) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | fotocamera, microfono, posizione, pagamenti, USB disattivati |
| `Strict-Transport-Security` | solo in produzione: `max-age=15552000` (180 giorni), solo per questo sottodominio |
| `Content-Security-Policy-Report-Only` | CSP **in sola segnalazione**: il browser non blocca nulla ma scrive in console le violazioni |

La CSP ammette: risorse dello stesso sito, script e stili inline (necessari a Nuxt), immagini anche esterne `https:`, connessioni a `*.googleapis.com` (Firebase), iframe di `docs.google.com` (anteprima PDF esterni). Quando in produzione la console resta pulita su pagine pubbliche, gestione, PWA e notifiche, si può rinominare l'header in `Content-Security-Policy` (un cambio in `security-headers.ts`).

**Controllo dell'origine (CSRF):** una richiesta `POST`/`PUT`/`PATCH`/`DELETE` su `/api/**` con un header `Origin` di un altro sito (o `null`) riceve **403** «Origine della richiesta non ammessa». Ammessi l'host della richiesta e quello di `PUBLIC_BASE_URL`. Senza `Origin` (cron, curl) la richiesta passa: i browser lo mandano sempre tra siti diversi. Si aggiunge al cookie `SameSite=Lax`.

### Email dei soci: cifratura e blind index (1.2.0)

Email e cognome dei soci sono cifrati con AES-256-GCM e IV casuale (`server/utils/crypto-utils.ts`): la stessa email cifrata due volte dà due valori diversi, quindi **non si può cercare per email cifrata**. Per le ricerche ogni tessera ha anche `email_hash` (`server/utils/blind-index.ts`):

```
email_hash = HMAC-SHA256(chiave, email in minuscolo e senza spazi esterni)   // 64 caratteri esadecimali
```

- **Chiave:** `BLIND_INDEX_KEY` (almeno 32 caratteri) se impostata, altrimenti derivata da `ENCRYPTION_KEY` con HKDF. Senza la chiave dall'impronta non si risale all'email.
- **Usi:** `verify-token` del manager, per trovare la sua tessera da socio e metterla in sessione; ricerca soci per **email intera** in `GET /api/asd/{slug}/search` (il cognome cifrato non è ricercabile).
- **Email condivise:** più tessere della stessa ASD possono avere la stessa email (genitore e figlio minore), quindi l'impronta **non è unica**. Per il manager si collega la tessera solo se è l'unica con quell'email, o l'unica con quell'email e lo stesso nome dell'utente; altrimenti nessuna, e il manager attiva la propria con il codice socio.
- **Tessere senza `email_hash`** (create prima della 1.2.0): vanno aggiornate con la migrazione `scripts/migrations/001-email-blind-index.mongosh.js` (vedi [changelog-1.2.0.md](changelog-1.2.0.md)); finché manca, non vengono trovate da queste ricerche.
- ⚠️ **Se cambia la chiave** (`BLIND_INDEX_KEY` o `ENCRYPTION_KEY`), tutte le impronte vanno ricalcolate rilanciando la migrazione con `MIGRATION_APPLY=1`.
- Indice (non unico) `association_email_hash` su `{ association_id, email_hash }`, creato dalla migrazione con `MIGRATION_INDEX=1`.

### Ciclo di vita: ASD archiviate e tessere chiuse (1.2.0)

Dal pannello non si cancella più nulla in modo definitivo. File: `server/utils/asd-lifecycle.ts`.

**ASD archiviata** (admin → scheda ASD → «Archivia»; `POST /api/admin/associations/{id}/archive`, `archived_at`):

| Chi | Effetto |
|---|---|
| Visitatori e soci | ASD, eventi, ricerca, manifest della PWA, attivazione con codice: **404**. Il socio torna visitatore. |
| Manager | API di gestione: **403** «Questa associazione è archiviata». |
| Admin | La vede nell'elenco (in grigio, con la data) e può gestirla o riattivarla («Riattiva», `POST …/restore`). |
| Task notturno | I suoi generatori non creano eventi. |

Nessun dato viene cancellato: eventi, soci, manager, file e coda email restano nel DB. La vecchia `DELETE /api/admin/associations/{id}` (che cancellava ASD, eventi, soci e manager lasciando orfani generatori e file) non esiste più.

**Tessera chiusa** (manager → pagina soci → «Chiudi tessera»; `POST /api/manager/{slug}/memberships/{id}/close`): la validità finisce ora (`expiry_date` = adesso, `closed_at`). Una tessera già scaduta non viene toccata. La tessera resta nell'elenco; per riaprirla si modifica la scadenza.

**Tessera scaduta o chiusa:** il server non riconosce più il socio (`getSessionMembership` richiede `expiry_date` futura): l'app lo riporta a visitatore, ma la sessione resta. Se il manager rinnova la tessera, al successivo avvio dell'app il socio viene riconosciuto di nuovo **senza reinserire il codice**.

> Aggiornamento periodico dell'elenco soci: `closeMembership(db, asd, id)` è la funzione da usare, nella futura procedura di importazione, per chiudere chi ha lasciato l'ASD.

### Cosa NON è ancora protetto

Da risolvere negli interventi successivi della 1.2.0 (vedi [changelog-1.2.0.md](changelog-1.2.0.md)):

- nessun punto aperto noto in questa sezione: vedi il [changelog](changelog-1.2.0.md) per gli interventi che restano.

## Protezione lato client

`app/middleware/02.auth.global.ts` controlla lo store (`userStore.auth`, letto dalla sessione):

- `/admin/**` senza sessione → `/login?redirect=<pagina>` (1.2.0; in 1.1.1 → `/<ultima ASD>/join` o `/`);
- `/<slug>/manager/**` senza sessione → `/<slug>/events`;
- `/<slug>/manager/**` con sessione ma senza quello slug in `managed_asds` e senza `is_admin` → pagina 403 «Permesso negato».

È solo una comodità per l'interfaccia: la protezione vera è quella del server.

### Risposte 401/403 delle API (1.2.0)

Il cookie può ancora dire «admin» o «manager» quando il server ha già tolto il permesso. Il plugin `app/plugins/api-auth-errors.client.ts` intercetta ogni `$fetch`/`useFetch` **nel browser** verso `/api/admin/**` e `/api/manager/**`. La decisione sta in `app/utils/api-auth-errors.ts`, testata.

| Risposta | Cosa succede |
|---|---|
| 401 (sessione non più valida, ad esempio utente cancellato) | Cancella la sessione (`DELETE /api/_auth/session`) e porta a `/login?redirect=<pagina>` dalle pagine admin, a `/<slug>/join` dalle pagine manager, altrimenti a `/login`. |
| 403 (sessione valida, permesso revocato) | Pagina di errore «Permesso negato» con il messaggio del server. La sessione resta. |

Altri errori e le API pubbliche (`/api/auth/login`, `verify-token`...) non vengono toccati. I dati del socio nel `localStorage` restano intatti.

Limiti noti:

- le chiamate fatte durante il rendering lato server (primo caricamento della pagina) non passano dal plugin: la pagina mostra il proprio errore;
- dopo un 403 il cookie dice ancora «admin»/«manager», quindi il menu e il pulsante «Riprendi navigazione» possono riportare alla stessa area, che risponderà di nuovo 403. Per chiudere del tutto l'accesso di un manager: «Disconnetti da tutti i dispositivi».

## Pagine

| Pagina | Chi | Note |
|---|---|---|
| `/` | tutti | Smista: admin → `/admin`, manager → dashboard, socio/visitatore → ultima ASD seguita. |
| `/login` | admin | Login con username e password, anche senza ASD (1.2.0). |
| `/admin`, `/admin/legal` | admin | Gestione ASD e manager; pubblicazione documenti legali (raggiungibile da «Documenti legali» nella barra laterale e in cima a `/admin`, 1.2.0). |
| `/admin/stato` | admin | Stato del server (1.2.0): configurazione, database, cron, coda email, notifiche, con le prove. Dalla barra laterale, «Stato del server». |
| `/<slug>` , `/<slug>/events`, `/<slug>/events/<id>` | tutti | Pagine pubbliche dell'ASD. |
| `/<slug>/installa` | tutti | Installazione dell'app dell'ASD, con istruzioni in base al dispositivo (1.2.1). Senza login; è il link da mettere sul sito dell'ASD. |
| `/<slug>/join` | soci, manager, admin | Attivazione con codice (6 o 9 caratteri) o credenziali; accettazione documenti legali. |
| `/<slug>/manager/...` | manager dell'ASD, admin | dashboard, events, generators, memberships, resources. |

**Rimosse nella 1.2.0** (`cleanup-legacy`): `/<slug>/auth`, `/<slug>/membership` (accesso socio con la sola email), `/<slug>/join-old`, `/<slug>/join copy`, `/<slug>/events/<id>.old`, e l'API `/api/asd/{slug}/membership`.
In produzione (1.1.1) esistono ancora fino al rilascio della 1.2.0.
