// The app for all communities, kept on the device: the whole of one build, so it opens without a connection. The list
// of files and the build's name are filled in when it is built (vite.config.ts). A new build is fetched whole beside the old one, then takes over.
// Only files of this origin; what the communities answer, relays and pictures never go through here.
const CACHE = 'belfry-app-__BUILD__', FILES = __FILES__

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())) })
self.addEventListener('activate', (e) => { e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('belfry-app-') && k !== CACHE) await caches.delete(k); await self.clients.claim() })()) })

/** A page: the kept one at once, never waiting for the network (Xavier, 28 Dec: the app stood white at every start). A new build comes with
 *  its own sw.js, which the browser looks for at each start: it is fetched beside this one and opens the next time (fresh.ts reloads a page
 *  that was away). Nothing kept: the network's. The address after ? says which community: it is never kept. */
async function page(e, name) {
  const c = await caches.open(CACHE), kept = await c.match(name)
  if (kept) return kept
  e.waitUntil(c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' }))).catch(() => { /* the next start */ })) // (taken away by boot.js, or by the browser)
  return fetch(e.request, { cache: 'no-store' })
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return
  if (e.request.mode === 'navigate') return e.respondWith(page(e, u.pathname === '/frame.html' ? '/frame.html' : '/index.html'))
  e.respondWith(caches.match(u.pathname).then((hit) => hit || fetch(e.request))) // (built files carry their content's name)
})
