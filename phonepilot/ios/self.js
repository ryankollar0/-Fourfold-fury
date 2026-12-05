/* 1.9 "self-awareness": Wonder Assistant knows and explains its own state, honestly.
   It is an assistant app with a model of itself (version, features, voice, permissions, health, what it learned, its mistakes),
   NOT a conscious or living being, and it says so when asked. Everything here stays on the phone.
   Pure parts (answers, journal, reflection, accuracy, prompt block) are unit-tested in test/v19self.test.js. */
(function (root) {
  'use strict';
  var KEY = 'pp_self_journal', DAY = 86400000;
  var PRESET_NAMES = { natural: 'Natural', calm: 'Calm', energetic: 'Energetic', deep: 'Deep', robot: 'Robot', retro: 'Retro computer', whisper: 'Whisper-soft', custom: 'custom settings' };
  var FX = { none: '', robot: 'Robot', retro: 'Retro', soft: 'Whisper', echo: 'Echo', radio: 'Radio', alien: 'Alien', cave: 'Cave' };
  var FACE = { classic: 'Classic', visor: 'Visor', crt: 'Retro CRT' };
  var DOING = { flashlight: 'turn the flashlight on or off', volume: 'change the volume', brightness: 'change the brightness', wifi: 'switch Wi-Fi', bluetooth: 'switch Bluetooth', call: 'make a call', text: 'send a text', open_app: 'open an app', timer: 'set a timer', alarm: 'set an alarm', media: 'control the music', dnd: 'change Do Not Disturb', navigate: 'start navigation', screen_agent: 'do that in the app', nav: 'press a button for you', search: 'look that up', note: 'take a note', reminder: 'set a reminder' };
  var SKIP = /^(self|help|empty|cancel|not_for_me|handsfree)$/;
  var FAIL_RE = /\b(can't|cannot|couldn't|could not|isn't allowed|not allowed|permission|turn on [\w ]+ in setup|failed|didn't work|did not work|no (?:contact|app|alarm|timer|song|match)e?s? (?:found|named|called|matching)|couldn't find|i don't know how|not available|isn't (?:installed|available|supported|set up)|needs? (?:internet|permission|access|the)|i didn't catch|not supported|is off|are off|unable)\b/i;
  var QUESTION_RE = /\?\s*$/;

  function norm(t) { return String(t || '').toLowerCase().replace(/[“”"'’.!?,]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function pct(a, b) { return b ? Math.round(a * 100 / b) : 0; }
  function plural(n, w, ws) { return n + ' ' + (n === 1 ? w : (ws || w + 's')); }
  function list(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function dur(ms) { var m = Math.round(ms / 60000); if (m < 1) return 'less than a minute'; if (m < 60) return plural(m, 'minute'); var h = Math.floor(m / 60); if (h < 48) return plural(h, 'hour') + (m % 60 && h < 5 ? ' ' + plural(m % 60, 'minute') : ''); return plural(Math.floor(h / 24), 'day'); }
  /** True when a reply means the command didn't work (not a question back, not small talk). */
  function looksLikeFailure(reply, hasFixAction) { if (hasFixAction) return true; var t = String(reply || ''); return !QUESTION_RE.test(t) && FAIL_RE.test(t); }

  // ---------- journal: commands + outcomes, corrections, unknowns ----------
  function createJournal(store, nowFn) {
    var now = nowFn || function () { return Date.now(); };
    var st, seq = 0;
    /** Re-read before every change: the app and the bubble's mini panel share this journal. */
    function load() {
      try { st = JSON.parse(store.getItem(KEY)) || {}; } catch (e) { st = {}; }
      ['entries', 'fixed'].forEach(function (k) { if (!Array.isArray(st[k])) st[k] = []; });
      ['days', 'unknowns', 'fails', 'decided', 'mishears'].forEach(function (k) { if (!st[k] || typeof st[k] !== 'object') st[k] = {}; });
      seq = Math.max(seq, st.seq || 0);
    }
    load();
    function save() { try { st.seq = seq; store.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
    function day(t) { var k = dayKey(t), d = st.days[k] || (st.days[k] = { n: 0, ok: 0, fail: 0, corr: 0, unk: 0 }); return d; }
    function prune() { if (st.entries.length > 300) st.entries.splice(0, st.entries.length - 300); var ks = Object.keys(st.days).sort(); while (ks.length > 60) delete st.days[ks.shift()]; ['unknowns', 'fails', 'mishears'].forEach(function (k) { var o = st[k], keys = Object.keys(o); if (keys.length > 80) keys.sort(function (a, b) { return o[a].t - o[b].t; }).slice(0, keys.length - 80).forEach(function (x) { delete o[x]; }); }); }
    function last() { return st.entries[st.entries.length - 1] || null; }
    var J = {
      state: function () { load(); return st; },
      /** How many times this exact phrase wasn't understood (recent). */
      unknownCount: function (text) { load(); var u = st.unknowns[norm(text)]; return u ? u.n : 0; },
      /** A command was run (or not understood). Returns the entry. */
      note: function (text, intent, src) { load();
        if (SKIP.test(intent || '')) return null;
        var t = now(), e = { id: ++seq, t: t, text: String(text || '').slice(0, 160), intent: intent || 'unknown', src: src || 'typed', ok: intent !== 'unknown' };
        var k = norm(text);
        if (intent === 'unknown') { e.why = 'I didn\'t understand it'; if (k) { var u = st.unknowns[k] || (st.unknowns[k] = { text: e.text, n: 0 }); u.n++; u.t = t; } day(t).unk++; }
        else if (k && st.unknowns[k] && st.unknowns[k].n >= 2 && !st.decided['unk:' + k + ':learned']) { st.decided['unk:' + k] = 'learned'; st.decided['unk:' + k + ':learned'] = t; st.fixed.push({ t: t, text: 'Learned what “' + st.unknowns[k].text + '” means' }); }   // it understands a phrase it kept missing
        st.entries.push(e); var d = day(t); d.n++; if (e.ok) d.ok++; else d.fail++;
        prune(); save(); return e;
      },
      /** The reply to the latest command said it didn't work. */
      failed: function (why, fixLabel) { load();
        var e = last(); if (!e || !e.ok || now() - e.t > 6000) return null;
        e.ok = false; e.why = String(why || '').slice(0, 300); if (fixLabel) e.fix = fixLabel;
        var d = day(e.t); d.ok = Math.max(0, d.ok - 1); d.fail++;
        var fk = e.intent + '|' + norm(e.why).slice(0, 60), f = st.fails[fk] || (st.fails[fk] = { intent: e.intent, why: e.why, n: 0 }); f.n++; f.t = now(); f.fix = fixLabel || f.fix;
        save(); return e;
      },
      /** "No, I meant Y" right after X: X was a mistake (mishearing or misunderstanding). */
      corrected: function (heard, meant) { load();
        var t = now(), e = null;
        for (var i = st.entries.length - 1; i >= 0 && t - st.entries[i].t < 120000; i--) if (norm(st.entries[i].text) === norm(heard)) { e = st.entries[i]; break; }
        if (e && !e.corrected) { e.corrected = String(meant || '').slice(0, 120); var d = day(e.t); if (e.ok) d.ok = Math.max(0, d.ok - 1); d.corr++; }
        var k = norm(heard) + ' => ' + norm(meant), m = st.mishears[k] || (st.mishears[k] = { heard: String(heard).slice(0, 120), meant: String(meant).slice(0, 120), n: 0 }); m.n++; m.t = t;
        save(); return e;
      },
      /** A mistake that won't happen again (taught a phrase, fixed a setting…). */
      fixedMistake: function (text) { load(); st.fixed.push({ t: now(), text: String(text).slice(0, 160) }); if (st.fixed.length > 50) st.fixed.shift(); save(); },
      decide: function (key, how) { load(); st.decided[key] = { how: how, t: now() }; save(); },
      last: function () { load(); return last(); },
      /** The most recent failed or corrected command (within maxAge ms). */
      lastFailure: function (maxAge) { load(); var t = now(); for (var i = st.entries.length - 1; i >= 0; i--) { var e = st.entries[i]; if (maxAge && t - e.t > maxAge) break; if (!e.ok || e.corrected) return e; } return null; },
      /** Accuracy over the last `days` days and the period before it. */
      stats: function (days) { load();
        days = days || 7; var t = now(), cur = { n: 0, ok: 0, fail: 0, corr: 0, unk: 0 }, prev = { n: 0, ok: 0, fail: 0, corr: 0, unk: 0 }, series = [];
        for (var i = 2 * days - 1; i >= 0; i--) {
          var d = st.days[dayKey(t - i * DAY)] || { n: 0, ok: 0, fail: 0, corr: 0, unk: 0 }, into = i < days ? cur : prev;
          for (var k in into) into[k] += d[k] || 0;
          if (i < days) series.push({ day: dayKey(t - i * DAY), n: d.n, ok: d.ok, pct: d.n ? pct(d.ok, d.n) : null });
        }
        return { days: days, n: cur.n, ok: cur.ok, fail: cur.fail, corr: cur.corr, unk: cur.unk, pct: cur.n ? pct(cur.ok, cur.n) : null, prevPct: prev.n >= 5 ? pct(prev.ok, prev.n) : null, series: series, fixed: st.fixed.length };
      },
      /** Repeated mistakes worth saying out loud. Each has a key, a sentence, and an offer (or none). */
      reflect: function () { load();
        var out = [], t = now();
        Object.keys(st.unknowns).forEach(function (k) { var u = st.unknowns[k]; if (u.n >= 2 && t - u.t < 14 * DAY && !st.decided['unk:' + k]) out.push({ key: 'unk:' + k, kind: 'unknown', text: u.text, n: u.n, say: 'I keep mishearing “' + u.text + '”. That\'s ' + u.n + ' times I didn\'t understand it. Should I learn what it means?', offer: 'learn' }); });
        Object.keys(st.fails).forEach(function (k) { var f = st.fails[k]; if (f.n >= 3 && t - f.t < 7 * DAY && !st.decided['fail:' + k]) out.push({ key: 'fail:' + k, kind: 'fail', intent: f.intent, n: f.n, why: f.why, fix: f.fix || '', say: 'Trying to ' + (DOING[f.intent] || 'do that') + ' has failed ' + f.n + ' times for the same reason: ' + f.why.replace(/[.!]+$/, '') + '.' + (f.fix ? ' Want me to open the fix?' : ''), offer: f.fix ? 'fix' : '' }); });
        Object.keys(st.mishears).forEach(function (k) { var m = st.mishears[k]; if (m.n >= 2 && t - m.t < 14 * DAY && !st.decided['mis:' + k]) out.push({ key: 'mis:' + k, kind: 'mishear', heard: m.heard, meant: m.meant, n: m.n, say: 'I\'ve misheard “' + m.meant + '” as “' + m.heard + '” ' + m.n + ' times. I\'ve learned that now, so it should work next time.', offer: '' }); });
        return out.sort(function (a, b) { return b.n - a.n; });
      },
      reset: function () { st = { entries: [], fixed: [], days: {}, unknowns: {}, fails: {}, decided: {}, mishears: {} }; save(); }
    };
    return J;
  }

  // ---------- personality ----------
  function pick(style, plain, friendly, robot) { return style === 'robot' ? (robot != null ? robot : plain) : style === 'plain' ? plain : (friendly != null ? friendly : plain); }

  // ---------- descriptions from the self-model ----------
  function voiceLabel(v) {
    v = v || {};
    if (v.custom) return 'my custom voice “' + v.custom + '”' + (FX[v.effect] ? ' (' + FX[v.effect] + ' effect)' : '') + (v.neural ? ', built on the neural voice ' + v.neural : '');
    if (v.neural) return 'the neural voice ' + v.neural + ' (offline)' + (FX[v.effect] ? ' with the ' + FX[v.effect] + ' effect' : '');
    var pn = PRESET_NAMES[v.preset] || 'Natural';
    return 'the ' + pn + ' style' + (v.engineVoice ? ' on the phone voice ' + v.engineVoice : ' on the phone\'s default voice');
  }
  var PERM_NAMES = { mic: 'microphone', a11y: 'Voice navigation (Accessibility)', overlay: 'display over other apps', notifications: 'notifications', batteryOpt: 'unrestricted battery', contacts: 'contacts', call: 'phone calls', sms: 'text messages', dnd: 'Do Not Disturb access', notifListener: 'notification access', usage: 'usage access', exactAlarms: 'alarms & reminders', writeSettings: 'modify system settings' };
  function missingPerms(M) { var p = (M && M.perms) || {}, out = []; Object.keys(PERM_NAMES).forEach(function (k) { if (p[k] === false) out.push(PERM_NAMES[k]); }); return out; }
  function featuresOn(M) {
    var f = (M && M.features) || {}, out = [];
    if (f.bgListen) out.push('background listening'); if (f.autopilot) out.push('Autopilot'); if (f.bubble) out.push('the floating bubble'); if (f.talkFace) out.push('the talking face over other apps');
    if (f.voiceNav && M.perms && M.perms.a11yBound) out.push('voice navigation'); if (M.ai && M.ai.ready) out.push('the on-device AI'); if (f.autoUpdate) out.push('auto-update');
    return out;
  }
  function musicLine(M) { var mu = (M && M.music) || {}; return mu.mode ? 'While I listen, music: ' + ({ keep: 'keeps playing', duck: 'is lowered', pause: 'is paused' }[mu.mode]) + (mu.wakeDetector && mu.wakeDetector.supported ? ' (on-device wake detector while music plays)' : '') + '.' : ''; }
  function healthLine(M, style) {
    var probs = ((M && M.problems) || []).filter(function (p) { return p.sev !== 'info'; });
    if (!probs.length) return pick(style, 'Nothing is broken.', 'Nothing is broken, everything I need is working.', 'Faults: none.');
    var bad = probs.filter(function (p) { return p.sev === 'bad'; });
    return pick(style, plural(probs.length, 'thing needs', 'things need') + ' attention. ' + probs[0].say,
      (bad.length ? 'One thing is wrong: ' : 'One thing needs attention: ') + lowerFirst(probs[0].say) + '.' + (probs.length > 1 ? ' There ' + (probs.length > 2 ? 'are ' + (probs.length - 1) + ' more things' : 'is 1 more thing') + ' too; say “what\'s missing” to hear ' + (probs.length > 2 ? 'them.' : 'it.') : ''),
      'Faults: ' + probs.length + '. Primary: ' + probs[0].say);
  }

  /** Answer a self question. M = native self-model + ctx (learned, journal stats, face, doing…). Returns { text, fix?, op } */
  function answer(op, M, ctx, style) {
    M = M || {}; ctx = ctx || {}; style = style || 'friendly';
    var name = M.name || 'Wonder Assistant', ver = M.version || '?', res = M.resources || {}, v = voiceLabel(M.voice), out = { op: op };
    switch (op) {
      case 'aware':
        out.text = pick(style,
          'I\'m ' + name + ' ' + ver + ', an assistant app running on your phone. I\'m not conscious or alive, and I don\'t have feelings. I do keep track of my own state: my settings, permissions, health, what I\'ve learned and the mistakes I\'ve made, so I can tell you how I\'m doing and fix myself where Android allows.',
          'I\'m Wonder, the assistant inside ' + name + ' ' + ver + '. To be honest, I\'m not alive or conscious and I don\'t have feelings. I\'m software. But I am aware of my own state: what\'s switched on, what\'s broken, what I\'ve learned from you and where I\'ve slipped up. Ask me “how are you” for a status report.',
          'Identity: ' + name + ' ' + ver + '. Type: assistant software. Conscious: no. Alive: no. Feelings: none. Self-monitoring: active. I track my settings, permissions, health, learning and errors.');
        break;
      case 'capabilities':
        var on = featuresOn(M);
        out.text = pick(style, 'I can control your phone by voice (flashlight, volume, Wi-Fi, brightness, alarms and timers), make calls and send texts, open and use apps, play music, answer questions with an on-device AI, run Autopilot in the background, learn your own commands and talk in custom voices.',
          'Quite a lot! I can run your phone by voice (flashlight, volume, Wi-Fi, alarms, timers), call and text people, open and even use apps for you, play music, answer questions with my on-device AI, keep things tidy with Autopilot, learn commands you teach me, and talk in voices you design.',
          'Functions: phone control, calls and texts, app control, music, on-device AI answers, Autopilot, command learning, custom voices.') +
          pick(style, ' I can also search the web, hold a hands-free conversation (say “let\'s talk”), remember things you tell me, tell jokes and stories, play trivia and other games, sing songs, hum, whistle, laugh, whisper or sound excited, and make a voice from a video or audio clip, all without opening the app. I\'m still software though, not a person, and I don\'t have feelings.',
            ' I also search the web, chat hands-free (say “let\'s talk”), remember what you ask me to, joke, tell stories, play games, sing, hum, whistle and laugh, change my tone, and can build a voice from a video clip, right over the app you\'re in. To be clear, I\'m an app, not a person, and I\'m not conscious.',
            ' Also: web search, conversation mode, memory, jokes, stories, games, singing, humming, whistling, laughing, voice moods, voice from video. Not a person; not conscious.') +
          (on.length ? pick(style, ' Switched on now: ' + list(on) + '.', ' Right now ' + list(on) + (on.length === 1 ? ' is' : ' are') + ' on.', ' Active: ' + list(on) + '.') : '') + pick(style, ' Say “help” for examples.', ' Say “help” for examples.', ' Say “help” for the command list.');
        break;
      case 'status':
        var up = M.uptimeMs ? dur(M.uptimeMs) : null, sv = M.service || {}, listenOn = M.features && M.features.bgListen;
        var bits = [];
        if (up) bits.push(pick(style, 'Running for ' + up + '.', 'I\'ve been running for ' + up + '.', 'Uptime: ' + up + '.'));
        if (listenOn) bits.push(sv.listen === 'listening' ? pick(style, 'Listening for the wake phrase.', 'I\'m listening for the wake phrase.', 'Wake listener: active.') : pick(style, 'Background listening is ' + (sv.listen || 'off') + '.', 'Background listening is ' + (sv.listen || 'off') + ' right now.', 'Wake listener: ' + (sv.listen || 'off') + '.'));
        if (res.battery >= 0) bits.push(pick(style, 'Battery ' + res.battery + '%' + (res.charging ? ', charging' : '') + ', ' + (res.memFreeMB ? Math.round(res.memFreeMB / 100) / 10 + ' GB memory free' : '') + '.', 'Battery\'s at ' + res.battery + '%' + (res.charging ? ' and charging' : '') + (res.storageFreeGB != null ? ', with ' + res.storageFreeGB + ' GB of storage free' : '') + '.', 'Battery: ' + res.battery + '%. Memory free: ' + (res.memFreeMB || '?') + ' MB.'));
        var lead = pick(style, '', ((M.problems || []).some(function (p) { return p.sev === 'bad'; }) ? 'I\'m running, but not at my best. ' : (M.problems || []).some(function (p) { return p.sev === 'warn'; }) ? 'I\'m okay, thanks for asking. ' : 'I\'m doing well, thanks for asking! '), 'Status report. ');
        out.text = lead + healthLine(M, style) + ' ' + bits.join(' ');
        var p0 = (M.problems || []).filter(function (p) { return p.sev !== 'info' && p.fix; })[0]; if (p0) out.fix = p0;
        break;
      case 'music': {   // 1.9: who paused the music, honestly, from my own playback log
        var mu = M.music || {}, lg = (mu.log || []).slice().reverse(), stop = lg.filter(function (e) { return e.by !== 'resumed'; })[0], res = lg.filter(function (e) { return e.by === 'resumed'; })[0];
        var modeTxt = { keep: 'keep it playing', duck: 'lower it', pause: 'pause it' }[mu.mode || 'duck'];
        var ago2 = function (t) { return t ? ' ' + (Date.now() - t < 90000 ? 'just now' : dur(Date.now() - t) + ' ago') : ''; };
        if (!stop) out.text = pick(style, 'I haven\'t paused your music. Sounds and chatter never touch it; after the wake phrase I ' + modeTxt + ' while you talk to me.', 'I haven\'t touched your music! Noise and chatter never do anything to it. Only after you say the wake phrase do I ' + modeTxt + ' while we talk, and then it goes right back.', 'Music interruptions by me: none. Setting while listening: ' + (mu.mode || 'duck') + '.');
        else {
          var who = stop.app ? stop.app : 'Your music';
          out.text = pick(style, who + ' stopped' + ago2(stop.t) + '. ' + stop.text, who + ' stopped' + ago2(stop.t) + '. ' + stop.text, 'Last stop' + ago2(stop.t) + ': ' + (stop.by === 'me' ? 'cause: me. ' : 'cause: not me. ') + stop.text) +
            (res && res.t >= stop.t ? ' ' + res.text : '');
        }
        if (mu.recStealsFocus && !(mu.wakeDetector && mu.wakeDetector.supported)) out.text += ' ' + pick(style, 'On this phone the speech recognizer pauses music, so while music plays I wait for you to tap the mic.', 'On this phone the speech recognizer itself pauses music, so while music plays I don\'t listen for the wake phrase. Just tap the mic.', 'Wake listening during music: off (recognizer takes audio focus).');
        break;
      }
      case 'musicmode': case 'whyopen': case 'answerbg': out.text = ''; break;
      case 'version':
        var u = M.update || {};
        out.text = pick(style, 'I\'m ' + name + ' ' + ver + ' (build ' + (M.code || '?') + ').', 'I\'m ' + name + ' version ' + ver + ' (build ' + (M.code || '?') + ').', 'Version: ' + ver + '. Build: ' + (M.code || '?') + '.') +
          (u.available ? pick(style, ' Version ' + u.latest + ' is available.', ' There\'s a newer version, ' + u.latest + ', ready to install.', ' Update available: ' + u.latest + '.') : u.lastCheck ? pick(style, ' That\'s the latest.', ' That\'s the newest one.', ' Latest: yes.') : '') +
          (M.updatedAt ? ' ' + pick(style, 'Installed ', 'I was last updated ', 'Installed: ') + new Date(M.updatedAt).toDateString() + '.' : '');
        if (u.available) out.fix = { id: 'update', fix: 'update', say: 'Install version ' + u.latest };
        break;
      case 'voice':
        var vv = M.voice || {};
        out.text = pick(style, 'I\'m using ' + v + ', pitch ' + Number(vv.pitch || 1).toFixed(2) + ', speed ' + Number(vv.rate || 1).toFixed(2) + '.', 'I\'m talking with ' + v + ', at pitch ' + Number(vv.pitch || 1).toFixed(2) + ' and speed ' + Number(vv.rate || 1).toFixed(2) + '.', 'Voice: ' + v + '. Pitch ' + Number(vv.pitch || 1).toFixed(2) + '. Speed ' + Number(vv.rate || 1).toFixed(2) + '.') +
          (ctx.face ? pick(style, ' Face: ' + (FACE[ctx.face] || ctx.face) + '.', ' My face is the ' + (FACE[ctx.face] || ctx.face) + ' style.', ' Face: ' + (FACE[ctx.face] || ctx.face) + '.') : '') + pick(style, ' Change it under Voice.', ' You can change it on the Voice tab or say “switch to” a voice name.', '');
        break;
      case 'learned':
        var L = ctx.learned || {}, s = ctx.stats || {}, parts = [];
        if (L.commands) parts.push(plural(L.commands, 'command') + ' you taught me'); if (L.phrases) parts.push(plural(L.phrases, 'phrase')); if (L.corrections) parts.push(plural(L.corrections, 'correction'));
        if (L.contacts) parts.push('which of ' + plural(L.contacts, 'contact') + ' you call most'); if (L.habits) parts.push(plural(L.habits, 'daily habit')); if (L.facts) parts.push(plural(L.facts, 'thing') + ' you asked me to remember');
        out.text = parts.length ? pick(style, 'I\'ve learned ' + list(parts) + '.', 'So far I\'ve learned ' + list(parts) + '.', 'Learned: ' + list(parts) + '.') : pick(style, 'I haven\'t learned anything from you yet.', 'Nothing yet! Teach me with “when I say …, do …”, or correct me with “no, I meant …”.', 'Learned: nothing yet.');
        if (s.fixed) out.text += pick(style, ' I\'ve also fixed ' + plural(s.fixed, 'mistake') + ' I kept making.', ' I\'ve also fixed ' + plural(s.fixed, 'mistake') + ' I kept making.', ' Mistakes fixed: ' + s.fixed + '.');
        break;
      case 'why':
        var f = ctx.lastFailure, evs = (M.events || []).slice(-1)[0];
        if (!f) { var le = ctx.lastEntry; out.text = pick(style, 'Nothing has failed recently.', 'Nothing has gone wrong recently' + (le ? '. The last thing you asked, “' + le.text + '”, worked.' : '.'), 'Recent failures: none.'); break; }
        var what = f.intent === 'unknown' ? null : (DOING[f.intent] || 'do that');
        if (f.corrected) out.text = pick(style, 'I got “' + f.text + '” wrong: you meant “' + f.corrected + '”. I\'ve learned the correction.', 'I misunderstood you: I heard “' + f.text + '” but you meant “' + f.corrected + '”. I\'ve learned that, so it should go right next time.', 'Error: misheard. Heard: “' + f.text + '”. Meant: “' + f.corrected + '”. Correction stored.');
        else if (!what) out.text = pick(style, 'I didn\'t understand “' + f.text + '”, so I didn\'t do anything. You can teach me: say “when I say ' + f.text + ', do …”.', 'I didn\'t understand “' + f.text + '”, so I didn\'t do anything. If it\'s something you say a lot, teach me: “when I say ' + f.text + ', do …”.', 'Error: input not understood: “' + f.text + '”. No action taken.');
        else out.text = pick(style, 'You asked “' + f.text + '”. I tried to ' + what + ', but ' + lowerFirst(f.why) + '.', 'You asked “' + f.text + '”. I tried to ' + what + ', but it didn\'t work: ' + lowerFirst(f.why) + '.', 'Error. Task: ' + what + '. Cause: ' + f.why + '.').replace(/[.!]+\.$/, '.');
        if (evs && /\d{4}-\d\d-\d\d \d\d:\d\d/.test(evs) && (!ctx.now || Math.abs(Date.parse(evs.slice(0, 19).replace(' ', 'T')) - f.t) < 5 * 60000)) out.text += pick(style, ' My log says: ' + evs.replace(/^\S+ \S+ \S+ /, '') + '.', ' My log says: ' + evs.replace(/^\S+ \S+ \S+ /, '') + '.', ' Log: ' + evs.replace(/^\S+ \S+ \S+ /, '') + '.');
        if (f.fix) out.fixLabel = f.fix;
        break;
      case 'doing':
        var d = [], sv2 = M.service || {};
        if (ctx.speaking) d.push(pick(style, 'talking to you', 'talking to you', 'speech output'));
        if (ctx.listening) d.push(pick(style, 'listening to you', 'listening to you', 'speech input'));
        if (M.features && M.features.bgListen && sv2.listen === 'listening') d.push(pick(style, 'listening for the wake phrase in the background', 'listening for the wake phrase in the background', 'wake word detection'));
        if (M.features && M.features.autopilot && sv2.running) d.push(pick(style, 'running Autopilot', 'keeping an eye on things with Autopilot', 'Autopilot monitoring'));
        (ctx.downloads || []).forEach(function (x) { d.push(pick(style, 'downloading ' + x, 'downloading ' + x, 'download: ' + x)); });
        if (ctx.thinking) d.push(pick(style, 'thinking about your question', 'thinking about your question', 'AI inference'));
        out.text = d.length ? pick(style, 'Right now I\'m ' + list(d) + '.', 'Right now I\'m ' + list(d) + '.', 'Active processes: ' + list(d) + '.') : pick(style, 'Nothing right now. I\'m waiting for you.', 'Not much: I\'m just waiting for you.', 'Active processes: none. Standing by.');
        if (ctx.lastEntry) out.text += pick(style, ' Last command: “' + ctx.lastEntry.text + '”.', ' The last thing you asked was “' + ctx.lastEntry.text + '”.', ' Last input: “' + ctx.lastEntry.text + '”.');
        break;
      case 'missing':
        var probs = M.problems || [], mp = missingPerms(M);
        if (!probs.length && !mp.length) { out.text = pick(style, 'Nothing is missing.', 'Nothing\'s missing: everything I need is granted and working.', 'Missing: nothing.'); break; }
        out.text = (probs.length ? pick(style, '', '', 'Problems: ') + probs.slice(0, 3).map(function (p) { return p.say; }).join(' ') : pick(style, 'Nothing is broken.', 'Nothing is broken.', 'Problems: none.')) +
          (mp.length ? pick(style, ' Not granted: ' + list(mp) + '.', ' Permissions I don\'t have: ' + list(mp) + '. Each one only matters for the feature that uses it.', ' Permissions missing: ' + list(mp) + '.') : '');
        var pf = probs.filter(function (p) { return p.fix; })[0]; if (pf) out.fix = pf;
        break;
      case 'accuracy':
        var st = ctx.stats || {};
        if (!st.n) { out.text = pick(style, 'I don\'t have enough commands yet to measure my accuracy.', 'I don\'t have enough to go on yet. Give me a few commands and ask again!', 'Accuracy: insufficient data.'); break; }
        out.text = pick(style, 'In the last ' + st.days + ' days you gave me ' + plural(st.n, 'command') + '. ' + st.ok + ' worked first time (' + st.pct + '%).',
          'In the last ' + st.days + ' days you gave me ' + plural(st.n, 'command') + ', and ' + st.ok + ' worked first time (' + st.pct + '%).', 'Period: ' + st.days + ' days. Commands: ' + st.n + '. Success: ' + st.pct + '%.') +
          (st.unk || st.corr || st.fail - st.unk > 0 ? pick(style, ' Not understood: ' + st.unk + '. Corrected: ' + st.corr + '. Failed: ' + Math.max(0, st.fail - st.unk) + '.', ' I didn\'t understand ' + st.unk + ', you corrected me ' + plural(st.corr, 'time') + ' and ' + plural(Math.max(0, st.fail - st.unk), 'command') + ' failed.', ' Not understood: ' + st.unk + '. Corrected: ' + st.corr + '. Failed: ' + Math.max(0, st.fail - st.unk) + '.') : '') +
          (st.prevPct != null ? (st.pct > st.prevPct ? pick(style, ' Up from ' + st.prevPct + '% the week before.', ' That\'s better than the week before (' + st.prevPct + '%).', ' Trend: improving (' + st.prevPct + '% previous).') : st.pct < st.prevPct ? pick(style, ' Down from ' + st.prevPct + '%.', ' That\'s a bit worse than the week before (' + st.prevPct + '%).', ' Trend: declining (' + st.prevPct + '% previous).') : '') : '') +
          (st.fixed ? pick(style, ' Mistakes fixed: ' + st.fixed + '.', ' I\'ve fixed ' + plural(st.fixed, 'repeated mistake') + ' along the way.', ' Mistakes fixed: ' + st.fixed + '.') : '');
        break;
      default: out.text = ''; break;
    }
    out.text = String(out.text || '').replace(/\s+/g, ' ').trim();
    return out;
  }
  function lowerFirst(s) { s = String(s || '').replace(/[.!]+$/, ''); return /^I\b/.test(s) || /^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1); }

  /** Compact self-model for the on-device LLM, so free-form questions about itself are answered from facts. */
  function promptBlock(M, ctx) {
    if (!M || !M.version) return '';
    ctx = ctx || {}; var probs = (M.problems || []).map(function (p) { return p.say; }), L = ctx.learned || {}, st = ctx.stats || {}, f = ctx.lastFailure;
    var lines = [
      'ABOUT YOURSELF (facts from your own self-check just now; use them when asked about yourself, never invent others):',
      '- You are ' + (M.name || 'Wonder Assistant') + ' ' + M.version + ' (build ' + M.code + '), an assistant app on the user\'s ' + (M.device || 'phone') + '. You are software: you are NOT conscious, alive or sentient and have no feelings. If asked, say so honestly and explain you keep track of your own state.',
      '- Switched on: ' + (featuresOn(M).join(', ') || 'nothing optional') + '. Voice: ' + voiceLabel(M.voice) + (ctx.face ? '. Face: ' + (FACE[ctx.face] || ctx.face) : '') + '.',
      '- Health: ' + (probs.length ? probs.slice(0, 4).join(' ') : 'no problems found') + (missingPerms(M).length ? ' Permissions not granted: ' + missingPerms(M).join(', ') + '.' : ''),
      '- On-device AI model: ' + ((M.ai && M.ai.model) || 'none') + '. Uptime: ' + (M.uptimeMs ? dur(M.uptimeMs) : 'unknown') + '. Battery ' + ((M.resources || {}).battery) + '%.',
      '- Learned from the user: ' + (L.commands || 0) + ' commands, ' + (L.phrases || 0) + ' phrases, ' + (L.corrections || 0) + ' corrections, ' + (L.habits || 0) + ' habits.' + (st.n ? ' Last ' + st.days + ' days: ' + st.n + ' commands, ' + st.pct + '% worked first time.' : ''),
      f ? '- Last problem: “' + f.text + '” → ' + (f.corrected ? 'misheard (meant “' + f.corrected + '”)' : f.why || 'failed') + '.' : '- No recent failed commands.'
    ];
    return lines.join('\n');
  }

  var api = { answer: answer, createJournal: createJournal, looksLikeFailure: looksLikeFailure, promptBlock: promptBlock, voiceLabel: voiceLabel, missingPerms: missingPerms, featuresOn: featuresOn, musicLine: musicLine, pick: pick, dayKey: dayKey, KEY: KEY };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.PPSelfCore = api;
})(this);
