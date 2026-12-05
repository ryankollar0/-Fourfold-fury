/* 2.6: the "Email cleanup" card in the full app (account setup, daily check, opt-in auto-delete junk, learned senders) and
   the glue between app.js / assistant.js and assets/mailsort.js. The bubble / notification / background use mini.js. */
(function () {
  'use strict';
  var M = window.PPMail, N = window.PilotNative;
  if (!M || !N || !N.mailConfig) return;
  var $ = function (id) { return document.getElementById(id); }, req = null, lastSay = null;
  function J(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function llmReady() { var m = N.llmState ? J(N.llmState(), null) : null; return !!(m && m.models && m.models.some(function (x) { return x.id === m.active && x.ready; })); }
  function env(sayFn) {
    return { N: N, say: function (t) { msg(t); (sayFn || lastSay || function () {})(t); setTimeout(render, 50); }, openSetup: focus,
      llm: llmReady() && N.llmGenerate ? function (msgs, n, cb) { if (req) return false; req = { id: 'ml' + Date.now(), cb: cb, text: '' }; N.llmGenerate(req.id, JSON.stringify(msgs), n, 0.2); return true; } : null };
  }
  function onLlm(d) {
    if (!req || !d || d.id !== req.id) return false;
    if (d.type === 'token') req.text += d.text || '';
    else if (d.type === 'done' || d.type === 'error') { var r = req; req = null; try { r.cb(d.type === 'done' ? (d.text || r.text) : null); } catch (e) {} }
    return true;
  }
  function run(text, sayFn) { lastSay = sayFn; var s = M.run(text, env(sayFn)); if (s == null) return false; sayFn(s); setTimeout(render, 80); return true; }
  function wants(text) { return M.wants(text, N); }
  function onEvent(d) { var mine = M.onEvent(d, env()); if (!mine && d && d.type === 'test') { msg(d.ok ? 'Connected to ' + d.account + ': your inbox has ' + d.exists + ' emails' + (d.trash ? ' (Trash folder: ' + d.trash + ')' : '') + '. Say “Hey Pilot, clean my email” or tap Check.' : 'Couldn\'t connect: ' + d.error); } setTimeout(render, 60); }
  function msg(t) { var m = $('mlMsg'); if (m) m.textContent = t; }
  function focus() { var c = $('mlCard'); if (!c) return; render(); if (window.PP && PP.showTab) PP.showTab('assistant'); setTimeout(function () { c.scrollIntoView({ behavior: 'smooth' }); if (!J(N.mailConfig(), {}).ready) $('mlEmail').focus(); }, 300); }
  var HELP = {
    gmail: 'Gmail: turn on 2-Step Verification, then create an app password at myaccount.google.com/apppasswords and paste the 16 letters here. Wonder Assistant talks to Gmail over IMAP (encrypted). Signing in with Google directly would need a Google-approved server, which Wonder Assistant doesn\'t have.',
    outlook: 'Outlook / Hotmail: Microsoft is phasing out app passwords for personal accounts, so this may be refused; work accounts depend on your admin allowing IMAP.',
    yahoo: 'Yahoo: Account security → Generate app password.', icloud: 'iCloud: appleid.apple.com → Sign-In and Security → App-Specific Passwords.', aol: 'AOL: Account security → Generate app password.',
    custom: 'Any IMAP mailbox: your provider\'s IMAP server and port (usually 993 with SSL/TLS).'
  };
  function render() {
    if (!$('mlCard')) return;
    var c = J(N.mailConfig(), {}), rules = J(N.mailRules(), {}), rv = M.review(N);
    $('mlState').textContent = c.ready ? c.email : 'not connected';
    $('mlOn').classList.toggle('hidden', !c.ready); $('mlForget').classList.toggle('hidden', !c.ready);
    if (!c.ready) { $('mlPw').placeholder = 'App password (not your normal password)'; if (/^Last check/.test($('mlMsg').textContent)) msg(''); }
    if (c.ready && !$('mlEmail').value) { $('mlEmail').value = c.email; $('mlProv').value = c.provider || 'gmail'; $('mlPw').placeholder = 'App password saved (encrypted on this phone)'; }
    $('mlCustom').classList.toggle('hidden', $('mlProv').value !== 'custom'); $('mlHelp').textContent = HELP[$('mlProv').value] || '';
    $('mlDaily').checked = !!c.schedule; $('mlAuto').checked = !!c.autoJunk;
    var cats = c.autoCats || ['spam', 'rule'];
    [].forEach.call($('mlAutoCats').querySelectorAll('input'), function (b) { b.checked = cats.indexOf(b.value) >= 0; b.disabled = !c.autoJunk; });
    var h = '';
    (rules.keep || []).forEach(function (r) { h += '<div class="mlRule"><span>Always keep: <b>' + esc(r) + '</b></span><button class="btn sm ghost" data-rm="keep" data-r="' + esc(r) + '">Remove</button></div>'; });
    (rules.delete || []).forEach(function (r) { h += '<div class="mlRule"><span>Always suggest Trash: <b>' + esc(r) + '</b></span><button class="btn sm ghost" data-rm="delete" data-r="' + esc(r) + '">Remove</button></div>'; });
    $('mlRules').innerHTML = h || '<span class="muted">None yet. Say “always keep email from Mom” or “always delete email from Groupon”.</span>';
    if (rv && c.ready && !$('mlMsg').textContent) { var k = M.counts(rv); msg('Last check: ' + rv.scanned + ' emails, ' + (rv.done ? 'done' : k.del + ' ticked for Trash, waiting for your OK') + '.'); }
  }
  function saveCats() { var cats = []; [].forEach.call($('mlAutoCats').querySelectorAll('input'), function (b) { if (b.checked) cats.push(b.value); }); if (cats.indexOf('spam') >= 0) cats.push('rule'); N.mailAutoSet($('mlAuto').checked, JSON.stringify(cats)); render(); }
  function init() {
    if (!$('mlCard')) return;
    $('mlProv').onchange = render;
    $('mlSave').onclick = function () {
      var r = J(N.mailSave(JSON.stringify({ provider: $('mlProv').value, email: $('mlEmail').value.trim(), password: $('mlPw').value, host: $('mlHost').value.trim(), port: +$('mlPort').value || 993, security: $('mlSec').value })), {});
      if (!r.ok) { msg(r.error || 'Couldn\'t save.'); return; }
      $('mlPw').value = ''; msg('Saved. Testing the connection…'); N.mailTest('mt' + Date.now()); render();
    };
    $('mlForget').onclick = function () { if (confirm('Remove the email account and its password from this phone?')) { N.mailForget(); $('mlEmail').value = ''; msg('Removed.'); render(); } };
    $('mlScan').onclick = function () { run('clean my email', function (t) { msg(t); }); };
    $('mlReview').onclick = function () { N.mailOpenReview(); };
    $('mlDaily').onchange = function () { N.mailSchedule($('mlDaily').checked, 9); msg($('mlDaily').checked ? 'I\'ll check about once a day and notify you. Nothing is deleted without your OK (except auto-delete junk, if you turn it on).' : 'Daily check off.'); };
    $('mlAuto').onchange = saveCats; $('mlAutoCats').addEventListener('change', saveCats);
    $('mlRules').addEventListener('click', function (e) { var k = e.target.getAttribute('data-rm'); if (!k) return; var rules = J(N.mailRules(), {}); rules[k] = (rules[k] || []).filter(function (x) { return x !== e.target.getAttribute('data-r'); }); N.mailRulesSet(JSON.stringify(rules)); render(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });   // settings may change by voice in the bubble / background
    render();
  }
  window.PPMailUI = { run: run, wants: wants, onEvent: onEvent, onLlm: onLlm, focus: focus, render: render };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
