// server/api/manager/[slug]/events/[id].put.ts
import { GridFSBucket } from 'mongodb'

export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID evento')
  const asd = await getManagedAsd(event)
  // Solo i campi del form: _id, association_id, generator_id, date di sistema... vengono scartati
  const data = eventDataToDb(await validateBody(event, eventSchema))
  const db = await getDb()

  const oldEvent = await db.collection('events').findOne({ _id: id, association_id: asdIdFilter(asd) })
  if (!oldEvent) throw createError({ statusCode: 404, statusMessage: 'Evento non trovato.' })

  if ('resource_id' in data) await assertResourceOfAsd(db, data.resource_id, asd)

  // Se l'immagine è cambiata e la vecchia era un file privato dell'evento, la eliminiamo
  if (oldEvent.resource_id && 'resource_id' in data && String(oldEvent.resource_id) !== String(data.resource_id)) {
    const oldFile = await db.collection('resources.files').findOne({
      _id: oldEvent.resource_id,
      'metadata.association_id': asdIdFilter(asd),
      'metadata.is_event_private': true
    })
    if (oldFile) {
      try {
        await new GridFSBucket(db, { bucketName: 'resources' }).delete(oldFile._id)
      } catch (err) {
        console.error('Errore eliminazione vecchio file orfano:', safeError(err))
      }
    }
  }

  await db.collection('events').updateOne(
    { _id: id, association_id: asdIdFilter(asd) },
    { $set: { ...data, updated_at: new Date() } }
  )

  return { success: true }
})
