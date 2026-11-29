// server/api/admin/associations/[id]/managers/revoke-sessions.post.ts
// "Disconnetti da tutti i dispositivi": chiude tutte le sessioni del manager (telefono perso,
// codice finito in mani sbagliate). Il manager rientra con il suo codice o le sue credenziali.
// Non tocca il codice manager: per renderlo inutilizzabile c'è "Rigenera".
export default defineEventHandler(async (event) => {
  const asdId = routeObjectId(event, 'id', 'ID ASD')
  const { email } = await validateBody(event, emailOnlySchema)
  const db = await getDb()

  const user = await db.collection('users').findOne({ email })
  if (!user) throw createError({ statusCode: 404, statusMessage: 'Utente non trovato.' })

  // Solo un manager di QUESTA ASD
  if (!(await db.collection('managers').findOne({ user_id: user._id, association_id: asdId }))) {
    throw createError({ statusCode: 404, statusMessage: 'Manager non trovato in questa ASD.' })
  }

  const revoked = await revokeUserSessions(user._id)
  return { success: true, revoked }
})
