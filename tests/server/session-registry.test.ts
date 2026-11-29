// tests/server/session-registry.test.ts
// Registro delle sessioni: nessuna scadenza finché si usa l'app (rinnovo), revoca dal server,
// sessioni aperte prima della 1.2.0 registrate senza disconnettere nessuno.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defu } from 'defu'
import { createFakeDb } from '../helpers/fake-db'
import { safeError } from '../../server/utils/safe-log'
import {
  RENEW_AFTER_MS,
  SESSION_MAX_AGE_DAYS,
  checkSession,
  resetSessionRegistryCache,
  revokeSession,
  revokeUserSessions
} from '../../server/utils/session-registry'

const DAY = 24 * 60 * 60 * 1000
let db: ReturnType<typeof createFakeDb>
let session: any
const setUserSession = vi.fn(async (_e: any, data: any) => { session = defu(data, session) })
const clearUserSession = vi.fn(async () => { session = {} })
const getUserSession = vi.fn(async () => session)

const ev = (path = '/scacchi-in-tour/events', cookie = true) => ({
  path,
  context: {} as any,
  node: { req: { headers: cookie ? { cookie: 'nuxt-session=sigillato' } : {} }, res: {} }
}) as any

beforeEach(() => {
  resetSessionRegistryCache()
  setUserSession.mockClear(); clearUserSession.mockClear(); getUserSession.mockClear()
  db = createFakeDb({ sessions: [] })
  // il DB finto non ha createIndex
  const realCollection = db.collection
  ;(db as any).collection = (name: string) => ({ ...realCollection(name), createIndex: async () => 'ok' })
  vi.stubGlobal('getDb', async () => db)
  vi.stubGlobal('getUserSession', getUserSession)
  vi.stubGlobal('setUserSession', setUserSession)
  vi.stubGlobal('clearUserSession', clearUserSession)
  vi.stubGlobal('safeError', safeError)
})

const T0 = Date.UTC(2026, 10, 28, 12)

describe('checkSession', () => {
  it('senza cookie (visitatore) non fa nulla e non crea sessioni', async () => {
    await checkSession(ev('/x', false), T0)
    expect(getUserSession).not.toHaveBeenCalled()
    expect(db.data.sessions).toHaveLength(0)
  })

  it('file statici esclusi', async () => {
    session = { id: 's1', user: { id: 'u1' } }
    await checkSession(ev('/_nuxt/app.js'), T0)
    await checkSession(ev('/img/logo.png'), T0)
    expect(getUserSession).not.toHaveBeenCalled()
  })

  it('sessione senza identità (cookie vuoto): niente registro', async () => {
    session = { id: 's0' }
    await checkSession(ev(), T0)
    expect(db.data.sessions).toHaveLength(0)
  })

  it('sessione aperta prima della 1.2.0: registrata e rinnovata, non disconnessa', async () => {
    session = { id: 'storica', user: { id: 'u1' } }
    await checkSession(ev(), T0)
    expect(clearUserSession).not.toHaveBeenCalled()
    const entry = db.data.sessions[0]
    expect(entry).toMatchObject({ _id: 'storica', user_id: 'u1', revoked_at: null })
    expect(session.secure.renewed_at).toBe(T0)
    expect(entry.expires_at).toEqual(new Date(T0 + SESSION_MAX_AGE_DAYS * DAY))
  })

  it('socio: la sessione con la sola tessera viene registrata', async () => {
    session = { id: 'socio', secure: { memberships: { circolo: 'abc' } } }
    await checkSession(ev('/api/asd/circolo/sync-status'), T0)
    expect(db.data.sessions[0]).toMatchObject({ _id: 'socio', user_id: null, memberships: ['circolo'] })
  })

  it('rinnovo al massimo una volta al giorno; dopo, la scadenza riparte (nessun termine finché si usa l\'app)', async () => {
    session = { id: 's1', user: { id: 'u1' } }
    await checkSession(ev(), T0)
    await checkSession(ev(), T0 + 60 * 60 * 1000)
    expect(setUserSession).toHaveBeenCalledTimes(1)

    const later = T0 + RENEW_AFTER_MS + 1
    await checkSession(ev(), later)
    expect(setUserSession).toHaveBeenCalledTimes(2)
    expect(db.data.sessions[0].expires_at).toEqual(new Date(later + SESSION_MAX_AGE_DAYS * DAY))
    expect(db.data.sessions).toHaveLength(1)
  })

  it('sessione revocata: viene cancellata alla richiesta successiva', async () => {
    session = { id: 's1', user: { id: 'u1' } }
    await checkSession(ev(), T0)
    await revokeSession('s1')
    const event = ev()
    await checkSession(event, T0 + 1000)
    expect(clearUserSession).toHaveBeenCalledTimes(1)
    expect(event.context.sessionRevoked).toBe(true)
    // il resto della richiesta non deve più vedere il cookie revocato
    expect(event.node.req.headers.cookie).not.toContain('nuxt-session')
    expect(db.data.sessions[0].revoked_at).toBeInstanceOf(Date)
  })

  it('login su una sessione già registrata (socio che entra anche come manager): user_id aggiornato', async () => {
    session = { id: 's1', secure: { memberships: { circolo: 'abc' } } }
    await checkSession(ev(), T0)
    session.user = { id: 'u9' }
    await checkSession(ev(), T0 + 1000)
    expect(db.data.sessions[0].user_id).toBe('u9')
  })
})

describe('revokeUserSessions', () => {
  it('chiude tutte le sessioni dell\'utente tranne quella indicata', async () => {
    for (const id of ['a', 'b', 'c']) {
      session = { id, user: { id: 'u1' } }
      await checkSession(ev(), T0)
    }
    session = { id: 'altro', user: { id: 'u2' } }
    await checkSession(ev(), T0)

    expect(await revokeUserSessions('u1', 'b')).toBe(2)
    const revoked = db.data.sessions.filter(s => s.revoked_at).map(s => s._id).sort()
    expect(revoked).toEqual(['a', 'c'])

    // la sessione 'a' alla richiesta successiva viene chiusa, la 'b' no
    session = { id: 'a', user: { id: 'u1' } }
    await checkSession(ev(), T0 + 1000)
    expect(clearUserSession).toHaveBeenCalledTimes(1)
    session = { id: 'b', user: { id: 'u1' } }
    await checkSession(ev(), T0 + 2000)
    expect(clearUserSession).toHaveBeenCalledTimes(1)
  })
})
