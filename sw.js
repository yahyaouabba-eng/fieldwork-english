// Offline support. Network first (so every update reaches the phone at the next opening),
// cache as fallback when offline or when the network is too slow.
const VERSION = 'fieldwork-v1.3.0';
const ASSETS = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/engine.js', './js/fsrs.js', './js/planning.js', './js/store.js', './js/speech.js',
  './js/loupe.js', './js/session.js', './js/missions.js',
  './data/content.json', './data/missions.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];
self.addEventListener('install', e => {
  // cache: 'reload' bypasses the browser HTTP cache, so the new version is really downloaded
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const cached = () => cache.match(req, { ignoreSearch: true });
    const fresh = fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' }).then(async res => {
      if (res.ok) { cache.put(req, res.clone()); return res; }
      return (await cached()) || res; // server error: keep the working offline copy
    });
    // wait up to 4 s for the network, then fall back to the cached copy
    const timeout = new Promise(r => setTimeout(r, 4000)).then(cached);
    try {
      const res = await Promise.race([fresh, timeout]);
      return res || (await fresh);
    } catch (err) {
      return (await cached()) || Response.error();
    }
  }));
});
