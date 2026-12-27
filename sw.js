/* Keeps the app usable offline. Each version of the app has its own saved copy, fetched whole when the version arrives. */
var BUILD = 'fcfe8be853', CACHE = 'zmanim-luach-' + BUILD;
var SHELL = ["./", "index.html", "js/opinions.js", "js/engine.js", "js/defaults.js", "js/app.js", "vendor/kosher-zmanim.min.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "data/places-meta.json", "data/places-1.csv",
  "sky/index.html", "sky/sky-data.js", "sky/astro.js", "sky/catalog.js", "sky/tour.js", "sky/guide.js", "sky/app.js"];
self.addEventListener('install', function (event) {
  // Each file is asked for by a name that carries the version, so no server along the way can hand back an older one.
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return Promise.all(SHELL.map(function (path) {
      return fetch(path + '?v=' + BUILD, { cache: 'no-store' }).then(function (response) {
        if (!response.ok) throw new Error(path + ': ' + response.status);
        return cache.put(path, response);
      });
    }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) { return n.indexOf('zmanim-luach-') === 0 && n !== CACHE; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (event) {
  var request = event.request, url = new URL(request.url);
  if (request.method !== 'GET') return;
  var fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== self.location.origin && !fonts) return;
  var bulky = fonts || url.pathname.indexOf('/data/') >= 0 || url.pathname.indexOf('/vendor/') >= 0 || url.pathname.indexOf('/icons/') >= 0;
  if (bulky) {
    // Large files that only change with a new version: use the saved copy, fetch once if there is none.
    event.respondWith(caches.match(request).then(function (hit) {
      return hit || fetch(request).then(function (response) {
        if (response && (response.ok || response.type === 'opaque')) { var copy = response.clone(); caches.open(CACHE).then(function (cache) { cache.put(request, copy); }); }
        return response;
      });
    }));
    return;
  }
  // The page and its scripts: ask the server every time (never the browser's own short-lived copy);
  // without a connection, the saved copy of this version.
  event.respondWith(fetch(request.url, { cache: 'no-cache' }).then(function (response) {
    if (response && (response.ok || response.status === 304)) return response;
    throw new Error('status ' + (response && response.status));
  }).catch(function () {
    return caches.open(CACHE).then(function (cache) {
      return cache.match(request, { ignoreSearch: true }).then(function (hit) { return hit || cache.match('index.html'); });
    });
  }));
});
