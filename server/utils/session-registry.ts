// server/utils/session-registry.ts
// Registro delle sessioni (1.2.0).
//
// Obiettivo: chi entra una volta (socio con il codice, manager con il codice, admin con la
// password) resta dentro SENZA SCADENZA finché usa l'app, ma la sessione si può revocare dal server.
//
// - La sessione resta il cookie sigillato `nuxt-session` di nuxt-auth-utils; la sua chiave è
//   l'ID che h3 assegna alla sessione (`session.id`), già presente anche nei cookie aperti prima
//   della 1.2.0: alla prima richiesta vengono registrati senza disconnettere nessuno.
// - Rinnovo: a ogni uso, al massimo una volta al giorno, il cookie viene riscritto e la sua
//   scadenza riparte da zero (SESSION_MAX_AGE_DAYS, 400 giorni: il massimo ammesso dai browser).
//   nuxt-auth-utils non lo fa da solo (l'opzione `rolling` non esiste).
// - Revoca: `revoked_at` nella collezione `sessions`; una sessione revocata viene cancellata alla
//   richiesta successiva (entro CACHE_MS se gira su più processi).
import { getCookie, type H3Event } from 'h3'

export const SESSION_COOKIE = 'nuxt-session'
export const SESSION_MAX_AGE_DAYS = 400
const DAY_MS = 24 * 60 * 60 * 1000
export const RENEW_AFTER_MS = DAY_MS
const CACHE_MS = 30 * 1000
const COLLECTION = 'sessions'

interface CacheEntry { revoked: boolean, userId: string | null, at: number }
const cache = new Map<string, CacheEntry>()

let indexReady: Promise<unknown> | null = null
const sessionsCollection = async () => {
  const col = (await getDb()).collection(COLLECTION)
  if (!indexReady) {
    // Le voci scadono da sole 400 giorni dopo l'ultimo uso, come il cookie
    indexReady = col.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0, name: 'expires_at_ttl' })
      .then(() => col.createIndex({ user_id: 1 }, { name: 'user_id' }))
      .catch((e: any) => {
        indexReady = null
        console.error('[SESSIONI] Indici non creati:', safeError(e))
      })
  }
  await indexReady
  return col
}

const expiresAt = (now: number) => new Date(now + SESSION_MAX_AGE_DAYS * DAY_MS)

/** true se la sessione contiene un'identità (admin/manager o tessera di un socio) */
export const sessionHasIdentity = (session: any) =>
  Boolean(session?.user?.id) || Object.keys(session?.secure?.memberships || {}).length > 0

/** Richieste da controllare: API e pagine, non file statici */
const isCheckedPath = (path: string) =>
  path.startsWith('/api/') || (!/^\/(_nuxt|_ipx|__nuxt|img|legal|uploads)\//.test(path) && !/\.[a-z0-9]{2,5}($|\?)/i.test(path))

/**
 * Da chiamare a ogni richiesta (server/middleware/01.session.ts):
 * registra le sessioni nuove o storiche, cancella quelle revocate, rinnova il cookie una volta al giorno.
 */
export const checkSession = async (event: H3Event, now = Date.now()) => {
  if (!isCheckedPath(event.path || '')) return
  // Senza cookie niente da fare: getUserSession creerebbe una sessione vuota per ogni visitatore
  if (!getCookie(event, SESSION_COOKIE)) return

  const session: any = await getUserSession(event)
  if (!sessionHasIdentity(session)) return
  const sid = String(session.id || '')
  if (!sid) return
  const userId = session.user?.id ? String(session.user.id) : null

  // 1. Stato nel registro (con una piccola cache per non leggere il DB a ogni richiesta)
  let entry = cache.get(sid)
  if (!entry || now - entry.at > CACHE_MS) {
    const doc = await (await sessionsCollection()).findOne({ _id: sid } as any)
    entry = doc
      ? { revoked: Boolean(doc.revoked_at), userId: doc.user_id ? String(doc.user_id) : null, at: now }
      : undefined
    if (!doc) {
      // Sessione nuova o aperta prima della 1.2.0: si registra, nessuno viene disconnesso
      // (upsert: due richieste contemporanee non creano due voci)
      await (await sessionsCollection()).updateOne(
        { _id: sid } as any,
        {
          $setOnInsert: {
            user_id: userId,
            memberships: Object.keys(session.secure?.memberships || {}),
            created_at: new Date(now),
            last_seen_at: new Date(now),
            expires_at: expiresAt(now),
            revoked_at: null
          }
        },
        { upsert: true }
      )
      entry = { revoked: false, userId, at: now }
    }
    cache.set(sid, entry)
  }

  // 2. Revocata: la sessione viene cancellata, la richiesta prosegue come visitatore
  if (entry.revoked) {
    await clearUserSession(event)
    // Il resto di questa richiesta rileggerebbe la sessione dal cookie ricevuto: lo togliamo
    stripSessionCookie(event)
    event.context.sessionRevoked = true
    return
  }

  // 3. Login fatto su una sessione già registrata (es. socio che diventa anche manager)
  if (userId && entry.userId !== userId) {
    await (await sessionsCollection()).updateOne({ _id: sid } as any, { $set: { user_id: userId } })
    entry.userId = userId
  }

  // 4. Rinnovo: riscrivendo la sessione il cookie riparte da SESSION_MAX_AGE_DAYS
  const renewedAt = Number(session.secure?.renewed_at || 0)
  if (now - renewedAt > RENEW_AFTER_MS) {
    await setUserSession(event, { secure: { renewed_at: now } } as any)
    await (await sessionsCollection()).updateOne(
      { _id: sid } as any,
      { $set: { last_seen_at: new Date(now), expires_at: expiresAt(now), memberships: Object.keys(session.secure?.memberships || {}) } }
    )
  }
}

/** Toglie il cookie di sessione dalla richiesta in corso (non dalla risposta) */
const stripSessionCookie = (event: H3Event) => {
  const headers = event.node?.req?.headers
  if (!headers?.cookie) return
  headers.cookie = headers.cookie
    .split(';')
    .filter(part => part.trim().split('=')[0] !== SESSION_COOKIE)
    .join(';')
}

/** Revoca una sessione (logout) */
export const revokeSession = async (sid: unknown) => {
  if (typeof sid !== 'string' || !sid) return
  await (await sessionsCollection()).updateOne({ _id: sid } as any, { $set: { revoked_at: new Date() } })
  cache.set(sid, { revoked: true, userId: null, at: Date.now() })
}

/** Revoca tutte le sessioni di un utente (cambio password, "disconnetti da tutti i dispositivi"), tranne `exceptSid` */
export const revokeUserSessions = async (userId: unknown, exceptSid?: string) => {
  const id = String(userId || '')
  if (!id) return 0
  const filter: any = { user_id: id, revoked_at: null }
  if (exceptSid) filter._id = { $ne: exceptSid }
  const result = await (await sessionsCollection()).updateMany(filter, { $set: { revoked_at: new Date() } })
  cache.clear()
  return result.modifiedCount
}

/** Solo per i test */
export const resetSessionRegistryCache = () => { cache.clear(); indexReady = null }
