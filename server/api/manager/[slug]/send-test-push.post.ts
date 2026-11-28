// server/api/manager/[slug]/send-test-push.post.ts
// Notifica di prova del manager a un socio della sua ASD (scelto per ID, non per email).
export default defineEventHandler(async (event) => {
  const { membership_id, title, body: messageBody } = await validateBody(event, testPushSchema)

  // 1. Indirizzo pubblico dalla configurazione, per trasformare i percorsi relativi in assoluti
  const baseUrl = getPublicBaseUrl()


  const db = await getDb()

  // 2. ASD della rotta (già verificata dal middleware di autorizzazione)
  const asd = await getManagedAsd(event)
  const slug = asd.slug

  // 3. Costruiamo l'URL assoluto del logo
  let asdLogo = `${baseUrl}/favicon.ico` // Fallback
  if (asd?.logo_url) {
    // Se inizia con / lo incolliamo al baseUrl, altrimenti lo usiamo così com'è
    asdLogo = asd.logo_url.startsWith('http')
      ? asd.logo_url
      : `${baseUrl}${asd.logo_url}`
  }
  //asdLogo = 'https://cdn-icons-png.flaticon.com/512/190/190411.png'

  // 1. Socio di questa ASD, per ID (l'email nel DB è cifrata: la ricerca per email non trovava nessuno)
  const membership = await db.collection('memberships').findOne({
    _id: toObjectId(membership_id),
    association_id: asdIdFilter(asd)
  })

  if (!membership || !membership.fcm_tokens || membership.fcm_tokens.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Nessun token push trovato per questo utente'
    })
  }

  // 2. Prepariamo il messaggio per Firebase
  // Inviamo a tutti i token registrati (es. telefono e desktop)
  const messages = membership.fcm_tokens.map((token: string) => ({
    token,
    notification: {
      title: title || 'Notifica ASD',
      body: messageBody || 'Messaggio di test',
    },
    // CONFIGURAZIONE SPECIFICA PER WEB (Browser)
    webpush: {
      notification: {
        icon: asdLogo,      // Qui è dove Firebase Admin cerca l'icona per i browser
        badge: asdLogo,     // L'iconcina nella barra di stato (Android)
        requireInteraction: true // Opzionale: la notifica non sparisce finché non clicchi
      },
      fcmOptions: {
        link: `${baseUrl}/${slug}/events` // URL dove andare al click (gestito nativamente da FCM)
      }
    },
    // Dati extra utili per la logica dell'app
    data: {
      asd_slug: slug,
      asd_logo: asdLogo, // URL assoluto necessario qui per il plugin
      click_action: `/${slug}/events`
    }
  }))

  try {
    //const messaging = fbAdmin.messaging()
    // Invio massivo (multicast)
    //const response = await fbAdmin.messaging().sendEach(messages)
    const response = await fbMessaging.sendEach(messages)

    // Token non più validi (app disinstallata, permesso revocato): tolti dalla tessera
    const removed = await pruneInvalidFcmTokens(db.collection('memberships'), { _id: membership._id }, membership.fcm_tokens, response.responses)

    // Solo i codici d'errore: la risposta completa contiene i token dei dispositivi
    const fcmErrors = response.responses?.filter((r: any) => r.error).map((r: any) => r.error.code)
    if (fcmErrors?.length) {
      console.warn('[FCM] Invio di prova con errori:', fcmErrors.join(', '))
    }


    return {
      success: true,
      sentCount: response.successCount,
      failureCount: response.failureCount,
      removedTokens: removed
    }
  } catch (error) {
    console.error('[FCM] Errore invio:', safeError(error))
    throw createError({
      statusCode: 500,
      statusMessage: 'Errore durante l\'invio della notifica'
    })
  }
})