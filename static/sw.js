// static/sw.js — Odysseus PWA Service Worker
// Strategy:
//   - HTML (navigation): stale-while-revalidate. Instant open from cache,
//     background refresh so the next open has latest HTML.
//   - JS/CSS (/static/*.js|.css): network-first, cache fallback for offline.
//     (So code/style edits show up on a normal reload, no manual cache clear.)
//   - Other static assets (images/fonts/libs): cache-first with bg refresh.
//   - API / non-GET: never cached.
// Bump CACHE_NAME whenever the precache list / strategy changes.

const CACHE_NAME = 'odysseus-cache-v1';

// Minimal precache. Keep small; everything else is cached on demand.
const PRECACHE_URLS = [
  '/',
  '/static/app.js',
];

// ---- Install: pre-cache the app shell ----
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
      // Activate the new SW as soon as it finishes installing.
      .then(() => self.skipWaiting())
  );
});

// ---- Activate: drop stale caches and take control immediately ----
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        // Delete any cache whose name doesn't match the current version.
        // Previously stale caches could linger and serve outdated assets.
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Helpers --------------------------------------------------------------

function isStaticCodeOrStyle(url) {
  return (
    url.pathname.startsWith('/static/') &&
    (url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))
  );
}

// stale-while-revalidate: return cache immediately (if any), refresh in bg.
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);
  return cached || network || fetch(request);
}

// network-first: try network, fall back to cache for offline.
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

// cache-first: serve from cache, refresh in background.
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    // Background refresh, ignore failures (offline).
    fetch(request)
      .then((response) => {
        if (response && response.ok) cache.put(request, response.clone());
      })
      .catch(() => {});
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

// ---- Fetch routing ----
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never cache non-GET (API writes, etc.).
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Only handle same-origin requests; let the browser handle the rest.
  if (url.origin !== self.location.origin) return;

  // Never cache API endpoints.
  if (url.pathname.startsWith('/api/')) return;

  // HTML navigations: stale-while-revalidate.
  if (request.mode === 'navigate') {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // JS/CSS under /static: network-first.
  if (isStaticCodeOrStyle(url)) {
    event.respondWith(networkFirst(request));
    return;
  }

  // Other static assets: cache-first with background refresh.
  event.respondWith(cacheFirst(request));
});
