/* Keeps the app usable offline, and quick on a weak connection. Each version of the app has its own saved copy, fetched
   whole when the version arrives. The page itself is always asked for from the server first, so an update shows at the
   next opening; everything it loads carries the version in its name, so the saved copy of that version is as good. */
var BUILD = 'd3a5633677', CACHE = 'zmanim-luach-' + BUILD, FONTS = 'zmanim-fonts', PATIENCE = 3000;
var SHELL = ["./", "index.html", "js/opinions.js", "js/engine.js", "js/defaults.js", "js/pdf-fonts.js", "js/molad-pdf.js", "js/app.js", "vendor/kosher-zmanim.min.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "data/places-meta.json", "data/places-1.csv",
  "sky/index.html", "sky/sky-data.js", "sky/astro.js", "sky/catalog.js", "sky/tour.js", "sky/guide.js", "sky/app.js"];
self.addEventListener('install', function (event) {
  // Each file is asked for by a name that carries the version, so no server along the way can hand back an older one.
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    function save(path) {
      return fetch(path + '?v=' + BUILD, { cache: 'no-store' }).then(function (response) {
        if (!response.ok) throw new Error(path + ': ' + response.status);
        return cache.put(path, response);
      });
    }
    // The page first: if a server is still handing out the last version of it, stop here. The phone tries again later.
    return save('index.html').then(function () { return cache.match('index.html'); }).then(function (page) { return page.text(); }).then(function (text) {
      if (text.indexOf(BUILD) < 0) throw new Error('the server still has another version');
      return Promise.all(SHELL.map(save));
    });
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) { return n.indexOf('zmanim-luach-') === 0 && n !== CACHE; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

// The saved copy if there is one; otherwise the server, keeping what it sends.
function savedFirst(request, name, options) {
  return caches.open(name).then(function (cache) {
    return cache.match(request, options).then(function (hit) {
      return hit || fetch(request).then(function (response) {
        if (response.ok || response.type === 'opaque') cache.put(request, response.clone()).catch(function () { /* no room: it still works online */ });
        return response;
      });
    });
  });
}
// The server's copy, never the browser's own short-lived one. Without a connection, the saved copy; a page also stops
// waiting for a slow server after a few seconds if there is a saved copy to show.
function serverFirst(request) {
  var page = request.mode === 'navigate';
  function saved() {
    return caches.open(CACHE).then(function (cache) {
      return cache.match(request, { ignoreSearch: true }).then(function (hit) { return hit || (page ? cache.match('index.html') : undefined); });
    });
  }
  var asked = fetch(request.url, { cache: 'no-cache' }).then(function (response) {
    if (response.ok) return response;
    throw new Error('status ' + response.status);
  });
  var answer = asked.catch(function () { return saved().then(function (hit) { return hit || Response.error(); }); });
  if (!page) return answer;
  return Promise.race([answer, new Promise(function (resolve) {
    setTimeout(function () { saved().then(function (hit) { resolve(hit || answer); }); }, PATIENCE);
  })]);
}
self.addEventListener('fetch', function (event) {
  var request = event.request, url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { event.respondWith(savedFirst(request, FONTS)); return; }
  if (url.origin !== self.location.origin) return;
  if (url.searchParams.get('v') === BUILD) event.respondWith(savedFirst(request, CACHE, { ignoreSearch: true }));
  // Large files that only change with a new version.
  else if (/\/(data|vendor|icons)\//.test(url.pathname)) event.respondWith(savedFirst(request, CACHE));
  else event.respondWith(serverFirst(request));
});
