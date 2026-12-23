# Rilascio in produzione della 1.2.1

Rilascio piccolo: aggiunge la pagina di installazione `/<slug>/installa` (voce 1 di [changelog-1.2.1.md](changelog-1.2.1.md)). È il primo di due tempi: la pagina è raggiungibile solo da chi ha il link e si prova su telefoni veri; il pulsante «Installa» dell'app resta quello della 1.2.0 e verrà collegato alla pagina in un rilascio successivo.

**Non servono:** migrazioni, nuove variabili d'ambiente, modifiche a nginx, allo scheduler o al file `ecosystem`. Nessun utente viene disconnesso. L'app resta ferma per circa un minuto.

I segnaposto (`<cartella app>`, `<file ecosystem>`, `<script di deploy>`, `<porta>`, `<dominio di produzione>`) sono quelli di [rilascio-1.2.0.md](rilascio-1.2.0.md); i valori reali sono annotati fuori dal repository.

---

## 1. Backup (sul server)

La 1.2.1 non modifica i dati; il backup resta una buona abitudine. Per utente e database di autenticazione vedi il punto 2 di [rilascio-1.2.0.md](rilascio-1.2.0.md):

```bash
mongodump --host 127.0.0.1 --port 27017 --username <utente> --authenticationDatabase <db di autenticazione> --db mtcevents --out ~/backup-prima-della-1.2.1
```

Copia dell'app e del pacchetto in uso, **indispensabile** per tornare indietro:

```bash
sudo cp -a <cartella app> <cartella app>-1.2.0
```

```bash
mv ~/mtc-events/build.zip ~/mtc-events/build-1.2.0.zip
```

## 2. Deploy

1. **In locale**, dall'ultima versione di `release/1.2.1`: `npm ci`, `npm test`, `npm run build`. Annotare l'impronta: `(Get-FileHash build.zip -Algorithm SHA256).Hash`.
2. **Caricamento:** `scp build.zip <utente>@<server>:~/mtc-events/build.zip`, poi sul server `sha256sum ~/mtc-events/build.zip` deve dare la stessa impronta (in minuscolo).
3. **Deploy:** `bash <script di deploy> 2>&1 | tee ~/deploy-1.2.1.log`. I messaggi attesi e innocui sono quelli del punto 4 della guida 1.2.0.
4. **Controllo:** `sudo pm2 list` (colonna `↺` ferma a 0), `sudo pm2 logs mtc-events --lines 30 --nostream` (nessun errore, nessuna riga `[CONFIG]`), `curl -s http://127.0.0.1:<porta>/api/health` → `{"ok":true}`.

## 3. Controlli generali

| Verifica | Atteso |
|---|---|
| Admin → «Stato del server» | Versione 1.2.1, tutto in verde. |
| Admin e manager | Ancora connessi, senza reinserire password o codice. |
| `/<slug>/events`, il dettaglio di un evento, `/<slug>/join` | Come prima, su computer e telefono. |
| Dashboard, eventi e soci del manager | Come prima. |
| Un'app già installata | Si apre dall'icona e mostra gli eventi. |
| Pulsante «Installa» in basso (telefono) | Android: conferma del browser. iPhone: finestra con i passi. |

## 4. Prova della pagina di installazione

Aprire `https://<dominio di produzione>/<slug>/installa` e seguire [primo-avvio.md](primo-avvio.md#prova-della-pagina-di-installazione). Se l'app dell'ASD è già installata sul telefono, disinstallarla prima: altrimenti Chrome non propone l'installazione. La disinstallazione può chiudere la sessione nell'app: tenere pronto il codice o la password.

Annotare per ogni telefono modello, versione del sistema e browser, e se ogni passo corrisponde alla voce che si vede nel menu. Uno screenshot delle differenze basta per correggere i testi.

Quando la prova è positiva, il pulsante sul sito dell'ASD si può puntare a questo indirizzo anche subito.

## 5. Tornare indietro

```bash
sudo pm2 delete mtc-events; sudo rsync -a --delete <cartella app>-1.2.0/ <cartella app>/; sudo pm2 start <file ecosystem>; sudo pm2 save
```

I dati non vanno ripristinati. Se il sito dell'ASD punta già a `/<slug>/installa`, riportare il link a `/<slug>/events`: nella 1.2.0 la pagina non esiste (404).

## 6. Rami git

`feat/1.2.1-rilascio` in `release/1.2.1` prima del deploy. Dopo i controlli del punto 3, `release/1.2.1` in `main` con il tag `v1.2.1`. Lo sviluppo successivo riparte da `main` con un nuovo branch `release/<versione>`.
