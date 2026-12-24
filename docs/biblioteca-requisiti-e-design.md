# mtc-events — Biblioteca: analisi d'impatto, requisiti e design specification

*Data: 29/11/2026. Base esaminata: versione 1.2.0 (`package.json` 1.2.0, ora su `main`). Nessun file del progetto è stato modificato.*
*Revisione 2 (29/11/2026): recepite le decisioni dell'utente, riepilogate in §6.*

**Cosa ho letto.** `CLAUDE.md`, `package.json`, `nuxt.config.ts`, `docs/README.md`, `docs/accessi-e-autorizzazioni.md`, l'indice di `docs/changelog-1.2.0.md`; in `server/`: i tre middleware, `utils/auth.ts`, `member-session.ts`, `validation.ts`, `upload.ts`, `public-fields.ts`, `security-headers.ts`, `email-engine.ts`, `email-templates.ts`, `asd-lifecycle.ts`, `cron-runs.ts`, `permissions.ts`, `db.ts`; le API di risorse, asset, soci, `sync-status`, creazione manager, task `generators/rolling`; lato app: `AsdModal.vue`, `AppMobileNav.vue`, `ManagerTabs.vue`, i layout `manager` e `default`, `02.auth.global.ts`; `tests/helpers/fake-db.ts`.
**Cosa non ho letto.** Non ho letto riga per riga tutte le pagine Vue e `stores/user.js`, e non ho eseguito l'app né i test.

---

## 0. In sintesi

- **Il terreno è già preparato.** L'ASD ha già il flag `has_library` (schema zod, whitelist pubblica, toggle «Modulo Biblioteca & Prestiti» in `AsdModal.vue`, che lo spegne se si spengono i soci). Manca tutto il resto: dati, API, pagine.
- **La 1.2.0 fornisce quasi tutti i mattoni**: sessione del socio (`getSessionMembership`), autorizzazione manager riletta dal DB (`requireAsdManager`), validazione zod con whitelist, isolamento per `association_id`, upload sicuro su GridFS, coda email con quote, push FCM sulle tessere, task notturni registrati, rate limit, fake DB per i test.
- **Il punto delicato è il nuovo profilo.** Oggi chiunque abbia un documento in `managers` per un'ASD ha accesso a **tutto** `/api/manager/{slug}/**`: il campo `role: 'MANAGER'` viene scritto ma mai letto. Un profilo «Bibliotecario» richiede di introdurre i permessi per ruolo nel middleware, con una transizione che non tocchi i manager esistenti.
- **Catalogo gestito con un CSV «di andata e ritorno»** (decisione dell'utente): il bibliotecario carica un CSV (all'inizio con i soli ISBN), l'app aggiorna i libri su MongoDB e cerca sul web **solo i metadati mancanti** (Google Books, poi Open Library), senza mai sovrascrivere quelli scritti dal bibliotecario. Per aggiungere libri il bibliotecario scarica il CSV aggiornato, aggiunge le righe e lo ricarica. I dati non trovati si completano a mano, nel CSV o nell'app. Il database resta la fonte di verità; il CSV è il formato di scambio (§4.7).
- **Copertine nel database dell'app**, in un bucket GridFS dedicato (`library_covers`) con `association_id` su ogni file, servite da un'API che controlla l'ASD. Nessun servizio esterno a runtime, nessuna cache condivisa tra ASD.
- Prima di partire va fatto un **test su 20 ISBN reali** della biblioteca: la copertura degli editori scacchistici italiani è il vero rischio (vedi §5).

---

## 1. Impatto sul codice attuale

### 1.1 Cosa si riusa così com'è

| Mattone esistente | File | Uso nella biblioteca |
|---|---|---|
| Flag `has_library` (dipende da `has_members`) | `validation.ts`, `public-fields.ts`, `AsdModal.vue` | Abilita il modulo per ASD; tutte le API della biblioteca rispondono 404 se è spento. |
| Sessione del socio | `member-session.ts` (`getSessionMembership`) | Identifica chi prenota, recensisce, vede i propri prestiti. Tessera scaduta o chiusa → niente prenotazioni (già gestito: torna `null`). |
| Autorizzazione manager dal DB | `middleware/auth.ts`, `utils/auth.ts` | Base per i permessi della biblioteca (da estendere, §1.2). |
| `validateBody`, `toObjectId`, `asdIdFilter`, `getManagedAsd`, `definedOnly` | `validation.ts` | Tutti gli schemi nuovi (libro, copia, prestito, impostazioni, recensione). |
| Upload su GridFS con riconoscimento del tipo dal contenuto | `upload.ts`, `resources/index.post.ts`, `assets/[id].get.ts` | Copertine (caricate dal manager, fotografate o scaricate dalla fonte ISBN). |
| Coda email con priorità e quote | `email-engine.ts`, `email-templates.ts` (`escapeHtml`) | Avvisi di prenotazione pronta, scadenza, ritardo. |
| Push FCM sulle tessere | `fcm-tokens.ts`, `send-test-push.post.ts` | Avvisi push al socio (preferibili alle email per via della quota Resend). |
| Task Nitro registrati e pagina di stato | `tasks/`, `cron-runs.ts`, `admin/status/run-cron` | Nuovi task `library/reminders` e `library/enrich`. |
| Rate limit su Mongo | `rate-limit.ts` | Limiti su prenotazioni e ricerca ISBN. |
| `fake-db.ts` e convenzioni di test | `tests/` | Test della macchina a stati dei prestiti, dei permessi e del CSV. |
| Header di sicurezza, controllo `Origin` | `00.security.ts` | Coprono già le nuove API di scrittura. |

### 1.2 Cosa va modificato

