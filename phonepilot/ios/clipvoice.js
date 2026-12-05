/* 2.2: make a custom voice from a video or audio clip (full app, Voice tab). The phone decodes the clip, finds the speech, cleans it,
   measures the speaker and tunes a voice to it (ClipStudio.java). Honest about the result: a voice-matched preset, not a clone. */
(function (root) {
  'use strict';
  var N = root.PilotNative || {}, $ = function (q) { return document.querySelector(q); };
  function J(x) { try { return typeof x === 'string' ? JSON.parse(x) : x; } catch (e) { return null; } }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(t) { if (root.PP && PP.toast) PP.toast(t); }
  function fmt(ms) { var s = Math.round(ms / 100) / 10; return s >= 60 ? Math.floor(s / 60) + ':' + ('0' + Math.round(s % 60)).slice(-2) : s.toFixed(1) + ' s'; }
  var info = null, sel = null, auto = true, drag = null, last = null;

  function show(el, on) { if (el) el.classList.toggle('hidden', !on); }
  function open(pick) {
    if (root.PP && PP.showTab) PP.showTab('voice');
    show($('#clipEd'), true); fillBases();
    setTimeout(function () { var e = $('#clipEd'); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
    if (pick && N.clipPick) setTimeout(function () { N.clipPick(); }, 350);
  }
  function fillBases() {
    var b = $('#clipBase'); if (!b || b.__f) return; b.__f = true;
    var h = '<option value="auto">Best match (I try a few)</option><option value="">Phone default</option>';
    try { var vl = J(N.voiceList ? N.voiceList() : '{}') || {}; (vl.neural || []).forEach(function (m) { h += '<option value="neural:' + esc(m.id) + '">' + esc(m.name || m.id) + ' (neural)</option>'; });
      (vl.voices || []).filter(function (v) { return v.installed && !v.network; }).slice(0, 40).forEach(function (v) { h += '<option value="' + esc(v.name) + '">' + esc(v.name) + ' (' + esc(v.locale) + ')</option>'; }); } catch (e) {}
    b.innerHTML = h;
  }
  function ranges() { if (auto || !sel) return info ? info.auto : []; return [[Math.round(sel[0]), Math.round(sel[1])]]; }
  function selMs() { var r = ranges() || [], t = 0; r.forEach(function (x) { t += x[1] - x[0]; }); return t; }
  function draw() {
    var c = $('#clipWave'); if (!c || !info) return; var g = c.getContext('2d'), W = c.width, H = c.height, pk = info.peaks || [], ms = info.ms || 1;
    g.clearRect(0, 0, W, H);
    var dark = matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
    (info.speech || []).forEach(function (r) { g.fillStyle = dark ? 'rgba(120,200,255,.10)' : 'rgba(40,120,220,.08)'; g.fillRect(r[0] / ms * W, 0, (r[1] - r[0]) / ms * W, H); });
    (ranges() || []).forEach(function (r) { g.fillStyle = dark ? 'rgba(120,220,160,.30)' : 'rgba(30,160,90,.22)'; g.fillRect(r[0] / ms * W, 0, (r[1] - r[0]) / ms * W, H); });
    g.fillStyle = dark ? '#cfe3ff' : '#2a4a7a'; var bw = W / Math.max(1, pk.length);
    for (var i = 0; i < pk.length; i++) { var h = Math.max(1, pk[i] * (H - 8)); g.fillRect(i * bw, (H - h) / 2, Math.max(1, bw - 1), h); }
    $('#clipSel').textContent = (auto ? 'Auto-picked ' : 'Selected ') + fmt(selMs()) + ' of speech' + (auto ? ' (' + (info.auto || []).length + ' parts, green)' : '') + '. Blue = all speech found. Drag across the waveform to choose a part yourself.';
  }
  function onLoad(d) {
    var m = $('#clipMsg');
    if (d.busy) { m.textContent = 'Reading the clip…'; return; }
    if (d.cancelled) { m.textContent = ''; return; }
    if (!d.ok) { m.textContent = d.error || 'Couldn\'t read that clip.'; return; }
    info = d; sel = null; auto = true; syncAuto();
    $('#clipFile').textContent = d.name + ' · ' + fmt(d.ms) + (d.video ? ' · video' : '') + ' · ' + (d.mime || '').replace('audio/', '');
    if (!$('#clipName').value) $('#clipName').value = ('Voice from ' + d.name.replace(/\.[a-z0-9]{2,4}$/i, '')).slice(0, 40);
    show($('#clipBody'), true); show($('#clipResult'), false);
    m.textContent = 'Found ' + fmt(d.speechMs) + ' of speech in ' + (d.speech || []).length + ' parts (decoded in ' + d.decodeMs + ' ms).' + (d.warn ? ' ' + d.warn : '');
    draw();
  }
  function onBuild(d) {
    var m = $('#clipMsg');
    if (d.busy) { m.textContent = d.msg + ' ' + (d.pct || 0) + '%'; return; }
    $('#clipBuild').disabled = false;
    if (!d.ok) { m.textContent = d.error || 'Couldn\'t build the voice.'; return; }
    last = d; m.textContent = '';
    var v = d.voice, c = d.clip || {}, r = d.result || {};
    var row = function (k, a, b) { return '<tr><td>' + k + '</td><td>' + a + '</td><td>' + b + '</td></tr>'; };
    var ok50 = d.reached !== false, q = d.quality || {};
    $('#clipResult').innerHTML = '<div class="vsub">“' + esc(v.name) + '” ' + (ok50 ? 'is ready' + (d.used ? ' and in use' : '') : d.unreliable ? 'is saved, but I couldn\'t measure the clip reliably' : 'is saved, but under 50%') + '</div>' + meter(d) +
      (ok50 ? '' : '<p class="small" id="clipAdvice" style="color:#b45309">⚠ ' + esc(d.advice || '') + '</p>' +
        '<div class="row2" style="justify-content:flex-start;flex-wrap:wrap"><button class="btn sm" id="clipRetry">Try again (longer search)</button><button class="btn sm" id="clipBetter">Auto-pick a better part</button></div>') +
      '<table class="small" style="width:100%;border-collapse:collapse"><tr><th align="left"></th><th align="left">Clip</th><th align="left">New voice</th></tr>' +
      row('Pitch', Math.round(c.f0) + ' Hz', Math.round(r.f0) + ' Hz') + row('Speed', c.syl + ' syl/s', r.syl + ' syl/s') + row('Voice size (F1/F2)', c.f1 + ' / ' + c.f2 + ' Hz', r.f1 + ' / ' + r.f2 + ' Hz') + row('Brightness', c.tilt + ' dB', r.tilt + ' dB') + '</table>' +
      '<p class="muted small">' + esc(d.explain) + (q.hard ? ' Clip check: ' + esc(q.reason) + '.' : '') + '</p>' +
      '<div class="row2" style="justify-content:flex-start;flex-wrap:wrap"><button class="btn sm ghost" data-cp="">▶ Clip</button><button class="btn sm ghost" data-cp="before">▶ Before</button><button class="btn sm ghost" data-cp="after">▶ After</button>' + useBtn(d) + '</div>';
    show($('#clipResult'), true);
    if (root.PPVoicesUI) PPVoicesUI.refresh();
    // 2.4: bring the meter's top (title + score) into view below the app header, not the end of the card
    setTimeout(function () { var e = $('#clipResult'); e.style.scrollMarginTop = '120px'; e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
  }
  /** 2.4: the voice currently in use (custom voice id), or ''. */
  function currentCv() { try { return (JSON.parse(N.voiceGet ? N.voiceGet() : '{}') || {}).cv || ''; } catch (e) { return ''; } }
  /** 2.4: no "Use this voice" when it's already the voice in use; a quiet "In use" badge instead. */
  function useBtn(d) {
    var ok50 = d.reached !== false, id = d.voice && d.voice.id;
    if (id && currentCv() === id) return '<span class="badge ok" id="clipInUse" style="align-self:center;margin-left:6px">✓ In use</span>';
    return '<button class="btn sm" id="clipUse">' + (ok50 ? 'Use this voice' : 'Use it anyway') + '</button>';
  }
  function refreshUse() { var b = $('#clipUse') || $('#clipInUse'); if (b && last) b.outerHTML = useBtn(last); }
  /** 2.3: the match score with the 50% line; the score is the lower of the tuned and the held-out sentence. */
  function meter(d) {
    var a = Math.max(0, Math.min(100, +d.after || 0)), b = Math.max(0, Math.min(100, +d.before || 0)), ok = d.reached !== false;
    return '<div class="clipMeter" id="clipMeter" data-after="' + a + '" style="margin:8px 0"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:1.25em">Match ' + a + '%</b><span class="small">' + (ok ? '✓ 50% or more' : (d.unreliable ? '⚠ not counted: unclear clip' : '⚠ under 50%')) + ' · was ' + b + '%</span></div>' +
      '<div style="position:relative;height:12px;border-radius:6px;background:rgba(127,127,127,.25);margin-top:4px;overflow:hidden"><i style="position:absolute;left:0;top:0;bottom:0;width:' + a + '%;background:' + (ok ? '#16a34a' : '#d97706') + '"></i><i style="position:absolute;left:' + b + '%;top:0;bottom:0;width:2px;background:rgba(0,0,0,.45)"></i><i style="position:absolute;left:50%;top:-2px;bottom:-2px;width:2px;background:#555"></i></div>' +
      '<div class="small muted">Tuned sentence ' + (d.tuned != null ? d.tuned : a) + '% · new sentence ' + (d.heldOut != null ? d.heldOut : a) + '% (I show the lower) · base: ' + esc(d.baseLabel || d.base || 'phone voice') + '</div></div>';
  }
  function again(extra) {
    if (!last) return; var req = { name: (last.voice && last.voice.name || '').replace(/ \(\d+\)$/, ''), ranges: ranges(), clean: +$('#clipClean').value, base: 'auto', greeting: $('#clipGreet').checked, consent: true, replace: last.voice && last.voice.id };
    for (var k in extra) req[k] = extra[k]; if (req.better) delete req.ranges;
    $('#clipMsg').textContent = extra.better ? 'Looking for a cleaner part…' : 'Searching longer…'; N.clipBuild && N.clipBuild(JSON.stringify(req));
  }
  function syncAuto() { var b = $('#clipAuto'); if (!b) return; b.setAttribute('aria-pressed', String(auto)); b.textContent = (auto ? '✓ ' : '') + 'Auto-pick the speech'; }
  function wire() {
    var ed = $('#clipEd'); if (!ed || ed.__w) return; ed.__w = true;
    ed.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.id === 'clipPick') N.clipPick && N.clipPick();
      else if (t.id === 'clipAuto') { auto = !auto; if (!auto && !sel && info && info.auto && info.auto.length) sel = [info.auto[0][0], info.auto[info.auto.length - 1][1]]; syncAuto(); draw(); }
      else if (t.id === 'clipPlayOrig') N.clipPreview && N.clipPreview('orig', JSON.stringify(ranges()), +$('#clipClean').value);
      else if (t.id === 'clipPlayClean') N.clipPreview && N.clipPreview('clean', JSON.stringify(ranges()), +$('#clipClean').value);
      else if (t.id === 'clipCancel') { show(ed, false); }
      else if (t.id === 'clipBuild') {
        if (!$('#clipConsent').checked) { $('#clipMsg').textContent = 'Please confirm it’s your voice, or that the speaker said it’s okay.'; $('#clipConsent').focus(); return; }
        if (selMs() < 2000) { $('#clipMsg').textContent = 'Pick at least 2 seconds of speech.'; return; }
        t.disabled = true; $('#clipMsg').textContent = 'Starting…';
        N.clipBuild && N.clipBuild(JSON.stringify({ name: $('#clipName').value.trim(), ranges: ranges(), clean: +$('#clipClean').value, base: $('#clipBase').value, greeting: $('#clipGreet').checked, consent: true }));
      }
      else if (t.dataset.cp != null && last) N.clipPlay && N.clipPlay(last.voice.id, t.dataset.cp);
      else if (t.id === 'clipRetry' && last) again({ retry: true });
      else if (t.id === 'clipBetter' && last) again({ better: true, retry: true });
      else if (t.id === 'clipUse' && last) { if (root.PPVoicesUI) PPVoicesUI.useVoice(last.voice.id, true); toast('Now using ' + last.voice.name); setTimeout(refreshUse, 300); }
    });
    $('#clipClean').oninput = function () { $('#clipCleanV').textContent = Math.round(this.value * 100) + '%'; };
    var c = $('#clipWave'), at = function (e) { var r = c.getBoundingClientRect(); return Math.max(0, Math.min(1, ((e.touches ? e.touches[0].clientX : e.clientX) - r.left) / r.width)) * (info ? info.ms : 0); };
    var down = function (e) { if (!info) return; drag = at(e); sel = [drag, drag]; auto = false; syncAuto(); e.preventDefault(); };
    var move = function (e) { if (drag == null) return; var x = at(e); sel = [Math.min(drag, x), Math.max(drag, x)]; draw(); e.preventDefault(); };
    var up = function () { if (drag == null) return; drag = null; if (sel && sel[1] - sel[0] < 300) { auto = true; sel = null; syncAuto(); } draw(); };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointerleave', up);
  }
  function hook() {
    if (!root.PP || PP.__clip) return; PP.__clip = true; var prev = PP.cb;
    PP.cb = function (ev, data) {
      if (ev === 'clip_load') { wire(); onLoad(J(data) || {}); return; }
      if (ev === 'clip_build') { onBuild(J(data) || {}); return; }
      return prev.apply(this, arguments);
    };
  }
  function init() { hook(); wire(); }
  root.PPClip = { open: function (pick) { wire(); open(pick); }, refreshUse: function () { refreshUse(); }, state: function () { return JSON.stringify({ info: info ? { ms: info.ms, speechMs: info.speechMs, auto: info.auto, mime: info.mime, video: info.video } : null, last: last }); }, init: init };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(this);
