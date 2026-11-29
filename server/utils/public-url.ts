// server/utils/public-url.ts
// Indirizzo pubblico dell'app, mittenti e quote delle email: dalla configurazione,
// mai dall'host della richiesta (l'header Host lo sceglie il client).
// Le variabili si leggono a runtime (process.env), non al build: il build.zip si crea in locale.
import { createError } from 'h3'

const DEV_BASE_URL = 'http://localhost:3000'

const isProduction = () => process.env.NODE_ENV === 'production'

let warned = false

/**
 * `PUBLIC_BASE_URL` normalizzato (es. `https://eventi.esempio.it`, senza `/` finale).
 * In produzione è obbligatorio: senza, le API che costruiscono link rispondono 503.
 * In sviluppo, se manca, vale `http://localhost:3000`.
 */
export const getPublicBaseUrl = (): string => {
  const raw = (process.env.PUBLIC_BASE_URL || '').trim()
  if (!raw) {
    if (!isProduction()) return DEV_BASE_URL
    if (!warned) {
      warned = true
      console.error('[CONFIG] PUBLIC_BASE_URL non configurato: link nelle email e QR non disponibili.')
    }
    throw createError({ statusCode: 503, statusMessage: 'Indirizzo pubblico non configurato.' })
  }

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'PUBLIC_BASE_URL non valido.' })
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw createError({ statusCode: 503, statusMessage: 'PUBLIC_BASE_URL non valido.' })
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
}

/** URL assoluto di un percorso dell'app (`/slug/join?t=...`) */
export const publicUrl = (path: string) => `${getPublicBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`

/** Link di attivazione (`/{slug}/join?t={token}`), con slug e token codificati */
export const joinUrl = (slug: string, token: string) =>
  publicUrl(`/${encodeURIComponent(slug)}/join?t=${encodeURIComponent(token)}`)

/** Nome visualizzato nel mittente: niente virgolette, a capo o parentesi angolari (header email) */
export const safeDisplayName = (name: unknown) =>
  String(name ?? '').replace(/[\r\n"<>\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'MTC Events'

/**
 * Mittente delle email, ad esempio `"Circolo" <invito@dominio>`.
 * Dominio: `EMAIL_FROM_DOMAIN`, altrimenti quello di `PUBLIC_BASE_URL` (deve essere verificato su Resend).
 * In sviluppo il mittente di prova di Resend.
 */
export const emailSender = (displayName: unknown, localPart: 'invito' | 'sistema') => {
  if (!isProduction()) return 'MTC Events <onboarding@resend.dev>'
  const domain = (process.env.EMAIL_FROM_DOMAIN || '').trim() || new URL(getPublicBaseUrl()).hostname
  return `"${safeDisplayName(displayName)}" <${localPart}@${domain}>`
}

const intFromEnv = (name: string, fallback: number) => {
  const value = Number.parseInt(process.env[name] || '', 10)
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

/** Quote di invio (piano gratuito di Resend: 100 al giorno, 3000 al mese; si resta sotto) */
export const emailQuota = () => ({
  daily: intFromEnv('EMAIL_DAILY_LIMIT', 90),
  monthly: intFromEnv('EMAIL_MONTHLY_LIMIT', 2800)
})
