// server/plugins/config-check.ts
// All'avvio, in produzione, segnala nel log la configurazione mancante (senza mai stamparne i valori).
// Non blocca l'avvio: le funzioni che ne hanno bisogno rispondono 503.
export default defineNitroPlugin(() => {
  if (process.env.NODE_ENV !== 'production') return

  const problems: string[] = []
  try {
    getPublicBaseUrl()
  } catch {
    problems.push('PUBLIC_BASE_URL mancante o non valido: link nelle email, QR e notifiche non disponibili')
  }
  if ((process.env.CRON_SECRET || '').trim().length < 16) {
    problems.push('CRON_SECRET mancante o più corto di 16 caratteri: i cron rispondono 503')
  }

  for (const problem of problems) console.error(`[CONFIG] ${problem}`)
})
