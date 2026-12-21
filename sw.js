// sw: keeps a full copy of the game on the device, so it opens without internet.
// VERSION and FILES are written by tools/build-sw.js: run it after changing any file of the game.
const VERSION = 'f67953d67e04';
const FILES = [
  './',
  'style.css',
  'manifest.webmanifest',
  'css/bootstrap.min.css',
  'js/audio.js',
  'js/bot.js',
  'js/can.js',
  'js/card.js',
  'js/decor.js',
  'js/duel-ui.js',
  'js/duel.js',
  'js/gameState.js',
  'js/layout.js',
  'js/main.js',
  'js/music.js',
  'js/qr.js',
  'js/renderer.js',
  'js/savekey.js',
  'js/storage.js',
  'js/vault.js',
  'js/vendor/jsQR.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];
const PREFIX = 'tiro-as-latas-';          // other sites share this origin: only touch our own caches
const CACHE = PREFIX + VERSION;

self.addEventListener('install', e => {
  // All files or none, straight from the network, so two versions are never mixed.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const page = e.request.mode === 'navigate' && new URL(e.request.url).pathname === new URL(self.registration.scope).pathname;
    return (await cache.match(page ? './' : e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
