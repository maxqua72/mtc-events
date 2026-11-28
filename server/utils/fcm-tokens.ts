// server/utils/fcm-tokens.ts
// Token push (Firebase Cloud Messaging) salvati su tessere e utenti (1.2.0).

/** Dispositivi ricordati per tessera/utente: i più vecchi oltre questo numero vengono dimenticati */
export const MAX_FCM_TOKENS = 10

/** Errori di Firebase che indicano un token non più valido (app disinstallata, permesso revocato...) */
export const INVALID_TOKEN_ERRORS = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument'
])

/**
 * Aggiunge il token in fondo alla lista (togliendo l'eventuale copia precedente) e tiene solo
 * gli ultimi MAX_FCM_TOKENS. Due scritture: MongoDB non permette $pull e $push sullo stesso campo.
 */
export const addFcmToken = async (collection: any, filter: Record<string, any>, token: string) => {
  await collection.updateOne(filter, { $pull: { fcm_tokens: token } })
  return await collection.updateOne(filter, {
    $push: { fcm_tokens: { $each: [token], $slice: -MAX_FCM_TOKENS } },
    $set: { updated_at: new Date() }
  })
}

/**
 * Dopo un invio (sendEach), toglie dalla lista i token che Firebase ha rifiutato come non validi.
 * `tokens[i]` deve corrispondere a `responses[i]`.
 * @returns quanti token sono stati rimossi
 */
export const pruneInvalidFcmTokens = async (collection: any, filter: Record<string, any>, tokens: string[], responses: any[]) => {
  const invalid = tokens.filter((_, i) => INVALID_TOKEN_ERRORS.has(responses?.[i]?.error?.code))
  if (invalid.length) await collection.updateOne(filter, { $pull: { fcm_tokens: { $in: invalid } } })
  return invalid.length
}
