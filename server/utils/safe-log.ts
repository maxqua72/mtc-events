// server/utils/safe-log.ts
// Messaggi d'errore da scrivere nei log senza dati sensibili.
// Regola del progetto: nei log niente token, email in chiaro, sessioni o segreti.

const REDACTIONS: Array<[RegExp, string | ((m: string) => string)]> = [
  // credenziali negli URI: mongodb://utente:password@host -> mongodb://***@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(:[^\s/@]*)?@/gi, '$1***@'],
  // header Authorization e simili
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***'],
  // chiavi private PEM
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[chiave privata]'],
  // email: si tiene solo il dominio
  [/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '***@$1'],
  // sequenze lunghe da token (FCM, JWT, hash, chiavi API): 32+ caratteri senza spazi né "/".
  // Gli ObjectId (24 caratteri) e i percorsi dei file restano leggibili.
  [/[A-Za-z0-9_:.+=-]{32,}/g, '[redatto]']
]

/** Testo ripulito da credenziali, token, chiavi ed email */
export const redactSensitive = (text: unknown): string => {
  let out = String(text ?? '')
  for (const [pattern, replacement] of REDACTIONS) {
    out = out.replace(pattern, replacement as any)
  }
  return out
}

/** Nome, codice e messaggio di un errore, ripuliti. Mai l'oggetto intero (può contenere richieste, header, dati). */
export const safeError = (error: unknown): string => {
  const e = error as any
  if (!e || typeof e !== 'object') return redactSensitive(e)
  const parts = [e.name || 'Error']
  if (e.code !== undefined) parts.push(`[${redactSensitive(e.code)}]`)
  if (e.message) parts.push(redactSensitive(e.message))
  return parts.join(' ')
}
