// server/api/admin/status/test-email.post.ts
// Invia subito un'email di prova (di default all'admin stesso) e restituisce l'esito.
// Passa dalla coda come le altre email: in sviluppo arriva a RESEND_TEST_RECIPIENT.
export default defineEventHandler(async (event) => {
  const { email } = await validateBody(event, testEmailSchema)
  const admin = event.context.authUser
  const to = email || admin?.email
  if (!to) throw createError({ statusCode: 400, statusMessage: 'Indica un indirizzo email.' })

  const db = await getDb()
  const isDev = process.env.NODE_ENV !== 'production'
  const testRecipient = isDev ? process.env.RESEND_TEST_RECIPIENT : undefined
  const now = new Date()

  const { insertedId } = await db.collection('email_queue').insertOne({
    recipient: testRecipient || to,
    from: emailSender('MTC Events', 'sistema'),
    subject: 'Email di prova da MTC Events',
    body_html: `<div style="font-family: sans-serif"><p>Questa è un'email di prova inviata dalla pagina di stato.</p><p>Inviata il ${escapeHtml(now.toLocaleString('it-IT', { timeZone: APP_TIMEZONE() }))}.</p>${testRecipient ? `<p style="font-size:11px;color:#999">[TEST] Destinatario originale: ${escapeHtml(to)}</p>` : ''}</div>`,
    asd_slug: null,
    status: 'pending',
    priority: 1,
    created_at: now,
    scheduled_at: now,
    type: 'test'
  })

  const result = await processEmailQueue(db, 1, insertedId)
  const mail = await db.collection('email_queue').findOne({ _id: insertedId })
  return {
    success: mail?.status === 'sent',
    status: mail?.status ?? null,
    quota_status: result.status,
    error: mail?.last_error ?? null,
    redirected_to_test_recipient: Boolean(testRecipient)
  }
})
