// server/api/manager/[slug]/events/[id].delete.ts
import { GridFSBucket } from 'mongodb'

export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID evento')
  const asd = await getManagedAsd(event)
  const db = await getDb()

  // 1. L'evento deve appartenere all'ASD della rotta
  const eventDoc = await db.collection('events').findOne({ _id: id, association_id: asdIdFilter(asd) })
  if (!eventDoc) throw createError({ statusCode: 404, statusMessage: 'Evento non trovato.' })

  // 2. Se l'immagine era un file privato dell'evento, la eliminiamo
  if (eventDoc.resource_id) {
    const file = await db.collection('resources.files').findOne({
      _id: eventDoc.resource_id,
      'metadata.association_id': asdIdFilter(asd),
      'metadata.is_event_private': true
    })
    if (file) {
      try {
        await new GridFSBucket(db, { bucketName: 'resources' }).delete(file._id)
        console.log(`File privato ${file._id} eliminato con l'evento.`)
      } catch (err) {
        // Non blocchiamo la cancellazione dell'evento se il file fallisce
        console.error("Errore durante l'eliminazione del file GridFS:", safeError(err))
      }
    }
  }

  // 3. Cancella l'evento
  await db.collection('events').deleteOne({ _id: id, association_id: asdIdFilter(asd) })
  return { success: true }
})
