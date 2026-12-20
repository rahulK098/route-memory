// Makes the app open without internet, and keeps map pieces you have already viewed.
// Nothing is downloaded ahead of time.
const SHELL = 'shell-v1';
const MAP = 'map-v1';
const MAP_LIMIT = 1500;
const FILES = [
  './', 'css/style.css', 'icons/icon.svg', 'manifest.webmanifest',
  'js/app.js', 'js/database.js', 'js/geo.js', 'js/location-source.js', 'js/map-view.js',
  'js/recorder.js', 'js/retrace.js', 'js/track.js', 'js/transfer.js',
  'vendor/maplibre-gl.css', 'vendor/maplibre-gl.mjs', 'vendor/maplibre-gl-worker.mjs', 'vendor/pmtiles.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== MAP).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: cacheName === SHELL });
  const network = fetch(request).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });
  if (!cached) return network;
  // On a very slow connection, use the saved copy rather than wait.
  const slow = new Promise((resolve) => setTimeout(resolve, 3000, cached));
  return Promise.race([network.catch(() => cached), slow]);
}

async function mapTile(request) {
  const cache = await caches.open(MAP);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    if (keys.length > MAP_LIMIT) await Promise.all(keys.slice(0, 100).map((k) => cache.delete(k)));
  }
  return response;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) e.respondWith(networkFirst(e.request, SHELL));
  else if (url.host === 'tiles.openfreemap.org') {
    const tile = /\.(pbf|png)$/.test(url.pathname);
    e.respondWith(tile ? mapTile(e.request) : networkFirst(e.request, MAP));
  }
});
