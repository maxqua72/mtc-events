// server/api/manager/[slug]/generators/[id]/rolling.post.ts
// Rolling manuale di un generatore fino alla data scelta nel calendario.

export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID generatore')
  const asd = await getManagedAsd(event)
  const { target_date } = await validateBody(event, rollingSchema)
  const db = await getDb()

  const generator = await db.collection('generators').findOne({ _id: id, association_id: asdIdFilter(asd) })
  if (!generator) {
    throw createError({ statusCode: 404, statusMessage: 'Generatore non trovato.' })
  }

  const targetDate = target_date ? new Date(target_date) : new Date()
  console.log(`Eseguo rolling manuale per generatore ${id} fino a ${targetDate.toISOString()}`)
  const result = await executeRolling(db, generator, targetDate)

  return {
    success: true,
    generated_count: result.count,
    last_date: result.last_date
  }
})
