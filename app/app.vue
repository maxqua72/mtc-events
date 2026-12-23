<script setup>
const userStore = useUserStore()
const pwaStore = usePwaStore()
const error = useError()

if (import.meta.client) {
  // 1. Inizializza subito piattaforma e stato standalone
  pwaStore.initPwaDetection()

  // 2. Ascolta l'evento prima che svanisca
  window.addEventListener('beforeinstallprompt', (e) => {
    debugLog('✅ Evento intercettato in app.vue')
    e.preventDefault()
    pwaStore.deferredPrompt = e
  })

  // 3. Opzionale: pulisci se installata con altri metodi
  window.addEventListener('appinstalled', () => {
    pwaStore.isAlreadyStandalone = true
    pwaStore.deferredPrompt = null
  })
}

let lastRefresh = 0
const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible') {
    const now = Date.now()
    // Aggiorna solo se sono passati almeno 30 secondi dall'ultimo refresh
    if (now - lastRefresh > 30000) {
      debugLog('PWA riattivata: sincronizzazione dati globale...')
      
      // Questo comando di Nuxt rinfresca TUTTI i useFetch e useAsyncData 
      // attivi nella pagina 
      // corrente
      refreshNuxtData()
      lastRefresh = now
    }
  }
}

onMounted(async () => {
  // Se al mount del client siamo su una rotta valida ma Nuxt è rimasto incastrato su un errore vecchio
  if (error.value) {
    debugLog("🧹 Rilevato stato d'errore residuo, forzo il clear...");
    clearError()
  }

  // Carica i dati salvati nel localStorage all'avvio dell'app
  //await userStore.initStore()

  document.addEventListener('visibilitychange', handleVisibilityChange)
  // Opzionale: gestisce anche il ritorno online se cade la connessione
  window.addEventListener('online', refreshNuxtData)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('online', refreshNuxtData)
})

// Un solo manifest per pagina, scelto qui: quello dell'ASD nelle sue pagine, altrimenti quello
// generico. Con due manifest il browser potrebbe installare l'app sbagliata.
const route = useRoute()
useHead({
  link: [
    {
      rel: 'manifest',
      key: 'manifest',
      href: () => route.params.asd_slug
        ? `/api/pwa/${route.params.asd_slug}/manifest.json`
        : '/manifest.webmanifest'
    }
  ]
})
</script>


<template>
  <div>
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <ClientOnly>
      <!-- <PwaUpdateBanner /> -->
      <FcmHandler />
    </ClientOnly>
    
  </div>
</template>
