// tests/server/input-validation.test.ts
// Validazione dei body (zod), whitelist dei campi, filtro per ASD nelle query per ID.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { createFakeDb } from '../helpers/fake-db'
import * as validation from '../../server/utils/validation'
import * as eventFields from '../../server/utils/event-fields'
import { safeError } from '../../server/utils/safe-log'
import { encrypt } from '../../server/utils/crypto-utils'
import { emailBlindIndex } from '../../server/utils/blind-index'
import eventPut from '../../server/api/manager/[slug]/events/[id].put'
import eventGet from '../../server/api/manager/[slug]/events/[id].get'
import eventDelete from '../../server/api/manager/[slug]/events/[id].delete'
import eventPost from '../../server/api/manager/[slug]/events/index.post'
import publishBatch from '../../server/api/manager/[slug]/events/publish-batch.post'
import generatorPatch from '../../server/api/manager/[slug]/generators/[id]/index.patch'
import generatorDelete from '../../server/api/manager/[slug]/generators/[id]/index.delete'
import membershipPost from '../../server/api/manager/[slug]/memberships/index.post'
import asdPut from '../../server/api/admin/associations/[id].put'

const { eventSchema, membershipSchema, asdUpdateSchema, legalSyncSchema, validateData, isSafeLink } = validation

const statusOf = async (p: Promise<unknown>) => {
  try { await p } catch (e: any) { return e.statusCode }
  return 200
}

// --- Schemi ---

describe('schemi', () => {
  it('evento: scarta i campi fuori whitelist', () => {
    const out = validateData({
      title: 'Torneo', association_id: 'x', _id: 'y', generator_id: 'z', created_at: 'oggi',
      $where: 'sleep(1000)', is_admin: true
    }, eventSchema)
    expect(out).toEqual({ title: 'Torneo' })
  })

  it('evento: accetta i null dei documenti storici e i campi del form', () => {
    const out = validateData({
      title: 'T', description: null, image_url: null, resource_id: null, start_date: '2026-12-01',
      start_time: '18:30', program: [{ date: '2026-12-01', start_time: '', end_time: null, description: 'Turno 1', extra: 1 }],
      registration_sections: [{ name: 'Open', link: 'https://esempio.it/iscrizione' }]
    }, eventSchema)
    expect(out.program).toEqual([{ date: '2026-12-01', start_time: '', end_time: null, description: 'Turno 1' }])
  })

  it('evento: 400 per tipi sbagliati e operatori Mongo', () => {
    expect(() => validateData({ title: { $ne: null } }, eventSchema)).toThrow()
    expect(() => validateData({ title: 'T', is_published: 'true' }, eventSchema)).toThrow()
    expect(() => validateData({ title: 'T', start_date: '1/12/2026' }, eventSchema)).toThrow()
    expect(() => validateData({ title: '' }, eventSchema)).toThrow()
    try { validateData({ title: 'T', start_date: 'ieri' }, eventSchema) } catch (e: any) {
      expect(e.statusCode).toBe(400)
      expect(e.message).toMatch(/start_date/)
    }
  })

  it('link: vietati javascript: e data:, ammessi http(s), mailto, tel, relativi e senza schema', () => {
    for (const ok of ['https://a.it', 'http://a.it', 'mailto:x@a.it', 'tel:+39', '/api/assets/abc', 'www.a.it', ''])
      expect(isSafeLink(ok)).toBe(true)
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'vbscript:x'])
      expect(isSafeLink(bad)).toBe(false)
    expect(() => validateData({ title: 'T', link_registration: 'javascript:alert(1)' }, eventSchema)).toThrow()
  })

  it('socio: email valida (un\'email mascherata viene rifiutata)', () => {
    const base = { name: 'Mario', surname: 'Rossi', start_date: '2026-01-01', expiry_date: '2026-12-31' }
    expect(validateData({ ...base, email: ' Mario@Esempio.IT ' }, membershipSchema).email).toBe('mario@esempio.it')
    expect(() => validateData({ ...base, email: 'm***@esempio.it' }, membershipSchema)).toThrow()
    expect(() => validateData({ ...base, email: 'non-una-email' }, membershipSchema)).toThrow()
    expect(() => validateData({ ...base, email: { $ne: null } }, membershipSchema)).toThrow()
  })

  it('ASD: slug normalizzato, campi extra scartati', () => {
    const out = validateData({ slug: 'Circolo Scacchi', managers: [{ email: 'x' }], _id: 'a', theme_color: '#123456' }, asdUpdateSchema)
    expect(out).toEqual({ slug: 'circolo-scacchi', theme_color: '#123456' })
    expect(() => validateData({ slug: '../admin' }, asdUpdateSchema)).toThrow()
  })

  it('documenti legali: niente percorsi nel tipo o nella versione', () => {
    expect(validateData({ type: 'privacy', version: '1.2' }, legalSyncSchema)).toEqual({ type: 'privacy', version: '1.2' })
    expect(() => validateData({ type: '../../etc', version: '1' }, legalSyncSchema)).toThrow()
    expect(() => validateData({ type: 'terms', version: '1/../../x' }, legalSyncSchema)).toThrow()
  })
})

