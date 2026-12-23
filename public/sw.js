// PWA service worker: cache-first shell (refreshed in the background) +
// cache-first build assets. The cache name is stamped with the build id, so a
// cached shell is always the current build and launches do not wait for the
// network.

const CACHE_NAME = 'tunet-pwa-v11';
// Artwork changes rarely and is expensive to re-download, so it lives in its
// own cache that survives app updates. A bounded cache keeps storage in check.
const ART_CACHE_NAME = 'tunet-device-art-v1';
const ART_CACHE_MAX_ENTRIES = 250;
const SHELL_URL = './index.html';

// ponytail: old hashed assets stay cached until CACHE_NAME is bumped. Bump it
// when cache growth matters; index revalidation keeps new deploys working.

function getShellAssetUrls(html) {
  return [...new Set([...html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)].map((m) => m[1]))];
}

async function cacheShellAssets(cache, html) {
  await Promise.all(
    getShellAssetUrls(html).map(async (url) => {
      // Hashed assets never change, so skip anything already cached. Without
      // this every navigation re-downloaded the whole shell in the background.
      if (await cache.match(url)) return;
      try {
        // Hashed assets are immutable; reuse the HTTP cache instead of forcing
        // a second download right after the page already loaded them.
        const res = await fetch(url);
        if (res.ok) await cache.put(url, res);
      } catch {
        // Non-fatal: asset gets cached on first runtime request instead.
      }
    })
  );
}

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  const response = await fetch(SHELL_URL, { cache: 'reload' });
  if (!response.ok) throw new Error(`shell fetch failed: ${response.status}`);

  const html = await response.clone().text();
  await cache.put(SHELL_URL, response);
  await cacheShellAssets(cache, html);
}

const OFFLINE_FALLBACK = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Offline</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
        background: #0f172a;
        color: #f8fafc;
        text-align: center;
        padding: 2rem;
      }
      p { color: #94a3b8; }
    </style>
  </head>
  <body>
    <div>
      <h1>Offline</h1>
      <p>The dashboard shell is not cached yet. Reconnect to the network and reload.</p>
    </div>
  </body>
</html>`;

function offlineResponse() {
  return new Response(OFFLINE_FALLBACK, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

async function networkFirstNavigation(event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(SHELL_URL);
  const networkResponse = () =>
    event.preloadResponse
      ? event.preloadResponse.then((response) => response || fetch(event.request))
      : fetch(event.request);

  // Fetch the fresh shell and warm any new hashed assets. The cache name is
  // stamped per build, so a cached shell always belongs to the current build.
  const refresh = async () => {
    try {
      const response = await networkResponse();
      if (!response || !response.ok) return null;
      const html = await response.clone().text();
      const cachedHtml = cached ? await cached.clone().text() : null;
      await cache.put(SHELL_URL, response.clone());
      if (html !== cachedHtml) await cacheShellAssets(cache, html).catch(() => {});
      return response;
    } catch {
      return null;
    }
  };

  if (cached) {
    // Show the shell straight away. iOS Safari has no navigation preload and a
    // cold network round trip costs the user a visible second before the app
    // even starts booting.
    event.waitUntil(refresh());
    return cached;
  }

  const response = await refresh();
  if (response) return response;
  return offlineResponse();
}

async function cacheFirst(request, cacheName = CACHE_NAME) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    if (cacheName === ART_CACHE_NAME) {
      const keys = await cache.keys();
      if (keys.length > ART_CACHE_MAX_ENTRIES) {
        await Promise.all(
          keys.slice(0, keys.length - ART_CACHE_MAX_ENTRIES).map((key) => cache.delete(key))
        );
      }
    }
  }
  return response;
}

self.addEventListener('install', (event) => {
  // Activate immediately instead of waiting for every dashboard window to
  // close. Without this an installed PWA that stays open can keep an old
  // build cached for days.
  self.skipWaiting();
  event.waitUntil(
    precacheShell().catch((error) => {
      console.warn('Shell precache failed:', error);
    })
  );
});

async function cacheLoadedAssetUrls(urls) {
  const cache = await caches.open(CACHE_NAME);
  const uniqueUrls = [...new Set(Array.isArray(urls) ? urls : [])];
  await Promise.all(
    uniqueUrls.map(async (rawUrl) => {
      let url;
      try {
        url = new URL(rawUrl, self.location.origin);
      } catch {
        return;
      }
      if (url.origin !== self.location.origin || !url.pathname.includes('/assets/')) return;
      if (await cache.match(url.href)) return;
      try {
        const response = await fetch(url.href);
        if (response.ok) await cache.put(url.href, response);
      } catch {
        // The runtime fetch handler will retry when the asset is needed.
      }
    })
  );
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'CACHE_URLS' && Array.isArray(data.urls)) {
    event.waitUntil?.(cacheLoadedAssetUrls(data.urls));
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== ART_CACHE_NAME)
          .map((key) => caches.delete(key))
      );

      // Fetch the navigation request in parallel with service-worker startup.
      // On a cold PWA launch this removes a full network round trip from the
      // time it takes before the cached shell can be shown.
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }

      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(event));
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Device artwork is large and changes rarely. Cache each drawing the first
  // time it is shown so the dashboard keeps its illustrations offline.
  if (url.pathname.includes('/device-art/')) {
    event.respondWith(cacheFirst(request, ART_CACHE_NAME));
  }
});
