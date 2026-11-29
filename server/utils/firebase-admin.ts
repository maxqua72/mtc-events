import admin from 'firebase-admin'

// In Nuxt 4, usiamo runtimeConfig invece di process.env direttamente 
// per una migliore integrazione
//const config = useRuntimeConfig()

if (!admin.apps.length) {
  try {
    // Nota: assicurati che la variabile sia definita nel nuxt.config 
    // sotto 'runtimeConfig' (non public) o recuperala così:
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')

    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount)
    })
    log.info('[FIREBASE ADMIN] ✅ Inizializzato correttamente')
  } catch (error) {
    // Né l'errore intero né il suo messaggio: un JSON non valido ne riporterebbe un pezzo (chiave privata)
    const e = error as any
    console.error(`[FIREBASE ADMIN] ❌ Inizializzazione fallita (${e?.code || e?.name || 'errore'}): controllare FIREBASE_SERVICE_ACCOUNT.`)
  }
}
// Senza FIREBASE_SERVICE_ACCOUNT valido l'app deve partire lo stesso (notifiche disattivate):
// admin.messaging() all'avvio farebbe cadere il server, quindi viene chiamato solo all'invio.
export const fbMessaging = {
  sendEach: (...args: Parameters<ReturnType<typeof admin.messaging>['sendEach']>) => {
    if (!admin.apps.length) {
      throw createError({ statusCode: 503, statusMessage: 'Notifiche non configurate sul server (FIREBASE_SERVICE_ACCOUNT).' })
    }
    return admin.messaging().sendEach(...args)
  }
}
export const fbAdmin = admin