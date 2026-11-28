// server/api/admin/associations/[id]/archive.post.ts
// Archivia un'ASD (1.2.0, al posto della cancellazione definitiva): sparisce dalle pagine pubbliche,
// i manager non la gestiscono più, i generatori si fermano. Nessun dato viene cancellato.
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID ASD')
  const db = await getDb()
  const admin = event.context.authUser

  const result = await db.collection('associations').updateOne(
    { _id: id, ...ACTIVE_ASD },
    { $set: { archived_at: new Date(), archived_by: admin?._id ?? null, updated_at: new Date() } }
  )
  if (result.matchedCount === 0) {
    const exists = await db.collection('associations').findOne({ _id: id })
    if (!exists) throw createError({ statusCode: 404, statusMessage: 'ASD non trovata.' })
    return { success: true, alreadyArchived: true }
  }
  return { success: true }
})
