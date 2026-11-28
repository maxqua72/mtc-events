// server/utils/rolling.ts
// "Rolling" dei generatori: crea gli eventi ricorrenti (es. gioco libero ogni martedì) fino a una
// data obiettivo. Usato dal task notturno (server/tasks/generators/rolling.ts) e dai pulsanti
// del manager (rolling di un generatore o di gruppo).
//
// Regole (1.2.0):
// - i giorni sono giorni di CALENDARIO nel fuso dell'ASD (APP_TIMEZONE, default Europe/Rome),
//   indipendenti dal fuso del server; le date si salvano a mezzogiorno come gli eventi creati a mano;
// - si parte dal giorno più avanti tra: il giorno dopo l'ultimo già coperto, l'inizio del generatore, oggi;
// - ci si ferma alla data obiettivo o alla fine del generatore, se viene prima;
// - nell'evento si copiano solo i campi dell'evento (non status, recurrence, date di sistema...);
// - niente doppioni: si saltano le date già presenti per quel generatore (e un indice unico
//   generator_id + start_date protegge da due rolling contemporanei);
// - `recurrence.last_rolling_date` = ultimo giorno coperto (anche se in quei giorni non c'erano
//   eventi), così "rolling_trigger_days" sa quando rigenerare.
import { ObjectId } from 'mongodb'

export const APP_TIMEZONE = () => process.env.APP_TIMEZONE || 'Europe/Rome'

/** Giorno di calendario 'YYYY-MM-DD' di un istante nel fuso indicato */
export const dayInTimezone = (date: Date, timeZone = APP_TIMEZONE()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

/** Giorno di calendario di un valore salvato (Date a mezzogiorno o stringa 'YYYY-MM-DD...') */
export const toDay = (value: unknown): string | null => {
  if (!value) return null
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
  const d = value instanceof Date ? value : new Date(String(value))
  return isNaN(d.getTime()) ? null : dayInTimezone(d)
}

/** Aggiunge giorni a 'YYYY-MM-DD' (aritmetica di calendario, senza fusi) */
export const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

/** Giorno della settimana 1 = lunedì ... 7 = domenica (come in recurrence.days_of_week) */
export const isoWeekday = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return w === 0 ? 7 : w
}

/** Data salvata per un giorno: mezzogiorno, come toNoonDate degli eventi creati a mano */
const dayToStoredDate = (day: string) => new Date(`${day}T12:00:00`)

const maxDay = (...days: Array<string | null>) => days.filter(Boolean).sort().pop() as string
const minDay = (...days: Array<string | null>) => days.filter(Boolean).sort()[0] as string

/** Campi del generatore che diventano campi dell'evento (le date le decide il rolling) */
const OCCURRENCE_FIELDS = [
  'title', 'description', 'category', 'circuit', 'start_time', 'end_time',
  'location', 'address', 'city', 'province', 'country', 'link_map', 'map_url',
  'contact_name', 'contact_phone', 'contact_email', 'link_registration', 'link_flyer',
  'registration_sections', 'image_url', 'resource_id'
] as const

/**
 * Giorni da generare, puramente di calendario.
 * @returns days (giorni con evento) e coveredUntil (ultimo giorno esaminato), oppure null se non c'è nulla da coprire
 */
export const planRolling = (generator: any, targetDay: string, today: string) => {
  const daysOfWeek: number[] = Array.isArray(generator?.recurrence?.days_of_week)
    ? generator.recurrence.days_of_week.map(Number).filter((n: number) => n >= 1 && n <= 7)
    : []
  const lastCovered = toDay(generator?.recurrence?.last_rolling_date)
  const from = maxDay(lastCovered ? addDays(lastCovered, 1) : null, toDay(generator?.start_date), today)
  const until = minDay(targetDay, toDay(generator?.end_date))
  if (!from || !until || from > until) return null

  const days: string[] = []
  for (let day = from; day <= until; day = addDays(day, 1)) {
    if (daysOfWeek.includes(isoWeekday(day))) days.push(day)
  }
  return { days, coveredUntil: until }
}

