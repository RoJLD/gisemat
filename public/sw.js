// Garde les écrans sur le téléphone. Les données passent par appli.js et ne sont jamais mises en cache ici.
// « uberwaste- » : le cache des téléphones qui avaient l'appli sous son ancien nom.
const CACHE = 'gisemat-__VERSION__', COQUILLE = __COQUILLE__;
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(COQUILLE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => /^(gisemat|uberwaste)-/.test(x) && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request.mode === 'navigate' ? (u.pathname === '/benne' ? '/benne' : '/') : e.request, { ignoreSearch: true })).then(r => r ?? fetch(e.request)));
});
