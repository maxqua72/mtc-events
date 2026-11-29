// server/api/manager/[slug]/memberships/[id]/close.post.ts
// Chiude la tessera di un socio che ha lasciato l'ASD: la validità finisce ora.
// Niente cancellazione: la tessera resta nello storico e si riapre modificandone la scadenza.
export default defineEventHandler(async (event) => {
  const id = routeObjectId(event, 'id', 'ID socio')
  const asd = await getManagedAsd(event)
  const db = await getDb()

  const result = await closeMembership(db, asd, id)
  return { success: true, ...result }
})
