// server/api/manager/[slug]/generators/[id]/index.patch.ts
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID generatore')
  const asd = await getManagedAsd(event)
  const body = await validateBody(event, generatorSchema)
  const data = eventDataToDb(body)
  const db = await getDb()

  if ('resource_id' in data) await assertResourceOfAsd(db, data.resource_id, asd)

  // Ricorrenza campo per campo: last_rolling_date la aggiorna solo il server durante il rolling,
  // così un form aperto prima di un rolling non la riporta indietro (eventi duplicati)
  const recurrence: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(body.recurrence ?? {})) {
    if (value !== undefined) recurrence[`recurrence.${key}`] = value
  }

  const result = await db.collection('generators').updateOne(
    { _id: id, association_id: asdIdFilter(asd) },
    { $set: { ...data, ...recurrence, updated_at: new Date() } }
  )
  if (result.matchedCount === 0) {
    throw createError({ statusCode: 404, statusMessage: 'Generatore non trovato.' })
  }
  return { success: true }
})
