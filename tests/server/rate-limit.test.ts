// tests/server/rate-limit.test.ts
// Limite ai tentativi falliti, IP del client, token casuali, policy password, login.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { createFakeDb } from '../helpers/fake-db'
import {
  RATE_LIMITS,
  assertRateLimit,
  getClientIp,
  memoryRateLimitStore,
  recordRateLimitFailure,
  resetRateLimit,
  withRateLimit,
  type RateLimitStore
} from '../../server/utils/rate-limit'
import { READABLE_ALPHABET, randomString } from '../../server/utils/token-alphabet'
import { generateShortToken } from '../../server/utils/short-token'
import { generateManagerToken } from '../../server/utils/manager-token'
import { passwordPolicyError, verifyStoredPassword } from '../../server/utils/credentials'
import { hashInternalPassword } from '../../server/utils/crypto-utils'
import loginHandler from '../../server/api/auth/login.post'
import updatePasswordHandler from '../../server/api/auth/update-password.patch'

/** Evento h3 finto con richiesta e risposta, per header e IP */
const httpEvent = ({ ip = '203.0.113.7', headers = {} as Record<string, string> } = {}) => {
  const resHeaders: Record<string, string> = {}
  return {
    path: '/api/test',
    context: {},
    node: {
      req: { headers, socket: { remoteAddress: ip } },
      res: { setHeader: (k: string, v: string) => { resHeaders[k.toLowerCase()] = v }, getHeader: (k: string) => resHeaders[k.toLowerCase()] }
    },
    resHeaders
  } as any
}

const statusOf = async (p: Promise<unknown>) => {
  try { await p } catch (e: any) { return e.statusCode }
  return 200
}

const fail = () => Promise.reject(Object.assign(new Error('x'), { statusCode: 401 }))

describe('withRateLimit', () => {
  let store: RateLimitStore
  const rules = [{ key: 'k', limit: 3, windowSec: 60 }]
  beforeEach(() => { store = memoryRateLimitStore() })

  it('blocca con 429 dopo il limite di errori, con Retry-After', async () => {
    const event = httpEvent()
    for (let i = 0; i < 3; i++) expect(await statusOf(withRateLimit(event, rules, fail, { store }))).toBe(401)
    expect(await statusOf(withRateLimit(event, rules, async () => 'ok', { store }))).toBe(429)
    expect(Number(event.resHeaders['retry-after'])).toBeGreaterThan(0)
  })

  it('i successi non consumano tentativi', async () => {
    for (let i = 0; i < 10; i++) await withRateLimit(httpEvent(), rules, async () => 'ok', { store })
    expect(await statusOf(withRateLimit(httpEvent(), rules, async () => 'ok', { store }))).toBe(200)
  })

  it('contano solo gli errori indicati (un 500 non blocca)', async () => {
    const boom = () => Promise.reject(Object.assign(new Error('x'), { statusCode: 500 }))
    for (let i = 0; i < 5; i++) await statusOf(withRateLimit(httpEvent(), rules, boom, { store }))
    expect(await statusOf(withRateLimit(httpEvent(), rules, async () => 'ok', { store }))).toBe(200)
  })

  it('la finestra scade e i tentativi ripartono', async () => {
    const t0 = new Date('2026-01-01T10:00:00Z')
    for (let i = 0; i < 3; i++) await recordRateLimitFailure(rules, store, t0)
    expect(await statusOf(assertRateLimit(httpEvent(), rules, store, new Date(t0.getTime() + 30_000)))).toBe(429)
    expect(await statusOf(assertRateLimit(httpEvent(), rules, store, new Date(t0.getTime() + 61_000)))).toBe(200)
  })

  it('resetRateLimit azzera il contatore', async () => {
    for (let i = 0; i < 3; i++) await recordRateLimitFailure(rules, store)
    await resetRateLimit(rules, store)
    expect(await statusOf(assertRateLimit(httpEvent(), rules, store))).toBe(200)
  })

  it('i limiti per IP sono separati da quelli di altri IP', async () => {
    const a = RATE_LIMITS.accessCode('198.51.100.1', 'circolo')
    const b = RATE_LIMITS.accessCode('198.51.100.2', 'circolo')
    for (let i = 0; i < 10; i++) await recordRateLimitFailure(a, store)
    expect(await statusOf(assertRateLimit(httpEvent(), a, store))).toBe(429)
    expect(await statusOf(assertRateLimit(httpEvent(), b, store))).toBe(200)
  })
})

