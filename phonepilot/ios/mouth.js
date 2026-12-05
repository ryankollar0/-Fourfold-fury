/* 1.8: mouth sync logic for the robot face (pure; unit-tested in test/v18.test.js).
   Primary: the amplitude envelope of the audio we actually play (one "mouth" event per sentence, 20 ms frames).
   Fallback: word timings (onRangeStart) → syllable pulses + letter visemes. */
(function (root) {
  'use strict';
  // viseme shapes: rest (closed, relaxed), closed (m/b/p, lips pressed), wide (a/e/i), round (o/u/w), teeth (f/v/th/s), mid (others)
  function shapeFor(ch) {
    ch = (ch || '').toLowerCase();
    if (/[mbp]/.test(ch)) return 'closed';
    if (/[aeiyæ]/.test(ch)) return 'wide';
    if (/[ouwq]/.test(ch)) return 'round';
    if (/[fvsz]/.test(ch)) return 'teeth';
    if (/[a-zà-ÿ0-9]/.test(ch)) return 'mid';
    return 'rest';
  }
  /** Text → viseme sequence (one per letter; spaces/punctuation → rest; runs collapsed). */
  function visemes(text) {
    var out = [], s = String(text || '').replace(/th/gi, 'f');
    for (var i = 0; i < s.length; i++) { var v = shapeFor(s[i]); if (!out.length || out[out.length - 1] !== v || v !== 'rest') out.push(v); }
    while (out.length && out[out.length - 1] === 'rest') out.pop();
    return out.length ? out : ['rest'];
  }
  /** Envelope value at time t (ms) with linear interpolation; 0 outside. */
  function envAt(env, frameMs, t) {
    if (!env || !env.length || t < 0) return 0;
    var x = t / frameMs, i = Math.floor(x); if (i >= env.length) return 0;
    var a = env[i], b = i + 1 < env.length ? env[i + 1] : 0; return a + (b - a) * (x - i);
  }
  /** Synthetic envelope for a word (fallback): one pulse per vowel group over dur ms. */
  function wordEnv(word, dur, frameMs) {
    var syl = Math.max(1, (String(word).toLowerCase().match(/[aeiouy]+/g) || []).length), n = Math.max(1, Math.round(dur / frameMs)), e = [];
    for (var k = 0; k < n; k++) { var ph = (k / n) * syl; var v = Math.sin(Math.PI * (ph - Math.floor(ph))); e.push(Math.round(Math.max(0, v) * 0.9 * 100) / 100); }
    return e;
  }

  function Track() { this.segs = []; this.text = ''; this.speaking = false; this.open = 0; this.lastT = 0; this.shape = 'rest'; this.direct = false; }
  Track.prototype.onStart = function (d, now) { this.speaking = true; this.text = d && d.text || ''; this.direct = !!(d && d.direct); this.segs = []; this.doneAt = 0; };
  Track.prototype.onMouth = function (d, now) {
    this.speaking = true;
    var start = now + (d.delayMs || 0); this.segs = this.segs.filter(function (s) { return s.start + s.ms > now - 50; });
    this.segs.push({ start: start, ms: d.ms || (d.env ? d.env.length * (d.frameMs || 20) : 0), env: d.env || [], frameMs: d.frameMs || 20, vis: visemes(d.text || '') });
  };
  Track.prototype.onWord = function (d, now) {   // fallback path
    this.speaking = true;
    var w = this.text ? this.text.slice(d.start, d.end) : 'word';
    var dur = Math.max(160, Math.min(900, w.length * 75));
    this.segs = [{ start: now, ms: dur, env: wordEnv(w, dur, 20), frameMs: 20, vis: visemes(w) }];
  };
  Track.prototype.onDone = function (d, now) { this.speaking = false; this.segs = []; };
  /** Mouth at time now: {open 0..1 (smoothed), target, shape, speaking}. Attack is quick (~20 ms), release softer (~45 ms) so it doesn't jitter. */
  Track.prototype.sample = function (now) {
    var target = 0, shape = 'rest';
    for (var i = 0; i < this.segs.length; i++) {
      var s = this.segs[i], t = now - s.start;
      if (t >= 0 && t < s.ms) { target = envAt(s.env, s.frameMs, t); shape = s.vis[Math.min(s.vis.length - 1, Math.floor(t / s.ms * s.vis.length))]; }
    }
    if (target < 0.05) shape = 'rest'; else if (shape === 'rest') shape = 'mid';
    if (shape === 'closed') target *= 0.25;
    var dt = this.lastT ? Math.max(0, Math.min(100, now - this.lastT)) : 16; this.lastT = now;
    var tau = target > this.open ? 20 : 45, k = 1 - Math.exp(-dt / tau);
    this.open += (target - this.open) * k; if (this.open < 0.003) this.open = 0;
    this.shape = shape;
    return { open: this.open, target: target, shape: shape, speaking: this.speaking || this.open > 0.02 };
  };
  /** True while any sentence is still playing (used to keep the 60 fps loop running). */
  Track.prototype.active = function (now) { return this.speaking || this.open > 0.01 || this.segs.some(function (s) { return now < s.start + s.ms; }); };

  var api = { shapeFor: shapeFor, visemes: visemes, envAt: envAt, wordEnv: wordEnv, Track: Track };
  if (typeof module !== 'undefined') module.exports = api; else root.PPMouth = api;
})(this);
