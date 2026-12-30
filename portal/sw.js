// sw.js — Service Worker del Portal del Jugador (JR Stars)
const PORTAL_VERSION = '20261231b';
const CACHE_PREFIX = 'jr-portal-shell-';
const PORTAL_CACHE = CACHE_PREFIX + PORTAL_VERSION;
const NETWORK_TIMEOUT_MS = 5000;

const assetUrl = (path) => new URL(path, self.location.href).href;
const PORTAL_SHELL = [
  './',
  './manifest.webmanifest?v=20261215-portal-seo',
  '../img/escudo-192.png',
  '../img/escudo-128.webp',
  '../css/player-card.css?v=20261207f',
  '../css/portal.css?v=20261215-portal-seo',
  '../css/jr-motion.css?v=20261229a',
  '../css/portal-sport.css?v=20261229e',
  '../js/jr-motion.js?v=20261229a',
  '../img/trama-jr.svg',
  '../img/balon.svg',
  '../img/jota-accion.webp',
  '../js/horarios.js?v=20261231b',
  '../js/home.js?v=20261231b',
  '../js/portal-pwa.js?v=20261230a',
  '../js/pwa-actualizar.js?v=20261230b'
].map(assetUrl);

function isCacheable(response) {
  return Boolean(response && response.ok && response.status === 200 && response.type === 'basic');
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
  });
}

async function putIfCacheable(request, response) {
  if (!isCacheable(response)) return;
  try {
    const cache = await caches.open(PORTAL_CACHE);
    await cache.put(request, response.clone());
  } catch {
    /* Almacenamiento lleno o no clonable: no bloquea la navegación */
  }
}

// La página se pide saltando el caché de 10 minutos del servidor, para ver el cambio apenas se publica.
function pedirFresco(request) {
  return fetch(new Request(request, { cache: 'no-cache' }));
}

async function networkFirst(request) {
  if (self.navigator && self.navigator.onLine === false) {
    const cachedOffline = await caches.match(request);
    if (cachedOffline) return cachedOffline;
  }
  const network = await withTimeout(pedirFresco(request), NETWORK_TIMEOUT_MS);
  if (network && isCacheable(network)) {
    await putIfCacheable(request, network);
    return network;
  }
  const cached = await caches.match(request);
  if (cached) return cached;
  const shell = await caches.match(assetUrl('./'));
  if (shell) return shell;
  return network || Response.error();
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) {
    fetch(request).then((response) => putIfCacheable(request, response)).catch(() => {});
    return cached;
  }
  const network = await fetch(request);
  await putIfCacheable(request, network);
  return network;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PORTAL_CACHE)
      .then((cache) => Promise.all(PORTAL_SHELL.map((url) => cache.add(new Request(url, { cache: 'no-cache' })).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== PORTAL_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const otrasApps = ['/admin/', '/entrenador/', '/scanner/', '/caja/'];
  if (otrasApps.some((prefijo) => url.pathname.startsWith(prefijo))) return;

  const destination = request.destination;
  if (url.searchParams.has('v') || destination === 'script' || destination === 'style' || destination === 'image' || destination === 'font') {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirst(request));
});