describe('getClientIp', () => {
  it('usa il socket e ignora X-Forwarded-For se non ci sono proxy dichiarati', () => {
    const event = httpEvent({ ip: '203.0.113.7', headers: { 'x-forwarded-for': '1.1.1.1' } })
    expect(getClientIp(event, { trustProxyHops: 0, dev: false })).toBe('203.0.113.7')
  })

  it('con TRUST_PROXY_HOPS=1 prende l\'ultimo valore, scritto dal proxy', () => {
    // il client ha falsificato "1.1.1.1", il proxy ha aggiunto l'IP vero
    const event = httpEvent({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '1.1.1.1, 198.51.100.9' } })
    expect(getClientIp(event, { trustProxyHops: 1, dev: false })).toBe('198.51.100.9')
    expect(getClientIp(event, { trustProxyHops: 2, dev: false })).toBe('1.1.1.1')
  })

  it('in sviluppo senza socket usa l\'ultimo valore dell\'header', () => {
    const event = { node: { req: { headers: { 'x-forwarded-for': '1.1.1.1, ::1' }, socket: {} } } } as any
    expect(getClientIp(event, { trustProxyHops: 0, dev: true })).toBe('::1')
    expect(getClientIp(event, { trustProxyHops: 0, dev: false })).toBe('unknown')
  })
})

describe('token casuali', () => {
  it('codice socio: 6 caratteri dell\'alfabeto leggibile', () => {
    for (let i = 0; i < 200; i++) expect(generateShortToken()).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/)
  })

  it('codice manager: 9 caratteri dell\'alfabeto leggibile', () => {
    for (let i = 0; i < 200; i++) expect(generateManagerToken()).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{9}$/)
  })

  it('usa tutto l\'alfabeto e non ripete i codici', () => {
    const seen = new Set(randomString(5000).split(''))
    expect(seen.size).toBe(READABLE_ALPHABET.length)
    const codes = new Set(Array.from({ length: 1000 }, () => generateShortToken()))
    expect(codes.size).toBeGreaterThan(995)
  })
})

describe('password', () => {
  it('policy: lunghezza minima e massima, diversa dalla vecchia', () => {
    expect(passwordPolicyError('corta')).toMatch(/almeno 8/)
    expect(passwordPolicyError('x'.repeat(129))).toMatch(/massimo 128/)
    expect(passwordPolicyError('        ')).toMatch(/spazi/)
    expect(passwordPolicyError('stessa-password', 'stessa-password')).toMatch(/diversa/)
    expect(passwordPolicyError({ $ne: null })).toBe('Password non valida.')
    expect(passwordPolicyError('una-password-buona', 'vecchia')).toBeNull()
  })

  it('verifyStoredPassword accetta solo la password giusta', () => {
    const { hash, salt } = hashInternalPassword('Segreta-123')
    expect(verifyStoredPassword('Segreta-123', { password_hash: hash, salt })).toBe(true)
    expect(verifyStoredPassword('segreta-123', { password_hash: hash, salt })).toBe(false)
    expect(verifyStoredPassword('Segreta-123', {})).toBe(false)
    expect(verifyStoredPassword('Segreta-123', { password_hash: 'abcd', salt })).toBe(false)
  })
})

