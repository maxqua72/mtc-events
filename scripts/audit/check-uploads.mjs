// scripts/audit/check-uploads.mjs
// Controllo in SOLA LETTURA dei file già caricati (GridFS, bucket "resources").
// Non modifica né cancella nulla: elenca i file il cui contenuto non è PNG, JPG, WEBP, PDF
// o SVG senza script (stesse regole di server/utils/upload.ts),
// quelli con un tipo dichiarato diverso dal contenuto e quelli oltre il limite di dimensione.
//
// Uso (dalla cartella del progetto, con la stessa MONGODB_URI dell'app):
//   node scripts/audit/check-uploads.mjs
//   node scripts/audit/check-uploads.mjs --max-mb 10
//
// Dalla 1.2.0 questi file vengono serviti comunque in modo sicuro (tipo non ammesso = solo
// download, header nosniff). L'elenco serve a decidere se ricaricarli o rimuoverli a mano.
import { MongoClient } from 'mongodb'

const args = process.argv.slice(2)
const maxMbArg = args.indexOf('--max-mb')
const MAX_BYTES = (maxMbArg >= 0 ? Number(args[maxMbArg + 1]) : 10) * 1024 * 1024
const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017'

const ascii = (s) => [...s].map(c => c.charCodeAt(0))
const startsWith = (data, bytes, offset = 0) => data.length >= offset + bytes.length && bytes.every((b, i) => data[offset + i] === b)
const SVG_START = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i
const SVG_DANGEROUS = /<script|\son[a-z]+\s*=|javascript:|<foreignObject|<iframe|<embed|<object/i
const detect = (data) => {
  if (startsWith(data, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return 'image/png'
  if (startsWith(data, [0xFF, 0xD8, 0xFF])) return 'image/jpeg'
  if (startsWith(data, ascii('RIFF')) && startsWith(data, ascii('WEBP'), 8)) return 'image/webp'
  if (startsWith(data, ascii('%PDF-'))) return 'application/pdf'
  const text = new TextDecoder().decode(data)
  if (SVG_START.test(text) && !SVG_DANGEROUS.test(text)) return 'image/svg+xml'
  return null
}

const client = await MongoClient.connect(uri)
try {
  const db = client.db('mtcevents')
  const files = await db.collection('resources.files').find({}, { projection: { filename: 1, length: 1, metadata: 1, uploadDate: 1 } }).toArray()
  const report = { totale: files.length, nonAmmessi: [], tipoDiverso: [], troppoGrandi: [], senzaDati: [] }

  for (const file of files) {
    const chunk = await db.collection('resources.chunks').findOne({ files_id: file._id, n: 0 })
    // primo blocco GridFS (255 KB): basta per i magic bytes e per gli SVG dei loghi
    const head = chunk?.data?.buffer ? new Uint8Array(chunk.data.buffer) : null
    const row = {
      id: String(file._id),
      file: file.filename,
      asd: String(file.metadata?.association_id ?? ''),
      dichiarato: file.metadata?.contentType ?? null,
      kb: Math.round((file.length || 0) / 1024),
      caricato: file.uploadDate?.toISOString?.().slice(0, 10)
    }
    if (!head) { report.senzaDati.push(row); continue }
    const real = detect(head)
    if (!real) report.nonAmmessi.push(row)
    else if (row.dichiarato && row.dichiarato !== real) report.tipoDiverso.push({ ...row, reale: real })
    if ((file.length || 0) > MAX_BYTES) report.troppoGrandi.push(row)
  }

  console.log(`File controllati: ${report.totale}`)
  for (const [label, rows] of Object.entries(report)) {
    if (label === 'totale') continue
    console.log(`\n${label}: ${rows.length}`)
    if (rows.length) console.table(rows)
  }
  console.log('\nNessun dato è stato modificato.')
} finally {
  await client.close()
}
