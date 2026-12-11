// LifeOS service worker: caches the static app shell only.
// Never caches API traffic or personal data: only same-origin GET requests under this app's scope
// are considered, and only HTML, hashed build assets, icons and the manifest are stored.
const VERSION = '__BUILD_ID__'
const CACHE = `lifeos-shell-${VERSION}`
const SCOPE = new URL(self.registration.scope).pathname

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll([SCOPE, `${SCOPE}manifest.webmanifest`, `${SCOPE}icons/icon-192.png`])))
})

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('lifeos-shell-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()))
})

self.addEventListener('message', event => { if (event.data === 'skipWaiting') self.skipWaiting() })

self.addEventListener('fetch', event => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return

  if (req.mode === 'navigate') {
    // Network first so updates arrive; cached shell when offline. Query strings (auth codes) are not cached.
    event.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(SCOPE, copy)) }
      return res
    }).catch(() => caches.match(SCOPE)))
    return
  }
  if (/\/(assets|icons)\/|manifest\.webmanifest$/.test(url.pathname)) {
    // Hashed, immutable build files: cache first.
    event.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)) }
      return res
    })))
  }
})
