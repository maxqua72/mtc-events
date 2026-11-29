// server/api/asd/[slug]/sync-status.get.ts
// Stato della tessera del socio, letto dalla SESSIONE (1.2.0).
// Prima il client mandava la propria email nell'header x-user-email: chiunque poteva leggere
// la tessera di un altro, e con l'email mascherata salvata dal client il socio perdeva la tessera.
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  const db = await getDb()
  const asd = typeof slug === 'string' && slug ? await db.collection('associations').findOne({ slug, ...ACTIVE_ASD }) : null
  if (!asd) throw createError({ statusCode: 404, statusMessage: 'ASD non trovata.' })

  const membership = await getSessionMembership(event, asd)
  if (!membership) {
    // Nessuna tessera in sessione (mai attivata su questo dispositivo, o disattivata dal manager)
    return { active: false }
  }

  return {
    active: true,
    profile: {
      id_membership: membership._id.toString(),
      name: membership.name,
      email: maskEmail(decrypt(membership.email)),
      start_date: membership.start_date,
      expiry_date: membership.expiry_date,
      role: 'MEMBER'
    }
  }
})
