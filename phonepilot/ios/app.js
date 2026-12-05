/* Wonder Assistant UI + voice command executor. All device work goes through window.PilotNative (Java bridge). */
(function () {
  'use strict';
  var N = window.PilotNative, P = window.PilotParser;
  var $ = function (s) { return document.querySelector(s); }, $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var S = null, apps = null, contacts = null, pending = null, listening = false, curMode = 'command', lastSrc = 'voice';
  var ttsCbs = {}, ttsSeq = 0, permCb = null, capture = null, updWaiter = null;
  // 1.7: settings from any older version (or a damaged store) load safely and get sane values
  var opts = (window.PPOpts ? PPOpts.migrate(localStorage.getItem('pp_opts')) : JSON.parse(localStorage.getItem('pp_opts') || '{}'));
  var unlockCb = null, bgSession = false;
  var Lr = window.PilotLearn ? PilotLearn.create(localStorage) : null, lastExec = null;
  var Dg = window.PilotDialog ? PilotDialog.create(window.PilotParser) : null;  // 1.4 conversation context (follow-ups, pronouns)
  window.PPLearn = Lr;
  window.PPDg = Dg;
  if (Dg) Dg.isContact = function (w) { try { var cs = loadContacts() || []; return !cs.length || P.matchContact(w, cs, 'text').length > 0; } catch (e) { return true; } };
  var C = window.PilotConv, handsFree = false, lastActivity = 0, lastSpoken = '', lastTtsEnd = 0, followUntil = 0;
  // 1.6: how sure the noise/wake gate was about the voice command being handled (null = typed/tapped, i.e. sure)
  var heardGate = null, heardGateAt = 0, prevExec = null;
  function setGate(g) { heardGate = g || null; heardGateAt = Date.now(); }
  function activeGate() { return heardGate && Date.now() - heardGateAt < 30000 ? heardGate : null; }
  function wakeInfo() { return (N.wakeInfo && J(N.wakeInfo())) || { phrase: 'hey pilot', btForced: false, window: 8000 }; }
  function wakeName() { return wakeInfo().phrase.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }
  try { P.setWakePhrase(wakeInfo().phrase); } catch (e) {}
  // 1.6 migration: hands-free users from 1.5 now get the wake phrase (native side already switched background mode to wake)
  try { var b16 = N.bgState && J(N.bgState()); if (b16 && b16.freeWasOn && !opts.v16) { opts.v16 = true; opts.wake = true; if (b16.bg) opts.bgListen = true; saveOpts(); } } catch (e) {}
  window.PP_wakeChanged = function (ph) { P.setWakePhrase(ph); renderConv(); };
  // 2.4: other parts of the app (voice commands, the face, backgrounds, the health card) also write pp_opts. Writing this file's whole
  // in-memory copy undid their changes ("hide your face" came back a moment later = the emu_18 F flake). Now only the keys THIS copy
  // changed are written, on top of what's stored, and the copy picks up everyone else's changes.
  var optsBase = localStorage.getItem('pp_opts') || '{}';   // as stored: what the migration added/repaired still counts as a change to save
  function saveOpts() {
    var base = {}, cur = {}; try { base = JSON.parse(optsBase) || {}; } catch (e) {} try { cur = JSON.parse(localStorage.getItem('pp_opts') || '{}') || {}; } catch (e) {}
    for (var k in opts) if (JSON.stringify(opts[k]) !== JSON.stringify(base[k])) cur[k] = opts[k];
    for (var k2 in cur) opts[k2] = cur[k2];
    localStorage.setItem('pp_opts', JSON.stringify(cur)); optsBase = JSON.stringify(opts); optsRev = String(Date.now()); localStorage.setItem('pp_opts_rev', optsRev);
  }
  // 2.2: options can change without the app (voice, the settings panel over other apps, notification buttons): pick them up when it opens
  var optsRev = localStorage.getItem('pp_opts_rev') || '';
  function outsideChanges() {
    var pt = {}; try { pt = JSON.parse(N.settingsPatch ? N.settingsPatch() : '{}') || {}; } catch (e) {}
    var keys = Object.keys(pt);
    if (keys.length) { var o = {}; try { o = JSON.parse(localStorage.getItem('pp_opts') || '{}') || {}; } catch (e) {} keys.forEach(function (k) { o[k] = pt[k]; }); localStorage.setItem('pp_opts', JSON.stringify(o)); localStorage.setItem('pp_opts_rev', String(Date.now())); }
    return (localStorage.getItem('pp_opts_rev') || '') !== optsRev;
  }
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }

  // ---------- formatting ----------
  function gb(b) { if (b == null || b < 0) return '--'; if (b >= 1e9) return (b / 1e9).toFixed(b >= 1e11 ? 0 : 1) + ' GB'; if (b >= 1e6) return (b / 1e6).toFixed(0) + ' MB'; return (b / 1e3).toFixed(0) + ' KB'; }
  function mins(ms) { var m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? h + 'h ' + (m % 60) + 'm' : m + 'm'; }
  function spokenMins(ms) { var m = Math.round(ms / 60000), h = Math.floor(m / 60), r = m % 60; return (h ? h + (h === 1 ? ' hour' : ' hours') + (r ? ' and ' : '') : '') + (r || !h ? r + (r === 1 ? ' minute' : ' minutes') : ''); }
  var HEALTH = { 1: 'Unknown', 2: 'Good', 3: 'Overheating', 4: 'Dead', 5: 'Over voltage', 6: 'Failure', 7: 'Cold' };
  var PLUG = { 0: 'Battery', 1: 'AC charger', 2: 'USB', 4: 'Wireless', 8: 'Dock' };

  // ---------- UI helpers ----------
  function toast(t) { var e = $('#toast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.add('hidden'); }, 2600); }
  function logMsg(who, text, action) {
    if (capture) { if (who === 'bot') capture(text, action); return; }
    var d = document.createElement('div'); d.className = 'msg ' + who; d.textContent = text;
    if (action) { var b = document.createElement('button'); b.className = 'btn sm'; b.style.marginTop = '8px'; b.style.display = 'block'; b.textContent = action.label; b.onclick = action.run; d.appendChild(b); }
    var l = $('#log'); l.appendChild(d); while (l.children.length > 60) l.removeChild(l.firstChild); l.scrollTop = l.scrollHeight;
  }
  var PP_speakSync = null;
  var selfSaying = false;   // 1.9: replies about itself never count as a failed command
  function say(text, then, action, spoken) {
    if (capture) { capture(text, action); return; }
    if (window.PPSelf && !selfSaying) try { PPSelf.onReply(text, action); } catch (e) {}
    logMsg('bot', text, action); abPrev = text; if (BR) BR.noteReply(text);
    $('#liveText').textContent = text; $('#liveText').classList.remove('dim');
    if (opts.speak) { var id = 'u' + (++ttsSeq); if (then) ttsCbs[id] = then; var sp = spoken || text; lastSpoken = sp; N.speak(sp.replace(/[“”]/g, ''), id); }
    else if (then) setTimeout(then, 150);
    if (!then && lastSrc === 'voice' && !pending) armFollow();
  }
  // ---------- hands-free / conversation ----------
  function armFollow() { if (opts.followUp && !handsFree) N.armFollowUp(+opts.followSec || 8, !!opts.tone); }
  function loopModeName() { return handsFree ? 'free' : opts.wake ? 'wake' : 'off'; }
  // 2.8: background listening can be switched on or off by voice or from the bubble while this page is closed; take the phone's
  // current setting first, so opening Wonder Assistant never quietly turns listening back to an old choice.
  function syncBgFromNative() {
    try {
      var bs = N.bgState && J(N.bgState()); if (!bs || typeof bs.bg !== 'boolean') return;
      if (bs.bg !== !!opts.bgListen || (bs.bg && (bs.mode !== 'off') !== !!opts.wake && !handsFree)) {
        opts.bgListen = bs.bg; if (bs.bg && bs.mode !== 'free') opts.wake = bs.mode !== 'off'; saveOpts();
        if ($('#optBgListen')) $('#optBgListen').checked = !!opts.bgListen; if ($('#optWake')) $('#optWake').checked = !!opts.wake;
      }
    } catch (e) {}
  }
  function applyLoop() {
    N.setListenLoop(loopModeName(), !!opts.keepScreen);
    if (N.setBgListen) N.setBgListen(!!opts.bgListen, loopModeName(), +opts.autoOffMin || 0, !!opts.muteBeep, !!opts.wake);
    renderConv();
  }
  function renderBg() {
    var el = $('#bgState'); if (!el || !N.bgState) return;
    var b = J(N.bgState()) || {};
    if (!opts.bgListen) { el.textContent = 'Off: Wonder Assistant only listens while it is open.'; return; }
    if (loopModeName() === 'off') { el.textContent = 'Turn on “Hey Pilot” or Always listening first.'; return; }
    el.textContent = b.pausedUntil > Date.now() ? 'Paused until ' + new Date(b.pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'
      : !b.micFgs ? 'Waiting for Android to allow background mic: reopen Wonder Assistant or tap “Resume listening” on its notification.'
      : b.state === 'mic_busy' ? 'Paused while ' + b.detail + '.' : b.state === 'battery' ? 'Paused by Autopilot: ' + b.detail + '.'
      : 'Ready: ' + (b.effMode === 'free' ? 'hands-free works' : '“' + wakeName() + '” works') + ' with Wonder Assistant closed or the screen off.' + (b.mode === 'free' && b.effMode !== 'free' ? ' (Hands-free is paused while a Bluetooth device is connected.)' : '');
  }
  function needUnlock(what, then) {
    if (!(N.isLocked && N.isLocked())) return false;   // caller continues
    unlockCb = then; say('Unlock your phone first, then I\'ll ' + what + '.'); N.unlock(); return true;
  }
  function setHandsFree(on, src, quiet) {
    if (on && wakeInfo().btForced) { if (!quiet) say('A Bluetooth device is connected, so I\'ll keep waiting for “' + wakeName() + '” to avoid reacting to music, passengers or road noise. You can change that in Bluetooth & noise settings.'); renderConv(); return false; }
    if (on) {
      var pol = J(N.voicePolicy()) || {};
      if (pol.block) { var t = C.policyText(pol); if (!quiet) say(t.replace('paused', 'is holding') + ' You can turn off the Hands-free saver rule in the Autopilot tab.'); renderConv(); return false; }
      ensurePerm('mic', function (ok) {
        if (!ok && !grants().mic) { say('I need the microphone for hands-free mode.'); renderConv(); return; }
        handsFree = true; lastActivity = Date.now(); applyLoop();
        if (!quiet) say('Hands-free is on. Just talk, no need to say ' + wakeName() + '. Say “stop listening” when you\'re done' + (+opts.autoOffMin ? ', or I\'ll stop after ' + opts.autoOffMin + ' minutes of quiet.' : '.'));
      });
      return true;
    }
    var was = handsFree; handsFree = false; N.endFollowUp(); applyLoop();
    if (!quiet) say(was ? 'Okay, I\'ll stop listening.' + (opts.wake ? ' Say Hey Pilot when you need me.' : ' Tap the mic when you need me.') : 'Okay.');
    return true;
  }
  function renderConv() {
    var m = $('#mic'); if (!m) return;
    m.classList.toggle('free', handsFree);
    m.classList.toggle('follow', !handsFree && followUntil > Date.now());
    $('#optHandsFree').checked = handsFree;
    $('#convState').textContent = handsFree ? 'Hands-free on: just talk. Say “stop listening” to end.' + (+opts.autoOffMin ? ' Turns off after ' + opts.autoOffMin + ' min of quiet.' : '')
      : followUntil > Date.now() ? 'Listening for a follow-up, no need to say “Hey Pilot”…' : opts.wake ? 'Say “' + wakeName() + '” to start.' + (opts.followUp ? ' After each reply you can just keep talking for ' + opts.followSec + ' s.' : '') : (opts.followUp ? 'After each spoken reply I keep listening for ' + opts.followSec + ' s, so you can just keep talking.' : '');
  }
  /** 1.6: mid-confidence voice input: check before acting. "No" teaches the gate to be pickier about that phrase. */
  function didYouMean(text) {
    ask('Did you mean “' + text + '”?', { confirm: true,
      yes: function () { setGate({ action: 'run', score: 0.9 }); lastActivity = Date.now(); handleText(text, 'voice'); },
      no: function () { if (N.notForMe) N.notForMe(text); setGate(null); var sv = lastSrc; lastSrc = 'typed'; say('Okay, I\'ll ignore that.'); lastSrc = sv; if (bgSession) { bgSession = false; setTimeout(function () { if (!pending && !listening) N.toBackground(); }, 1500); } } });
  }
  function onConvHeard(e) {
    var wi = wakeInfo(), ns = (N.noiseState && J(N.noiseState())) || {};
    var j = C.judge(e.text, e.mode, { lastSpoken: lastSpoken, msSinceTts: lastTtsEnd ? Date.now() - lastTtsEnd : null, pending: !!pending, assistant: !!(window.PA && PA.active()),
      wakeRequired: e.mode === 'free' && wi.btForced, windowOpen: e.mode === 'follow' });
    if (!j.ok) { if (j.text) { $('#liveText').textContent = 'Ignored “' + j.text + '” (' + j.why + ')'; $('#liveText').classList.add('dim'); } return; }
    if (!j.text) { say('Yes?'); return; }
    var woke = P.extractWake(e.text).woke;
    if (!woke && !pending && j.why !== 'control') {
      var sc = C.confidence(e.text, { conf: e.conf, windowOpen: e.mode === 'follow', bias: ns.bias || 0 });
      if (sc < 0.5) { $('#liveText').textContent = 'Ignored “' + j.text + '” (not sure it was for me)'; $('#liveText').classList.add('dim'); return; }
      setGate({ action: sc >= 0.7 ? 'run' : 'ask', score: sc });
      if (sc < 0.7) { lastSrc = 'voice'; didYouMean(j.text); return; }
    } else setGate({ action: 'run', score: woke ? 0.95 : 0.9 });
    lastActivity = Date.now(); lastSrc = 'voice';
    if (window.PA && PA.active() && !pending && j.why === 'assistant') { PA.send(j.text, 'voice'); return; }
    handleText(j.text, 'voice');
  }
  setInterval(function () {
    if (!handsFree) return;
    var pol = J(N.voicePolicy()) || {};
    if (pol.block) { var t = C.policyText(pol); setHandsFree(false, 'autopilot', true); N.autoLogVoice(t.replace(/\.$/, '') + ' (it was on).'); say(t + ' Say “hands-free on” to turn it back on.'); return; }
    var mins = +opts.autoOffMin;
    if (mins && Date.now() - lastActivity > mins * 60000) { setHandsFree(false, 'timeout', true); say('Hands-free turned off after ' + mins + ' minutes of quiet.'); }
  }, 15000);
  function grantAction(label, what) { return { label: label, run: function () { N.grant(what); } }; }
  function showModal(title, body, ok, cancel) {
    $('#mTitle').textContent = title; $('#mBody').innerHTML = body; $('#modal').classList.remove('hidden');
    $('#mOk').onclick = function () { $('#modal').classList.add('hidden'); ok && ok(); };
    $('#mCancel').onclick = function () { $('#modal').classList.add('hidden'); cancel && cancel(); };
  }
  var PERM_WHY = {
    mic: ['Microphone', 'Wonder Assistant listens only while the mic button is on (or while “Hey Pilot” is switched on and the app is open) so it can understand your voice commands.'],
    contacts: ['Contacts', 'Needed so you can say “call Mom” or “text John”. Your contacts never leave your phone.'],
    call: ['Phone calls', 'Lets Wonder Assistant place a call right after you say “yes”. Without it, Wonder Assistant opens your dialer and you tap Call.'],
    sms: ['Send SMS', 'Lets Wonder Assistant send a text right after you confirm it out loud. Without it, Wonder Assistant opens Messages with your text filled in.']
  };
  function grants() { return (S && S.grants) || {}; }
  function ensurePerm(name, then) {
    var g = grants();
    if (g[name]) return then(true);
    var w = PERM_WHY[name];
    showModal('Allow ' + w[0] + '?', w[1], function () { permCb = then; N.requestPerms(name); }, function () { then(false); });
  }

  // ---------- data loads ----------
  function refresh() { var s = J(N.status()); if (s && !s.error) { S = s; render(); } return S; }
  function loadApps() { if (!apps) apps = J(N.apps()) || []; return apps; }
  function loadContacts() { if (!contacts) contacts = J(N.contacts()); return contacts; }

  // ---------- rendering ----------
  function render() {
    var b = S.battery, st = S.storage, m = S.memory, n = S.network, c = S.controls, g = S.grants;
    $('#chipBat').textContent = (b.charging ? '⚡' : '🔋') + b.pct + '%';
    $('#chipNet').textContent = n.type === 'wifi' ? '📶 Wi-Fi' : n.type === 'mobile' ? '📱 ' + (n.carrier || 'Mobile') : n.type === 'none' ? '⛔ Offline' : '🌐 ' + n.type;
    $('#batPct').textContent = b.pct + '%';
    $('#batState').textContent = b.status === 5 ? 'Full' : b.charging ? 'Charging' : 'On battery';
    var ring = $('#batRing'); ring.style.strokeDashoffset = 314 - 314 * b.pct / 100; ring.style.stroke = b.pct <= 15 ? '#f87171' : b.pct <= 35 ? '#fbbf24' : '#34d399';
    $('#batTemp').textContent = b.tempC.toFixed(1) + ' °C / ' + Math.round(b.tempC * 9 / 5 + 32) + ' °F';
    $('#batHealth').textContent = HEALTH[b.health] || '--';
    $('#batVolt').textContent = (b.voltage / 1000).toFixed(2) + ' V';
    var ma = Math.abs(b.currentUa) > 20000 ? Math.round(b.currentUa / 1000) : b.currentUa;
    $('#batCur').textContent = b.currentUa ? (ma > 0 ? '+' : '') + ma + ' mA' : '--';
    $('#batPlug').textContent = PLUG[b.plugged] || 'Battery';
    $('#batEta').textContent = b.charging && b.chargeTimeMs > 0 ? mins(b.chargeTimeMs) : '--';
    var used = st.total - st.free;
    $('#stoTxt').textContent = gb(used) + ' / ' + gb(st.total) + ' · ' + gb(st.free) + ' free';
    $('#stoBar').style.width = (100 * used / st.total).toFixed(1) + '%';
    var ru = m.total - m.avail;
    $('#ramTxt').textContent = gb(ru) + ' / ' + gb(m.total) + (m.low ? ' · LOW' : '');
    $('#ramBar').style.width = (100 * ru / m.total).toFixed(1) + '%';
    var lvl = n.type === 'wifi' ? n.wifiLevel : n.cellLevel;
    $$('#sigBars i').forEach(function (e, i) { e.classList.toggle('on', lvl != null && i <= lvl); });
    $('#netType').textContent = n.type === 'wifi' ? 'Wi-Fi' : n.type === 'mobile' ? 'Mobile' : n.type === 'none' ? 'Offline' : n.type;
    $('#netLine1').textContent = n.type === 'wifi' ? 'Wi-Fi ' + (n.rssi != null ? n.rssi + ' dBm · ' : '') + (n.linkMbps ? n.linkMbps + ' Mbps' : '') + (n.freqMhz ? ' · ' + (n.freqMhz > 4900 ? '5 GHz' : '2.4 GHz') : '')
      : n.type === 'mobile' ? (n.carrier || 'Mobile data') + (n.cellLevel != null ? ' · signal ' + n.cellLevel + '/4' : '') : n.type === 'none' ? 'No connection' : n.type;
    $('#netLine2').textContent = [n.validated ? 'Internet OK' : (n.type !== 'none' ? 'No internet' : ''), n.vpn ? 'VPN' : '', n.metered ? 'Metered' : '', n.btOn ? 'Bluetooth on' : '', n.airplane ? 'Airplane mode' : '', n.carrier && n.type !== 'mobile' ? 'SIM: ' + n.carrier : ''].filter(Boolean).join(' · ');
    $('#dataWifi').textContent = g.usage ? gb(n.wifiToday) + ' / ' + gb(n.wifiMonth) : 'needs Usage access';
    $('#dataMob').textContent = g.usage ? gb(n.mobileToday) + ' / ' + gb(n.mobileMonth) : 'needs Usage access';
    $('#dataBoot').textContent = gb(n.rxBoot) + ' / ' + gb(n.txBoot);
    var cpu = S.cpu; $('#cpuTxt').textContent = cpu.cores + ' cores · ' + (cpu.soc || cpu.hardware) + ' · ' + cpu.abi;
    $('#cpuCores').innerHTML = cpu.freqMhz.map(function (f, i) { var p = f.cur && f.max ? 100 * f.cur / f.max : 0; return '<div class="core">CPU' + i + '<b>' + (f.cur ? f.cur + ' MHz' : 'idle') + '</b><div class="bar"><div style="width:' + p.toFixed(0) + '%"></div></div></div>'; }).join('');
    var d = S.device, up = d.uptimeMs / 1000;
    $('#devInfo').innerHTML = [['Phone', d.maker + ' ' + d.model], ['Android', d.android + ' (API ' + d.sdk + ')'], ['Security patch', d.patch], ['Screen', d.screen + ' · ' + d.dpi + ' dpi'], ['Up time', Math.floor(up / 86400) + 'd ' + Math.floor(up % 86400 / 3600) + 'h ' + Math.floor(up % 3600 / 60) + 'm'], ['Battery type', b.tech || '--']]
      .map(function (r) { return '<div class="kv"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
    // controls
    setTile('#tTorch', c.torch, c.hasTorch ? (c.torch ? 'On' : 'Off') : 'No flash');
    setTile('#tDnd', c.dnd, c.dnd ? 'On' : 'Off');
    setTile('#tRot', c.rotationLocked, c.rotationLocked ? 'Locked' : 'Auto-rotate');
    setTile('#tWifi', n.wifiOn, n.wifiOn ? 'On' : 'Off');
    setTile('#tBt', n.btOn, n.btOn ? 'On' : 'Off');
    $$('#ringerSeg button').forEach(function (e) { e.classList.toggle('on', e.dataset.r === c.ringer); });
    $$('input[data-vol]').forEach(function (e) { var v = c.volume[e.dataset.vol]; if (document.activeElement !== e && !e.dragging) { e.max = v.max; e.value = v.cur; } e.nextElementSibling.textContent = v.cur + '/' + v.max; });
    var br = $('#bright'); if (!br.dragging) br.value = c.brightness; $('#brightTxt').textContent = Math.round(c.brightness / 2.55) + '%'; $('#autoBright').checked = c.autoBrightness;
    $('#wsGrant').classList.toggle('hidden', !!g.writeSettings); $('#dndGrant').classList.toggle('hidden', !!g.dnd);
    $('#a11yState').textContent = g.a11yRunning ? 'Voice navigation on' : 'turn on Voice navigation in Setup';
    // setup
    renderPerms(g);
    if (window.PPNav) PPNav.render(); else { $('#optA11y').checked = !!g.a11y; $('#a11yLbl').textContent = g.a11y ? (g.a11yRunning ? 'On' : 'Enabled – starting…') : 'Off – tap to open Accessibility settings'; }
    $('#optNotif').checked = !!g.notifListener; $('#notifLbl').textContent = g.notifListener ? 'On' : 'Off – tap to allow notification access';
  }
  function setTile(sel, on, txt) { var e = $(sel); e.classList.toggle('on', !!on); e.querySelector('small').textContent = txt; }
  function renderUsage() {
    var u = J(N.usage()), g = grants();
    $('#usageGrant').classList.toggle('hidden', !!u);
    if (!u) { $('#usageList').innerHTML = ''; $('#stTotal').textContent = '--'; return; }
    var tot = u.reduce(function (a, x) { return a + x.ms; }, 0), mx = u.length ? u[0].ms : 1;
    $('#stTotal').textContent = mins(tot);
    $('#usageList').innerHTML = u.slice(0, 8).map(function (x) { return '<div class="uapp"><div class="nm">' + esc(x.label) + '</div><div class="bar"><div style="width:' + (100 * x.ms / mx).toFixed(0) + '%"></div></div><div class="tm">' + mins(x.ms) + '</div></div>'; }).join('') || '<div class="muted small">No app used for more than a minute yet today.</div>';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var PERMS = [['mic', '🎙️', 'Microphone', 'Voice commands', 'rt'], ['contacts', '👥', 'Contacts', '“Call Mom”, “text John”', 'rt'], ['call', '📞', 'Phone calls', 'Call straight away after you say yes', 'rt'], ['sms', '💬', 'Send SMS', 'Send texts after you confirm (optional)', 'rt'],
    ['usage', '⏱️', 'Usage access', 'Screen time and data usage', 'usage'], ['writeSettings', '☀️', 'Modify system settings', 'Brightness and rotation lock', 'writeSettings'], ['dnd', '🌙', 'Do Not Disturb access', 'DND and silent mode', 'dnd'],
    ['a11y', '🧭', 'Voice navigation', 'Home, back, scroll, and tapping/typing in apps for you', 'a11y'], ['notifListener', '🔔', 'Notification reader', '“Read my notifications”, see and control what\'s playing (Spotify)', 'notifListener']];
  function renderPerms(g) {
    var html = PERMS.map(function (p) { return '<div class="perm"><div class="pi">' + p[1] + '</div><div class="pt"><b>' + p[2] + '</b><small>' + p[3] + '</small></div>' + (g[p[0]] ? '<span class="dot ok">✓ Allowed</span>' : '<button class="btn sm" data-p="' + p[0] + '" data-k="' + p[4] + '">Allow</button>') + '</div>'; }).join('');
    if (renderPerms.last !== html) { $('#permList').innerHTML = html; renderPerms.last = html; }
    if (!g.speechAvailable && !renderPerms.warned) { renderPerms.warned = true; logMsg('bot', 'This phone has no speech recognition service. Install or enable the Google app (or another voice input app) so voice commands work. You can still type commands below.'); }
  }
  function renderNotes() {
    var notes = getNotes();
    $('#noteCount').textContent = notes.length ? notes.length + (notes.length === 1 ? ' note' : ' notes') : '';
    $('#notesList').innerHTML = notes.length ? notes.slice().reverse().map(function (n, i) { return '<div class="note"><div class="nt">' + esc(n.text) + '<small>' + new Date(n.t).toLocaleString() + '</small></div><button data-del="' + (notes.length - 1 - i) + '">✕</button></div>'; }).join('') : '<div class="muted small">Say “take a note …” to add one.</div>';
  }
  function getNotes() { return J(localStorage.getItem('pp_notes')) || []; }
  function setNotes(n) { localStorage.setItem('pp_notes', JSON.stringify(n)); renderNotes(); }

  var HELP = [
    ['Apps', ['open YouTube', 'launch camera', 'open Fourfold Fury']],
    ['Calls & texts', ['call Mom', 'call John on his mobile', 'dial 555 123 4567', 'text Sarah I\'m running late', 'send a message to Dad saying happy birthday']],
    ['Alarms & timers', ['set an alarm for 6:30 am', 'wake me up in 8 hours', 'set a timer for 10 minutes', 'remind me in 20 minutes to check the oven', 'show my alarms']],
    ['Phone controls', ['flashlight on / off', 'volume up / down', 'set volume to 60 percent', 'ring volume to max', 'mute', 'brightness 40', 'turn on auto brightness', 'do not disturb on / off', 'silent mode / vibrate mode', 'lock rotation', 'turn on Wi-Fi', 'Bluetooth off', 'airplane mode', 'turn on location']],
    ['Battery (2.8)', ['how much battery are you using', 'eco mode on', 'eco mode auto', 'listen with the screen off', 'stop listening when the screen is off']],
    ['Full access (2.7)', ['give yourself full access', 'what\'s on my calendar tomorrow', 'add dentist to my calendar Friday at 3pm', 'read my latest text', 'any missed calls', 'call them back', 'answer / hang up', 'take a photo', 'record a voice memo', 'where am I', 'share my location with Mom', 'reply to Sam saying on my way', 'clear all notifications', 'find my tax pdf', 'open my latest download', 'uninstall Candy Crush', 'how many steps today', 'make a home screen shortcut for good night', 'what can\'t you do']],
    ['Status', ['battery status', 'storage status', 'how much RAM is free', 'network status', 'how much data have I used', 'screen time', 'what time is it', 'what\'s the date']],
    ['Spotify & music', ['play Drake on Spotify', 'play my liked songs', 'play Discover Weekly', 'play something chill', 'play the album Abbey Road', 'play the Daily podcast', 'play music', 'pause', 'next song', 'shuffle on', 'repeat this song', 'like this song', 'skip 30 seconds', 'what\'s playing', 'who sings this', 'play more like this']],
    ['Any app', ['send a WhatsApp to Mom saying on my way', 'email Anna about lunch', 'take a selfie', 'record a video', 'add dentist tomorrow at 3pm to my calendar', 'open notification settings', 'install Duolingo', 'get me an Uber to the airport', 'watch Stranger Things on Netflix', 'navigate to work with Waze', 'open Settings and turn on dark theme', 'in Clock start the stopwatch', 'use Chrome to search for cats']],
    ['On screen (Voice navigation on)', ['tap Sign in', 'tap the second one', 'type hello and press enter', 'scroll down', 'turn on dark mode', 'what\'s on the screen', 'watch me', 'stop watching', 'stop the task']],
    ['Web & maps', ['search for pizza near me', 'navigate to the airport', 'where is the nearest gas station', 'who won the World Series']],
    ['Notes & notifications', ['take a note buy milk', 'read my notes', 'delete the last note', 'read my notifications']],
    ['Navigation (Voice navigation on)', ['go home', 'go back', 'recent apps', 'scroll down', 'open quick settings', 'lock the phone', 'take a screenshot', 'is voice navigation on', 'fix navigation']],
    ['Floating bubble', ['show bubble', 'hide bubble']],
    ['Autopilot', ['what did autopilot do', 'pause autopilot for 30 minutes', 'autopilot off', 'autopilot on', 'is autopilot on']],
    ['Learning', ['remember that my wife\'s name is Ana', 'what do you remember', 'when I say lights out turn off the flashlight', 'when I say movie time do not disturb on and then brightness 20', 'learn a new command', 'list my commands', 'forget that command', 'no, I meant Anna Jones', 'night mode']],
    ['Conversation', ['turn it up more', 'text her too', 'what about tomorrow', 'do that again', 'new conversation']],
    ['Hands-free', ['stay listening', 'stop listening', 'hands-free on', 'hands-free off']],
    ['Noise & Bluetooth', ['Hey Pilot, skip song', 'that wasn\'t for you', 'stop listening to that', 'I wasn\'t talking to you']],
    ['App', ['check for updates']],
    ['Wake phrase', ['Hey Pilot, what time is it', 'Hey Pilot … then your command', 'cancel / never mind']]
  ];
  function renderHelp() {
    $('#helpList').innerHTML = HELP.map(function (g) { return '<div class="grp"><div class="gh">' + g[0] + '</div>' + g[1].map(function (e) { return '<div class="ex">' + esc(e) + '</div>'; }).join('') + '</div>'; }).join('');
    var sug = ['play my liked songs', 'what\'s playing', 'battery status', 'flashlight on', 'set a timer for 5 minutes', 'open YouTube', 'in Clock start the stopwatch', 'help'];
    $('#suggest').innerHTML = sug.map(function (x) { return '<button>' + x + '</button>'; }).join('');
  }

  // ---------- conversation ----------
  function ask(q, p) { pending = p; if (capture) { capture(q, null, true); return; } if (p.confirm) { $('#confirmQ').textContent = q; $('#confirmBox').classList.remove('hidden'); } say(q, function () { if (lastSrc === 'voice' && pending === p) listen(p.confirm ? 'confirm' : 'answer'); }); }
  function clearPending() { if (pending && pending.countdown) pending.stopTimer(); pending = null; $('#confirmBox').classList.add('hidden'); $('#cYes').textContent = 'Yes'; $('#cNo').textContent = 'No'; }
  function confirmThen(q, yes) { ask(q, { confirm: true, yes: yes }); }

  // 2.7: assets/abilities.js: the same phone abilities as the bubble, confirmed here with the Yes / No box
  var abPrev = '';
  function abEnv() {
    return { N: N, say: function (t) { say(t); }, confirm: function (q, yes, no) { ask(q, { confirm: true, yes: yes, no: no }); }, ask: function (q, fn) { ask(q, { answer: fn }); },
      contacts: function () { try { return JSON.parse(N.contacts()); } catch (e) { return null; } }, lastReply: function () { return abPrev; }, directSms: !!(opts.directSms && grants().sms) };
  }
  function abilitiesRun(text) {
    if (!window.PPAbilities || !N.ability || !PPAbilities.wants(text)) return false;
    var say0; try { say0 = PPAbilities.run(text, abEnv()); } catch (e) { console.error('abilities', e); say0 = 'Sorry, that didn’t work. Please try again, or say it a bit differently.'; }
    if (say0 == null) return false;
    if (say0) say(say0); return true;
  }
  var lastRaw = '';
  /** The parser lowercases; recover the user's own casing for a message body. */
  function origCase(msg) {
    if (!msg) return msg;
    var i = lastRaw.toLowerCase().lastIndexOf(msg.toLowerCase());
    var out = i >= 0 ? lastRaw.substr(i, msg.length) : msg;
    if (out === out.toLowerCase()) out = out.replace(/\bi\b/g, 'I').replace(/\bi'(m|ll|d|ve)\b/g, "I'$1");
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  // 2.11: the shared brain (assets/brain.js): conversation, maths, units, lists, memory, translations, summaries, plans, honest fallback
  var BR = window.PPBrain ? PPBrain.create(localStorage) : null, cloudBusy = false;
  function brEnv() {
    return { N: N, limits: window.PPAbilities ? PPAbilities.LIMITS : null,
      say: function (t) { say(t); },
      run: function (cmd) { handleText(cmd, lastSrc); },
      ask: function (q, fn) { ask(q, { answer: fn }); }, confirm: function (q, yes, no) { ask(q, { confirm: true, yes: yes, no: no }); },
      busy: function () { return !!pending || cloudBusy; },
      busy0: function (on) { cloudBusy = on; if (on) { $('#liveText').textContent = 'Thinking…'; } },
      web: function (q) { if (window.PA && PA.converse) PA.converse(q, lastSrc); else run1('search for ' + q, q); },
      openUrl: function (u) { if (N.openUrl) N.openUrl(u); },
      convo: function (on) { opts.followUp = !!on; opts.convoAuto = !!on; saveOpts(); renderConv(); if (!on) N.endFollowUp();
        say(on ? 'Conversation mode is on. After I answer I keep listening, no wake word needed, until you say bye or go quiet.' : 'Conversation mode is off. Say the wake word each time.'); if (on) armFollow(); },
      endTalk: function () { N.endFollowUp(); },
      memOn: function () { return opts.talkMemory !== false; },
      findApp: function (s0) { var best = null, list = []; try { list = JSON.parse(N.apps()); } catch (e) {} list.forEach(function (x) { var l = String(x.label || '').toLowerCase(); if (l.length >= 3 && !/^(phone|settings|files|clock|google|wonder assistant)$/.test(l) && new RegExp('\\b' + l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(s0) && (!best || l.length > best.label.length)) best = x; }); return best; },
      valid: function (x) { var r = P.parse(x, new Date()); return !/^(unknown|empty)$/.test(r.intent) || !!(Lr && Lr.find(x)); },
      live: function (t) { $('#liveText').textContent = t; },
      sayShow: function (show, spoken) { say(show, null, null, spoken); },
      stream: { chunk: function (t, first) { $('#liveText').textContent = t; $('#liveText').classList.remove('dim'); if (opts.speak) { var id = 'u' + (++ttsSeq); if (first || !N.speakMore) N.speak(t, id); else N.speakMore(t, id); } },
        done: function (show, tail, spokenAll) { logMsg('bot', show); abPrev = show; if (BR) BR.noteReply(spokenAll || show); $('#liveText').textContent = show; if (tail && opts.speak) { var id = 'u' + (++ttsSeq); if (N.speakMore) N.speakMore(tail, id); else N.speak(tail, id); } lastSpoken = spokenAll || show; if (lastSrc === 'voice' && !pending) armFollow(); } },
      offline: function (user, d, kind) { if (user && window.PA && PA.converse) { say((d && d.msg ? d.msg + ' ' : '') + 'Using my on-device brain instead.'); PA.converse(user, lastSrc); return true; } return false; }
    };
  }
  function handleText(text, src) {
    lastSrc = src || 'voice';
    if (lastSrc !== 'voice') heardGate = null;
    text = String(text || '').trim(); if (!text) return;
    if (!(pending && !pending.confirm && !pending.countdown)) lastRaw = text;
    logMsg('me', text);
    // 2.9: "talk back on/off", "stop talking back", "mute replies"… also work in the app (before only the bubble understood them)
    if (!pending && window.PPSettings) { var sc = null; try { sc = PPSettings.parse(text); } catch (e) {}
      if (sc && sc.key === 'speak') {
        if (sc.op === 'set') { var cs = setSpeak(sc.value); var was = opts.speak; if (!sc.value) { opts.speak = true; say(cs); opts.speak = was; } else say(cs); return; }
        if (sc.op === 'get') { say(opts.speak ? 'Talk back is on: I speak my replies.' : 'Talk back is off: I answer on screen.'); return; } } }
    var meant = Lr ? Lr.parseMeant(text) : null;
    if (pending && meant && (pending.countdown || pending.confirm)) { if (pending.countdown) pending.cancel(false); else clearPending(); }
    if (pending) {
      var p = pending;
      if (p.countdown) {
        var cr = C.countdownReply(text);
        if (cr === 'now') { p.fire(); return; }
        p.cancel(cr === 'cancel');
        if (cr === 'cancel') return;
        // anything else: the send was cancelled (to be safe); handle it as a new command
      } else if (p.confirm) {
        var yn = P.parseYesNo(text);
        if (yn === 'yes') { clearPending(); p.yes(); return; }
        if (yn === 'no') { clearPending(); if (p.no) p.no(); else say('Okay, cancelled.'); return; }
        clearPending(); // treat as a new command
      } else {
        clearPending();
        if (/^(cancel|never ?mind|stop|forget it)$/i.test(text.trim())) { say('Okay, cancelled.'); return; }
        p.answer(text); return;
      }
    }
    if (NEWCONV.test(text.trim())) { newConversation(); return; }
    if (abilitiesRun(text)) return;   // 2.7: full access abilities (calendar, contacts, texts, calls, camera, recording, location, files…), confirmed before sends / calls / deletes
    if (window.PPMailUI && PPMailUI.run(text, say)) return;   // 2.6: clean my email (always asks before moving anything to Trash)
    if (window.PPCreatorUI && PPCreatorUI.run(text, say)) return;   // 2.5: make / change / share apps and websites by voice
    if (window.PPSelf && /^(why|why not|how come|what happened)\s*\??$/i.test(text.trim()) && PPSelf.recentFailure(90000)) { selfSaying = true; try { PPSelf.run({ op: 'why' }, say); } finally { selfSaying = false; } return; }   // 1.9
    if (Lr && manageCommand(text)) return;
    if (Lr && learnCommand(text, meant)) return;
    var orig = text;
    if (Lr) {
      var rw = Lr.rewrite(text);
      if (rw.via) {
        text = rw.text; $('#liveText').textContent = '“' + orig + '” → ' + text;
        if (rw.steps && rw.steps.length > 1) { if (window.PPSelf) PPSelf.noteCommand(orig, 'learned', lastSrc); runSteps(rw.steps, orig); return; }
      }
    }
    if (BR && !(Lr && Lr.find(orig))) { var bh = false; try { bh = BR.handle(text, brEnv()); } catch (e) { console.error('brain', e); } if (bh) return; }   // 2.11
    if (Dg && !(Lr && Lr.find(orig))) {
      var rs = Dg.resolve(text);
      if (rs && rs.text) { $('#liveText').textContent = '“' + orig + '” → ' + rs.text; var n0 = rs.repeat || 1; for (var ri = 0; ri < n0; ri++) (function (i) { setTimeout(function () { run1(rs.text, i ? null : orig); }, i * 350); })(ri); return; }
      if (rs && rs.ask && rs.choices) { ask(rs.ask, { answer: function (a) { var c0 = Dg.pick(a, rs.choices); if (c0) handleText(c0, lastSrc); else say('Okay, never mind.'); } }); return; }
      if (rs && rs.ask && rs.pendingVerb) { ask(rs.ask, { answer: function (a) { handleText(rs.pendingVerb + ' ' + a, lastSrc); } }); return; }
      if (rs && rs.ask) { say(rs.ask); return; }
      if (rs && rs.chat && window.PA && PA.converse) { PA.converse(orig, lastSrc); return; }
    }
    var parts = P.splitCompound(text, new Date());
    if (parts) { parts.forEach(function (p, i) { setTimeout(function () { run1(p, p); }, i * 700); }); return; }
    run1(text, orig);
  }
  function run1(text, orig) {
    var r = P.parse(text, new Date());
    if (BR && !/^(unknown|empty|cancel)$/.test(r.intent)) BR.noteCmd(text);
    if (Lr && (r.intent === 'unknown')) Lr.noteUnknown(orig);
    if (r.intent !== 'not_for_me') prevExec = lastExec;
    lastExec = { text: orig, r: r, t: Date.now() };
    if (r.intent === 'unknown') { if (window.PPSelf) PPSelf.noteCommand(orig || text, 'unknown', lastSrc); onUnknown(orig || text, r); return; }
    // 1.6: risky actions (texts, calls, purchases, screen taps…) never run on a low-confidence hearing: ask first
    if (C.needsConfirm(r.intent, activeGate())) { var o0 = orig || text; ask('Did you mean “' + o0 + '”?', { confirm: true, yes: function () { setGate({ action: 'run', score: 1 }); run1(text, orig); }, no: function () { if (N.notForMe) N.notForMe(o0); setGate(null); say('Okay, I\'ll ignore that.'); } }); return; }
    if (window.PPSelf && !stepRun) PPSelf.noteCommand(orig || text, r.intent, lastSrc);   // 1.9 journal: what was asked and (via say) how it went
    exec(r);
    if (Dg) Dg.note(r, text);
    if (!Lr || /^(unknown|empty|cancel|help|handsfree)$/.test(r.intent)) return;
    if (!stepRun && !/^(time|date|battery|storage|memory|network|autopilot_status|nav_status|help|self|unknown|empty|search)$/.test(r.intent)) maybeOfferSequence(text);   // 2.4: chat and questions aren't routines
    var learned = Lr.noteSuccess(orig);
    if (learned) setTimeout(function () { toast('Learned: “' + learned.phrase + '” means “' + learned.command + '”'); logMsg('bot', 'I\'ll remember that “' + learned.phrase + '” means “' + learned.command + '”. You can change this in What I\'ve learned.'); }, 900);
    Lr.recordCommand(r, text);
    maybeSuggestHabit(r, text);
  }

  // ---------- learning ----------
  /** Teaching, memory and corrections. Returns true if handled. */
  // ---------- 1.4: conversation + learning new commands through dialogue ----------
  var NEWCONV = /^(?:(?:start )?(?:a )?new conversation|start over|fresh start|clear (?:the )?(?:chat|conversation)|forget (?:this|our) conversation|let'?s start over|reset (?:the )?conversation)$/i;
  var stepRun = false;
  function newConversation() { if (Dg) Dg.reset(); if (window.PA && PA.newConversation) PA.newConversation(); say('Okay, fresh start. What\'s up?'); }
  function runSteps(steps, label) {
    if (window.PPApps && PPApps.runSteps(steps, appsEnv(), function (x) { stepRun = true; run1(x, null); stepRun = false; })) return;
    stepRun = true;
    steps.forEach(function (st0, i) { setTimeout(function () { run1(st0, i === 0 ? label : null); if (i === steps.length - 1) setTimeout(function () { stepRun = false; }, 50); }, i * 900); });
  }
  /** Each step must be something Wonder Assistant can do (or another learned command). → { ok:[], bad:[] } */
  function checkSteps(steps) {
    var ok = [], bad = [];
    steps.forEach(function (x) { var r = P.parse(x, new Date()); if (/^(unknown|empty|cancel)$/.test(r.intent) && !(Lr && Lr.find(x))) bad.push(x); else ok.push(x); });
    return { ok: ok, bad: bad };
  }
  function looksLikeChat(t) {
    var n = t.trim().toLowerCase();
    return /\?$/.test(n) || /^(what|who|whom|whose|why|how|when|where|which|is|are|was|were|do|does|did|can|could|would|should|will|tell me|explain|describe|i think|i feel|i'm|i am|i was|you're|you are|let's|lets|thanks|thank you|hi|hello|hey|good (morning|night|evening|afternoon)|write|give me|help me)\b/.test(n) || n.split(/\s+/).length > 9;
  }
  var NOPE = /^(?:no|nope|nah|no thanks|not now|never ?mind|nothing|forget it|cancel|don'?t|leave it|skip)\b/i;
  /** Not understood: chat goes to the assistant (conversation); command-like phrases start a teaching dialogue. */
  var STRAY = /^(?:yes|yeah|yep|yup|sure|ok|okay|alright|all right|no|nope|nah|cool|great|nice|awesome|got it|right|fine|good|perfect)[.!]*$/i;
  function onUnknown(text, r) {
    if (Lr) Lr.noteUnknown(text);
    if (STRAY.test(text.trim())) { say(/^n/i.test(text.trim()) ? 'Okay.' : 'Okay! Nothing is waiting for an answer right now. What would you like to do?'); return; }
    if (BR && BR.cloudOn(brEnv()) && looksLikeChat(text)) { BR.cloudChat(text, brEnv()); return; }   // 2.11: the user's own cloud AI, when turned on
    if (window.PA && PA.converse && looksLikeChat(text)) { PA.converse(text, lastSrc); return; }
    if (BR && BR.fallback(text, brEnv())) return;   // 2.11: plan it with the cloud AI, open the app and navigate, or say honestly what I can't do
    if (!Lr || !Lr.on() || text.length < 3) { say('Sorry, I didn\'t get that. Say “help” to hear what I can do.'); return; }
    if (window.PA && PA.mapToActions && PA.modelReady && PA.modelReady()) {
      $('#liveText').textContent = 'Thinking about “' + text + '”…';
      PA.mapToActions(text, function (steps) {
        var c0 = steps ? checkSteps(steps) : null;
        if (c0 && c0.ok.length && !c0.bad.length) {
          ask(unknownLead(text) + 'Did you mean ' + Lr.describe({ steps: c0.ok }) + '? Say yes and I\'ll remember it, or tell me what to do instead.', { confirm: true,
            yes: function () { confirmedSave(text, c0.ok, 'llm'); },
            no: function () { teachDialog(text, true); } });
        } else teachDialog(text);
      });
      return;
    }
    teachDialog(text);
  }
  // 1.9 self-reflection: the second time the same phrase isn't understood, say so and offer to learn it
  function unknownLead(phrase) {
    var nU = window.PPSelf && PPSelf.unknownCount ? PPSelf.unknownCount(phrase) : 0;
    return nU >= 2 ? 'I keep mishearing “' + phrase + '”. That\'s ' + nU + ' times I didn\'t understand it. Should I learn what it means? ' : 'I don\'t know “' + phrase + '” yet. ';
  }
  function teachDialog(phrase, again) {
    ask((again ? 'Okay. ' : unknownLead(phrase)) + 'What should I do when you say that? You can give me a few steps, like “turn on do not disturb and then set volume to 20”. Or say never mind.', { answer: function (a) {
      if (NOPE.test(a.trim())) { say('Okay, I\'ll leave it.'); return; }
      var steps = Lr.splitSteps(a), c0 = checkSteps(steps);
      if (!steps.length || c0.bad.length) {
        if (again) { say('I still can\'t do “' + (c0.bad[0] || a) + '”. Try commands from the help list, and teach me again with “learn a new command”.'); return; }
        ask('I can\'t do “' + (c0.bad[0] || a) + '” on its own. Tell me in simple commands, like “flashlight on” or “open Spotify”.', { answer: function (b) { if (NOPE.test(b.trim())) { say('Okay, never mind.'); return; } var s2 = Lr.splitSteps(b), c2 = checkSteps(s2); if (!s2.length || c2.bad.length) say('Sorry, I still can\'t do “' + (c2.bad[0] || b) + '”.'); else confirmSave(phrase, s2); } });
        return;
      }
      confirmSave(phrase, steps);
    } });
  }
  function confirmSave(phrase, steps, src) {
    var g = Lr.generalize(phrase, steps), what = g ? Lr.describe({ steps: g.steps, param: true, phrase: g.phrase, example: g.example }) : Lr.describe({ steps: steps });
    ask('So when you say “' + (g ? g.phrase.replace('{x}', '…') : phrase) + '”, I\'ll do ' + what + '. Save it?', { confirm: true, yes: function () { confirmedSave(phrase, steps, src); }, no: function () { say('Okay, I won\'t save it.'); } });
  }
  function confirmedSave(phrase, steps, src) {
    var e = Lr.teachSteps(phrase, steps, { src: src || 'dialog' }); renderLearn();
    if (!e) { say('Hmm, I couldn\'t save that.'); return; }
    N.logAction && N.logAction('learn', 'Learned the command “' + e.phrase.replace('{x}', '…') + '” (' + (e.steps || []).join(' → ') + ')');
    say('Saved! Doing it now.', function () { var rw = Lr.rewrite(phrase); runSteps(rw.steps || [rw.text], null); });
  }
  function maybeOfferSequence(text) {
    var sg = Lr.recordSeq(text); if (!sg) return;
    setTimeout(function () {
      if (pending) return;
      Lr.seqDecided(sg.key);
      ask('You often do ' + Lr.describe({ steps: sg.steps }) + ' together. Want me to make that one command? Tell me what to call it, or say no.', { answer: function (a) {
        if (NOPE.test(a.trim())) { say('Okay, I won\'t ask about that again.'); return; }
        // a real command isn't a name: skip the offer and just do it
        var pr = P.parse(a, new Date()); if ((!/^(unknown|empty)$/.test(pr.intent) && !/^(call|name) it\b/i.test(a)) || (Lr && Lr.find(a))) { handleText(a, 'typed'); return; }
        var name = a.replace(/^(?:call it|name it|let'?s call it|how about|maybe)\s+/i, '').replace(/[“”"]/g, '').trim();
        if (!name) { say('Okay, never mind.'); return; }
        confirmSave(name, sg.steps, 'sequence');
      } });
    }, 1200);
  }
  function manageCommand(text) {
    var m = Lr.parseManage(text); if (!m) return false;
    if (m.op === 'list') {
      var cs = Lr.commands();
      if (!cs.length) { say('You haven\'t taught me any commands yet. Say “learn a new command”, or just say something I don\'t know and I\'ll ask what it should do.'); return true; }
      say('You\'ve taught me ' + cs.length + ' command' + (cs.length === 1 ? '' : 's') + ': ' + cs.slice(0, 5).map(function (e) { return '“' + e.phrase.replace('{x}', '…') + '”'; }).join(', ') + (cs.length > 5 ? ' and more' : '') + '. They\'re on the What I\'ve learned screen.', null, { label: 'Open What I\'ve learned', run: function () { showTab('learn'); } });
      return true;
    }
    if (m.op === 'forget_last') { var l = Lr.lastCommand(); if (!l) { say('I\'m not sure which command you mean. Say “forget the command” and its name.'); return true; } Lr.forgetAlias(l.phrase); renderLearn(); say('Okay, I forgot “' + l.phrase.replace('{x}', '…') + '”.'); return true; }
    if (m.op === 'forget') { var k = Lr.forgetAlias(m.phrase); renderLearn(); say(k ? 'Okay, I forgot “' + String(k).replace('{x}', '…') + '”.' : 'I don\'t have a command called “' + m.phrase + '”.'); return true; }
    if (m.op === 'learn') {
      ask('Sure! What will you say?', { answer: function (ph) {
        if (NOPE.test(ph.trim())) { say('Okay.'); return; }
        ph = ph.replace(/^(?:when i say|i'?ll say|say)\s+/i, '').replace(/[“”"]/g, '').trim();
        ask('And what should I do when you say “' + ph + '”? You can give me a few steps.', { answer: function (a) {
          var steps = Lr.splitSteps(a), c0 = checkSteps(steps);
          if (!steps.length || c0.bad.length) { say('I can\'t do “' + (c0.bad[0] || a) + '” yet. Try commands from the help list.'); return; }
          confirmSave(ph, steps);
        } });
      } });
      return true;
    }
    if (m.op === 'edit') {
      var e0 = Lr.find(m.phrase); if (!e0) { say('I don\'t have a command called “' + m.phrase + '”.'); return true; }
      var doEdit = function (a) { var steps = Lr.splitSteps(a), c0 = checkSteps(steps); if (!steps.length || c0.bad.length) { say('I can\'t do “' + (c0.bad[0] || a) + '”.'); return; } Lr.forgetAlias(e0.phrase); confirmSave(m.phrase, steps); };
      if (m.steps) doEdit(m.steps); else ask('What should “' + e0.phrase.replace('{x}', '…') + '” do instead? Right now it does ' + Lr.describe(e0) + '.', { answer: doEdit });
      return true;
    }
    return false;
  }
  var LEARNED_Q = /^(?:what (?:have|did) you (?:learn(?:ed|t)?)|show (?:me )?what you(?:'ve| have)? learn(?:ed|t)|open what i'?ve learned)\b/i;
  function learnCommand(text, meant) {
    if (LEARNED_Q.test(String(text).trim())) {
      var s0 = Lr.summary(); showTab('learn'); renderLearn();
      say('I know ' + s0.phrases + ' phrase' + (s0.phrases === 1 ? '' : 's') + ', ' + s0.facts + ' thing' + (s0.facts === 1 ? '' : 's') + ' you asked me to remember, ' + s0.corrections + ' correction' + (s0.corrections === 1 ? '' : 's') + ' and your top ' + s0.contacts + ' contact' + (s0.contacts === 1 ? '' : 's') + '. It\'s all on this screen.');
      return true;
    }
    var t = Lr.parseTeach(text);
    if (t && t.forget) { say(Lr.forgetAlias(t.forget) ? 'Okay, I forgot the phrase “' + t.forget + '”.' : 'I don\'t have a phrase “' + t.forget + '”.'); renderLearn(); return true; }
    if (t) {
      var tsteps = Lr.splitSteps(t.command), tc = checkSteps(tsteps);
      if (!tsteps.length || tc.bad.length) { say('I don\'t know how to do “' + (tc.bad[0] || t.command) + '” yet, so I can\'t link “' + t.phrase + '” to it. Try a command from the help list.'); return true; }
      var te = Lr.teachSteps(t.phrase, tsteps, { src: 'taught' }); renderLearn();
      if (N.logAction) N.logAction('learn', 'Learned the command “' + te.phrase.replace('{x}', '…') + '”');
      say('Got it. When you say “' + te.phrase.replace('{x}', '…') + '”, I\'ll do ' + Lr.describe(te) + '.'); return true;
    }
    var m = Lr.parseRemember(text);
    if (m && m.list) {
      var f = Lr.state().facts, sm = Lr.summary();
      say(f.length ? 'You asked me to remember: ' + f.slice(-5).map(function (x) { return x.text; }).join('; ') + '.' : 'You haven\'t asked me to remember anything yet. Say “remember that…”.');
      logMsg('bot', 'I also learned ' + sm.phrases + ' phrase' + (sm.phrases === 1 ? '' : 's') + ', ' + sm.corrections + ' correction' + (sm.corrections === 1 ? '' : 's') + ' and which contacts you use most.', { label: 'Open What I\'ve learned', run: function () { showTab('learn'); } });
      return true;
    }
    if (m && m.forget) { var n = Lr.forgetFact(m.forget); say(n ? 'Okay, I forgot that.' : 'I couldn\'t find that in what you asked me to remember.'); renderLearn(); return true; }
    if (m && m.fact) { Lr.addFact(m.fact); renderLearn(); say('Okay, I\'ll remember that ' + m.fact.replace(/\bmy\b/gi, 'your').replace(/\bI am\b/g, 'you are').replace(/\bI\b/g, 'you') + '.'); return true; }
    if (meant) {
      var le = lastExec; if (!le || Date.now() - le.t > 120000) return false;
      var mr = P.parse(meant, new Date());
      if ((le.r.intent === 'call' || le.r.intent === 'text') && le.r.contact) {
        var who = (mr.intent === 'call' || mr.intent === 'text') ? mr.contact : meant;
        var cs = loadContacts() || [], best = P.matchContact(who, cs)[0];
        if (best) {
          Lr.correct('contact', le.r.contact, best.name); renderLearn(); if (window.PPSelf) PPSelf.corrected(le.text, meant);
          var r2 = {}; for (var k in le.r) r2[k] = le.r[k]; r2.contact = best.name; if (mr.intent === 'call' || mr.intent === 'text') { r2.intent = mr.intent; if (mr.message) r2.message = mr.message; }
          toast('Learned: “' + le.r.contact + '” → ' + best.name);
          lastExec = { text: le.text, r: r2, t: Date.now() }; exec(r2); return true;
        }
      }
      Lr.correct('phrase', le.text, meant); renderLearn(); if (window.PPSelf) PPSelf.corrected(le.text, meant);
      toast('Learned: “' + le.text + '” → “' + meant + '”');
      run1(meant, meant); return true;
    }
    return false;
  }
  function maybeSuggestHabit(r, text) {
    var c = Lr.canon(r, text); if (!c || !Lr.on()) return;
    var s = Lr.findHabits().filter(function (h) { return h.k === c.k; })[0]; if (!s) return;
    setTimeout(function () {
      if (pending || listening) return;
      Lr.decide(s.k, 'asked');
      ask(Lr.suggestText(s), { confirm: true, yes: function () { acceptHabit(s); }, no: function () { Lr.decide(s.k, 'declined'); renderLearn(); say('Okay, I won\'t suggest that again.'); } });
    }, 2600);
  }
  function acceptHabit(s) {
    var ok = N.addRoutine && N.addRoutine(JSON.stringify({ cmd: s.cmd, at: s.at, weekdays: !!s.weekdays, action: s.action, k: s.k }));
    Lr.decide(s.k, ok ? 'accepted' : 'asked'); renderLearn();
    say(ok ? 'Done. Every ' + (s.weekdays ? 'weekday' : 'day') + ' at ' + s.when + ' Autopilot will ' + (s.action ? 'do “' + s.cmd.replace(/ percent$/, '%') + '”' : 'remind you to “' + s.cmd + '”') + '. You can remove it in What I\'ve learned.' : 'Sorry, I couldn\'t save that routine.');
  }
  function renderLearn() {
    if (!Lr || !$('#lnFacts')) return;
    var st = Lr.state(), sm = Lr.summary();
    var item = function (txt, sub, sec, key, edit) { return '<div class="it"><div class="tx">' + txt + (sub ? '<br><small>' + sub + '</small>' : '') + '</div>' + (edit ? '<button class="ed" data-edit="' + esc(key) + '">Edit</button>' : '') + '<button class="x" title="Delete" data-sec="' + sec + '" data-key="' + esc(key) + '">✕</button></div>'; };
    var none = function (t) { return '<div class="muted small">' + t + '</div>'; };
    $('#optLearn').checked = Lr.on();
    $('#lnSummary').textContent = sm.facts + ' memories · ' + sm.phrases + ' commands · ' + sm.corrections + ' corrections · ' + sm.contacts + ' contacts ranked · ' + sm.habits + ' commands seen' + (Lr.on() ? '' : ' · learning paused');
    if ($('#lnSetupSum')) $('#lnSetupSum').textContent = (Lr.on() ? 'Learning on. ' : 'Learning paused. ') + sm.facts + ' memories, ' + sm.phrases + ' phrases, ' + sm.corrections + ' corrections. Stored only on this phone.';
    $('#lnFacts').innerHTML = st.facts.length ? st.facts.slice().reverse().map(function (f) { return item(esc(f.text), new Date(f.t).toLocaleDateString(), 'facts', f.id, true); }).join('') : none('Nothing yet.');
    var al = Object.keys(st.aliases).map(function (k) { return st.aliases[k]; });
    $('#lnPhrases').innerHTML = al.length ? al.map(function (a) {
      var steps = a.steps || [a.command], ph = a.phrase.replace('{x}', '…');
      var body = steps.length > 1 ? steps.map(function (x, i) { return (i + 1) + '. ' + esc(x.replace(/\{x\}/g, '…')); }).join('<br>') : esc(steps[0].replace(/\{x\}/g, '…'));
      var how = a.src === 'watch' ? 'you showed me (watch me)' : a.src === 'llm' ? 'suggested by the AI, you confirmed' : a.src === 'sequence' ? 'from something you do often' : a.src === 'dialog' ? 'taught in conversation' : a.taught ? 'you taught me' : 'learned from use';
      return item('“' + esc(ph) + '” → ' + body, how + (a.param ? ' · works with any name/place, e.g. “' + esc(a.phrase.replace('{x}', a.example || 'Mom')) + '”' : '') + (a.n ? ' · used ' + a.n + '×' : ''), 'aliases', a.phrase);
    }).join('') : none('No commands yet. Say something I don\'t know and I\'ll ask what it should do.');
    var co = Object.keys(st.corrections).map(function (k) { return [k, st.corrections[k]]; });
    $('#lnCorr').innerHTML = co.length ? co.map(function (e) { return item((e[1].kind === 'contact' ? '“' + esc(e[1].from) + '” means ' : 'Heard “' + esc(e[1].from) + '” → ') + esc(e[1].to), e[1].kind === 'contact' ? 'contact' : 'command', 'corrections', e[0]); }).join('') : none('No corrections yet.');
    var cs = Object.keys(st.contacts).map(function (k) { return [k, st.contacts[k]]; }).sort(function (a, b) { return b[1].n - a[1].n; }).slice(0, 8);
    $('#lnContacts').innerHTML = cs.length ? cs.map(function (e) { return item(esc(e[0]), e[1].n + ' call' + (e[1].n === 1 ? '' : 's') + '/texts · last ' + new Date(e[1].last).toLocaleDateString(), 'contacts', e[0]); }).join('') : none('No calls or texts through Wonder Assistant yet.');
    var hs = Lr.findHabits();
    $('#lnHabits').innerHTML = hs.length ? hs.map(function (h) { return '<div class="sug">' + esc(Lr.suggestText(h)) + '<div class="row2"><button class="btn sm ok" data-acc="' + esc(h.k) + '">Yes, make it a routine</button><button class="btn sm ghost" data-dec="' + esc(h.k) + '">No thanks</button></div></div>'; }).join('') : none('No habits spotted yet (I need the same thing around the same time on 3 days).');
    var rs = J(N.routines ? N.routines() : '[]') || [];
    $('#lnRoutines').innerHTML = rs.map(function (r) { return item('Every ' + (r.weekdays ? 'weekday' : 'day') + ' at ' + r.at + ': ' + esc(r.cmd), r.action ? 'Autopilot does it' : 'Autopilot reminds you', 'routine', r.id); }).join('');
    var tu = J(N.learnedTuning ? N.learnedTuning() : '{}') || {};
    var tl = [];
    if (tu.lowbatt_dim != null) tl.push(item('Low-battery dim: ' + (tu.lowbatt_dim >= 100 ? 'off' : tu.lowbatt_dim + '%'), tu.ov_lowbatt ? 'you undid it ' + tu.ov_lowbatt + '×' + (tu.lowbatt_dim !== 30 ? ' (default 30%)' : '') : 'default', 'tuning', 'lowbatt'));
    if (tu.heat_dim != null) tl.push(item('Overheat dim: ' + (tu.heat_dim >= 100 ? 'off' : tu.heat_dim + '%'), tu.ov_heat ? 'you undid it ' + tu.ov_heat + '×' : 'default', 'tuning', 'heat'));
    if (tu.night_media != null) tl.push(item('Night media volume cap: ' + tu.night_media + '%', tu.ov_night ? 'you raised it ' + tu.ov_night + '×' : 'default 30%', 'tuning', 'night'));
    $('#lnTuning').innerHTML = tl.join('') || none('Nothing adjusted.');
  }
  function learnHandlers() {
    if (!Lr || !$('#tab-learn')) return;
    $('#lnOpen').onclick = function () { showTab('learn'); };
    $('#lnBack').onclick = function () { showTab('setup'); };
    $('#optLearn').onchange = function () { Lr.setOn(this.checked); if (N.setLearning) N.setLearning(this.checked); renderLearn(); toast(this.checked ? 'Learning on' : 'Learning paused: nothing new is recorded'); };
    $('#lnFactForm').onsubmit = function (e) { e.preventDefault(); var v = $('#lnFactIn').value.trim(); if (v) { Lr.addFact(v); $('#lnFactIn').value = ''; renderLearn(); } };
    $('#lnPhraseForm').onsubmit = function (e) { e.preventDefault(); var a = $('#lnPhraseIn').value.trim(), b = $('#lnCmdIn').value.trim(); if (!a || !b) return; var stp = Lr.splitSteps(b), ck = checkSteps(stp); if (!stp.length || ck.bad.length) { toast('I don\'t know the command “' + (ck.bad[0] || b) + '”'); return; } Lr.teachSteps(a, stp, { src: 'taught' }); $('#lnPhraseIn').value = $('#lnCmdIn').value = ''; renderLearn(); };
    $('#tab-learn').addEventListener('click', function (e) {
      var t = e.target, d = t.dataset || {};
      if (d.sec) {
        if (d.sec === 'routine') { N.removeRoutine(d.key); }
        else if (d.sec === 'tuning') { N.resetTuning(); }
        else Lr.remove(d.sec, d.key);
        renderLearn();
      } else if (d.edit) {
        var f = Lr.state().facts.filter(function (x) { return x.id === d.edit; })[0]; if (!f) return;
        var row = t.parentNode; row.innerHTML = '<input class="tx" style="background:#0b1220;color:inherit;border:1px solid var(--line);border-radius:8px;padding:6px" value="' + esc(f.text) + '"><button class="btn sm">Save</button>';
        row.querySelector('button').onclick = function () { Lr.editFact(f.id, row.querySelector('input').value); renderLearn(); };
      } else if (d.acc) { var h = Lr.findHabits().filter(function (x) { return x.k === d.acc; })[0]; if (h) acceptHabit(h); }
      else if (d.dec) { Lr.decide(d.dec, 'declined'); renderLearn(); }
    });
    $('#lnExport').onclick = function () {
      var name = N.exportLearned ? N.exportLearned(Lr.exportJson(J(N.learnedTuning ? N.learnedTuning() : '{}'))) : '';
      $('#lnMsg').textContent = name ? 'Saved to ' + name + ' on this phone.' : 'Couldn\'t save the file.';
    };
    var armed = 0;
    $('#lnReset').onclick = function () {
      if (Date.now() - armed > 4000) { armed = Date.now(); $('#lnReset').textContent = 'Tap again to erase'; setTimeout(function () { $('#lnReset').textContent = 'Reset everything'; }, 4000); return; }
      Lr.reset(); if (N.resetTuning) N.resetTuning(); $('#lnReset').textContent = 'Reset everything'; $('#lnMsg').textContent = 'Everything I learned was erased.'; renderLearn();
    };
    if (N.setLearning) N.setLearning(Lr.on());
    renderLearn();
  }
  window.PP_learnCommand = function (t) { return Lr && (LEARNED_Q.test(String(t).trim()) || Lr.parseTeach(t) || Lr.parseRemember(t) || Lr.parseMeant(t)); };

  function needContacts(then) {
    ensurePerm('contacts', function (ok) {
      if (!ok && !grants().contacts) { say('I need access to your contacts to find who to call or text. You can allow it in Setup.'); return; }
      contacts = null; var cs = loadContacts();
      if (!cs) { say('I can\'t read your contacts yet. Please allow Contacts in Setup.'); return; }
      then(cs);
    });
  }
  // ---------- auto-confirm (texts & calls) ----------
  function autoOn(kind) { var g = activeGate(); if (g && (g.action === 'ask' || g.score < 0.85)) return false; return kind === 'sms' ? !!(opts.autoText && grants().sms) : !!(opts.autoCall && grants().call); }
  /** Find the contact; when auto-confirm is on, ask if the match is ambiguous or weak instead of guessing. */
  function resolveContact(name, kind, cs, auto, then) {
    var m = P.matchContact(name, cs, kind);
    if (Lr) m = Lr.rankContacts(name, m);
    if (!m.length) { say('I couldn\'t find ' + name + ' in your contacts.'); return; }
    if (!auto) { then(m[0]); return; }
    var ce = C.certainty(m);
    if (ce.sure) { then(m[0]); return; }
    if (ce.low) { confirmThen('Did you mean ' + m[0].name + (m[0].type ? ', ' + m[0].type : '') + '?', function () { if (Lr) Lr.correct('contact', name, m[0].name); then(m[0]); }); return; }
    var labels = ce.choices.map(function (c) { return C.choiceLabel(c, ce.numbers); });
    ask((ce.numbers ? 'Which number for ' + ce.choices[0].name + ': ' : 'Which one: ') + C.listOr(labels) + '?', { answer: function (t) {
      var c = C.pickChoice(t, ce.choices);
      if (c && Lr && !ce.numbers) Lr.correct('contact', name, c.name);
      if (c) then(c); else say('Sorry, I didn\'t catch which one, so I didn\'t ' + (kind === 'sms' ? 'send anything.' : 'call anyone.'));
    } });
  }
  function acHistory(entry) {
    var h = J(localStorage.getItem('pp_autoconf')) || [];
    if (entry) { h.push(entry); h = h.slice(-20); localStorage.setItem('pp_autoconf', JSON.stringify(h)); }
    return h;
  }
  function renderAcHist() {
    var h = acHistory().slice(-6).reverse(), el = $('#acHist'); if (!el) return;
    el.innerHTML = h.length ? h.map(function (e) { var d = new Date(e.t); return '<div class="lg"><span class="li">' + (e.kind === 'sms' ? '✉️' : '📞') + '</span><div><small>' + d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + (e.status ? ' · ' + e.status : '') + '</small><div>' + esc(e.msg) + '</div></div></div>'; }).join('') : '<div class="muted small">Nothing auto-sent yet.</div>';
  }
  /** Read back, count down (cancel with "stop"/"cancel"/"no" or the Cancel button), then send / dial. */
  function autoCountdown(kind, ct, msg) {
    var secs = Math.max(0, Math.min(10, +opts.autoDelay || 0)), left = secs, timer = null, done = false;
    var who = ct.name + (ct.type && kind === 'call' ? ', ' + ct.type : '');
    var head = kind === 'sms' ? 'Texting ' + ct.name + ': “' + msg + '”' : 'Calling ' + who;
    var verb = kind === 'sms' ? 'Sending' : 'Calling';
    var p = { countdown: true, kind: kind };
    var show = function () { $('#confirmQ').textContent = head + (left > 0 ? ' · ' + verb.toLowerCase() + ' in ' + left + '…' : ''); };
    p.stopTimer = function () { if (timer) clearInterval(timer); timer = null; };
    p.fire = function () {
      if (done) return; done = true; p.stopTimer();
      if (pending === p) clearPending();
      if (listening) { N.stopListening(); listening = false; setMicUi(false); }
      if (kind === 'sms') {
        var r = N.smsTo(ct.number, msg, true, ct.name);
        if (r === 'sent') { if (Dg) Dg.person('text', ct.name, msg); if (Lr) Lr.useContact(ct.name); N.logAction('autoconfirm', 'Auto-sent text to ' + ct.name + ': “' + msg + '”'); acHistory({ t: Date.now(), kind: 'sms', msg: 'Text to ' + ct.name + ': “' + msg + '”', to: ct.number, status: 'sending' }); renderAcHist(); say('Sent to ' + ct.name + '.'); }
        else say(r === 'compose' ? 'I couldn\'t send it directly, so your text to ' + ct.name + ' is ready in Messages. Tap send.' : 'Sorry, I could not send the text.');
      } else {
        var rc = N.call(ct.number);
        if (rc === 'calling') { if (Dg) Dg.person('call', ct.name); if (Lr) Lr.useContact(ct.name); N.logAction('autoconfirm', 'Auto-called ' + who); acHistory({ t: Date.now(), kind: 'call', msg: 'Called ' + who, to: ct.number, status: 'dialed' }); renderAcHist(); logMsg('bot', 'Calling ' + who + '.'); $('#liveText').textContent = 'Calling ' + who + '.'; }
        else say(rc === 'dialer' ? 'I opened the dialer for ' + ct.name + '. Tap call.' : 'Sorry, I could not start the call.');
      }
    };
    p.cancel = function (spoken) {
      if (done) return; done = true; p.stopTimer();
      if (pending === p) clearPending();
      if (listening && curMode === 'confirm') { N.stopListening(); listening = false; setMicUi(false); }
      N.logAction('autoconfirm', 'Cancelled auto-' + (kind === 'sms' ? 'text to ' : 'call to ') + ct.name);
      if (spoken !== false) say(kind === 'sms' ? 'Okay, I didn\'t send it.' : 'Okay, call cancelled.');
    };
    pending = p;
    $('#cYes').textContent = kind === 'sms' ? 'Send now' : 'Call now'; $('#cNo').textContent = 'Cancel';
    show(); $('#confirmBox').classList.remove('hidden');
    if (capture) {   // Assistant tab: the chat reads it back; count down from now (plus time to read it out)
      capture(head + (secs ? '. ' + verb + ' in ' + secs + ' seconds. Say stop to cancel.' : '.'), null, !!secs);
      if (!secs) { setTimeout(p.fire, 200); return; }
      left = secs + Math.ceil(head.split(' ').length * 0.4) + 3;
      timer = setInterval(function () { left--; if (pending !== p) { p.stopTimer(); return; } show(); if (left <= 0) p.fire(); }, 1000);
      return;
    }
    say(head + (secs ? '. ' + verb + ' in ' + secs + ' second' + (secs === 1 ? '' : 's') + '. Say stop to cancel.' : '.'), function () {
      if (done || pending !== p) return;
      if (!secs) { p.fire(); return; }
      if (lastSrc === 'voice' && !handsFree) listen('confirm');
      timer = setInterval(function () { left--; if (pending !== p) { p.stopTimer(); return; } show(); if (left <= 0) p.fire(); }, 1000);
    });
  }
  window.PP_autoCountdown = autoCountdown;
  function pickContact(name, kind, cs) { var m = P.matchContact(name, cs, kind); return m.length ? m[0] : null; }
  function placeCall(number, who) {
    var go = function () { var r = N.call(number); if (Dg && r !== 'failed') Dg.person('call', who); if (Lr && r !== 'failed' && who !== number) Lr.useContact(who); say(r === 'calling' ? 'Calling ' + who + '.' : r === 'dialer' ? 'I opened the dialer for ' + who + '. Tap call. Allow Phone calls in Setup to call straight away.' : 'Sorry, I could not start the call.'); };
    if (!grants().call) ensurePerm('call', function () { refresh(); go(); }); else go();
  }
  function sendText(c, msg) {
    var direct = opts.directSms && grants().sms;
    var r = N.sms(c.number, msg, !!direct); if (Dg && r !== 'failed') Dg.person('text', c.name, msg); if (Lr && r !== 'failed') Lr.useContact(c.name);
    say(r === 'sent' ? 'Sent to ' + c.name + '.' : r === 'compose' ? 'Your text to ' + c.name + ' is ready in Messages. Tap send.' : 'Sorry, I could not open Messages.');
  }

  // ---------- 1.5: Spotify / any app (shared with the mini panel in apps.js) ----------
  function appsEnv() {
    return { N: N, where: 'main', src: lastSrc,
      say: function (t, grant, brief) { var act = null; if (grant === 'a11y') act = { label: 'Fix Voice navigation', run: function () { if (window.PPNav) PPNav.fix(true); else showTab('setup'); } }; else if (grant) act = grantAction(grant === 'notifListener' ? 'Allow the notification reader' : 'Allow', grant); say(t, null, act); },
      note: function (t) { if (capture) { capture(t); return; } logMsg('bot', t); $('#liveText').textContent = t; },
      confirm: function (q, yes, no) { ask(q, { confirm: true, yes: yes, no: no }); },
      ask: function (q, fn) { ask(q, { answer: fn }); },
      apps: loadApps, contacts: function (cb) { needContacts(cb); },
      toBack: function () { N.toBackground(); }, origCase: origCase, logAction: function (r0, m) { if (N.logAction) N.logAction(r0, m); } };
  }
  window.PP_appsEnv = appsEnv;
  function exec(r) {
    var c = S ? S.controls : null, res;
    if (window.PPApps && PPApps.exec(r, appsEnv())) return;
    if ((r.intent === 'screen' || r.intent === 'agent') && r.weak) { onUnknown((lastExec && lastExec.text) || r.text, r); return; }
    switch (r.intent) {
      case 'empty': return;
      case 'not_for_me': {
        var pe = prevExec && Date.now() - prevExec.t < 180000 ? prevExec.text : (J(N.noiseState ? N.noiseState() : '{}') || {}).lastHeard || '';
        if (pending && pending.countdown) pending.cancel(false); clearPending(); N.endFollowUp();
        if (N.notForMe) N.notForMe(pe || '');
        var sv1 = lastSrc; lastSrc = 'typed'; say('Sorry about that. I\'ll be pickier' + (pe ? ' about “' + pe + '”' : '') + ' and wait for “' + wakeName() + '”.'); lastSrc = sv1;
        if (bgSession) { bgSession = false; setTimeout(function () { if (!pending && !listening) N.toBackground(); }, 1800); }
        return;
      }
      case 'self': selfSaying = true; try { if (window.PPSelf) PPSelf.run(r, say); else say('I\'m Wonder Assistant, an assistant app on your phone.'); } finally { selfSaying = false; } return;
      case 'help': say('Here is what you can say. You can also tap any example.'); showTab('voice'); $('#helpList').scrollIntoView({ behavior: 'smooth' }); return;
      case 'cancel': N.stopSpeaking(); clearPending(); N.endFollowUp(); if (N.agentStop && (J(N.agentState()) || {}).running) N.agentStop(); if (lastSrc === 'voice') { var sv = lastSrc; lastSrc = 'typed'; say('Okay.'); lastSrc = sv; } else say('Okay.'); return;
      case 'bubble': if (window.PPNav) PPNav.bubble(!!r.on, true); return;
      case 'nav_status': if (window.PPNav) PPNav.statusSay(); return;
      case 'nav_fix': if (window.PPNav) PPNav.fix(true); return;
      case 'bg': { if (window.PPBgUI) PPBgUI.run(r, function (t) { if (t) say(t); }); else say('Backgrounds need the app to finish loading.'); return; }
      case 'voice': { if (window.PPVoiceUI) PPVoiceUI.run(r, function (t) { if (t) say(t); }); else say('Voice options need the app to finish loading.'); return; }
      case 'handsfree': { var src0 = lastSrc; if (!r.on) lastSrc = 'typed'; setHandsFree(!!r.on, src0); lastSrc = src0; return; }
      case 'open_app': {
        var a = P.matchApp(r.app, loadApps());
        if (a && N.openApp(a.pkg)) say('Opening ' + a.label + '.');
        else if (/^settings?$/.test(r.app)) { N.panel('settings'); say('Opening Settings.'); }
        else say('I couldn\'t find an app called ' + r.app + '.');
        return;
      }
      case 'call':
        if (needUnlock('make the call', function () { exec(r); })) return;
        if (r.number) { if (autoOn('call')) autoCountdown('call', { name: r.number.split('').join(' '), number: r.number, type: '' }); else confirmThen('Call ' + r.number.split('').join(' ') + '?', function () { placeCall(r.number, r.number); }); return; }
        needContacts(function (cs) {
          var auto = autoOn('call');
          resolveContact(r.contact, r.kind, cs, auto, function (ct) {
            if (auto) autoCountdown('call', ct);
            else confirmThen('Call ' + ct.name + (ct.type ? ', ' + ct.type : '') + '?', function () { placeCall(ct.number, ct.name); });
          });
        });
        return;
      case 'text':
        if (needUnlock('send the text', function () { exec(r); })) return;
        needContacts(function (cs) {
          var who = r.contact, msg = r.message;
          if (!who) { var sp = P.splitContactMessage(r.rest, cs); who = sp.contact; msg = sp.message; }
          if (!who) { say('Who should I text?'); return; }
          var auto = autoOn('sms');
          resolveContact(who, '', cs, auto, function (ct) {
            var conf = function (m) { m = origCase(m); if (autoOn('sms')) autoCountdown('sms', ct, m); else confirmThen('Send to ' + ct.name + ': “' + m + '”?', function () { sendText(ct, m); }); };
            if (!msg) ask('What should the message to ' + ct.name + ' say?', { answer: function (t) { lastRaw = t; conf(t); } }); else conf(msg);
          });
        });
        return;
      case 'alarm': {
        var setA = function (h, m, lab) { if (N.alarm(h, m, lab || '')) say('Alarm set for ' + P.fmtClock(h, m) + (lab ? ', ' + lab : '') + '.'); else say('I couldn\'t find a clock app to set the alarm.'); };
        if (r.hour == null) ask('What time should I set the alarm for?', { answer: function (t) { var tm = P.parseClock(t, new Date()); if (tm) setA(tm.hour, tm.minute, r.label); else say('Sorry, I didn\'t catch a time.'); } });
        else setA(r.hour, r.minute, r.label);
        return;
      }
      case 'timer': {
        var setT = function (s) { if (N.timer(s, r.label || '')) say('Timer set for ' + P.fmtDuration(s) + (r.label ? ' for ' + r.label : '') + '.'); else say('I couldn\'t find a clock app for the timer.'); };
        if (!r.seconds) ask('For how long?', { answer: function (t) { var s = P.parseDuration(t); if (s) setT(s); else say('Sorry, I didn\'t catch how long.'); } }); else setT(r.seconds);
        return;
      }
      case 'autopilot': case 'autopilot_pause': case 'autopilot_status': case 'autopilot_log':
        say(window.AP ? AP.voice(r) : 'Autopilot isn\'t available.'); return;
      case 'check_updates': {
        var us = J(N.updateState()) || {};
        updWaiter = { t: Date.now() };
        say('Checking for updates. You have version ' + us.current + '.');
        N.checkUpdate(); return;
      }
      case 'night_mode':
        if (N.nightMode) N.nightMode(!!r.on);
        say(r.on ? 'Night mode on. Autopilot is starting night hours now: quieter ringer, Do Not Disturb and lower media volume.' : 'Night mode off. Autopilot restored your sound settings.');
        setTimeout(refresh, 800); return;
      case 'show_alarms': N.showAlarms(); say('Here are your alarms and timers.'); return;
      case 'flashlight': {
        var on = r.on === 'toggle' ? !(c && c.torch) : r.on;
        if (c && !c.hasTorch) { say('This phone doesn\'t have a flashlight I can use.'); return; }
        say(N.torch(on) ? 'Flashlight ' + (on ? 'on.' : 'off.') : 'I couldn\'t switch the flashlight. The camera may be in use.'); setTimeout(refresh, 300); return;
      }
      case 'volume': {
        var sn = { media: 'Media', ring: 'Ring', alarm: 'Alarm', notification: 'Notification', call: 'Call' }[r.stream], v = c.volume[r.stream];
        if (r.action === 'query') { say(sn + ' volume is ' + Math.round(100 * v.cur / v.max) + ' percent.'); return; }
        if (r.action === 'set') res = N.setVolume(r.stream, Math.round(r.pct / 100 * v.max), true);
        else if (r.action === 'up' || r.action === 'down') { res = N.adjustVolume(r.stream, r.action === 'up' ? 1 : -1); N.adjustVolume(r.stream, r.action === 'up' ? 1 : -1); }
        else res = N.mute(r.stream, r.action === 'mute');
        if (res === 'needs_dnd') { say('Android needs Do Not Disturb access before I can change that while your phone is silenced.', null, grantAction('Allow Do Not Disturb access', 'dnd')); return; }
        refresh(); v = S.controls.volume[r.stream];
        say(r.action === 'mute' ? sn + ' muted.' : r.action === 'unmute' ? sn + ' unmuted.' : sn + ' volume ' + Math.round(100 * v.cur / v.max) + ' percent.');
        return;
      }
      case 'brightness': {
        var cur = c.brightness;
        if (r.query) { say('Brightness is ' + Math.round(cur / 2.55) + ' percent' + (c.autoBrightness ? ', auto brightness is on.' : '.')); return; }
        if (r.auto !== undefined) res = N.brightness(cur, r.auto);
        else { var lv = r.pct != null ? Math.max(1, Math.round(r.pct * 2.55)) : Math.max(1, Math.min(255, cur + r.dir * 45)); res = N.brightness(lv, false); cur = lv; }
        var msg = r.auto !== undefined ? 'Auto brightness ' + (r.auto ? 'on.' : 'off.') : 'Brightness ' + Math.round(cur / 2.55) + ' percent.';
        if (res === 'window') say(msg + ' That only applies inside Wonder Assistant until you allow Modify system settings.', null, grantAction('Allow Modify system settings', 'writeSettings'));
        else say(msg);
        setTimeout(refresh, 200); return;
      }
      case 'battery': {
        var b = refresh().battery;
        if (r.ask === 'temp') { var tc = Math.round(b.tempC); say('The battery is ' + tc + ' degrees. ' + (tc >= 45 ? 'That\'s hot: unplug it and close heavy apps.' : tc >= 40 ? 'That\'s warm but OK.' : 'That\'s normal.')); return; }
        say('Battery is at ' + b.pct + ' percent' + (b.status === 5 ? ' and full' : b.charging ? ' and charging' + (b.chargeTimeMs > 0 ? ', full in about ' + spokenMins(b.chargeTimeMs) : '') : '') + '. Temperature ' + Math.round(b.tempC) + ' degrees, health ' + (HEALTH[b.health] || 'unknown').toLowerCase() + '.');
        return;
      }
      case 'storage': { var st = refresh().storage; say('You have ' + gb(st.free) + ' free out of ' + gb(st.total) + '. ' + Math.round(100 * (st.total - st.free) / st.total) + ' percent used.'); return; }
      case 'memory': { var m = refresh().memory; say(gb(m.avail) + ' of ' + gb(m.total) + ' RAM is free' + (m.low ? '. Memory is running low.' : '.')); return; }
      case 'cpu': { var cp = refresh().cpu; say('Your phone has ' + cp.cores + ' CPU cores' + (cp.soc ? ', ' + cp.soc : '') + '.'); return; }
      case 'device': { var d = refresh().device; say('This is a ' + d.maker + ' ' + d.model + ' running Android ' + d.android + '.'); return; }
      case 'network': {
        var n = refresh().network, g = S.grants, t = n.type === 'wifi' ? 'You\'re on Wi-Fi' + (n.wifiLevel != null ? ' with ' + ['very weak', 'weak', 'fair', 'good', 'excellent'][n.wifiLevel] + ' signal' : '') : n.type === 'mobile' ? 'You\'re on mobile data' + (n.carrier ? ' with ' + n.carrier : '') : n.type === 'none' ? 'You\'re offline' : 'You\'re connected';
        t += n.type !== 'none' ? (n.validated ? ' and the internet is working.' : ' but there is no internet.') : '.';
        if (g.usage && n.mobileMonth >= 0) t += ' This month you used ' + gb(n.mobileMonth) + ' of mobile data and ' + gb(n.wifiMonth) + ' on Wi-Fi.';
        say(t, null, g.usage ? null : grantAction('Allow Usage access for data totals', 'usage')); return;
      }
      case 'screen_time': {
        var u = J(N.usage());
        if (!u) { say('I need Usage access to see your screen time.', null, grantAction('Grant Usage Access', 'usage')); return; }
        if (r.app) { var ua = u.filter(function (x) { return x.label.toLowerCase().indexOf(r.app.toLowerCase()) >= 0 || r.app.toLowerCase().indexOf(x.label.toLowerCase()) >= 0; })[0]; say(ua ? 'You\'ve used ' + ua.label + ' for ' + spokenMins(ua.ms) + ' today.' : 'You haven\'t used ' + r.app + ' today.'); return; }
        var tot = u.reduce(function (a, x) { return a + x.ms; }, 0);
        say('Screen time today is ' + spokenMins(tot) + '.' + (u.length ? ' Most used: ' + u.slice(0, 3).map(function (x) { return x.label + ' ' + spokenMins(x.ms); }).join(', ') + '.' : '')); return;
      }
      case 'time': say('It\'s ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'); return;
      case 'date': say('Today is ' + new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) + '.'); return;
      case 'search': if (r.fallback && window.PA && PA.converse && PA.modelReady && PA.modelReady()) { PA.converse((lastExec && lastExec.text) || r.query, lastSrc); return; }
        say(N.webSearch(r.query) ? 'Searching the web for ' + r.query + '.' : 'I couldn\'t open a browser.'); return;
      case 'navigate': say(N.navigate(r.place) ? 'Getting directions to ' + r.place + '.' : 'I couldn\'t open a maps app.'); return;
      case 'play_query': N.openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(r.query)); say('Looking up ' + r.query + ' on YouTube.'); return;
      case 'media': N.media(r.cmd); say({ play: 'Playing.', pause: 'Paused.', next: 'Next track.', previous: 'Previous track.' }[r.cmd] || 'Okay.'); return;
      case 'note': {
        var addNote = function (t) { var ns = getNotes(); ns.push({ text: t, t: Date.now() }); setNotes(ns); say('Noted: ' + t); };
        if (!r.note) ask('What should the note say?', { answer: addNote }); else addNote(r.note);
        return;
      }
      case 'read_notes': { var ns = getNotes(); if (!ns.length) { say('You don\'t have any notes yet.'); return; } var last = ns.slice(-5).reverse(); say('You have ' + ns.length + (ns.length === 1 ? ' note' : ' notes') + '. ' + last.map(function (x, i) { return (i + 1) + ': ' + x.text; }).join('. ') + '.'); return; }
      case 'delete_note': { var ds = getNotes(); if (!ds.length) { say('There are no notes to delete.'); return; } var gone = ds.pop(); setNotes(ds); say('Deleted: ' + gone.text); return; }
      case 'dnd':
        res = N.dnd(r.on);
        if (res === 'needs_dnd') say('Android needs you to allow Do Not Disturb access for Wonder Assistant first.', null, grantAction('Allow Do Not Disturb access', 'dnd'));
        else say('Do Not Disturb ' + (r.on ? 'on.' : 'off.'));
        setTimeout(refresh, 300); return;
      case 'ringer':
        res = N.ringer(r.mode);
        if (res === 'needs_dnd') say('Android needs Do Not Disturb access before I can change the ringer to silent.', null, grantAction('Allow Do Not Disturb access', 'dnd'));
        else say({ silent: 'Silent mode on.', vibrate: 'Vibrate mode on.', normal: 'Sound is back on.' }[r.mode]);
        setTimeout(refresh, 300); return;
      case 'read_notifications': {
        var list = J(N.notifications());
        if (!list) { say('Turn on the Notification reader in Setup first, then ask again.', null, grantAction('Allow notification access', 'notifListener')); return; }
        if (r.filter === 'messages') { list = list.filter(function (x) { return /messag|sms|whatsapp|signal|telegram|messenger|chat|text/i.test(x.app + ' ' + (x.pkg || '')); }); if (!list.length) { say('No new messages.'); return; } }
        if (!list.length) { say('You have no notifications.'); return; }
        say('You have ' + list.length + (list.length === 1 ? ' notification' : ' notifications') + '. ' + list.slice(0, 6).map(function (x) { return (x.app + ': ' + (x.title ? x.title + ', ' : '') + x.text).replace(/[.!?\s]+$/, ''); }).join('. ') + (list.length > 6 ? '. And ' + (list.length - 6) + ' more.' : '.'));
        return;
      }
      case 'global': {
        res = N.globalAction(r.action);
        var label = { home: 'Going home.', back: 'Going back.', recents: 'Here are your recent apps.', notifications: 'Opening notifications.', quick_settings: 'Opening quick settings.', lock: 'Locking the screen.', screenshot: 'Screenshot taken.', scroll_down: 'Scrolling down.', scroll_up: 'Scrolling up.', power_dialog: 'Power menu.', split_screen: 'Split screen.' }[r.action];
        if (res === 'off') say('For that, turn on Voice navigation in Setup. It lets me press Home, Back and other buttons for you.', null, { label: 'Turn on Voice navigation', run: function () { showTab('setup'); } });
        else if (res === 'unsupported') say('Your Android version doesn\'t support that action.');
        else if (res === 'failed') say(r.action.indexOf('scroll') === 0 ? 'There\'s nothing to scroll here.' : 'That didn\'t work.');
        else say(label);
        return;
      }
      case 'wifi': {
        var on2 = r.on === null ? !(S && S.network.wifiOn) : r.on; res = N.wifi(on2);
        say(res === 'ok' ? 'Wi-Fi ' + (on2 ? 'on.' : 'off.') : 'Android doesn\'t let apps switch Wi-Fi by themselves, so I opened the Wi-Fi panel. Tap the switch to turn it ' + (on2 ? 'on.' : 'off.')); return;
      }
      case 'bluetooth': {
        var on3 = r.on === null ? !(S && S.network.btOn) : r.on; res = N.bluetooth(on3);
        say(res === 'ok' ? 'Bluetooth ' + (on3 ? 'on.' : 'off.') : 'Android doesn\'t let apps switch Bluetooth by themselves, so I opened Bluetooth settings for you.'); return;
      }
      case 'panel': {
        var names = { airplane: 'airplane mode', location: 'location', hotspot: 'hotspot', nfc: 'NFC', internet: 'mobile data', settings: 'Settings', sound: 'sound settings', display: 'display settings', battery: 'battery settings', storage: 'storage settings' };
        N.panel(r.name);
        say(r.name === 'settings' || r.on == null ? 'Opening ' + names[r.name] + '.' : 'Android only lets you switch ' + names[r.name] + ' yourself, so I opened it. Tap to turn it ' + (r.on ? 'on.' : 'off.'));
        return;
      }
      case 'rotation':
        res = N.rotationLock(r.locked);
        if (res === 'needs_write_settings') say('I need permission to modify system settings for rotation lock.', null, grantAction('Allow Modify system settings', 'writeSettings'));
        else say(r.locked ? 'Rotation locked.' : 'Auto-rotate on.');
        setTimeout(refresh, 300); return;
      default:
        say('Sorry, I didn\'t get that. Say “help” to hear what I can do.');
    }
  }

  // ---------- speech ----------
  function listen(mode) {
    ensurePerm('mic', function (ok) {
      if (!ok && !grants().mic) { say('I need the microphone to hear you. You can still type commands below.'); return; }
      curMode = mode || 'command'; N.listen(curMode);
    });
  }
  function setMicUi(on, wake) { var m = $('#mic'); m.classList.toggle('on', !!on); m.classList.toggle('wake', !on && !!opts.wake); }
  var ERR = { 1: 'Network timeout. Check your connection.', 2: 'Network problem. Check your connection.', 3: 'Audio problem with the microphone.', 5: '', 6: 'I didn\'t hear anything.', 7: 'I didn\'t catch that. Try again.', 8: 'Voice input is busy. Try again in a moment.', 9: 'Microphone permission is needed.', 11: 'Voice input is busy. Try again.', '-1': 'No speech recognition on this phone. Install or enable the Google app.' };
  function onSpeech(e) {
    if (e.type === 'rms') { $('#micPulse').style.transform = 'scale(' + (1 + Math.max(0, Math.min(10, e.v)) / 18) + ')'; return; }
    if (e.mode === 'assistant') { if (window.PA) PA.onSpeech(e); return; }
    if (e.mode === 'follow' || e.mode === 'free') {
      if (e.type === 'ready') { $('#liveText').textContent = e.mode === 'free' ? 'Hands-free: just talk…' : 'Listening for a follow-up…'; $('#liveText').classList.add('dim'); renderConv(); }
      else if (e.type === 'partial') { if (e.text) { $('#liveText').textContent = e.text; $('#liveText').classList.remove('dim'); } }
      else if (e.type === 'final') { $('#micPulse').style.transform = ''; onConvHeard(e); }
      else if (e.type === 'error') { $('#micPulse').style.transform = ''; if (e.code === 9) { handsFree = false; applyLoop(); } }
      return;
    }
    if (e.mode === 'wake') {
      if (e.type === 'final') {
        var w = P.extractWake(e.text) , alt = (e.alts || []).map(P.extractWake).filter(function (x) { return x.woke; })[0];
        if (!w.woke && alt) w = alt;
        if (e.screenReader && w.woke) { console.log('wake ignored: heard while the screen reader (TalkBack) was talking'); return; }   // 2.9
        if (w.woke && window.PA && PA.active()) { N.vibrate(30); if (w.rest) PA.send(w.rest, 'voice'); else PP.speak('Yes?', function () { N.listen('assistant'); }); return; }
        if (w.woke) { N.vibrate(30); lastSrc = 'voice'; setGate({ action: 'run', score: 0.95 }); if (w.rest) handleText(w.rest, 'voice'); else { say('Yes?', function () { listen('command'); }); } }
      }
      return;
    }
    if (e.type === 'ready') { listening = true; setMicUi(true); $('#liveText').textContent = e.mode === 'confirm' ? (pending && pending.countdown ? 'Say “stop” to cancel…' : 'Say yes or no…') : 'Listening…'; $('#liveText').classList.add('dim'); }
    else if (e.type === 'partial') { if (e.text) { $('#liveText').textContent = e.text; $('#liveText').classList.remove('dim'); } }
    else if (e.type === 'final') { listening = false; setMicUi(false); $('#micPulse').style.transform = ''; handleText(e.text, 'voice'); }
    else if (e.type === 'error') {
      listening = false; setMicUi(false); $('#micPulse').style.transform = '';
      var m = ERR[e.code]; if (m === undefined) m = 'Voice error ' + e.code + '.';
      if (m) { $('#liveText').textContent = m; $('#liveText').classList.add('dim'); }
      if (pending && pending.confirm && (e.code === 6 || e.code === 7)) { /* keep the on-screen Yes/No */ }
    }
  }

  // ---------- native callbacks ----------
  window.PP = {
    // 1.9 self-awareness hooks
    selfCtx: function () { return { learned: Lr ? Lr.summary() : {}, listening: listening, pending: !!pending, thinking: !!(window.PA && PA.busy && PA.busy()) }; },
    teachesUnknowns: function () { return !!(Lr && Lr.on()); },
    selfAsk: function (q, yes, no) { ask(q, { confirm: true, yes: yes, no: no || function () { say('Okay.'); } }); },
    selfAskOpen: function (q, answer) { ask(q, { answer: answer }); },
    selfSay: function (t, action) { selfSaying = true; try { say(t, null, action); } finally { selfSaying = false; } },
    busy: function () { return !!pending || listening; },
    cb: function (ev, data) {
      var d = J(data) || {};
      if (ev === 'speech') onSpeech(d);
      else if (window.PPMind && /^(?:cloudDelta|llm|ability|mindWeb)$/.test(ev) && PPMind.route(ev, d)) return;   // 2.12 requests made by assets/mind.js
      else if (ev === 'cloud') { if (!(window.PPBrain && PPBrain.onCloud(d)) && window.PPBrainUI) PPBrainUI.onCloud(d); }
      else if (ev === 'conv') { followUntil = d.type === 'follow_start' ? Date.now() + d.ms : 0; renderConv();
        if (d.type === 'follow_end' && bgSession && !pending && !handsFree) { bgSession = false; setTimeout(function () { if (!pending && !listening) N.toBackground(); }, 600); } if (d.type === 'follow_end' && !listening) { $('#liveText').textContent = handsFree ? 'Hands-free: just talk…' : opts.wake ? 'Say “Hey Pilot”…' : 'Tap the mic and speak'; $('#liveText').classList.add('dim'); } }
      else if (ev === 'ttsDone') { lastTtsEnd = Date.now(); if (bgSession && !opts.followUp && !pending && !handsFree) { bgSession = false; setTimeout(function () { if (!pending && !listening) N.toBackground(); }, 1500); } var f = ttsCbs[d.id]; delete ttsCbs[d.id]; if (f) f(); }
      else if (ev === 'perms') { refresh(); var cb = permCb; permCb = null; if (cb) cb(Object.keys(d).some(function (k) { return d[k]; })); }
      else if (ev === 'unlock') { var uc = unlockCb; unlockCb = null; if (uc) { if (d.ok) uc(); else say('Okay, I didn\'t do it.'); } }
      else if (ev === 'pause') { if (pending && pending.countdown) pending.cancel(false); }
      else if (ev === 'smsStatus') { var h = acHistory(); for (var i = h.length - 1; i >= 0; i--) if (h[i].kind === 'sms' && h[i].to === d.to && h[i].status === 'sending') { h[i].status = d.ok ? 'sent' : 'failed (' + d.code + ')'; break; } localStorage.setItem('pp_autoconf', JSON.stringify(h)); renderAcHist(); if (!d.ok) say('Your text to ' + (d.name || d.to) + ' failed to send.'); }
      else if (ev === 'resume' && outsideChanges()) { location.reload(); }
      else if (ev === 'resume') { if (PP_speakSync) PP_speakSync(); contacts = null; apps = null; refresh(); if (window.PPMailUI) PPMailUI.render(); renderUsage(); renderUpdate(); syncBgFromNative(); if (N.bgState && opts.bgListen) { var bs = J(N.bgState()) || {}; if (handsFree && bs.mode !== 'free') { handsFree = false; toast('Hands-free turned off while Wonder Assistant was closed'); } } applyLoop(); renderBg(); }
      else if (ev === 'update') { renderUpdate(d); if (updWaiter && /up_to_date|error|needs_permission|confirm|installing|installed|available|ready/.test(d.state)) { var m = updateMsg(d); if (m) { updWaiter = null; say(m); } } }
      else if (ev === 'autopilot') { if (window.AP) AP.onEvent(d); }
      else if (ev === 'mail') { if (window.PPMailUI) PPMailUI.onEvent(d); }
      else if (ev === 'ability') { if (window.PPAbilities) PPAbilities.onEvent(d, abEnv(), false); }
      else if (ev === 'llm') { if (window.PPMailUI && PPMailUI.onLlm(d)) return; if (window.PPCreatorUI && PPCreatorUI.onLlm(d)) return; if (window.PA) PA.onLlm(d); }
      else if (ev === 'web') { if (window.PA) PA.onWeb(d); }
      else if (ev === 'nav') { if (window.PPNav) PPNav.onNav(d); }
      else if (ev === 'music' || ev === 'screen' || ev === 'agent' || ev === 'watch') { if (window.PPApps) PPApps.onEvent(ev, d); }
      else if (ev === 'torch') { if (S) { S.controls.torch = d.on; render(); } }
    },
    back: function () {
      if (!$('#modal').classList.contains('hidden')) { $('#modal').classList.add('hidden'); return true; }
      if (pending) { clearPending(); return true; }
      if (!$('#tab-monitor').classList.contains('active')) { showTab('monitor'); return true; }
      return false;
    },
    run: function (t) { handleText(t, 'typed'); },
    // used by the Assistant tab
    setCapture: function (fn) { capture = fn; },
    hasPending: function () { return !!pending; },
    command: function (text, src) { lastSrc = src || 'typed'; handleText(text, lastSrc); },
    speak: function (text, then) { if (opts.speak) { var id = 'u' + (++ttsSeq); if (then) ttsCbs[id] = then; N.speak(text, id); } else if (then) setTimeout(then, 100); },
    speakOn: function () { return !!opts.speak; },
    ensureMic: function (then) { ensurePerm('mic', then); },
    grants: function () { return grants(); },
    status: function () { return S; }
  };

  // ---------- wiring ----------
  function showTab(t) { if (window.PA) PA.tabChanged(t); $$('.tab').forEach(function (e) { e.classList.toggle('active', e.id === 'tab-' + t); }); $$('.tabs button').forEach(function (e) { e.classList.toggle('active', e.dataset.tab === t); }); window.scrollTo(0, 0); if (t === 'monitor') renderUsage(); if (t === 'autopilot' && window.AP) AP.render(); if (t === 'learn' || t === 'setup') renderLearn(); }
  window.PP.showTab = showTab;
  window.PP.say = function (t, then, action) { say(t, then, action); };
  window.PP.openPendingTab = function () {
    var t = N.takeTab && N.takeTab(); if (!t) return;
    if (t === 'listen') { if (!(window.PA && PA.active())) showTab('voice'); N.stopSpeaking(); lastSrc = 'voice'; if (window.PA && PA.active()) N.listen('assistant'); else listen(pending ? (pending.confirm ? 'confirm' : 'answer') : 'command'); return; }
    if (t === 'self') { if (window.PPSelf) PPSelf.open(); return; }
    if (t === 'voiceclip') { if (window.PPClip) PPClip.open(true); else showTab('voice'); return; }   // 2.2: make a voice from my video   // 1.9: tapped a self-check notification
    if (t === 'heard') {
      var h = J(N.takeHeard && N.takeHeard()) || {}; bgSession = !!h.bg; lastSrc = 'voice';
      if (!(window.PA && PA.active())) showTab('voice');
      if (!h.text) { say('Yes?', function () { listen('command'); }); return; }
      if (!(h.gate && h.gate.action) && h.free) { var jj = C.judge(h.text, 'free', { pending: !!pending, assistant: !!(window.PA && PA.active()) }); if (!jj.ok) { bgSession = false; N.toBackground(); return; } } // no native gate evidence (older path): judge here
      setGate(h.gate && h.gate.action ? h.gate : { action: 'run', score: 0.9 });
      if (h.ask) { didYouMean(h.text); return; }
      lastActivity = Date.now();
      if (window.PA && PA.active() && !pending) PA.send(h.text, 'voice'); else handleText(h.text, 'voice');
      return;
    }
    if (t === 'mail') { showTab('assistant'); if (window.PPMailUI) PPMailUI.focus(); return; }   // 2.6
    if (t === 'navfix') { showTab('setup'); if (window.PPNav) PPNav.focus(); return; }
    if (t === 'watchdone') { showTab('voice'); lastSrc = 'typed'; if (window.PPApps) PPApps.watchDone(appsEnv(), N.takeWatch ? N.takeWatch() : '[]', function (name, steps) { confirmSave(name, steps, 'watch'); }); return; }
    if (t === 'listen_stop') { showTab('voice'); lastSrc = 'typed'; setHandsFree(false, 'tile'); return; }
    showTab(t);
  };
  window.PP.armFollow = armFollow; window.PP.handsFree = function () { return handsFree; };
  $$('.tabs button').forEach(function (b) { b.onclick = function () { showTab(b.dataset.tab); }; });
  $('#mic').onclick = function () { if (listening) { N.stopListening(); listening = false; setMicUi(false); $('#liveText').textContent = 'Tap the mic and speak'; } else { N.stopSpeaking(); lastSrc = 'voice'; listen(pending ? (pending.confirm ? 'confirm' : 'answer') : 'command'); } };
  $('#typeForm').onsubmit = function (e) { e.preventDefault(); var v = $('#typeIn').value; $('#typeIn').value = ''; handleText(v, 'typed'); };
  $('#suggest').onclick = function (e) { if (e.target.tagName === 'BUTTON') handleText(e.target.textContent, 'typed'); };
  $('#helpList').onclick = function (e) { if (e.target.classList.contains('ex')) handleText(e.target.textContent.split(' / ')[0].replace(/…/g, '').trim(), 'typed'); };
  $('#cYes').onclick = function () { handleText('yes', 'typed'); };
  $('#cNo').onclick = function () { handleText('no', 'typed'); };
  // 2.9: talk back (spoken replies) is ONE native setting, shared with the bubble, the floating face and background answers
  function syncSpeak() {
    if (!N.talkBack) return;
    try {
      // (a pre-2.9 page-only "off" is NOT carried over: it only ever silenced the app, often by accident; 2.9 starts with talk back on)
      opts.speak = !!N.talkBack(); saveOpts();
    } catch (e) {}
    if ($('#optSpeak')) $('#optSpeak').checked = opts.speak;
    if ($('#speakHint')) $('#speakHint').textContent = opts.speak ? 'Answers are read out loud after a command or “Hey Pilot”.' : 'Talk back is off: answers appear on screen only.';
    // with talk back off a screen reader (TalkBack) still reads new answers; with it on Wonder Assistant's own voice says them (no double speech)
    var lg = $('#log'); if (lg) lg.setAttribute('aria-live', opts.speak ? 'off' : 'polite');
  }
  function setSpeak(on, quiet) {
    opts.speak = !!on; saveOpts();
    var r = {}; if (N.setTalkBack) { try { r = JSON.parse(N.setTalkBack(!!on)) || {}; } catch (e) {} }
    syncSpeak(); if (!on) N.stopSpeaking();
    return r.say || (on ? 'Okay, talk back is on: I\'ll speak my replies.' : 'Okay, talk back is off: I\'ll answer on screen without speaking.');
  }
  PP_speakSync = syncSpeak;
  syncSpeak();
  $('#optSpeak').onchange = function () { setSpeak(this.checked); toast(this.checked ? 'Talk back on' : 'Talk back off'); };
  $('#speakTest').onclick = function () {
    var hint = $('#speakHint'), id = 'u' + (++ttsSeq), t0 = Date.now(), done = false;
    hint.textContent = 'Speaking a test…';
    ttsCbs[id] = function () { done = true; hint.textContent = '✓ Talk back works (' + Math.round((Date.now() - t0) / 100) / 10 + ' s).' + (opts.speak ? '' : ' Talk back is off: switch it on to hear answers.'); };
    N.speak('Talk back is working. This is how I\'ll answer you.', id);
    setTimeout(function () { if (!done) hint.textContent = 'I couldn\'t finish speaking. Check the media volume, or pick another voice under Voice.'; }, 12000);
  };
  $('#optWake').checked = opts.wake;
  $('#optWake').onchange = function () {
    var el = this;
    if (el.checked) ensurePerm('mic', function (ok) { if (!ok && !grants().mic) { el.checked = false; return; } opts.wake = true; saveOpts(); applyLoop(); setMicUi(false); toast('Say “Hey Pilot” while Wonder Assistant is open'); });
    else { opts.wake = false; saveOpts(); applyLoop(); setMicUi(false); }
  };
  $('#optDirectSms').checked = opts.directSms;
  $('#optDirectSms').onchange = function () { var el = this; opts.directSms = el.checked; saveOpts(); if (el.checked) ensurePerm('sms', function (ok) { if (!ok && !grants().sms) { el.checked = false; opts.directSms = false; saveOpts(); } }); };
  $('#optA11y').onclick = function (e) { e.preventDefault(); showModal('Voice navigation', 'Android will open <b>Accessibility</b> settings. Tap <b>Wonder Assistant voice navigation</b> and switch it on.<br><br>It lets voice commands press Home, Back and Recents, scroll, lock the screen and take screenshots, and (when you ask it to do something in an app) tap, type and scroll for you. Wonder Assistant reads the screen only while doing what you asked, asks before anything that sends, buys, posts or deletes, and never stores or sends your screen content. Turn it off there any time.', function () { N.grant('a11y'); }); };
  $('#optNotif').onclick = function (e) { e.preventDefault(); showModal('Notification reader', 'Android will open <b>Notification access</b>. Switch on <b>Wonder Assistant notification reader</b>.<br><br>Wonder Assistant reads your notifications aloud only when you ask and never stores or sends them. It also lets Wonder Assistant see what is playing and control Spotify and other players (shuffle, repeat, like, seek).', function () { N.grant('notifListener'); }); };
  document.body.addEventListener('click', function (e) {
    var t = e.target.closest('[data-grant],[data-p],[data-panel],[data-media],[data-ga],[data-del]'); if (!t) return;
    if (t.dataset.grant) N.grant(t.dataset.grant);
    else if (t.dataset.p) { if (t.dataset.k === 'rt') ensurePerm(t.dataset.p, function () { refresh(); }); else if (t.dataset.k === 'a11y') $('#optA11y').click(); else if (t.dataset.k === 'notifListener') $('#optNotif').click(); else N.grant(t.dataset.k); }
    else if (t.dataset.panel) N.panel(t.dataset.panel);
    else if (t.dataset.media) N.media(t.dataset.media);
    else if (t.dataset.ga) { var r = N.globalAction(t.dataset.ga); if (r === 'off') { toast('Turn on Voice navigation in Setup first'); showTab('setup'); } else if (r === 'unsupported') toast('Not supported on this Android version'); }
    else if (t.dataset.del != null) { var ns = getNotes(); ns.splice(+t.dataset.del, 1); setNotes(ns); }
  });
  $('#tTorch').onclick = function () { N.torch(!(S && S.controls.torch)); setTimeout(refresh, 250); };
  $('#tDnd').onclick = function () { if (N.dnd(!(S && S.controls.dnd)) === 'needs_dnd') showModal('Do Not Disturb access', 'Android requires you to allow <b>Do Not Disturb access</b> for Wonder Assistant before it can turn DND on or off.', function () { N.grant('dnd'); }); setTimeout(refresh, 250); };
  $('#tRot').onclick = function () { if (N.rotationLock(!(S && S.controls.rotationLocked)) === 'needs_write_settings') showModal('Modify system settings', 'Android requires <b>Modify system settings</b> permission to change rotation lock and brightness.', function () { N.grant('writeSettings'); }); setTimeout(refresh, 250); };
  $('#tWifi').onclick = function () { var r = N.wifi(!(S && S.network.wifiOn)); if (r === 'panel') toast('Android only lets you switch Wi-Fi from this panel'); setTimeout(refresh, 600); };
  $('#tBt').onclick = function () { var r = N.bluetooth(!(S && S.network.btOn)); if (r === 'panel') toast('Android only lets you switch Bluetooth in Settings'); setTimeout(refresh, 600); };
  $$('#ringerSeg button').forEach(function (b) { b.onclick = function () { if (N.ringer(b.dataset.r) === 'needs_dnd') showModal('Do Not Disturb access', 'Silent mode needs <b>Do Not Disturb access</b>.', function () { N.grant('dnd'); }); setTimeout(refresh, 250); }; });
  $$('input[data-vol]').forEach(function (e) {
    e.addEventListener('input', function () { e.dragging = true; e.nextElementSibling.textContent = e.value + '/' + e.max; if (N.setVolume(e.dataset.vol, +e.value, false) === 'needs_dnd') toast('Needs Do Not Disturb access while silenced'); });
    e.addEventListener('change', function () { e.dragging = false; refresh(); });
  });
  var br = $('#bright');
  br.addEventListener('input', function () { br.dragging = true; $('#brightTxt').textContent = Math.round(br.value / 2.55) + '%'; N.brightness(+br.value, false); });
  br.addEventListener('change', function () { br.dragging = false; refresh(); });
  $('#autoBright').onchange = function () { var r = N.brightness(S ? S.controls.brightness : 128, this.checked); if (r === 'window') { this.checked = false; showModal('Modify system settings', 'Auto brightness needs <b>Modify system settings</b> permission.', function () { N.grant('writeSettings'); }); } setTimeout(refresh, 200); };

  // ---------- updates ----------
  function updateMsg(d) {
    switch (d.state) {
      case 'up_to_date': return 'You\'re up to date on Wonder Assistant ' + d.current + '.';
      case 'needs_permission': return 'Version ' + d.latest + ' is downloaded and verified. Allow Wonder Assistant to install updates in Setup (one time), and it will install.';
      case 'confirm': return 'Version ' + d.latest + ' is ready. Tap Update on the system prompt.';
      case 'installing': return 'Installing Wonder Assistant ' + d.latest + '. The app will restart.';
      case 'installed': return 'Wonder Assistant is updated to ' + d.current + '.';
      case 'ready': return 'Wonder Assistant ' + d.latest + ' is downloaded and verified. It will install when you leave the app.';
      case 'available': return 'Wonder Assistant ' + d.latest + ' is available.';
      case 'error': return 'I couldn\'t update: ' + d.detail;
    }
    return null;
  }
  function renderUpdate(d) {
    d = d || J(N.updateState()); if (!d || !$('#updVer')) return;
    $('#updVer').textContent = 'Version ' + d.current + (d.latestCode > d.currentCode ? ' · ' + d.latest + ' available' : '');
    var lbl = { idle: '', checking: 'Checking…', downloading: 'Downloading ' + d.detail + '…', verifying: 'Verifying sha256 and signature…', installing: 'Installing…', ready: d.detail + ' downloaded and verified; installs when you leave the app', up_to_date: 'Up to date', needs_permission: 'Ready to install: allow installs below', confirm: 'Waiting for you to confirm the install', installed: 'Updated', available: d.detail + ' available', error: d.detail };
    $('#updState').textContent = (lbl[d.state] || d.state) + (d.lastCheck ? ' · last checked ' + new Date(d.lastCheck).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
    $('#optAutoUpd').checked = !!d.auto;
    $('#updAllow').classList.toggle('hidden', !!d.canInstall);
    $('#updNotes').textContent = d.notes && d.latestCode > d.currentCode ? 'What\'s new: ' + d.notes : '';
  }
  $('#updCheck').onclick = function () { N.checkUpdate(); };
  $('#updAllow').onclick = function () { N.allowInstalls(); };
  $('#optAutoUpd').onchange = function () { N.setAutoUpdate(this.checked); if (this.checked) N.requestNotifications(); };
  window.PP.renderUpdate = renderUpdate; window.PP.showModal = showModal; window.PP.toast = toast;

  // ---------- start ----------
  renderHelp(); renderNotes(); refresh(); renderUsage(); renderUpdate();
  setTimeout(PP.openPendingTab, 0);
  syncBgFromNative(); applyLoop(); if (opts.wake) setMicUi(false);
  var acPerm = function (el, key, perm) {
    el.checked = !!opts[key];
    el.onchange = function () {
      if (!el.checked) { opts[key] = false; saveOpts(); return; }
      ensurePerm(perm, function (ok) { refresh(); if (!ok && !grants()[perm]) { el.checked = false; opts[key] = false; saveOpts(); toast(perm === 'sms' ? 'Allow SMS to auto-send texts' : 'Allow Phone to auto-call'); return; } opts[key] = true; saveOpts(); toast(perm === 'sms' ? 'Texts will send after a ' + opts.autoDelay + ' s countdown' : 'Calls will dial after a ' + opts.autoDelay + ' s countdown'); });
    };
  };
  acPerm($('#optAutoText'), 'autoText', 'sms'); acPerm($('#optAutoCall'), 'autoCall', 'call');
  $('#optAutoDelay').value = String(opts.autoDelay); $('#optAutoDelay').onchange = function () { opts.autoDelay = +this.value; saveOpts(); };
  renderAcHist(); learnHandlers();
  $('#optBgListen').checked = !!opts.bgListen;
  $('#optBgListen').onchange = function () {
    var el = this;
    if (!el.checked) { opts.bgListen = false; saveOpts(); applyLoop(); renderBg(); return; }
    ensurePerm('mic', function (ok) {
      if (!ok && !grants().mic) { el.checked = false; return; }
      opts.bgListen = true; if (!opts.wake && !handsFree) { opts.wake = true; $('#optWake').checked = true; setMicUi(false); }
      saveOpts(); applyLoop(); setTimeout(renderBg, 800);
      toast('Wonder Assistant will hear “Hey Pilot” even when closed');
    });
  };
  // 1.9: what happens to music while I listen (stored natively: the background listener reads it too)
  (function () { var sel = $('#optMusicMode'); if (!sel) return; var g = {}; try { g = JSON.parse(N.musicGuard ? N.musicGuard() : '{}') || {}; } catch (e) {} sel.value = g.mode || 'duck';
    sel.onchange = function () { if (N.setMusicMode) N.setMusicMode(this.value); toast({ keep: 'I\'ll keep your music playing while I listen.', duck: 'I\'ll lower your music while I listen, then turn it back up.', pause: 'I\'ll pause your music while I listen, then start it again.' }[this.value]); }; })();
  (function () { var cb = $('#optAnswerBg'); if (!cb) return; cb.checked = N.answerBg ? !!N.answerBg() : true;   // 2.0
    cb.onchange = function () { if (N.setAnswerBg) N.setAnswerBg(this.checked); toast(this.checked ? 'I\'ll answer right where you are and keep you in your app.' : 'I\'ll open Wonder Assistant when I answer.'); }; })();
  $('#optMuteBeep').checked = !!opts.muteBeep; $('#optMuteBeep').onchange = function () { opts.muteBeep = this.checked; saveOpts(); applyLoop(); };
  setInterval(function () { if (!document.hidden) renderBg(); }, 15000); setTimeout(renderBg, 600);
  $('#optHandsFree').onchange = function () { lastSrc = 'typed'; setHandsFree(this.checked, 'toggle'); };
  $('#optFollow').checked = !!opts.followUp; $('#optFollow').onchange = function () { opts.followUp = this.checked; saveOpts(); if (!opts.followUp) N.endFollowUp(); renderConv(); };
  $('#optFollowSec').value = String(opts.followSec); $('#optFollowSec').onchange = function () { opts.followSec = +this.value; saveOpts(); renderConv(); };
  $('#optAutoOff').value = String(opts.autoOffMin); $('#optAutoOff').onchange = function () { opts.autoOffMin = +this.value; saveOpts(); renderConv(); };
  $('#optTone').checked = !!opts.tone; $('#optTone').onchange = function () { opts.tone = this.checked; saveOpts(); };
  $('#optKeepScreen').checked = !!opts.keepScreen; $('#optKeepScreen').onchange = function () { opts.keepScreen = this.checked; saveOpts(); applyLoop(); };
  setInterval(function () { if (!document.hidden && (!$('#tab-voice').classList.contains('active') || !S)) refresh(); }, 2000);   // 2.13: never while hidden
  setInterval(function () { if (!document.hidden && $('#tab-monitor').classList.contains('active')) renderUsage(); }, 30000);
  if (!localStorage.getItem('pp_welcomed')) { localStorage.setItem('pp_welcomed', '1'); logMsg('bot', 'Hi! I\'m Wonder Assistant. Tap the mic and say something like “battery status”, “flashlight on” or “open YouTube”. Say “help” for everything I can do. When you want hands-free features, open Setup → Permissions: each one says what it’s for, and you can skip any.'); localStorage.setItem('pp_renamed_210', '1'); }
  // 2.13: one simple card explaining the three ways to use the AI (on-device, own cloud key, offline models); new and updated installs see it once
  (function () {
    var c = document.getElementById('aiIntro'); if (!c || localStorage.getItem('pp_ai_intro')) return;
    c.classList.remove('hidden');
    var done = function () { localStorage.setItem('pp_ai_intro', '1'); c.classList.add('hidden'); };
    var go = function (id, focus) { done(); showTab('assistant'); setTimeout(function () { var el = document.getElementById(id); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); var f = focus && document.getElementById(focus); if (f) f.focus(); }, 80); };
    document.getElementById('aiIntroOk').onclick = done;
    document.getElementById('aiIntroKey').onclick = function () { go('cloudCard', 'cloudKey'); };
    document.getElementById('aiIntroModels').onclick = function () { go('brainCard'); };
  })();
  // 2.10: PhonePilot is now Wonder Assistant: tell people who used it before, once
  if (!localStorage.getItem('pp_renamed_210')) { localStorage.setItem('pp_renamed_210', '1'); logMsg('bot', 'PhonePilot is now called Wonder Assistant. Everything else stays the same: your settings, voices and data are kept, “Hey Pilot” still works, and you can also say “Hey Wonder”.'); }

  // 2.7: Permissions screen (full list, guided "full access" flow, what Android doesn't allow)
  (function () {
    var f = document.getElementById('permFull'), a = document.getElementById('permAll');
    if (f) f.addEventListener('click', function () { if (N.openPerms) N.openPerms(true); });
    if (a) a.addEventListener('click', function () { if (N.openPerms) N.openPerms(false); });
    function sum() { var el = document.getElementById('permFullSum'); if (!el || !N.ability) return; try { var p = JSON.parse(N.ability('perms', '{}')); el.textContent = p.granted + ' of ' + p.total + ' permissions granted. ' + (p.granted === p.total ? 'Wonder Assistant has full access.' : 'Say “give yourself full access” or tap the button to go through the rest.'); } catch (e) {} }
    sum(); document.addEventListener('visibilitychange', function () { if (!document.hidden) sum(); });
  })();
})();
