/* 2.5: "Make apps & websites" card + "My creations" list in the full app, and the glue between app.js / assistant.js
   and assets/creator.js (voice commands, on-device AI wording). The bubble / notification / background engine use mini.js. */
(function () {
  'use strict';
  var C = window.PPCreator, N = window.PilotNative;
  if (!C || !N || !N.crSave) return;
  var req = null, $ = function (id) { return document.getElementById(id); };
  function J(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function llmReady() { var m = N.llmState ? J(N.llmState(), null) : null; return !!(m && m.models && m.models.some(function (x) { return x.id === m.active && x.ready; })); }
  function env() {
    return { N: N, store: localStorage, ui: function () { setTimeout(render, 50); },
      llm: llmReady() && N.llmGenerate ? function (msgs, n, cb) { if (req) return false; req = { id: 'cr' + Date.now(), cb: cb, text: '' }; N.llmGenerate(req.id, JSON.stringify(msgs), n, 0.5); return true; } : null };
  }
  /** 'llm' events: returns true when the event belongs to a creator request. */
  function onLlm(d) {
    if (!req || !d || d.id !== req.id) return false;
    if (d.type === 'token') req.text += d.text || '';
    else if (d.type === 'done' || d.type === 'error') { var r = req; req = null; try { r.cb(d.type === 'done' ? (d.text || r.text) : null); } catch (e) {} setTimeout(render, 100); }
    return true;
  }
  function run(text, sayFn) { var s = C.run(text, env()); if (s == null) return false; sayFn(s); setTimeout(render, 80); return true; }
  function ctx() { var e = env(); return { current: C.current(e), list: C.list(e) }; }
  function wants(text) { return !!C.detect(text, ctx()); }
  function msg(t) { var m = $('crMsg'); if (m) m.textContent = t; }
  function ago(ms) { var s = Math.round((Date.now() - ms) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; }
  function render() {
    var box = $('crList'); if (!box) return;
    var L = C.list(env()); $('crCount').textContent = L.length ? L.length + ' made' : '';
    if (!L.length) { box.innerHTML = '<p class="muted small">Nothing yet. Your websites and apps will show up here.</p>'; return; }
    box.innerHTML = L.map(function (c) {
      return '<div class="crItem" data-id="' + esc(c.id) + '"><div class="crHead"><span class="crIcon" style="background:' + esc(c.color) + '">' + esc(c.icon || (c.kind === 'site' ? '🌐' : '📱')) + '</span><div><b>' + esc(c.name) + '</b><div class="muted tiny">' +
        (c.kind === 'site' ? 'Website · ' + c.pages + ' page' + (c.pages === 1 ? '' : 's') : 'App') + (c.installed ? ' · installed' : '') + ' · ' + ago(c.updated) + '</div></div></div>' +
        '<div class="crBtns"><button class="btn sm" data-a="open">Open</button><button class="btn sm ghost" data-a="edit">Change…</button><button class="btn sm ghost" data-a="share">Share</button><button class="btn sm ghost" data-a="save">Save</button>' +
        '<button class="btn sm ghost" data-a="install">' + (c.installed ? 'Update app' : c.kind === 'app' ? 'Install' : 'Install as app') + '</button><button class="btn sm ghost" data-a="delete">Delete</button></div>' +
        '<form class="crEdit hidden"><input placeholder="e.g. make the header blue, add a contact page"><button class="btn sm">Apply</button></form></div>';
    }).join('');
  }
  function act(id, a, item) {
    var e = env(), spec = J(N.crGet(id), null); if (!spec) { render(); return; }
    C.setCurrent(e, id);
    if (a === 'open') { N.crPreview(id); msg('Opened ' + spec.name + '. Say a change any time, e.g. “make the header blue”.'); }
    else if (a === 'edit') { var f = item.querySelector('.crEdit'); f.classList.toggle('hidden'); f.querySelector('input').focus(); }
    else if (a === 'share') { if (!N.crShare(id)) msg('Couldn\'t share it.'); }
    else if (a === 'save') { var x = J(N.crExport(id), {}); msg(x.ok ? 'Saved to ' + x.path + ' and ' + x.zip : 'Couldn\'t save: ' + (x.error || 'error')); }
    else if (a === 'install') { var y = J(N.crInstall(id), {}); msg(y.ok ? 'Opening Android\'s installer for ' + spec.name + ' (package ' + y.pkg + ').' : 'Couldn\'t build the app: ' + (y.error || 'error')); }
    else if (a === 'delete') { if (confirm('Delete ' + spec.name + '?' + (spec.installed ? ' (The installed app stays until you uninstall it.)' : ''))) { N.crDelete(id); C.setCurrent(e, null); msg('Deleted ' + spec.name + '.'); render(); } }
  }
  function init() {
    if (!$('crCard')) return;
    $('crLimits').textContent = C.limitsLine;
    function make(kind) { var d = $('crIn').value.trim(); if (!d) { msg('Describe it first, e.g. “a website for Sweet Rolls bakery with a gallery”.'); $('crIn').focus(); return; } msg('Building…'); setTimeout(function () { msg(C.create(env(), kind, d)); $('crIn').value = ''; render(); }, 30); }
    $('crSite').onclick = function () { make('site'); }; $('crApp').onclick = function () { make('app'); };
    $('crList').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-a]'); if (!b) return; var it = b.closest('.crItem'); act(it.getAttribute('data-id'), b.getAttribute('data-a'), it); });
    $('crList').addEventListener('submit', function (ev) { ev.preventDefault(); var f = ev.target, it = f.closest('.crItem'), v = f.querySelector('input').value.trim(); if (!v) return; var sp = J(N.crGet(it.getAttribute('data-id')), null); if (!sp) return; msg(C.edit(env(), sp, v)); render(); });
    render();
  }
  window.PPCreatorUI = { run: run, onLlm: onLlm, ctx: ctx, wants: wants, render: render };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
