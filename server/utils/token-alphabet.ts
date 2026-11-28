// server/utils/token-alphabet.ts
import { randomInt } from 'node:crypto'

/** Alfabeto leggibile: niente 0, 1, I, O (si confondono a voce e a mano) */
export const READABLE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

/** Stringa casuale con generatore crittografico (crypto.randomInt, senza bias) */
export const randomString = (length: number, alphabet = READABLE_ALPHABET) => {
  let out = ''
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)]
  return out
}
