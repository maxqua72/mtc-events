// server/middleware/00.security.ts (il prefisso 00 lo fa girare prima di auth.ts)
// Su ogni richiesta: header di sicurezza e, per le scritture sulle API, controllo dell'origine.
export default defineEventHandler((event) => {
  setHeaders(event, securityHeaders({
    production: process.env.NODE_ENV === 'production',
    dev: Boolean(import.meta.dev)
  }))

  if (event.path.startsWith('/api/')) {
    let publicBaseUrl: string | null = null
    try { publicBaseUrl = getPublicBaseUrl() } catch { /* non configurato: vale solo l'host della richiesta */ }
    assertSameOrigin(event, publicBaseUrl)
  }
})
