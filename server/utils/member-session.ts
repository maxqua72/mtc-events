// server/utils/member-session.ts
// Identità del socio nella sessione (1.2.0).
// Il socio non ha credenziali: entra una volta con il codice (o il QR) e da lì in poi
// il server lo riconosce dal cookie di sessione, mai da un'email mandata dal client.
//
// L'ID della tessera sta in `session.secure.memberships[slug]`: la parte `secure` resta
// sul server (non esce da /api/_auth/session) e non rende il socio "loggato" come admin/manager.
import type { H3Event } from 'h3'

/** Collega alla sessione la tessera del socio per quell'ASD (le altre ASD e l'eventuale login manager restano) */
export const setMemberSession = async (event: H3Event, slug: string, membershipId: unknown) => {
  await setUserSession(event, {
    secure: { memberships: { [slug]: String(membershipId) } }
  } as any)
}

/** ID della tessera in sessione per l'ASD, o null */
export const getSessionMembershipId = async (event: H3Event, slug: string): Promise<string | null> => {
  const session = await getUserSession(event) as any
  const id = session?.secure?.memberships?.[slug]
  return typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id) ? id : null
}

/**
 * Tessera del socio in sessione per l'ASD, solo se esiste ancora, appartiene all'ASD, è attiva
 * e non scaduta. Se il manager la disattiva o la chiude, il socio torna visitatore; se poi la
 * rinnova, la sessione la ritrova (niente codice da reinserire).
 */
export const getSessionMembership = async (event: H3Event, asd: { _id: any, slug: string }) => {
  const id = await getSessionMembershipId(event, asd.slug)
  if (!id) return null
  const db = await getDb()
  return await db.collection('memberships').findOne({
    _id: toObjectId(id),
    association_id: asdIdFilter(asd),
    status: 'active',
    expiry_date: { $gt: new Date() }
  })
}
