// tests/server/blind-index.test.ts
// Impronta deterministica dell'email (blind index) e suo uso nelle API.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHmac, hkdfSync } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { defu } from 'defu'
import { getRouterParam } from 'h3'
import { createFakeDb } from '../helpers/fake-db'
import { BLIND_INDEX_INFO, emailBlindIndex, normalizeEmail, pickOwnMembership, resetBlindIndexKey } from '../../server/utils/blind-index'
import * as validation from '../../server/utils/validation'
import * as memberSession from '../../server/utils/member-session'
import { encrypt } from '../../server/utils/crypto-utils'
import membershipPost from '../../server/api/manager/[slug]/memberships/index.post'

const savedKey = process.env.BLIND_INDEX_KEY
afterEach(() => {
  if (savedKey === undefined) delete process.env.BLIND_INDEX_KEY
  else process.env.BLIND_INDEX_KEY = savedKey
  resetBlindIndexKey()
})

describe('emailBlindIndex', () => {
  it('deterministica e indipendente da maiuscole e spazi', () => {
    expect(emailBlindIndex(' Mario@Esempio.IT ')).toBe(emailBlindIndex('mario@esempio.it'))
    expect(emailBlindIndex('mario@esempio.it')).toMatch(/^[0-9a-f]{64}$/)
    expect(emailBlindIndex('mario@esempio.it')).not.toBe(emailBlindIndex('maria@esempio.it'))
    expect(normalizeEmail('  A@B.it ')).toBe('a@b.it')
  })

  it('senza BLIND_INDEX_KEY: HMAC con chiave derivata da ENCRYPTION_KEY (come la migrazione 001)', () => {
    delete process.env.BLIND_INDEX_KEY
    resetBlindIndexKey()
    const key = Buffer.from(hkdfSync('sha256', Buffer.from(process.env.ENCRYPTION_KEY!, 'utf8'), Buffer.alloc(0), BLIND_INDEX_INFO, 32))
    const expected = createHmac('sha256', key).update('mario@esempio.it').digest('hex')
    expect(emailBlindIndex('Mario@esempio.it')).toBe(expected)
    // non è un semplice hash dell'email
    expect(emailBlindIndex('mario@esempio.it')).not.toBe(createHmac('sha256', '').update('mario@esempio.it').digest('hex'))
  })

  it('con BLIND_INDEX_KEY: chiave esplicita (impronte diverse); troppo corta = errore', () => {
    const derived = emailBlindIndex('mario@esempio.it')
    process.env.BLIND_INDEX_KEY = 'k'.repeat(32)
    resetBlindIndexKey()
    expect(emailBlindIndex('mario@esempio.it')).toBe(createHmac('sha256', 'k'.repeat(32)).update('mario@esempio.it').digest('hex'))
    expect(emailBlindIndex('mario@esempio.it')).not.toBe(derived)
    process.env.BLIND_INDEX_KEY = 'corta'
    resetBlindIndexKey()
    expect(() => emailBlindIndex('x@y.it')).toThrow(/32 caratteri/)
  })
})

