/* 1.8: backgrounds behind the robot face. Built-in original art (CSS gradients + canvas), photo from the system Photo Picker,
   accent colour that matches, readability veil computed from WCAG contrast, low-CPU animation (20 fps, only on the Voice and
   Assistant screens, static when "Remove animations", battery saver, or the screen is off). Pure parts are node-testable. */
(function (root) {
  'use strict';
  // ---------- catalog ----------
  // stops = the large colour areas text sits on (used for the contrast veil); acc = accent for dark / light theme; mini = bubble tint
  var BG = [
    { id: 'solid', name: 'Solid', desc: 'Follows light/dark', kind: 'solid', stops: [], acc: null },
    { id: 'midnight', name: 'Midnight', desc: 'Blue to violet', kind: 'css', css: 'linear-gradient(160deg,#0f1c4d 0%,#28124f 55%,#0b0f24 100%)', stops: ['#0f1c4d', '#28124f', '#0b0f24'], acc: { d: '#7aa2ff', l: '#3b5bdb' } },
    { id: 'sunset', name: 'Sunset', desc: 'Plum, rose and amber', kind: 'css', css: 'radial-gradient(120% 70% at 50% 100%,#f0855a 0%,rgba(240,133,90,0) 60%),linear-gradient(175deg,#2a0f4a 0%,#8a2a6b 60%,#c4495f 100%)', stops: ['#2a0f4a', '#8a2a6b', '#c4495f', '#f0855a'], acc: { d: '#ffb37a', l: '#c2410c' } },
    { id: 'lagoon', name: 'Lagoon', desc: 'Deep teal', kind: 'css', css: 'linear-gradient(160deg,#0f2027 0%,#203a43 50%,#2c5364 100%)', stops: ['#0f2027', '#203a43', '#2c5364'], acc: { d: '#5eead4', l: '#0f766e' } },
    { id: 'mint', name: 'Mint', desc: 'Forest to mint', kind: 'css', css: 'linear-gradient(165deg,#062a26 0%,#0b5a4f 60%,#13a085 100%)', stops: ['#062a26', '#0b5a4f', '#13a085'], acc: { d: '#6ee7b7', l: '#047857' } },
    { id: 'ember', name: 'Ember', desc: 'Charcoal and fire', kind: 'css', css: 'radial-gradient(90% 60% at 80% 110%,#d9480f 0%,rgba(217,72,15,0) 65%),linear-gradient(170deg,#140a0a 0%,#3d1010 60%,#6b1d12 100%)', stops: ['#140a0a', '#3d1010', '#6b1d12', '#d9480f'], acc: { d: '#ff8a5b', l: '#c2410c' } },
    { id: 'sky', name: 'Sky', desc: 'Soft blue and lilac', kind: 'css', css: 'linear-gradient(160deg,#cfe8ff 0%,#e9ddff 60%,#ffe3f1 100%)', stops: ['#cfe8ff', '#e9ddff', '#ffe3f1'], acc: { d: '#93c5fd', l: '#4f46e5' } },
    { id: 'space', name: 'Deep Space', desc: 'Drifting stars', kind: 'canvas', anim: true, stops: ['#04050d', '#0a0f24', '#2a1a5a'], acc: { d: '#a78bfa', l: '#6d28d9' } },
    { id: 'circuit', name: 'Circuit Board', desc: 'Green PCB traces', kind: 'canvas', anim: false, stops: ['#03140f', '#062019', '#0d4b39'], acc: { d: '#34d399', l: '#047857' } },
    { id: 'synthwave', name: 'Neon Grid', desc: 'Synthwave sunset', kind: 'canvas', anim: true, stops: ['#0d0221', '#26064d', '#5b1a6e', '#12002a'], acc: { d: '#ff5fd2', l: '#be185d' } },
    { id: 'aurora', name: 'Aurora', desc: 'Northern lights', kind: 'canvas', anim: true, stops: ['#020b17', '#04213a', '#0f5a4a'], acc: { d: '#4ade80', l: '#15803d' } },
    { id: 'carbon', name: 'Carbon Fiber', desc: 'Woven graphite', kind: 'canvas', anim: false, stops: ['#141518', '#1e2024', '#2a2c31'], acc: { d: '#ff7a59', l: '#c2410c' } },
    { id: 'ocean', name: 'Ocean', desc: 'Light rays and bubbles', kind: 'canvas', anim: true, stops: ['#0b6e99', '#04456b', '#011a2e'], acc: { d: '#38bdf8', l: '#0369a1' } },
    { id: 'photo', name: 'Your photo', desc: 'From your gallery', kind: 'photo', stops: [], acc: null }
  ];
  var IDS = BG.map(function (b) { return b.id; });
  var ACCENTS = { 'default': { d: '#4fd1ff', l: '#0b7fc4', name: 'Default blue' }, violet: { d: '#a78bfa', l: '#6d28d9', name: 'Violet' }, pink: { d: '#f472b6', l: '#be185d', name: 'Pink' },
    green: { d: '#4ade80', l: '#15803d', name: 'Green' }, orange: { d: '#fb923c', l: '#c2410c', name: 'Orange' }, gold: { d: '#facc15', l: '#a16207', name: 'Gold' } };
  // mut = the stronger muted colour used for small text that sits directly on a background (cards keep the theme's own)
  var THEME = { dark: { txt: '#e8eefc', mut: '#b9c4dd', veil: '#05080f', card: '#131a28' }, light: { txt: '#16203a', mut: '#3b4664', veil: '#f4f6fb', card: '#ffffff' } };

  function get(id) { for (var i = 0; i < BG.length; i++) if (BG[i].id === id) return BG[i]; return BG[0]; }
  /** next built-in background (skips photo unless one is saved) */
  function next(id, hasPhoto) { var L = IDS.filter(function (x) { return x !== 'photo' || hasPhoto; }); return L[(L.indexOf(id) + 1) % L.length]; }

  // ---------- colour maths (WCAG) ----------
  function hex(c) { c = String(c).replace('#', ''); if (c.length === 3) c = c.replace(/./g, '$&$&'); return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]; }
  function lum(rgb) { var a = rgb.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
  function contrast(a, b) { var x = lum(typeof a === 'string' ? hex(a) : a), y = lum(typeof b === 'string' ? hex(b) : b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mix(a, b, t) { a = typeof a === 'string' ? hex(a) : a; b = typeof b === 'string' ? hex(b) : b; return [0, 1, 2].map(function (i) { return Math.round(a[i] * (1 - t) + b[i] * t); }); }
  /** smallest veil (theme background colour laid over the art) that keeps body and muted text ≥ 4.5:1 (WCAG AA) on every large colour area */
  function veilFor(stops, light, minA) {
    var T = THEME[light ? 'light' : 'dark'], a = minA == null ? (light ? 0.35 : 0.1) : minA;
    for (; a < 0.97; a += 0.02) {
      var okAll = stops.every(function (s) { var m = mix(s, T.veil, a); return contrast(m, T.txt) >= 4.5 && contrast(m, T.mut) >= 4.5; });
      if (okAll) return Math.round(a * 100) / 100;
    }
    return 0.97;
  }
  /** accent for the chosen option; "match" uses the background's own accent (or the photo's hue) */
  function accentFor(o, light) {
    var k = light ? 'l' : 'd', b = get(o.bg || 'solid'), a;
    if (o.bgAccent && o.bgAccent !== 'match' && ACCENTS[o.bgAccent]) a = ACCENTS[o.bgAccent][k];
    else if (b.id === 'photo' && o.bgPhotoHue != null && o.bgPhotoHue >= 0) a = hsl(o.bgPhotoHue, light ? 0.75 : 0.85, light ? 0.34 : 0.68);
    else a = b.acc ? b.acc[k] : ACCENTS['default'][k];
    return readable(a, THEME[light ? 'light' : 'dark'].card);
  }
  /** nudge a colour darker (on light cards) or lighter (on dark cards) until it reads at ≥ 4.5:1 */
  function readable(c, on) {
    var rgb = hex(c), dark = lum(hex(on)) > 0.5, t = 0;
    while (contrast(rgb, on) < 4.5 && t < 1) { t += 0.04; rgb = mix(hex(c), dark ? '#000000' : '#ffffff', t); }
    return '#' + rgb.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
  }
  function hsl(h, s, l) {
    var f = function (n) { var k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return '#' + [f(0), f(8), f(4)].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
  }
  /** everything the page needs for one choice: veil alpha, accent, whether it may animate */
  function resolve(o, env) {
    env = env || {}; var b = get(o.bg || 'solid'), light = !!env.light;
    if (b.id === 'photo' && !env.hasPhoto) b = get('solid');
    var r = { id: b.id, kind: b.kind, light: light, accent: accentFor(Object.assign({}, o, { bg: b.id }), light), anim: false, why: '' };
    if (b.kind === 'photo') {
      // photo: user's dim, raised if needed so text stays readable over the photo's bright areas
      var want = Math.max(0, Math.min(0.85, (o.bgDim == null ? 35 : o.bgDim) / 100)), p90 = o.bgPhotoHi || '#c8c8c8';
      var need = veilFor([p90, o.bgPhotoAvg || '#808080'], light, 0);
      r.veil = Math.max(want, need); r.raised = need > want + 0.001; r.blur = Math.max(0, Math.min(30, o.bgBlur == null ? 8 : o.bgBlur));
    } else r.veil = b.kind === 'solid' ? 0 : veilFor(b.stops, light);
    if (b.anim) {
      if (o.bgMotion === false) r.why = 'off'; else if (env.reduce) r.why = 'reduce'; else if (env.powerSave) r.why = 'battery'; else r.anim = true;
    }
    return r;
  }
  /** bubble panel tint: two dark colours from the background (always dark: the panel floats over any app) */
  function miniTint(o) {
    var b = get(o.bg || 'solid'); if (b.kind === 'solid') return null;
    var acc = accentFor(o, false);
    if (b.kind === 'photo') { var h = o.bgPhotoHue >= 0 ? o.bgPhotoHue : 220; return { a: hsl(h, 0.45, 0.12), b: hsl(h, 0.5, 0.07), acc: acc }; }
    var st = b.stops.map(hex), sat = function (c) { var mx = Math.max.apply(null, c), mn = Math.min.apply(null, c); return mx ? (mx - mn) / mx : 0; };
    var vivid = st.slice().sort(function (x, y) { return sat(y) * Math.sqrt(lum(y)) - sat(x) * Math.sqrt(lum(x)); })[0], darkest = st.slice().sort(function (x, y) { return lum(x) - lum(y); })[0];
    var deepen = function (c, need) { var t = 0, m = c; while (contrast(m, '#e5e7eb') < need && t < 1) { t += 0.04; m = mix(c, '#05070d', t); } return m; };   // keep panel text ≥ 7:1
    var css = function (c) { return 'rgb(' + c.join(',') + ')'; };
    return { a: css(deepen(vivid, 7.5)), b: css(deepen(mix(darkest, vivid, 0.25), 9)), acc: acc };
  }

  // ---------- canvas art (original; drawn in CSS px) ----------
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function lin(c, x0, y0, x1, y1, st) { var g = c.createLinearGradient(x0, y0, x1, y1); st.forEach(function (s) { g.addColorStop(s[0], s[1]); }); return g; }
  function rad(c, x, y, r, st) { var g = c.createRadialGradient(x, y, 0, x, y, r); st.forEach(function (s) { g.addColorStop(s[0], s[1]); }); return g; }
  var ART = {
    space: {
      init: function (w, h) { var R = rng(7), s = []; for (var i = 0; i < Math.round(w * h / 4200) + 40; i++) s.push({ x: R() * w, y: R() * h, r: 0.5 + R() * R() * 1.6, sp: 0.3 + R(), ph: R() * 6.3, tw: 0.6 + R() * 1.8 }); return { stars: s }; },
      base: function (c, w, h) {
        c.fillStyle = lin(c, 0, 0, 0, h, [[0, '#04050d'], [1, '#0a0f24']]); c.fillRect(0, 0, w, h);
        c.fillStyle = rad(c, w * 0.78, h * 0.18, w * 0.7, [[0, 'rgba(120,70,210,.30)'], [1, 'rgba(120,70,210,0)']]); c.fillRect(0, 0, w, h);
        c.fillStyle = rad(c, w * 0.12, h * 0.72, w * 0.6, [[0, 'rgba(20,150,180,.20)'], [1, 'rgba(20,150,180,0)']]); c.fillRect(0, 0, w, h);
        var R = rng(3); c.fillStyle = 'rgba(255,255,255,.28)'; for (var i = 0; i < w * h / 1800; i++) c.fillRect(R() * w, R() * h, 0.7, 0.7);
      },
      frame: function (c, w, h, t, S) {
        for (var i = 0; i < S.stars.length; i++) {
          var s = S.stars[i], x = ((s.x - t * s.sp * 5) % w + w) % w, a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.tw + s.ph));
          c.fillStyle = 'rgba(235,240,255,' + a.toFixed(2) + ')'; c.beginPath(); c.arc(x, s.y, s.r, 0, 6.283); c.fill();
          if (s.r > 1.5) { c.fillStyle = 'rgba(200,210,255,' + (a * 0.18).toFixed(2) + ')'; c.beginPath(); c.arc(x, s.y, s.r * 3, 0, 6.283); c.fill(); }
        }
        var p = (t % 13) / 1.1;   // a shooting star every 13 s
        if (p < 1) { var x0 = w * 0.85 - p * w * 0.5, y0 = h * 0.12 + p * h * 0.16; c.strokeStyle = lin(c, x0, y0, x0 + 70, y0 - 24, [[0, 'rgba(255,255,255,' + (0.8 * (1 - p)).toFixed(2) + ')'], [1, 'rgba(255,255,255,0)']]); c.lineWidth = 1.4; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + 70, y0 - 24); c.stroke(); }
      }
    },
    synthwave: {
      base: function (c, w, h) {
        var H = h * 0.4, r = Math.min(w, h) * 0.2, cx = w / 2, cy = H - r * 0.3;
        c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#0d0221'], [0.6, '#26064d'], [1, '#5b1a6e']]); c.fillRect(0, 0, w, H);
        var R = rng(11); c.fillStyle = 'rgba(255,255,255,.55)'; for (var i = 0; i < 50; i++) c.fillRect(R() * w, R() * H * 0.6, 1, 1);
        c.save(); c.beginPath(); c.arc(cx, cy, r, 0, 6.283); c.clip();
        c.fillStyle = lin(c, 0, cy - r, 0, cy + r, [[0, '#ffe66d'], [0.55, '#ff4f8b'], [1, '#b5179e']]); c.fillRect(cx - r, cy - r, 2 * r, 2 * r);
        c.fillStyle = '#3a0c5e'; for (var k = 0; k < 6; k++) { var yy = cy + r * (0.05 + k * 0.17), hh = 1.5 + k * 1.6; c.fillRect(cx - r, yy, 2 * r, hh); }
        c.restore();
        c.fillStyle = rad(c, cx, cy, r * 2.2, [[0, 'rgba(255,80,160,.25)'], [1, 'rgba(255,80,160,0)']]); c.fillRect(0, 0, w, H);
        c.fillStyle = '#1a0533'; c.beginPath(); c.moveTo(0, H); var M = rng(5);
        for (var x = 0; x <= w + 20; x += 20) c.lineTo(x, H - (Math.abs(x - cx) < r * 1.2 ? 4 : 8 + M() * h * 0.06)); c.lineTo(w, H); c.fill();
        c.fillStyle = lin(c, 0, H, 0, h, [[0, '#2a0646'], [1, '#08000f']]); c.fillRect(0, H, w, h - H);
        c.strokeStyle = 'rgba(255,90,210,.9)'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, H); c.lineTo(w, H); c.stroke();
        c.strokeStyle = 'rgba(255,60,200,.45)'; c.lineWidth = 1;
        for (var j = -14; j <= 14; j++) { c.beginPath(); c.moveTo(cx + j * 10, H); c.lineTo(cx + j * w / 5, h); c.stroke(); }
      },
      frame: function (c, w, h, t) {
        var H = h * 0.4, off = (t * 0.35) % 1;
        for (var i = 0; i < 12; i++) { var z = (i + off) / 12, y = H + (h - H) * z * z; c.strokeStyle = 'rgba(255,70,210,' + (0.2 + 0.7 * z).toFixed(2) + ')'; c.lineWidth = 0.8 + 1.6 * z; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
      }
    },
    aurora: {
      base: function (c, w, h) {
        c.fillStyle = lin(c, 0, 0, 0, h, [[0, '#020b17'], [0.6, '#04213a'], [1, '#062b2f']]); c.fillRect(0, 0, w, h);
        var R = rng(21); c.fillStyle = 'rgba(255,255,255,.6)'; for (var i = 0; i < 70; i++) c.fillRect(R() * w, R() * h * 0.55, 1, 1);
        c.fillStyle = '#01080d'; c.beginPath(); c.moveTo(0, h); var T = rng(9);
        for (var x = 0; x <= w; x += 9) { var th = h * (0.05 + T() * 0.05); c.lineTo(x, h - h * 0.04); c.lineTo(x + 4.5, h - h * 0.04 - th); } c.lineTo(w, h); c.fill();
      },
      frame: function (c, w, h, t) {
        var cols = [[52, 245, 166], [139, 92, 246], [56, 189, 248]];
        c.save(); c.globalCompositeOperation = 'lighter';
        for (var j = 0; j < 3; j++) {
          var y0 = h * (0.16 + 0.09 * j), A = h * 0.05, D = h * 0.26, col = cols[j], pts = [];
          for (var x = 0; x <= w + 1; x += w / 20) pts.push([x, y0 + A * Math.sin(x / w * 8.2 + t * (0.22 + j * 0.07) + j * 2) + A * 0.5 * Math.sin(x / w * 19 - t * 0.35 + j)]);
          c.beginPath(); c.moveTo(pts[0][0], pts[0][1] - 6); pts.forEach(function (p) { c.lineTo(p[0], p[1] - 6); });
          for (var k = pts.length - 1; k >= 0; k--) c.lineTo(pts[k][0], pts[k][1] + D);
          c.closePath();
          c.fillStyle = lin(c, 0, y0 - A, 0, y0 + D, [[0, 'rgba(' + col + ',0)'], [0.18, 'rgba(' + col + ',.34)'], [1, 'rgba(' + col + ',0)']]); c.fill();
        }
        c.restore();
      }
    },
    ocean: {
      init: function (w, h) { var R = rng(4), b = []; for (var i = 0; i < 16; i++) b.push({ x: R() * w, y: R() * h, r: 1.5 + R() * 3.5, sp: 8 + R() * 18, ph: R() * 6 }); return { bub: b }; },
      base: function (c, w, h) {
        c.fillStyle = lin(c, 0, 0, 0, h, [[0, '#0b6e99'], [0.45, '#04456b'], [1, '#011a2e']]); c.fillRect(0, 0, w, h);
        c.save(); c.globalCompositeOperation = 'lighter';
        for (var i = 0; i < 6; i++) { var x = w * (0.08 + i * 0.17); c.fillStyle = lin(c, 0, 0, 0, h * 0.8, [[0, 'rgba(180,230,255,.10)'], [1, 'rgba(180,230,255,0)']]); c.beginPath(); c.moveTo(x - 14, 0); c.lineTo(x + 14, 0); c.lineTo(x + 70 + i * 6, h * 0.8); c.lineTo(x + 10 + i * 6, h * 0.8); c.fill(); }
        c.restore();
      },
      frame: function (c, w, h, t, S) {
        for (var j = 0; j < 3; j++) {
          var y0 = h * (0.82 + j * 0.05); c.fillStyle = 'rgba(1,' + (24 - j * 6) + ',' + (44 - j * 10) + ',' + (0.35 + j * 0.15) + ')'; c.beginPath(); c.moveTo(0, h);
          for (var x = 0; x <= w + 8; x += 8) c.lineTo(x, y0 + 6 * Math.sin(x / w * 9 + t * (0.5 + j * 0.2) + j * 1.7)); c.lineTo(w, h); c.fill();
        }
        c.strokeStyle = 'rgba(220,245,255,.35)'; c.lineWidth = 1;
        S.bub.forEach(function (b) { var y = h - ((t * b.sp + b.y) % (h * 1.05)), x = b.x + 5 * Math.sin(t * 1.3 + b.ph); c.beginPath(); c.arc(x, y, b.r, 0, 6.283); c.stroke(); });
      }
    },
    circuit: {
      base: function (c, w, h) {
        c.fillStyle = lin(c, 0, 0, w, h, [[0, '#03140f'], [1, '#062019']]); c.fillRect(0, 0, w, h);
        var R = rng(13), g = 22, D = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
        c.lineCap = 'round'; c.lineJoin = 'round';
        for (var n = 0; n < Math.round(w * h / 9000) + 12; n++) {
          var x = Math.round(R() * w / g) * g, y = Math.round(R() * h / g) * g, d = D[Math.floor(R() * 4)], bright = R() < 0.14;
          c.strokeStyle = bright ? 'rgba(47,224,176,.55)' : '#0d4b39'; c.lineWidth = bright ? 1.6 : 2; c.beginPath(); c.moveTo(x, y);
          var x1 = x, y1 = y;
          for (var s = 0; s < 3 + Math.floor(R() * 5); s++) { var L = g * (1 + Math.floor(R() * 4)); x1 += d[0] * L; y1 += d[1] * L; c.lineTo(x1, y1); if (R() < 0.6) d = D[(D.indexOf(d) + (R() < 0.5 ? 4 : 5)) % 8] || D[0]; }
          c.stroke();
          [[x, y], [x1, y1]].forEach(function (p) { c.fillStyle = '#0a2a22'; c.beginPath(); c.arc(p[0], p[1], 3.6, 0, 6.283); c.fill(); c.strokeStyle = bright ? '#2fe0b0' : '#16765b'; c.lineWidth = 1.4; c.stroke(); });
        }
        for (var k = 0; k < 3; k++) {
          var cw = 50 + R() * 40, ch = 34 + R() * 20, cx = R() * (w - cw), cy = R() * (h - ch);
          c.fillStyle = '#0b1714'; c.fillRect(cx, cy, cw, ch); c.strokeStyle = '#1f5a48'; c.lineWidth = 1; c.strokeRect(cx + 0.5, cy + 0.5, cw - 1, ch - 1);
          c.fillStyle = '#5f8f80'; for (var p = 6; p < cw - 4; p += 7) { c.fillRect(cx + p, cy - 4, 3, 4); c.fillRect(cx + p, cy + ch, 3, 4); }
        }
      }
    },
    carbon: {
      base: function (c, w, h) {
        var T = document.createElement('canvas'); T.width = T.height = 16; var x = T.getContext('2d');
        x.fillStyle = '#16171a'; x.fillRect(0, 0, 16, 16);
        var cell = function (px, py, vert) { var g = vert ? x.createLinearGradient(px, py, px + 8, py) : x.createLinearGradient(px, py, px, py + 8); g.addColorStop(0, '#1b1c20'); g.addColorStop(0.5, '#2c2e33'); g.addColorStop(1, '#141518'); x.fillStyle = g; x.fillRect(px + 0.5, py + 0.5, 7, 7); };
        cell(0, 0, false); cell(8, 0, true); cell(0, 8, true); cell(8, 8, false);
        c.fillStyle = c.createPattern(T, 'repeat'); c.fillRect(0, 0, w, h);
        c.fillStyle = lin(c, 0, 0, w, h, [[0, 'rgba(255,255,255,0)'], [0.45, 'rgba(255,255,255,.06)'], [0.55, 'rgba(255,255,255,.06)'], [1, 'rgba(0,0,0,.25)']]); c.fillRect(0, 0, w, h);
      }
    }
  };

  var api = { BG: BG, IDS: IDS, ACCENTS: ACCENTS, THEME: THEME, get: get, next: next, hex: hex, lum: lum, contrast: contrast, mix: mix, veilFor: veilFor, accentFor: accentFor, resolve: resolve, miniTint: miniTint, hsl: hsl, ART: ART };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.PPBg = api;
  if (typeof document === 'undefined') return;

  // ---------- bubble mini panel: tint only (no layer, no animation) ----------
  if (/(mini|talkface)\.html/.test(location.pathname)) {
    var tintMini = function () {
      var o = {}; try { o = JSON.parse(localStorage.getItem('pp_opts') || '{}') || {}; } catch (e) {}
      var t = miniTint(o), card = document.querySelector('.card'), rep = document.querySelector('.reply'); if (!card) return null;
      var rgba = function (c, a) { var v = /^#/.test(c) ? hex(c) : c.match(/\d+/g).map(Number); return 'rgba(' + v.slice(0, 3).join(',') + ',' + a + ')'; };
      card.style.background = t ? 'linear-gradient(160deg,' + rgba(t.a, 0.97) + ',' + rgba(t.b, 0.97) + ')' : '';
      card.style.borderColor = t ? rgba(t.acc, 0.45) : '';
      if (rep) rep.style.background = t ? 'rgba(3,6,12,.55)' : '';
      document.documentElement.dataset.bg = o.bg || 'solid'; document.documentElement.style.setProperty('--acc', t ? t.acc : '#4fd1ff');
      return t;
    };
    root.PPBgMini = { apply: tintMini };
    window.addEventListener('storage', tintMini); document.addEventListener('visibilitychange', function () { if (!document.hidden) tintMini(); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tintMini); else setTimeout(tintMini, 0);
    return;
  }
  // ---------- page layer ----------
  var N = window.PilotNative || window.MiniNative || {}, $ = function (q) { return document.querySelector(q); };
  function opts() { try { return JSON.parse(localStorage.getItem('pp_opts') || '{}') || {}; } catch (e) { return {}; } }
  function setOpts(p) { var o = opts(); for (var k in p) o[k] = p[k]; localStorage.setItem('pp_opts', JSON.stringify(o)); return o; }
  var reduceMq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var L = null, cur = null, art = null, artState = null, baseCv = null, W = 0, H = 0, timer = 0, raf = 0, frames = 0, statics = 0, photoUrl = '', powerSave = false, lastPS = 0;
  function isLight() { return document.documentElement.dataset.theme === 'light'; }
  function checkPower(force) { var n = Date.now(); if (force || n - lastPS > 30000) { lastPS = n; try { powerSave = !!(N.powerSave && N.powerSave()); } catch (e) { powerSave = false; } } return powerSave; }
  function hasPhoto() { return !!photoUrl; }
  function loadPhoto() { try { photoUrl = (N.bgPhoto && N.bgPhoto()) || ''; } catch (e) { photoUrl = ''; } return photoUrl; }
  function ensureLayer() {
    if (L) return L;
    L = document.createElement('div'); L.id = 'bgLayer'; L.setAttribute('aria-hidden', 'true');
    L.innerHTML = '<div class="bgCss"></div><img class="bgPhoto" alt=""><canvas class="bgCv"></canvas><div class="bgVeil"></div>';
    document.body.insertBefore(L, document.body.firstChild); return L;
  }
  function animTabVisible() { var t = $('.tab.active'); return !t || t.id === 'tab-voice' || t.id === 'tab-assistant'; }
  function stop() { clearTimeout(timer); timer = 0; if (raf) cancelAnimationFrame(raf); raf = 0; }
  function sizeCanvas() {
    var cv = L.querySelector('.bgCv'), dpr = Math.min(window.devicePixelRatio || 1, 1.25), w = innerWidth, h = innerHeight;
    if (w === W && h === H && baseCv) return false;
    W = w; H = h; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px';
    artState = art.init ? art.init(w, h) : {};
    baseCv = document.createElement('canvas'); baseCv.width = cv.width; baseCv.height = cv.height; var b = baseCv.getContext('2d'); b.setTransform(dpr, 0, 0, dpr, 0, 0); art.base(b, w, h);
    return true;
  }
  function draw(t) {
    var cv = L.querySelector('.bgCv'), c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(baseCv, 0, 0);
    if (art.frame) { var dpr = cv.width / W; c.setTransform(dpr, 0, 0, dpr, 0, 0); art.frame(c, W, H, t, artState); }
    frames++;
  }
  var t0 = performance.now();
  function loop() {
    raf = 0; timer = 0;
    if (!cur || cur.kind !== 'canvas') return;
    if (document.hidden) { timer = setTimeout(kick, 5000); return; }   // 2.8: nothing on screen → draw nothing
    var moving = cur.anim && !document.hidden && animTabVisible() && !checkPower();
    if (!moving) { draw(9.5); statics++; L.dataset.anim = '0'; timer = setTimeout(kick, 1500); return; }   // static frame; look again in 1.5 s (tab change, battery saver)
    L.dataset.anim = '1'; draw((performance.now() - t0) / 1000);
    timer = setTimeout(function () { raf = requestAnimationFrame(loop); }, 50);      // ~20 fps is plenty for a slow background
  }
  function kick() { stop(); raf = requestAnimationFrame(loop); }
  /** apply the saved choice to the page */
  function apply() {
    if (!document.body) return;
    ensureLayer();
    var o = opts(); if ((o.bg || 'solid') === 'photo' && !photoUrl) loadPhoto();
    var light = isLight(), r = resolve(o, { light: light, reduce: reduceMq.matches, powerSave: checkPower(true), hasPhoto: hasPhoto() }), b = get(r.id), root = document.documentElement;
    cur = r; root.dataset.bg = r.id; L.dataset.kind = r.kind; L.dataset.anim = r.anim ? '1' : '0'; L.dataset.why = r.why;
    var css = L.querySelector('.bgCss'), img = L.querySelector('.bgPhoto'), cv = L.querySelector('.bgCv'), veil = L.querySelector('.bgVeil');
    css.style.background = r.kind === 'css' ? b.css : ''; css.style.display = r.kind === 'css' ? '' : 'none';
    img.style.display = r.kind === 'photo' ? '' : 'none';
    if (r.kind === 'photo') { if (img.getAttribute('src') !== photoUrl) img.src = photoUrl; img.style.filter = r.blur ? 'blur(' + r.blur + 'px)' : ''; img.style.transform = r.blur ? 'scale(' + (1 + r.blur / 120) + ')' : ''; }
    cv.style.display = r.kind === 'canvas' ? '' : 'none';
    var T = THEME[light ? 'light' : 'dark'], vc = hex(T.veil);
    veil.style.background = 'rgba(' + vc.join(',') + ',' + r.veil + ')';
    root.style.setProperty('--bgtop', r.kind === 'solid' ? 'var(--bg)' : 'rgba(' + vc.join(',') + ',' + Math.max(0.82, r.veil).toFixed(2) + ')');
    if (r.kind === 'solid' && (o.bgAccent || 'match') === 'match') root.style.removeProperty('--acc'); else root.style.setProperty('--acc', r.accent);   // plain + match keeps the theme's own accent
    root.style.setProperty('--onmut', T.mut);
    stop();
    if (r.kind === 'canvas') { art = ART[r.id]; W = H = 0; baseCv = null; sizeCanvas(); kick(); } else { art = null; baseCv = null; }
    if (window.PPBgUI) PPBgUI.render();
  }
  window.addEventListener('resize', function () { if (cur && cur.kind === 'canvas' && L && sizeCanvas()) kick(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { checkPower(true); apply(); } else stop(); });
  if (reduceMq.addEventListener) reduceMq.addEventListener('change', apply);
  // theme changes (data-theme attribute) re-apply the veil and accent
  try { new MutationObserver(function () { if (L) apply(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); } catch (e) {}

  // photo: average + bright (90th percentile) colour and hue, so the veil and the matching accent can be chosen
  function analyze(url, cb) {
    var im = new Image(); im.onload = function () {
      var c = document.createElement('canvas'); c.width = c.height = 48; var x = c.getContext('2d'); x.drawImage(im, 0, 0, 48, 48);
      var d = x.getImageData(0, 0, 48, 48).data, ls = [], sr = 0, sg = 0, sb = 0, hx = 0, hy = 0;
      for (var i = 0; i < d.length; i += 4) {
        sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; ls.push([lum([d[i], d[i + 1], d[i + 2]]), i]);
        var mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]), sat = mx ? (mx - mn) / mx : 0;
        if (sat > 0.15 && mx > 40) { var h = hue(d[i], d[i + 1], d[i + 2]) * Math.PI / 180; hx += Math.cos(h) * sat; hy += Math.sin(h) * sat; }
      }
      ls.sort(function (a, b) { return a[0] - b[0]; }); var p = ls[Math.floor(ls.length * 0.9)][1], n = d.length / 4;
      var toHex = function (a) { return '#' + a.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); };
      cb({ avg: toHex([sr / n, sg / n, sb / n]), hi: toHex([d[p], d[p + 1], d[p + 2]]), hue: (hx || hy) ? Math.round((Math.atan2(hy, hx) * 180 / Math.PI + 360) % 360) : -1 });
    }; im.onerror = function () { cb(null); }; im.src = url;
  }
  function hue(r, g, b) { var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; var h = mx === r ? (g - b) / d % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; }
  function onPhoto(d) {
    if (!d || !d.ok) { if (window.PPBgUI) PPBgUI.note(d && d.cancelled ? '' : 'Couldn\'t open that photo. Try another one.'); return; }
    photoUrl = ''; loadPhoto(); if (!photoUrl) { if (window.PPBgUI) PPBgUI.note('Couldn\'t load that photo.'); return; }
    analyze(photoUrl, function (a) { setOpts({ bg: 'photo', bgPhotoAvg: a ? a.avg : '#808080', bgPhotoHi: a ? a.hi : '#c8c8c8', bgPhotoHue: a ? a.hue : -1, bgPhotoAt: Date.now() }); apply(); if (window.PPBgUI) PPBgUI.note('Photo set. Use Blur and Dim to keep text easy to read.'); });
  }
  function hook() {
    if (window.PP && PP.showTab && !PP.__bgTab) { var st0 = PP.showTab; PP.__bgTab = true; PP.showTab = function () { var r = st0.apply(this, arguments); if (cur && cur.kind === 'canvas') kick(); return r; }; }
    if (window.PP && !PP.__bg) { var prev = PP.cb; PP.__bg = true; PP.cb = function (ev, data) { if (ev === 'bg_photo') { try { onPhoto(typeof data === 'string' ? JSON.parse(data) : data); } catch (e) {} return; } if (ev === 'power_save') { checkPower(true); apply(); return; } return prev.apply(this, arguments); }; }
  }
  // tab changes: start/stop the animation promptly
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.tabs button')) setTimeout(function () { if (cur && cur.kind === 'canvas') kick(); }, 60); }, true);

  root.PPBgLayer = { apply: apply, set: function (p) { setOpts(p); apply(); return cur; }, opts: opts, hasPhoto: hasPhoto, onPhoto: onPhoto, analyze: analyze, kick: kick,
    state: function () { return { id: cur && cur.id, kind: cur && cur.kind, anim: !!(L && L.dataset.anim === '1'), why: cur && cur.why, veil: cur && cur.veil, accent: cur && cur.accent, raised: !!(cur && cur.raised), frames: frames, statics: statics, powerSave: powerSave, reduce: reduceMq.matches, photo: !!photoUrl }; } };

  // ---------- settings card + commands (main app only) ----------
  var NAMES = {}; BG.forEach(function (b) { NAMES[b.id] = b.name; });
  var UI = {
    thumbs: false,
    note: function (t) { var e = $('#bgNote'); if (e) { e.textContent = t || ''; e.classList.toggle('hidden', !t); } },
    render: function () {
      var box = $('#bgGrid'); if (!box) return; var o = opts(), id = cur ? cur.id : 'solid';
      if (!UI.thumbs) {
        box.innerHTML = BG.map(function (b) {
          var inner = b.kind === 'css' ? '<i style="background:' + b.css + '"></i>' : b.kind === 'canvas' ? '<canvas width="72" height="104"></canvas>' : b.kind === 'photo' ? '<i class="bgPh">🖼️</i>' : '<i class="bgSolid"></i>';
          return '<button class="bgT" data-bg="' + b.id + '" aria-label="' + b.name + ' background: ' + b.desc + '" aria-pressed="false">' + inner + '<b>' + (b.kind === 'photo' ? 'Choose photo' : b.name) + '</b></button>';
        }).join('');
        box.querySelectorAll('canvas').forEach(function (cv) {
          var a = ART[cv.parentNode.dataset.bg], c = cv.getContext('2d'); c.save(); c.scale(72 / 180, 104 / 260); a.base(c, 180, 260); if (a.frame) a.frame(c, 180, 260, 9.5, a.init ? a.init(180, 260) : {}); c.restore();
        });
        box.onclick = function (e) {
          var t = e.target.closest('.bgT'); if (!t) return; var v = t.dataset.bg;
          if (v === 'photo') { UI.pick(); return; }
          setOpts({ bg: v }); apply(); UI.note('');
        };
        UI.thumbs = true;
      }
      box.querySelectorAll('.bgT').forEach(function (t) { var on = t.dataset.bg === id; t.classList.toggle('on', on); t.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      var ph = $('#bgPhotoOpts'); if (ph) ph.classList.toggle('hidden', id !== 'photo');
      if ($('#bgBlur')) { $('#bgBlur').value = o.bgBlur == null ? 8 : o.bgBlur; $('#bgBlurV').textContent = $('#bgBlur').value + ' px'; }
      if ($('#bgDim')) { $('#bgDim').value = o.bgDim == null ? 35 : o.bgDim; $('#bgDimV').textContent = Math.round(Math.max(+$('#bgDim').value, cur && cur.raised ? cur.veil * 100 : 0)) + '%' + (cur && cur.raised ? ' (raised for readable text)' : ''); }
      if ($('#bgAccent')) $('#bgAccent').value = o.bgAccent || 'match';
      if ($('#bgMotion')) $('#bgMotion').checked = o.bgMotion !== false;
      var st = $('#bgNow'); if (st) st.textContent = NAMES[id] + (cur && get(id).anim ? (cur.anim ? ' · animated' : cur.why === 'battery' ? ' · still (battery saver)' : cur.why === 'reduce' ? ' · still (Remove animations)' : ' · still') : '');
    },
    pick: function () { if (N.bgPickPhoto && N.bgPickPhoto()) UI.note('Pick a photo…'); else UI.note('Photo picker isn\'t available on this phone.'); },
    init: function () {
      if (!$('#bgGrid')) return;
      var sl = function (id, key) { var e = $(id); if (!e) return; e.oninput = function () { setOpts(JSON.parse('{"' + key + '":' + (+e.value) + '}')); apply(); }; };
      sl('#bgBlur', 'bgBlur'); sl('#bgDim', 'bgDim');
      if ($('#bgAccent')) $('#bgAccent').onchange = function () { setOpts({ bgAccent: this.value }); apply(); };
      if ($('#bgMotion')) $('#bgMotion').onchange = function () { setOpts({ bgMotion: this.checked }); apply(); };
      if ($('#bgNewPhoto')) $('#bgNewPhoto').onclick = UI.pick;
      if ($('#bgRemovePhoto')) $('#bgRemovePhoto').onclick = function () { try { N.bgClearPhoto && N.bgClearPhoto(); } catch (e) {} photoUrl = ''; setOpts({ bg: 'solid' }); apply(); };
      UI.render();
    },
    /** voice/typed command → reply */
    run: function (r, say) {
      var o = opts(), id = cur ? cur.id : (o.bg || 'solid');
      if (r.op === 'open') { if (window.PP) PP.showTab('setup'); setTimeout(function () { var c = $('#bgCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120); say('Here are the backgrounds.'); return; }
      if (r.op === 'photo') { if (window.PP) PP.showTab('setup'); UI.pick(); say('Pick a photo from your gallery.'); return; }
      if (r.op === 'still' || r.op === 'move') { setOpts({ bgMotion: r.op === 'move' }); apply(); say(r.op === 'move' ? (cur.anim ? 'Background animation on.' : 'Animation is on, but it stays still while battery saver or Remove animations is on.') : 'Background animation off.'); return; }
      var v = r.op === 'next' ? next(id, hasPhoto()) : r.id;
      if (v === 'photo' && !hasPhoto()) { UI.pick(); say('Pick a photo from your gallery.'); return; }
      setOpts({ bg: v }); apply();
      say(v === 'solid' ? 'Back to the plain background.' : 'Here\'s the ' + NAMES[v] + ' background.' + (r.op === 'next' ? ' Say “change background” again for the next one.' : ''));
    }
  };
  root.PPBgUI = UI;
  function boot() { hook(); apply(); UI.init(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
  setTimeout(hook, 0);
})(this);
