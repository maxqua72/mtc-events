// server/api/manager/[slug]/events/publish-batch.post.ts

export default defineEventHandler(async (event) => {
  const asd = await getManagedAsd(event)
  const { eventIds } = await validateBody(event, publishBatchSchema)
  const db = await getDb()

  // Solo gli eventi di questa ASD
  const result = await db.collection('events').updateMany(
    { _id: { $in: eventIds.map(id => toObjectId(id)) }, association_id: asdIdFilter(asd) },
    { $set: { is_published: true, updated_at: new Date() } }
  )

  return {
    success: true,
    modifiedCount: result.modifiedCount,
    message: `Pubblicazione completata: ${result.modifiedCount} eventi aggiornati.`
  }
})
