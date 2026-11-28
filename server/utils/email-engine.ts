import { Resend } from 'resend'
// Client creato al primo invio: senza RESEND_API_KEY l'app parte comunque (l'invio fallisce e l'email risulta 'failed')
let resend: Resend | null = null
const getResend = () => (resend ??= new Resend(process.env.RESEND_API_KEY))

export const getEmailStats = async (db: any) => {
  const now = new Date();
  
  // 1. Inizio della giornata (00:00:00)
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  // 2. Inizio del mese corrente (1° giorno del mese alle 00:00:00)
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [dailySent, monthlySent] = await Promise.all([
    db.collection('email_logs').countDocuments({
      sent_at: { $gte: startOfDay },
      status: 'success'
    }),
    db.collection('email_logs').countDocuments({
      sent_at: { $gte: startOfMonth },
      status: 'success'
    })
  ]);

  // Quote da configurazione (EMAIL_DAILY_LIMIT, EMAIL_MONTHLY_LIMIT), default 90 e 2800
  const quota = emailQuota();
  return {
    dailySent,
    dailyLimit: quota.daily,
    monthlySent,
    monthlyLimit: quota.monthly
  };
}

/** Quando inviare un'email se la quota è piena: domani alle 9, o il 1° del mese prossimo alle 9 */
export const nextSendTime = (isDailyFull: boolean, isMonthlyFull: boolean, now = new Date()) => {
  if (isMonthlyFull) return new Date(now.getFullYear(), now.getMonth() + 1, 1, 9, 0, 0)
  if (isDailyFull) {
    const d = new Date(now)
    d.setDate(d.getDate() + 1)
    d.setHours(9, 0, 0, 0)
    return d
  }
  return now
}

/** Tentativi massimi per un'email prima di segnarla 'failed' */
export const EMAIL_MAX_ATTEMPTS = 5
/** Un'email rimasta 'sending' oltre questo tempo (processo interrotto) torna disponibile */
export const EMAIL_LOCK_MS = 10 * 60 * 1000

/** Errori di Resend che un nuovo tentativo non risolve (dati dell'email sbagliati) */
const PERMANENT_ERRORS = new Set([
  'validation_error', 'invalid_from_address', 'invalid_parameter', 'missing_required_field',
  'invalid_attachment', 'not_found', 'method_not_allowed', 'invalid_idempotency_key',
  'invalid_idempotent_request', 'security_error'
])
export const isRetryableEmailError = (error: any) => !PERMANENT_ERRORS.has(String(error?.name || ''))

/** Attesa prima del tentativo n (1, 2, 3...): 5 min, 15 min, 45 min, 2h15, 6h45 */
export const emailRetryDelayMs = (attempt: number) => 5 * 60 * 1000 * Math.pow(3, Math.max(0, attempt - 1))

/**
 * Prende in carico la prossima email da inviare, in modo atomico: due processi (cron, invito
 * dalla pagina, doppio clic) non possono prendere la stessa email.
 * Con `onlyId` prende solo quell'email (invio immediato di un invito appena messo in coda).
 */
const claimNextEmail = async (db: any, maxPriority: number, now: Date, onlyId?: unknown) => {
  const filter: any = {
    priority: { $lte: maxPriority },
    scheduled_at: { $lte: now },
    $or: [
      { status: 'pending' },
      // presa in carico da un processo che si è interrotto
      { status: 'sending', locked_at: { $lt: new Date(now.getTime() - EMAIL_LOCK_MS) } }
    ]
  }
  if (onlyId) filter._id = onlyId
  return await db.collection('email_queue').findOneAndUpdate(
    filter,
    { $set: { status: 'sending', locked_at: now } },
    { sort: { priority: 1, created_at: 1 }, returnDocument: 'after' }
  )
}

/**
 * Invia le email in coda rispettando le quote (giornaliera e mensile).
 * - Ogni email viene presa in carico in modo atomico: nessun doppio invio.
 * - A Resend si passa l'ID dell'email come chiave di idempotenza: se un tentativo va in errore
 *   dopo che Resend l'ha già accettata, il tentativo successivo non la invia una seconda volta.
 * - Errori temporanei: nuovo tentativo più tardi (fino a EMAIL_MAX_ATTEMPTS); errori sui dati: 'failed'.
 * @param onlyId invia solo questa email (se disponibile), es. l'invito appena creato
 */
export const processEmailQueue = async (db: any, maxPriority = 2, onlyId?: unknown) => {
  const stats = await getEmailStats(db);

  if (stats.monthlySent >= stats.monthlyLimit) {
    console.error('[EMAIL] Quota mensile esaurita');
    return { status: 'monthly_limit_reached', processed: 0, sent: 0 };
  }
  if (stats.dailySent >= stats.dailyLimit) {
    console.log('[EMAIL] Quota giornaliera raggiunta');
    return { status: 'daily_limit_reached', processed: 0, sent: 0 };
  }

  // Non più di 10 per volta, e mai oltre le quote rimaste
  const availableSlots = Math.min(stats.dailyLimit - stats.dailySent, stats.monthlyLimit - stats.monthlySent, 10);

  let processed = 0
  let sent = 0
  while (processed < availableSlots) {
    const now = new Date()
    const mail = await claimNextEmail(db, maxPriority, now, onlyId)
    if (!mail) break
    processed++

    try {
      const { error } = await getResend().emails.send(
        { from: mail.from, to: [mail.recipient], subject: mail.subject, html: mail.body_html },
        { idempotencyKey: `email-queue-${mail._id}` }
      );
      if (error) throw error;

      await db.collection('email_queue').updateOne(
        { _id: mail._id },
        { $set: { status: 'sent', sent_at: new Date() }, $unset: { locked_at: '', last_error: '' } }
      );
      await db.collection('email_logs').insertOne({
        asd_slug: mail.asd_slug,
        sent_at: new Date(),
        status: 'success',
        type: mail.type || 'invite'
      });
      sent++
    } catch (err: any) {
      const attempts = (Number(mail.attempts) || 0) + 1
      const retry = isRetryableEmailError(err) && attempts < EMAIL_MAX_ATTEMPTS
      console.error(`[EMAIL] Errore invio ${mail._id} (tentativo ${attempts}, ${retry ? 'ritento' : 'definitivo'}):`, safeError(err));
      await db.collection('email_queue').updateOne(
        { _id: mail._id },
        {
          $set: {
            status: retry ? 'pending' : 'failed',
            attempts,
            // messaggio ripulito: niente email o token nel DB
            last_error: redactSensitive(`${err?.name || 'Error'}: ${err?.message || ''}`).slice(0, 300),
            ...(retry ? { scheduled_at: new Date(now.getTime() + emailRetryDelayMs(attempts)) } : { failed_at: new Date() })
          },
          $unset: { locked_at: '' }
        }
      );
    }
    if (onlyId) break
  }

  return { status: processed ? 'success' : 'empty_queue', processed, sent }
}
