// server/api/manager/[slug]/events/[id].get.ts
// Evento completo per l'editor del manager: solo se appartiene all'ASD della rotta.
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID evento')
  const asd = await getManagedAsd(event)
  const db = await getDb()

  const eventData = await db.collection('events').findOne({ _id: id, association_id: asdIdFilter(asd) })
  if (!eventData) {
    throw createError({ statusCode: 404, statusMessage: 'Evento non trovato.' })
  }
  return eventData
})
