/* 1.8: animated robot face. Three original styles drawn on <canvas>: Classic Bot (metal head, LED mouth), Visor (helmet + hinged jaw),
   Retro CRT (monitor face, oscilloscope mouth). States: idle (blink/breathe), listening (eyes pulse), thinking (scanning), speaking (mouth
   follows the real speech envelope via PPMouth). One shared animation loop: 60 fps only while something moves, ~12 fps idle, stops when hidden.
   Respects "Remove animations" (prefers-reduced-motion): no breathing/blinking, mouth updates at 10 fps. */
(function () {
  'use strict';
  var M = window.PPMouth, track = new M.Track(), faces = [], raf = 0, timer = 0;
  var lastMode = '', mode = 'idle', thinkUntil = 0, pulseAt = -1e9, listenPoll = 0, lastDraw = 0;
  var reduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  // 2.8 battery: eco mode (Battery Saver, low battery, or your choice) calms the face like "Remove animations"; checked every 5 s
  var ecoAt = 0, ecoOn = false;
  function calm(now) {
    if (now - ecoAt > 5000) { ecoAt = now; try { var N = window.PilotNative || window.MiniNative; ecoOn = !!(N && N.ability && JSON.parse(N.ability('power_usage', '{}') || '{}').eco); } catch (e) { ecoOn = false; } }
    return reduce.matches || ecoOn;
  }
  var blinkAt = performance.now() + 2500, blinkDur = 140, lookX = 0, lookTarget = 0, lookNext = 0;
  function opts() { try { return JSON.parse(localStorage.getItem('pp_opts') || '{}'); } catch (e) { return {}; } }
  var STYLES = ['classic', 'visor', 'crt'], NAMES = { classic: 'Classic Bot', visor: 'Visor', crt: 'Retro CRT' };

  // ---------- state ----------
  function onVoice(ev, d, now) {
    now = now || performance.now();
    if (ev === 'speak_start') track.onStart(d, now);
    else if (ev === 'mouth') track.onMouth(d, now);
    else if (ev === 'word') track.onWord(d, now);
    else if (ev === 'speak_done') track.onDone(d, now);
    kick();
  }
  function thinking(on) { thinkUntil = on ? performance.now() + (on === true ? 1500 : on) : 0; kick(); }
  function pulse() { pulseAt = performance.now(); kick(); }
  function listening() {
    var ids = ['#mic', '#aiMic'];
    for (var i = 0; i < ids.length; i++) { var e = document.querySelector(ids[i]); if (e && (e.classList.contains('on') || e.classList.contains('follow') || e.classList.contains('free'))) return true; }
    return false;
  }

  // ---------- loop ----------
  function busy(now) { return track.active(now) || now < thinkUntil || now - pulseAt < 900 || mode === 'listening'; }
  function visible(f) { return f.cv.offsetParent !== null && f.cv.width > 0 && !f.hidden; }
  function kick() { if (!raf && !document.hidden) { clearTimeout(timer); raf = requestAnimationFrame(frame); } }
  var frames = 0;
  function frame(now) {
    raf = 0; frames++;
    if (document.hidden) return;
    if (now - listenPoll > 250) { listenPoll = now; mode = listening() ? 'listening' : 'idle'; }
    var cm = calm(now), b = busy(now), minGap = cm ? 100 : b ? 0 : 80;
    var st = track.sample(now);
    var any = false, m = st.speaking ? 'speaking' : now < thinkUntil ? 'thinking' : mode;
    if (now - lastDraw >= minGap || m !== lastMode) {   // a state change always draws at once
      lastDraw = now; lastMode = m;
      for (var i = 0; i < faces.length; i++) if (visible(faces[i])) { any = true; draw(faces[i], now, st, m); }
    } else any = faces.some(visible);
    if (!any) { clearTimeout(timer); timer = setTimeout(kick, 1000); return; }   // nothing on screen: check again in 1 s
    clearTimeout(timer);
    if (cm) timer = setTimeout(kick, b ? 100 : 500);                   // "Remove animations" or eco mode: 10 fps while speaking, 2 fps idle
    else if (b) timer = setTimeout(function () { timer = 0; raf = requestAnimationFrame(frame); }, 28);   // speaking / listening / thinking: capped at ~30 fps (2.8; was 60)
    else timer = setTimeout(kick, 80);                                 // idle (blink, breathe): ~12 fps
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(); });

  // ---------- drawing helpers ----------
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function lg(c, x0, y0, x1, y1, stops) { var g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(function (s) { g.addColorStop(s[0], s[1]); }); return g; }
  function glowColor(m, t) {
    if (m === 'listening') return [52, 230, 160];
    if (m === 'thinking') return [255, 190, 70];
    return [80, 210, 255];
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function fit(f) {
    var dpr = Math.min(3, window.devicePixelRatio || 1), w = f.cv.clientWidth, h = f.cv.clientHeight;
    if (!w || !h) return false;
    if (f.cv.width !== Math.round(w * dpr) || f.cv.height !== Math.round(h * dpr)) { f.cv.width = Math.round(w * dpr); f.cv.height = Math.round(h * dpr); }
    f.ctx.setTransform(f.cv.width / 200, 0, 0, f.cv.height / 170, 0, 0);   // draw in a 200×170 design space
    return true;
  }
  function eyeOpen(now) {
    if (reduce.matches) return 1;
    if (now > blinkAt + blinkDur) { blinkAt = now + 2600 + Math.random() * 3800; if (Math.random() < 0.15) blinkAt = now + 260; }
    var t = now - blinkAt; return t < 0 || t > blinkDur ? 1 : Math.abs(t / blinkDur * 2 - 1);
  }
  function look(now, m) {
    if (reduce.matches) return 0;
    if (m === 'thinking') return Math.sin(now / 380) * 0.8;
    if (now > lookNext) { lookTarget = Math.random() < 0.6 ? 0 : (Math.random() * 2 - 1) * 0.7; lookNext = now + 1800 + Math.random() * 3000; }
    lookX += (lookTarget - lookX) * 0.12; return lookX;
  }

  function draw(f, now, st, m) {
    if (!fit(f)) return;
    var c = f.ctx, style = f.style || opts().faceStyle || 'classic';
    c.clearRect(0, 0, 200, 170);
    var bob = reduce.matches ? 0 : Math.sin(now / 1600 * Math.PI) * 1.6;
    var glow = glowColor(m, now), pul = Math.max(0, 1 - (now - pulseAt) / 900);
    var lis = m === 'listening' ? 0.75 + 0.25 * Math.sin(now / 260) : 1;
    var s = { now: now, open: st.open, shape: st.shape, m: m, eye: eyeOpen(now), look: look(now, m), glow: glow, pulse: pul, lis: lis };
    c.save(); c.translate(0, bob);
    layers(f, c, s, style);
    c.restore();
    f.cv.dataset.mode = m; f.cv.dataset.open = st.open.toFixed(2); f.cv.dataset.shape = st.shape;
  }

  // Static layers are rendered once per face size into an offscreen canvas; only eyes/mouth are drawn each frame.
  function layers(f, c, s, style) {
    f.cache = f.cache || {};
    var parts = style === 'visor' ? [['d', visorJaw], ['s', 'visor1', visorBase], ['d', visorEyes]]
      : style === 'crt' ? [['s', 'crt1', crtBase], ['d', crtScreen], ['s', 'crt2', crtGlass]]
      : [['s', 'classic1', classicBase], ['d', classicLive]];
    parts.forEach(function (p) { if (p[0] === 's') layerKeep(c, f, p[1], p[2]); else p[1](c, s); });
  }
  function layerKeep(c, f, key, fn) {   // like layer() but several static layers per style can coexist
    var k = key + ':' + f.cv.width + 'x' + f.cv.height, L = f.cache[k];
    if (!L) { L = document.createElement('canvas'); L.width = f.cv.width; L.height = f.cv.height; var x = L.getContext('2d'); x.setTransform(L.width / 200, 0, 0, L.height / 170, 0, 0); fn(x); f.cache[k] = L; f.renders = (f.renders || 0) + 1; }
    c.drawImage(L, 0, 0, 200, 170);
  }

  // ---------- Classic Bot: brushed-metal head, bolts, antenna, round glowing eyes, LED matrix mouth ----------
  var LED = { cols: 11, rows: 5, x: 58, w: 84 };
  function classicBase(c) {
    c.strokeStyle = '#8c97a8'; c.lineWidth = 3; c.beginPath(); c.moveTo(100, 30); c.lineTo(100, 12); c.stroke();
    [[22, 1], [178, -1]].forEach(function (e) { c.fillStyle = lg(c, e[0] - 8, 0, e[0] + 8, 0, [[0, '#5f6b7c'], [0.5, '#c9d1dd'], [1, '#56606f']]); rr(c, e[0] - 8, 72, 16, 40, 6); c.fill(); });
    c.fillStyle = lg(c, 0, 28, 0, 160, [[0, '#f1f4f9'], [0.45, '#b7c0cd'], [0.55, '#a3adbb'], [1, '#6d7888']]);
    rr(c, 28, 28, 144, 132, 30); c.fill();
    c.strokeStyle = 'rgba(40,50,65,.55)'; c.lineWidth = 2; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1.5; rr(c, 32, 32, 136, 124, 27); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.18)'; rr(c, 40, 36, 120, 18, 9); c.fill();
    [[42, 44], [158, 44], [42, 146], [158, 146]].forEach(function (b) { c.fillStyle = lg(c, b[0] - 3, b[1] - 3, b[0] + 3, b[1] + 3, [[0, '#eef2f7'], [1, '#6a7484']]); c.beginPath(); c.arc(b[0], b[1], 3.2, 0, 7); c.fill(); });
    [70, 130].forEach(function (x) { c.fillStyle = '#1a2130'; c.beginPath(); c.arc(x, 82, 19, 0, 7); c.fill(); c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 3; c.stroke(); });
    c.fillStyle = '#121824'; rr(c, 58, 116, 84, 30, 9); c.fill(); c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 2; c.stroke();
    var cw = LED.w / LED.cols; c.fillStyle = 'rgba(80,110,140,.16)';
    for (var i = 0; i < LED.cols; i++) for (var r = 0; r < LED.rows; r++) { c.beginPath(); c.arc(LED.x + cw * (i + 0.5), 119.5 + r * 5.6, 1.9, 0, 7); c.fill(); }
  }
  function classicLive(c, s) {
    var g = s.glow;
    c.fillStyle = rgba(g, 0.35 + 0.5 * s.lis); c.shadowColor = rgba(g, 0.9); c.shadowBlur = 10 + 14 * s.pulse;
    c.beginPath(); c.arc(100, 10, 5.5, 0, 7); c.fill(); c.shadowBlur = 0;
    var ex = s.look * 6;
    [70, 130].forEach(function (x) {
      c.save(); c.beginPath(); c.arc(x, 82, 17, 0, 7); c.clip();
      var oy = 82 - (s.m === 'thinking' ? 3 : 0), ry = 12 * s.eye * (s.m === 'thinking' ? 0.8 : 1);
      var rg = c.createRadialGradient(x + ex, oy, 1, x + ex, oy, 16); rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.25, rgba(g, 1)); rg.addColorStop(1, rgba(g, 0.05));
      c.fillStyle = rg; c.beginPath(); c.ellipse(x + ex, oy, 11 * s.lis + 2 * s.pulse, Math.max(1.2, ry * s.lis), 0, 0, 7); c.fill();
      c.restore();
      c.fillStyle = 'rgba(255,255,255,.5)'; c.beginPath(); c.arc(x - 7, 74, 3, 0, 7); c.fill();
    });
    // lit LEDs: one soft glow behind, then crisp dots (no per-dot blur)
    var cw = LED.w / LED.cols, lit = [];
    for (var i = 0; i < LED.cols; i++) { var h = colHeight(i, LED.cols, s); for (var r = 0; r < LED.rows; r++) if (Math.abs(r - 2) <= h) lit.push([LED.x + cw * (i + 0.5), 119.5 + r * 5.6]); }
    if (lit.length) {
      c.fillStyle = rgba(g, 0.10 + 0.12 * Math.min(1, lit.length / 25)); rr(c, 60, 117, 80, 26, 8); c.fill();
      c.fillStyle = rgba(g, 0.95); c.beginPath(); lit.forEach(function (p) { c.moveTo(p[0] + 2.1, p[1]); c.arc(p[0], p[1], 2.1, 0, 7); }); c.fill();
    }
  }
  /** LED rows lit per column (0 = centre line only … 2 = full) from mouth opening + viseme. */
  function colHeight(i, n, s) {
    var x = (i + 0.5) / n * 2 - 1, o = s.open;
    if (s.m === 'thinking' && o < 0.05) { var k = Math.floor(s.now / 160) % n; return i === k || i === (k + 1) % n ? 0.5 : -1; }
    var prof = s.shape === 'round' ? Math.max(0, 1 - Math.abs(x) * 1.9) : s.shape === 'wide' ? 1 - x * x * 0.5 : s.shape === 'teeth' ? 0.45 : 1 - x * x;
    var wave = s.m === 'speaking' && !reduce.matches ? 0.18 * Math.sin(s.now / 45 + i * 1.3) * o : 0;
    var h = o * 2.4 * prof + wave;
    return h < 0.35 ? (s.shape === 'round' && o > 0.1 && Math.abs(x) > 0.5 ? -1 : 0) : Math.min(2, h);
  }

  // ---------- Visor: gunmetal helmet, glass visor with glowing eye bar, hinged jaw with grille ----------
  function visorJaw(c, s) {
    var g = s.glow, jaw = s.open * 34;
    c.save(); c.translate(100, 114);
    if (jaw > 1.5) {   // glowing throat between the dome rim (~y 128) and the dropped jaw
      c.shadowColor = rgba(g, 1); c.shadowBlur = 10 * s.open; c.fillStyle = rgba(g, 0.35 + s.open * 0.55);
      rr(c, -34, 8, 68, Math.max(3, jaw + 4), 5); c.fill(); c.shadowBlur = 0;
    }
    c.fillStyle = lg(c, 0, jaw, 0, 30 + jaw, [[0, '#3a4252'], [1, '#1d222c']]);
    rr(c, -46, -6 + jaw, 92, 26, 12); c.fill(); c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = 'rgba(0,0,0,.45)'; for (var k = 0; k < 6; k++) { rr(c, -34 + k * 12, 4 + jaw, 6, 12, 3); c.fill(); }
    c.restore();
  }
  function visorBase(c) {
    c.fillStyle = lg(c, 0, 20, 0, 140, [[0, '#6f7a8c'], [0.35, '#454e5e'], [1, '#262c37']]);
    c.beginPath(); c.moveTo(30, 120); c.bezierCurveTo(24, 40, 60, 18, 100, 18); c.bezierCurveTo(140, 18, 176, 40, 170, 120); c.quadraticCurveTo(100, 132, 30, 120); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 2; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.10)'; c.beginPath(); c.ellipse(78, 38, 34, 10, -0.2, 0, 7); c.fill();
    [[38, 116], [162, 116]].forEach(function (b) { c.fillStyle = lg(c, b[0] - 5, b[1] - 5, b[0] + 5, b[1] + 5, [[0, '#cfd6e0'], [1, '#4a5363']]); c.beginPath(); c.arc(b[0], b[1], 5.5, 0, 7); c.fill(); c.fillStyle = '#2a303b'; c.fillRect(b[0] - 3, b[1] - 0.8, 6, 1.6); });
    c.fillStyle = lg(c, 0, 58, 0, 102, [[0, '#0a1622'], [1, '#05090f']]); rr(c, 40, 58, 120, 44, 22); c.fill();
  }
  function visorEyes(c, s) {
    var g = s.glow, ex = s.look * 16, eh = 9 * s.eye * s.lis;
    c.strokeStyle = rgba(g, 0.35 + 0.3 * s.pulse); c.lineWidth = 2; rr(c, 40, 58, 120, 44, 22); c.stroke();
    c.shadowColor = rgba(g, 1); c.shadowBlur = 12 + 12 * s.pulse; c.fillStyle = rgba(g, 0.95);
    c.beginPath();
    if (s.m === 'thinking') { var sx = 100 + Math.sin(s.now / 300) * 40; rr(c, sx - 14, 77, 28, 6, 3); }
    else { rr(c, 76 - 13 + ex, 80 - eh / 2, 26, Math.max(2, eh), Math.min(4.5, eh / 2)); c.fill(); rr(c, 124 - 13 + ex, 80 - eh / 2, 26, Math.max(2, eh), Math.min(4.5, eh / 2)); }
    c.fill(); c.shadowBlur = 0;
    c.fillStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.moveTo(52, 62); c.lineTo(96, 62); c.lineTo(84, 70); c.lineTo(48, 70); c.fill();
  }

  // ---------- Retro CRT: cream monitor, curved green screen, scanlines, pixel eyes, oscilloscope mouth ----------
  function crtBase(c) {
    c.fillStyle = '#b9ae95'; rr(c, 82, 150, 36, 14, 4); c.fill();
    c.fillStyle = lg(c, 0, 20, 0, 152, [[0, '#f2ead7'], [1, '#c8bd9f']]); rr(c, 22, 20, 156, 132, 16); c.fill();
    c.strokeStyle = 'rgba(80,70,50,.45)'; c.lineWidth = 2; c.stroke();
    [140, 148, 156].forEach(function (x) { c.fillStyle = 'rgba(90,80,60,.4)'; rr(c, x, 136, 5, 8, 2); c.fill(); });
    c.save(); rr(c, 34, 30, 132, 96, 18); c.clip();
    var sg = c.createRadialGradient(100, 78, 10, 100, 78, 90); sg.addColorStop(0, '#0f2a17'); sg.addColorStop(1, '#030a05'); c.fillStyle = sg; c.fillRect(34, 30, 132, 96);
    c.restore();
  }
  function crtScreen(c, s) {
    var g = s.m === 'listening' ? [90, 255, 150] : s.m === 'thinking' ? [255, 210, 90] : [120, 255, 140];
    c.fillStyle = s.pulse > 0 || s.m !== 'idle' ? rgba(g, 0.9) : '#7a9a6a'; c.beginPath(); c.arc(40, 140, 3, 0, 7); c.fill();
    c.save(); rr(c, 34, 30, 132, 96, 18); c.clip();
    var flick = reduce.matches ? 1 : 0.94 + 0.06 * Math.sin(s.now / 37);
    c.fillStyle = rgba(g, 0.95 * flick); c.shadowColor = rgba(g, 0.9); c.shadowBlur = 8 + 8 * s.pulse;
    var ex = Math.round(s.look * 6), eh = Math.max(2, Math.round(16 * s.eye * s.lis));
    [72, 128].forEach(function (x) { if (s.m === 'thinking') c.fillRect(x - 8 + ex, 58, 16, 4); else c.fillRect(x - 8 + ex, 64 - eh / 2, 16, eh); });
    c.lineWidth = 3; c.strokeStyle = rgba(g, 0.95 * flick); c.beginPath();
    for (var i = 0; i <= 40; i++) {
      var x = 58 + i * 2.1, t = i / 40, env = Math.sin(Math.PI * t);
      var amp = s.open * 13 * env * (s.shape === 'round' ? 0.7 : 1), fq = s.shape === 'wide' ? 0.55 : s.shape === 'teeth' ? 1.2 : 0.8;
      var y = 101 + (s.m === 'speaking' ? Math.sin(i * fq + s.now / (reduce.matches ? 1e9 : 40)) * amp : s.m === 'thinking' ? Math.sin(i * 0.5 + s.now / 120) * 2 : 0);
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.stroke(); c.shadowBlur = 0; c.restore();
  }
  function crtGlass(c) {
    c.save(); rr(c, 34, 30, 132, 96, 18); c.clip();
    c.fillStyle = 'rgba(0,0,0,.28)'; for (var y = 30; y < 126; y += 3) c.fillRect(34, y, 132, 1);
    c.fillStyle = 'rgba(255,255,255,.07)'; c.beginPath(); c.ellipse(80, 46, 50, 14, -0.15, 0, 7); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(60,50,35,.5)'; c.lineWidth = 3; rr(c, 34, 30, 132, 96, 18); c.stroke();
  }

  // ---------- mounting ----------
  function mount(cv, o) {
    o = o || {};
    var f = { cv: cv, ctx: cv.getContext('2d'), style: o.style || null, hidden: false, cache: {} };
    faces.push(f); cv.setAttribute('role', 'img'); label(cv); kick(); return f;
  }
  function label(cv) { var st = opts().faceStyle || 'classic'; cv.setAttribute('aria-label', 'Wonder Assistant robot face (' + (NAMES[st] || st) + ')'); }
  function applyPrefs() {
    var o = opts(), on = o.faceOn !== false;
    document.querySelectorAll('.faceWrap').forEach(function (w) { w.classList.toggle('hidden', !on); });
    faces.forEach(function (f) { label(f.cv); });
    kick();
  }

  // ---------- event wiring (main app and mini panel) ----------
  function hookPP() {
    if (!window.PP || PP.__face) return !!(window.PP);
    var prev = PP.cb; PP.__face = true;
    PP.cb = function (ev, data) {
      if (ev === 'voice') { var v = typeof data === 'string' ? JSON.parse(data) : data; onVoice(v.ev, v.d || {}); return; }
      if (ev === 'llm') { thinking(true); }
      if (ev === 'speech') { try { var d = typeof data === 'string' ? JSON.parse(data) : data; if (d.mode === 'wake' && d.type === 'final' && window.PilotParser && PilotParser.extractWake(d.text).woke) pulse(); if (d.type === 'ready') kick(); } catch (e) {} }
      return prev.apply(this, arguments);
    };
    return true;
  }
  if (!hookPP()) document.addEventListener('DOMContentLoaded', hookPP);
  function hookMini() {
    if (!window.MINI || MINI.__face) return;
    var prev = MINI.on; MINI.__face = true;
    MINI.on = function (ev, d) { if (ev === 'voice') { onVoice(d.ev, d.d || {}); return; } return prev.apply(this, arguments); };
  }
  hookMini(); setTimeout(hookMini, 0);

  window.PPFace = { mount: mount, onVoice: onVoice, thinking: thinking, pulse: pulse, applyPrefs: applyPrefs, STYLES: STYLES, NAMES: NAMES, track: track,
    state: function () { return { mode: lastMode || mode, faces: faces.length, raf: !!raf, open: track.open, shape: track.shape, renders: faces.reduce(function (a, f) { return a + (f.renders || 0); }, 0), frames: frames }; } };
  document.addEventListener('DOMContentLoaded', applyPrefs); setTimeout(applyPrefs, 0);
})();
