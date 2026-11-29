// server/utils/cron-runs.ts
// Registro delle esecuzioni dei task pianificati (1.2.0), per la pagina di stato dell'admin:
// ogni esecuzione (dallo scheduler via /api/cron/... o dal pulsante dell'admin) salva in
// `cron_runs` data, durata, esito e un breve riepilogo. Le voci spariscono dopo 90 giorni.

export const CRON_TASKS: Record<string, { label: string, endpoint: string, maxAgeHours: number }> = {
  'generators/rolling': { label: 'Eventi ricorrenti (rolling)', endpoint: '/api/cron/rolling', maxAgeHours: 26 },
  // Basta una volta al giorno: inviti ed email di prova partono subito; la coda raccoglie solo
  // i nuovi tentativi dopo un errore e ciò che supera la quota del giorno.
  'email/flush': { label: 'Coda email', endpoint: '/api/cron/flush-email', maxAgeHours: 26 }
}

const COLLECTION = 'cron_runs'
const KEEP_DAYS = 90

let indexReady: Promise<unknown> | null = null
const runsCollection = async (db: any) => {
  const col = db.collection(COLLECTION)
  if (!indexReady) {
    indexReady = col.createIndex({ started_at: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 3600, name: 'started_at_ttl' })
      .then(() => col.createIndex({ task: 1, started_at: -1 }, { name: 'task_started' }))
      .catch((e: any) => { indexReady = null; console.error('[CRON] Indici non creati:', safeError(e)) })
  }
  await indexReady
  return col
}

/** Riepilogo leggibile del risultato di un task */
export const summarizeTaskResult = (task: string, result: any) => {
  const r = result?.result ?? result
  if (task === 'generators/rolling') {
    const created = `${r?.total_created ?? 0} eventi creati`
    return r?.result ? `${created} — ${r.result}` : created
  }
  if (task === 'email/flush') {
    const q = r?.result ?? r
    if (q?.status === 'daily_limit_reached') return 'Quota giornaliera raggiunta'
    if (q?.status === 'monthly_limit_reached') return 'Quota mensile raggiunta'
    return `${q?.sent ?? 0} email inviate su ${q?.processed ?? 0} elaborate`
  }
  return ''
}

/**
 * Esegue un task e ne registra l'esito.
 * @param trigger 'cron' (scheduler) o 'admin' (pulsante della pagina di stato)
 */
export const runRecordedTask = async (task: string, trigger: 'cron' | 'admin', db?: any) => {
  if (!CRON_TASKS[task]) throw createError({ statusCode: 400, statusMessage: 'Task sconosciuto.' })
  const database = db ?? await getDb()
  const started = new Date()
  try {
    const result = await runTask(task)
    const finished = new Date()
    await (await runsCollection(database)).insertOne({
      task, trigger, ok: true,
      started_at: started, finished_at: finished, duration_ms: finished.getTime() - started.getTime(),
      summary: summarizeTaskResult(task, result).slice(0, 300)
    })
    return result
  } catch (error) {
    const finished = new Date()
    await (await runsCollection(database)).insertOne({
      task, trigger, ok: false,
      started_at: started, finished_at: finished, duration_ms: finished.getTime() - started.getTime(),
      error: safeError(error).slice(0, 300)
    }).catch(() => {})
    throw error
  }
}

/** Per ogni task: ultima esecuzione, ultima riuscita e se è in ritardo */
export const cronStatus = async (db: any, now = new Date()) => {
  const col = await runsCollection(db)
  const out: any[] = []
  for (const [task, info] of Object.entries(CRON_TASKS)) {
    const [last] = await col.find({ task }).sort({ started_at: -1 }).limit(1).toArray()
    const [lastOk] = await col.find({ task, ok: true }).sort({ started_at: -1 }).limit(1).toArray()
    const ageHours = lastOk ? (now.getTime() - new Date(lastOk.started_at).getTime()) / 3600e3 : null
    out.push({
      task,
      label: info.label,
      endpoint: info.endpoint,
      max_age_hours: info.maxAgeHours,
      last: last ? { at: last.started_at, ok: last.ok, trigger: last.trigger, summary: last.summary ?? null, error: last.error ?? null, duration_ms: last.duration_ms } : null,
      last_ok_at: lastOk?.started_at ?? null,
      late: ageHours === null || ageHours > info.maxAgeHours
    })
  }
  return out
}
