// Service worker: guarda o app inteiro para funcionar sem internet.
// Troque a versão abaixo a cada atualização dos arquivos para forçar o refresh do cache.
const CACHE = 'hermes-fit-v30';
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './calc.js', './foods.js', './foods-taco.js', './protocol.js', './sync.js', './plan.js',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const net = fetch(e.request, { cache: 'no-cache' }).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      });
      return hit || net.catch(() => caches.match('./index.html'));
    })
  );
});
