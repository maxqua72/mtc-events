// tests/server/asd-lifecycle.test.ts
// Archiviazione delle ASD (al posto della cancellazione) e chiusura delle tessere dei soci.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { getRouterParam } from 'h3'
import { createFakeDb } from '../helpers/fake-db'
import * as validation from '../../server/utils/validation'
import * as lifecycle from '../../server/utils/asd-lifecycle'
import { getSessionMembership } from '../../server/utils/member-session'
import { requireAsdManager } from '../../server/utils/auth'
import { toPublicAsd, toPublicEvent } from '../../server/utils/public-fields'
import asdGet from '../../server/api/asd/[slug].get'
import eventGet from '../../server/api/events/[id].get'
import archiveAsd from '../../server/api/admin/associations/[id]/archive.post'
import restoreAsd from '../../server/api/admin/associations/[id]/restore.post'
import closeMember from '../../server/api/manager/[slug]/memberships/[id]/close.post'

const { closeMembership, archivedAsdIds } = lifecycle
const DAY = 864e5

const active = { _id: new ObjectId(), slug: 'attiva', name: 'Attiva' }
const archived = { _id: new ObjectId(), slug: 'archiviata', name: 'Archiviata', archived_at: new Date('2026-11-01') }
let db: ReturnType<typeof createFakeDb>

const statusOf = async (p: Promise<unknown>) => { try { await p } catch (e: any) { return e.statusCode } return 200 }
const ev = (params: Record<string, string>, extra: any = {}) =>
  ({ path: '/x', context: { params, ...extra }, node: { req: { headers: {} }, res: {} } }) as any

beforeEach(() => {
  db = createFakeDb({
    associations: [{ ...active }, { ...archived }],
    events: [{ _id: new ObjectId(), title: 'Torneo', is_published: true, association_id: archived._id }],
    memberships: []
  })
  vi.stubGlobal('getDb', async () => db)
  vi.stubGlobal('getRouterParam', getRouterParam)
  for (const [name, fn] of Object.entries({ ...validation, ...lifecycle })) vi.stubGlobal(name, fn)
  vi.stubGlobal('toPublicAsd', toPublicAsd)
  vi.stubGlobal('toPublicEvent', toPublicEvent)
  vi.stubGlobal('getSessionDbUser', async () => null)
  vi.stubGlobal('canManageAsd', async () => false)
})

describe('ASD archiviata', () => {
  it('non è più visibile al pubblico, né lei né i suoi eventi', async () => {
    expect(await statusOf((asdGet as any)(ev({ slug: 'archiviata' })))).toBe(404)
    expect(await statusOf((asdGet as any)(ev({ slug: 'attiva' })))).toBe(200)
    expect(await statusOf((eventGet as any)(ev({ id: String(db.data.events[0]._id) })))).toBe(404)
  })

  it('i manager non la gestiscono più; l\'admin sì', async () => {
    // manager di entrambe le ASD (users.managed_asds), poi admin
    const manager: any = { _id: new ObjectId(), is_admin: false, managed_asds: [{ asd_slug: 'attiva' }, { asd_slug: 'archiviata' }] }
    db.data.users = [manager]
    db.data.managers = []
    vi.stubGlobal('getUserSession', async () => ({ user: { id: String(manager._id) } }))
    await expect(requireAsdManager(ev({}), 'archiviata')).rejects.toMatchObject({ statusCode: 403 })
    await expect(requireAsdManager(ev({}), 'attiva')).resolves.toMatchObject({ asd: { slug: 'attiva' } })
    manager.is_admin = true
    await expect(requireAsdManager(ev({}), 'archiviata')).resolves.toMatchObject({ asd: { slug: 'archiviata' } })
  })

  it('archiviare e riattivare non cancella nulla', async () => {
    const out = await (archiveAsd as any)(ev({ id: String(active._id) }, { authUser: { _id: 'admin' } }))
    expect(out.success).toBe(true)
    const doc = db.data.associations[0]
    expect(doc.archived_at).toBeInstanceOf(Date)
    expect(doc.archived_by).toBe('admin')
    // ri-archiviare non cambia la data
    const when = doc.archived_at
    expect((await (archiveAsd as any)(ev({ id: String(active._id) }, { authUser: {} }))).alreadyArchived).toBe(true)
    expect(doc.archived_at).toBe(when)

    await (restoreAsd as any)(ev({ id: String(active._id) }))
    expect(doc).not.toHaveProperty('archived_at')
    expect(db.data.events).toHaveLength(1)
    expect(await statusOf((archiveAsd as any)(ev({ id: String(new ObjectId()) }, { authUser: {} })))).toBe(404)
  })

  it('archivedAsdIds: ID come ObjectId e come stringa (generatori storici)', async () => {
    const ids = await archivedAsdIds(db)
    expect(ids.map(String)).toEqual([String(archived._id), String(archived._id)])
  })
})

describe('chiusura della tessera', () => {
  const asd = { _id: new ObjectId(), slug: 'circolo' }

  it('la validità finisce ora; la tessera resta', async () => {
    const m = { _id: new ObjectId(), association_id: asd._id, expiry_date: new Date(Date.now() + 100 * DAY), status: 'active' }
    db.data.memberships.push(m)
    const now = new Date()
    expect(await closeMembership(db, asd, m._id, now)).toEqual({ closed: true })
    expect(m.expiry_date).toBe(now)
    expect((m as any).closed_at).toBe(now)
    expect(db.data.memberships).toHaveLength(1)
  })

  it('una tessera già scaduta non viene allungata', async () => {
    const past = new Date(Date.now() - 10 * DAY)
    const m = { _id: new ObjectId(), association_id: asd._id, expiry_date: past }
    db.data.memberships.push(m)
    expect(await closeMembership(db, asd, m._id)).toEqual({ closed: false, alreadyExpired: true })
    expect(m.expiry_date).toBe(past)
  })

  it('socio di un\'altra ASD: 404 (anche dall\'API del manager)', async () => {
    const m = { _id: new ObjectId(), association_id: new ObjectId(), expiry_date: new Date(Date.now() + DAY) }
    db.data.memberships.push(m)
    await expect(closeMembership(db, asd, m._id)).rejects.toMatchObject({ statusCode: 404 })
    expect(await statusOf((closeMember as any)(ev({ slug: 'circolo', id: String(m._id) }, { authAsd: asd })))).toBe(404)
  })

  it('tessera chiusa o scaduta: il socio torna visitatore; rinnovata: riconosciuto di nuovo', async () => {
    const m: any = { _id: new ObjectId(), association_id: asd._id, status: 'active', expiry_date: new Date(Date.now() + DAY) }
    db.data.memberships.push(m)
    vi.stubGlobal('getUserSession', async () => ({ secure: { memberships: { circolo: String(m._id) } } }))
    expect(await getSessionMembership(ev({}), asd)).toBe(m)
    await closeMembership(db, asd, m._id)
    expect(await getSessionMembership(ev({}), asd)).toBeNull()
    m.expiry_date = new Date(Date.now() + 365 * DAY) // rinnovo dal pannello
    expect(await getSessionMembership(ev({}), asd)).toBe(m)
  })
})
