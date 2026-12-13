const scope = self.registration.scope;
const prefix = scope + 'span-v';
const version = prefix + '33';
const shell = ['./index.html', './styles.css', './game.mjs', './cpu.mjs', './app.mjs', './motion.mjs',
  './feedback.mjs', './fraunces.woff2', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(shell)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith(prefix) && n !== version).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const path = request.url.split('?')[0];
  const index = request.mode === 'navigate' && (path === scope || path === scope + 'index.html');
  event.respondWith((async () => {
    const cache = await caches.open(version);
    return await cache.match(index ? './index.html' : request) || fetch(request);
  })());
});
