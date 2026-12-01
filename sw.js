/* Service worker sederhana: simpan file aplikasi supaya tetap jalan saat sinyal lemah (peta latar tetap butuh internet). */
const CACHE = 'ruteku-v1';
const FILES = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/engine.js', 'js/data.js', 'vendor/leaflet.js', 'vendor/leaflet.css', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // tile peta langsung ke internet
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
