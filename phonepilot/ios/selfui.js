/* 1.9 self-awareness in the app: answers "how are you / what went wrong / are you alive…", keeps the command journal,
   reflects on repeated mistakes, runs self-checks (on open, every 10 min while visible, plus the native watchdog),
   and draws the About me card (Setup tab) with its own robot face. Settings live natively (pp_self). */
(function () {
  'use strict';
  var C = window.PPSelfCore, N = window.PilotNative || {}, $ = function (q) { return document.querySelector(q); };
  if (!C) return;
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(t) { var e = $('#toast'); if (!e) return; e.textContent = t; e.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.add('hidden'); }, 2600); }
  var journal = C.createJournal(localStorage);
  var fixFns = {}, lastModel = null, lastModelAt = 0, reflectAsked = {}, speakingNow = false, face = null;

  function model(fresh) { if (fresh || !lastModel || Date.now() - lastModelAt > 3000) { lastModel = (N.selfModel && J(N.selfModel())) || {}; lastModelAt = Date.now(); } return lastModel; }
  function style() { var m = model(); return (m.monitor && m.monitor.style) || 'friendly'; }
  function ctx() {
    var c = (window.PP && PP.selfCtx && PP.selfCtx()) || {};
    c.stats = journal.stats(7); c.lastFailure = journal.lastFailure(30 * 60000); c.lastEntry = journal.last(); c.speaking = speakingNow;
    try { c.face = (JSON.parse(localStorage.getItem('pp_opts') || '{}') || {}).faceStyle || 'classic'; } catch (e) {}
    try { var ns = N.neuralState && J(N.neuralState()); (ns && ns.downloading || []).forEach(function (id) { (c.downloads = c.downloads || []).push('the voice ' + id.replace(/^pp-[a-z]{2}_[a-z]{2}-/, '').replace(/-.*/, '')); }); } catch (e) {}
    return c;
  }

  // ---------- fixes ----------
  function fix(p) {
    var k = p && (p.fix || p.id); if (!k) return;
    if (k === 'restart_service' || k === 'neural_retry' || k === 'kws_retry' || k === 'diag' && /crash/.test(p.id || '')) { if (N.selfRepair && N.selfRepair(p.id || k)) toast('Fixed: ' + (k === 'neural_retry' ? 'neural voices are back on' : k === 'restart_service' ? 'restarted my background service' : 'crash counter cleared')); if (k === 'diag' && window.PPHealth) PPHealth.fix('diag'); setTimeout(function () { model(true); render(); }, 1200); return; }
    if (k === 'update') k = 'update_check';
    if (k === 'a11y' && window.PPNav && PPNav.fix) { PPNav.fix(true); return; }
    if (k === 'ai') { if (window.PP) PP.showTab('assistant'); return; }
    if (k === 'microute') { if (window.PP) PP.showTab('voice'); var b = $('#btCard') || $('#noiseCard'); if (b) b.scrollIntoView({ behavior: 'smooth' }); return; }
    if (window.PPHealth && PPHealth.fix) { if (/^(mic|bglisten|listen_resume|update_check|diag|speech)$/.test(k)) { if (/^(update_check|diag)$/.test(k) && window.PP) PP.showTab('setup'); PPHealth.fix(k); } else PPHealth.fix(k); }
    else if (N.autoFix) N.autoFix(k);
    setTimeout(function () { model(true); render(); }, 1500);
  }
  function fixAction(p) { return p ? { label: p.fix === 'restart_service' ? 'Restart it' : 'Fix it', run: function () { fix(p); } } : null; }

  // ---------- commands ----------
  function run(r, say) {
    var op = r.op;
    if (op === 'about') { open(); say(C.pick(style(), 'Here\'s my About me page: my state, health, what I\'ve learned and my mistakes.', 'Here\'s everything I know about myself: state, health, what I\'ve learned and the mistakes I\'ve fixed.', 'Displaying self-model.')); return; }
    if (op === 'notices') { if (N.selfPrefs) N.selfPrefs(JSON.stringify({ muted: !r.on })); model(true); render(); say(r.on ? C.pick(style(), 'Okay, I\'ll tell you when something breaks.', 'Okay! I\'ll speak up when something of mine breaks.', 'Fault notices: enabled.') : C.pick(style(), 'Okay, I won\'t tell you about problems. Ask “what\'s missing” any time.', 'Okay, I\'ll keep quiet about problems. You can still ask me “what\'s missing” any time.', 'Fault notices: muted.')); return; }
    if (op === 'whyopen') { say(N.whyOpened ? N.whyOpened() : 'I only open when you ask me to.'); return; }   // 2.0
    if (op === 'answerbg') { if (N.setAnswerBg) N.setAnswerBg(!!r.on); var ab = $('#optAnswerBg'); if (ab) ab.checked = !!r.on; say(r.on ? C.pick(style(), 'Okay. When you talk to me from another app, I\'ll answer right there and keep you in it.', 'Okay! From now on I\'ll answer right where you are, no app switching.', 'Background answers: enabled.') : C.pick(style(), 'Okay. I\'ll open Wonder Assistant when I answer.', 'Okay! I\'ll pop open Wonder Assistant when I answer you.', 'Background answers: disabled.')); return; }
    if (op === 'musicmode') { if (N.setMusicMode) N.setMusicMode(r.mode); var sel = $('#optMusicMode'); if (sel) sel.value = r.mode; model(true); render();
      say({ keep: C.pick(style(), 'Okay, I\'ll keep your music playing at full volume while I listen.', 'Okay! I\'ll leave your music playing at full volume while you talk to me.', 'Music while listening: keep playing.'), duck: C.pick(style(), 'Okay, I won\'t pause your music. I\'ll just lower it while you give a command, then turn it back up.', 'Okay! I won\'t pause your music. I\'ll just turn it down while you talk to me and put it right back after.', 'Music while listening: lower, then restore.'), pause: C.pick(style(), 'Okay, I\'ll pause your music while you give a command, then start it again.', 'Okay! I\'ll pause your music while we talk and start it again right after.', 'Music while listening: pause, then resume.') }[r.mode]); return; }
    if (op === 'style') { if (N.selfPrefs) N.selfPrefs(JSON.stringify({ style: r.style })); model(true); render(); say(C.pick(r.style, 'Okay. I\'ll talk about myself plainly.', 'Okay! I\'ll keep it friendly when I talk about myself.', 'Acknowledged. Self-report mode: robot.')); return; }
    if (op === 'status') { if (N.selfCheck) { var t = J(N.selfCheck()) || {}; (t.repaired || []).forEach(function (p) { journal.fixedMistake('Repaired: ' + p.say); }); } model(true); }
    var a = C.answer(op, model(), ctx(), style());
    var act = a.fix ? fixAction(a.fix) : a.fixLabel && fixFns[a.fixLabel] ? { label: a.fixLabel, run: fixFns[a.fixLabel] } : null;
    if (op === 'capabilities' && !act) act = { label: 'Show examples', run: function () { if (window.PP) PP.run('help'); } };
    if (op === 'why' && !act && a.text && /teach me/.test(a.text)) act = { label: 'Teach me', run: function () { if (window.PP) PP.run('teach you a new command'); } };
    say(a.text, null, act);
    render();
  }

  // ---------- journal hooks (called by app.js) ----------
  function noteCommand(text, intent, src) { journal.note(text, intent, src); }
  function onReply(text, action) {
    var e = journal.last(); if (!e || !e.ok || Date.now() - e.t > 6000) return;
    var isFix = !!(action && action.label && /turn on|fix|allow|grant|open setup|settings|permission/i.test(action.label));
    if (C.looksLikeFailure(text, isFix)) { if (action && action.label) fixFns[action.label] = action.run; journal.failed(text, action && action.label); setTimeout(maybeReflect, 2500); }
  }
  function corrected(heard, meant) { journal.corrected(heard, meant); setTimeout(maybeReflect, 3000); }
  function recentFailure(ms) { return journal.lastFailure(ms); }

  /** Say out loud when it keeps making the same mistake (once per pattern; then the user decides). */
  function maybeReflect() {
    if (!window.PP || !PP.selfAsk || (PP.busy && PP.busy())) return;
    var r = journal.reflect().filter(function (x) { return !reflectAsked[x.key] && !(x.kind === 'unknown' && window.PP && PP.teachesUnknowns && PP.teachesUnknowns()); })[0]; if (!r) return;
    reflectAsked[r.key] = 1;
    if (r.offer === 'learn') {
      PP.selfAsk(r.say, function () {
        journal.decide(r.key, 'yes');
        PP.selfAskOpen('What should “' + r.text + '” do? Say the command, like “flashlight on”.', function (ans) {
          PP.run('when I say ' + r.text + ' do ' + ans); journal.decide(r.key + ':learned', Date.now()); journal.fixedMistake('Learned what “' + r.text + '” means'); render();
        });
      }, function () { journal.decide(r.key, 'no'); });
    } else if (r.offer === 'fix') {
      PP.selfAsk(r.say, function () { journal.decide(r.key, 'yes'); if (fixFns[r.fix]) fixFns[r.fix](); else { open(); } }, function () { journal.decide(r.key, 'no'); });
    } else { journal.decide(r.key, 'told'); journal.fixedMistake('Learned that “' + r.heard + '” means “' + r.meant + '”'); if (PP.selfSay) PP.selfSay(r.say); }
    render();
  }

  // ---------- self-monitoring ----------
  var lastCheck = 0;
  function check(announce) {
    if (!N.selfCheck) return null; lastCheck = Date.now();
    var t = J(N.selfCheck()) || {}; model(true);
    (t.repaired || []).forEach(function (p) { journal.fixedMistake('Repaired myself: ' + p.say); });
    if (announce !== false && (t.tell || []).length && window.PP && PP.selfSay && !(PP.busy && PP.busy())) {
      var p = t.tell[0], st = style();
      PP.selfSay(C.pick(st, p.say, 'Heads up: ' + p.say.charAt(0).toLowerCase() + p.say.slice(1), 'Self-check alert. ' + p.say), p.fix ? fixAction(p) : null);
    }
    render(); return t;
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - lastCheck > 60000) setTimeout(function () { check(true); }, 1500); });
  setInterval(function () { if (!document.hidden) check(true); }, 10 * 60000);
  setTimeout(function () { check(true); }, 4000);
  // speaking state for "what are you doing"
  (function hook() { if (!window.PP || PP.__self) { if (!window.PP) document.addEventListener('DOMContentLoaded', hook); return; } var prev = PP.cb; PP.__self = true; PP.cb = function (ev, d) { if (ev === 'voice') { try { var v = typeof d === 'string' ? JSON.parse(d) : d; if (v.ev === 'speak_start') speakingNow = true; else if (v.ev === 'speak_done') speakingNow = false; } catch (e) {} } return prev.apply(this, arguments); }; })();

  // ---------- About me card ----------
  function open() { if (window.PP) PP.showTab('setup'); render(); setTimeout(function () { var c = $('#selfCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120); }
  function ago(t) { var m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; }
  function render() {
    var card = $('#selfCard'); if (!card) return;
    var M = model(), c = ctx(), st = (M.monitor && M.monitor.style) || 'friendly', s = c.stats;
    if (!face && window.PPFace && $('#faceSelf')) face = PPFace.mount($('#faceSelf'));
    $('#selfName').textContent = (M.name || 'Wonder Assistant') + ' ' + (M.version || '');
    $('#selfSub').textContent = 'Build ' + (M.code || '?') + (M.uptimeMs ? ' · running ' + C.answer('status', { uptimeMs: M.uptimeMs }, {}, 'plain').text.replace(/^.*Running for /, '').replace(/\..*$/, '') : '') + (M.device ? ' · ' + M.device : '');
    $('#selfHonest').textContent = C.pick(st, 'I\'m an assistant app, not a living being. I keep track of my own state, not feelings.', 'I\'m software, not alive or conscious, but I keep an honest eye on my own state so I can tell you how I\'m doing.', 'Unit type: assistant software. Conscious: no. Self-monitoring: active.');
    var probs = M.problems || [];
    $('#selfHealth').innerHTML = probs.length ? probs.map(function (p) {
      var dot = p.sev === 'bad' ? '<span class="hdot bad" aria-label="Problem">✕</span>' : p.sev === 'warn' ? '<span class="hdot warn" aria-label="Warning">!</span>' : '<span class="hdot ok" aria-label="Info">i</span>';
      return '<div class="hrow" role="listitem">' + dot + '<div class="htx"><small>' + esc(p.say) + '</small></div>' + (p.fix ? '<button class="btn sm" data-selffix="' + esc(p.id) + '" aria-label="Fix: ' + esc(p.say) + '">' + (p.fix === 'restart_service' ? 'Restart' : 'Fix') + '</button>' : '') + '</div>';
    }).join('') : '<div class="hrow" role="listitem"><span class="hdot ok" aria-label="OK">✓</span><div class="htx"><small>' + esc(C.pick(st, 'Everything is working.', 'Everything I need is working.', 'All systems nominal.')) + '</small></div></div>';
    $('#selfHealth').__p = probs;
    var on = C.featuresOn(M), mp = C.missingPerms(M);
    $('#selfNow').innerHTML = '<div>' + esc(C.answer('doing', M, c, 'plain').text) + '</div><div>Voice: ' + esc(C.voiceLabel(M.voice)) + '.</div><div>On: ' + esc(on.join(', ') || 'nothing optional') + '.</div>' + (mp.length ? '<div>Not granted: ' + esc(mp.join(', ')) + '.</div>' : '') +
      (C.musicLine(M) ? '<div>' + esc(C.musicLine(M)) + '</div>' : '') + '<div>AI model: ' + esc((M.ai && M.ai.model) || 'none') + ((M.ai && M.ai.loaded) ? ' (loaded)' : '') + '. Battery ' + esc((M.resources || {}).battery) + '%, ' + esc((M.resources || {}).memFreeMB) + ' MB memory free, ' + esc((M.resources || {}).storageFreeGB) + ' GB storage free.</div>';
    $('#selfLearned').textContent = C.answer('learned', M, c, 'plain').text;
    var bars = (s.series || []).map(function (d) { var h = d.pct == null ? 0 : Math.max(6, d.pct); return '<div class="sbar" title="' + d.day + ': ' + (d.n ? d.pct + '% of ' + d.n : 'no commands') + '"><i style="height:' + h + '%"' + (d.pct == null ? ' class="none"' : d.pct < 70 ? ' class="lo"' : '') + '></i><small>' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(d.day + 'T12:00').getDay()] + '</small></div>'; }).join('');
    $('#selfAcc').innerHTML = '<div class="sbars" role="img" aria-label="' + esc(s.n ? s.pct + '% of ' + s.n + ' commands worked first time in the last 7 days' : 'No commands yet') + '">' + bars + '</div><div class="small">' + esc(s.n ? C.answer('accuracy', M, c, 'plain').text : 'No commands yet this week.') + '</div>';
    var js = journal.state(), refl = journal.reflect(), fixed = js.fixed.slice(-5).reverse();
    $('#selfMistakes').innerHTML = (refl.length ? refl.slice(0, 3).map(function (r) { return '<div class="hrow"><span class="hdot warn" aria-hidden="true">!</span><div class="htx"><small>' + esc(r.say) + '</small></div>' + (r.offer === 'learn' ? '<button class="btn sm" data-selflearn="' + esc(r.key) + '">Teach</button>' : '') + '</div>'; }).join('') : '') +
      (fixed.length ? fixed.map(function (f) { return '<div class="hrow"><span class="hdot ok" aria-hidden="true">✓</span><div class="htx"><small>' + esc(f.text) + ' · ' + ago(f.t) + '</small></div></div>'; }).join('') : '') +
      (!refl.length && !fixed.length ? '<p class="muted small">No repeated mistakes so far.</p>' : '');
    var log = ((M.monitor && M.monitor.journal) || []).slice(-6).reverse();
    $('#selfLog').innerHTML = log.length ? log.map(function (l) { return '<div>' + esc(ago(l.t)) + ': ' + esc({ found: 'Noticed', fixed: 'Resolved', repaired: 'Repaired', told: 'Told you' }[l.kind] || l.kind) + ': ' + esc(l.text) + '</div>'; }).join('') : '<span class="muted">No self-check events yet.</span>';
    $('#selfStyle').value = st; $('#selfNotify').checked = !(M.monitor && M.monitor.muted);
    $('#selfUpd').textContent = M.monitor && M.monitor.lastCheck ? 'checked ' + ago(M.monitor.lastCheck) : '';
  }
  function wire() {
    var card = $('#selfCard'); if (!card || card.__w) return; card.__w = true;
    card.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.selffix) { var p = ($('#selfHealth').__p || []).filter(function (x) { return x.id === b.dataset.selffix; })[0]; fix(p); }
      else if (b.dataset.selflearn) { var r = journal.reflect().filter(function (x) { return x.key === b.dataset.selflearn; })[0]; if (r && window.PP && PP.selfAskOpen) { journal.decide(r.key, 'yes'); PP.selfAskOpen('What should “' + r.text + '” do?', function (ans) { PP.run('when I say ' + r.text + ' do ' + ans); journal.decide(r.key + ':learned', Date.now()); journal.fixedMistake('Learned what “' + r.text + '” means'); render(); }); } }
      else if (b.id === 'selfCheckNow') { var t = check(false) || {}; toast((t.problems || []).length ? 'Found ' + t.problems.length + ' thing' + (t.problems.length === 1 ? '' : 's') + ' to look at' : 'All good: nothing broken'); }
      else if (b.id === 'selfSpeak') { if (window.PP) PP.run('status report'); }
    });
    $('#selfStyle').onchange = function () { if (N.selfPrefs) N.selfPrefs(JSON.stringify({ style: this.value })); model(true); render(); };
    $('#selfNotify').onchange = function () { if (N.selfPrefs) N.selfPrefs(JSON.stringify({ muted: !this.checked })); model(true); render(); };
  }
  function init() { wire(); render(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  setInterval(function () { var t = $('#tab-setup'); if (!document.hidden && t && t.classList.contains('active')) render(); }, 15000);
  window.PPSelf = { run: run, noteCommand: noteCommand, onReply: onReply, corrected: corrected, recentFailure: recentFailure, check: check, render: render, unknownCount: function (t) { return journal.unknownCount(t); }, open: open, model: model, journal: journal,
    promptBlock: function () { try { return C.promptBlock(model(), ctx()); } catch (e) { return ''; } }, fix: fix, maybeReflect: maybeReflect };
})();
