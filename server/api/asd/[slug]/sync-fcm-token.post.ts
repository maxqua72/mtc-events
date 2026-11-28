// server/api/asd/[slug]/sync-fcm-token.post.ts
// Registra il token push del dispositivo (Firebase Cloud Messaging) per chi è in sessione:
// - il socio dell'ASD (tessera in sessione) -> memberships.fcm_tokens
// - altrimenti admin/manager con login -> users.fcm_tokens
// L'identità viene dalla sessione (1.2.0): prima bastava conoscere l'email di qualcuno
// per ricevere le sue notifiche.
import { ObjectId } from 'mongodb'

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  const { token } = await validateBody(event, fcmTokenSchema)
  const db = await getDb()

  const asd = typeof slug === 'string' && slug ? await db.collection('associations').findOne({ slug, ...ACTIVE_ASD }) : null
  if (!asd) throw createError({ statusCode: 404, statusMessage: 'Associazione non trovata' })

  // 1. Socio di questa ASD
  const membership = await getSessionMembership(event, asd)
  if (membership) {
    await db.collection('memberships').updateOne(
      { _id: membership._id },
      { $addToSet: { fcm_tokens: token }, $set: { updated_at: new Date() } }
    )
    return { success: true, target: 'member' }
  }

  // 2. Admin o manager con login
  const session = await getUserSession(event) as any
  const userId = session?.user?.id
  if (typeof userId === 'string' && ObjectId.isValid(userId)) {
    const result = await db.collection('users').updateOne(
      { _id: new ObjectId(userId) },
      { $addToSet: { fcm_tokens: token }, $set: { updated_at: new Date() } }
    )
    if (result.matchedCount > 0) return { success: true, target: 'manager' }
  }

  throw createError({ statusCode: 401, statusMessage: 'Nessuna identità in sessione.' })
})
