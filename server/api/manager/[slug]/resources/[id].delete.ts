import { GridFSBucket } from 'mongodb'

export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID risorsa')
  const asd = await getManagedAsd(event)
  const db = await getDb()

  // 1. VERIFICA PROPRIETÀ: Cerchiamo il file nel DB verificando che l'ASD sia corretta
  const file = await db.collection('resources.files').findOne({ 
    _id: id,
    "metadata.association_id": asdIdFilter(asd)
  })

  if (!file) {
    throw createError({ 
      statusCode: 403, 
      statusMessage: 'Non hai i permessi per eliminare questa risorsa o il file non esiste' 
    })
  }

  // 2. ESECUZIONE ELIMINAZIONE
  const bucket = new GridFSBucket(db, { bucketName: 'resources' })
  
  // bucket.delete rimuove sia il record in .files che tutti i blocchi in .chunks
  await bucket.delete(id)

  return { success: true }
})