// server/api/manager/[slug]/generators/[id]/index.get.ts
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID generatore')
  const asd = await getManagedAsd(event)
  const db = await getDb()

  const generator = await db.collection('generators').findOne({ _id: id, association_id: asdIdFilter(asd) })
  if (!generator) {
    throw createError({ statusCode: 404, statusMessage: 'Matrice non trovata.' })
  }
  return generator
})
