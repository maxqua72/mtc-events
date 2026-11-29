export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  const db = await getDb()
  
  // Cerchiamo l'associazione per slug
  const asd = await db.collection('associations').findOne({ slug: slug, ...ACTIVE_ASD })

  if (!asd) {
    throw createError({
      statusCode: 404,
      statusMessage: `ASD con slug ${slug} non trovata`,
    })
  }

  // Solo i campi pubblici (server/utils/public-fields.ts)
  return toPublicAsd(asd)
})