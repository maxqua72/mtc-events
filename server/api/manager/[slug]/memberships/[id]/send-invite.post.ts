// server/api/manager/[slug]/memberships/[id]/send-invite.post.ts
// Invia (o mette in coda) l'email di attivazione al socio, con codice, link e QR.
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID socio')
  const asd = await getManagedAsd(event)
  const slug = asd.slug
  const body = await readBody(event).catch(() => ({}))
  const force_queue = body?.force_queue === true

  const db = await getDb()
  const isDev = process.env.NODE_ENV !== 'production'

  // 1. Recupero dati e statistiche aggiornate (Daily + Monthly)
  const [membership, stats] = await Promise.all([
    // Solo un socio di questa ASD
    db.collection('memberships').findOne({ _id: id, association_id: asdIdFilter(asd) }),
    getEmailStats(db)
  ])

  if (!membership) {
    throw createError({ statusCode: 404, message: 'Dati non trovati' })
  }

  // L'email del socio è cifrata nel DB (decrypt accetta anche i dati storici in chiaro)
  const memberEmail = decrypt(membership.email)
  if (!memberEmail || !memberEmail.includes('@')) {
    throw createError({ statusCode: 422, statusMessage: 'Email del socio non disponibile.' })
  }

  // 2. CONTROLLO QUOTA (Sia giornaliera che mensile)
  const isDailyFull = stats.dailySent >= stats.dailyLimit
  const isMonthlyFull = stats.monthlySent >= stats.monthlyLimit

  if ((isDailyFull || isMonthlyFull) && !force_queue) {
    return {
      success: false,
      code: 'QUOTA_EXCEEDED',
      dailySent: stats.dailySent,
      dailyLimit: stats.dailyLimit,
      monthlySent: stats.monthlySent,
      monthlyLimit: stats.monthlyLimit,
      reason: isMonthlyFull ? 'monthly' : 'daily'
    }
  }

  // 3. Link e QR dalla configurazione (PUBLIC_BASE_URL), mai dall'host della richiesta
  const joinLink = joinUrl(slug, membership.join_token)
  const qrImageUrl = publicUrl(`/api/qr/${encodeURIComponent(membership.join_token)}?slug=${encodeURIComponent(slug)}`)
  const testRecipient = isDev ? process.env.RESEND_TEST_RECIPIENT : undefined

  const { subject, html } = buildMemberInviteEmail({
    name: membership.name,
    asdName: asd.name,
    code: showToken(membership.short_token),
    joinLink,
    qrImageUrl,
    originalRecipient: testRecipient ? memberEmail : undefined
  })

  // 4. Email in coda (il destinatario in chiaro serve anche a mostrare "in coda" nell'elenco soci)
  const { insertedId } = await db.collection('email_queue').insertOne({
    recipient: testRecipient || memberEmail,
    from: emailSender(asd.name, 'invito'),
    subject,
    body_html: html,
    asd_slug: slug,
    status: 'pending',
    priority: 1,
    created_at: new Date(),
    scheduled_at: nextSendTime(isDailyFull, isMonthlyFull),
    type: 'invite'
  })

  // 5. Invio immediato di QUESTA email, se c'è quota (le altre restano al cron)
  const overQuota = isDailyFull || isMonthlyFull
  const result = overQuota ? null : await processEmailQueue(db, 1, insertedId)
  const sent = (result?.sent ?? 0) > 0

  return {
    success: true,
    queued: !sent,
    message: sent ? 'Email inviata' : overQuota ? 'Email messa in coda' : 'Invio non riuscito: verrà ritentato automaticamente'
  }
})
