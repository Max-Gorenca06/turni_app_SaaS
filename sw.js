const CACHE_NAME = 'turni-boschetto-v46';
const urlsToCache = [
  './',
  './index.html',
  './css/style.css',
  './js/pages/dashboard.js',
  './manifest.json',
  './manifest-dipendente.json',
  './assets/icons/icon-192.png',
  './richiesta_assenze.html',
  './app_dipendente.html',
  './js/pages/app_dipendente.js',
  './onboarding.html',
  './js/pages/onboarding.js',
  './js/config.js',
  './vendor/supabase.min.js'
];

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Installazione: salva i file (senza bloccare l'attivazione se un singolo file fallisce)
self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(
        urlsToCache.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))
      )
    )
  );
});

// Intercettazione: Network-First senza cache HTTP del browser, con fallback offline su Cache Storage
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request))
  );
});

// Pulizia: elimina le vecchie versioni e PRENDI IL CONTROLLO
self.addEventListener('activate', event => {
  const cacheWhitelist = [CACHE_NAME];
  event.waitUntil(
    Promise.all([
      clients.claim(),
      caches.keys().then(cacheNames => {
        return Promise.all(
          cacheNames.map(cacheName => {
            if (cacheWhitelist.indexOf(cacheName) === -1) {
              return caches.delete(cacheName);
            }
          })
        );
      })
    ])
  );
});

// --- WEB PUSH NOTIFICATIONS ---
self.addEventListener('push', event => {
  let data = {
    title: 'TurniCloud',
    body: 'Controlla l\'app per le novità sui tuoi turni.',
    url: './app_dipendente.html'
  };

  if (event.data) {
    try {
      data = Object.assign(data, event.data.json());
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: './assets/icons/icon-192.png',
    badge: './assets/icons/icon-192.png',
    vibrate: [150, 75, 150],
    tag: data.tag || 'turnicloud-push-' + Date.now(),
    data: { url: data.url || './app_dipendente.html' }
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// Supporto per notifiche locali inviate dalla pagina via postMessage (es. via Supabase Realtime)
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const { title, body, url, tag } = event.data;
    self.registration.showNotification(title || 'TurniCloud', {
      body: body || '',
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-192.png',
      vibrate: [150, 75, 150],
      tag: tag || 'turnicloud-rt-' + Date.now(),
      data: { url: url || './app_dipendente.html' }
    });
  }
});

self.addEventListener('notificationclick', event => {
  event.notification.close();

  const urlToOpen = (event.notification.data && event.notification.data.url) || './app_dipendente.html';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if ((client.url.includes('app_dipendente') || client.url.includes('index.html')) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});
