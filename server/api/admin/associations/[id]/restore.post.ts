// server/api/admin/associations/[id]/restore.post.ts
// Riattiva un'ASD archiviata: torna visibile e gestibile con tutti i suoi dati.
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID ASD')
  const db = await getDb()

  const result = await db.collection('associations').updateOne(
    { _id: id },
    { $unset: { archived_at: '', archived_by: '' }, $set: { updated_at: new Date() } }
  )
  if (result.matchedCount === 0) throw createError({ statusCode: 404, statusMessage: 'ASD non trovata.' })
  return { success: true }
})
