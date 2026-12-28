// Network first. Let the browser activate a new worker after the last old tab closes.
const VERSION = '2.1.0';
const CACHE_NAME = 'inkwell-v' + VERSION;
const OFFLINE = '/offline/';
const ESSENTIALS = [
  '/', OFFLINE, '/ui/icons.svg',
  ...['manifest.json', 'logo.svg', 'logo.png', 'favicon.ico'].map(file => `/${file}?v=${VERSION}`),
  ...['layout.css', 'site.css', 'theme.js', 'site.js'].map(file => `/ui/${file}?v=${VERSION}`),
  '/ui/search.js',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ESSENTIALS)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(name => name.startsWith('inkwell-v') && name !== CACHE_NAME)
      .map(name => caches.delete(name))
  )));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return;

  const navigation = request.mode === 'navigate';
  // Search strings, reader positions and filters are entirely client-side.
  const key = navigation ? url.pathname : request;
  const network = fetch(request);
  const store = caches.open(CACHE_NAME);
  event.waitUntil(network.then(async response => {
    if (response.status !== 200 || response.redirected ||
        response.headers.get('cache-control')?.includes('no-store')) return;
    const copy = response.clone();
    await (await store).put(key, copy);
  }).catch(() => {}));
  event.respondWith(network.catch(async () => {
    const cache = await store;
    const cached = await cache.match(key);
    if (cached) return cached;
    return (navigation && await cache.match(OFFLINE)) || Response.error();
  }));
});
