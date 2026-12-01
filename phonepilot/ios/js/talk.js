/* Talk back via speechSynthesis. Drives the talking face. One setting everywhere. */
(function (root) {
  'use strict';
  var enabled = true, speaking = false, current = null, voices = [];

  function loadVoices() {
    try { voices = speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
    return voices;
  }
  if (root.speechSynthesis) {
    loadVoices();
    speechSynthesis.addEventListener('voiceschanged', loadVoices);
  }

  function pickVoice() {
    loadVoices();
    var pref = ['Samantha', 'Karen', 'Moira', 'Google US English', 'Samantha (Enhanced)'];
    for (var i = 0; i < pref.length; i++) {
      for (var j = 0; j < voices.length; j++) if (voices[j].name.indexOf(pref[i]) >= 0) return voices[j];
    }
    for (var k = 0; k < voices.length; k++) if (/^en(-|_|$)/i.test(voices[k].lang)) return voices[k];
    return voices[0] || null;
  }

  function mouthStart(text) {
    if (root.PPFace) {
      PPFace.onVoice('speak_start', { text: text });
      var ms = Math.max(600, Math.min(20000, String(text).length * 70));
      var n = Math.max(8, Math.round(ms / 20)), env = [];
      for (var i = 0; i < n; i++) env.push(Math.round((0.25 + 0.7 * Math.abs(Math.sin(i / 3.2))) * 100) / 100);
      PPFace.onVoice('mouth', { env: env, frameMs: 20, ms: ms, text: text });
    }
  }
  function mouthDone() { if (root.PPFace) PPFace.onVoice('speak_done', {}); }

  function stop() {
    speaking = false;
    try { if (root.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    current = null;
    mouthDone();
  }

  function speak(text, opts) {
    opts = opts || {};
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text) return Promise.resolve({ spoke: false });
    if (!enabled && !opts.force) return Promise.resolve({ spoke: false, muted: true });
    if (!root.speechSynthesis) return Promise.resolve({ spoke: false, error: 'unsupported' });
    stop();
    return new Promise(function (resolve) {
      var u = new SpeechSynthesisUtterance(text);
      var v = pickVoice(); if (v) u.voice = v;
      u.rate = 1.02; u.pitch = 1; u.lang = (v && v.lang) || 'en-US';
      current = u; speaking = true;
      var done = false;
      function finish(info) {
        if (done) return; done = true; speaking = false; current = null; mouthDone();
        resolve(info);
      }
      u.onstart = function () { mouthStart(text); };
      u.onboundary = function (ev) {
        if (root.PPFace && ev && ev.name === 'word') {
          var end = ev.charIndex + (ev.charLength || 4);
          PPFace.onVoice('word', { start: ev.charIndex, end: end });
        }
      };
      u.onend = function () { finish({ spoke: true }); };
      u.onerror = function (ev) { finish({ spoke: false, error: (ev && ev.error) || 'error' }); };
      try { speechSynthesis.speak(u); }
      catch (e) { finish({ spoke: false, error: String(e) }); }
      // iOS sometimes never fires start if this isn't in a user-gesture; still resolve later
      setTimeout(function () {
        if (!done && !speaking) finish({ spoke: false, error: 'timeout' });
      }, Math.max(8000, text.length * 120 + 2000));
    });
  }

  function test() {
    return speak('Talk back is on. This is Wonder Assistant, and I can hear myself finish this sentence.', { force: true })
      .then(function (r) { return r; });
  }

  root.WonderTalk = {
    speak: speak, stop: stop, test: test,
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; if (!enabled) stop(); },
    get speaking() { return speaking; },
    available: function () { return typeof root.speechSynthesis !== 'undefined'; },
    voices: loadVoices
  };
})(typeof window !== 'undefined' ? window : this);
