/* Service worker sederhana: simpan file aplikasi supaya tetap jalan saat sinyal lemah (peta latar tetap butuh internet).
 * Network-first: selalu coba versi terbaru dari server, pakai cache hanya saat offline,
 * jadi pengguna tidak tertahan di versi lama setelah deploy. */
const CACHE = 'ruteku-v5';
const FILES = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/engine.js', 'js/data.js', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // tile peta langsung ke internet
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
