import { randomUUID } from 'node:crypto'

export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID socio')
  const asd = await getManagedAsd(event)
  const db = await getDb()

  // 2. Genera un nuovo UUID
  const newToken = randomUUID()
  const newShortToken = await generateUniqueShortToken(db)

  // 3. Aggiorna la membership specifica
  // Verifichiamo anche l'association_id per sicurezza extra (cross-tenant security)
  const result = await db.collection('memberships').updateOne(
    { 
      _id: id,
      association_id: asdIdFilter(asd)
    },
    { 
      $set: { 
        join_token: newToken,
        short_token: newShortToken,
        updated_at: new Date()
      } 
    }
  )

  if (result.matchedCount === 0) {
    throw createError({ 
      statusCode: 404, 
      statusMessage: 'Socio non trovato o non appartenente a questa associazione' 
    })
  }

  return { 
    success: true, 
    new_token: newToken,
    new_short_token: newShortToken
  }
})