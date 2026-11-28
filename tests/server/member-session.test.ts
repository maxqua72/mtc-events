// tests/server/member-session.test.ts
// Il socio è riconosciuto dalla sessione (secure.memberships[slug]), mai da un'email del client.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { defu } from 'defu'
import { getRouterParam } from 'h3'
import { createFakeDb } from '../helpers/fake-db'
import * as memberSession from '../../server/utils/member-session'
import * as validation from '../../server/utils/validation'
import * as fcmTokens from '../../server/utils/fcm-tokens'
import { decrypt, encrypt, maskEmail } from '../../server/utils/crypto-utils'
import { getClientIp, memoryRateLimitStore, withRateLimit, RATE_LIMITS } from '../../server/utils/rate-limit'
import joinHandler from '../../server/api/asd/[slug]/join.post'
import syncStatus from '../../server/api/asd/[slug]/sync-status.get'
import syncFcm from '../../server/api/asd/[slug]/sync-fcm-token.post'
import testPush from '../../server/api/manager/[slug]/send-test-push.post'

const asdA = { _id: new ObjectId(), slug: 'circolo-a', name: 'A' }
const asdB = { _id: new ObjectId(), slug: 'circolo-b', name: 'B' }
const memberA = { _id: new ObjectId(), association_id: asdA._id, name: 'Mario', email: encrypt('mario@esempio.it'), status: 'active', short_token: 'ABCDEF', join_token: 'uuid-a', fcm_tokens: [] as string[], expiry_date: new Date('2027-01-01') }
const memberB = { _id: new ObjectId(), association_id: asdB._id, name: 'Bruno', email: encrypt('bruno@esempio.it'), status: 'active', short_token: 'GHJKLM', join_token: 'uuid-b', fcm_tokens: ['token-di-bruno-0123456789'] }
const manager = { _id: new ObjectId(), email: 'mgr@esempio.it', fcm_tokens: [] as string[] }

let db: ReturnType<typeof createFakeDb>
let session: any
let body: any
const sendEach = vi.fn(async (messages: any[]) => ({ successCount: messages.length, failureCount: 0, responses: [] }))

const statusOf = async (p: Promise<unknown>) => {
  try { await p } catch (e: any) { return e.statusCode }
  return 200
}

const ev = (slug: string, headers: Record<string, string> = {}) => ({
  path: '/api/x',
  context: { params: { slug }, authAsd: [asdA, asdB].find(a => a.slug === slug) },
  node: { req: { headers, socket: { remoteAddress: '203.0.113.5' } }, res: { setHeader: () => {} } }
}) as any

beforeEach(() => {
  session = {}
  body = {}
  sendEach.mockClear()
  db = createFakeDb({
    associations: [{ ...asdA }, { ...asdB }],
    memberships: [{ ...memberA, fcm_tokens: [] }, { ...memberB, fcm_tokens: [...memberB.fcm_tokens] }],
    users: [{ ...manager, fcm_tokens: [] }]
  })
  const store = memoryRateLimitStore()
  vi.stubGlobal('getDb', async () => db)
  vi.stubGlobal('getRouterParam', getRouterParam)
  vi.stubGlobal('readBody', async () => body)
  vi.stubGlobal('getUserSession', async () => session)
  // come nuxt-auth-utils: i nuovi dati si uniscono a quelli già in sessione
  vi.stubGlobal('setUserSession', async (_e: any, data: any) => { session = defu(data, session) })
  for (const [name, fn] of Object.entries({ ...memberSession, ...validation, ...fcmTokens })) vi.stubGlobal(name, fn)
  vi.stubGlobal('validateBody', async (_e: any, schema: any) => validation.validateData(body, schema))
  vi.stubGlobal('decrypt', decrypt)
  vi.stubGlobal('maskEmail', maskEmail)
  vi.stubGlobal('getClientIp', getClientIp)
  vi.stubGlobal('RATE_LIMITS', RATE_LIMITS)
  vi.stubGlobal('withRateLimit', (e: any, r: any, fn: any) => withRateLimit(e, r, fn, { store }))
  vi.stubGlobal('getPublicBaseUrl', () => 'https://eventi.esempio.it')
  vi.stubGlobal('fbMessaging', { sendEach })
})

const legal = { docs: { terms: { v: '1.0', h: 'x' } } }

