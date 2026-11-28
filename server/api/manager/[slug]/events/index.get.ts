// server/api/manager/[slug]/events/index.get.ts
export default defineEventHandler(async (event) => {
  const asd = await getManagedAsd(event)
  const db = await getDb()

  // Tutti gli eventi dell'ASD (anche bozze), per la gestione
  return await db.collection('events')
    .find({ association_id: asdIdFilter(asd) })
    .sort({ start_date: 1 })
    .toArray()
})
