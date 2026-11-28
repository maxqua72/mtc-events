// server/utils/asd-lifecycle.ts
// Ciclo di vita dei dati (1.2.0): niente cancellazioni definitive dal pannello.
//
// ASD ARCHIVIATA (`archived_at` valorizzato): sparisce dalle pagine pubbliche e dalle API dei
// visitatori e dei soci (404), i manager non possono più gestirla (403), i generatori non creano
// eventi. Tutti i dati restano nel DB e l'admin può riattivarla.
//
// TESSERA CHIUSA: la validità finisce oggi (`expiry_date` = adesso, `closed_at`). Il socio torna
// visitatore; la tessera resta nello storico e si riapre modificandone la scadenza.
// `closeMembership` è pensata anche per la futura procedura di aggiornamento periodico dell'elenco
// soci (chiudere chi ha lasciato l'ASD).
import { createError } from 'h3'

/** Filtro MongoDB per le ASD non archiviate (`archived_at` assente o null) */
export const ACTIVE_ASD = { archived_at: null } as const

export const isAsdArchived = (asd: any) => Boolean(asd?.archived_at)

/** ASD non archiviata con quello slug, o null */
export const findActiveAsdBySlug = async (db: any, slug: unknown) =>
  typeof slug === 'string' && slug ? await db.collection('associations').findOne({ slug, ...ACTIVE_ASD }) : null

/** ID delle ASD archiviate (per escluderne i dati, es. nel rolling notturno) */
export const archivedAsdIds = async (db: any) =>
  (await db.collection('associations').find({ archived_at: { $ne: null } }, { projection: { _id: 1 } }).toArray())
    .flatMap((a: any) => [a._id, String(a._id)])

/**
 * Chiude la tessera di un socio dell'ASD: la validità finisce ora.
 * Una tessera già scaduta non viene toccata (mai allungare una scadenza chiudendo).
 * @returns { closed: true } oppure { closed: false, alreadyExpired: true }; 404 se il socio non è di questa ASD
 */
export const closeMembership = async (db: any, asd: { _id: any }, membershipId: any, now = new Date()) => {
  const col = db.collection('memberships')
  const filter = { _id: membershipId, association_id: asdIdFilter(asd) }
  const result = await col.updateOne(
    { ...filter, expiry_date: { $gt: now } },
    { $set: { expiry_date: now, closed_at: now, updated_at: now } }
  )
  if (result.matchedCount > 0) return { closed: true }
  if (await col.findOne(filter)) return { closed: false, alreadyExpired: true }
  throw createError({ statusCode: 404, statusMessage: 'Socio non trovato.' })
}
