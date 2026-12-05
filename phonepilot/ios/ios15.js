/* Safari 15.0–15.3 (iPhone 6s / 7 / SE) is missing a few APIs that 15.4 added.
   Classic scripts in this app do not use top-level await. These fillers cover the gaps if a script calls them. */
(function (g) {
  'use strict';
  function at(n) {
    var len = this.length >>> 0;
    n = Math.trunc(Number(n)) || 0;
    if (n < 0) n += len;
    if (n < 0 || n >= len) return undefined;
    return this[n];
  }
  if (g.Array && !Array.prototype.at) Array.prototype.at = at;
  if (g.String && !String.prototype.at) {
    String.prototype.at = function (n) {
      var s = String(this);
      n = Math.trunc(Number(n)) || 0;
      if (n < 0) n += s.length;
      if (n < 0 || n >= s.length) return undefined;
      return s.charAt(n);
    };
  }
  if (!Object.hasOwn) {
    Object.hasOwn = function (obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); };
  }
  if (g.Array && !Array.prototype.findLast) {
    Array.prototype.findLast = function (fn, thisArg) {
      for (var i = this.length - 1; i >= 0; i--) if (i in this && fn.call(thisArg, this[i], i, this)) return this[i];
    };
    Array.prototype.findLastIndex = function (fn, thisArg) {
      for (var i = this.length - 1; i >= 0; i--) if (i in this && fn.call(thisArg, this[i], i, this)) return i;
    };
  }
  if (typeof g.structuredClone !== 'function') {
    g.structuredClone = function (value) { return JSON.parse(JSON.stringify(value)); };
  }
  if (typeof g.requestIdleCallback !== 'function') {
    g.requestIdleCallback = function (cb) {
      var start = Date.now();
      return g.setTimeout(function () {
        cb({ didTimeout: false, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - start)); } });
      }, 1);
    };
    g.cancelIdleCallback = function (id) { g.clearTimeout(id); };
  }
  var cryptoObj = g.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID !== 'function') {
    cryptoObj.randomUUID = function () {
      var b = new Uint8Array(16);
      if (cryptoObj.getRandomValues) cryptoObj.getRandomValues(b);
      else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
      b[6] = (b[6] & 15) | 64;
      b[8] = (b[8] & 63) | 128;
      var h = '';
      for (var j = 0; j < 16; j++) h += (b[j] + 256).toString(16).slice(1);
      return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    };
  }
})(typeof window !== 'undefined' ? window : this);
