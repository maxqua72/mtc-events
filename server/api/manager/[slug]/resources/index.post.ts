// server/api/manager/[slug]/resources/index.post.ts
// Caricamento di un file nell'archivio dell'ASD (GridFS, bucket "resources").
// Solo PNG, JPG, WEBP e PDF riconosciuti dal contenuto, entro il limite di dimensione.
import { GridFSBucket } from 'mongodb'

export default defineEventHandler(async (event) => {
  // 1. Il body troppo grande si rifiuta prima di leggerlo in memoria
  assertUploadSize(event)
  const asd = await getManagedAsd(event)

  // 2. Legge i dati dal form (file + nome scelto dal manager)
  const formData = await readMultipartFormData(event)
  if (!formData) {
    throw createError({ statusCode: 400, statusMessage: 'Nessun dato ricevuto' })
  }

  const fileField = formData.find(f => f.name === 'file')
  if (!fileField || !fileField.data || !fileField.filename) {
    throw createError({ statusCode: 400, statusMessage: 'File non valido' })
  }

  // 3. Tipo reale dal contenuto (non dall'estensione né dal Content-Type del client)
  const type = validateUploadedFile(fileField.data)
  const filename = safeFilename(fileField.filename, type)

  const displayName = (formData.find(f => f.name === 'name')?.data?.toString() || '').trim().slice(0, 200) || filename
  const isPrivate = formData.find(f => f.name === 'is_event_private')?.data?.toString() === 'true'

  // 4. Salvataggio in GridFS con i metadati di proprietà
  const db = await getDb()
  const bucket = new GridFSBucket(db, { bucketName: 'resources' })
  const uploadStream = bucket.openUploadStream(filename, {
    metadata: {
      displayName,
      association_id: asd._id,
      contentType: type.mime,
      size: fileField.data.length,
      is_event_private: isPrivate
    }
  })

  return new Promise((resolve, reject) => {
    uploadStream.on('finish', () => {
      resolve({
        _id: uploadStream.id,
        url: `/api/assets/${uploadStream.id}`,
        name: displayName
      })
    })
    uploadStream.on('error', (err) => {
      console.error('[UPLOAD] Errore salvataggio:', safeError(err))
      reject(createError({ statusCode: 500, statusMessage: 'Errore durante il salvataggio nel DB' }))
    })
    uploadStream.end(fileField.data)
  })
})
