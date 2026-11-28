import { ObjectId } from 'mongodb'

export default defineEventHandler(async (event) => {
  const asdId = routeObjectId(event, 'id', 'ID ASD')
  const body = await validateBody(event, managerCreateSchema)
  const email = body.email
  const db = await getDb()

  if (!(await db.collection('associations').findOne({ _id: asdId }))) {
    throw createError({ statusCode: 404, statusMessage: 'ASD non trovata.' })
  }

  // 1. Cerchiamo l'utente o lo creiamo se nuovo
  let user = await db.collection('users').findOne({ email })

  if (!user) {
    // Se l'utente non esiste, lo creiamo usando il nome passato dal modal
    const result = await db.collection('users').insertOne({
      email,
      name: body.name || 'Nuovo Nome', // Fallback se il nome mancasse
      surname: body.surname || 'Nuovo Cognome', // Fallback se il cognome mancasse
      created_at: new Date(),
      is_admin: false // Default per i nuovi MANAGER
    })
    user = { _id: result.insertedId }
  }

  // 2. Creiamo o aggiorniamo il legame nella collezione 'managers'
  // Usiamo MANAGER (maiuscolo) come da tue specifiche
  // Creiamo il token manager usando la funzione dedicata
  const managerToken = await generateUniqueManagerToken(db)
  await db.collection('managers').updateOne(
    { 
      user_id: new ObjectId(user._id), 
      association_id: asdId
    },
    { 
      $set: { 
        role: 'MANAGER', 
        manager_token: managerToken,
        assigned_at: new Date() 
      } 
    },
    { upsert: true }
  )

  return { success: true }
})