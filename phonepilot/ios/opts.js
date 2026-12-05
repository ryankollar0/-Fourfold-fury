/* 1.7: settings migration from every older Wonder Assistant version (pure; unit-tested in test/v17.test.js). */
(function (root) {
  'use strict';
  var D = { speak: true, wake: false, directSms: false, bgListen: false, muteBeep: true, autoText: false, autoCall: false, autoDelay: 3, followUp: true, followSec: 8, autoOffMin: 5, tone: true, keepScreen: true, theme: 'auto', faceOn: true, faceStyle: 'classic', bg: 'solid', bgBlur: 8, bgDim: 35, bgAccent: 'match', bgMotion: true };
  var ALLOWED = { autoDelay: [0, 1, 2, 3, 5, 7, 10], followSec: [5, 8, 10, 15, 20], autoOffMin: [0, 2, 5, 10, 30], theme: ['auto', 'dark', 'light'], faceStyle: ['classic', 'visor', 'crt'], bg: ['solid', 'midnight', 'sunset', 'lagoon', 'mint', 'ember', 'sky', 'space', 'circuit', 'synthwave', 'aurora', 'carbon', 'ocean', 'photo'], bgAccent: ['match', 'default', 'violet', 'pink', 'green', 'orange', 'gold'] };
  function migrate(raw) {
    var o = null;
    try { o = raw ? JSON.parse(raw) : {}; } catch (e) { o = null; }
    var damaged = !o || typeof o !== 'object' || Array.isArray(o);
    if (damaged) o = {};
    for (var k in D) {
      if (o[k] === undefined || o[k] === null) { o[k] = D[k]; continue; }
      if (typeof D[k] === 'boolean' && typeof o[k] !== 'boolean') o[k] = o[k] === 'true' || o[k] === 1 || o[k] === '1';
      if (typeof D[k] === 'number') { var n = +o[k]; o[k] = isFinite(n) ? n : D[k]; }
      if (ALLOWED[k] && ALLOWED[k].indexOf(o[k]) < 0) {
        if (typeof D[k] === 'number') { var best = ALLOWED[k][0]; ALLOWED[k].forEach(function (v) { if (Math.abs(v - o[k]) < Math.abs(best - o[k])) best = v; }); o[k] = best; } else o[k] = D[k];
      }
    }
    if (damaged) o._repaired = true;
    return o;
  }
  var api = { migrate: migrate, DEFAULTS: D };
  if (typeof module !== 'undefined') module.exports = api; else root.PPOpts = api;
})(this);
