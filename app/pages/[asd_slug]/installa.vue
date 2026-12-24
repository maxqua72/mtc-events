<template>
  <div class="min-h-svh bg-chess-dark text-white flex flex-col items-center px-6 py-10 text-center">
    <main class="w-full max-w-sm flex-1 flex flex-col justify-center gap-8">

      <header class="space-y-4">
        <div class="w-24 h-24 mx-auto rounded-3xl overflow-hidden bg-white flex items-center justify-center shadow-2xl">
          <img v-if="appIcon" :src="appIcon" alt="" class="w-full h-full object-contain">
          <Icon v-else name="fa6-solid:chess-knight" class="text-chess-dark text-5xl" />
        </div>
        <h1 class="text-2xl font-black tracking-tight leading-tight">{{ asdName }}</h1>
        <p v-if="!installed" class="text-white/70 text-sm leading-relaxed">
          Tutti gli eventi con un tocco, dalla schermata Home del telefono. L'app è gratuita e non serve registrarsi.
        </p>
      </header>

      <!-- Installazione completata -->
      <section v-if="installed" class="space-y-4" role="status">
        <Icon name="fa6-solid:circle-check" class="text-chess-gold text-5xl" />
        <h2 class="text-xl font-black">Fatto!</h2>
        <p class="text-white/80 text-sm leading-relaxed">
          Tra qualche secondo trovi l'icona sul telefono, nella schermata Home o tra le app. Da ora apri l'app da lì.
        </p>
        <p v-if="hasMembers" class="text-white/60 text-sm leading-relaxed">
          Sei socio? Inserisci il tuo codice nell'app, toccando «Sei socio?».
        </p>
      </section>

      <!-- Il dispositivo si conosce solo nel browser -->
      <section v-else-if="!view || view === 'waiting'" class="py-4" role="status">
        <Icon name="fa6-solid:circle-notch" class="text-chess-gold text-3xl animate-spin" />
        <p class="text-white/60 text-sm mt-3">Preparazione...</p>
      </section>

      <!-- Android: richiesta del browser -->
      <section v-else-if="view === 'prompt'">
        <button type="button" :class="primaryButton" @click="install">
          <Icon name="fa6-solid:circle-down" size="20" /> Installa l'app
        </button>
      </section>

      <!-- Browser interno di un'altra app -->
      <section v-else-if="view === 'in-app'" class="space-y-4">
        <h2 class="text-lg font-black">Apri questa pagina in {{ mainBrowser }}</h2>
        <p class="text-white/70 text-sm leading-relaxed">
          Da qui l'app non si può installare: la pagina è aperta dentro un'altra app.
        </p>
        <a v-if="chromeLink" :href="chromeLink" :class="primaryButton">
          <Icon name="fa6-solid:arrow-up-right-from-square" size="18" /> Apri in Chrome
        </a>
        <button type="button" :class="chromeLink ? secondaryButton : primaryButton" @click="copyLink">
          <Icon :name="copied ? 'fa6-solid:check' : 'fa6-solid:copy'" size="18" />
          {{ copied ? 'Link copiato' : 'Copia il link' }}
        </button>
        <p class="text-white/60 text-sm">Poi incollalo nella barra degli indirizzi di {{ mainBrowser }}:</p>
        <p class="select-all break-all text-chess-gold text-sm">{{ pageUrl }}</p>
      </section>

      <!-- iPhone, oppure Android senza richiesta del browser -->
      <section v-else-if="view === 'ios' || view === 'manual'" class="space-y-6">
        <h2 class="text-lg font-black">Installala in {{ steps.length }} passi</h2>
        <ol class="space-y-5 text-left">
          <li v-for="(step, i) in steps" :key="i" class="flex items-start gap-4">
            <span class="shrink-0 w-10 h-10 rounded-full bg-white/10 text-chess-gold font-black flex items-center justify-center">
              {{ i + 1 }}
            </span>
            <span class="pt-2 text-sm text-white/80 leading-relaxed">
              {{ step.before }}
              <strong class="text-white">{{ step.action }}</strong>
              <Icon v-if="step.icon" :name="step.icon" class="text-chess-gold mx-1 align-middle" size="18" />
              {{ step.after }}
            </span>
          </li>
        </ol>
        <p v-if="view === 'manual'" class="text-white/60 text-sm leading-relaxed">
          Se l'hai già installata, trovi l'icona nella schermata Home o tra le app.
        </p>
        <p v-else-if="hasMembers" class="text-white/60 text-sm leading-relaxed">
          Sei socio? Inserisci il codice dopo, nell'app aperta dalla nuova icona.
        </p>
        <button v-if="view === 'ios' && browser !== 'safari'" type="button" :class="secondaryButton" @click="copyLink">
          <Icon :name="copied ? 'fa6-solid:check' : 'fa6-solid:copy'" size="18" />
          {{ copied ? 'Link copiato: incollalo in Safari' : 'Non ci riesci? Copia il link per Safari' }}
        </button>
      </section>

      <!-- Computer -->
      <section v-else-if="view === 'desktop'" class="space-y-4">
        <h2 class="text-lg font-black">Inquadra il codice con il telefono</h2>
        <img v-if="qrCode" :src="qrCode" alt="Codice QR per aprire questa pagina sul telefono" width="220" height="220" class="mx-auto rounded-2xl">
        <p class="text-white/60 text-sm">Oppure apri questo indirizzo sul telefono:</p>
        <p class="select-all break-all text-chess-gold text-sm">{{ pageUrl }}</p>
      </section>
    </main>

    <NuxtLink :to="`/${slug}/events`" class="mt-10 py-3 text-white/60 hover:text-white text-sm underline underline-offset-4">
      {{ installed ? 'Vai agli eventi' : 'Continua senza installare' }}
    </NuxtLink>
  </div>
