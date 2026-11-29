// server/api/admin/associations/index.post.ts
export default defineEventHandler(async (event) => {
  const body = await validateBody(event, asdCreateSchema)
  const db = await getDb()

  if (await db.collection('associations').findOne({ slug: body.slug })) {
    throw createError({ statusCode: 409, statusMessage: 'Questo slug è già utilizzato.' })
  }

  const now = new Date()
  const newAsd = {
    ...body,
    theme_color: body.theme_color || '#3b82f6',
    logo_url: body.logo_url || null,
    created_at: now,
    updated_at: now
  }

  const result = await db.collection('associations').insertOne(newAsd)
  return { ...newAsd, _id: result.insertedId }
})