// --- Handler ---

const asdA = { _id: new ObjectId(), slug: 'circolo-a', name: 'A' }
const asdB = { _id: new ObjectId(), slug: 'circolo-b', name: 'B' }

let db: ReturnType<typeof createFakeDb>
let body: any

/** Evento h3 con parametri di rotta e ASD già risolta dal middleware */
const ev = (params: Record<string, string>, asd: any = asdA) => ({
  path: '/api/test',
  context: { params: { slug: asd?.slug, ...params }, authAsd: asd },
  node: { req: { headers: {} }, res: {} }
}) as any

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  db = createFakeDb({
    associations: [{ ...asdA }, { ...asdB }],
    events: [
      { _id: new ObjectId(), title: 'Evento A', association_id: asdA._id, is_published: false, generator_id: 'gen' },
      { _id: new ObjectId(), title: 'Evento B', association_id: asdB._id, is_published: false }
    ],
    generators: [
      { _id: new ObjectId(), title: 'Gen A storico', association_id: String(asdA._id), recurrence: { days_of_week: [1], last_rolling_date: new Date('2026-11-30') } },
      { _id: new ObjectId(), title: 'Gen B', association_id: asdB._id, recurrence: { days_of_week: [2] } }
    ],
    memberships: [
      { _id: new ObjectId(), name: 'Socio B', association_id: asdB._id, email: 'cifrata' }
    ],
    'resources.files': [
      { _id: new ObjectId(), metadata: { association_id: asdB._id } }
    ]
  })
  body = {}
  vi.stubGlobal('getDb', async () => db)
  for (const [name, fn] of Object.entries({ ...validation, ...eventFields })) vi.stubGlobal(name, fn)
  vi.stubGlobal('validateBody', async (_e: any, schema: any) => validation.validateData(body, schema))
  vi.stubGlobal('safeError', safeError)
  vi.stubGlobal('encrypt', encrypt)
  vi.stubGlobal('emailBlindIndex', emailBlindIndex)
  vi.stubGlobal('generateUniqueShortToken', async () => 'ABCDEF')
})

const eventsOf = (asd: any) => db.data.events.filter(e => String(e.association_id) === String(asd._id))
const [evA, evB] = [() => eventsOf(asdA)[0], () => eventsOf(asdB)[0]]

describe('eventi', () => {
  it('PUT: salva solo i campi del form, non tocca association_id né generator_id', async () => {
    body = { ...evA(), _id: 'x', association_id: String(asdB._id), title: 'Nuovo', is_admin: true, created_at: 'ieri' }
    await (eventPut as any)(ev({ id: String(evA()._id) }))
    const saved = evA()
    expect(saved.title).toBe('Nuovo')
    expect(String(saved.association_id)).toBe(String(asdA._id))
    expect(saved.generator_id).toBe('gen')
    expect(saved).not.toHaveProperty('is_admin')
  })

  it('PUT/GET/DELETE su un evento di un\'altra ASD: 404 e nessuna modifica', async () => {
    body = { title: 'Rubato' }
    const id = String(evB()._id)
    expect(await statusOf((eventPut as any)(ev({ id })))).toBe(404)
    expect(await statusOf((eventGet as any)(ev({ id })))).toBe(404)
    expect(await statusOf((eventDelete as any)(ev({ id })))).toBe(404)
    expect(evB().title).toBe('Evento B')
  })

  it('ID non valido: 400', async () => {
    body = { title: 'X' }
    expect(await statusOf((eventPut as any)(ev({ id: 'abc' })))).toBe(400)
    expect(await statusOf((eventGet as any)(ev({ id: '{"$ne":null}' })))).toBe(400)
  })

  it('POST: association_id dalla rotta, immagine di un\'altra ASD rifiutata', async () => {
    body = { title: 'Nuovo', association_id: String(asdB._id), start_date: '2026-12-01' }
    await (eventPost as any)(ev({}))
    const created = db.data.events.find(e => e.title === 'Nuovo')!
    expect(String(created.association_id)).toBe(String(asdA._id))
    expect(created.end_date).toEqual(created.start_date)

    body = { title: 'Con immagine', resource_id: String(db.data['resources.files'][0]._id) }
    expect(await statusOf((eventPost as any)(ev({})))).toBe(400)
  })

  it('publish-batch: pubblica solo gli eventi dell\'ASD', async () => {
    body = { eventIds: [String(evA()._id), String(evB()._id)] }
    const out = await (publishBatch as any)(ev({}))
    expect(out.modifiedCount).toBe(1)
    expect(evA().is_published).toBe(true)
    expect(evB().is_published).toBe(false)
    body = { eventIds: [{ $ne: null }] }
    expect(await statusOf((publishBatch as any)(ev({})))).toBe(400)
  })
})

