/* 1.8: the talking-face overlay (TalkFace.java). Selected face style + a mini, still version of the selected background. */
(function () {
  'use strict';
  function opts() { try { return JSON.parse(localStorage.getItem('pp_opts') || '{}') || {}; } catch (e) { return {}; } }
  var face = null;
  function drawBg() {
    var o = opts(), B = window.PPBg, w = document.getElementById('w'), cv = document.getElementById('bgm');
    if (!B) return 'none';
    var b = B.get(o.bg || 'solid'); cv.style.display = 'none'; w.style.background = '';
    if (b.kind === 'css') { w.style.background = b.css; return b.id; }
    if (b.kind === 'canvas') {   // still frame of the scene, drawn once (no animation in the overlay background)
      var r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2), W = Math.max(1, r.width), H = Math.max(1, r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.display = '';
      var c = cv.getContext("2d"), a = B.ART[b.id], S = 300 / W; c.setTransform(dpr / S, 0, 0, dpr / S, 0, 0);
      a.base(c, W * S, H * S); if (a.frame) a.frame(c, W * S, H * S, 9.5, a.init ? a.init(W * S, H * S) : {});
      return b.id;
    }
    var t = B.miniTint(o); if (t) w.style.background = 'linear-gradient(160deg,' + t.a + ',' + t.b + ')';   // photo → its colours
    return b.id;
  }
  function refresh() { var id = drawBg(); if (window.PPFace) PPFace.applyPrefs(); document.documentElement.dataset.bg = id; return id; }
  window.TF = { refresh: refresh, state: function () { return { bg: document.documentElement.dataset.bg, face: window.PPFace ? PPFace.state() : null, style: opts().faceStyle || 'classic' }; } };
  function boot() { if (window.PPFace && !face) face = PPFace.mount(document.getElementById('faceTalk')); refresh(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
