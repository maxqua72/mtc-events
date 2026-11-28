// server/utils/credentials.ts
// Password di admin e manager con credenziali: verifica, policy e sessione.
import { scryptSync, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'

export const PASSWORD_MIN_LENGTH = 8
/** Oltre questa lunghezza scrypt diventa un costo inutile per il server */
export const PASSWORD_MAX_LENGTH = 128

/** Confronto a tempo costante con l'hash salvato in `users.credentials` */
export const verifyStoredPassword = (password: string, credentials: { password_hash?: string, salt?: string }) => {
  const { password_hash, salt } = credentials || {}
  if (typeof password_hash !== 'string' || typeof salt !== 'string') return false
  const expected = Buffer.from(password_hash, 'hex')
  const actual = scryptSync(password, salt, 64)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/** Messaggio d'errore se la nuova password non rispetta la policy, altrimenti null */
export const passwordPolicyError = (newPassword: unknown, oldPassword?: string): string | null => {
  if (typeof newPassword !== 'string') return 'Password non valida.'
  if (newPassword.length < PASSWORD_MIN_LENGTH) return `La password deve avere almeno ${PASSWORD_MIN_LENGTH} caratteri.`
  if (newPassword.length > PASSWORD_MAX_LENGTH) return `La password può avere al massimo ${PASSWORD_MAX_LENGTH} caratteri.`
  if (!newPassword.trim()) return 'La password non può essere fatta solo di spazi.'
  if (oldPassword !== undefined && newPassword === oldPassword) return 'La nuova password deve essere diversa da quella attuale.'
  return null
}

/** Crea la sessione (cookie sigillato) per un utente con credenziali e restituisce i dati per lo store */
export const createCredentialsSession = async (event: H3Event, user: any) => {
  // Se sul DB l'utente ha ASD duplicate (dati storici), teniamo una sola voce per slug
  const rawManagedAsds = user.managed_asds || []
  const cleanedManagedAsds = Array.from(
    new Map(rawManagedAsds.map((item: any) => [item.asd_slug, item])).values()
  )

  // Questi sono i dati che useUserSession() leggerà nel frontend.
  // I permessi veri vengono riletti dal DB a ogni richiesta (server/utils/auth.ts).
  const sessionUser = {
    id: user._id.toString(),
    email: user.email,
    is_admin: user.is_admin || false,
    managed_asds: cleanedManagedAsds,
    name: user.name || 'Admin'
  }

  await setUserSession(event, {
    user: sessionUser,
    loggedInAt: new Date().toISOString()
  })
  return sessionUser
}
