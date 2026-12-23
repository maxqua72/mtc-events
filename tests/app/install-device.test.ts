import { describe, expect, it } from 'vitest'
import { androidChromeIntent, detectBrowser, detectPlatform, resolveInstallView } from '../../app/utils/install-device'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

describe('detectPlatform', () => {
  it('riconosce iPhone, Android e computer', () => {
    expect(detectPlatform({ userAgent: `${IPHONE} Version/18.6 Mobile/15E148 Safari/604.1` })).toBe('ios')
    expect(detectPlatform({ userAgent: `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36` })).toBe('android')
    expect(detectPlatform({ userAgent: WINDOWS })).toBe('desktop')
  })

  it("distingue l'iPad, che si presenta come un Mac, da un Mac vero", () => {
    expect(detectPlatform({ userAgent: MAC, platform: 'MacIntel', touch: true })).toBe('ios')
    expect(detectPlatform({ userAgent: MAC, platform: 'MacIntel', touch: false })).toBe('desktop')
  })

  it('un PC Windows con schermo touch resta un computer', () => {
    expect(detectPlatform({ userAgent: WINDOWS, platform: 'Win32', touch: true })).toBe('desktop')
  })
})

describe('detectBrowser', () => {
  it.each([
    ['safari', `${IPHONE} Version/18.6 Mobile/15E148 Safari/604.1`],
    ['chrome', `${IPHONE} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`],
    ['firefox', `${IPHONE} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`],
    ['edge', `${IPHONE} Version/18.0 EdgiOS/140.0.0.0 Mobile/15E148 Safari/604.1`],
    ['in-app', `${IPHONE} Mobile/15E148 Instagram 380.0.0.0.0 (iPhone14,5; iOS 18_6; it_IT)`],
    ['in-app', `${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/500.0.0.0.0]`],
    ['in-app', `${IPHONE} GSA/380.0.0.0 Mobile/15E148 Safari/604.1`],
    ['in-app', `${IPHONE} Mobile/15E148`]
  ])('iPhone: %s', (expected, userAgent) => {
    expect(detectBrowser({ userAgent })).toBe(expected)
  })

  it.each([
    ['chrome', `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36`],
    ['samsung', `${ANDROID} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`],
    ['edge', `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36 EdgA/140.0.0.0`],
    ['opera', `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36 OPR/90.0.0.0`],
    ['firefox', 'Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0'],
    ['in-app', 'Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36'],
    ['in-app', `${ANDROID} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/500.0.0.0;]`]
  ])('Android: %s', (expected, userAgent) => {
    expect(detectBrowser({ userAgent })).toBe(expected)
  })
})

describe('resolveInstallView', () => {
  const android = { platform: 'android', browser: 'chrome', hasPrompt: false, promptExpired: false } as const

  it('Android: attende la richiesta, poi mostra il pulsante o le istruzioni', () => {
    expect(resolveInstallView(android)).toBe('waiting')
    expect(resolveInstallView({ ...android, hasPrompt: true })).toBe('prompt')
    expect(resolveInstallView({ ...android, promptExpired: true })).toBe('manual')
  })

  it('Android: una richiesta arrivata in ritardo riporta al pulsante', () => {
    expect(resolveInstallView({ ...android, hasPrompt: true, promptExpired: true })).toBe('prompt')
  })

  it('Android: Firefox passa subito alle istruzioni', () => {
    expect(resolveInstallView({ ...android, browser: 'firefox' })).toBe('manual')
  })

  it('browser interno di un\'app: prima va aperto il browser vero', () => {
    expect(resolveInstallView({ ...android, browser: 'in-app' })).toBe('in-app')
    expect(resolveInstallView({ ...android, platform: 'ios', browser: 'in-app' })).toBe('in-app')
  })

  it('iPhone: istruzioni; computer: QR anche se il browser potrebbe installare', () => {
    expect(resolveInstallView({ ...android, platform: 'ios', browser: 'safari' })).toBe('ios')
    expect(resolveInstallView({ ...android, platform: 'desktop', hasPrompt: true })).toBe('desktop')
  })
})

describe('androidChromeIntent', () => {
  it('costruisce il link per la stessa pagina', () => {
    expect(androidChromeIntent('https://eventi.esempio.it/club/installa'))
      .toBe('intent://eventi.esempio.it/club/installa#Intent;scheme=https;package=com.android.chrome;end')
  })

  it('rifiuta indirizzi non http', () => {
    expect(androidChromeIntent('javascript:alert(1)')).toBeNull()
    expect(androidChromeIntent('non un indirizzo')).toBeNull()
  })
})
