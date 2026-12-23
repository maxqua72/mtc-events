export const usePwaUtils = () => {
  const isPWA = () => {
    if (import.meta.server) return false
    return window.matchMedia('(display-mode: standalone)').matches || 
           window.navigator.standalone === true
        // || document.referrer.includes('android-app://')
  }

  const getPlatform = () => import.meta.server ? 'desktop' : detectPlatform(currentDevice())

  const isIOS = () => getPlatform() === 'ios'

  return { isIOS, isPWA, getPlatform }
}
