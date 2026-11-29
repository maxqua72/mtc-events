// scripts/audit/check-uploads.mongosh.js
// Controllo in SOLA LETTURA dei file già caricati (GridFS, bucket "resources"), versione per mongosh.
// Stesse regole di scripts/audit/check-uploads.mjs e di server/utils/upload.ts: elenca i file il cui
// contenuto non è PNG, JPG, WEBP, PDF o SVG senza script, quelli con un tipo dichiarato diverso dal
// contenuto, quelli oltre 10 MB e quelli senza dati. Non modifica né cancella nulla.
//
// Uso, a scelta:
//   - copiare tutto il file e incollarlo nella shell di MongoDB Compass (o in mongosh) già collegata
//     e autenticata: non servono URI né password;
//   - da riga di comando: mongosh "<MONGODB_URI>" --file scripts/audit/check-uploads.mongosh.js
//
// Usa solo JavaScript standard (niente Buffer, TextDecoder, require), perché la shell di Compass
// non li ha. È racchiuso in una funzione: si può incollare più volte nella stessa sessione.
(() => {
  const target = db.getSiblingDB('mtcevents')
  const MAX_BYTES = 10 * 1024 * 1024

  // Primi byte del file (al massimo 64 KB del primo blocco GridFS)
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const bytesOf = (bin) => {
    const raw = bin.buffer
    if (raw && typeof raw.length === 'number') return Array.from(raw.slice(0, 65536))
    const s = bin.toString('base64').replace(/=+$/, '').slice(0, 87384)
    const out = []
    for (let i = 0; i < s.length; i += 4) {
      const n = [0, 1, 2, 3].map(k => B64.indexOf(s[i + k] ?? 'A'))
      const v = (n[0] << 18) | (n[1] << 12) | (n[2] << 6) | n[3]
      out.push((v >> 16) & 255)
      if (s[i + 2]) out.push((v >> 8) & 255)
      if (s[i + 3]) out.push(v & 255)
    }
    return out
  }

  const startsWith = (d, b, o = 0) => d.length >= o + b.length && b.every((x, i) => d[o + i] === x)
  const asc = (s) => [...s].map(c => c.charCodeAt(0))
  const SVG_START = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i
  const SVG_DANGEROUS = /<script|\son[a-z]+\s*=|javascript:|<foreignObject|<iframe|<embed|<object/i
  const detect = (d) => {
    if (startsWith(d, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return 'image/png'
    if (startsWith(d, [0xFF, 0xD8, 0xFF])) return 'image/jpeg'
    if (startsWith(d, asc('RIFF')) && startsWith(d, asc('WEBP'), 8)) return 'image/webp'
    if (startsWith(d, asc('%PDF-'))) return 'application/pdf'
    const text = d.map(b => String.fromCharCode(b)).join('')
    if (SVG_START.test(text) && !SVG_DANGEROUS.test(text)) return 'image/svg+xml'
    return null
  }

  const report = { totale: 0, nonAmmessi: [], tipoDiverso: [], troppoGrandi: [], senzaDati: [] }
  target.getCollection('resources.files').find({}, { filename: 1, length: 1, metadata: 1 }).forEach((f) => {
    report.totale++
    const chunk = target.getCollection('resources.chunks').findOne({ files_id: f._id, n: 0 })
    const row = {
      file: f.filename,
      asd: String(f.metadata?.association_id ?? ''),
      dichiarato: f.metadata?.contentType ?? null,
      kb: Math.round((f.length || 0) / 1024)
    }
    if (!chunk?.data) { report.senzaDati.push(row); return }
    const real = detect(bytesOf(chunk.data))
    if (!real) report.nonAmmessi.push(row)
    else if (row.dichiarato && row.dichiarato !== real) report.tipoDiverso.push({ ...row, reale: real })
    if ((f.length || 0) > MAX_BYTES) report.troppoGrandi.push(row)
  })
  printjson(report)
  print('Nessun dato è stato modificato.')
})()
