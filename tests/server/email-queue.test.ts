// tests/server/email-queue.test.ts
// Coda email: presa in carico atomica (nessun doppio invio), idempotenza verso Resend,
// nuovi tentativi per gli errori temporanei, 'failed' per quelli definitivi, quote.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { createFakeDb } from '../helpers/fake-db'
import { safeError, redactSensitive } from '../../server/utils/safe-log'

const send = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send } } }))

const { processEmailQueue, isRetryableEmailError, emailRetryDelayMs, EMAIL_MAX_ATTEMPTS, EMAIL_LOCK_MS } =
  await import('../../server/utils/email-engine')

let db: ReturnType<typeof createFakeDb>
const mail = (over: any = {}) => ({
  _id: new ObjectId(),
  recipient: 'mario@esempio.it',
  from: 'MTC <invito@esempio.it>',
  subject: 'Invito',
  body_html: '<p>ciao</p>',
  asd_slug: 'circolo',
  status: 'pending',
  priority: 1,
  created_at: new Date('2026-11-28T08:00:00Z'),
  scheduled_at: new Date('2026-11-28T08:00:00Z'),
  type: 'invite',
  ...over
})

beforeEach(() => {
  send.mockReset()
  send.mockResolvedValue({ data: { id: 're_1' }, error: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.stubGlobal('emailQuota', () => ({ daily: 90, monthly: 2800 }))
  vi.stubGlobal('safeError', safeError)
  vi.stubGlobal('redactSensitive', redactSensitive)
})

describe('processEmailQueue', () => {
  it('invia e registra; chiave di idempotenza = ID dell\'email', async () => {
    const m = mail()
    db = createFakeDb({ email_queue: [m], email_logs: [] })
    const out = await processEmailQueue(db, 2)
    expect(out).toMatchObject({ processed: 1, sent: 1 })
    expect(m.status).toBe('sent')
    expect(m).not.toHaveProperty('locked_at')
    expect(db.data.email_logs).toHaveLength(1)
    expect(send.mock.calls[0][1]).toEqual({ idempotencyKey: `email-queue-${m._id}` })
  })

  it('due elaborazioni contemporanee non inviano due volte la stessa email', async () => {
    db = createFakeDb({ email_queue: [mail()], email_logs: [] })
    // Resend "lento": la seconda elaborazione parte mentre la prima sta inviando
    let release: () => void = () => {}
    send.mockImplementationOnce(() => new Promise(r => { release = () => r({ data: { id: 'x' }, error: null }) }))
    const first = processEmailQueue(db, 2)
    await new Promise(r => setTimeout(r, 0))
    const second = await processEmailQueue(db, 2)
    release()
    await first
    expect(second.processed).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('errore temporaneo: torna in coda più tardi, con il tentativo contato', async () => {
    const m = mail()
    db = createFakeDb({ email_queue: [m], email_logs: [] })
    send.mockResolvedValueOnce({ data: null, error: { name: 'rate_limit_exceeded', message: 'troppe richieste per mario@esempio.it', statusCode: 429 } })
    const before = Date.now()
    await processEmailQueue(db, 2)
    expect(m).toMatchObject({ status: 'pending', attempts: 1 })
    expect(m.scheduled_at.getTime()).toBeGreaterThanOrEqual(before + emailRetryDelayMs(1) - 1000)
    // il messaggio salvato nel DB non contiene l'email
    expect((m as any).last_error).toContain('rate_limit_exceeded')
    expect((m as any).last_error).not.toContain('mario@')
    // non ancora: è programmata più avanti
    expect((await processEmailQueue(db, 2)).processed).toBe(0)
  })

  it('errore sui dati (indirizzo non valido): subito \'failed\'', async () => {
    const m = mail()
    db = createFakeDb({ email_queue: [m], email_logs: [] })
    send.mockResolvedValueOnce({ data: null, error: { name: 'validation_error', message: 'invalid to', statusCode: 422 } })
    await processEmailQueue(db, 2)
    expect(m).toMatchObject({ status: 'failed', attempts: 1 })
  })

  it('dopo EMAIL_MAX_ATTEMPTS tentativi: \'failed\'', async () => {
    const m = mail({ attempts: EMAIL_MAX_ATTEMPTS - 1 })
    db = createFakeDb({ email_queue: [m], email_logs: [] })
    send.mockRejectedValueOnce(new Error('rete giù'))
    await processEmailQueue(db, 2)
    expect(m).toMatchObject({ status: 'failed', attempts: EMAIL_MAX_ATTEMPTS })
  })

  it('email rimasta \'sending\' (processo interrotto) torna disponibile dopo il lock', async () => {
    const stuck = mail({ status: 'sending', locked_at: new Date(Date.now() - EMAIL_LOCK_MS - 1000) })
    const fresh = mail({ status: 'sending', locked_at: new Date() })
    db = createFakeDb({ email_queue: [stuck, fresh], email_logs: [] })
    const out = await processEmailQueue(db, 2)
    expect(out.sent).toBe(1)
    expect(stuck.status).toBe('sent')
    expect(fresh.status).toBe('sending')
  })

  it('onlyId: invia solo quell\'email; priorità e quote rispettate', async () => {
    const older = mail({ created_at: new Date('2026-11-01T00:00:00Z') })
    const target = mail()
    const low = mail({ priority: 2 })
    db = createFakeDb({ email_queue: [older, target, low], email_logs: [] })
    await processEmailQueue(db, 1, target._id)
    expect(target.status).toBe('sent')
    expect(older.status).toBe('pending')
    expect(low.status).toBe('pending')

    vi.stubGlobal('emailQuota', () => ({ daily: 1, monthly: 2800 }))
    expect((await processEmailQueue(db, 2)).status).toBe('daily_limit_reached')
  })
})

describe('regole dei tentativi', () => {
  it('errori definitivi e temporanei', () => {
    expect(isRetryableEmailError({ name: 'validation_error' })).toBe(false)
    expect(isRetryableEmailError({ name: 'invalid_from_address' })).toBe(false)
    expect(isRetryableEmailError({ name: 'rate_limit_exceeded' })).toBe(true)
    expect(isRetryableEmailError({ name: 'missing_api_key' })).toBe(true)
    expect(isRetryableEmailError(new Error('ECONNRESET'))).toBe(true)
  })
  it('attese crescenti: 5 min, 15 min, 45 min...', () => {
    expect([1, 2, 3].map(n => emailRetryDelayMs(n) / 60000)).toEqual([5, 15, 45])
  })
})
