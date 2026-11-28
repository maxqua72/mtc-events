// app/utils/debug-log.ts
// Messaggi di debug del client (1.2.0): scritti solo in sviluppo. Store e middleware girano anche
// durante il rendering lato server, quindi in produzione i loro console.log finivano nei log del server.
// Per vederli nel browser in produzione: localStorage.setItem('mtc-debug', '1') e ricaricare.
export const debugLog = (...args: unknown[]) => {
  if (import.meta.dev) return console.log(...args)
  if (import.meta.client) {
    try { if (localStorage.getItem('mtc-debug') === '1') console.log(...args) } catch { /* localStorage non disponibile */ }
  }
}
