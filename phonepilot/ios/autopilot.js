/* Autopilot tab + voice replies. Pure helpers (summarize, describeRule, oemTips, pauseText) are unit-tested in Node. */
(function (root) {
  'use strict';
  var RULES = [
    ['r_lowbatt', '🪫', 'Low battery', function (p) { return 'At ' + p.low_level + '% or less: flashlight off, brightness down to 30%, and a spoken heads-up.'; }],
    ['r_critbatt', '🔴', 'Critical battery', function (p) { return 'At ' + p.crit_level + '%: brightness 10%, 30 s screen timeout, media volume capped, slower checks, and an alert that opens Battery Saver.'; }],
    ['r_full', '🔋', 'Full charge', function () { return 'Notifies you when the battery reaches 100% so you can unplug.'; }],
    ['r_night', '🌙', 'Night hours', function (p) { return p.night_start + '–' + p.night_end + ': Do Not Disturb on, ringer on vibrate, media volume at most ' + p.night_media + '%. Restored in the morning.'; }],
    ['r_headset', '🎧', 'Headphones', function (p) { return 'Connected: media volume ' + p.hp_volume + '%' + (p.hp_play ? ' and play ' + (p.hp_playlist || 'my liked songs') : '') + '. Disconnected: ' + (p.hp_pause !== false ? 'music paused and ' : '') + 'volume lowered to ' + p.spk_volume + '% so the speaker doesn\'t blast.'; }],
    ['r_storage', '💾', 'Low storage', function (p) { return 'Under ' + p.storage_pct + '% free: clears Wonder Assistant\'s cache, asks Android to trim app caches, then alerts you with a link to Storage.'; }],
    ['r_memory', '🧠', 'Memory pressure', function () { return 'When memory runs low: frees Wonder Assistant\'s memory and stops heavy background apps where Android allows it.'; }],
    ['r_watched', '👀', 'Watched apps', function () { return 'Reopens the apps you pick below if they crash or get closed to the home screen.'; }],
    ['r_heat', '🌡️', 'Overheat', function (p) { return 'At ' + p.heat_c + ' °C battery temperature: brightness down, flashlight off, and a warning.'; }],
    ['r_netlost', '📡', 'Network lost', function () { return 'Notifies you when Wi-Fi and mobile data both drop, and logs when you\'re back online.'; }],
    ['r_perms', '🛡️', 'Permission recovery', function () { return 'If a permission gets turned off, sends a notification that opens the exact page to turn it back on.'; }],
    ['r_voice', '🎙️', 'Hands-free saver', function () { return 'Turns off always-listening (no wake phrase) during night hours, on low battery or in Battery Saver, so the mic isn\'t left running.'; }]
  ];
  var ICON = { lowbatt: '🪫', critbatt: '🔴', battery: '🔋', full: '🔋', night: '🌙', headset: '🎧', storage: '💾', memory: '🧠', watched: '👀', heat: '🌡️', netlost: '📡', perms: '🛡️', watchdog: '🐕', autopilot: '🤖', voice: '🎙️', autoconfirm: '✅', learn: '🎓', routine: '⏰', bubble: '🫧' };

  function fmtTime(t) { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  function fmtWhen(t, now) {
    var d = new Date(t), n = new Date(now || Date.now());
    var sameDay = d.toDateString() === n.toDateString();
    var y = new Date(n); y.setDate(n.getDate() - 1);
    return (sameDay ? '' : d.toDateString() === y.toDateString() ? 'yesterday ' : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ') + fmtTime(t);
  }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function pauseText(min) {
    if (min <= 0) return 'Autopilot resumed.';
    var t = min % 60 === 0 ? plural(min / 60, 'hour') : min > 60 ? Math.floor(min / 60) + ' h ' + (min % 60) + ' min' : plural(min, 'minute');
    return 'Autopilot paused for ' + t + '. It will resume by itself at ' + fmtTime(Date.now() + min * 60000) + '.';
  }
  // Spoken/typed answer to "what did autopilot do"
  function summarize(log, now, max) {
    now = now || Date.now(); max = max || 4;
    var acts = (log || []).filter(function (e) { return e.rule !== 'autopilot' && e.rule !== 'autoconfirm' && !/^Autopilot started/.test(e.msg) && now - e.t < 24 * 3600 * 1000; });
    if (!acts.length) return 'Autopilot hasn\'t needed to do anything in the last 24 hours. It\'s keeping an eye on battery, storage, memory, network, night hours and your watched apps.';
    var recent = acts.slice(-max).reverse();
    return 'In the last 24 hours Autopilot took ' + plural(acts.length, 'action') + '. ' + (acts.length > max ? 'Most recent: ' : '') +
      recent.map(function (e) { return 'At ' + fmtWhen(e.t, now) + ': ' + e.msg.replace(/\s*\(.*?\)\s*$/, ''); }).join(' ');
  }
  // compact text block for the assistant model: entries related to the question first, then the most recent ones
  var TOPICS = [[/hands.?free|listen|mic|microphone|wake (word|phrase)/, ['voice']], [/auto.?confirm|auto.?sent|texted|called|sms|text message/, ['autoconfirm']], [/night|do not disturb|dnd|ringer|vibrate|silent|sleep/, ['night']], [/batter|charg|bright|dim|power|flashlight|torch/, ['lowbatt', 'critbatt', 'battery', 'full', 'heat']],
    [/hot|heat|temperature|warm/, ['heat']], [/storage|space|cache|full/, ['storage']], [/memory|ram|slow|kill/, ['memory']], [/headphone|earbud|headset|volume|loud/, ['headset', 'night']],
    [/reopen|relaunch|crash|clos|watched|app/, ['watched']], [/internet|wifi|wi-fi|network|offline|online|data/, ['netlost']], [/permission|access|setting/, ['perms']], [/restart|stopp|start|boot|watchdog/, ['watchdog']]];
  function logContext(log, now, max, question) {
    now = now || Date.now(); max = max || 12;
    var all = log || [], q = String(question || '').toLowerCase(), want = {};
    TOPICS.forEach(function (t) { if (t[0].test(q)) t[1].forEach(function (r) { want[r] = 1; }); });
    var rel = all.filter(function (e) { return want[e.rule]; }).slice(-Math.ceil(max / 2));
    var rest = all.filter(function (e) { return rel.indexOf(e) < 0; }).slice(-(max - rel.length));
    var l = rel.concat(rest).sort(function (a, b) { return a.t - b.t; });
    if (!l.length) return 'Autopilot log: (empty, nothing has happened yet)';
    return 'Autopilot action log (oldest first). Answer only from this log; if the answer is not in it, say so:\n' + l.map(function (e) { return '- ' + fmtWhen(e.t, now) + ' [' + e.rule + '] ' + e.msg; }).join('\n');
  }
  var RULE_OF = { night: 'r_night', lowbatt: 'r_lowbatt', critbatt: 'r_critbatt', battery: 'r_lowbatt', full: 'r_full', heat: 'r_heat', storage: 'r_storage', memory: 'r_memory', headset: 'r_headset', watched: 'r_watched', netlost: 'r_netlost', perms: 'r_perms', voice: 'r_voice' };
  // Deterministic answer to "why did autopilot ..." from the log (small on-device models are unreliable at this).
  function explain(log, question, now, params) {
    now = now || Date.now();
    var q = String(question || '').toLowerCase(), want = {};
    TOPICS.forEach(function (t) { if (t[0].test(q)) t[1].forEach(function (r) { want[r] = 1; }); });
    if (!Object.keys(want).length) return null;
    if (!/\b(did|was|were|has|have|had|last night|yesterday|earlier|this morning)\b/.test(q)) {
      // "how does / when will autopilot ..." → describe the rules for that topic
      var seen = {}, rs = [];
      Object.keys(want).forEach(function (k) { var rk0 = RULE_OF[k]; if (rk0 && !seen[rk0]) { seen[rk0] = 1; RULES.forEach(function (r) { if (r[0] === rk0) rs.push(r); }); } });
      if (!rs.length || !params) return null;
      return 'Autopilot\'s rules for that: ' + rs.map(function (r) { return r[2] + ': ' + r[3](params); }).join(' ') + ' You can change the thresholds in the Autopilot tab under Rule settings.';
    }
    var hits = (log || []).filter(function (e) { return want[e.rule]; }).slice(-3).reverse();
    if (!hits.length) return 'I don\'t see anything about that in Autopilot\'s log, so Autopilot didn\'t do it. Something else (another app, a system setting or a schedule) may have.';
    var rk = RULE_OF[hits[0].rule], rule = RULES.filter(function (r) { return r[0] === rk; })[0];
    return 'Here\'s what Autopilot logged: ' + hits.map(function (e) { return 'at ' + fmtWhen(e.t, now) + ', ' + e.msg.replace(/\s*\(.*?\)\s*$/, ''); }).join(' Before that, ') +
      (rule && params ? ' That\'s the ' + rule[2] + ' rule: ' + rule[3](params) + ' You can change or turn it off in the Autopilot tab.' : '');
  }

  function overview(st) {
    var p = (st && st.params) || { low_level: 20, crit_level: 10, night_start: '23:00', night_end: '07:00', night_media: 30, hp_volume: 40, spk_volume: 25, heat_c: 42, storage_pct: 10 };
    return 'Autopilot runs by itself in the background, starts at boot and restarts itself if Android stops it. Its rules: ' +
      RULES.slice(0, 6).map(function (r) { return r[2] + ': ' + r[3](p).replace(/\.$/, ''); }).join('. ') + '. It also handles memory, watched apps, overheating, lost internet and turned-off permissions. Say “what did autopilot do” to hear its log.';
  }
  function statusText(st) {
    if (!st) return 'I couldn\'t read Autopilot\'s status.';
    if (!st.on) return 'Autopilot is off. Say “autopilot on” to turn it back on.';
    if (st.paused) return 'Autopilot is paused until ' + fmtTime(st.pausedUntil) + '.';
    var on = Object.keys(st.rules || {}).filter(function (k) { return st.rules[k]; }).length;
    return 'Autopilot is on' + (st.running ? '' : ' (starting)') + ' with ' + on + ' of ' + RULES.length + ' rules active' + (st.night ? ', and night mode is on' : '') + '. It took ' + plural(st.actionsToday || 0, 'action') + ' today.';
  }
  function oemTips(maker) {
    var m = String(maker || '').toLowerCase();
    var base = 'Set Wonder Assistant\'s battery use to “Unrestricted” (Settings › Apps › Wonder Assistant › Battery).';
    var t = {
      xiaomi: 'Xiaomi / Redmi / POCO: Settings › Apps › Manage apps › Wonder Assistant › turn on Autostart, and Battery saver › No restrictions. In Recents, pull down on Wonder Assistant to lock it.',
      redmi: null, poco: null,
      samsung: 'Samsung: Settings › Battery › Background usage limits › Never sleeping apps › add Wonder Assistant. Also Apps › Wonder Assistant › Battery › Unrestricted.',
      huawei: 'Huawei / Honor: Settings › Battery › App launch › Wonder Assistant › Manage manually, and turn on Auto-launch, Secondary launch and Run in background.',
      honor: null,
      oppo: 'OPPO / realme: Settings › Battery › More settings › Optimize battery use › Wonder Assistant › Don\'t optimize, and Apps › Auto launch › Wonder Assistant on.',
      realme: null,
      vivo: 'vivo / iQOO: Settings › Battery › Background power consumption management › Wonder Assistant › Allow, and i Manager › App manager › Autostart › Wonder Assistant on.',
      oneplus: 'OnePlus: Settings › Battery › Battery optimization › Wonder Assistant › Don\'t optimize. In Recents, lock Wonder Assistant.',
      motorola: 'Motorola: Settings › Apps › Wonder Assistant › Battery › Unrestricted.',
      google: 'Pixel: Settings › Apps › Wonder Assistant › App battery usage › Unrestricted.',
      asus: 'ASUS: Mobile Manager › Auto-start manager › allow Wonder Assistant, and set battery to Unrestricted.'
    };
    var alias = { redmi: 'xiaomi', poco: 'xiaomi', honor: 'huawei', realme: 'oppo' };
    var k = Object.keys(t).filter(function (x) { return m.indexOf(x) >= 0; })[0];
    if (k && alias[k]) k = alias[k];
    return (k ? t[k] + ' ' : '') + base + ' If Android still stops Autopilot, the watchdog restarts it within about 15 minutes.';
  }

  var api = { overview: overview, explain: explain, RULES: RULES, summarize: summarize, logContext: logContext, statusText: statusText, pauseText: pauseText, oemTips: oemTips, fmtWhen: fmtWhen };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.AP = api;

  // ---------------- browser UI ----------------
  var N = root.PilotNative, $ = function (s) { return document.querySelector(s); };
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var st = null;
  var PERM_ROWS = [['batteryOpt', 'Unrestricted battery', 'Lets Autopilot run and restart in the background'], ['notifications', 'Notifications', 'Autopilot alerts and the status notification'],
    ['exactAlarms', 'Alarms & reminders (optional)', 'Faster restarts if Android stops Autopilot'], ['writeSettings', 'Modify system settings', 'Brightness and screen-timeout rules'],
    ['dnd', 'Do Not Disturb access', 'Night hours'], ['usage', 'Usage access', 'Watched apps, memory rule, screen time'], ['a11y', 'Voice navigation', 'Reopen watched apps automatically']];

  function voice(r) {
    switch (r.intent) {
      case 'autopilot': N.autoSetOn(!!r.on); render(); return r.on ? 'Autopilot is on. I\'ll keep an eye on battery, storage, memory, network, night hours and your watched apps, and log everything I do.' : 'Autopilot is off. I won\'t change anything on my own until you turn it back on.';
      case 'autopilot_pause': N.autoPause(r.minutes); render(); return pauseText(r.minutes);
      case 'autopilot_status': return statusText(J(N.autoState()));
      case 'autopilot_log': return summarize(J(N.autoLog()) || [], Date.now());
      case 'autopilot_ask': { var s0 = J(N.autoState()) || {}; return explain(J(N.autoLog()) || [], r.question || r.text, Date.now(), s0.params) || overview(s0); }
    }
    return null;
  }
  api.voice = voice;

  function sw(id, on, label, data) { return '<label class="sw"' + (data ? ' ' + data : '') + '><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><i></i>' + (label || '') + '</label>'; }

  function render() {
    st = J(N.autoState()); if (!st || !$('#apRules')) return;
    var p = st.params;
    $('#apOn').checked = !!st.on;
    var s = !st.on ? 'Off. Nothing runs on its own.' : st.paused ? 'Paused until ' + new Date(st.pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : (st.running ? 'Running' : 'Starting…') + (st.lastTick ? ' · checked ' + fmtWhen(st.lastTick) : '') + ' · ' + plural(st.actionsToday || 0, 'action') + ' today' + (st.night ? ' · night mode' : '');
    $('#apStatus').textContent = s;
    $('#apPauseRow').classList.toggle('hidden', !st.on);
    $('#apResume').classList.toggle('hidden', !st.paused);
    var sn = st.snap || {};
    $('#apSnap').innerHTML = sn.t ? ['🔋 ' + sn.level + '%' + (sn.plugged ? ' ⚡' : ''), '🌡️ ' + (sn.tempC || 0).toFixed(1) + ' °C', '💾 ' + sn.storPct + '% free', '🧠 ' + sn.memPct + '% free', sn.online ? '📶 online' : '📵 offline'].map(function (x) { return '<span class="chip">' + x + '</span>'; }).join('') +
      (sn.topApps && sn.topApps.length ? '<div class="muted small" style="margin-top:6px">Top apps today: ' + sn.topApps.map(function (a) { return esc(a.app) + ' ' + a.min + 'm'; }).join(', ') + '</div>' : '') : '';
    // battery sparkline
    var h = (st.history || []).filter(function (x) { return x.b >= 0; });
    $('#apSpark').innerHTML = h.length > 1 ? spark(h.map(function (x) { return x.b; })) : '';
    // rules
    $('#apRules').innerHTML = RULES.map(function (r) {
      return '<div class="rule' + (st.rules[r[0]] ? '' : ' off') + '"><div class="pi">' + r[1] + '</div><div class="pt"><b>' + r[2] + '</b><small>' + esc(r[3](p)) + '</small></div>' + sw('rule_' + r[0], st.rules[r[0]], '', 'data-rule="' + r[0] + '"') + '</div>';
    }).join('');
    // params (don't clobber while editing)
    ['low_level', 'crit_level', 'night_media', 'hp_volume', 'spk_volume', 'heat_c', 'storage_pct', 'night_start', 'night_end'].forEach(function (k) { var e = $('#ap_' + k); if (e && document.activeElement !== e) e.value = p[k]; });
    ['hp_pause', 'hp_play'].forEach(function (k) { var e = $('#ap_' + k); if (e) e.checked = k === 'hp_pause' ? p[k] !== false : !!p[k]; });
    var hpl = $('#ap_hp_playlist'); if (hpl && document.activeElement !== hpl) hpl.value = p.hp_playlist || 'my liked songs';
    $('#ap_announce').checked = !!p.announce;
    // watched apps
    $('#apWatched').innerHTML = (st.watched.length ? st.watched.map(function (w) { return '<span class="chip wchip">' + esc(w.label) + ' <b data-unwatch="' + esc(w.pkg) + '">×</b></span>'; }).join('') : '<span class="muted small">No apps watched yet.</span>');
    // health
    $('#apHealth').innerHTML = PERM_ROWS.map(function (r) { var ok = st.perms[r[0]]; return '<div class="perm"><div class="pt"><b>' + r[1] + '</b><small>' + r[2] + '</small></div>' + (ok ? '<span class="dot ok">✓ OK</span>' : '<button class="btn sm" data-fix="' + r[0] + '">Fix</button>') + '</div>'; }).join('');
    $('#apOem').textContent = oemTips(st.maker);
    $('#apDebug').classList.toggle('hidden', !st.debug);
    renderLog();
  }
  function spark(v) {
    var w = 300, hh = 44, n = v.length, pts = v.map(function (x, i) { return (i * w / (n - 1)).toFixed(1) + ',' + (hh - 2 - x * (hh - 4) / 100).toFixed(1); }).join(' ');
    return '<svg viewBox="0 0 ' + w + ' ' + hh + '" preserveAspectRatio="none" style="width:100%;height:44px"><polyline fill="none" stroke="#22d3ee" stroke-width="2" points="' + pts + '"/></svg><div class="muted tiny">Battery, last ' + Math.round(n / 4) + ' h</div>';
  }
  function renderLog() {
    var l = (J(N.autoLog()) || []).slice().reverse().slice(0, 60);
    $('#apLog').innerHTML = l.length ? l.map(function (e) { return '<div class="lg"><span class="li">' + (ICON[e.rule] || '•') + '</span><div><small>' + fmtWhen(e.t) + '</small><div>' + esc(e.msg) + '</div></div></div>'; }).join('') : '<div class="muted small">Nothing yet. Everything Autopilot does shows up here.</div>';
  }
  function plural2(n, w) { return plural(n, w); }

  function pickApps() {
    var apps = (J(N.apps()) || []).sort(function (a, b) { return a.label.localeCompare(b.label); });
    var have = (st.watched || []).map(function (w) { return w.pkg; });
    PP.showModal('Watch an app', '<input id="apSearch" class="inp" placeholder="Search apps"><div id="apAppList" style="max-height:50vh;overflow:auto;margin-top:8px"></div>', null, null);
    function draw(q) {
      $('#apAppList').innerHTML = apps.filter(function (a) { return a.pkg !== 'com.kollar.phonepilot' && have.indexOf(a.pkg) < 0 && (!q || a.label.toLowerCase().indexOf(q) >= 0); })
        .map(function (a) { return '<div class="approw" data-add="' + esc(a.pkg) + '">' + esc(a.label) + '</div>'; }).join('');
    }
    draw(''); $('#apSearch').oninput = function () { draw(this.value.toLowerCase()); };
    $('#apAppList').onclick = function (e) {
      var t = e.target.closest('[data-add]'); if (!t) return;
      setWatched(have.concat([t.dataset.add])); $('#modal').classList.add('hidden');
    };
  }
  function setWatched(list) { N.autoSet('watched', JSON.stringify(list)); render(); }

  function bind() {
    $('#apOn').onchange = function () { N.autoSetOn(this.checked); setTimeout(render, 300); };
    document.getElementById('tab-autopilot').addEventListener('click', function (e) {
      var t = e.target.closest('[data-pause],[data-fix],[data-unwatch],[data-sim],#apAddApp,#apClearLog,#apResume,#apTick,#apSetTime,#apClearTime'); if (!t) return;
      if (t.dataset.pause) { N.autoPause(+t.dataset.pause); PP.toast(pauseText(+t.dataset.pause)); }
      else if (t.dataset.fix) N.autoFix(t.dataset.fix);
      else if (t.dataset.unwatch) setWatched(st.watched.map(function (w) { return w.pkg; }).filter(function (p) { return p !== t.dataset.unwatch; }));
      else if (t.dataset.sim) N.autoSimulate(t.dataset.sim);
      else if (t.id === 'apAddApp') { pickApps(); return; }
      else if (t.id === 'apClearLog') N.autoClearLog();
      else if (t.id === 'apResume') N.autoPause(0);
      else if (t.id === 'apTick') { N.autoTick(); PP.toast('Running all checks now'); }
      else if (t.id === 'apSetTime') { var v = $('#apTime').value.split(':'); N.autoSimulate('time:' + (+v[0] * 60 + +v[1])); }
      else if (t.id === 'apClearTime') { N.autoSimulate('time:-1'); N.autoSimulate('storage:-1'); N.autoSimulate('lowmem_off'); }
      setTimeout(render, 400);
    });
    document.getElementById('tab-autopilot').addEventListener('change', function (e) {
      var t = e.target;
      if (t.closest('[data-rule]')) { N.autoSet(t.closest('[data-rule]').dataset.rule, String(t.checked)); setTimeout(render, 200); }
      else if (t.id === 'ap_hp_playlist') { var mq = root.PilotParser && root.PilotParser.musicQuery ? root.PilotParser.musicQuery(t.value || 'my liked songs') : { query: t.value }; if (!mq.app) mq.app = 'spotify'; N.autoSet('hp_playlist', String(t.value || 'my liked songs')); N.autoSet('hp_playspec', JSON.stringify(mq)); setTimeout(render, 200); }
      else if (t.id && t.id.indexOf('ap_') === 0) { N.autoSet(t.id.slice(3), t.type === 'checkbox' ? String(t.checked) : String(t.value)); setTimeout(render, 200); }
    });
  }
  function onEvent() { if ($('#tab-autopilot').classList.contains('active')) render(); }
  // Ask once for the battery exemption (Autopilot can't restart itself in the background without it on Android 12+).
  function maybeAskBattery() {
    var s = J(N.autoState()); if (!s || s.asked_batt || s.perms.batteryOpt || !s.on) return;
    if (!$('#modal').classList.contains('hidden')) { setTimeout(maybeAskBattery, 4000); return; }
    N.autoAskedBattery();
    PP.showModal('Keep Autopilot running', 'Autopilot works by itself in the background: it watches battery, storage, memory, network and night hours, and keeps a log of everything it does.<br><br>Android may stop background apps to save battery. Allow Wonder Assistant to run <b>unrestricted</b> so Autopilot keeps working and can restart itself. You\'ll see one system prompt.<br><br><small class="muted">' + esc(oemTips(s.maker)) + '</small>',
      function () { N.autoFix('batteryOpt'); }, null);
  }
  api.render = render; api.onEvent = onEvent; api.maybeAskBattery = maybeAskBattery;
  function init() { if (!$('#tab-autopilot')) return; bind(); render(); setInterval(function () { if ($('#tab-autopilot').classList.contains('active') && !document.hidden) render(); }, 5000); setTimeout(maybeAskBattery, 2500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
