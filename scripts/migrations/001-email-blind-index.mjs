// scripts/migrations/001-email-blind-index.mjs
// Calcola `email_hash` (blind index) per le tessere che non ce l'hanno o che lo hanno calcolato
// con un'altra chiave. Stessa logica di server/utils/blind-index.ts: le due devono restare identiche.
//
// SICUREZZA DEI DATI
// - Di default è una PROVA (dry run): legge e riepiloga, non scrive nulla.
// - Scrive solo con --apply, e solo il campo `email_hash`: non tocca né cancella altro.
// - Idempotente: rilanciato, aggiorna solo ciò che manca o è cambiato.
// - Non stampa mai email: solo ID, codice tessera e conteggi.
// - L'indice unico {association_id, email_hash} si crea solo con --apply --create-index,
//   e solo se non ci sono doppioni (email ripetute nella stessa ASD), che vanno risolti a mano.
// Prima di --apply in produzione: backup (mongodump) del DB.
//
// Uso, dalla cartella del progetto, con le stesse variabili dell'app (MONGODB_URI, ENCRYPTION_KEY,
// ed eventualmente BLIND_INDEX_KEY):
//   node --env-file=.env scripts/migrations/001-email-blind-index.mjs              (prova)
//   node --env-file=.env scripts/migrations/001-email-blind-index.mjs --dry-run    (prova, esplicita)
//   node --env-file=.env scripts/migrations/001-email-blind-index.mjs --apply
//   node --env-file=.env scripts/migrations/001-email-blind-index.mjs --apply --create-index
import { createDecipheriv, createHmac, hkdfSync } from 'node:crypto'
import { MongoClient } from 'mongodb'

const args = new Set(process.argv.slice(2))
const APPLY = args.has('--apply') && !args.has('--dry-run')
const CREATE_INDEX = args.has('--create-index')
const INDEX_NAME = 'association_email_hash_unique'
const BLIND_INDEX_INFO = 'mtc-events:blind-index:email:v1'

const fail = (msg) => { console.error(`ERRORE: ${msg}`); process.exit(1) }

const encryptionKey = process.env.ENCRYPTION_KEY
if (!encryptionKey || encryptionKey.length !== 32) fail('ENCRYPTION_KEY mancante o non lunga 32 caratteri (usa --env-file=.env).')

const explicit = (process.env.BLIND_INDEX_KEY || '').trim()
if (explicit && explicit.length < 32) fail('BLIND_INDEX_KEY deve avere almeno 32 caratteri.')
const hmacKey = explicit
  ? Buffer.from(explicit, 'utf8')
  : Buffer.from(hkdfSync('sha256', Buffer.from(encryptionKey, 'utf8'), Buffer.alloc(0), BLIND_INDEX_INFO, 32))

const decrypt = (value) => {
  if (!value || typeof value !== 'string') return value
  const parts = value.split(':')
  if (parts.length !== 3) return value // dato storico in chiaro
  const [ivHex, tagHex, text] = parts
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(encryptionKey), Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  return decipher.update(text, 'hex', 'utf8') + decipher.final('utf8')
}
const blindIndex = (email) => createHmac('sha256', hmacKey).update(String(email ?? '').trim().toLowerCase()).digest('hex')

const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017'
const client = await MongoClient.connect(uri)
try {
  const db = client.db('mtcevents')
  const col = db.collection('memberships')
  const members = await col.find({}, { projection: { email: 1, email_hash: 1, association_id: 1, member_code: 1 } }).toArray()

  const toUpdate = []
  const unreadable = []
  const noEmail = []
  const byKey = new Map()

  for (const m of members) {
    let email
    try { email = decrypt(m.email) } catch { unreadable.push({ id: String(m._id), tessera: m.member_code ?? '' }); continue }
    if (!email || !String(email).includes('@')) { noEmail.push({ id: String(m._id), tessera: m.member_code ?? '' }); continue }
    const hash = blindIndex(email)
    if (m.email_hash !== hash) toUpdate.push({ _id: m._id, hash })
    const key = `${m.association_id}:${hash}`
    byKey.set(key, [...(byKey.get(key) || []), { id: String(m._id), asd: String(m.association_id), tessera: m.member_code ?? '' }])
  }
  const duplicates = [...byKey.values()].filter(list => list.length > 1)

  console.log(`Modalità: ${APPLY ? 'APPLY (scrive nel DB)' : 'PROVA (nessuna scrittura)'}`)
  console.log(`Chiave: ${explicit ? 'BLIND_INDEX_KEY' : 'derivata da ENCRYPTION_KEY'}`)
  console.log(`Tessere: ${members.length}`)
  console.log(`Da aggiornare (email_hash mancante o diverso): ${toUpdate.length}`)
  console.log(`Email non decifrabili (chiave diversa o dato corrotto): ${unreadable.length}`)
  if (unreadable.length) console.table(unreadable)
  console.log(`Senza email valida: ${noEmail.length}`)
  if (noEmail.length) console.table(noEmail)
  console.log(`Gruppi di doppioni (stessa email nella stessa ASD): ${duplicates.length}`)
  duplicates.forEach((group, i) => { console.log(`  Gruppo ${i + 1}:`); console.table(group) })

  if (APPLY && toUpdate.length) {
    const result = await col.bulkWrite(toUpdate.map(u => ({ updateOne: { filter: { _id: u._id }, update: { $set: { email_hash: u.hash } } } })))
    console.log(`Aggiornate: ${result.modifiedCount}`)
  }

  if (CREATE_INDEX) {
    if (!APPLY) console.log('Indice: non creato in modalità prova (serve --apply).')
    else if (duplicates.length) console.log('Indice: NON creato, ci sono doppioni da risolvere prima.')
    else {
      await col.createIndex(
        { association_id: 1, email_hash: 1 },
        { name: INDEX_NAME, unique: true, partialFilterExpression: { email_hash: { $type: 'string' } } }
      )
      console.log(`Indice ${INDEX_NAME} presente.`)
    }
  }

  if (!APPLY) console.log('\nNessun dato modificato. Per scrivere: --apply')
} finally {
  await client.close()
}
