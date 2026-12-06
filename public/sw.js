const CACHE = 'moldquote-reader-v5';
const ASSETS = [
  '/', '/index.html', '/styles.css', '/src/main.js', '/src/material-catalog.js', '/src/intake-gate.js', '/src/reader-worker.js', '/manifest.webmanifest', '/icon.svg',
  '/readers/jww/ezjww-adapter.js', '/vendor/ezjww/ezjww_wasm.js', '/vendor/ezjww/ezjww_wasm_bg.wasm',
  '/readers/dxf/dxf-core.js', '/readers/dxf/room-boundary-candidates.js', '/readers/dxf/stitch-wall-lines.js', '/readers/dxf/dxf-dimension-values.js', '/readers/dxf/symbol-clusters.js',
  '/readers/jww/binary-cursor.js', '/readers/jww/mfc-ctime.js',
  '/readers/jww/jww-v700-header.js', '/readers/jww/jww-v700-data-list.js',
  '/readers/jww/jww-v700-block-definitions.js', '/readers/jww/jww-v700-file-subset.js'
];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok) { const clone = response.clone(); caches.open(CACHE).then(cache => cache.put(event.request, clone)); }
    return response;
  })));
});
