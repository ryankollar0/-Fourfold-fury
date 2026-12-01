/* Encrypted IndexedDB store (WebCrypto AES-GCM). Memory facts, lists, notes,
   reminders, settings and the user's cloud API key live here — never in a shipped file. */
(function (root) {
  'use strict';
  var DB_NAME = 'wonder-ios', DB_VER = 1;
  var cache = {};
  var ready = null;
  var key = null;
  var dbp = null;

  function openDb() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('vault')) db.createObjectStore('vault');
      };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
    return dbp;
  }
  function idbGet(store, k) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var q = db.transaction(store, 'readonly').objectStore(store).get(k);
        q.onsuccess = function () { resolve(q.result); };
        q.onerror = function () { reject(q.error); };
      });
    });
  }
  function idbSet(store, k, v) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var q = db.transaction(store, 'readwrite').objectStore(store).put(v, k);
        q.onsuccess = function () { resolve(); };
        q.onerror = function () { reject(q.error); };
      });
    });
  }
  function idbDel(store, k) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var q = db.transaction(store, 'readwrite').objectStore(store).delete(k);
        q.onsuccess = function () { resolve(); };
        q.onerror = function () { reject(q.error); };
      });
    });
  }
  function bufToB64(buf) {
    var u = new Uint8Array(buf), s = '';
    for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s);
  }
  function b64ToBuf(s) {
    var bin = atob(s), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }

  function getOrCreateKey() {
    return idbGet('meta', 'aesKey').then(function (stored) {
      if (stored instanceof CryptoKey) return stored;
      return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
        .then(function (k) { return idbSet('meta', 'aesKey', k).then(function () { return k; }); });
    });
  }

  function encryptJson(obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var data = new TextEncoder().encode(JSON.stringify(obj));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, data).then(function (ct) {
      return { v: 1, iv: bufToB64(iv), ct: bufToB64(ct) };
    });
  }
  function decryptJson(rec) {
    if (!rec || !rec.ct) return Promise.resolve(null);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b64ToBuf(rec.iv)) }, key, b64ToBuf(rec.ct))
      .then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); });
  }

  function loadAll() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var q = db.transaction('vault', 'readonly').objectStore('vault').openCursor();
        var out = {};
        q.onsuccess = function () {
          var c = q.result;
          if (!c) { resolve(out); return; }
          out[c.key] = c.value;
          c.continue();
        };
        q.onerror = function () { reject(q.error); };
      });
    }).then(function (recs) {
      var names = Object.keys(recs);
      return Promise.all(names.map(function (n) {
        return decryptJson(recs[n]).then(function (v) { cache[n] = v; }).catch(function () { cache[n] = null; });
      }));
    });
  }

  function init() {
    if (ready) return ready;
    ready = getOrCreateKey().then(function (k) { key = k; return loadAll(); });
    return ready;
  }

  function get(name, fallback) {
    var v = cache[name];
    if (v == null) return fallback != null ? fallback : null;
    // structured clone-ish
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function set(name, value) {
    cache[name] = value;
    return encryptJson(value).then(function (rec) { return idbSet('vault', name, rec); });
  }
  function del(name) {
    delete cache[name];
    return idbDel('vault', name);
  }

  /* Synchronous adapter for PPBrain.create(store) — cache must be loaded first. */
  var ls = {
    getItem: function (k) {
      var v = cache[k];
      if (v == null) return null;
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    setItem: function (k, s) {
      var val;
      try { val = JSON.parse(s); } catch (e) { val = s; }
      cache[k] = val;
      encryptJson(val).then(function (rec) { return idbSet('vault', k, rec); }).catch(function () {});
    },
    removeItem: function (k) { del(k); }
  };

  function wipe() {
    cache = {};
    return openDb().then(function (db) {
      return Promise.all(['meta', 'vault'].map(function (store) {
        return new Promise(function (resolve, reject) {
          var q = db.transaction(store, 'readwrite').objectStore(store).clear();
          q.onsuccess = function () { resolve(); };
          q.onerror = function () { reject(q.error); };
        });
      }));
    }).then(function () { key = null; ready = null; dbp = null; return init(); });
  }

  root.WonderStore = {
    init: init, get: get, set: set, del: del, ls: ls, wipe: wipe,
    cache: function () { return cache; },
    ready: function () { return ready || init(); }
  };
})(typeof window !== 'undefined' ? window : this);
