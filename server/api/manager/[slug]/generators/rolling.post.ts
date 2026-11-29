import { ObjectId } from 'mongodb'

export default defineEventHandler(async (event) => {
  const db = await getDb()
  const slug = getRouterParam(event, 'slug')
  const query = getQuery(event)
  const categoryFilter = query.category

  // 1. Recuperiamo l'ASD (Verifichiamo che esista)
  const asd = await getManagedAsd(event)

  // 2. Prepariamo il filtro
  const searchFilter: {
  association_id: any
  status: string
  is_published: boolean
  category?: string // 👈 Il punto di domanda dice che può esserci o meno
} = {
  association_id: asdIdFilter(asd),
  status: 'active',
  is_published: true
}
  
  // Se l'utente ha filtrato per categoria (es. "torneo")
  if (categoryFilter && categoryFilter !== 'all') {
    searchFilter.category = String(categoryFilter).toLowerCase().slice(0, 50)
  }

  const generators = await db.collection('generators').find(searchFilter).toArray()
  let totalCreated = 0

  for (const gen of generators) {
    // Rolling manuale di gruppo: subito (senza aspettare rolling_trigger_days),
    // fino a oggi + rolling_days nel calendario dell'ASD; doppioni e date gestiti dalla utility
    const daysToCover = Number(gen.recurrence?.rolling_days) || 30
    const result = await executeRolling(db, gen, targetDayFromToday(daysToCover))
    totalCreated += result.count
  }

  return { 
    success: true, 
    message: `Generazione completata. Creati ${totalCreated} nuovi eventi.` 
  }
})