// server/middleware/01.session.ts (dopo 00.security, prima di auth.ts)
// Registro delle sessioni: registra, rinnova (cookie senza scadenza finché si usa l'app)
// e cancella le sessioni revocate. Dettagli in server/utils/session-registry.ts.
export default defineEventHandler(async (event) => {
  try {
    await checkSession(event)
  } catch (error) {
    // Un problema del registro non deve bloccare l'app: la sessione resta valida come prima
    console.error('[SESSIONI] Controllo non riuscito:', safeError(error))
  }
})
