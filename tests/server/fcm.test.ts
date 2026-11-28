// tests/server/fcm.test.ts
// Token push: lista limitata e senza doppioni, rimozione dei token non validi;
// script del service worker per le notifiche ad app chiusa.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { createFakeDb } from '../helpers/fake-db'
import { MAX_FCM_TOKENS, addFcmToken, pruneInvalidFcmTokens } from '../../server/utils/fcm-tokens'
import swRoute from '../../server/routes/firebase-messaging-sw.js'

describe('token push', () => {
  let db: ReturnType<typeof createFakeDb>
  const id = new ObjectId()
  beforeEach(() => { db = createFakeDb({ memberships: [{ _id: id, fcm_tokens: [] }] }) })
  const tokens = () => db.data.memberships[0].fcm_tokens

  it('nessun doppione: lo stesso token torna in fondo', async () => {
    const col = db.collection('memberships')
    await addFcmToken(col, { _id: id }, 'a')
    await addFcmToken(col, { _id: id }, 'b')
    await addFcmToken(col, { _id: id }, 'a')
    expect(tokens()).toEqual(['b', 'a'])
  })

  it(`al massimo ${MAX_FCM_TOKENS} dispositivi: i più vecchi vengono dimenticati`, async () => {
    const col = db.collection('memberships')
    for (let i = 0; i < MAX_FCM_TOKENS + 3; i++) await addFcmToken(col, { _id: id }, `t${i}`)
    expect(tokens()).toHaveLength(MAX_FCM_TOKENS)
    expect(tokens()[0]).toBe('t3')
    expect(tokens().at(-1)).toBe(`t${MAX_FCM_TOKENS + 2}`)
  })

  it('dopo un invio toglie solo i token che Firebase dichiara non validi', async () => {
    db.data.memberships[0].fcm_tokens = ['ok', 'disinstallato', 'rete', 'malformato']
    const removed = await pruneInvalidFcmTokens(db.collection('memberships'), { _id: id }, [...tokens()], [
      { success: true },
      { error: { code: 'messaging/registration-token-not-registered' } },
      { error: { code: 'messaging/internal-error' } }, // temporaneo: il token resta
      { error: { code: 'messaging/invalid-registration-token' } }
    ])
    expect(removed).toBe(2)
    expect(tokens()).toEqual(['ok', 'rete'])
  })
})

describe('/firebase-messaging-sw.js', () => {
  const headers: Record<string, string> = {}
  const render = (firebase: any) => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { firebase } }))
    vi.stubGlobal('setResponseHeaders', (_e: any, h: Record<string, string>) => Object.assign(headers, h))
    return (swRoute as any)({ path: '/firebase-messaging-sw.js', context: {}, node: { req: { headers: {} }, res: {} } }) as string
  }

  it('stessa versione di Firebase dell\'app; configurazione come JSON; niente cache', () => {
    const js = render({ apiKey: 'AIza"x</script>', projectId: 'p', appId: 'a', messagingSenderId: 'm', authDomain: 'd' })
    expect(js).toContain('firebasejs/12.10.0/firebase-messaging-compat.js')
    expect(js).toContain('"apiKey":"AIza\\"x</script>"')
    expect(headers['Cache-Control']).toBe('no-cache')
    expect(headers['Content-Type']).toMatch(/javascript/)
  })

  it('i messaggi con "notification" non vengono mostrati due volte; il tocco apre click_action', () => {
    const js = render({ apiKey: 'k' })
    expect(js).toContain('if (payload.notification) return;')
    expect(js).toContain("addEventListener('notificationclick'")
    expect(js).not.toContain('/icon.png')
  })

  it('senza configurazione Firebase non inizializza nulla', () => {
    const js = render({})
    expect(js).toContain('if (firebaseConfig.apiKey && !firebase.apps.length)')
  })
})
