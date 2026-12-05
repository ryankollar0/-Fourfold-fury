/* Load the sealed-key, then the Android 2.13 scripts, then the service worker. Safari 15+. */
(function (root) {
  'use strict';
  var SCRIPTS = [
    'safari-vault.js',
    'safari-bridge.js',
    'safari-cloud.js',
    'safari-llm.js',
    'vaultls.js',
    'opts.js',
    'parser.js',
    'settings.js',
    'conversation.js',
    'learn.js',
    'dialog.js',
    'mock.js',
    'apps.js',
    'creator.js',
    'mind.js',
    'brain.js',
    'app.js',
    'creator_ui.js',
    'mailsort.js',
    'abilities.js',
    'mail_ui.js',
    'brain_ui.js',
    'noise.js',
    'health.js',
    'mouth.js',
    'face.js',
    'voice.js',
    'bg.js',
    'voices19.js',
    'clipvoice.js',
    'self.js',
    'selfui.js',
    'navbubble.js',
    'assist_core.js',
    'assistant.js',
    'autopilot.js',
    'power_ui.js'
  ];

  function showBoot(msg) {
    var el = document.getElementById('wonderBoot');
    if (el) { el.textContent = msg || 'Starting Wonder Assistant…'; el.classList.remove('hidden'); }
  }
  function hideBoot() {
    var el = document.getElementById('wonderBoot');
    if (el) el.classList.add('hidden');
  }

  function idb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open('wonder-ios-vault', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('meta'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGet(db, k) {
    return new Promise(function (resolve, reject) {
      var q = db.transaction('meta', 'readonly').objectStore('meta').get(k);
      q.onsuccess = function () { resolve(q.result); };
      q.onerror = function () { reject(q.error); };
    });
  }
  function idbSet(db, k, v) {
    return new Promise(function (resolve, reject) {
      var q = db.transaction('meta', 'readwrite').objectStore('meta').put(v, k);
      q.onsuccess = function () { resolve(); };
      q.onerror = function () { reject(q.error); };
    });
  }

  function loadKey() {
    return idb().then(function (db) {
      return idbGet(db, 'naclKey').then(function (stored) {
        if (stored instanceof Uint8Array && stored.length === 32) {
          root.__WONDER_VAULT_KEY__ = stored;
          return;
        }
        var key = new Uint8Array(32);
        (root.crypto || window.crypto).getRandomValues(key);
        root.__WONDER_VAULT_KEY__ = key;
        return idbSet(db, 'naclKey', key);
      });
    }).catch(function (err) {
      console.warn('Wonder vault: falling back to a session key', err);
      var key = new Uint8Array(32);
      try { (root.crypto || window.crypto).getRandomValues(key); } catch (e) {}
      root.__WONDER_VAULT_KEY__ = key;
    });
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Failed to load ' + src)); };
      document.body.appendChild(s);
    });
  }

  function loadAll() {
    var i = 0;
    function next() {
      if (i >= SCRIPTS.length) return Promise.resolve();
      var src = SCRIPTS[i++];
      return loadScript(src).then(next);
    }
    return next();
  }

  function registerSw() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  function consumeAsk() {
    try {
      var u = new URL(root.location.href);
      var ask = u.searchParams.get('ask') || u.searchParams.get('q');
      if (!ask) return;
      function go() {
        if (root.PP && (root.PP.command || root.PP.run)) {
          try { history.replaceState({}, '', u.pathname + u.hash); } catch (e) {}
          if (root.PP.showTab) root.PP.showTab('voice');
          (root.PP.command || root.PP.run)(ask, 'siri');
          return true;
        }
        return false;
      }
      if (go()) return;
      var n = 0, t = setInterval(function () { if (go() || ++n > 80) clearInterval(t); }, 50);
    } catch (e) {}
  }

  showBoot('Starting Wonder Assistant…');
  loadKey().then(loadAll).then(function () {
    hideBoot();
    try {
      var intro = document.getElementById('aiIntro');
      if (intro && !localStorage.getItem('pp_ai_intro')) {
        intro.classList.remove('hidden');
        var ok = document.getElementById('aiIntroOk');
        if (ok && !ok.getAttribute('data-wonder-bound')) {
          ok.setAttribute('data-wonder-bound', '1');
          ok.addEventListener('click', function () {
            try { localStorage.setItem('pp_ai_intro', '1'); } catch (e2) {}
            intro.classList.add('hidden');
          });
        }
      }
    } catch (e) {}
    root.__WONDER_BOOTED__ = true;
    try {
      root.__WA = {
        handle: function (t) { if (root.PP && root.PP.command) return root.PP.command(t, 'typed'); },
        brain: function () { return root.PPBrain; },
        mind: function () { return root.PPMind; },
        talkBack: function (on) {
          var el = document.getElementById('optSpeak');
          if (el) {
            el.checked = !!on;
            if (typeof el.onchange === 'function') el.onchange();
            else el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        },
        talk: { get enabled() { var el = document.getElementById('optSpeak'); return !!(el && el.checked); } },
        cloud: root.WonderCloud
      };
    } catch (e) {}
    try { document.dispatchEvent(new Event('wonder-ready')); } catch (e) {}
    registerSw();
    consumeAsk();
  }).catch(function (err) {
    showBoot('Wonder Assistant could not start: ' + (err && err.message ? err.message : err));
    console.error(err);
  });
})(typeof window !== 'undefined' ? window : this);
