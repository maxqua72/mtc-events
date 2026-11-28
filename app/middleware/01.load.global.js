// middleware/01.load.global.ts
export default defineNuxtRouteMiddleware(async (to) => {
  const asdStore = useAsdStore()
  const userStore = useUserStore()

  console.log(`[MIDDLEWARE LOAD] 🚦 Entrato per la rotta: ${to.path} (Server: ${import.meta.server})`);
  console.log(`[MIDDLEWARE LOAD] 📊 Stato store pre-init - isInitialized: ${userStore.isInitialized}, hasAuth: ${!!userStore.auth}`);

  // 1. INIZIALIZZAZIONE STORE (Nessuna esclusione per /admin!)
  // Deve girare sia su Server che su Client per sincronizzare Nuxt Auth Utils
  // Nel browser sempre: initStore legge il localStorage una volta anche se lo store arriva
  // già inizializzato dal rendering lato server (1.2.0)
  if (!userStore.isInitialized || import.meta.client) {
    await userStore.initStore()
  }

  console.log(`[MIDDLEWARE LOAD] 🏁 Uscito da middleware. isInitialized: ${userStore.isInitialized}, isAdmin: ${userStore.isAdmin}`);

  // 1. ESCLUSIONE SISTEMA E ADMIN
  // Non eseguire il middleware se:
  // - La rotta inizia con /admin
  // - La rotta inizia con /api (anche se di solito i middleware non intercettano le API, meglio essere sicuri)
  // - È un file statico (contiene un punto) o una rotta interna Nuxt (_nuxt)
  if (
    //to.path.startsWith('/admin') || 
    to.path.startsWith('/login') || 
    to.path.startsWith('/api') ||
    to.path.startsWith('/img') ||
    to.path.includes('.') ||
    to.path.startsWith('/_')
  ) {
    return
  }
/*
  // FORZA l'idratazione dello store sul client
  if (import.meta.client && !userStore.isInitialized) {
    await userStore.initStore()
  }
  */
  // Estraiamo lo slug dai parametri della rotta
  // Assicurati che la cartella in pages si chiami [asd_slug]
  const slug = to.params.asd_slug

  if (slug) {
    // Tessera del socio: il server la riconosce dalla sessione (1.2.0). Con una tessera locale si
    // verifica che sia ancora valida; senza, si controlla una volta se la sessione ne contiene una.
    // Solo nel browser e senza 'await': la pagina si carica subito, il sync avviene in background.
    if (import.meta.client) {
      userStore.syncMembership(slug)
    }

    // Ottimizzazione: se l'ASD è già caricata e lo slug coincide, non fare nulla
    if (asdStore.info?.slug === slug) {
      userStore.trackAsdVisit(slug)
      return
    }
    
    // Altrimenti carichiamo i dati
    try {
      await asdStore.loadAsd(slug)
    } catch (e) {
    throw createError({
      statusCode: 404,
      message: `L'associazione "${slug}" non è censita nei nostri sistemi.`,
      fatal: true
    })
  }

    // Se dopo il caricamento l'info è ancora null, l'ASD non esiste
    if (!asdStore.info) {
      throw createError({
        statusCode: 404,
        message: `L'associazione "${slug}" non è censita nei nostri sistemi.`,
        fatal: true // Importante: forza la visualizzazione della pagina di errore anche lato client
      })
    }


    // 2. NUOVA LOGICA: Registra l'interesse dell'utente per questa ASD
    // Questo permette l'installazione progressiva della dashboard multi-associazione
    userStore.trackAsdVisit(slug)

  } else if (!to.path.startsWith('/admin')) {
    // Opzionale: se non siamo in una rotta ASD e nemmeno in admin, 
    // potremmo voler resettare lo store
    asdStore.info = null 
  }
})