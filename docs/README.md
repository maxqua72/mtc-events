# Documentazione mtc-events

| Documento | Contenuto |
|---|---|
| [primo-avvio.md](primo-avvio.md) | Configurazione da database vuoto: variabili d'ambiente, admin, ASD, documenti legali, manager, soci, cron, push, indici, problemi noti. |
| [accessi-e-autorizzazioni.md](accessi-e-autorizzazioni.md) | Ruoli, come entra ciascuno, sessione, regole di autorizzazione lato server e client, mappa delle pagine. |
| [log.md](log.md) | Cosa si può scrivere nei log, come registrare un errore (`safeError`), controllo automatico. |
| [test.md](test.md) | Come eseguire e scrivere i test automatici (`npm test`). |
| [rilascio-1.2.0.md](rilascio-1.2.0.md) | Rilascio in produzione della 1.2.0: controlli, backup, variabili, nginx, scheduler, deploy, migrazione 001, verifiche. |
| [rilascio-1.2.1.md](rilascio-1.2.1.md) | Rilascio in produzione della 1.2.1: backup, deploy, controlli, prova della pagina di installazione, ritorno alla 1.2.0. |
| [changelog-1.2.1.md](changelog-1.2.1.md) | Stato degli interventi della 1.2.1. |
| [biblioteca-requisiti-e-design.md](biblioteca-requisiti-e-design.md) | Funzione Biblioteca (sviluppo futuro): analisi d'impatto sul codice, requisiti, design (modello dati, prestiti, bibliotecari, API, CSV, metadati da ISBN), decisioni e piano a fasi. |
| [changelog-1.2.0.md](changelog-1.2.0.md) | Stato degli interventi della 1.2.0 e degli hotfix, con impatto e compatibilità con i dati di produzione. |
| `analisi-mtc-events.md` | Analisi di sicurezza e piano di intervento (documento di lavoro, **solo locale**: escluso da git tramite `.gitignore`). |

Questa cartella è versionata (tranne l'analisi) e viene aggiornata a ogni intervento, nello stesso branch delle modifiche al codice.

## Comandi principali

| Comando | Cosa fa |
|---|---|
| `npm run dev` | Server di sviluppo su `http://localhost:3000`. |
| `npm test` | Test automatici (non richiede MongoDB). |
| `npm run lint` | Controllo del codice con ESLint (`eslint.config.mjs`). `npm run lint:fix` corregge da solo ciò che può. |
| `npm run check` | Lint e test insieme: è quello che esegue il controllo prima di ogni commit. |
| `npm run hooks:install` | Una volta per clone: installa il controllo prima del commit (`simple-git-hooks`, configurato in `package.json`). |
| `scripts/audit/check-uploads.mongosh.js` | Lo stesso controllo dei file caricati, da incollare nella shell di MongoDB Compass (o in `mongosh`) già autenticata, oppure `mongosh "<URI>" --file ...`. Solo letture. |
| `node scripts/audit/check-uploads.mjs` | Controllo in sola lettura dei file caricati (tipi non ammessi, tipo dichiarato diverso dal contenuto, file troppo grandi). Usa `MONGODB_URI`. |
| `mongosh "<URI>" --file scripts/migrations/001-email-blind-index.mongosh.js` | Migrazione 001 (`email_hash` dei soci), con `MIGRATION_ENV_FILE`. Di default in prova; scrive solo con `MIGRATION_APPLY=1`. Vedi la voce 11 del changelog. |
| `npm run build` | Build di produzione in `.output/`; il `postbuild` (`scripts/build/package-build.mjs`) crea `build.zip` con `.output` e l'elenco completo delle dipendenze per il server (solo Windows, PowerShell). |
| `npm run start:local` | Avvia sul PC la build di produzione su `http://localhost:3000`, con le variabili di `.env` (`node .output/server/index.mjs` da solo non parte per un import di `protobufjs`). Le email partono davvero. |

## Migrazioni

Le migrazioni dei dati stanno in `scripts/migrations/`, numerate, e **non partono mai da sole**. Si eseguono con **mongosh**, quindi anche direttamente sul server di produzione, senza Node né il progetto. Regole: idempotenti; di default in prova (nessuna scrittura), scrivono solo con `MIGRATION_APPLY=1`; non cancellano dati; prima di applicarle in produzione serve un backup (`mongodump`). Le chiavi si leggono dal file `.env` dell'app indicato in `MIGRATION_ENV_FILE` (non finiscono nella cronologia dei comandi), e lo script non le stampa mai.

| Migrazione | Cosa fa |
|---|---|
| `001-email-blind-index.mongosh.js` | Calcola `email_hash` per le tessere dei soci; conta le email condivise (ammesse); con `MIGRATION_INDEX=1` crea l'indice per le ricerche. |

## Branch

- `main`: produzione (1.2.1, tag `v1.2.1`). Non si modifica direttamente: riceve la release conclusa e approvata.
- `release/<versione>`: integrazione della prossima versione, creato da `main`.
- `feat/<versione>-<nome>`: un intervento, creato da `release/<versione>` e unito dopo approvazione.
- `hotfix/<versione>-<nome>`: correzioni urgenti da `main`, poi riportate nel branch `release/<versione>` in corso.
