/* Service worker: кешує застосунок і модель — після першого відкриття працює без інтернету. */
const CACHE = 'plants-lab6-v1';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/mobile.css',
  'js/mobile.js', 'js/ei-classifier.js', 'js/image-preprocess.js',
  'icons/icon-192.png', 'icons/icon-512.png',
  'models/int8/edge-impulse-standalone.js', 'models/int8/edge-impulse-standalone.wasm',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(ASSETS.map(a => c.add(a).catch(() => null)))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

// Спочатку мережа (свіжа версія), за її відсутності — кеш
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
