/* Wonder Assistant iOS 1.2 service worker — app shell only. WASM and GGUFs are fetched on demand. */
var CACHE = 'wonder-ios-v12';
var SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./manifest.webmanifest",
  "./apple-touch-icon.png",
  "./version.json",
  "./ios-version.json",
  "./abilities.js",
  "./app.js",
  "./apps.js",
  "./assist_core.js",
  "./assistant.js",
  "./autopilot.js",
  "./bg.js",
  "./brain.js",
  "./brain_ui.js",
  "./clipvoice.js",
  "./conversation.js",
  "./creator.js",
  "./creator_ui.js",
  "./dialog.js",
  "./face.js",
  "./health.js",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./ios15.js",
  "./learn.js",
  "./mail_ui.js",
  "./mailreview.html",
  "./mailsort.js",
  "./mind.js",
  "./mini.html",
  "./mini.js",
  "./mock.js",
  "./mouth.js",
  "./navbubble.js",
  "./noise.js",
  "./opts.js",
  "./parser.js",
  "./perms.html",
  "./power_ui.js",
  "./safari-boot.js",
  "./safari-bridge.js",
  "./safari-cloud.js",
  "./safari-llm.js",
  "./safari-vault.js",
  "./self.js",
  "./selfui.js",
  "./settings.html",
  "./settings.js",
  "./songs.js",
  "./sw.js",
  "./talk.js",
  "./talkface.html",
  "./talkface.js",
  "./vaultls.js",
  "./voice.js",
  "./voices19.js",
  "./webanswer.js"
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Never precache huge wasm / model files; still allow runtime cache after first use.
  e.respondWith(
    caches.match(req).then(function (hit) {
      var live = fetch(req).then(function (res) {
        if (res && res.ok && res.type !== 'opaque') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit || caches.match('./index.html'); });
      return hit ? Promise.resolve(hit) : live;
    })
  );
});

self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type === 'notify' && self.registration.showNotification) {
    self.registration.showNotification(d.title || 'Wonder Assistant', {
      body: d.body || '',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: d.tag || 'wonder'
    });
  }
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
    for (var i = 0; i < clients.length; i++) if ('focus' in clients[i]) return clients[i].focus();
    if (self.clients.openWindow) return self.clients.openWindow('./');
  }));
});
