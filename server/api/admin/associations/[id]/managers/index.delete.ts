// server/api/admin/associations/[id]/managers.delete.ts
import { ObjectId } from 'mongodb'

export default defineEventHandler(async (event) => {
  const asdId = routeObjectId(event, 'id', 'ID ASD')
  const { email: userEmail } = validateData({ email: getQuery(event).email }, emailOnlySchema)
  const db = await getDb()

  // 1. Troviamo l'utente tramite email
  const user = await db.collection('users').findOne({ email: userEmail })
  
  if (!user) {
    throw createError({ statusCode: 404, statusMessage: 'Utente non trovato' })
  }

  // 2. Rimuoviamo il record dalla collezione 'managers'
  const result = await db.collection('managers').deleteOne({
    user_id: user._id,
    association_id: asdId
  })

  if (result.deletedCount === 0) {
    throw createError({ 
      statusCode: 404, 
      statusMessage: 'L\'utente non risulta essere un manager per questa associazione' 
    })
  }

  return { success: true, message: 'Ruolo manager revocato con successo' }
})