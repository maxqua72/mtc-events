// stores/pwa.js
import { defineStore } from 'pinia'

export const usePwaStore = defineStore('pwa', {
  state: () => ({
    deferredPrompt: null,    // Richiesta di installazione di Android/PC (la salva app.vue)
    showInstallGuidance: false, // Finestra con i passi per iOS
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
     * Pagina /installa: mostra la richiesta del browser. Vale una volta sola, quindi dopo l'uso
     * si scarta anche se l'utente rifiuta: la pagina passa alle istruzioni.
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

    /** Tasto "Installa" della barra in basso */
    async installApp() {
      if (this.platform === 'ios') {
        // Su iOS non c'è automatismo: finestra con i passi
        this.showInstallGuidance = true
      } else if (this.deferredPrompt) {
        this.deferredPrompt.prompt()
        const { outcome } = await this.deferredPrompt.userChoice
        if (outcome === 'accepted') {
          this.deferredPrompt = null
        }
      }
    }
  }
})
