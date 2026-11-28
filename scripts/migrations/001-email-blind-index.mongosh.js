// scripts/migrations/001-email-blind-index.mongosh.js
// Migrazione 001: calcola `email_hash` (blind index) per le tessere che non ce l'hanno o che lo
// hanno calcolato con un'altra chiave. Stessa logica di server/utils/blind-index.ts: le due
// devono restare identiche.
//
// Si esegue con mongosh (non serve Node né il progetto sul server):
//
//   Linux (sul server):
//     MIGRATION_ENV_FILE=/percorso/.env mongosh "<MONGODB_URI>" --file 001-email-blind-index.mongosh.js
//     MIGRATION_ENV_FILE=/percorso/.env MIGRATION_APPLY=1 mongosh "<MONGODB_URI>" --file 001-email-blind-index.mongosh.js
//
//   Windows PowerShell:
//     $env:MIGRATION_ENV_FILE = ".env"; mongosh "<MONGODB_URI>" --file scripts/migrations/001-email-blind-index.mongosh.js
//     $env:MIGRATION_APPLY = "1"; ...stesso comando...; poi Remove-Item Env:MIGRATION_APPLY
//
// Variabili:
//   MIGRATION_ENV_FILE   file .env dell'app da cui leggere ENCRYPTION_KEY (ed eventuale BLIND_INDEX_KEY).
//                        In alternativa le due chiavi possono essere già nell'ambiente.
//   MIGRATION_APPLY=1    scrive nel DB. Senza, è una PROVA: legge e riepiloga soltanto.
//   MIGRATION_INDEX=1    (con APPLY) crea l'indice { association_id, email_hash } per le ricerche.
//
// SICUREZZA DEI DATI
// - Scrive solo il campo `email_hash` (e, se richiesto, un indice): non modifica né cancella altro.
// - Idempotente: rilanciato, aggiorna solo ciò che manca o è cambiato.
// - Non stampa mai email né chiavi: solo ID, codice tessera e conteggi.
// - Più tessere con la stessa email sono ammesse (es. genitore e figlio): vengono solo contate.
// - Prima di MIGRATION_APPLY=1 in produzione: backup (mongodump).

const crypto = require('crypto')
const fs = require('fs')

const BLIND_INDEX_INFO = 'mtc-events:blind-index:email:v1'
const INDEX_NAME = 'association_email_hash'

const fail = (msg) => { print(`ERRORE: ${msg}`); quit(1) }

// Chiavi: dall'ambiente oppure dal file .env indicato (righe CHIAVE=valore, virgolette facoltative)
const fileEnv = {}
if (process.env.MIGRATION_ENV_FILE) {
  let text
  try { text = fs.readFileSync(process.env.MIGRATION_ENV_FILE, 'utf8') } catch (e) { fail(`file .env non leggibile: ${process.env.MIGRATION_ENV_FILE}`) }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    fileEnv[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}
const env = (name) => process.env[name] || fileEnv[name] || ''

const encryptionKey = env('ENCRYPTION_KEY')
if (encryptionKey.length !== 32) fail('ENCRYPTION_KEY mancante o non lunga 32 caratteri (MIGRATION_ENV_FILE?).')
const explicit = env('BLIND_INDEX_KEY').trim()
if (explicit && explicit.length < 32) fail('BLIND_INDEX_KEY deve avere almeno 32 caratteri.')
const hmacKey = explicit
  ? Buffer.from(explicit, 'utf8')
  : Buffer.from(crypto.hkdfSync('sha256', Buffer.from(encryptionKey, 'utf8'), Buffer.alloc(0), BLIND_INDEX_INFO, 32))

const APPLY = process.env.MIGRATION_APPLY === '1'
const CREATE_INDEX = process.env.MIGRATION_INDEX === '1'

const decrypt = (value) => {
  if (!value || typeof value !== 'string') return value
  const parts = value.split(':')
  if (parts.length !== 3) return value // dato storico in chiaro
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(encryptionKey), Buffer.from(parts[0], 'hex'))
  decipher.setAuthTag(Buffer.from(parts[1], 'hex'))
  return decipher.update(parts[2], 'hex', 'utf8') + decipher.final('utf8')
}
const blindIndex = (email) => crypto.createHmac('sha256', hmacKey).update(String(email ?? '').trim().toLowerCase()).digest('hex')

const col = db.getSiblingDB('mtcevents').getCollection('memberships')
const members = col.find({}, { email: 1, email_hash: 1, association_id: 1, member_code: 1 }).toArray()

const toUpdate = []
const unreadable = []
const noEmail = []
const byKey = {}

for (const m of members) {
  let email
  try { email = decrypt(m.email) } catch (e) { unreadable.push(`${m._id} (tessera ${m.member_code ?? '-'})`); continue }
  if (!email || !String(email).includes('@')) { noEmail.push(`${m._id} (tessera ${m.member_code ?? '-'})`); continue }
  const hash = blindIndex(email)
  if (m.email_hash !== hash) toUpdate.push({ _id: m._id, hash })
  const key = `${m.association_id}:${hash}`
  byKey[key] = (byKey[key] || 0) + 1
}
const shared = Object.values(byKey).filter(n => n > 1)

print(`Modalità: ${APPLY ? 'APPLY (scrive nel DB)' : 'PROVA (nessuna scrittura)'}`)
print(`Chiave: ${explicit ? 'BLIND_INDEX_KEY' : 'derivata da ENCRYPTION_KEY'}`)
print(`Tessere: ${members.length}`)
print(`Da aggiornare (email_hash mancante o diverso): ${toUpdate.length}`)
print(`Email non decifrabili (chiave diversa o dato corrotto): ${unreadable.length}`)
unreadable.forEach(r => print(`  - ${r}`))
print(`Senza email valida: ${noEmail.length}`)
noEmail.forEach(r => print(`  - ${r}`))
print(`Email usate da più tessere nella stessa ASD (ammesso, es. genitore e figlio): ${shared.length} email, ${shared.reduce((a, b) => a + b, 0)} tessere`)

if (APPLY && toUpdate.length) {
  const result = col.bulkWrite(toUpdate.map(u => ({ updateOne: { filter: { _id: u._id }, update: { $set: { email_hash: u.hash } } } })))
  print(`Aggiornate: ${result.modifiedCount}`)
}

if (CREATE_INDEX) {
  if (!APPLY) print('Indice: non creato in modalità prova (serve anche MIGRATION_APPLY=1).')
  else {
    col.createIndex({ association_id: 1, email_hash: 1 }, { name: INDEX_NAME })
    print(`Indice ${INDEX_NAME} presente.`)
  }
}

if (!APPLY) print('\nNessun dato modificato. Per scrivere: MIGRATION_APPLY=1')
