// server/api/manager/[slug]/generators/index.post.ts
export default defineEventHandler(async (event) => {
  const asd = await getManagedAsd(event)
  const body = await validateBody(event, generatorSchema)
  const data = eventDataToDb(body)
  const db = await getDb()

  if ('resource_id' in data) await assertResourceOfAsd(db, data.resource_id, asd)

  const now = new Date()
  const result = await db.collection('generators').insertOne({
    ...data,
    is_published: data.is_published ?? false,
    association_id: asd._id,
    recurrence: { ...(body.recurrence ?? { days_of_week: [] }), last_rolling_date: null },
    status: 'active',
    created_at: now,
    updated_at: now
  })
  return { _id: result.insertedId }
})
