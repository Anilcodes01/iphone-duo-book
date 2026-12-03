/* Generated with a build-specific asset list by prepare-pwa.mjs. */
const CACHE = 'jane-book-__VERSION__';
const ASSETS = __ASSETS__;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // A complete download makes every page and the reader available offline.
    // Limit concurrency to avoid competing with the reader on mobile networks.
    let cursor = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (cursor < ASSETS.length) {
        const url = ASSETS[cursor++];
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (!response.ok) throw new Error('Book download incomplete');
        await cache.put(url, response);
      }
    }));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith('jane-book-') && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Do not confuse Next's RSC responses with the offline HTML shell.
  if (request.headers.get('RSC') || url.searchParams.has('_rsc')) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(request); }
      catch { return (await (await caches.open(CACHE)).match('/')) || Response.error(); }
    })());
  } else if (ASSETS.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(url.pathname)) || fetch(request);
    })());
  }
});
