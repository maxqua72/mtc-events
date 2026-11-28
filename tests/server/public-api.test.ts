// tests/server/public-api.test.ts
// Le API pubbliche restituiscono solo i campi in whitelist (server/utils/public-fields.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { createFakeDb, fakeEvent } from '../helpers/fake-db'
import {
  PUBLIC_ASD_FIELDS,
  PUBLIC_EVENT_FIELDS,
  toPublicAsd,
  toPublicEvent
} from '../../server/utils/public-fields'
import asdHandler from '../../server/api/asd/[slug].get'
import eventHandler from '../../server/api/events/[id].get'

// Campi che non devono mai uscire da un'API pubblica (alcuni realmente presenti
// nei documenti, altri arrivati con il body del client o copiati dai generatori)
const SECRET_ASD = {
  managers: [{ email: 'mgr@example.org', manager_token: 'ABCDEFGHI' }],
  manager_token: 'ABCDEFGHI',
  invite_token: 'tok',
  fcm_tokens: ['fcm-1'],
  notes: 'interne',
  created_at: new Date(),
  updated_at: new Date()
}
const SECRET_EVENT = {
  association_id: new ObjectId(),
  generator_id: new ObjectId(),
  recurrence: { days_of_week: [1] },
  status: 'active',
  internal_notes: 'solo per il manager',
  created_by: 'mgr@example.org',
  created_at: new Date(),
  updated_at: new Date()
}

const asdId = new ObjectId()
const asd = {
  _id: asdId,
  name: 'Circolo',
  slug: 'circolo',
  theme_color: '#000000',
  logo_url: '/api/assets/abc',
  icon_192_url: '/api/assets/i192',
  has_members: true,
  ...SECRET_ASD
}
const published = {
  _id: new ObjectId(),
  title: 'Torneo',
  is_published: true,
  start_date: new Date('2026-12-01'),
  location: 'Sede',
  contact_email: 'info@circolo.example',
  program: [{ date: '2026-12-01', description: 'Turno 1' }],
  ...SECRET_EVENT,
  association_id: asdId
}
const draft = { ...published, _id: new ObjectId(), title: 'Bozza', is_published: false }

const routerParams = (params: Record<string, string>) =>
  vi.stubGlobal('getRouterParam', (_e: any, name: string) => params[name])

describe('whitelist dei campi', () => {
  it('toPublicAsd tiene solo i campi pubblici', () => {
    const out = toPublicAsd(asd)!
    expect(Object.keys(out).every(k => (PUBLIC_ASD_FIELDS as readonly string[]).includes(k))).toBe(true)
    expect(out).toMatchObject({ name: 'Circolo', slug: 'circolo', logo_url: '/api/assets/abc', has_members: true })
    for (const key of Object.keys(SECRET_ASD)) expect(out).not.toHaveProperty(key)
  })

  it('toPublicEvent tiene solo i campi pubblici', () => {
    const out = toPublicEvent(published)!
    expect(Object.keys(out).every(k => (PUBLIC_EVENT_FIELDS as readonly string[]).includes(k))).toBe(true)
    expect(out).toMatchObject({ title: 'Torneo', location: 'Sede', contact_email: 'info@circolo.example' })
    expect(out.program).toEqual(published.program)
    for (const key of Object.keys(SECRET_EVENT)) expect(out).not.toHaveProperty(key)
  })

  it('non aggiunge campi assenti e accetta null', () => {
    expect(toPublicEvent({ _id: 1, title: 'x' })).toEqual({ _id: 1, title: 'x' })
    expect(toPublicAsd(null)).toBeNull()
  })
})

describe('GET /api/asd/{slug}', () => {
  beforeEach(() => {
    vi.stubGlobal('getDb', async () => createFakeDb({ associations: [asd] }))
    vi.stubGlobal('toPublicAsd', toPublicAsd)
  })

  it('restituisce l\'ASD senza campi riservati', async () => {
    routerParams({ slug: 'circolo' })
    const out: any = await (asdHandler as any)(fakeEvent('/api/asd/circolo'))
    expect(out.name).toBe('Circolo')
    for (const key of Object.keys(SECRET_ASD)) expect(out).not.toHaveProperty(key)
  })

  it('404 per uno slug inesistente', async () => {
    routerParams({ slug: 'nessuno' })
    await expect((asdHandler as any)(fakeEvent('/api/asd/nessuno'))).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('GET /api/events/{id}', () => {
  let canManage = false
  beforeEach(() => {
    canManage = false
    vi.stubGlobal('getDb', async () => createFakeDb({ events: [published, draft], associations: [asd] }))
    vi.stubGlobal('toPublicEvent', toPublicEvent)
    vi.stubGlobal('getSessionDbUser', async () => null)
    vi.stubGlobal('canManageAsd', async () => canManage)
  })

  it('evento pubblicato: solo campi pubblici', async () => {
    routerParams({ id: published._id.toHexString() })
    const out: any = await (eventHandler as any)(fakeEvent('/api/events/x'))
    expect(out.title).toBe('Torneo')
    for (const key of Object.keys(SECRET_EVENT)) expect(out).not.toHaveProperty(key)
  })

  it('bozza: 404 per chi non gestisce l\'ASD', async () => {
    routerParams({ id: draft._id.toHexString() })
    await expect((eventHandler as any)(fakeEvent('/api/events/x'))).rejects.toMatchObject({ statusCode: 404 })
  })

  it('bozza: visibile al manager, comunque con i soli campi pubblici', async () => {
    canManage = true
    routerParams({ id: draft._id.toHexString() })
    const out: any = await (eventHandler as any)(fakeEvent('/api/events/x'))
    expect(out.title).toBe('Bozza')
    expect(out).not.toHaveProperty('internal_notes')
  })

  it('400 per un ID non valido', async () => {
    routerParams({ id: 'non-un-id' })
    await expect((eventHandler as any)(fakeEvent('/api/events/x'))).rejects.toMatchObject({ statusCode: 400 })
  })
})
