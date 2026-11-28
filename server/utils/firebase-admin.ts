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
    console.log('[FIREBASE ADMIN] ✅ Inizializzato correttamente')
  } catch (error) {
    // Né l'errore intero né il suo messaggio: un JSON non valido ne riporterebbe un pezzo (chiave privata)
    const e = error as any
    console.error(`[FIREBASE ADMIN] ❌ Inizializzazione fallita (${e?.code || e?.name || 'errore'}): controllare FIREBASE_SERVICE_ACCOUNT.`)
  }
}
export const fbMessaging = admin.messaging()
export const fbAdmin = admin