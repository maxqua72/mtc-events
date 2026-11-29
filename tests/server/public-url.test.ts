// tests/server/public-url.test.ts
// Link dalla configurazione (PUBLIC_BASE_URL), mittenti, quote, HTML delle email con escaping.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { createFakeDb } from '../helpers/fake-db'
import * as publicUrlUtils from '../../server/utils/public-url'
import * as templates from '../../server/utils/email-templates'
import * as validation from '../../server/utils/validation'
import { encrypt, decrypt } from '../../server/utils/crypto-utils'
import { showToken } from '../../server/utils/short-token'
import { nextSendTime } from '../../server/utils/email-engine'
import memberInvite from '../../server/api/manager/[slug]/memberships/[id]/send-invite.post'

const { getPublicBaseUrl, joinUrl, emailSender, emailQuota, safeDisplayName } = publicUrlUtils
const { escapeHtml, buildManagerInviteEmail, buildMemberInviteEmail } = templates

const ENV_KEYS = ['PUBLIC_BASE_URL', 'NODE_ENV', 'EMAIL_FROM_DOMAIN', 'EMAIL_DAILY_LIMIT', 'EMAIL_MONTHLY_LIMIT', 'RESEND_TEST_RECIPIENT']
const saved: Record<string, string | undefined> = {}
beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k]
  for (const k of ENV_KEYS) delete process.env[k]
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

const statusOf = (fn: () => unknown) => {
  try { fn() } catch (e: any) { return e.statusCode }
  return 200
}

describe('PUBLIC_BASE_URL', () => {
  it('in sviluppo, se manca, vale http://localhost:3000', () => {
    process.env.NODE_ENV = 'development'
    expect(getPublicBaseUrl()).toBe('http://localhost:3000')
  })

  it('in produzione è obbligatorio: 503 se manca o non è http(s)', () => {
    process.env.NODE_ENV = 'production'
    expect(statusOf(() => getPublicBaseUrl())).toBe(503)
    process.env.PUBLIC_BASE_URL = 'non un url'
    expect(statusOf(() => getPublicBaseUrl())).toBe(503)
    process.env.PUBLIC_BASE_URL = 'javascript:alert(1)'
    expect(statusOf(() => getPublicBaseUrl())).toBe(503)
  })

  it('normalizza: niente / finale, niente query', () => {
    process.env.PUBLIC_BASE_URL = 'https://eventi.esempio.it/'
    expect(getPublicBaseUrl()).toBe('https://eventi.esempio.it')
    process.env.PUBLIC_BASE_URL = 'https://esempio.it/app/?x=1'
    expect(getPublicBaseUrl()).toBe('https://esempio.it/app')
  })

  it('joinUrl codifica slug e token', () => {
    process.env.PUBLIC_BASE_URL = 'https://eventi.esempio.it'
    expect(joinUrl('circolo', 'ABC-123')).toBe('https://eventi.esempio.it/circolo/join?t=ABC-123')
    expect(joinUrl('a/b', 'x&y=1')).toBe('https://eventi.esempio.it/a%2Fb/join?t=x%26y%3D1')
  })
})

describe('mittente e quote', () => {
  it('in produzione il dominio viene da PUBLIC_BASE_URL o da EMAIL_FROM_DOMAIN', () => {
    process.env.NODE_ENV = 'production'
    process.env.PUBLIC_BASE_URL = 'https://eventi.esempio.it'
    expect(emailSender('Circolo', 'invito')).toBe('"Circolo" <invito@eventi.esempio.it>')
    process.env.EMAIL_FROM_DOMAIN = 'posta.esempio.it'
    expect(emailSender('Circolo', 'sistema')).toBe('"Circolo" <sistema@posta.esempio.it>')
  })

  it('in sviluppo il mittente di prova di Resend', () => {
    expect(emailSender('Circolo', 'invito')).toBe('MTC Events <onboarding@resend.dev>')
  })

  it('il nome dell\'ASD non può alterare l\'header del mittente', () => {
    expect(safeDisplayName('Circolo" <x@evil.example>\r\nBcc: y@evil.example')).toBe('Circolo x@evil.example Bcc: y@evil.example')
    expect(safeDisplayName('')).toBe('MTC Events')
  })

  it('quote da EMAIL_DAILY_LIMIT / EMAIL_MONTHLY_LIMIT, con valori di default', () => {
    expect(emailQuota()).toEqual({ daily: 90, monthly: 2800 })
    process.env.EMAIL_DAILY_LIMIT = '50'
    process.env.EMAIL_MONTHLY_LIMIT = 'abc'
    expect(emailQuota()).toEqual({ daily: 50, monthly: 2800 })
  })

  it('nextSendTime: domani alle 9 o il 1° del mese prossimo', () => {
    const now = new Date(2026, 10, 28, 15, 0, 0)
    expect(nextSendTime(false, false, now)).toBe(now)
    expect(nextSendTime(true, false, now)).toEqual(new Date(2026, 10, 29, 9, 0, 0))
    expect(nextSendTime(true, true, now)).toEqual(new Date(2026, 11, 1, 9, 0, 0))
  })
})

