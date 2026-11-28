// server/api/health.get.ts
// Controllo pubblico per un servizio di monitoraggio (1.2.0): solo "ok", nessun dettaglio.
// 200 se l'app e il database rispondono, altrimenti 503. I dettagli sono in /admin/stato.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const ms = await pingDatabase(await getDb()).catch(() => null)
  if (ms === null) {
    setResponseStatus(event, 503)
    return { ok: false }
  }
  return { ok: true }
})
