// server/api/admin/associations/[id]/managers/send-invite.post.ts
// Invia (o mette in coda) l'email con il codice di accesso del manager.
export default defineEventHandler(async (event) => {
  const asdId = routeObjectId(event, 'id', 'ID ASD')
  const { email, force_queue = false } = await validateBody(event, emailOnlySchema)

  const db = await getDb()
  const isDev = process.env.NODE_ENV !== 'production'

  // 1. Recupero dati (User, ASD, Ruolo Manager e Statistiche Email)
  const [user, asd, stats] = await Promise.all([
    db.collection('users').findOne({ email }),
    db.collection('associations').findOne({ _id: asdId }),
    getEmailStats(db)
  ])

  if (!user || !asd) {
    throw createError({ statusCode: 404, message: 'Dati non trovati' })
  }

  // Recuperiamo il token specifico dalla collezione managers
  const managerRelation = await db.collection('managers').findOne({
    user_id: user._id,
    association_id: asd._id
  })

  if (!managerRelation || !managerRelation.manager_token) {
    throw createError({ statusCode: 404, message: 'Token manager non trovato' })
  }

  // 2. CONTROLLO QUOTA (Daily + Monthly)
  const isDailyFull = stats.dailySent >= stats.dailyLimit
  const isMonthlyFull = stats.monthlySent >= stats.monthlyLimit

  if ((isDailyFull || isMonthlyFull) && !force_queue) {
    return {
      success: false,
      code: 'QUOTA_EXCEEDED',
      reason: isMonthlyFull ? 'monthly' : 'daily'
    }
  }

  // 3. Link dalla configurazione (PUBLIC_BASE_URL), mai dall'host della richiesta
  const joinLink = joinUrl(asd.slug, managerRelation.manager_token)
  const testRecipient = isDev ? process.env.RESEND_TEST_RECIPIENT : undefined

  const { subject, html } = buildManagerInviteEmail({
    name: user.name,
    asdName: asd.name,
    code: showManagerToken(managerRelation.manager_token),
    joinLink,
    originalRecipient: testRecipient ? user.email : undefined
  })

  // 4. Email in coda
  await db.collection('email_queue').insertOne({
    recipient: testRecipient || user.email,
    from: emailSender(asd.name, 'sistema'),
    subject,
    body_html: html,
    asd_slug: asd.slug,
    status: 'pending',
    priority: 1, // Priorità alta per gli inviti manager
    created_at: new Date(),
    scheduled_at: nextSendTime(isDailyFull, isMonthlyFull),
    type: 'manager_invite'
  })

  // 5. Invio immediato se c'è quota
  const queued = isDailyFull || isMonthlyFull
  if (!queued) {
    await processEmailQueue(db, 1)
  }

  return {
    success: true,
    queued,
    message: queued ? 'Email messa in coda' : 'Email inviata con successo'
  }
})
