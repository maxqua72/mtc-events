// server/api/admin/associations/[id].put.ts
// Modifica di un'ASD: solo i campi del form (AsdModal), mai l'intero body.
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID ASD')
  const updates = definedOnly(await validateBody(event, asdUpdateSchema))
  const db = await getDb()

  // Il form rimanda sempre lo slug: se è lo stesso (anche a parte maiuscole), non lo tocchiamo
  if (updates.slug) {
    const current = await db.collection('associations').findOne({ _id: id }, { projection: { slug: 1 } })
    if (current && String(current.slug).toLowerCase() === updates.slug) delete updates.slug
  }

  // Lo slug è l'indirizzo pubblico dell'ASD: deve restare unico
  if (updates.slug) {
    const other = await db.collection('associations').findOne({ slug: updates.slug, _id: { $ne: id } })
    if (other) throw createError({ statusCode: 409, statusMessage: 'Questo slug è già utilizzato.' })
  }

  const result = await db.collection('associations').updateOne(
    { _id: id },
    { $set: { ...updates, updated_at: new Date() } }
  )
  if (result.matchedCount === 0) {
    throw createError({ statusCode: 404, statusMessage: 'ASD non trovata.' })
  }
  return { success: true }
})
