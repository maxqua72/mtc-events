# Changelog e stato degli interventi

Un paragrafo per ogni intervento chiuso: cosa cambia, impatto sugli utenti, **compatibilità con i dati di produzione**, come verificarlo.
Il piano completo e le priorità sono in `analisi-mtc-events.md` (sezioni 7 e 8).

## Stato

| # | Intervento | Branch | Stato |
|---|---|---|---|
| H | Autorizzazione lato server (hotfix) | `hotfix/1.1.1-auth` | ✅ in `main` (1.1.1) e in `release/1.2.0` |
| H2 | Versione 1.1.1 | `hotfix/1.1.1-version` | ✅ in `main` e in `release/1.2.0` |
| — | Login admin su `/login` | `feat/1.2.0-admin-login` | ✅ in `release/1.2.0` |
| 1 | Test automatici | `feat/1.2.0-test-setup` | ✅ in `release/1.2.0` |
| 2 | Pulizia del codice legacy | `feat/1.2.0-cleanup-legacy` | ✅ in `release/1.2.0` |
| 3 | auth-server (cron, 401 lato client) | `feat/1.2.0-auth-server` | ✅ in `release/1.2.0` |
| 4 | public-api (proiezioni) | `feat/1.2.0-public-api` | ✅ in `release/1.2.0` |
| 5 | rate-limit e token | — | da fare |
| 6 | log-hygiene | — | da fare |
| 7 | input-validation | — | da fare |
| 8 | public-base-url ed email | — | da fare |
| 9 | uploads e header di sicurezza | — | da fare |
| 10 | member-session | — | da fare |
| 11 | blind-index email | — | da fare |
| 12 | session-registry | — | da fare |
| 13 | rolling-fix | — | da fare |
| 14 | email-queue | — | da fare |
| 15 | asd-lifecycle | — | da fare |
| 16 | fcm-sw | — | da fare |
| 17 | tooling | — | da fare |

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

**Verifica:** `curl http://localhost:3000/api/asd/<slug>` e `/api/asd/<slug>/events`: nessun `association_id`, `created_at` o campo interno; le pagine `/<slug>/events` e `/<slug>/events/<id>` mostrano titolo, data, luogo, contatti e immagine come prima.
