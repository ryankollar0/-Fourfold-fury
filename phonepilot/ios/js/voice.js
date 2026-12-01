/* Speech in: Web Speech API (webkitSpeechRecognition on iOS Safari 14.5+), with tap-to-talk fallback. */
(function (root) {
  'use strict';
  var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
  var rec = null, active = false, want = false, keep = false;
  var handlers = { onResult: null, onInterim: null, onStart: null, onEnd: null, onError: null };

  function available() { return !!SR; }

  function make() {
    if (!SR) return null;
    var r = new SR();
    r.lang = 'en-US';
    r.interimResults = true;
    r.continuous = false; // iOS Safari is unreliable in continuous mode
    r.maxAlternatives = 1;
    r.onstart = function () { active = true; if (handlers.onStart) handlers.onStart(); };
    r.onresult = function (ev) {
      var t = '', fin = false;
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        t += ev.results[i][0].transcript;
        if (ev.results[i].isFinal) fin = true;
      }
      t = (t || '').trim();
      if (!t) return;
      if (fin) { if (handlers.onResult) handlers.onResult(t); }
      else if (handlers.onInterim) handlers.onInterim(t);
    };
    r.onerror = function (ev) {
      var err = (ev && ev.error) || 'error';
      if (handlers.onError) handlers.onError(err);
    };
    r.onend = function () {
      active = false;
      if (want && keep) {
        try { r.start(); return; } catch (e) { /* retry after a tick */ setTimeout(function () { if (want && keep) start(true); }, 250); return; }
      }
      want = false;
      if (handlers.onEnd) handlers.onEnd();
    };
    return r;
  }

  function start(continuous) {
    want = true;
    keep = !!continuous;
    if (!SR) { if (handlers.onError) handlers.onError('unsupported'); return false; }
    if (!rec) rec = make();
    if (active) return true;
    try { rec.start(); return true; }
    catch (e) {
      try { rec.abort(); } catch (e2) {}
      rec = make();
      try { rec.start(); return true; } catch (e3) { want = false; if (handlers.onError) handlers.onError('start-failed'); return false; }
    }
  }
  function stop() {
    want = false; keep = false;
    if (rec && active) { try { rec.stop(); } catch (e) { try { rec.abort(); } catch (e2) {} } }
    else if (handlers.onEnd) handlers.onEnd();
  }
  function bind(h) { handlers = Object.assign(handlers, h || {}); }

  root.WonderVoice = {
    available: available, start: start, stop: stop, bind: bind,
    listening: function () { return active; },
    supported: available()
  };
})(typeof window !== 'undefined' ? window : this);
