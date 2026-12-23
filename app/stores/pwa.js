// stores/pwa.js
import { defineStore } from 'pinia'

export const usePwaStore = defineStore('pwa', {
  state: () => ({
    deferredPrompt: null,    // Richiesta di installazione di Android/PC (la salva app.vue)
    showInstallGuidance: false, // Finestra per iOS nelle pagine senza ASD
    platform: 'unknown',     // 'ios', 'android', 'desktop'
    isAlreadyStandalone: false
  }),

  getters: {
    // Se mostrare il tasto "Installa"
    canInstall: (state) => {
      if (import.meta.server) return false
      if (state.isAlreadyStandalone) return false
      if (state.platform === 'ios') return true
      return !!state.deferredPrompt
    }
  },

  actions: {
    initPwaDetection() {
      if (import.meta.server) return

      this.isAlreadyStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone
      this.platform = detectPlatform(currentDevice())
    },

    /**
     * Mostra la richiesta del browser. Vale una volta sola: dopo l'uso va scartata anche se
     * l'utente rifiuta, altrimenti il pulsante resterebbe visibile senza fare nulla.
     * @returns {Promise<'accepted'|'dismissed'|null>} null se la richiesta non è disponibile
     */
    async promptInstall() {
      const prompt = this.deferredPrompt
      if (!prompt) return null
      this.deferredPrompt = null
      await prompt.prompt()
      const { outcome } = await prompt.userChoice
      return outcome
    },

    /** Tasto "Installa": richiesta del browser se c'è, altrimenti la pagina con le istruzioni */
    async installApp(slug) {
      if (this.deferredPrompt) {
        await this.promptInstall()
      } else if (slug) {
        await navigateTo(`/${slug}/installa`)
      } else if (this.platform === 'ios') {
        this.showInstallGuidance = true
      }
    }
  }
})