describe('HTML delle email', () => {
  it('escapeHtml', () => {
    expect(escapeHtml('<b>"A" & \'B\'</b>')).toBe('&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;')
  })

  it('nomi e link non possono inserire tag o attributi', () => {
    const { html, subject } = buildManagerInviteEmail({
      name: '<img src=x onerror=alert(1)>',
      asdName: 'Circolo <script>',
      code: 'ABC-DEF-GHJ',
      joinLink: 'https://e.it/x/join?t=1" onclick="alert(1)'
    })
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('<script>')
    expect(html).toContain('href="https://e.it/x/join?t=1&quot; onclick=&quot;alert(1)"')
    expect(subject).toBe('Accesso Manager: Circolo <script>')
  })

  it('l\'oggetto resta su una riga', () => {
    const { subject } = buildMemberInviteEmail({ name: 'M', asdName: 'A\r\nBcc: x', code: 'X', joinLink: 'https://e.it', qrImageUrl: 'https://e.it/qr' })
    expect(subject).not.toMatch(/[\r\n]/)
  })
})

describe('POST /api/manager/{slug}/memberships/{id}/send-invite', () => {
  const asd = { _id: new ObjectId(), slug: 'circolo', name: 'Circolo & Co' }
  const memberId = new ObjectId()
  let db: ReturnType<typeof createFakeDb>
  const processEmailQueue = vi.fn(async () => ({}))

  beforeEach(() => {
    process.env.PUBLIC_BASE_URL = 'https://eventi.esempio.it'
    db = createFakeDb({
      memberships: [{ _id: memberId, association_id: asd._id, name: 'Mario', email: encrypt('mario@esempio.it'), short_token: 'ABCDEF', join_token: 'uuid-1' }],
      email_queue: []
    })
    vi.stubGlobal('getDb', async () => db)
    vi.stubGlobal('readBody', async () => ({}))
    for (const [name, fn] of Object.entries({ ...validation, ...publicUrlUtils, ...templates })) vi.stubGlobal(name, fn)
    vi.stubGlobal('decrypt', decrypt)
    vi.stubGlobal('showToken', showToken)
    vi.stubGlobal('nextSendTime', nextSendTime)
    vi.stubGlobal('getEmailStats', async () => ({ dailySent: 0, dailyLimit: 90, monthlySent: 0, monthlyLimit: 2800 }))
    vi.stubGlobal('processEmailQueue', processEmailQueue)
  })

  const ev = () => ({
    path: '/x',
    context: { params: { slug: asd.slug, id: String(memberId) }, authAsd: asd },
    node: { req: { headers: { host: 'attaccante.example' } }, res: {} }
  }) as any

  it('destinatario decifrato, link dalla configurazione e non dall\'header Host', async () => {
    process.env.NODE_ENV = 'production'
    await (memberInvite as any)(ev())
    const mail = db.data.email_queue[0]
    expect(mail.recipient).toBe('mario@esempio.it')
    expect(mail.from).toBe('"Circolo & Co" <invito@eventi.esempio.it>')
    expect(mail.body_html).toContain('href="https://eventi.esempio.it/circolo/join?t=uuid-1"')
    expect(mail.body_html).toContain('https://eventi.esempio.it/api/qr/uuid-1?slug=circolo')
    expect(mail.body_html).toContain('Circolo &amp; Co')
    expect(mail.body_html).not.toContain('attaccante.example')
    expect(processEmailQueue).toHaveBeenCalled()
  })

  it('in produzione senza PUBLIC_BASE_URL: 503 e nessuna email in coda', async () => {
    process.env.NODE_ENV = 'production'
    delete process.env.PUBLIC_BASE_URL
    let status = 200
    try { await (memberInvite as any)(ev()) } catch (e: any) { status = e.statusCode }
    expect(status).toBe(503)
    expect(db.data.email_queue).toHaveLength(0)
  })
})