describe('attivazione del socio (join)', () => {
  it('con il codice giusto la tessera entra nella sessione, nella parte secure', async () => {
    body = { id: String(memberA._id), role: 'MEMBER', t: 'ABCDEF', legal_acceptance: legal }
    await (joinHandler as any)(ev('circolo-a'))
    expect(session.secure.memberships['circolo-a']).toBe(String(memberA._id))
    expect(session.user).toBeUndefined() // il socio non diventa "loggato" come admin/manager
  })

  it('si aggiunge a una sessione manager esistente senza toccarla', async () => {
    session = { user: { id: String(manager._id) } }
    body = { id: String(memberA._id), role: 'MEMBER', t: 'uuid-a', legal_acceptance: legal }
    await (joinHandler as any)(ev('circolo-a'))
    expect(session.user.id).toBe(String(manager._id))
    expect(session.secure.memberships['circolo-a']).toBe(String(memberA._id))
  })

  it('codice sbagliato: 401 e niente sessione', async () => {
    body = { id: String(memberA._id), role: 'MEMBER', t: 'ZZZZZZ', legal_acceptance: legal }
    expect(await statusOf((joinHandler as any)(ev('circolo-a')))).toBe(401)
    expect(session.secure).toBeUndefined()
  })

  it('l\'IP del consenso legale non si fida di X-Forwarded-For', async () => {
    body = { id: String(memberA._id), role: 'MEMBER', t: 'ABCDEF', legal_acceptance: legal }
    await (joinHandler as any)(ev('circolo-a', { 'x-forwarded-for': '1.1.1.1' }))
    expect(db.data.memberships[0].legal_acceptance.ip).toBe('203.0.113.5')
  })
})

describe('GET /api/asd/{slug}/sync-status', () => {
  it('senza sessione: non attivo, anche mandando l\'email nell\'header', async () => {
    const out = await (syncStatus as any)(ev('circolo-a', { 'x-user-email': 'mario@esempio.it' }))
    expect(out).toEqual({ active: false })
  })

  it('con la tessera in sessione: profilo con email mascherata', async () => {
    session = { secure: { memberships: { 'circolo-a': String(memberA._id) } } }
    const out = await (syncStatus as any)(ev('circolo-a'))
    expect(out.active).toBe(true)
    expect(out.profile).toMatchObject({ id_membership: String(memberA._id), name: 'Mario', role: 'MEMBER' })
    expect(out.profile.email).toBe(maskEmail('mario@esempio.it'))
  })

  it('la tessera di un\'ASD non vale per un\'altra, nemmeno forzando l\'ID in sessione', async () => {
    session = { secure: { memberships: { 'circolo-a': String(memberB._id) } } }
    expect((await (syncStatus as any)(ev('circolo-a'))).active).toBe(false)
  })

  it('tessera disattivata dal manager: il socio perde subito l\'accesso', async () => {
    db.data.memberships[0].status = 'inactive'
    session = { secure: { memberships: { 'circolo-a': String(memberA._id) } } }
    expect((await (syncStatus as any)(ev('circolo-a'))).active).toBe(false)
  })
})

describe('POST /api/asd/{slug}/sync-fcm-token', () => {
  const TOKEN = 'nuovo-token-dispositivo-0123456789'

  it('socio in sessione: il token va sulla sua tessera; l\'email nel body è ignorata', async () => {
    session = { secure: { memberships: { 'circolo-a': String(memberA._id) } } }
    body = { token: TOKEN, email: 'bruno@esempio.it' }
    expect((await (syncFcm as any)(ev('circolo-a'))).target).toBe('member')
    expect(db.data.memberships[0].fcm_tokens).toEqual([TOKEN])
    expect(db.data.memberships[1].fcm_tokens).toEqual(memberB.fcm_tokens)
  })

  it('manager con login: il token va sul suo utente', async () => {
    session = { user: { id: String(manager._id) } }
    body = { token: TOKEN }
    expect((await (syncFcm as any)(ev('circolo-a'))).target).toBe('manager')
    expect(db.data.users[0].fcm_tokens).toEqual([TOKEN])
  })

  it('senza sessione: 401 (prima bastava l\'email di un altro per ricevere le sue notifiche)', async () => {
    body = { token: TOKEN, email: 'mario@esempio.it' }
    expect(await statusOf((syncFcm as any)(ev('circolo-a')))).toBe(401)
    expect(db.data.memberships[0].fcm_tokens).toEqual([])
  })

  it('token mancante o non stringa: 400', async () => {
    session = { secure: { memberships: { 'circolo-a': String(memberA._id) } } }
    body = { token: { $ne: null } }
    expect(await statusOf((syncFcm as any)(ev('circolo-a')))).toBe(400)
  })
})

describe('POST /api/manager/{slug}/send-test-push', () => {
  it('socio dell\'ASD scelto per ID: invio ai suoi dispositivi', async () => {
    db.data.memberships[0].fcm_tokens = ['tok-a-0123456789']
    body = { membership_id: String(memberA._id), title: 'Prova', body: 'Ciao' }
    const out = await (testPush as any)(ev('circolo-a'))
    expect(out.success).toBe(true)
    expect(sendEach.mock.calls[0][0][0].token).toBe('tok-a-0123456789')
  })

  it('socio di un\'altra ASD: 404, nessun invio', async () => {
    body = { membership_id: String(memberB._id), body: 'Ciao' }
    expect(await statusOf((testPush as any)(ev('circolo-a')))).toBe(404)
    expect(sendEach).not.toHaveBeenCalled()
  })
})
