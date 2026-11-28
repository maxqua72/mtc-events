// server/api/manager/[slug]/events/index.post.ts
export default defineEventHandler(async (event) => {
  const asd = await getManagedAsd(event)
  const data = eventDataToDb(await validateBody(event, eventSchema))
  const db = await getDb()

  if ('resource_id' in data) await assertResourceOfAsd(db, data.resource_id, asd)

  const now = new Date()
  const result = await db.collection('events').insertOne({
    ...data,
    is_published: data.is_published ?? false,
    association_id: asd._id,
    created_at: now,
    updated_at: now
  })
  return { _id: result.insertedId }
})
