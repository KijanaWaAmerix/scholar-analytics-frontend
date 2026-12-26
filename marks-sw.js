/* Scholar Analytics — offline helper for the Marks Entry page ONLY.
   Purpose: let a teacher open Marks Entry with no internet (the marks themselves are kept by js/offline-marks.js).
   Rules, so this can never serve a stale app to people who are online:
   - never touches /api/ or any page except pages/marks.html
   - network first; the saved copy is used only when the network fails or takes longer than 4 seconds
   - the saved copy is refreshed in the background every time the network answers */
const CACHE = 'sa-marks-shell-v1';
const SHELL = [
  'pages/marks.html',
  'css/style.css', 'css/dashboard.css', 'css/marks.css', 'css/mobile.css',
  'js/guard.js', 'js/api.js', 'js/marks.js', 'js/offline-marks.js',
  'vendor/fa/css/all.min.css', 'vendor/fonts/fonts.css',
];
const STATIC = /\/(js|css|vendor|asssets)\//;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c =>
    Promise.all(SHELL.map(u => c.add(new Request(new URL(u, self.registration.scope), { cache: 'reload' })).catch(() => {})))
  ).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ns => Promise.all(ns.filter(n => n.startsWith('sa-marks-shell-') && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

const networkFirst = (req, key) => {
  const net = fetch(req).then(res => {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)).catch(() => {}); }
    return res;
  });
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000));
  return Promise.race([net, timeout]).catch(async () => {
    const hit = await caches.match(key, { ignoreSearch: true });
    return hit || net;                       /* nothing saved: keep waiting for the network */
  });
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    if (url.pathname.endsWith('/pages/marks.html')) e.respondWith(networkFirst(req, new Request(url.origin + url.pathname)));
    return;
  }
  if (STATIC.test(url.pathname)) e.respondWith(networkFirst(req, req));
});
