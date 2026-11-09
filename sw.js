/* sw.js — offline app shell cache for Augie Swole.
 * Bump CACHE when any cached file changes so clients pick up the new version. */
const CACHE = 'augie-swole-v26';
const ASSETS = [
  '.', 'index.html', 'styles.css', 'store.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png', 'icons/icon-maskable-512.png',
];

// cache: 'reload' skips the browser's HTTP cache, which can still hold the previous
// deploy's files (GitHub Pages serves max-age=600) and would freeze them into the new CACHE.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  // Navigations: serve cached app shell first (works fully offline).
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('index.html').then((r) => r || fetch(req)));
    return;
  }

  // Other assets: cache-first, fall back to network and cache the result.
  e.respondWith(
    caches.match(req).then((cached) =>
      cached ||
      fetch(req).then((res) => {
        // Never cache errors — a cached 404/500 would break the app on every
        // launch until the next CACHE bump.
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached)
    )
  );
});
