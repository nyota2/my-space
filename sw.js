// Keeps the app working offline: pages and content come from the network when possible,
// and from the cache when there is no connection. AI calls are never cached.
const CACHE = 'calc-v5';
const SHELL = [
  './', 'index.html', 'css/style.css', 'js/app.js', 'js/calculator.js', 'js/vault.js', 'js/api.js', 'js/icons.js', 'js/mesh.js', 'js/sisi-offline.js',
  'content/strings.json', 'content/danger-questions.json', 'content/helplines.json', 'content/rights.json',
  'icons/calculator.svg', 'manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))),
  );
});