describe('generatori', () => {
  const genA = () => db.data.generators[0]
  const genB = () => db.data.generators[1]

  it('PATCH su un generatore storico (association_id stringa) della stessa ASD funziona', async () => {
    body = { title: 'Aggiornato', recurrence: { days_of_week: [1, 3], last_rolling_date: '2020-01-01' } }
    await (generatorPatch as any)(ev({ id: String(genA()._id) }))
    expect(genA().title).toBe('Aggiornato')
    expect(genA().recurrence.days_of_week).toEqual([1, 3])
    // last_rolling_date la gestisce solo il server
    expect(genA().recurrence.last_rolling_date).toEqual(new Date('2026-11-30'))
  })

  it('PATCH/DELETE su un generatore di un\'altra ASD: 404', async () => {
    body = { title: 'Rubato' }
    expect(await statusOf((generatorPatch as any)(ev({ id: String(genB()._id) })))).toBe(404)
    expect(await statusOf((generatorDelete as any)(ev({ id: String(genB()._id) })))).toBe(404)
    expect(db.data.generators).toHaveLength(2)
  })
})

describe('soci', () => {
  const base = { name: 'Mario', surname: 'Rossi', email: 'mario@esempio.it', start_date: '2026-01-01', expiry_date: '2026-12-31' }

  it('modifica di un socio di un\'altra ASD: 404, niente upsert', async () => {
    const target = db.data.memberships[0]
    body = { ...base, _id: String(target._id) }
    expect(await statusOf((membershipPost as any)(ev({})))).toBe(404)
    expect(db.data.memberships).toHaveLength(1)
    expect(target.name).toBe('Socio B')
  })

  it('modifica con un _id inventato: 404, nessun documento creato', async () => {
    body = { ...base, _id: String(new ObjectId()) }
    expect(await statusOf((membershipPost as any)(ev({})))).toBe(404)
    expect(db.data.memberships).toHaveLength(1)
  })

  it('nuovo socio: creato nell\'ASD della rotta con email e cognome cifrati', async () => {
    body = { ...base, association_id: String(asdB._id), fcm_tokens: ['x'] }
    const out = await (membershipPost as any)(ev({}))
    const created = db.data.memberships.find(m => m.name === 'Mario')!
    expect(String(created.association_id)).toBe(String(asdA._id))
    expect(created.email).not.toBe('mario@esempio.it')
    expect(created.fcm_tokens).toEqual([])
    expect(out.short_token).toBe('ABCDEF')
  })
})

describe('ASD (admin)', () => {
  it('PUT: solo i campi del form; lo slug uguale non viene toccato, uno già usato dà 409', async () => {
    body = { name: 'Nuovo nome', slug: 'CIRCOLO-A', managers: [{ email: 'x@y.it' }], is_admin: true }
    await (asdPut as any)(ev({ id: String(asdA._id) }, null))
    const saved = db.data.associations[0]
    expect(saved.name).toBe('Nuovo nome')
    expect(saved.slug).toBe('circolo-a')
    expect(saved).not.toHaveProperty('managers')
    expect(saved).not.toHaveProperty('is_admin')

    body = { slug: 'circolo-b' }
    expect(await statusOf((asdPut as any)(ev({ id: String(asdA._id) }, null)))).toBe(409)
  })
})