</template>

<script setup>
// Pagina di arrivo del pulsante «Installa l'app» sul sito dell'ASD: una sola azione, in base
// al dispositivo. L'installazione non può partire da sola: i browser chiedono un tocco.
definePageMeta({ layout: false })

// Tempo concesso al browser per inviare `beforeinstallprompt` prima di mostrare le istruzioni
const PROMPT_WAIT_MS = 4000

const buttonBase = 'w-full py-4 px-4 rounded-2xl font-black flex items-center justify-center gap-3 transition-transform active:scale-95'
const primaryButton = `${buttonBase} bg-chess-gold text-chess-dark text-lg`
const secondaryButton = `${buttonBase} bg-white/10 text-white text-sm`

const route = useRoute()
const asdStore = useAsdStore()
const pwaStore = usePwaStore()
const { isPWA } = usePwaUtils()

const slug = route.params.asd_slug
const asdName = computed(() => asdStore.info?.name || '')
const hasMembers = computed(() => asdStore.info?.has_members !== false)
const appIcon = computed(() => asdStore.info?.icon_192_url || asdStore.info?.logo_url)

useAsdHead()
useHead({ title: () => `Installa l'app - ${asdName.value}` })

const platform = ref(null)
const browser = ref(null)
const promptExpired = ref(false)
const prompting = ref(false)
const installed = ref(false)
const pageUrl = ref('')
const chromeLink = ref(null)
const qrCode = ref('')
const copied = ref(false)

const view = computed(() => platform.value && resolveInstallView({
  platform: platform.value,
  browser: browser.value,
  // Durante la conferma il pulsante resta al suo posto, dietro la finestra del browser
  hasPrompt: !!pwaStore.deferredPrompt || prompting.value,
  promptExpired: promptExpired.value
}))

const mainBrowser = computed(() => platform.value === 'ios' ? 'Safari' : 'Chrome')

const IOS_FIRST_STEP = {
  safari: { before: 'Tocca', action: 'Condividi', icon: 'fa6-solid:arrow-up-from-bracket', after: 'nella barra di Safari. Se non lo vedi, tocca prima i tre puntini.' },
  chrome: { before: 'Tocca', action: 'Condividi', icon: 'fa6-solid:arrow-up-from-bracket', after: 'accanto all\'indirizzo della pagina.' },
  other: { before: 'Apri il menu del browser e tocca', action: 'Condividi', icon: 'fa6-solid:arrow-up-from-bracket', after: '' }
}

const ANDROID_FIRST_STEP = {
  samsung: { before: 'Apri il', action: 'menu', icon: 'fa6-solid:bars', after: 'in basso a destra e tocca «Aggiungi pagina a».' },
  other: { before: 'Apri il', action: 'menu del browser', icon: 'fa6-solid:ellipsis-vertical', after: '(di solito i tre puntini).' }
}

const steps = computed(() => {
  if (view.value === 'ios') {
    return [
      IOS_FIRST_STEP[browser.value] || IOS_FIRST_STEP.other,
      { before: 'Scorri l\'elenco e scegli', action: '«Aggiungi alla schermata Home»', after: '' },
      { before: 'Tocca', action: '«Aggiungi»', after: 'in alto a destra. Poi apri l\'app dalla nuova icona.' }
    ]
  }
  return [
    ANDROID_FIRST_STEP[browser.value] || ANDROID_FIRST_STEP.other,
    browser.value === 'samsung'
      ? { before: 'Scegli', action: '«Schermata Home»', after: '' }
      : { before: 'Scegli', action: '«Installa app»', after: 'o «Aggiungi a schermata Home».' },
    { before: 'Conferma, poi apri l\'app', action: 'dalla nuova icona', after: '' }
  ]
})

const install = async () => {
  if (prompting.value) return
  prompting.value = true
  try {
    if (await pwaStore.promptInstall() === 'accepted') installed.value = true
  } catch {
    // Richiesta non più utilizzabile
  } finally {
    // Se è stata rifiutata resta la strada manuale
    promptExpired.value = true
    prompting.value = false
  }
}

let copiedTimer
const copyLink = async () => {
  try {
    await navigator.clipboard.writeText(pageUrl.value)
  } catch {
    // Alcuni browser interni non permettono la copia diretta: l'utente copia dalla finestra
    window.prompt('Copia questo indirizzo:', pageUrl.value)
    return
  }
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false }, 4000)
}

// Installazione fatta dal menu del browser, senza passare dal pulsante
const onInstalled = () => { installed.value = true }

let promptTimer
onMounted(async () => {
  // Aperta dall'app già installata: qui non c'è nulla da fare
  if (isPWA()) {
    await navigateTo(`/${slug}/events`, { replace: true })
    return
  }

  window.addEventListener('appinstalled', onInstalled)
  promptTimer = setTimeout(() => { promptExpired.value = true }, PROMPT_WAIT_MS)

  // Senza query: chi riceve il link apre la pagina pulita
  pageUrl.value = `${window.location.origin}/${slug}/installa`
  const device = currentDevice()
  browser.value = detectBrowser(device)
  platform.value = detectPlatform(device)

  if (platform.value === 'android') chromeLink.value = androidChromeIntent(pageUrl.value)

  if (platform.value === 'desktop') {
    try {
      const { toDataURL } = await import('qrcode')
      qrCode.value = await toDataURL(pageUrl.value, { width: 440, margin: 2 })
    } catch {
      // Senza QR resta l'indirizzo scritto sotto
    }
  }
})

onUnmounted(() => {
  window.removeEventListener('appinstalled', onInstalled)
  clearTimeout(promptTimer)
  clearTimeout(copiedTimer)
})
</script>
