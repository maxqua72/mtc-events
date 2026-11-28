// server/api/manager/[slug]/memberships/index.post.ts
// Crea o modifica un socio. Con `_id` modifica il socio di QUESTA ASD; senza, lo crea.
// L'email è cifrata (IV casuale): i doppioni si riconoscono dall'impronta `email_hash` (blind index).
import { randomUUID, randomInt } from 'node:crypto'

export default defineEventHandler(async (event) => {
  const asd = await getManagedAsd(event)
  const body = await validateBody(event, membershipSchema)
  const db = await getDb()

  const isEdit = !!body._id
  const encryptedEmail = encrypt(body.email)
  const encryptedSurname = encrypt(body.surname)
  const emailHash = emailBlindIndex(body.email)

  // Una sola tessera per email nella stessa ASD (prima il controllo cercava l'email cifrata e non trovava mai nulla)
  const duplicate = await db.collection('memberships').findOne({
    association_id: asdIdFilter(asd),
    email_hash: emailHash,
    ...(isEdit ? { _id: { $ne: toObjectId(body._id) } } : {})
  })
  if (duplicate) {
    throw createError({ statusCode: 409, statusMessage: 'Esiste già un socio con questa email in questa ASD.' })
  }

  const start = new Date(body.start_date)
  const expiry = new Date(body.expiry_date)
  if (isNaN(start.getTime()) || isNaN(expiry.getTime())) {
    throw createError({ statusCode: 400, statusMessage: 'Date non valide.' })
  }

  const updateData = {
    name: body.name,
    surname: encryptedSurname,
    email: encryptedEmail,
    email_hash: emailHash,
    member_code: body.member_code || `TESS-${new Date().getFullYear()}-${randomInt(1000, 10000)}`,
    start_date: start,
    expiry_date: expiry,
    status: body.status || 'active',
    updated_at: new Date()
  }

  if (isEdit) {
    // Modifica: il socio deve esistere in questa ASD (niente upsert con un _id scelto dal client)
    const result = await db.collection('memberships').updateOne(
      { _id: toObjectId(body._id), association_id: asdIdFilter(asd) },
      { $set: updateData }
    )
    if (result.matchedCount === 0) {
      throw createError({ statusCode: 404, statusMessage: 'Socio non trovato.' })
    }
    return { success: true, id: body._id }
  }

  // Nuovo socio
  const short_token = await generateUniqueShortToken(db)
  const result = await db.collection('memberships').insertOne({
    ...updateData,
    association_id: asd._id,
    join_token: randomUUID(),
    short_token,
    fcm_tokens: [],
    created_at: new Date()
  })

  return {
    success: true,
    id: result.insertedId,
    short_token
  }
})