/** Evento di un giorno costruito dal generatore */
export const buildOccurrence = (generator: any, day: string, now = new Date()) => {
  const event: Record<string, any> = {}
  for (const field of OCCURRENCE_FIELDS) {
    if (generator[field] !== undefined) event[field] = generator[field]
  }
  // Il programma di un evento ricorrente vale per il giorno dell'occorrenza
  if (Array.isArray(generator.program)) {
    event.program = generator.program.map((item: any) => ({ ...item, date: day }))
  }
  const associationId = generator.association_id
  return {
    ...event,
    _id: new ObjectId(),
    association_id: typeof associationId === 'string' && ObjectId.isValid(associationId) ? new ObjectId(associationId) : associationId,
    generator_id: generator._id,
    start_date: dayToStoredDate(day),
    end_date: dayToStoredDate(day),
    is_published: generator.recurrence?.direct_publish === true,
    created_at: now,
    updated_at: now
  }
}

let indexReady: Promise<unknown> | null = null
const ensureUniqueIndex = (db: any) => {
  if (!indexReady) {
    indexReady = db.collection('events').createIndex(
      { generator_id: 1, start_date: 1 },
      { name: 'generator_occurrence_unique', unique: true, partialFilterExpression: { generator_id: { $exists: true } } }
    ).catch((e: any) => {
      // Con doppioni già presenti l'indice non si crea: il rolling resta comunque idempotente
      // grazie al controllo delle date esistenti. Vedi la voce 13 del changelog.
      console.error('[ROLLING] Indice generator_id + start_date non creato:', safeError(e))
    })
  }
  return indexReady
}

/** Giorno obiettivo = oggi (nel fuso dell'ASD) + n giorni */
export const targetDayFromToday = (daysAhead: number, now = new Date()) => addDays(dayInTimezone(now), daysAhead)

/**
 * Crea gli eventi mancanti del generatore fino a `target` (Date o 'YYYY-MM-DD').
 * @returns count (eventi creati) e last_date (ultimo giorno coperto, come Date)
 */
export const executeRolling = async (db: any, generator: any, target: Date | string, now = new Date()) => {
  const targetDay = typeof target === 'string' ? target.slice(0, 10) : dayInTimezone(target)
  const plan = planRolling(generator, targetDay, dayInTimezone(now))
  if (!plan) return { count: 0, last_date: generator?.recurrence?.last_rolling_date ?? null }

  await ensureUniqueIndex(db)

  // Date già presenti per questo generatore (rolling precedenti, manuale e notturno insieme)
  let existing = new Set<string>()
  if (plan.days.length) {
    const found = await db.collection('events').find(
      {
        generator_id: generator._id,
        start_date: { $gte: dayToStoredDate(addDays(plan.days[0], -1)), $lte: dayToStoredDate(addDays(plan.days[plan.days.length - 1], 1)) }
      },
      { projection: { start_date: 1 } }
    ).toArray()
    existing = new Set(found.map((e: any) => toDay(e.start_date)).filter(Boolean) as string[])
  }

  const toCreate = plan.days.filter(day => !existing.has(day)).map(day => buildOccurrence(generator, day, now))
  let created = 0
  if (toCreate.length) {
    try {
      const result = await db.collection('events').insertMany(toCreate, { ordered: false })
      created = result.insertedCount
    } catch (e: any) {
      // Doppioni bloccati dall'indice (un altro rolling nello stesso momento): si contano solo gli inseriti
      if (e?.code === 11000 || e?.writeErrors) created = e?.result?.insertedCount ?? e?.insertedCount ?? 0
      else throw e
    }
  }

  const lastDate = dayToStoredDate(plan.coveredUntil)
  await db.collection('generators').updateOne(
    { _id: generator._id },
    { $set: { 'recurrence.last_rolling_date': lastDate } }
  )
  return { count: created, last_date: lastDate }
}

/**
 * Il task notturno rigenera solo quando la "scorta" sta per finire:
 * oggi >= ultimo giorno coperto - rolling_trigger_days (o se non c'è ancora nulla).
 */
export const isRollingDue = (generator: any, now = new Date()) => {
  const last = toDay(generator?.recurrence?.last_rolling_date)
  if (!last) return true
  const trigger = Math.max(0, Number(generator?.recurrence?.rolling_trigger_days) || 0)
  return dayInTimezone(now) >= addDays(last, -trigger)
}
