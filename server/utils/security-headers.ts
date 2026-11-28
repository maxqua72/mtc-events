// server/utils/security-headers.ts
// Header di sicurezza aggiunti a ogni risposta e controllo dell'origine delle scritture.
import { createError, getHeader, type H3Event } from 'h3'

/**
 * Content Security Policy. Per ora in sola segnalazione (`Content-Security-Policy-Report-Only`):
 * il browser non blocca nulla, ma scrive in console cosa bloccherebbe. Quando la console è pulita
 * in produzione (pagine pubbliche, gestione, PWA, notifiche), si passa all'header vero.
 */
export const contentSecurityPolicy = ({ dev = false } = {}) => [
  "default-src 'self'",
  // Nuxt inserisce script inline (payload dello stato): servono finché non si usano i nonce
  // gstatic: Firebase caricato dallo script delle notifiche ad app chiusa (firebase-messaging-sw.js)
  "script-src 'self' 'unsafe-inline' https://www.gstatic.com" + (dev ? " 'unsafe-eval'" : ''),
  "style-src 'self' 'unsafe-inline'",
  // Immagini degli eventi anche da siti esterni (link inseriti dai manager)
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // Firebase Cloud Messaging; in sviluppo anche le icone remote e l'HMR di Vite
  "connect-src 'self' https://*.googleapis.com" + (dev ? ' https://api.iconify.design ws: wss:' : ''),
  // Anteprima dei PDF esterni (DocumentViewer)
  "frame-src 'self' https://docs.google.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ')

export const securityHeaders = ({ production = false, dev = false } = {}) => ({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy-Report-Only': contentSecurityPolicy({ dev }),
  // HTTPS obbligatorio per 180 giorni, solo per questo sottodominio (niente includeSubDomains)
  ...(production ? { 'Strict-Transport-Security': 'max-age=15552000' } : {})
})

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const hostOf = (value: string) => {
  try { return new URL(value).host.toLowerCase() } catch { return null }
}

/**
 * Protezione CSRF aggiuntiva (il cookie è già SameSite=Lax): una scrittura sulle API che arriva
 * da un browser con un `Origin` di un altro sito viene rifiutata con 403.
 * Ammessi: lo stesso host della richiesta e quello di PUBLIC_BASE_URL.
 * Senza `Origin` (cron, curl, app non browser) la richiesta passa: i browser lo mandano sempre
 * nelle richieste fetch/POST tra siti diversi.
 */
export const assertSameOrigin = (event: H3Event, publicBaseUrl?: string | null) => {
  if (!WRITE_METHODS.has(event.method)) return
  const origin = getHeader(event, 'origin')
  if (origin === undefined) return

  const allowed = new Set<string>()
  const host = getHeader(event, 'host')
  if (host) allowed.add(host.toLowerCase())
  const publicHost = publicBaseUrl ? hostOf(publicBaseUrl) : null
  if (publicHost) allowed.add(publicHost)

  const originHost = origin === 'null' ? null : hostOf(origin)
  if (!originHost || !allowed.has(originHost)) {
    throw createError({ statusCode: 403, statusMessage: 'Origine della richiesta non ammessa.' })
  }
}
