// server/api/assets/[id].get.ts
// Serve un file caricato (immagini degli eventi, loghi, risorse).
// Tipo dai metadati solo se ammesso (PNG, JPG, WEBP, PDF), altrimenti download;
// `nosniff` impedisce al browser di interpretare il file come un altro tipo (HTML, script).
import { GridFSBucket } from 'mongodb'

export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID file')
  const db = await getDb()

  const file = await db.collection('resources.files').findOne({ _id: id }) as any
  if (!file) throw createError({ statusCode: 404, statusMessage: 'File non trovato' })

  setHeaders(event, {
    ...servingHeaders(file.metadata?.contentType, file.filename),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=31536000, immutable' // gli ID non cambiano: cache di un anno
  })

  const bucket = new GridFSBucket(db, { bucketName: 'resources' })
  return sendStream(event, bucket.openDownloadStream(id))
})
