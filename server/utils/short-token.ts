// server/utils/short-token.ts
import { randomString } from './token-alphabet'

/**
 * Genera il codice corto del socio: 6 caratteri dell'alfabeto leggibile (1.2.0).
 * 32^6 ≈ 1,07 miliardi di combinazioni, contro i 16,7 milioni dei vecchi codici
 * esadecimali, che restano validi. Mostrato come ABC-DEF.
 */
export const generateShortToken = () => randomString(6)

export const showToken = (hex: string) => {
    return`${hex.slice(0, 3)}-${hex.slice(3)}`
}

/**
 * Genera un token unico verificando la sua esistenza nel database
 */
export const generateUniqueShortToken = async (db: any) => {
  let shortToken = ''
  let isUnique = false
  let attempts = 0

  while (!isUnique && attempts < 10) {
    shortToken = generateShortToken()
    // Verifichiamo l'esistenza nella collezione memberships
    const existing = await db.collection('memberships').findOne({ short_token: shortToken })
    if (!existing) {
      isUnique = true
    }
    attempts++
  }

  if (!isUnique) {
    throw createError({ 
      statusCode: 500, 
      statusMessage: 'Errore critico: Impossibile generare un token unico dopo 10 tentativi.' 
    })
  }

  return shortToken
}