// composables/useFcmSync.js
// Registrazione del dispositivo per le notifiche push di un'ASD (1.2.0).
// Usata in automatico da FcmHandler (solo se il permesso è già concesso) e dal pulsante
// "Attiva notifiche" del profilo (che chiede il permesso: serve un tocco dell'utente, su iPhone
// in particolare). Il server riconosce socio o manager dalla sessione.

/**
 * Stato delle notifiche su questo dispositivo:
 * - 'unsupported': il browser non le supporta (su iPhone: solo con l'app installata sulla schermata Home)
 * - 'denied': bloccate dall'utente (si riattivano dalle impostazioni del browser o del telefono)
 * - 'default': mai chieste
 * - 'granted': concesse
 */
export const notificationPermission = () => {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported'
  return Notification.permission
}

export const useFcmSync = () => {
  const nuxtApp = useNuxtApp()
  const userStore = useUserStore()

  /**
   * Registra il token del dispositivo per l'ASD, se non è già registrato.
   * @returns 'synced' | 'already' | 'unsupported' | 'denied' | 'default' | 'no-identity' | 'error'
   */
  const syncFcmToken = async (slug, { prompt = false } = {}) => {
    if (!slug) return 'error'
    const permission = notificationPermission()
    if (permission === 'unsupported' || permission === 'denied') return permission
    if (permission === 'default' && !prompt) return 'default'

    // Solo chi ha un'identità per l'ASD (manager/admin con login, o socio) riceve notifiche
    const identity = userStore.identities?.[slug]
    if (!userStore.auth?.email && !identity?.email) return 'no-identity'

    const fcm = nuxtApp.$fcm
    if (!fcm) return 'unsupported'

    try {
      const token = await fcm.requestForToken({ prompt })
      if (!token) return notificationPermission() === 'granted' ? 'error' : notificationPermission()
      if (userStore.fcmSynced?.[slug] === token) return 'already'

      await $fetch(`/api/asd/${slug}/sync-fcm-token`, { method: 'POST', body: { token } })
      userStore.markFcmSynced(slug, token)
      return 'synced'
    } catch (err) {
      console.error('[FCM] Errore sincronizzazione:', err?.statusCode || err?.message)
      return 'error'
    }
  }

  return { syncFcmToken, notificationPermission }
}
