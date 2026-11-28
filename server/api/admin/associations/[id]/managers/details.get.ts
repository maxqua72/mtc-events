import { ObjectId } from "mongodb"

export default defineEventHandler(async (event) => {
  // L'ASD è quella della rotta (il vecchio parametro ?asdId= viene ignorato)
  const asdId = routeObjectId(event, 'id', 'ID ASD')
  const { email } = validateData({ email: getQuery(event).email }, emailOnlySchema)

  const db = await getDb()

  try {
    // 3. Recupero Utente
    const user = await db.collection('users').findOne({ email })
    if (!user) {
      throw createError({ 
        statusCode: 404, 
        statusMessage: 'Utente non trovato nel sistema' 
      })
    }

    // 4. Recupero Relazione Manager
    const managerData = await db.collection('managers').findOne({
      user_id: user._id,
      association_id: asdId
    })

    // Restituiamo i dati dell'utente arricchiti dal token (se esiste)
    return {
      _id: user._id,
      name: user.name,
      surname: user.surname,
      email: user.email,
      manager_token: managerData?.manager_token || null
    }

  } catch (error: any) {
    // Gestione errori MongoDB o di casting improvvisi
    throw createError({ 
      statusCode: error.statusCode || 500, 
      statusMessage: error.statusMessage || 'Errore interno del server' 
    })
  }
})