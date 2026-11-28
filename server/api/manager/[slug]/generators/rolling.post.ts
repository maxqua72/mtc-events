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
    // Definiamo il target: copriamo i giorni previsti (es. 30) a partire da oggi
    const daysToCover = gen.recurrence?.rolling_days || 30
    const targetDate = new Date()
    targetDate.setDate(targetDate.getDate() + daysToCover)

    // USIAMO LA UTILITY (che gestisce duplicati, date e aggiornamento matrice)
    const result = await executeRolling(db, gen, targetDate)
    totalCreated += result.count
  }

  return { 
    success: true, 
    message: `Generazione completata. Creati ${totalCreated} nuovi eventi.` 
  }
})