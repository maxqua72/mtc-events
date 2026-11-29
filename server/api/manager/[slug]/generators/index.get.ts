// server/api/manager/[slug]/generators/index.get.ts
export default defineEventHandler(async (event) => {
  const asd = await getManagedAsd(event)
  const db = await getDb()

  // association_id può essere ObjectId o stringa (generatori storici)
  return await db.collection('generators')
    .find({ association_id: asdIdFilter(asd) })
    .sort({ created_at: -1 })
    .toArray()
})
