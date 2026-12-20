/* Keeps the app usable offline. The cache name changes whenever any app file changes, so a new copy replaces the old one. */
var CACHE = 'zmanim-luach-40aebc44c8';
var SHELL = ["./", "index.html", "js/opinions.js", "js/engine.js", "js/defaults.js", "js/app.js", "vendor/kosher-zmanim.min.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "data/places-meta.json", "data/places-1.csv"];
self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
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
  // The page and its scripts: take the newest when online, the saved copy when not.
  event.respondWith(fetch(request).then(function (response) {
    if (response && response.ok) { var copy = response.clone(); caches.open(CACHE).then(function (cache) { cache.put(request, copy); }); }
    return response;
  }).catch(function () { return caches.match(request).then(function (hit) { return hit || caches.match('index.html'); }); }));
});
