const CACHE_VERSION = 'aranda-riber-v15';
const APP_SHELL = [
  './',
  './index.html',
  './jugadores.html',
  './css/styles.css',
  './js/app.js',
  './js/adaptador.js',
  './js/asistencia.js',
  './js/firebase-sync.js',
  './js/jugadores.js',
  './js/board.js',
  './js/timer.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

const BYPASS_HOSTS = [
  'googleapis.com',
  'gstatic.com',
  'firebaseio.com',
  'firebaseapp.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firestore.googleapis.com'
];

function shouldBypassServiceWorker(hostname) {
  const host = String(hostname || '').toLowerCase();
  return BYPASS_HOSTS.some((d) => host === d || host.endsWith('.' + d));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Nunca interceptar ni cachear peticiones de Google / Firebase
  if (shouldBypassServiceWorker(url.hostname)) return;

  if (request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  // Datos JSON: Network-First para actualizarse al instante tras publicar.bat,
  // con fallback a caché para funcionar 100% offline en el campo.
  const isDataJson = url.pathname.includes('/data/') && url.pathname.endsWith('.json');
  if (isDataJson) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // App Shell: Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
