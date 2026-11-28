// server/utils/rate-limit.ts
// Limite ai tentativi FALLITI su login, cambio password e codici di accesso.
// Si contano solo gli errori: chi entra al primo colpo non consuma nulla.
// I contatori stanno in MongoDB (collezione `rate_limits`, scadenza con indice TTL),
// così valgono anche con più istanze del server e dopo un riavvio.
import { createHash } from 'node:crypto'
import { createError, getHeader, setResponseHeader, type H3Event } from 'h3'

export interface RateLimitRule {
  /** Chiave logica, ad esempio `login:ip:1.2.3.4`. Viene salvata solo come hash. */
  key: string
  /** Numero di errori ammessi nella finestra */
  limit: number
  /** Durata della finestra in secondi, dal primo errore */
  windowSec: number
}

export interface RateLimitStore {
  /** Errori registrati e scadenza della finestra, null se non ce ne sono */
  get(id: string, now: Date): Promise<{ count: number, expiresAt: Date } | null>
  /** Registra un errore: apre la finestra se non c'è o è scaduta */
  increment(id: string, windowSec: number, now: Date): Promise<void>
  reset(id: string): Promise<void>
}

const COLLECTION = 'rate_limits'

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex')

let indexReady: Promise<unknown> | null = null

/** Store su MongoDB. L'indice TTL viene creato una volta per processo (operazione idempotente). */
export const mongoRateLimitStore = (getDatabase: () => Promise<any>): RateLimitStore => {
  const collection = async () => {
    const db = await getDatabase()
    const col = db.collection(COLLECTION)
    if (!indexReady) {
      indexReady = col.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0, name: 'expires_at_ttl' })
        .catch((e: any) => {
          indexReady = null
          console.error('[RATE-LIMIT] Indice TTL non creato:', e?.message)
        })
    }
    await indexReady
    return col
  }

  return {
    async get(id, now) {
      const doc = await (await collection()).findOne({ _id: id, expires_at: { $gt: now } })
      return doc ? { count: doc.count, expiresAt: doc.expires_at } : null
    },
    async increment(id, windowSec, now) {
      const newExpiry = new Date(now.getTime() + windowSec * 1000)
      const active = { $gt: ['$expires_at', now] }
      // Aggiornamento atomico: se la finestra è scaduta (il TTL può cancellare in ritardo) riparte da 1
      await (await collection()).updateOne(
        { _id: id },
        [{
          $set: {
            count: { $cond: [active, { $add: ['$count', 1] }, 1] },
            expires_at: { $cond: [active, '$expires_at', newExpiry] }
          }
        }],
        { upsert: true }
      )
    },
    async reset(id) {
      await (await collection()).deleteOne({ _id: id })
    }
  }
}

/** Store in memoria, usato nei test */
export const memoryRateLimitStore = (): RateLimitStore => {
  const data = new Map<string, { count: number, expiresAt: Date }>()
  return {
    async get(id, now) {
      const entry = data.get(id)
      return entry && entry.expiresAt > now ? { ...entry } : null
    },
    async increment(id, windowSec, now) {
      const entry = data.get(id)
      if (entry && entry.expiresAt > now) entry.count++
      else data.set(id, { count: 1, expiresAt: new Date(now.getTime() + windowSec * 1000) })
    },
    async reset(id) {
      data.delete(id)
    }
  }
}

let defaultStore: RateLimitStore | null = null
const resolveStore = (store?: RateLimitStore) => {
  if (store) return store
  if (!defaultStore) defaultStore = mongoRateLimitStore(() => getDb())
  return defaultStore
}

