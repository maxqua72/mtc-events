// server/api/manager/[slug]/generators/[id]/index.delete.ts
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID generatore')
  const asd = await getManagedAsd(event)
  const db = await getDb()

  const result = await db.collection('generators').deleteOne({ _id: id, association_id: asdIdFilter(asd) })
  if (result.deletedCount === 0) {
    throw createError({ statusCode: 404, statusMessage: 'Generatore non trovato.' })
  }
  return { success: true }
})
