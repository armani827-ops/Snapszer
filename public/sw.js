/* Snapszer — service worker.
   Csak gyorsítótárazza az alkalmazás héját, hogy gyorsabban induljon és a
   főképernyőre is kitehető legyen. A játék telepítés nélkül, puszta
   böngészőfülben is teljes értékűen működik; az online játékhoz élő
   hálózati kapcsolat kell (a WebSocket sosem megy gyorsítótárból). */
const CACHE = 'snapszer-v8';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'engine.js', 'cards-data.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  // HTML: hálózat először (friss verzió), offline a gyorsítótár
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('index.html')));
    return;
  }
  // JS: hálózat először (javítások azonnal hassanak), offline a gyorsítótár
  if (e.request.url.endsWith('.js')) {
    e.respondWith(fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
