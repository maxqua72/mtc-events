// server/utils/event-fields.ts
// Conversione dei campi validati di eventi e generatori nel formato salvato su MongoDB.
import { ObjectId } from 'mongodb'
import { createError } from 'h3'

/** Data `YYYY-MM-DD` a mezzogiorno (ora del server), come prima della 1.2.0; null se vuota */
export const toNoonDate = (value: string | Date | null | undefined): Date | null => {
  if (!value) return null
  const day = value instanceof Date ? value.toISOString().split('T')[0] : String(value).split('T')[0]
  const d = new Date(`${day}T12:00:00`)
  return isNaN(d.getTime()) ? null : d
}

/**
 * Campi validati (eventSchema/generatorSchema) -> documento da salvare.
 * Converte date e resource_id; i campi assenti restano assenti (così un $set non li tocca).
 */
export const eventDataToDb = (data: Record<string, any>) => {
  const { recurrence, ...fields } = data
  const out: Record<string, any> = { ...fields }

  for (const key of ['start_date', 'end_date', 'registration_time']) {
    if (key in out) out[key] = toNoonDate(out[key])
  }
  // Se manca la fine, l'evento finisce lo stesso giorno
  if (out.start_date && 'end_date' in out && !out.end_date) out.end_date = out.start_date
  if (out.start_date && !('end_date' in out)) out.end_date = out.start_date

  if ('resource_id' in out) out.resource_id = out.resource_id ? new ObjectId(out.resource_id) : null
  return out
}

/** Il file indicato come immagine dell'evento deve appartenere all'ASD */
export const assertResourceOfAsd = async (db: any, resourceId: ObjectId | null | undefined, asd: { _id: any }) => {
  if (!resourceId) return
  const file = await db.collection('resources.files').findOne({
    _id: resourceId,
    'metadata.association_id': { $in: [asd._id, String(asd._id)] }
  })
  if (!file) throw createError({ statusCode: 400, statusMessage: 'Risorsa non trovata in questa ASD.' })
}
