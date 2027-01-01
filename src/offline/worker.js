// Service worker. vite.config.ts fills in the version and the list of files.
const PREFIX = 'naval-strategy-';
const CACHE = `${PREFIX}__VERSION__`;
const FILES = __FILES__;
/** With a poor connection, start from the stored copy rather than wait. */
const PATIENCE_MS = 3000;
// Servers say that files vary with request headers; these do not.
const LOOSELY = { cacheName: CACHE, ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

/** The newest page if it comes in time, or the stored one. */
async function page(request) {
  const stored = await caches.match('./', LOOSELY);
  const late = new Promise((resolve) => { if (stored) setTimeout(() => resolve(stored), PATIENCE_MS); });
  // Ask the server itself: the browser may hold on to an older page for ten minutes.
  const fresh = fetch(request.url, { cache: 'no-cache' }).then((r) => (r.ok || !stored ? r : stored)).catch(() => stored ?? Response.error());
  return Promise.race([fresh, late]);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(request.mode === 'navigate' ? page(request)
    : caches.match(request, LOOSELY).then((hit) => hit ?? fetch(request)));
});
