/**
 * Icone, titolo e colore dell'app per l'ASD corrente (il manifest lo sceglie app.vue).
 * Usato dal layout default e dalle pagine senza layout che permettono l'installazione
 * (/<slug>/installa).
 */
export const useAsdHead = () => {
  const asdStore = useAsdStore()

  // Icona per iOS: quella 180x180, poi il logo, poi il file statico
  const appleIcon = computed(() =>
    asdStore.info?.icon_180_url || asdStore.info?.logo_url || '/pwa-192x192.png'
  )

  useHead({
    link: [
      { rel: 'apple-touch-icon', href: appleIcon, key: 'apple-icon' },
      { rel: 'icon', key: 'dynamic-favicon', href: computed(() => asdStore.info?.logo_url || '/favicon.ico') }
    ],
    meta: [
      { name: 'apple-mobile-web-app-title', content: computed(() => asdStore.info?.name || 'MTC Events'), key: 'apple-title' },
      { name: 'theme-color', content: computed(() => asdStore.info?.theme_color || '#1a1a1a'), key: 'theme-color' },
      // Forza la visualizzazione corretta su iOS
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' }
    ]
  })
}