| Area | File coinvolti | Modifica | Rischio |
|---|---|---|---|
| **Ruoli dei manager** | `middleware/auth.ts`, `utils/auth.ts`, `permissions.ts`, `types/auth.d.ts` | Leggere `managers.role` e introdurre `requireAsdPermission(event, slug, perm)`. Documento senza `role` = `MANAGER` (compatibilità). `/api/manager/{slug}/library/**` ammette `MANAGER` e `LIBRARIAN`; il resto di `/api/manager/**` solo `MANAGER` (e admin). | **Alto**: tocca l'autorizzazione di tutte le API manager. Servono test che provino che un manager di oggi non perde nulla. |
| Creazione dei manager (admin) | `admin/associations/[id]/managers/index.post.ts`, `details.get.ts` | Oggi l'upsert **scrive sempre** `role: 'MANAGER'`: se l'admin aggiunge come manager l'email di un bibliotecario, lo promuove. Va reso esplicito; `details.get` deve mostrare il ruolo. | Medio |
| **Nomina dei bibliotecari (manager)** | nuove API `/api/manager/{slug}/librarians/**`, nuova pagina, `email-templates.ts`, `send-invite` | Il manager crea, modifica, rimuove i bibliotecari della **sua** ASD, rigenera il codice, invia l'invito, li disconnette da tutti i dispositivi (oggi solo l'admin lo fa per i manager: `revoke-sessions.post.ts` va riusato come funzione). Il manager può creare **solo** `LIBRARIAN`, mai `MANAGER`, e non può toccare i manager. | Medio |
| Email d'invito | `email-templates.ts` (`buildManagerInviteEmail`) | Testo per il bibliotecario («sei stato nominato bibliotecario di …»). | Basso |
| **Contatto del socio** | `memberships` (schema, `MembershipModal.vue`, `memberships/index.post.ts`), CSV soci futuro | Per sollecitare a voce un libro non restituito il bibliotecario deve poter **telefonare** al socio, ma oggi la tessera ha solo l'email. Proposta: campo `phone` facoltativo, cifrato come cognome ed email. È un nuovo dato personale: va nell'informativa (§6, decisione aperta). | Medio |
| `verify-token` del manager | `asd/[slug]/verify-token.get.ts` | Mettere `role` in `managed_asds` della sessione (serve solo all'interfaccia; il server rilegge il DB). | Basso |
| Navigazione | `layouts/manager.vue`, `AppSidebar.vue`, `AppMobileNav.vue`, `layouts/default.vue`, `ManagerTabs.vue` | Voce «Biblioteca» per socio e manager quando `has_library`; per il bibliotecario solo la biblioteca (niente Soci/Eventi). `default.vue` deve passare anche `hasLibrary`. | Basso |
| Middleware client | `app/middleware/02.auth.global.ts` | Il bibliotecario che apre `/<slug>/manager/events` → pagina 403 o redirect a `/<slug>/manager/library`. | Basso |
| Smistamento della home | `app/pages/index.vue` | Bibliotecario → `/<slug>/manager/library`. | Basso |
| Upload | `upload.ts` | Riuso di `validateUploadedFile` per le copertine, ma con whitelist ridotta a PNG/JPG/WEBP (niente SVG né PDF) e limite proprio (es. 2 MB). Nessuna modifica alla pagina risorse: le copertine stanno in un bucket separato. | Basso |
| Task e pagina di stato | `cron-runs.ts` (`CRON_TASKS`), `validation.ts` (`runCronSchema`), `admin/stato.vue` | Registrare `library/reminders` e `library/enrich`. | Basso |
| Configurazione | `nuxt.config.ts` (`runtimeConfig`), `plugins/config-check.ts`, `system-status.ts` | `GOOGLE_BOOKS_API_KEY`, `LIBRARY_CONTACT_EMAIL` (User-Agent per Open Library). | Basso |
| Documenti legali | `public/legal/`, `admin/legal.vue` | **Nuova versione dell'informativa privacy**: lo storico dei prestiti e le recensioni sono nuovi trattamenti di dati personali. | Medio (non tecnico) |
| Documentazione | `docs/accessi-e-autorizzazioni.md`, `primo-avvio.md`, `README.md`, nuovo changelog | Nuovo ruolo, nuove API, variabili, indici, migrazione. | — |

### 1.3 Cosa è nuovo

- Collezioni: `library_books`, `library_copies`, `library_loans`, `library_movements`, `library_reviews`, `library_imports`, bucket GridFS `library_covers` (§4.2).
- Utility: `server/utils/library/` (`isbn.ts`, `metadata.ts`, `loans.ts`, `csv.ts`, `public-book.ts`).
- API: `/api/manager/{slug}/library/**` (gestione) e `/api/asd/{slug}/library/**` (socio).
- Pagine: `/<slug>/library` (catalogo socio), `/<slug>/library/<id>` (scheda), `/<slug>/library/my` (miei prestiti), `/<slug>/manager/library/**` (banco prestiti, catalogo, import, movimenti, impostazioni).
- Migrazione `scripts/migrations/002-library.mongosh.js`: indici delle nuove collezioni e `role: 'MANAGER'` esplicito sui manager che non l'hanno. Idempotente, in prova di default, come richiede `CLAUDE.md`.
- Test: `library-permissions`, `library-loans`, `library-csv`, `isbn`, `library-public-fields`.

### 1.4 Rilascio

La 1.2.0 è ora su `main`. La biblioteca andrà in una versione futura (decisione dell'utente): quando si parte, `release/<versione>` da `main` e branch `feat/<versione>-library-*`. Le regole di branch in `CLAUDE.md` citano ancora `release/1.2.0` e `feat/1.2.0-*` (e dicono che non ci sono test né lint, che invece ci sono): conviene aggiornarle prima di iniziare.

---

## 2. Attori e profili

| Attore | Come entra | Cosa fa nella biblioteca |
|---|---|---|
| **Socio** | Sessione socio (codice o QR, come oggi) con tessera attiva | Consulta il catalogo con copertine, vede la scheda, prenota, annulla la prenotazione, vede i propri prestiti e le scadenze, scrive una recensione. Non prende mai un libro da solo (scaffali chiusi a chiave) e non chiede proroghe dall'app. |
| **Bibliotecario** (nuovo, `managers.role = 'LIBRARIAN'`), uno o più per ASD | Codice a 9 caratteri, come un manager; **nominato dal manager** | Solo la biblioteca: catalogo e CSV, copertine, banco prestiti, registrazione delle cauzioni, proroghe, solleciti, movimenti, moderazione delle recensioni. |
| **Manager** | Come oggi | Tutto quello del bibliotecario; in più nomina i bibliotecari e fissa le regole (cauzione, durate, limiti). |
| **Admin** | Come oggi | Accende il modulo (`has_library`); può fare tutto ciò che fa il manager. |
| **Visitatore** | — | Nulla per ora. |

---

## 3. Requisiti

Priorità: **M** = indispensabile (MVP), **S** = importante, **C** = utile / extra.

### 3.1 Requisiti funzionali

**Attivazione e configurazione**

| ID | Requisito | Pr. |
|---|---|---|
| RF-A1 | Il modulo è attivo solo se l'ASD ha `has_library = true` (che richiede `has_members`). Con il modulo spento le API rispondono 404 e le voci di menu non compaiono. | M |
| RF-A2 | Il **manager** (non il bibliotecario) imposta le regole della biblioteca: **cauzione unica dell'ASD** (in euro), durata del prestito (N giorni, default 30), durata della proroga (default = N), numero massimo di proroghe (default 1), giorni per ritirare un libro prenotato (default 7), prestiti contemporanei per socio (default 2), avviso di scadenza al socio (giorni prima, default 3), recensioni attive sì/no. Il bibliotecario le vede ma non le cambia. Ogni modifica genera un movimento; i prestiti già aperti mantengono la cauzione con cui sono nati. | M |
| RF-A3 | Il **manager** nomina uno o più **bibliotecari** della sua ASD (email, nome, cognome), con codice di accesso inviato per email come per i manager; può rigenerare il codice, disconnetterli da tutti i dispositivi e rimuoverli. Anche l'admin può farlo. | M |

**Catalogo (gestione)**

| ID | Requisito | Pr. |
|---|---|---|
| RF-C1 | **CSV «di andata e ritorno»** come strumento principale del catalogo. Il bibliotecario carica un CSV nel formato documentato (§4.7): la prima volta può contenere solo gli ISBN. L'app mostra un'anteprima riga per riga (nuovo / aggiornato / invariato / in conflitto / errore) e applica le modifiche solo dopo la conferma. | M |
| RF-C2 | **Ricerca dei metadati mancanti**: dopo l'import, per ogni libro con ISBN e campi vuoti l'app cerca titolo, sottotitolo, autori, editore, anno, lingua, pagine, descrizione e copertina (Google Books, poi Open Library), in background. Riempie **solo i campi vuoti**: un valore scritto dal bibliotecario (nel CSV o nell'app) non viene mai sovrascritto. Ogni libro mostra l'esito: completo, parziale, non trovato. | M |
| RF-C3 | **Export CSV** del catalogo aggiornato, nello stesso formato dell'import, con in più colonne di sola lettura (copie disponibili, in prestito, esito della ricerca). Il bibliotecario lo riapre, aggiunge i nuovi libri o corregge, e lo ricarica. | M |
| RF-C4 | **Completamento a mano** nell'app: elenco «da completare» (libri non trovati o parziali), modifica di ogni campo, caricamento della copertina (file o foto). Utile anche per i libri senza ISBN. | M |
| RF-C5 | Gestione delle **copie**: ogni libro ha 1..n copie, ognuna con codice inventario (generato o dal CSV), stato fisico (buono, usurato, danneggiato), note. Dal CSV si possono **aggiungere** copie; ritirare una copia (smarrita, danneggiata, donata) si fa nell'app, perché può avere un prestito in corso. Le copie non si cancellano. | M |
| RF-C6 | Il CSV **non cancella mai**: una riga mancante nel file non toglie il libro. Per toglierlo dal catalogo visibile si mette `nascosto` nella colonna `stato` o si usa l'app. | M |
| RF-C7 | **Protezione dai CSV vecchi**: ogni riga esportata porta l'identificativo e la versione del libro. Se si ricarica una riga di un CSV scaricato prima di una modifica fatta nell'app, l'anteprima la segnala come conflitto e chiede quale valore tenere, invece di sovrascrivere in silenzio. | M |
| RF-C8 | Ricerca e filtri nel catalogo di gestione: testo (titolo, autore, ISBN, codice inventario), categoria, disponibilità, esito della ricerca metadati. | M |
| RF-C9 | Export separato dei movimenti in un intervallo di date. | M |
| RF-C10 | Le operazioni di catalogo (import/export CSV, completamento a mano, statistiche, movimenti) sono pensate **per il PC**; il banco prestiti funziona anche da telefono (§4.6). | M |
| RF-C11 | Un libro senza copie attive resta in catalogo come «non disponibile» o può essere nascosto. | S |

**Prenotazione (socio)**

| ID | Requisito | Pr. |
|---|---|---|
| RF-P1 | Il socio con tessera attiva vede il catalogo a griglia con copertina, titolo, autore, editore e un'indicazione di disponibilità (disponibile / tutte le copie in prestito). Ricerca e filtri come RF-C8. | M |
| RF-P2 | Selezionando un libro vede la scheda completa: descrizione, dati bibliografici, numero di copie disponibili, cauzione, durata del prestito, media delle stelle e recensioni. | M |
| RF-P3 | Il socio **prenota** un libro disponibile: una copia viene messa da parte per lui per K giorni (RF-A2). Il bibliotecario riceve un avviso. | M |
| RF-P4 | Se nessuna copia è disponibile, il socio può mettersi in **lista d'attesa**; al rientro di una copia il primo in lista riceve la prenotazione e un avviso. | S |
| RF-P5 | Il socio può annullare una propria prenotazione non ancora ritirata. | M |
| RF-P6 | Limiti: non si prenota se si è raggiunto il numero massimo di prestiti/prenotazioni, se si ha un prestito scaduto non restituito, se si ha già una prenotazione o un prestito dello stesso libro. Messaggio chiaro con il motivo. | M |
| RF-P7 | La prenotazione non ritirata entro K giorni scade da sola e la copia torna disponibile (o passa al primo della lista d'attesa). | M |
| RF-P8 | Pagina «I miei libri»: prenotazioni, prestiti in corso con scadenza, storico. | M |

**Banco prestiti (bibliotecario)**

| ID | Requisito | Pr. |
|---|---|---|
| RF-B1 | Vista «Da consegnare»: prenotazioni in attesa di ritiro, con socio, libro, copia riservata, scadenza della prenotazione. | M |
| RF-B2 | **Consegna** in pochi tocchi: si sceglie la prenotazione, si conferma la copia (anche leggendo il codice inventario), si spunta «cauzione ricevuta: € X» (l'importo è quello unico dell'ASD; modalità contanti/altro), si conferma. La scadenza viene calcolata (oggi + N). Gli scaffali sono chiusi: ogni libro esce solo da qui. Se il socio chiede un libro a voce al circolo, il bibliotecario crea per lui prenotazione e consegna in un solo passaggio (da confermare, §6). | M |
| RF-B3 | **Proroga** solo dal bibliotecario, su richiesta a voce del socio: +N giorni, fino al numero massimo; oltre il massimo serve una nota. Se c'è qualcuno in lista d'attesa per quel libro l'app lo segnala prima di confermare. Il socio vede la nuova scadenza nell'app. | M |
| RF-B9 | **Prestiti in ritardo e allerta**: un prestito oltre la scadenza appare tra i «scaduti». Il bibliotecario, dopo aver contattato il socio, registra il **sollecito** (data, esito, nota, data del prossimo controllo) e il prestito passa in stato di **allerta**; da lì può concedere la proroga, attendere la restituzione o dichiarare lo smarrimento. La scheda del prestito mostra la storia dei solleciti e i contatti del socio (telefono se presente, §6). | M |
| RF-B4 | **Restituzione**: si cerca il prestito (codice inventario, socio o libro), si indica lo stato della copia, si spunta «cauzione restituita» oppure «cauzione trattenuta» con motivo (danno, smarrimento). La copia torna disponibile o ritirata. | M |
| RF-B5 | **Smarrimento**: il prestito si chiude come «smarrito», la cauzione viene trattenuta, la copia ritirata. | S |
| RF-B6 | Vista «In prestito» con filtri: in scadenza, scaduti, per socio. Evidenza dei ritardi. | M |
| RF-B7 | Riepilogo cauzioni: totale attualmente detenuto (per quadrare la cassa), elenco dei prestiti con cauzione aperta. | M |
| RF-B8 | Correzione di un'operazione sbagliata (es. consegna registrata per errore) tramite un movimento di storno con nota, mai cancellando. | S |

**Movimenti e analisi**

| ID | Requisito | Pr. |
|---|---|---|
| RF-M1 | Ogni operazione genera un **movimento** immutabile: chi, quando, cosa, su quale libro/copia/prestito, con importi di cauzione. | M |
| RF-M2 | Elenco dei movimenti filtrabile ed esportabile in CSV (RF-C9). | M |
| RF-M3 | Statistiche: libri più prestati, prestiti per mese, durata media, tasso di ritardo, copie mai prestate, cauzioni detenute. | S |

**Avvisi**

| ID | Requisito | Pr. |
|---|---|---|
| RF-N1 | Al socio: prenotazione confermata / pronta da ritirare, prenotazione in scadenza, prestito in scadenza tra X giorni, prestito scaduto, proroga registrata, libro della lista d'attesa disponibile. Push se il socio ha un dispositivo registrato, altrimenti email (rispettando la quota). | S |
| RF-N2 | Ai bibliotecari: nuova prenotazione (push), prestiti scaduti e solleciti con «prossimo controllo» arrivato (push giornaliero solo se c'è qualcosa). | S |

**Recensioni (extra)**

| ID | Requisito | Pr. |
|---|---|---|
| RF-R1 | Il socio che ha avuto in prestito il libro può dare da 1 a 5 stelle e scrivere una recensione (max 2000 caratteri); una per libro, modificabile. | C |
| RF-R2 | Le recensioni sono visibili solo ai soci dell'ASD, con nome e iniziale del cognome. | C |
| RF-R3 | Il bibliotecario/manager può nascondere una recensione; il socio può cancellare la propria. | C |
| RF-R4 | Scheda e catalogo mostrano media e numero di valutazioni. | C |

### 3.2 Requisiti non funzionali

| ID | Requisito |
|---|---|
| RNF-1 Sicurezza | Rispettare le regole di `CLAUDE.md`: permessi riletti dal DB, filtro `association_id` su ogni query per ID, validazione zod con whitelist, niente `RegExp` senza escaping, niente operatori Mongo dal client, escaping HTML nelle email, niente dati personali nei log (`safeError`). |
| RNF-2 Identità | Il socio è identificato **solo** dalla sessione (`getSessionMembership`); mai `membership_id` o email dal client. |
| RNF-3 Concorrenza | Due soci che prenotano l'ultima copia nello stesso istante: uno solo la ottiene. Doppio clic su «Consegna»: un solo movimento. |
| RNF-4 Privacy | Storico prestiti e recensioni sono dati personali: informativa aggiornata, minimizzazione (i movimenti riferiscono `membership_id`, non nomi), conservazione limitata (es. pseudonimizzazione dei prestiti chiusi da più di 24 mesi, configurabile), export con nomi solo su richiesta esplicita. Copertine servite dal nostro dominio, senza far caricare al socio immagini da server terzi. |
| RNF-5 Usabilità | Banco prestiti utilizzabile dal telefono durante una serata al circolo: consegna e restituzione in ≤ 3 tocchi dopo aver trovato il prestito. Catalogo socio leggibile su mobile, copertine caricate in modo progressivo. |
| RNF-6 Prestazioni | Catalogo fino a ~5.000 copie per ASD con paginazione lato server; immagini delle copertine ridimensionate (≤ 600 px lato lungo, WebP). |
| RNF-7 Resilienza | Se la fonte ISBN non risponde l'inserimento manuale funziona comunque; l'app non dipende da servizi terzi per mostrare il catalogo. |
| RNF-8 Compatibilità | Nessun manager esistente perde accessi; nessuna sessione viene invalidata; i dati esistenti non vengono toccati se non dalla migrazione 002 (idempotente, `--dry-run`). |
| RNF-9 Testabilità | Macchina a stati dei prestiti, permessi per ruolo, parser CSV e controllo ISBN coperti da test con `fake-db`. |
| RNF-11 Isolamento | Tutti i dati della biblioteca (libri, copie, prestiti, movimenti, recensioni, **copertine**) stanno nel database dell'app e portano `association_id`; ogni lettura filtra per ASD. Nessuna cache o collezione condivisa tra ASD. Per eliminare o esportare i dati di un'ASD basta filtrare per `association_id` in ciascuna collezione `library_*`. |
| RNF-10 Cauzione | L'app **registra** le cauzioni, non incassa pagamenti. Gli importi si salvano in centesimi (interi). Il trattamento contabile della cauzione per l'ASD va verificato con il commercialista: l'app fornisce solo il registro. |

---

## 4. Design specification

### 4.1 Architettura

```
Socio (PWA)                    Bibliotecario / Manager
   │  /<slug>/library/**          │  /<slug>/manager/library/**
   ▼                              ▼
/api/asd/{slug}/library/**     /api/manager/{slug}/library/**
   │ requireLibraryMember         │ middleware auth.ts → requireAsdPermission('library')
   └──────────────┬───────────────┘
                  ▼
     server/utils/library/
       loans.ts      (macchina a stati, operazioni atomiche, movimenti)
       metadata.ts   (ISBN → cache → Google Books → Open Library)
       isbn.ts       (normalizzazione e checksum)
       csv.ts        (parse/serialize, anti CSV-injection)
       public-book.ts (whitelist dei campi per socio e visitatore)
                  ▼
  MongoDB: library_books · library_copies · library_loans
           library_movements · library_reviews
           library_imports
  GridFS:  library_covers (bucket dedicato, metadata.association_id)
                  ▲
  Task Nitro: library/reminders (notturno) · library/enrich (coda ISBN)
```

### 4.2 Modello dati

Tutte le collezioni hanno `association_id` (ObjectId) e date in UTC.

**`associations.library`** (sotto-documento, modificabile dal manager tramite API dedicata, non dall'`asdUpdateSchema` dell'admin)

```js
library: {
  deposit_cents: 2000,             // cauzione unica dell'ASD
  loan_days: 30, extension_days: 30, max_extensions: 1,
  hold_days: 7, max_active_per_member: 2,
  reminder_days_before: 3, reviews_enabled: true,
  retention_months: 24,
  updated_at, updated_by
}
```

Solo il manager (e l'admin) la modifica. Ogni prestito copia l'importo della cauzione al momento della consegna, così un cambio della cauzione non altera i prestiti aperti.

**`library_books`** (il titolo/edizione)

```js
{
  _id, association_id,
  isbn13: '9788812345678' | null, isbn10: '881234567X' | null,
  title, subtitle, authors: ['...'], publisher, year: 2019, language: 'it',
  pages, description, category: 'openings', level: 'intermediate', tags: [],
  cover_file_id: ObjectId | null,  // file nel bucket GridFS library_covers
  // Provenienza di ogni campo: chi l'ha scritto decide se la ricerca automatica può riempirlo.
  // 'staff' (CSV o app) non viene mai sovrascritto; 'google_books'/'open_library' sì, solo se si rilancia la ricerca.
  field_sources: { title: 'staff', publisher: 'google_books', description: 'open_library', cover: 'staff', ... },
  copies_total: 2, copies_available: 1,   // denormalizzati, aggiornati dalle operazioni
  rating_sum: 0, rating_count: 0,  // denormalizzati per media stelle
  status: 'active' | 'hidden',
  enrich_status: null | 'pending' | 'complete' | 'partial' | 'not_found' | 'error',
  enrich_attempted_at,
  version: 7,                      // +1 a ogni modifica: serve a riconoscere i CSV vecchi (RF-C7)
  search_text,                     // titolo+autori+editore normalizzati (minuscolo, senza accenti) per la ricerca
  created_at, updated_at, created_by
}
```

**`library_copies`** (l'oggetto fisico)

```js
{
  _id, association_id, book_id,
  inventory_code: 'BIB-0042',      // unico per ASD
  condition: 'good' | 'worn' | 'damaged',
  status: 'available' | 'reserved' | 'on_loan' | 'withdrawn',
  current_loan_id: ObjectId | null,
  withdrawn_reason: null | 'lost' | 'damaged' | 'donated' | 'other',
  notes, created_at, updated_at
}
```

**`library_loans`** (un documento per tutto il ciclo: prenotazione → prestito → chiusura)

```js
{
  _id, association_id, book_id, copy_id: ObjectId | null, membership_id,
  status: 'waiting' | 'reserved' | 'active' | 'alert' | 'returned' | 'lost' | 'cancelled' | 'expired',
  requested_at, hold_until,              // scadenza della prenotazione
  handed_at, handed_by, due_date,
  extensions: [{ at, by, from, to, note }],          // solo dal bibliotecario
  follow_ups: [{ at, by, channel: 'phone'|'in_person'|'email'|'other',
                 outcome: 'no_answer'|'will_return'|'asked_extension'|'lost'|'other',
                 note, next_check }],                // solleciti (RF-B9)
  next_check,                                        // ultimo next_check, indicizzato
  returned_at, returned_by, condition_out, condition_in,
  deposit: {
    amount_cents, received_at, received_by, method: 'cash' | 'other',
    settled_at, settled_by, outcome: null | 'returned' | 'retained', retained_reason
  },
  reminders_sent: { due_soon: Date|null, overdue: Date|null, hold_expiring: Date|null },
  notes, created_at, updated_at
}
```

**`library_movements`** (registro immutabile, solo `insertOne`)

```js
{
  _id, association_id, at,
  type: 'book_created' | 'book_updated' | 'copy_added' | 'copy_withdrawn'
      | 'reserved' | 'waitlisted' | 'reservation_cancelled' | 'reservation_expired'
      | 'handed_out' | 'extended' | 'returned' | 'lost'
      | 'deposit_received' | 'deposit_returned' | 'deposit_retained'
      | 'follow_up' | 'contact_viewed' | 'settings_changed'
      | 'librarian_added' | 'librarian_removed'
      | 'import' | 'enrich' | 'correction',
  book_id, copy_id, loan_id, membership_id,      // riferimenti, niente nomi
  actor: { kind: 'member' | 'staff' | 'system', id },
  amount_cents, data: { /* dettagli minimi: da→a, motivo, righe importate... */ }
}
```

**`library_reviews`**

```js
{ _id, association_id, book_id, membership_id, rating: 1..5, text, status: 'published' | 'hidden',
  hidden_by, created_at, updated_at }
```

**`library_imports`** (anteprima di un CSV caricato, in attesa di conferma)

```js
{ _id, association_id, uploaded_by, uploaded_at, filename, rows: [{ line, action, book_id, changes, conflicts, errors }],
  summary: { new, updated, unchanged, conflicts, errors }, status: 'preview' | 'applied' | 'discarded',
  applied_at, expires_at }   // TTL: le anteprime non confermate spariscono dopo 1 giorno; quelle applicate restano come storico
```

**Copertine: bucket GridFS `library_covers`**

Le copertine stanno **nel database dell'app**, come gli altri file, ma in un bucket separato da `resources`:

```js
// library_covers.files
{ _id, filename: '9788812345678.webp', length, uploadDate,
  metadata: { association_id, book_id, contentType: 'image/webp', source: 'staff' | 'google_books' | 'open_library', width, height } }
```

- **Isolamento tra ASD**: ogni file ha `association_id`; l'API che lo serve (`GET /api/asd/{slug}/library/covers/{id}`) lo cerca con `{ _id, 'metadata.association_id': asd._id }`, quindi una copertina di un'altra ASD dà 404 anche conoscendone l'ID (a differenza di `/api/assets/{id}`, che oggi serve qualunque file a chi ne conosce l'ID).
- **Separazione dall'archivio risorse**: la pagina risorse del manager non vede le copertine, e cancellare o esportare la biblioteca di un'ASD non tocca le altre risorse.
- **Perché GridFS e non un campo binario nel documento del libro**: il catalogo legge decine di libri per pagina; con l'immagine dentro il documento ogni query dovrebbe escluderla esplicitamente, e il browser non potrebbe tenerla in cache separatamente. Una copertina ridimensionata pesa 30–100 KB: anche una collezione semplice `{ _id, association_id, book_id, data: BinData }` andrebbe bene, ma GridFS è già in uso, con lo stesso codice di upload e di streaming.
- **Formato**: alla ricerca automatica l'immagine viene scaricata una volta, controllata dai byte (PNG/JPG/WEBP, mai SVG), e salvata; non c'è più nessun collegamento a siti esterni. Dimensione massima 2 MB in ingresso; il client ridimensiona le foto prima dell'upload (lato lungo ≤ 1000 px).
- **Cache HTTP**: `Cache-Control: private, max-age=86400`, perché il catalogo non è pubblico. Sostituire la copertina crea un nuovo file (nuovo ID) e cancella il vecchio.

Niente cache condivisa dei metadati ISBN: i dati trovati vengono scritti direttamente nel libro dell'ASD, che con il CSV di andata e ritorno è già la «cache».

**Indici** (creati dalla migrazione 002 con `MIGRATION_INDEX=1`, come la 001)

| Collezione | Indice | Note |
|---|---|---|
| `library_books` | `{ association_id, isbn13 }` unico **parziale** (`isbn13` stringa) | Un ISBN una sola volta per ASD; libri senza ISBN ammessi |
| `library_books` | `{ association_id, status, category }`, `{ association_id, search_text }` | Catalogo e ricerca |
| `library_copies` | `{ association_id, inventory_code }` unico; `{ book_id, status }` | |
| `library_loans` | `{ association_id, status, due_date }`; `{ membership_id, status }`; `{ book_id, status, requested_at }` | Banco, «miei libri», lista d'attesa |
| `library_loans` | `{ membership_id, book_id }` unico **parziale** su `status ∈ {waiting, reserved, active}` | Niente doppia prenotazione dello stesso libro (RF-P6), anche con richieste concorrenti |
| `library_movements` | `{ association_id, at: -1 }`, `{ loan_id }` | |
| `library_loans` | `{ association_id, status, next_check }` | Allerta e solleciti da ricontrollare |
| `library_books` | `{ association_id, enrich_status }` | Coda della ricerca e lista «da completare» |
| `library_reviews` | `{ book_id, membership_id }` unico | |
| `library_imports` | TTL su `expires_at` | Solo le anteprime non confermate |
| `library_covers.files` | `{ 'metadata.association_id', 'metadata.book_id' }` | |

### 4.3 Macchina a stati del prestito

```
               prenota (copia libera)            consegna               restituisce
  [nuovo] ─────────────────────────► reserved ───────────────► active ───────────────► returned
     │                                 │  │                     │  ▲                     ▲
     │ prenota (nessuna copia)         │  │ annulla             │  │ proroga (bibliot.)  │ restituisce
     ▼                                 │  ▼                     │  │                     │
  waiting ── copia rientrata ──────────┘ cancelled   sollecito  ▼  │                     │
     │                                   ▲          ────────► alert ─────────────────────┘
     └── annulla ─────────────────────────┘                     │
                                                               └── smarrito ─────────► lost
  reserved ── hold_until superato (task) ──► expired
```

«Scaduto» non è uno stato salvato: è `active` (o `alert`) con `due_date` passata, calcolato nelle query. `alert` indica che il bibliotecario ha già contattato il socio e sta seguendo il prestito; la proroga riporta il prestito ad `active` con la nuova scadenza.

Regole di ogni transizione (in `utils/library/loans.ts`, ognuna scrive anche il movimento):

| Transizione | Chi | Controlli | Effetto atomico |
|---|---|---|---|
| prenota | socio | tessera attiva; modulo attivo; limiti RF-P6 | `findOneAndUpdate` su `library_copies { book_id, status:'available' } → reserved`; se ok inserisce il prestito `reserved` con `hold_until = oggi + hold_days`, altrimenti `waiting`. `copies_available -1`. |
| annulla | socio (proprio) / staff | stato `waiting` o `reserved` | copia → `available` (o al primo in attesa) |
| consegna | bibliotecario | stato `reserved` (o richiesta a voce: prenotazione + consegna nello stesso passaggio); copia `reserved` per quel prestito | copia → `on_loan`; `due_date = oggi + loan_days`; cauzione con l'importo dell'ASD in quel momento; filtro sullo stato atteso → il doppio clic non fa nulla |
| sollecito | bibliotecario | `active` o `alert` | aggiunge a `follow_ups`; stato → `alert`; `next_check` aggiornato |
| proroga | bibliotecario | `active` o `alert`; `extensions.length < max` (oltre: nota obbligatoria); avviso se c'è un `waiting` | `due_date = max(due_date, oggi) + extension_days`; stato → `active` |
| restituisce | bibliotecario | `active` o `alert` | copia → `available` (o `withdrawn` se danneggiata); cauzione `returned`/`retained`; promozione del primo `waiting` |
| smarrito | bibliotecario | `active` o `alert` | copia → `withdrawn(lost)`; cauzione `retained` |
| scade | task | `reserved` e `hold_until < now` | copia → `available` o al primo in attesa |

**Atomicità.** La produzione è un'**istanza singola** di MongoDB, dove le transazioni multi-documento non sono disponibili (richiedono un replica set). Il design non le usa: ogni passo è un `findOneAndUpdate` condizionato sullo stato atteso, nell'ordine copia → prestito → contatori → movimento, con compensazione se il secondo passo fallisce. I contatori denormalizzati (`copies_available`) si possono ricalcolare con una funzione di riallineamento lanciata dal task notturno.

### 4.4 Autorizzazione e nuovo profilo

```ts
// server/utils/permissions.ts (sostituisce ROLES_CONFIG, oggi non usato)
export const ROLE_PERMISSIONS = {
  MANAGER:   ['events', 'generators', 'memberships', 'resources', 'push', 'stats', 'library'],
  LIBRARIAN: ['library']
} as const

// server/utils/auth.ts
export const getAsdRole = async (user, asd) => /* admin → 'ADMIN'; managers.role ?? 'MANAGER'; legacy managed_asds → 'MANAGER' */
export const requireAsdPermission = async (event, slug, perm) => /* requireAsdManager + controllo ROLE_PERMISSIONS */
```

Permessi più fini dentro la biblioteca:

| Permesso | MANAGER | LIBRARIAN |
|---|---|---|
| `library` (catalogo, CSV, copertine, banco, solleciti, proroghe, movimenti, recensioni) | sì | sì |
| `library_settings` (cauzione, durate, limiti) | sì | sola lettura |
| `librarians` (nominare, modificare, rimuovere, disconnettere i bibliotecari) | sì | no |

`middleware/auth.ts`: per `/api/manager/{slug}/library/**` → permesso `library` (le API delle impostazioni in scrittura e dei bibliotecari controllano anche il permesso specifico); per ogni altro `/api/manager/{slug}/**` → ruolo `MANAGER` (un documento senza `role` vale `MANAGER`). Un bibliotecario che chiama `/api/manager/{slug}/memberships` riceve 403. L'ASD archiviata resta 403 per tutti tranne l'admin, come oggi.

**Nomina dei bibliotecari da parte del manager.** Riusa la logica di `admin/associations/[id]/managers/*` spostandola in una funzione comune (`server/utils/staff.ts`): trova o crea l'utente per email, crea il documento `managers` con `role: 'LIBRARIAN'`, genera il codice con `generateUniqueManagerToken`, mette in coda l'invito. Vincoli: il manager non può creare un `MANAGER`, né cambiare ruolo o rimuovere un manager; se l'email è già manager di quell'ASD la richiesta dà 409 (non lo declassa). Rimuovere un bibliotecario cancella il documento `managers` e revoca le sue sessioni per quell'ASD: l'accesso cade subito perché i ruoli sono riletti dal DB.

Il bibliotecario **non** vede l'elenco completo dei soci. Gli servono due cose sole, con API dedicate:
- per la richiesta a voce al banco: `GET /library/members?q=` con `_id`, nome, iniziale del cognome, codice tessera, stato della tessera; ricerca per codice tessera o nome (il cognome è cifrato, quindi non ricercabile; l'email intera sì, tramite blind index);
- per il sollecito: nella scheda di un prestito **in corso**, nome e cognome completi, telefono (se presente) ed email in chiaro del socio che ha il libro. Ogni apertura dei contatti scrive un movimento `contact_viewed` (chi, quando, quale prestito), così l'accesso ai dati personali resta tracciato.

Socio: helper `requireLibraryMember(event)` = ASD attiva + `has_library` + `getSessionMembership` non nullo, altrimenti 403 «Accedi con il tuo codice socio per usare la biblioteca».

### 4.5 API

**Socio** — `/api/asd/{slug}/library/…` (sessione socio)

| Metodo e percorso | Cosa fa |
|---|---|
| `GET books?q=&category=&available=&page=` | Catalogo paginato, campi per il socio + `copies_available`, media stelle |
| `GET books/{id}` | Scheda con descrizione, regole (durata, cauzione dell'ASD), mie eventuali prenotazioni |
| `GET covers/{fileId}` | Copertina, solo se appartiene all'ASD dello slug (§4.2) |
| `GET books/{id}/reviews?page=` | Recensioni pubblicate (nome + iniziale) |
| `POST books/{id}/reservations` | Prenota o mette in lista d'attesa; rate limit per tessera |
| `DELETE reservations/{loanId}` | Annulla (solo proprie, stato `waiting`/`reserved`) |
| `GET my` | Prenotazioni, prestiti attivi con scadenza, storico |
| `PUT books/{id}/review`, `DELETE books/{id}/review` | Recensione propria (solo se ha avuto il libro in prestito) |

Niente API di proroga per il socio: la proroga si chiede a voce.

**Gestione** — `/api/manager/{slug}/library/…`

| Metodo e percorso | Permesso | Cosa fa |
|---|---|---|
| `GET settings` · `PUT settings` | `library` · `library_settings` | Regole della biblioteca, compresa la cauzione unica |
| `GET/POST/PATCH/DELETE librarians[/{id}]`, `POST librarians/{id}/send-invite`, `/regenerate-token`, `/revoke-sessions` | `librarians` | Bibliotecari dell'ASD |
| `GET books?q=&enrich=`, `POST books`, `GET/PATCH books/{id}` | `library` | Catalogo di gestione e lista «da completare» |
| `POST books/{id}/cover` (multipart) · `DELETE books/{id}/cover` | `library` | Copertina caricata a mano |
| `POST books/{id}/enrich` | `library` | Rilancia la ricerca dei metadati per quel libro (solo campi vuoti, salvo scelta esplicita) |
| `POST books/{id}/copies`, `PATCH copies/{id}`, `POST copies/{id}/withdraw` | `library` | Copie |
| `POST import` (multipart CSV) → anteprima · `POST import/{id}/apply` (con le scelte sui conflitti) · `DELETE import/{id}` | `library` | CSV in due passi (§4.7) |
| `GET export/catalog.csv` · `GET export/movements.csv?from=&to=` | `library` | Export |
| `GET loans?status=&overdue=&check_due=&q=` | `library` | Banco prestiti |
| `POST loans` | `library` | Richiesta a voce: prenotazione + consegna in un passo (`membership_id`, `copy_id`) |
| `POST loans/{id}/handout` · `/follow-up` · `/extend` · `/return` · `/lost` · `/cancel` | `library` | Transizioni (§4.3) |
| `GET loans/{id}/contact` | `library` | Contatti del socio per il sollecito, solo per prestiti in corso; tracciato |
| `GET deposits` | `library` | Cauzioni detenute e totale |
| `GET movements?type=&from=&to=` | `library` | Registro |
| `GET members?q=` | `library` | Ricerca socio ridotta (§4.4) |
| `PATCH reviews/{id}` | `library` | Nascondi / ripubblica |
| `GET stats` | `library` | Statistiche (aggregazioni, non caricamento in memoria) |

Ogni body passa da uno schema zod in `validation.ts` (`libraryBookSchema`, `libraryCopySchema`, `librarySettingsSchema`, `librarianSchema`, `handoutSchema`, `followUpSchema`, `extendSchema`, `returnSchema`, `reviewSchema`…). Importi: interi in centesimi, 0–100.000. ISBN: normalizzato e con checksum valido, altrimenti 400.

### 4.6 Interfaccia

**Socio** (`/<slug>/library`, voce «Biblioteca» nella barra in basso e nella sidebar quando `has_library` e il socio è riconosciuto)
- Griglia di copertine (2 colonne su mobile, 4–6 su desktop) con titolo, autore, editore, badge «Disponibile» / «In prestito», stelle.
- Barra di ricerca e chip di categoria e livello.
- Scheda libro: copertina grande, dati bibliografici, descrizione, «Prenota» (o «Mettiti in lista»), condizioni («Prestito di 30 giorni. Cauzione € 20 da versare al ritiro, restituita alla riconsegna. Per una proroga parla con il bibliotecario»), recensioni.
- «I miei libri»: card con la scadenza (in evidenza se vicina o passata), «Annulla prenotazione».
- Il visitatore che apre la pagina vede l'invito «Sei socio? Inserisci il codice» (come già fa la voce «Sei Socio?»).

**Bibliotecario** (`/<slug>/manager/library`, schede in stile `ManagerTabs`). Due gruppi, secondo dove si usano:

| Da telefono e da PC | Pensate per il PC |
|---|---|
| **Banco**: Da consegnare · In prestito (scaduti e in allerta in alto, con «prossimo controllo») · Rientri recenti; campo «Codice copia / socio / titolo» che accetta il lettore di codici a barre | **Catalogo e CSV**: export, import con anteprima a tabella e scelta sui conflitti, lista «da completare», modifica dei campi, copertine |
| Finestre di consegna (cauzione € X già spuntata, scadenza calcolata), restituzione (cauzione restituita / trattenuta), **sollecito** (esito, nota, prossimo controllo, pulsante «Chiama» con `tel:`), proroga | **Movimenti**, **Cauzioni**, **Statistiche** con export |
| Ricerca rapida di un libro per vedere chi lo ha | **Impostazioni** (solo manager) e **Bibliotecari** (solo manager) |

Per le pagine «da PC» non serve bloccare il telefono: non compaiono nella barra in basso del mobile, sono raggiungibili dalla sidebar, e sotto una certa larghezza mostrano un avviso «Questa sezione è pensata per lo schermo di un computer». Le tabelle di anteprima del CSV e del catalogo usano lo spazio del desktop (molte colonne, ordinamento, filtri).

**Admin**: nel `ManagerModal` un selettore «Ruolo: Manager / Bibliotecario». Nel `AsdModal` il toggle esiste già.

**Copertine**: se il bibliotecario fotografa o carica una copertina, il client la ridimensiona (canvas, lato lungo ≤ 1000 px, WebP) prima dell'upload. Il server la salva nel bucket `library_covers` con `association_id` e `book_id`. Libro senza copertina: segnaposto generato (colore dalla categoria + iniziali del titolo).

### 4.7 CSV «di andata e ritorno»

**Principio.** Il database è la fonte di verità; il CSV è il modo comodo, da PC, per lavorare su molti libri alla volta. Il ciclo:

```
1. primo caricamento      isbn;codice_inventario          → l'app crea i libri, mette in coda la ricerca
2. ricerca automatica     riempie solo i campi vuoti      → esito per libro: completo / parziale / non trovato
3. completamento a mano   nell'app o nel CSV               → i valori del bibliotecario sono «suoi» e non verranno più toccati
4. nuovi libri            scarica il CSV aggiornato, aggiunge righe (anche solo l'ISBN), lo ricarica → di nuovo 2
```

**Colonne** (una riga per libro; separatore `;`, riconosciuto anche `,`; UTF-8 con BOM per Excel; massimo 2.000 righe e 2 MB)

| Colonna | Import | Note |
|---|---|---|
| `id` | lettura | Vuoto per i libri nuovi; nelle righe esportate identifica il libro. Non va modificato |
| `versione` | lettura | Numero di versione del libro al momento dell'export: serve a riconoscere un CSV vecchio |
| `isbn` | sì | Esportato come `978-8812345678` (con un trattino) perché Excel non lo trasformi in un numero in notazione scientifica perdendo cifre; all'import si tolgono trattini e spazi, si verifica il checksum, l'ISBN-10 diventa ISBN-13 |
| `titolo` | sì | Obbligatorio solo se manca l'ISBN |
| `sottotitolo`, `autori` (separati da `|`), `editore`, `anno`, `lingua`, `pagine`, `descrizione` | sì | Vuoto = «da cercare»; scritto = valore del bibliotecario |
| `categoria`, `livello` | sì | Valori dell'elenco; un valore sconosciuto → avviso e «altro» |
| `codici_inventario` | aggiunta | Codici delle copie separati da `|`. Un codice nuovo crea una copia; un codice che manca **non** ritira la copia (si fa nell'app). Vuoto per un libro nuovo = 1 copia con codice generato |
| `stato` | sì | `attivo` o `nascosto` |
| `copertina` | lettura | `sì`/`no`: la copertina si gestisce nell'app |
| `copie_disponibili`, `in_prestito`, `ricerca` (esito), `campi_mancanti` | lettura | Informative; ignorate all'import |

**Regole dell'import**

| Caso | Cosa fa l'anteprima |
|---|---|
| Riga senza `id`, ISBN nuovo per l'ASD | Nuovo libro; ricerca in coda se mancano campi |
| Riga senza `id`, ISBN già presente | Abbinata al libro esistente (così un elenco di ISBN può essere ricaricato più volte senza duplicati) |
| Riga con `id` e `versione` uguale a quella nel DB | Applica i campi cambiati; i campi scritti diventano «del bibliotecario» |
| Riga con `id` e `versione` più vecchia, campo cambiato sia nel CSV sia nell'app | **Conflitto**: l'anteprima mostra i due valori e il bibliotecario sceglie (default: tiene quello nel DB) |
| Cella svuotata dove il DB ha un valore | Nessuna modifica (avviso «per cancellare un campo usa l'app»): evita perdite di dati per una colonna cancellata in Excel |
| Riga con `id` di un'altra ASD o inesistente | Errore |
| Libro presente nel DB ma assente dal CSV | Nessuna modifica (il CSV non cancella) |
| ISBN con checksum errato, valori non ammessi | Errore sulla riga; le altre righe si possono applicare |

L'anteprima resta salvata (`library_imports`) finché il bibliotecario non la applica o la scarta; applicata, resta come storico e genera un movimento `import` con il riepilogo. Applicando, ogni libro viene aggiornato con la condizione `version` uguale a quella vista in anteprima: se nel frattempo qualcuno lo ha modificato, quella riga torna in conflitto invece di sovrascrivere.

**Sicurezza del CSV.** In export ogni cella che inizia con `=`, `+`, `-`, `@`, tab o CR viene preceduta da `'` (protezione da formula injection in Excel); in import l'apostrofo iniziale viene tolto. Il trattino dell'ISBN non inizia la cella, quindi non è toccato. Nessuna libreria nuova è indispensabile: un parser RFC 4180 di ~80 righe è sufficiente e testabile; in alternativa `papaparse`.

**Excel.** Va documentato in una pagina d'aiuto: aprire il CSV con doppio clic funziona (BOM e `;`), salvare con «CSV UTF-8 (delimitato da separatore)». LibreOffice chiede il separatore all'apertura: scegliere `;` e la colonna `isbn` come testo.

**Export separati**: movimenti in un intervallo di date; prestiti in corso con le scadenze (senza contatti dei soci).

### 4.8 Avvisi e task

Task `library/reminders` (notturno, registrato in `CRON_TASKS` e lanciabile dalla pagina di stato):
1. prenotazioni scadute → `expired` e passaggio al primo in attesa;
2. prestiti in scadenza tra `reminder_days_before` giorni → avviso (una volta, `reminders_sent.due_soon`);
3. prestiti scaduti → avviso al socio (una volta, poi ogni 7 giorni finché non è in allerta) e push ai bibliotecari con i prestiti scaduti e i solleciti con «prossimo controllo» arrivato;
4. riallineamento di `copies_available` e `rating_*`;
5. pseudonimizzazione dei prestiti chiusi da oltre `retention_months` (`membership_id` → `null`, i movimenti restano per le statistiche).

Canale: push FCM se la tessera ha token, altrimenti email in coda con **priorità bassa** (la quota è condivisa con gli inviti, default 90 al giorno). Template nuovi in `email-templates.ts` con `escapeHtml` e link da `PUBLIC_BASE_URL`.

Task `library/enrich`: prende i libri con `enrich_status = 'pending'` (dall'import o da «rilancia ricerca»), 1 al secondo, al massimo ~300 per esecuzione; parte al termine dell'import e poi dal cron finché la coda non si svuota. Riempie solo i campi senza valore e con `field_sources` diverso da `staff`; scarica la copertina solo se il libro non ne ha una. La pagina del catalogo mostra l'avanzamento («ricerca in corso: 120 di 480»).

### 4.9 Test

| File | Cosa verifica |
|---|---|
| `library-permissions.test.ts` | Manager senza `role` = accesso completo come oggi; bibliotecario: 200 su `/library/**`, 403 su `/memberships`, `/events`, impostazioni in scrittura e bibliotecari; il manager non può creare un `MANAGER` né declassare un manager; copertina di un'altra ASD = 404; ASD archiviata; modulo spento = 404 |
| `library-loans.test.ts` | Ogni transizione e i suoi rifiuti; l'ultima copia prenotata da due soci → uno solo; doppia consegna → un solo movimento; promozione della lista d'attesa; scadenza della prenotazione |
| `library-csv.test.ts` | Separatori, virgolette, BOM, righe con errori, protezione formula injection, ISBN con trattino, round-trip export → import senza modifiche = nessun cambiamento, conflitti da CSV vecchio, celle svuotate ignorate |
| `isbn.test.ts` | Checksum ISBN-10/13, conversione 10 → 13, input sporchi |
| `library-metadata.test.ts` | Mappatura delle risposte di Google Books e Open Library (fixture JSON), fallback, campi del bibliotecario mai sovrascritti |
| `library-public-fields.test.ts` | Il socio non riceve campi interni né `membership_id` altrui nelle recensioni |

---

## 5. Metadati da ISBN

### 5.1 Le fonti

| Fonte | Accesso | Limiti | Pro | Contro |
|---|---|---|---|---|
| **Google Books API** (`GET https://www.googleapis.com/books/v1/volumes?q=isbn:<ISBN>&key=…`) | Gratuita con chiave API di un progetto Google Cloud (l'ASD ne ha già uno per Firebase) | Quota giornaliera per progetto, storicamente intorno a 1.000 richieste/giorno; si vede e si può chiedere di aumentarla dalla console | Buona copertura, descrizione spesso presente, campo `language`, miniature | Copertine piccole e a volte con bordo; descrizioni a volte in inglese; segnalazioni di 429 «quota exceeded» anche con uso basso |
| **Open Library** (`/isbn/{isbn}.json`, `/search.json`, Covers API) | Gratuita, senza chiave | 1 richiesta/s anonima, 3/s se si manda un `User-Agent` con nome dell'app e contatto. Covers per ISBN: 100 richieste per IP ogni 5 minuti (oltre → 403). Chiedono di non scaricare metadati in massa, di mettere in cache e di non usarla come backend di servizi ad alto traffico | Aperta, copertine in tre misure, `?default=false` per avere 404 invece di un'immagine vuota | Copertura dei libri italiani più bassa; editori, autori e opere da comporre con più chiamate |
| **OPAC SBN / ICCU** | Le API sono riservate alle biblioteche accreditate, che devono chiedere a ICCU un'utenza di servizio | — | Il catalogo italiano più completo | Non utilizzabile da un'ASD senza accreditamento: si può solo linkare la scheda per una verifica manuale |
| **Servizi commerciali** (es. ISBNdb) | A pagamento | — | Copertura ampia | Costo ricorrente non giustificato per una biblioteca di circolo |

**Il rischio vero è la copertura.** Molti libri di scacchi in italiano escono da editori piccoli o specializzati, e una parte della biblioteca di un circolo sarà fatta di edizioni vecchie, traduzioni o libri senza ISBN (edizioni sovietiche, pubblicazioni federali, dispense). È probabile che una quota non trascurabile richieda l'inserimento manuale. **Prima di scegliere, propongo una prova**: 20 ISBN presi a caso dagli scaffali, interrogati su entrambe le fonti, annotando per ciascuno titolo/autore/editore/descrizione/copertina trovati. Bastano 10 minuti a mano dal browser e il risultato decide quanto investire nell'automatismo.

### 5.2 Dove fare la ricerca: valutazione della proposta CSV

La proposta dell'utente (CSV di andata e ritorno, ricerca solo dei metadati mancanti, completamento a mano) **è la soluzione giusta** per questa biblioteca, e risolve da sola i problemi delle alternative:

| | CSV di andata e ritorno + ricerca nel server (scelta) | Ricerca al momento, libro per libro, nel form | Script fuori dall'app |
|---|---|---|---|
| Carico iniziale (centinaia di libri) | Un file con i soli ISBN; la coda lavora da sola | Un libro alla volta: lento | Adatto, ma richiede Node sul PC |
| Nuovi libri | Si aggiungono righe al CSV esportato | Adatto | Va rilanciato lo script e reimportato |
| Dati non trovati | Lista «da completare», nel CSV o nell'app | Si scrivono subito | Si scrivono nel CSV |
| Lavoro offline e in blocco (correggere 50 editori in Excel) | Sì | No | Sì |
| Regole delle fonti (throttling, un solo IP, niente richieste ripetute) | Sì: coda con ritmo fisso; i risultati finiscono nel libro e non si ricercano più | Una richiesta per apertura del form | Dipende da chi lo lancia |
| Chiave API | Sul server | Sul server (o nel client, peggio) | Sul PC |
| Requisito | Il server di produzione deve poter fare richieste HTTPS in uscita (lo fa già verso Resend e Firebase) | Idem | Nessuno |

Il «completamento a mano» nell'app resta utile per i singoli ritocchi (una copertina, un editore sbagliato), ma il CSV è lo strumento principale. Una ricerca istantanea nel form per un singolo ISBN si può aggiungere più avanti, riusando lo stesso modulo; non è necessaria all'inizio. La lettura del codice a barre con la fotocamera esce dal piano: con il CSV da PC non serve, e al banco basta un lettore USB o il codice inventario scritto a mano.

Lo script esterno resta un ripiego solo se il server di produzione non può fare richieste in uscita. In quel caso lo stesso modulo `metadata.ts` si eseguirebbe con Node sul PC, producendo il CSV completo da caricare: il formato non cambia.

### 5.3 Algoritmo di `metadata.ts` (usato dal task `library/enrich`)

1. Normalizza l'ISBN (solo cifre e X), verifica il checksum, converte ISBN-10 → ISBN-13.
2. Decide quali campi cercare: solo quelli vuoti e non scritti dal bibliotecario (`field_sources` ≠ `staff`). Se non manca nulla, il libro è «completo» senza chiamate.
3. Google Books: `q=isbn:<13>` (e, se vuoto, `isbn:<10>`), `fields=` ridotto ai campi utili, timeout 5 s. Prende `title`, `subtitle`, `authors`, `publisher`, `publishedDate` (anno), `pageCount`, `language`, `description` (ripulita dall'HTML), `imageLinks` (forzati a `https`).
4. Se restano campi vuoti o manca la copertina: Open Library `/isbn/{13}.json` (editori, pagine, data, `covers`) e, se servono, i nomi degli autori dalle chiavi `/authors/…`. Copertina **per cover ID** (`covers.openlibrary.org/b/id/{id}-L.jpg`), che non ha il limite per IP; per ISBN solo come ultima risorsa, e comunque non più di una ogni 3 secondi (il limite è 100 ogni 5 minuti). Header `User-Agent: mtc-events/<versione> (<LIBRARY_CONTACT_EMAIL>)`.
5. Scrive nel libro solo i campi ancora vuoti, con `field_sources` = fonte, `enrich_status` = `complete` / `partial` / `not_found`, `version + 1`.
6. Copertina: scaricata una sola volta, solo `https` verso host ammessi (`books.google.com`, `books.googleusercontent.com`, `covers.openlibrary.org`) per evitare SSRF, massimo 2 MB, timeout 10 s, tipo controllato dai byte (PNG/JPG/WEBP; niente SVG), salvata nel bucket `library_covers` dell'ASD.
7. Errori di quota (429) o rete: il libro torna in coda con un'attesa crescente (come la coda email); dopo 5 tentativi `error`. Il log non contiene dati personali; la pagina di stato mostra quanti libri sono in coda.

Ritmo: 1 libro al secondo per i metadati (Open Library con `User-Agent` ne ammette 3), copertine più lente come sopra: 500 libri richiedono qualche decina di minuti, senza intervento del bibliotecario.

Attribuzione: Open Library chiede un link di ritorno; basta una riga «Dati e copertine in parte da Open Library e Google Books» nel footer del catalogo.

---

## 6. Decisioni

**Prese (29/11/2026)**

| Tema | Decisione |
|---|---|
| Copertine | Nel database dell'app, bucket GridFS dedicato `library_covers`, con `association_id` e accesso controllato per ASD |
| Metadati | CSV di andata e ritorno; ricerca automatica solo dei campi mancanti; completamento a mano nel CSV o nell'app |
| Bibliotecari | Nominati dal manager (uno o più per ASD); anche l'admin può farlo |
| Visitatori | Non vedono la biblioteca (per ora) |
| Cauzione | Unica per ASD |
| Proroga | Solo dal bibliotecario, su richiesta a voce; prestiti scaduti seguiti con solleciti e stato di allerta |
| Scaffali | Chiusi: ogni libro esce solo dal banco |
| MongoDB | Istanza singola: nessuna transazione, operazioni condizionate (§4.3) |
| Rilascio | Versione futura, non immediata |
| Dispositivi | Catalogo, CSV, movimenti e statistiche pensati per il PC; banco anche da telefono |

**Proposta su chi gestisce la cauzione.** Il **manager** ne fissa l'importo (è una regola dell'associazione con un effetto economico, come le quote); il **bibliotecario** registra quando la riceve e quando la restituisce o la trattiene, e vede il totale detenuto per quadrare la cassa. Così chi maneggia il denaro non ne decide anche l'importo.

**Ancora aperte**

1. **Richiesta a voce al circolo**: il socio chiede un libro direttamente al bibliotecario, senza prenotarlo nell'app. Propongo di permetterlo (prenotazione e consegna in un passo, RF-B2): confermi?
2. **Telefono del socio**: per i solleciti serve un numero; oggi la tessera ha solo l'email. Aggiungere un campo `phone` facoltativo, cifrato, inserito dal manager o dal socio? È un dato personale in più da citare nell'informativa.
3. **Lista d'attesa** quando tutte le copie sono fuori: subito o in un secondo momento?
4. **Recensioni**: confermate come ultima fase?

## 7. Piano a fasi

| Fase | Contenuto | Dipende da |
|---|---|---|
| **0. Verifiche** | Prova dei 20 ISBN; conferma dell'uscita HTTPS dal server di produzione; risposte al §6; aggiornamento delle regole di branch in `CLAUDE.md` | — |
| **1. Ruoli** | `role` nei manager, `requireAsdPermission`, middleware, nomina dei bibliotecari da parte del manager, `ManagerModal`, migrazione 002 (ruolo + indici), test dei permessi | 0 |
| **2. Catalogo** | Libri, copie, bucket `library_covers`, CSV di andata e ritorno con anteprima e conflitti, task `library/enrich`, lista «da completare», pagine di gestione (PC) | 1 |
| **3. Prestiti** | Prenotazione, banco (consegna, sollecito, proroga, restituzione, smarrimento), cauzioni, movimenti, pagine socio, eventuale telefono del socio | 2 |
| **4. Avvisi e analisi** | Task `library/reminders`, push/email, lista d'attesa, statistiche, export movimenti, conservazione dei dati | 3 |
| **5. Recensioni** | Stelle, recensioni, moderazione | 3 |
| Trasversale | Informativa privacy aggiornata (prima della fase 3 in produzione); `docs/` aggiornata in ogni branch | — |

---

## Fonti

- Google Books API, *Using the API* (chiave API obbligatoria per i dati pubblici): https://developers.google.com/books/docs/v1/using
- Open Library, *Developer Center* (rate limit, User-Agent, linee guida per l'uso in massa): https://openlibrary.org/developers/api
- Open Library, *Covers API* (misure, `default=false`, limite di 100 richieste/5 minuti per IP): https://openlibrary.org/dev/docs/api/covers
- ICCU, documento sul controllo accessi SBNCloud (utenza di servizio per le API): https://www.iccu.sbn.it/export/sites/iccu/documenti/2025/SPCL3-ICCU_controllo_accessi_SBNCloud_v1_0.pdf
- Quota di Google Books intorno a 1.000 richieste/giorno: indicazione di sviluppatori (Codementor, forum Google), non documentazione ufficiale; da verificare nella console del progetto.
