const CACHE_NAME = 'edutrack-pwa-v122';
const NETWORK_TIMEOUT_MS = 8000;
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './assistant.js',
  './db.js',
  './mock_data.js',
  './supabase.js',
  './manifest.json',
  './icon-192.png?v=2',
  './icon-512.png?v=2',
  './badge-bell.png'
];

// Instalación del Service Worker
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      console.log('[PWA SW] Pre-guardando recursos estáticos...');
      return cache.addAll(ASSETS).catch(err => {
        console.warn('[PWA SW] Algunos recursos fallaron al pre-guardar:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

// Activación del Service Worker
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.map(key => {
          if (key !== CACHE_NAME) {
            console.log('[PWA SW] Eliminando caché antigua:', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Estrategia Network-First con timeout y fallback a Caché
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith('http')) return;

  // IMPORTANTE: No interceptar peticiones externas (base de datos, login, archivos, videos de Drive,
  // CDNs). Dejarlas pasar directo al navegador evita que se corten en redes móviles lentas
  // y que la app se quede "trabada" cargando en celulares.
  const isSameOrigin = event.request.url.startsWith(self.location.origin);
  if (!isSameOrigin) return;

  // No interceptar rangos de video/audio (streaming)
  if (event.request.headers.has('range')) return;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  const fetchOptions = { signal: controller.signal, cache: 'no-cache' };

  event.respondWith(
    fetch(event.request, fetchOptions)
      .then(networkResponse => {
        clearTimeout(timeoutId);
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        clearTimeout(timeoutId);
        return caches.match(event.request, { ignoreSearch: true }).then(cachedResponse => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (event.request.headers.get('accept')?.includes('text/html')) {
            return caches.match('./index.html', { ignoreSearch: true });
          }
          return fetch(event.request);
        });
      })
  );
});

// Recibir Notificaciones Push (pantalla bloqueada / segundo plano)
self.addEventListener('push', event => {
  let payload = {
    title: 'CentralEdu',
    body: 'Tienes un nuevo anuncio publicado.',
    url: './'
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './badge-bell.png',
      badge: './badge-bell.png',
      vibrate: [200, 100, 200],
      data: { url: payload.url || './' }
    })
  );
});

// Al tocar la notificación, abrir o enfocar CentralEdu
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