describe('POST /api/auth/login e PATCH /api/auth/update-password', () => {
  const PASSWORD = 'Password-di-test-1'
  const { hash, salt } = hashInternalPassword(PASSWORD)
  const user = {
    _id: new ObjectId(),
    email: 'admin@example.org',
    is_admin: true,
    credentials: { username: 'admin', password_hash: hash, salt }
  }
  let store: RateLimitStore
  let body: any
  let sessionCreated: any
  const updateOne = vi.fn(async () => ({}))
  const revokeUserSessions = vi.fn(async () => 0)

  beforeEach(() => {
    store = memoryRateLimitStore()
    sessionCreated = null
    updateOne.mockClear()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const db = createFakeDb({ users: [user] }) as any
    const realCollection = db.collection
    vi.stubGlobal('getDb', async () => ({
      collection: (name: string) => ({
        findOne: (f: any) => {
          // il fake DB confronta solo campi di primo livello
          if (f['credentials.username'] !== undefined) {
            return Promise.resolve(f['credentials.username'] === user.credentials.username ? user : null)
          }
          return realCollection(name).findOne(f)
        },
        updateOne
      })
    }))
    vi.stubGlobal('readBody', async () => body)
    vi.stubGlobal('getClientIp', getClientIp)
    vi.stubGlobal('RATE_LIMITS', RATE_LIMITS)
    vi.stubGlobal('withRateLimit', (e: any, r: any, fn: any) => withRateLimit(e, r, fn, { store }))
    vi.stubGlobal('resetRateLimit', (r: any) => resetRateLimit(r, store))
    vi.stubGlobal('verifyStoredPassword', verifyStoredPassword)
    vi.stubGlobal('passwordPolicyError', passwordPolicyError)
    vi.stubGlobal('createCredentialsSession', async (_e: any, u: any) => {
      sessionCreated = { id: u._id.toString() }
      return sessionCreated
    })
    revokeUserSessions.mockClear()
    vi.stubGlobal('getUserSession', async () => ({ id: 'sessione-corrente' }))
    vi.stubGlobal('revokeUserSessions', revokeUserSessions)
  })

  const login = (b: any, ip?: string) => { body = b; return (loginHandler as any)(httpEvent({ ip })) }
  const change = (b: any, ip?: string) => { body = b; return (updatePasswordHandler as any)(httpEvent({ ip })) }

  it('login giusto: sessione creata, niente temp_token', async () => {
    const out = await login({ username: 'admin', password: PASSWORD })
    expect(out.success).toBe(true)
    expect(sessionCreated).toEqual({ id: user._id.toString() })
  })

  it('password provvisoria: niente sessione e niente temp_token', async () => {
    const tmp = { ...user, must_change_password: true }
    vi.stubGlobal('getDb', async () => ({ collection: () => ({ findOne: async () => tmp }) }))
    const out = await login({ username: 'admin', password: PASSWORD })
    expect(out).toEqual({ must_change_password: true, email: user.email })
    expect(sessionCreated).toBeNull()
  })

  it('400 se username o password non sono stringhe (niente operatori Mongo)', async () => {
    expect(await statusOf(login({ username: { $ne: null }, password: 'x' }))).toBe(400)
    expect(await statusOf(login({ username: 'admin', password: { $gt: '' } }))).toBe(400)
    expect(await statusOf(login({}))).toBe(400)
  })

  it('dopo 5 password sbagliate dallo stesso IP: 429, anche con quella giusta', async () => {
    for (let i = 0; i < 5; i++) expect(await statusOf(login({ username: 'admin', password: 'sbagliata' }))).toBe(401)
    expect(await statusOf(login({ username: 'admin', password: PASSWORD }))).toBe(429)
    // da un altro IP l'utente entra
    expect(await statusOf(login({ username: 'admin', password: PASSWORD }, '198.51.100.20'))).toBe(200)
  })

  it('utente inesistente conta come errore', async () => {
    for (let i = 0; i < 5; i++) expect(await statusOf(login({ username: 'nessuno', password: 'x' }))).toBe(401)
    expect(await statusOf(login({ username: 'nessuno', password: 'x' }))).toBe(429)
  })

  it('cambio password: policy, password attuale, sessione aperta', async () => {
    expect(await statusOf(change({ username: 'admin', oldPassword: PASSWORD, newPassword: 'corta' }))).toBe(400)
    expect(await statusOf(change({ username: 'admin', oldPassword: PASSWORD, newPassword: PASSWORD }))).toBe(400)
    expect(await statusOf(change({ username: 'admin', oldPassword: 'sbagliata', newPassword: 'Nuova-password-1' }))).toBe(401)
    expect(updateOne).not.toHaveBeenCalled()

    const out = await change({ username: 'admin', oldPassword: PASSWORD, newPassword: 'Nuova-password-1' })
    expect(out.success).toBe(true)
    expect(updateOne).toHaveBeenCalledTimes(1)
    expect(sessionCreated).toEqual({ id: user._id.toString() })
    // le altre sessioni dell'utente (altri dispositivi) vengono chiuse, la corrente no
    expect(revokeUserSessions).toHaveBeenCalledWith(user._id, 'sessione-corrente')
  })

  it('cambio password: utente inesistente e password sbagliata danno la stessa risposta', async () => {
    let msgA = '', msgB = ''
    try { await change({ username: 'nessuno', oldPassword: 'x', newPassword: 'Nuova-password-1' }) } catch (e: any) { msgA = `${e.statusCode} ${e.statusMessage}` }
    try { await change({ username: 'admin', oldPassword: 'x', newPassword: 'Nuova-password-1' }) } catch (e: any) { msgB = `${e.statusCode} ${e.statusMessage}` }
    expect(msgA).toBe(msgB)
  })

  it('cambio password e login condividono il limite', async () => {
    for (let i = 0; i < 5; i++) await statusOf(change({ username: 'admin', oldPassword: 'x', newPassword: 'Nuova-password-1' }))
    expect(await statusOf(login({ username: 'admin', password: PASSWORD }))).toBe(429)
  })
})
