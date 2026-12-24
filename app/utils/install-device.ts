// app/utils/install-device.ts
// Riconosce dispositivo e browser per la pagina di installazione (/<slug>/installa).
// Funzioni pure: usate dalla pagina, dallo store pwa e dai test.

export type InstallPlatform = 'ios' | 'android' | 'desktop'

export type InstallBrowser =
  | 'safari' | 'chrome' | 'edge' | 'firefox' | 'opera' | 'samsung'
  // Browser interno di un'altra app (Instagram, Facebook...): non può installare la PWA
  | 'in-app'
  | 'other'

export type InstallView =
  | 'prompt'   // il browser ha dato la richiesta di installazione: basta un pulsante
  | 'waiting'  // la richiesta può ancora arrivare
  | 'manual'   // Android: istruzioni dal menu del browser
  | 'ios'      // iPhone e iPad: istruzioni passo passo
  | 'in-app'   // bisogna prima aprire la pagina nel browser vero
  | 'desktop'  // QR da inquadrare con il telefono

export interface DeviceInfo {
  userAgent: string
  /** `navigator.platform` */
  platform?: string
  /** Schermo touch: distingue l'iPad, che si presenta come un Mac */
  touch?: boolean
}

export const detectPlatform = ({ userAgent, platform = '', touch = false }: DeviceInfo): InstallPlatform => {
  if (/iPad|iPhone|iPod/.test(platform) || /iPad|iPhone|iPod/.test(userAgent)) return 'ios'
  if (userAgent.includes('Mac') && touch) return 'ios'
  if (/Android/.test(userAgent)) return 'android'
  return 'desktop'
}

// App che aprono i link in un proprio browser. GSA è l'app Google.
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|Pinterest|TikTok|musical_ly|BytedanceWebview|MicroMessenger|Twitter|Telegram|WhatsApp|\bLine\/|\bGSA\//i

export const detectBrowser = (device: DeviceInfo): InstallBrowser => {
  const ua = device.userAgent
  const platform = detectPlatform(device)

  if (platform !== 'desktop') {
    if (IN_APP.test(ua)) return 'in-app'
    // WebView di Android
    if (platform === 'android' && /;\s*wv\)/.test(ua)) return 'in-app'
  }

  if (/EdgiOS|EdgA|Edg\//.test(ua)) return 'edge'
  if (/FxiOS|Firefox\//.test(ua)) return 'firefox'
  if (/OPR\/|OPT\/|OPiOS/.test(ua)) return 'opera'
  if (/SamsungBrowser/.test(ua)) return 'samsung'
  if (/CriOS|Chrome\//.test(ua)) return 'chrome'
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'safari'
  // Su iOS ogni browser vero dichiara "Safari/": se manca è la finestra interna di un'app
  if (platform === 'ios' && !/Safari\//.test(ua)) return 'in-app'
  return 'other'
}

export const resolveInstallView = (state: {
  platform: InstallPlatform
  browser: InstallBrowser
  /** È arrivato `beforeinstallprompt` e non è ancora stato usato */
  hasPrompt: boolean
  /** È passato il tempo di attesa della richiesta, oppure l'utente l'ha rifiutata */
  promptExpired: boolean
}): InstallView => {
  if (state.platform === 'desktop') return 'desktop'
  if (state.platform === 'ios') return state.browser === 'in-app' ? 'in-app' : 'ios'
  if (state.hasPrompt) return 'prompt'
  if (state.browser === 'in-app') return 'in-app'
  // Firefox non invia mai la richiesta: inutile aspettarla
  if (state.promptExpired || state.browser === 'firefox') return 'manual'
  return 'waiting'
}

/**
 * Link che su Android apre la stessa pagina in Chrome uscendo dal browser interno di un'app.
 * Restituisce null se l'indirizzo non è http(s).
 */
export const androidChromeIntent = (pageUrl: string): string | null => {
  let url: URL
  try {
    url = new URL(pageUrl)
  } catch {
    return null
  }
  const scheme = url.protocol.replace(':', '')
  if (scheme !== 'https' && scheme !== 'http') return null
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${scheme};package=com.android.chrome;end`
}

/** Dispositivo corrente (solo nel browser) */
export const currentDevice = (): DeviceInfo => ({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  touch: 'ontouchend' in document
})
