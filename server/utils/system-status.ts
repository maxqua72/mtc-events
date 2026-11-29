// server/utils/system-status.ts
// Dati per la pagina di stato dell'admin (/admin/stato) e per /api/health (1.2.0).
// Regola: della configurazione si dice solo se c'è ed è valida, MAI il valore.

const startedAt = new Date()

/** Risponde il database? Tempo di risposta in ms, oppure null */
export const pingDatabase = async (db: any) => {
  const t0 = Date.now()
  try {
    await db.command({ ping: 1 })
    return Date.now() - t0
  } catch {
    return null
  }
}

export interface ConfigCheck { key: string, ok: boolean, level: 'ok' | 'warning' | 'error', note: string }

/** Controlli sulla configurazione (variabili d'ambiente), senza valori */
export const configChecks = (env: Record<string, string | undefined> = process.env): ConfigCheck[] => {
  // Nella build `process.env.NODE_ENV` è sostituito con "production": vale anche se PM2 non lo imposta.
  // Una NODE_ENV esplicita nell'ambiente passato (test) ha la precedenza.
  const production = env.NODE_ENV ? env.NODE_ENV === 'production' : process.env.NODE_ENV === 'production'
  const checks: ConfigCheck[] = []
  const add = (key: string, ok: boolean, note: string, required = true) =>
    checks.push({ key, ok, level: ok ? 'ok' : (required ? 'error' : 'warning'), note })

  let baseOk = false
  try { baseOk = /^https?:$/.test(new URL(String(env.PUBLIC_BASE_URL || '')).protocol) } catch { /* URL non valido: resta false */ }
  add('PUBLIC_BASE_URL', baseOk || !production, baseOk ? 'Presente e valido' : (production ? 'Mancante o non valido: link nelle email e QR non disponibili' : 'Non impostato: in sviluppo vale http://localhost:3000'), production)

  const cronLen = String(env.CRON_SECRET || '').trim().length
  add('CRON_SECRET', cronLen >= 16, cronLen >= 16 ? 'Presente (almeno 16 caratteri)' : 'Mancante o più corto di 16 caratteri: i cron rispondono 503')

  add('ENCRYPTION_KEY', String(env.ENCRYPTION_KEY || '').length === 32, 'Deve avere 32 caratteri (cifratura di email e cognomi)')
  add('NUXT_SESSION_PASSWORD', String(env.NUXT_SESSION_PASSWORD || '').length >= 32, 'Almeno 32 caratteri (cookie di sessione)')
  add('RESEND_API_KEY', Boolean(env.RESEND_API_KEY), env.RESEND_API_KEY ? 'Presente' : 'Mancante: le email non partono')
  add('FIREBASE_SERVICE_ACCOUNT', Boolean(env.FIREBASE_SERVICE_ACCOUNT), env.FIREBASE_SERVICE_ACCOUNT ? 'Presente' : 'Mancante: le notifiche push non partono', false)

  const hops = Number(env.TRUST_PROXY_HOPS) || 0
  add('TRUST_PROXY_HOPS', hops > 0 || !production, hops > 0 ? `Impostato (${hops})` : 'Non impostato: con nginx davanti va messo a 1', false)

  if (!production && env.RESEND_TEST_RECIPIENT) {
    checks.push({ key: 'RESEND_TEST_RECIPIENT', ok: true, level: 'ok', note: 'In sviluppo tutte le email vanno a questo indirizzo' })
  }
  return checks
}

/** Coda email: quante per stato e quote usate */
export const emailQueueStatus = async (db: any) => {
  const counts: Record<string, number> = {}
  for (const status of ['pending', 'sending', 'sent', 'failed']) {
    counts[status] = await db.collection('email_queue').countDocuments({ status })
  }
  const stats = await getEmailStats(db)
  const [lastSent] = await db.collection('email_queue').find({ status: 'sent' }).sort({ sent_at: -1 }).limit(1).toArray()
  return { counts, quota: stats, last_sent_at: lastSent?.sent_at ?? null }
}

/** Dispositivi registrati per le notifiche (soci e utenti admin/manager) */
export const pushStatus = async (db: any) => {
  const sum = async (col: string) => {
    const [row] = await db.collection(col).aggregate([
      { $project: { n: { $size: { $ifNull: ['$fcm_tokens', []] } } } },
      { $group: { _id: null, devices: { $sum: '$n' }, people: { $sum: { $cond: [{ $gt: ['$n', 0] }, 1, 0] } } } }
    ]).toArray()
    return { devices: row?.devices ?? 0, people: row?.people ?? 0 }
  }
  return { members: await sum('memberships'), users: await sum('users') }
}

export const serverInfo = () => ({
  version: useRuntimeConfig().public?.version ?? null,
  environment: process.env.NODE_ENV || 'development',
  started_at: startedAt,
  uptime_seconds: Math.round(process.uptime())
})
