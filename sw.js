const scope = self.registration.scope;
const prefix = 'luch:' + scope + ':';
const version = prefix + 'v5';
const files = [
  'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/main.js', 'js/ui.js', 'js/input.js', 'js/share.js', 'js/song.js', 'js/audio.js',
  'js/sim.js', 'js/view.js', 'js/gfx.js', 'js/fx.js', 'js/art.js', 'js/scenes.js',
  'js/font.js', 'js/glyphs.js',
  'assets/luch.woff2', 'assets/cover.jpg', 'assets/luch.ogg',
  'assets/icon-180.png', 'assets/icon-192.png', 'assets/icon-512.png',
];

async function precache(cache, file) {
  const url = new URL(file, scope).href;
  if (file !== 'assets/luch.ogg') return cache.add(new Request(url, { cache: 'no-cache' }));
  // Песня уже загружена игрой. Берём её из старого кеша или из HTTP-кеша без сети.
  const song = await caches.match(url);
  if (song) return cache.put(url, song);
  return cache.add(new Request(url, { mode: 'same-origin', cache: 'only-if-cached' }));
}

self.addEventListener('install', event => {
  // Отсутствие одного файла или места в хранилище не мешает запуску.
  event.waitUntil((async () => {
    const cache = await caches.open(version).catch(() => null);
    if (cache) await Promise.allSettled(files.map(file => precache(cache, file)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys().catch(() => []);
    await Promise.allSettled(names.filter(key => key.startsWith(prefix) && key !== version)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function respond(event, asset, key) {
  const cache = await caches.open(version).catch(() => null);
  const cached = () => cache?.match(key).catch(() => null);
  if (asset) {
    const hit = await cached();
    if (hit) return hit;
  }
  let response;
  try {
    response = await fetch(event.request);
  } catch (error) {
    const hit = await cached();
    if (hit) return hit;
    throw error;
  }
  if (!response.ok) return await cached() || response;
  if (cache && response.status !== 206) {
    event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope) || request.headers.has('range')) return;
  const path = request.url.slice(scope.length).split('?')[0];
  const asset = path.startsWith('assets/');
  const page = path === '' || path === 'index.html';
  if (!page && !asset && !/\.(?:js|css|html|webmanifest)$/.test(path)) return;
  event.respondWith(respond(event, asset, page ? new URL('index.html', scope).href : request));
});