describe('POST /api/manager/{slug}/memberships con l\'impronta', () => {
  const asd = { _id: new ObjectId(), slug: 'circolo' }
  const other = { _id: new ObjectId(), slug: 'altro' }
  let db: ReturnType<typeof createFakeDb>
  let body: any
  const base = { name: 'Mario', surname: 'Rossi', start_date: '2026-01-01', expiry_date: '2026-12-31' }

  beforeEach(() => {
    resetBlindIndexKey()
    const existing = { _id: new ObjectId(), association_id: asd._id, name: 'Già socio', email: encrypt('mario@esempio.it'), email_hash: emailBlindIndex('mario@esempio.it') }
    const inOtherAsd = { _id: new ObjectId(), association_id: other._id, name: 'Altro', email: encrypt('anna@esempio.it'), email_hash: emailBlindIndex('anna@esempio.it') }
    db = createFakeDb({ memberships: [existing, inOtherAsd] })
    vi.stubGlobal('getDb', async () => db)
    for (const [name, fn] of Object.entries(validation)) vi.stubGlobal(name, fn)
    vi.stubGlobal('validateBody', async (_e: any, schema: any) => validation.validateData(body, schema))
    vi.stubGlobal('encrypt', encrypt)
    vi.stubGlobal('emailBlindIndex', emailBlindIndex)
    vi.stubGlobal('generateUniqueShortToken', async () => 'ABCDEF')
  })

  const ev = () => ({ path: '/x', context: { params: { slug: asd.slug }, authAsd: asd } }) as any
  const statusOf = async (p: Promise<unknown>) => { try { await p } catch (e: any) { return e.statusCode } return 200 }

  it('stessa email di un altro socio dell\'ASD (genitore e figlio): ammessa, stessa impronta', async () => {
    body = { ...base, name: 'Figlio', email: ' MARIO@esempio.it' }
    const out = await (membershipPost as any)(ev())
    const created = db.data.memberships.find(m => String(m._id) === String(out.id))!
    expect(db.data.memberships).toHaveLength(3)
    expect(created.email_hash).toBe(db.data.memberships[0].email_hash)
  })

  it('la stessa email in un\'altra ASD è ammessa; la nuova tessera ha email_hash', async () => {
    body = { ...base, email: 'anna@esempio.it' }
    const out = await (membershipPost as any)(ev())
    const created = db.data.memberships.find(m => String(m._id) === String(out.id))!
    expect(created.email_hash).toBe(emailBlindIndex('anna@esempio.it'))
    expect(created.email).not.toContain('anna')
  })

  it('modifica dell\'email: l\'impronta viene ricalcolata', async () => {
    const existing = db.data.memberships[0]
    body = { ...base, _id: String(existing._id), email: 'nuova@esempio.it' }
    expect(await statusOf((membershipPost as any)(ev()))).toBe(200)
    expect(existing.email_hash).toBe(emailBlindIndex('nuova@esempio.it'))
  })

  it('pickOwnMembership: l\'unica tessera, oppure l\'unica con lo stesso nome, altrimenti nessuna', () => {
    const padre = { name: 'Mario' }
    const figlio = { name: 'Luca' }
    expect(pickOwnMembership([padre], 'Chiunque')).toBe(padre)
    expect(pickOwnMembership([padre, figlio], ' mario ')).toBe(padre)
    expect(pickOwnMembership([padre, figlio], 'Giulia')).toBeNull()
    expect(pickOwnMembership([padre, { name: 'Mario' }], 'Mario')).toBeNull()
    expect(pickOwnMembership([], 'Mario')).toBeNull()
  })
})

describe('verify-token del manager che è anche socio', () => {
  it('trova la sua tessera (anche se l\'email è condivisa con il figlio) e la mette in sessione', async () => {
    const asd = { _id: new ObjectId(), slug: 'circolo', name: 'Circolo' }
    const user = { _id: new ObjectId(), email: 'mgr@esempio.it', name: 'Mgr' }
    const card = { _id: new ObjectId(), association_id: asd._id, name: 'Mgr', status: 'active', email: encrypt('mgr@esempio.it'), email_hash: emailBlindIndex('mgr@esempio.it'), start_date: new Date(), expiry_date: new Date() }
    // il figlio usa la stessa email del manager
    const childCard = { ...card, _id: new ObjectId(), name: 'Figlio' }
    const db = createFakeDb({
      associations: [asd],
      managers: [{ _id: new ObjectId(), user_id: user._id, association_id: asd._id, manager_token: 'ABCDEFGHJ' }],
      users: [user],
      memberships: [childCard, card]
    })
    let session: any = {}
    vi.stubGlobal('getDb', async () => db)
    vi.stubGlobal('getRouterParam', getRouterParam)
    vi.stubGlobal('getQuery', () => ({ t: 'ABC-DEF-GHJ' }))
    vi.stubGlobal('getClientIp', () => '203.0.113.5')
    vi.stubGlobal('RATE_LIMITS', { accessCode: () => [] })
    vi.stubGlobal('withRateLimit', (_e: any, _r: any, fn: any) => fn())
    vi.stubGlobal('maskEmail', (e: string) => e)
    vi.stubGlobal('encrypt', encrypt)
    vi.stubGlobal('emailBlindIndex', emailBlindIndex)
    vi.stubGlobal('pickOwnMembership', pickOwnMembership)
    vi.stubGlobal('getUserSession', async () => session)
    vi.stubGlobal('setUserSession', async (_e: any, data: any) => { session = defu(data, session) })
    for (const [name, fn] of Object.entries({ ...memberSession, ...validation })) vi.stubGlobal(name, fn)

    const { default: verifyToken } = await import('../../server/api/asd/[slug]/verify-token.get')
    const out: any = await (verifyToken as any)({ path: '/x', context: { params: { slug: 'circolo' } }, node: { req: { headers: {} }, res: {} } })
    expect(out.id_membership).toBe(String(card._id))
    expect(session.secure.memberships.circolo).toBe(String(card._id))
    expect(session.user.id).toBe(String(user._id))
  })
})