const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * IP del client per il rate limit.
 * - Di default l'indirizzo del socket: `X-Forwarded-For` si può falsificare.
 * - `TRUST_PROXY_HOPS=N` (N proxy fidati davanti all'app, es. 1 per nginx/IIS): si prende
 *   l'N-esimo valore da destra di `X-Forwarded-For`, quello scritto dal proxy più esterno.
 * - In sviluppo (proxy di nuxi, socket senza indirizzo) l'ultimo valore dell'header.
 */
export const getClientIp = (
  event: H3Event,
  { trustProxyHops = Number(process.env.TRUST_PROXY_HOPS) || 0, dev = Boolean(import.meta.dev) } = {}
): string => {
  const socketIp = event.node?.req?.socket?.remoteAddress
  const forwarded = String(getHeader(event, 'x-forwarded-for') || '')
    .split(',').map(s => s.trim()).filter(Boolean)

  if (trustProxyHops > 0 && forwarded.length > 0) {
    return forwarded[Math.max(0, forwarded.length - trustProxyHops)]
  }
  if (socketIp) {
    // Dietro un proxy non dichiarato tutti i client sembrano lo stesso IP locale
    if (!dev && !warnedProxy && forwarded.length > 0 && LOCAL.has(socketIp)) {
      warnedProxy = true
      console.warn('[RATE-LIMIT] Richieste da un proxy locale con X-Forwarded-For: impostare TRUST_PROXY_HOPS, altrimenti i limiti valgono per tutti i client insieme.')
    }
    return socketIp
  }
  if (dev && forwarded.length > 0) return forwarded[forwarded.length - 1]
  return 'unknown'
}
let warnedProxy = false

const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60000))

/** 429 se una delle regole ha già raggiunto il limite di errori */
export const assertRateLimit = async (event: H3Event, rules: RateLimitRule[], store?: RateLimitStore, now = new Date()) => {
  const s = resolveStore(store)
  for (const rule of rules) {
    const entry = await s.get(hashKey(rule.key), now)
    if (entry && entry.count >= rule.limit) {
      const waitMs = entry.expiresAt.getTime() - now.getTime()
      setResponseHeader(event, 'Retry-After', String(Math.max(1, Math.ceil(waitMs / 1000))))
      const wait = minutes(waitMs)
      throw createError({
        statusCode: 429,
        statusMessage: `Troppi tentativi. Riprova tra ${wait} ${wait === 1 ? 'minuto' : 'minuti'}.`
      })
    }
  }
}

/** Registra un tentativo fallito su tutte le regole */
export const recordRateLimitFailure = async (rules: RateLimitRule[], store?: RateLimitStore, now = new Date()) => {
  const s = resolveStore(store)
  for (const rule of rules) await s.increment(hashKey(rule.key), rule.windowSec, now)
}

/** Azzera le regole indicate (ad esempio dopo un login riuscito) */
export const resetRateLimit = async (rules: RateLimitRule[], store?: RateLimitStore) => {
  const s = resolveStore(store)
  for (const rule of rules) await s.reset(hashKey(rule.key))
}

/**
 * Esegue `fn`; se lancia un errore con uno degli `failureStatus` lo conta come tentativo fallito.
 * Prima controlla che nessuna regola abbia superato il limite.
 */
export const withRateLimit = async <T>(
  event: H3Event,
  rules: RateLimitRule[],
  fn: () => Promise<T>,
  { failureStatus = [401, 403], store }: { failureStatus?: number[], store?: RateLimitStore } = {}
): Promise<T> => {
  await assertRateLimit(event, rules, store)
  try {
    return await fn()
  } catch (e: any) {
    if (failureStatus.includes(e?.statusCode)) await recordRateLimitFailure(rules, store)
    throw e
  }
}

const MIN = 60
const HOUR = 3600

/** Limiti usati dalle API (errori ammessi per finestra) */
export const RATE_LIMITS = {
  /** login e cambio password: per IP + utente, per IP, per utente */
  credentials: (ip: string, username: string) => [
    { key: `cred:ipuser:${ip}:${username.toLowerCase()}`, limit: 5, windowSec: 15 * MIN },
    { key: `cred:ip:${ip}`, limit: 20, windowSec: 15 * MIN },
    { key: `cred:user:${username.toLowerCase()}`, limit: 30, windowSec: HOUR }
  ],
  /** codici di accesso (verify-token, join): per IP e per ASD */
  accessCode: (ip: string, slug: string) => [
    { key: `code:ip:${ip}`, limit: 10, windowSec: 15 * MIN },
    { key: `code:asd:${slug.toLowerCase()}`, limit: 200, windowSec: HOUR }
  ]
} satisfies Record<string, (...args: string[]) => RateLimitRule[]>
