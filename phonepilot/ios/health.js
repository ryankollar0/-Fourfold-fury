/* 1.7: theme (auto/dark/light), first-run checklist, Health check, Diagnostics (crash log + copy report). */
(function () {
  'use strict';
  var N = window.PilotNative || {}, $ = function (q) { return document.querySelector(q); };
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function opts() { return J(localStorage.getItem('pp_opts')) || {}; }
  function setOpt(k, v) { var o = opts(); o[k] = v; localStorage.setItem('pp_opts', JSON.stringify(o)); }
  function toast(t) { var e = $('#toast'); if (!e) return; e.textContent = t; e.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.add('hidden'); }, 2600); }

  // ---------- theme ----------
  function applyTheme() {
    var m = opts().theme || 'auto', ui = {};
    try { ui = (N.uiPrefs && J(N.uiPrefs())) || {}; } catch (e) {}
    var light = m === 'light' || (m === 'auto' && ui.systemDark === false);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    try { if (N.setThemeColors) N.setThemeColors(light); } catch (e) {}
    var sel = $('#optTheme'); if (sel) sel.value = m;
  }
  applyTheme(); window.PPApplyTheme = applyTheme;
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {}
  document.addEventListener('visibilitychange', function () { if (!document.hidden) applyTheme(); });

  // ---------- one-tap fixes ----------
  var FIX = {
    mic: function () { N.requestPerms && N.requestPerms('mic'); },
    bglisten: function () { window.PP && PP.showTab && PP.showTab('voice'); var e = $('#optBgListen'); if (e && !e.checked) e.click(); },
    listen_resume: function () { N.bgPause && N.bgPause(0); toast('Resuming background listening'); },
    update_check: function () { var b = $('#updCheck'); if (b) b.click(); },
    diag: function () { var d = $('#diagCard'); if (d) d.scrollIntoView({ behavior: 'smooth' }); },
    speech: function () { toast('Install or enable the Google app for speech recognition'); }
  };
  function fix(k) { if (FIX[k]) FIX[k](); else if (N.autoFix) N.autoFix(k); setTimeout(render, 1500); }

  // ---------- checklist + health ----------
  var CHECK = ['mic', 'notif', 'wake', 'a11y', 'overlay', 'battery'];
  var lastNet = null;
  function items() { try { return (N.healthCheck && J(N.healthCheck())) || []; } catch (e) { return []; } }
  function row(it) {
    var st = it.ok ? '<span class="hdot ok" aria-label="OK">✓</span>' : it.warn ? '<span class="hdot warn" aria-label="Optional">!</span>' : '<span class="hdot bad" aria-label="Needs attention">✕</span>';
    var btn = !it.ok && it.fix ? '<button class="btn sm" data-fix="' + esc(it.fix) + '" aria-label="Fix ' + esc(it.label) + '">Fix</button>' : '';
    return '<div class="hrow" role="listitem">' + st + '<div class="htx"><b>' + esc(it.label) + '</b><small>' + esc(it.detail) + '</small></div>' + btn + '</div>';
  }
  function render() {
    var all = items(); if (!all.length) return;
    var by = {}; all.forEach(function (i) { by[i.id] = i; });
    var ch = CHECK.map(function (k) { return by[k]; }).filter(Boolean), done = ch.filter(function (i) { return i.ok; }).length;
    var sc = $('#setupCheck');
    if (sc) {
      $('#setupProg').textContent = done + ' of ' + ch.length + ' set up';
      $('#setupBar').style.width = Math.round(done / ch.length * 100) + '%';
      $('#setupList').innerHTML = ch.map(row).join('');
      sc.classList.toggle('done', done === ch.length);
    }
    var hl = $('#healthList');
    if (hl && hl.dataset.ran) {
      if (lastNet && by.update) {
        if (!lastNet.ok) { by.update.ok = false; by.update.warn = false; by.update.detail = lastNet.detail; by.update.fix = 'update_check'; }
        else if (by.update.detail.indexOf(lastNet.detail) < 0) by.update.detail = lastNet.detail + ' ' + by.update.detail;
      }
      hl.innerHTML = all.map(row).join('');
      var bad = all.filter(function (i) { return !i.ok && !i.warn; }).length, warn = all.filter(function (i) { return i.warn; }).length;
      $('#healthSum').textContent = bad ? bad + ' problem' + (bad > 1 ? 's' : '') + ' found' + (warn ? ', ' + warn + ' optional' : '') : warn ? 'Working. ' + warn + ' optional improvement' + (warn > 1 ? 's' : '') : 'Everything works.';
    }
    var ds = null; try { ds = N.diagSummary && J(N.diagSummary()); } catch (e) {}
    if (ds && $('#diagSum')) $('#diagSum').textContent = ds.count ? ds.count + ' crash' + (ds.count > 1 ? 'es' : '') + ' recorded · last: ' + ds.last + ' (' + new Date(ds.lastAt).toLocaleString() + ')' + (ds.looping ? ' · After repeated crashes it stopped restarting itself; opening the app started it again.' : '') : 'No crashes recorded.' + (ds.events ? ' ' + ds.events + ' notes in the event log.' : '');
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-fix]'); if (b) { e.preventDefault(); fix(b.dataset.fix); } });
  function runHealth() {
    var hl = $('#healthList'); hl.dataset.ran = '1'; $('#healthSum').textContent = 'Checking…'; lastNet = null;
    setTimeout(render, 50); if (N.healthNet) N.healthNet();
  }
  var prev = window.PP && window.PP.cb;
  if (window.PP) window.PP.cb = function (ev, data) { if (ev === 'health_net') { lastNet = J(data); render(); return; } if (prev) prev(ev, data); };
  function wire() {
    if ($('#healthRun')) $('#healthRun').onclick = runHealth;
    if ($('#diagCopy')) $('#diagCopy').onclick = function () { var r = N.diagReport ? N.diagReport() : ''; toast(N.copyText && N.copyText(r) ? 'Report copied. Paste it wherever you want to share it.' : 'Couldn\'t copy'); };
    if ($('#diagView')) $('#diagView').onclick = function () { var p = $('#diagLog'); p.classList.toggle('hidden'); if (!p.classList.contains('hidden')) p.textContent = N.diagReport ? N.diagReport() : ''; this.textContent = p.classList.contains('hidden') ? 'View log' : 'Hide log'; };
    if ($('#diagClear')) $('#diagClear').onclick = function () { if (N.diagClear) N.diagClear(); $('#diagLog').classList.add('hidden'); render(); toast('Diagnostics cleared'); };
    if ($('#optTheme')) $('#optTheme').onchange = function () { setOpt('theme', this.value); applyTheme(); };
  }
  wire();
  setTimeout(render, 700);
  setInterval(function () { if (!document.hidden && $('#tab-setup') && $('#tab-setup').classList.contains('active')) render(); }, 5000);
  window.PPHealth = { render: render, run: runHealth, applyTheme: applyTheme, fix: fix };
})();
