// server/api/manager/[slug]/resources/[id].patch.ts
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID risorsa')
  const asd = await getManagedAsd(event)
  const body = await validateBody(event, resourceRenameSchema)
  const db = await getDb()

  // 1. Eseguiamo l'aggiornamento con filtro di sicurezza sulla proprietà
  // Usiamo $set per cambiare solo il displayName dentro l'oggetto metadata
  const result = await db.collection('resources.files').updateOne(
    { 
      _id: id,
      "metadata.association_id": asdIdFilter(asd)
    },
    { 
      $set: { "metadata.displayName": body.name } 
    }
  )

  if (result.matchedCount === 0) {
    throw createError({ 
      statusCode: 403, 
      statusMessage: 'Risorsa non trovata o permessi insufficienti' 
    })
  }

  return { success: true }
})