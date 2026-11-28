// server/routes/firebase-messaging-sw.js.ts
// Script per le notifiche push ad app CHIUSA. Viene caricato dal service worker della PWA
// (nuxt.config.ts → pwa.workbox.importScripts) e generato qui per inserirci la configurazione
// pubblica di Firebase.
//
// 1.2.0:
// - stessa versione di Firebase dell'app (12.10.0, pacchetto npm `firebase`);
// - niente notifiche doppie: se il messaggio ha `notification` la mostra già Firebase; qui si
//   mostrano solo i messaggi "data-only";
// - tocco sulla notifica: apre (o porta in primo piano) la pagina indicata in data.click_action;
// - configurazione inserita con JSON.stringify e risposta non messa in cache (un service worker
//   vecchio resterebbe attivo a lungo).
const FIREBASE_VERSION = '12.10.0'

export default defineEventHandler((event) => {
  const firebase = useRuntimeConfig().public.firebase || {}
  const config = JSON.stringify({
    apiKey: firebase.apiKey,
    authDomain: firebase.authDomain,
    projectId: firebase.projectId,
    messagingSenderId: firebase.messagingSenderId,
    appId: firebase.appId
  })

  setResponseHeaders(event, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'no-cache'
  })

  return `
importScripts('https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-messaging-compat.js');

const firebaseConfig = ${config};
if (firebaseConfig.apiKey && !firebase.apps.length) firebase.initializeApp(firebaseConfig);

if (firebase.apps.length) {
  const messaging = firebase.messaging();

  // Messaggi con "notification": li mostra Firebase (con icona e link di webpush.fcmOptions).
  // Qui solo i messaggi senza "notification", per non mostrarli due volte.
  messaging.onBackgroundMessage((payload) => {
    if (payload.notification) return;
    const data = payload.data || {};
    if (!data.title && !data.body) return;
    self.registration.showNotification(data.title || 'Nuova notifica', {
      body: data.body || '',
      icon: data.asd_logo || '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      data
    });
  });
}

// Tocco sulla notifica (messaggi data-only): apre la pagina dell'ASD, o la porta in primo piano
self.addEventListener('notificationclick', (event) => {
  const target = event.notification?.data?.click_action;
  if (!target) return;
  event.notification.close();
  const url = new URL(target, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url === url && 'focus' in client) return client.focus();
    }
    return clients.openWindow(url);
  })());
});
`
})
