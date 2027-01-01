// Versioned Service Worker: precaches app shell, handles offline fallback,
// guards QuotaExceededError, and activates cleanly via skipWaiting.
const CACHE_VERSION = 'vc-shell-v2';
const BASE = new URL('./', self.location.href).pathname;
const CORE_ASSETS = [
  BASE,
  BASE + 'index.html',
  BASE + 'manifest.webmanifest',
  BASE + 'icons/icon-192.png',
  BASE + 'icons/icon-512.png',
];

async function safePut(cache, req, res) {
  if (!res || res.status !== 200 || (res.type !== 'basic' && res.type !== 'default')) return;
  try {
    await cache.put(req, res.clone());
  } catch (err) {
    // Handle QuotaExceededError or private browsing cache limits gracefully.
    if (err && (err.name === 'QuotaExceededError' || /quota/i.test(String(err.message)))) {
      const keys = await cache.keys();
      if (keys.length > 12) {
        await Promise.all(keys.slice(0, Math.ceil(keys.length / 4)).map((k) => cache.delete(k)));
        try { await cache.put(req, res.clone()); } catch { /* ignore */ }
      }
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept cross-origin API calls (e.g. Supabase).
  if (url.origin !== self.location.origin) return;
  // Never cache raw oversized donor GLBs or WAVs if present locally.
  if (/\.(glb|wav)$/i.test(url.pathname)) return;

  // Navigation requests: network-first, fall back to cached shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(async (res) => {
          const cache = await caches.open(CACHE_VERSION);
          await safePut(cache, BASE + 'index.html', res);
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_VERSION);
          return (await cache.match(BASE + 'index.html')) || (await cache.match(BASE)) || new Response('Offline — reload once reconnected.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        })
    );
    return;
  }

  // Static assets: cache-first with background refresh for hashed/non-hashed assets.
  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (/\.(js|css|json|png|jpg|webp|svg|woff2|webm|mp3|wasm|webmanifest)$/i.test(url.pathname)) {
          await safePut(cache, req, res);
        }
        return res;
      } catch {
        return cached || new Response('', { status: 504 });
      }
    })
  );
});
