import { ObjectId } from 'mongodb'

export default defineEventHandler(async (event) => {
  const asdId = routeObjectId(event, 'id', 'ID ASD')
  const { oldEmail, newEmail, name, surname } = await validateBody(event, managerUpdateSchema)
  const db = await getDb()

  // 1. Troviamo l'utente (Manager) tramite la vecchia email
  const user = await db.collection('users').findOne({ email: oldEmail })
  
  if (!user) {
    throw createError({ statusCode: 404, statusMessage: 'Manager non trovato' })
  }

  // Si modifica solo un manager di QUESTA ASD
  if (!(await db.collection('managers').findOne({ user_id: user._id, association_id: asdId }))) {
    throw createError({ statusCode: 404, statusMessage: 'Manager non trovato in questa ASD.' })
  }

  // 2. Controllo collisioni se l'email cambia
  if (newEmail !== oldEmail) {
    const emailExists = await db.collection('users').findOne({ email: newEmail })
    if (emailExists) {
      throw createError({ 
        statusCode: 400, 
        statusMessage: 'La nuova email è già assegnata a un altro utente di sistema' 
      })
    }
  }

  // 3. Aggiorniamo SOLO la collezione users
  // Non tocchiamo memberships: l'identità "socio" rimane separata.
  await db.collection('users').updateOne(
    { _id: user._id },
    { 
      $set: { 
        email: newEmail,
        name,
        surname: surname ?? ''
      } 
    }
  )

  return { success: true }
})