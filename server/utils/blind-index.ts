// server/utils/blind-index.ts
// Blind index dell'email dei soci (1.2.0).
// L'email è cifrata con AES-GCM e IV casuale (crypto-utils.ts): due cifrature della stessa
// email sono diverse, quindi non si può cercare per email. Si salva accanto un'impronta
// deterministica, `email_hash` = HMAC-SHA256(chiave, email normalizzata), che permette la
// ricerca esatta ma da cui non si ricava l'email senza la chiave.
//
// Chiave: BLIND_INDEX_KEY (almeno 32 caratteri) se impostata; altrimenti derivata da
// ENCRYPTION_KEY con HKDF (chiave diversa, stesso segreto di partenza).
// ⚠️ Se la chiave cambia, tutte le impronte vanno ricalcolate (scripts/migrations/001-email-blind-index.mjs).
// La stessa logica è replicata nello script di migrazione: le due devono restare identiche.
import { createHmac, hkdfSync } from 'node:crypto'

export const BLIND_INDEX_INFO = 'mtc-events:blind-index:email:v1'

let cachedKey: Buffer | null = null

const blindIndexKey = () => {
  if (cachedKey) return cachedKey
  const explicit = (process.env.BLIND_INDEX_KEY || '').trim()
  if (explicit) {
    if (explicit.length < 32) throw new Error('CONFIG_ERROR: BLIND_INDEX_KEY deve avere almeno 32 caratteri.')
    cachedKey = Buffer.from(explicit, 'utf8')
  } else {
    const base = process.env.ENCRYPTION_KEY
    if (!base) throw new Error('CONFIG_ERROR: ENCRYPTION_KEY mancante.')
    cachedKey = Buffer.from(hkdfSync('sha256', Buffer.from(base, 'utf8'), Buffer.alloc(0), BLIND_INDEX_INFO, 32))
  }
  return cachedKey
}

/** Solo per i test: dimentica la chiave calcolata */
export const resetBlindIndexKey = () => { cachedKey = null }

/** Email normalizzata per l'impronta: spazi esterni tolti, minuscole */
export const normalizeEmail = (email: unknown) => String(email ?? '').trim().toLowerCase()

/** Impronta deterministica dell'email (64 caratteri esadecimali) */
export const emailBlindIndex = (email: unknown) =>
  createHmac('sha256', blindIndexKey()).update(normalizeEmail(email)).digest('hex')
