const CACHE_NAME = 'acesfl-shell-v6'
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS))
    // No skipWaiting(): an open tab must keep the SW it loaded with, so old
    // HTML and its hashed assets never mix with a freshly activated cache.
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // Never intercept or cache live FPL / intel API calls or the downloadable APK
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/downloads/')) return

  // Network-first for navigation / HTML so app updates arrive immediately
  if (request.mode === 'navigate') {
    const network = fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          const write = caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy))
          if (typeof event.waitUntil === 'function') event.waitUntil(write)
          else void write.catch(() => {})
        }
        return res
      })
      .catch(() => caches.match('/index.html'))
    event.respondWith(network)
    return
  }

  // Stale-while-revalidate for static assets (JS, CSS, icons, fonts)
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone()
              const write = caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
              if (typeof event.waitUntil === 'function') event.waitUntil(write)
              else void write.catch(() => {})
            }
            return res
          })
          // F-SW-02: a failed background refresh must fall back to the cached
          // copy, never reject the request.
          .catch(() => cached)
        return cached || networkFetch
      })
    )
  }
})
