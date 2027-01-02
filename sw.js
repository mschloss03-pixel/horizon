/* Horizon service worker. All paths relative (site lives under a sub-path). */
var VERSION = 'v34';
var SHELL = 'hz-shell-' + VERSION;
var KEEP = [SHELL];
var PRECACHE = ['./', './index.html', './data.js', './hub/ui.js', './hub/shell.js', './hub/members.js', './hub/books.js', './hub/tax.js', './hub/home.js', './books-core.js', './bank-core.js', './broker-core.js', './stress.js',
  './vendor/lightweight-charts-4.2.0.js', './vendor/fonts/inter-latin.woff2', './vendor/fonts/jetbrains-mono-latin.woff2',
  './manifest.webmanifest', './logo.png', './favicon.png',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) {
    // add individually so one missing file doesn't abort install
    return Promise.all(PRECACHE.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return KEEP.indexOf(k) < 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function networkFirst(req) {
  return fetch(req).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(SHELL).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined) || Response.error();
    });
  });
}
// vendored files carry their version in the name, so a cached copy never goes stale
function cacheFirst(req, name) {
  return caches.open(name).then(function (c) {
    return c.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res && res.ok) c.put(req, res.clone());
        return res;
      });
    });
  });
}
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  // session-dependent members pages: always the network, never cached
  if (url.origin === self.location.origin && /\/club(-config)?\.(html|js)$/.test(url.pathname)) return;
  if (url.origin === self.location.origin && /\/vendor\//.test(url.pathname)) { e.respondWith(cacheFirst(req, SHELL)); return; }
  if (url.origin === self.location.origin) { e.respondWith(networkFirst(req)); return; }
  // everything else (Coinbase / Kraken price APIs, Supabase): untouched, straight to network
});
