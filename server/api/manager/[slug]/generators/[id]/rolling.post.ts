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

  // Data scelta nel calendario ('YYYY-MM-DD'), altrimenti oggi; si usa il giorno, senza fusi orari
  const targetDay = target_date ? String(target_date).slice(0, 10) : targetDayFromToday(0)
  console.log(`Eseguo rolling manuale per generatore ${id} fino a ${targetDay}`)
  const result = await executeRolling(db, generator, targetDay)

  return {
    success: true,
    generated_count: result.count,
    last_date: result.last_date
  }
})
