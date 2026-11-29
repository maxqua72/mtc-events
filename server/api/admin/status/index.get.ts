// server/api/admin/status/index.get.ts
// Stato del server per la pagina /admin/stato (solo admin): versione, database, configurazione
// (senza valori), ultime esecuzioni dei cron, coda email e dispositivi per le notifiche.
export default defineEventHandler(async () => {
  const db = await getDb()
  const [dbMs, cron, email, push] = await Promise.all([
    pingDatabase(db),
    cronStatus(db),
    emailQueueStatus(db),
    pushStatus(db)
  ])
  return {
    server: serverInfo(),
    database: { ok: dbMs !== null, ms: dbMs },
    config: configChecks(),
    cron,
    email,
    push
  }
})
