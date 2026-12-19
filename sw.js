// sw.js — SERVICE WORKER: makes the app load offline.
//
// Strategy:
//   • App files (same origin):  network-first, fall back to cache  -> you always get the newest
//     deploy when online, and still get the app when offline.
//   • Google Fonts:             cache-first (they never change for a given URL).
//   • Dictionary APIs & everything else: NOT intercepted (the app handles those errors itself).
//
// When you add/rename a file the app imports, add it to SHELL and bump VERSION.

const VERSION = 'lexicon-v3.0.0';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/main.js', 'js/config.js', 'js/util.js', 'js/events.js', 'js/store.js', 'js/providers.js',
  'js/dictionary.js', 'js/sky.js', 'js/ui/toast.js', 'js/ui/search.js', 'js/ui/folio.js',
  'js/ui/library.js', 'js/ui/editor.js', 'data/words-seed.js',
  'icons/favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) { const copy = response.clone(); caches.open(VERSION).then((c) => c.put(request, copy)); }
          return response;
        })
        .catch(async () => (await caches.match(request)) ?? (request.mode === 'navigate' ? caches.match('index.html') : Response.error())),
    );
  } else if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.match(request).then((hit) => hit ?? fetch(request).then((response) => {
        const copy = response.clone();
        caches.open(VERSION).then((c) => c.put(request, copy));
        return response;
      })),
    );
  }
});
