// server/api/admin/status/test-push.post.ts
// Invia una notifica di prova ai dispositivi dell'admin stesso (registrati con "Attiva notifiche"
// dal profilo). I token non più validi vengono tolti.
export default defineEventHandler(async (event) => {
  const admin = event.context.authUser
  const db = await getDb()
  const user = admin?._id ? await db.collection('users').findOne({ _id: admin._id }) : null
  const tokens: string[] = Array.isArray(user?.fcm_tokens) ? user.fcm_tokens : []
  if (!tokens.length) {
    throw createError({ statusCode: 404, statusMessage: 'Nessun dispositivo registrato: attiva le notifiche dal profilo su questo dispositivo.' })
  }

  const baseUrl = getPublicBaseUrl()
  const messages = tokens.map(token => ({
    token,
    notification: { title: 'Notifica di prova', body: 'Le notifiche di MTC Events funzionano.' },
    webpush: {
      notification: { icon: `${baseUrl}/pwa-192x192.png` },
      fcmOptions: { link: `${baseUrl}/admin/stato` }
    }
  }))

  try {
    const response = await fbMessaging.sendEach(messages)
    const removed = await pruneInvalidFcmTokens(db.collection('users'), { _id: user._id }, tokens, response.responses)
    const errors = response.responses?.filter((r: any) => r.error).map((r: any) => r.error.code) ?? []
    return { success: response.successCount > 0, devices: tokens.length, sent: response.successCount, failed: response.failureCount, removed_tokens: removed, errors }
  } catch (error) {
    console.error('[FCM] Prova non riuscita:', safeError(error))
    throw createError({ statusCode: 500, statusMessage: 'Invio della notifica non riuscito (Firebase configurato?).' })
  }
})
