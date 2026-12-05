/* Desktop preview only: a fake PilotNative so the UI can be rendered in a normal browser. Ignored on the phone. */
(function () {
  if (window.PilotNative) return;
  window.PP_DEMO = true;
  var st = { torch: false, dnd: false, rot: false, ringer: 'normal', bright: 170, auto: false,
    vol: { media: { cur: 9, max: 15 }, ring: { cur: 5, max: 7 }, alarm: { cur: 6, max: 7 }, notification: { cur: 4, max: 7 }, call: { cur: 4, max: 5 } } };
  var g = { mic: true, contacts: true, call: true, sms: false, usage: true, writeSettings: true, dnd: true, a11y: false, a11yRunning: false, notifListener: false, speechAvailable: true, tts: true };
  var log = function (m) { console.log('[native]', m); };
  window.PilotNative = {
    status: function () {
      return JSON.stringify({
        battery: { pct: 78, charging: true, status: 2, plugged: 2, tempC: 31.4, health: 2, voltage: 4182, tech: 'Li-ion', currentUa: 1250000, chargeTimeMs: 2460000 },
        storage: { total: 128e9, free: 47.3e9 }, memory: { total: 8e9, avail: 3.1e9, low: false },
        cpu: { cores: 8, abi: 'arm64-v8a', hardware: 'qcom', soc: 'Qualcomm SM8550', freqMhz: [{ cur: 1190, max: 2016 }, { cur: 960, max: 2016 }, { cur: 1420, max: 2016 }, { cur: 806, max: 2016 }, { cur: 2240, max: 2803 }, { cur: 1800, max: 2803 }, { cur: 2650, max: 2803 }, { cur: 3187, max: 3187 }] },
        network: { type: 'wifi', validated: true, vpn: false, downKbps: 240000, upKbps: 48000, metered: false, wifiOn: true, rssi: -54, wifiLevel: 4, linkMbps: 866, freqMhz: 5180, carrier: 'T-Mobile', simReady: true, cellLevel: 3, btOn: true, airplane: false,
          rxBoot: 3.4e9, txBoot: 412e6, wifiToday: 1.27e9, mobileToday: 186e6, wifiMonth: 38.4e9, mobileMonth: 6.2e9 },
        device: { maker: 'Samsung', model: 'Galaxy S23', android: '14', sdk: 34, patch: '2026-10-01', uptimeMs: 3 * 864e5 + 5 * 36e5, screen: '1080x2340', dpi: 420, locale: 'en-US' },
        controls: { volume: st.vol, torch: st.torch, hasTorch: true, brightness: st.bright, autoBrightness: st.auto, rotationLocked: st.rot, ringer: st.ringer, dnd: st.dnd, musicActive: false },
        grants: g });
    },
    usage: function () { return JSON.stringify([['YouTube', 94], ['Fourfold Fury', 71], ['Chrome', 38], ['Messages', 22], ['Instagram', 19], ['Spotify', 12], ['Camera', 6]].map(function (a) { return { label: a[0], pkg: a[0].toLowerCase(), ms: a[1] * 60000 }; })); },
    apps: function () { return JSON.stringify(['YouTube', 'Spotify', 'Chrome', 'Camera', 'Messages', 'Phone', 'Maps', 'Gmail', 'Fourfold Fury', 'Calculator', 'Clock', 'Play Store', 'Instagram', 'WhatsApp', 'Settings'].map(function (l) { return { label: l, pkg: 'pkg.' + l.toLowerCase().replace(/ /g, '') }; })); },
    contacts: function () { return JSON.stringify([{ name: 'Mom', number: '+1 555 0100', type: 'Mobile' }, { name: 'Dad', number: '+1 555 0104', type: 'Home' }, { name: 'John Smith', number: '555-0101', type: 'Mobile' }, { name: 'Sarah Connor', number: '555-0103', type: 'Mobile' }]); },
    openApp: function (p) { log('openApp ' + p); return true; }, call: function (n) { log('call ' + n); return 'calling'; }, sms: function (n, b, d) { log('sms ' + n + ' ' + b); return d ? 'sent' : 'compose'; },
    alarm: function (h, m, l) { log('alarm ' + h + ':' + m); return true; }, timer: function (s) { log('timer ' + s); return true; }, showAlarms: function () { return true; },
    torch: function (on) { st.torch = on; return true; }, setVolume: function (s, l) { st.vol[s].cur = l; return 'ok'; }, adjustVolume: function (s, d) { var v = st.vol[s]; v.cur = Math.max(0, Math.min(v.max, v.cur + d)); return 'ok'; }, mute: function () { return 'ok'; },
    brightness: function (l, a) { st.bright = l; st.auto = a; return 'ok'; }, rotationLock: function (l) { st.rot = l; return 'ok'; }, dnd: function (on) { st.dnd = on; return 'ok'; }, ringer: function (m) { st.ringer = m; return 'ok'; },
    wifi: function () { return 'panel'; }, bluetooth: function () { return 'panel'; }, panel: function (n) { log('panel ' + n); return true; }, grant: function (w) { log('grant ' + w); return true; }, requestPerms: function (n) { log('perm ' + n); },
    webSearch: function (q) { log('search ' + q); return true; }, navigate: function (p) { log('nav ' + p); return true; }, openUrl: function () { return true; }, media: function (c) { log('media ' + c); return true; },
    notifications: function () { return null; }, globalAction: function (a) { return g.a11yRunning ? 'ok' : 'off'; },
    listen: function (mode) { setTimeout(function () { PP.cb('speech', JSON.stringify({ type: 'ready', mode: mode })); }, 50); }, stopListening: function () {}, setWake: function () {},
    setListenLoop: function (m) { window.__loop = m; }, setBgListen: function (b, m) { window.__bg = [b, m]; }, bgState: function () { return JSON.stringify({ bg: !!(window.__bg && window.__bg[0]), mode: window.__bg ? window.__bg[1] : 'off', micFgs: true, state: 'listening', pausedUntil: 0 }); }, bgPause: function () {}, isLocked: function () { return !!window.__locked; }, unlock: function () { setTimeout(function () { window.__locked = false; PP.cb('unlock', '{"ok":true}'); }, 200); }, setLearning: function (v) { window.__learn = v; }, learnedTuning: function () { return JSON.stringify(window.__tuning || { lowbatt_dim: 45, heat_dim: 35, night_media: 30, ov_lowbatt: 1, ov_heat: 0, ov_night: 0 }); }, resetTuning: function () { window.__tuning = { lowbatt_dim: 30, heat_dim: 35, night_media: 30, ov_lowbatt: 0, ov_heat: 0, ov_night: 0 }; }, nightMode: function (on) { window.__night = on; }, routines: function () { return JSON.stringify(window.__routines || []); }, addRoutine: function (j) { var r = JSON.parse(j); r.id = 'r' + Date.now(); (window.__routines = window.__routines || []).push(r); return true; }, removeRoutine: function (id) { window.__routines = (window.__routines || []).filter(function (r) { return r.id !== id; }); }, exportLearned: function (j) { window.__export = j; return 'Download/WonderAssistant-learned-demo.json'; }, toBackground: function () { window.__toBg = (window.__toBg || 0) + 1; }, fromBackground: function () { return false; }, takeHeard: function () { var h = window.__heard; window.__heard = null; return h || null; }, armFollowUp: function (sec) { window.__armed = sec; setTimeout(function () { PP.cb('conv', JSON.stringify({ type: 'follow_start', ms: sec * 1000 })); }, 50); },
    endFollowUp: function () { setTimeout(function () { PP.cb('conv', JSON.stringify({ type: 'follow_end' })); }, 10); }, voicePolicy: function () { return window.__policy || '{"block":false}'; },
    autoLogVoice: function () {}, logAction: function (r, m) { (window.__actions = window.__actions || []).push(m); },
    smsTo: function (n, b, d, name) { (window.__sms = window.__sms || []).push([n, b]); setTimeout(function () { PP.cb('smsStatus', JSON.stringify({ ok: true, code: -1, to: n, name: name })); }, 400); return 'sent'; },
    llmState: function () { return JSON.stringify({ lib: true, loaded: window.__mockReady ? 'qwen2.5-1.5b' : null, active: window.__mockReady ? 'qwen2.5-1.5b' : '', freeBytes: 40e9, models: [
      { id: 'qwen2.5-1.5b', name: 'Qwen2.5 1.5B Instruct (Q4_K_M)', bytes: 1117320736, license: 'Apache-2.0', note: 'Smart: best answers. Needs about 2 GB free RAM (phones with 6 GB+).', ready: !!window.__mockReady, status: window.__mockDl ? 'downloading' : undefined, done: window.__mockDl ? 412e6 : undefined },
      { id: 'qwen2.5-0.5b', name: 'Qwen2.5 0.5B Instruct (Q4_K_M)', bytes: 491400032, license: 'Apache-2.0', note: 'Lite: faster and smaller, simpler answers. Works on 3–4 GB phones.', ready: false }] }); },
    llmDownload: function () { window.__mockDl = true; return 'started'; }, llmCancel: function () { window.__mockDl = false; }, llmDelete: function () {}, llmActive: function () {}, llmAdopt: function () {}, llmBusy: function () { return false; }, llmStop: function () {}, llmInfo: function () { return 'mock'; }, onWifi: function () { return true; },
    llmGenerate: function (id, msgs) {
      window.__lastMsgs = msgs; (window.__allMsgs = window.__allMsgs || []).push(msgs); if (window.__mockReplyFn) window.__mockReply = window.__mockReplyFn(JSON.parse(msgs));
      var reply = window.__mockReply || 'Black holes are regions where gravity is so strong that nothing, not even light, can escape. They form when massive stars collapse. The boundary is called the **event horizon**.';
      var toks = reply.match(/\S+\s*/g), i = 0;
      PP.cb('llm', JSON.stringify({ type: 'loading', id: id }));
      setTimeout(function () { PP.cb('llm', JSON.stringify({ type: 'loaded', id: id, info: 'ok' })); var t = setInterval(function () { if (i < toks.length) PP.cb('llm', JSON.stringify({ type: 'token', id: id, text: toks[i++] })); else { clearInterval(t); PP.cb('llm', JSON.stringify({ type: 'done', id: id, text: reply, tokens: toks.length * 1.3 | 0, ms: toks.length * 90 })); } }, 15); }, 50);
    },
    webLookup: function (id, q) { setTimeout(function () { PP.cb('web', JSON.stringify({ id: id, result: { query: q, results: [{ title: 'SpaceX Starship flight update', url: 'https://www.space.com/starship', snippet: 'The latest Starship test flight reached orbit and splashed down on target.' }, { title: 'SpaceX news', url: 'https://www.reuters.com/spacex', snippet: 'Reuters coverage of SpaceX.' }], wiki: { title: 'SpaceX', extract: 'Space Exploration Technologies Corp. (SpaceX) is an American spacecraft manufacturer and launch provider founded in 2002 by Elon Musk.', url: 'https://en.wikipedia.org/wiki/SpaceX' } } })); }, 120); },
    updateState: function () { return JSON.stringify({ current: '1.1', currentCode: 2, auto: true, state: 'up_to_date', detail: '1.1', latest: '1.1', latestCode: 2, notes: '', lastCheck: Date.now() - 600000, canInstall: false }); },
    checkUpdate: function () { setTimeout(function () { PP.cb('update', PilotNative.updateState()); }, 200); }, setAutoUpdate: function () {}, allowInstalls: function () { return true; }, setUpdateBase: function () {}, requestNotifications: function () {},
    navState: function () { var n = window.__nav || { state: 'ok', wss: false, keep: true, everOn: true, overlay: true, fsi: true, enabled: true, bound: true, restricted: false, pkg: 'com.kollar.phonepilot' }; return JSON.stringify(n); },
    navFix: function () { var n = JSON.parse(this.navState()); window.__navFixed = (window.__navFixed || 0) + 1; if (n.wss && n.state !== 'restricted') { n.state = 'ok'; window.__nav = n; return 'starting'; } return n.state; },
    navOpen: function (w) { window.__navOpen = w; return true; }, navKeep: function (v) { var n = JSON.parse(this.navState()); n.keep = v; window.__nav = n; }, navOff: function () { var n = JSON.parse(this.navState()); n.state = 'off'; n.keep = false; window.__nav = n; },
    navAdb: function () { return 'adb shell pm grant com.kollar.phonepilot android.permission.WRITE_SECURE_SETTINGS'; }, copyText: function (t) { window.__copied = t; return true; },
    bubbleState: function () { return JSON.stringify(window.__bub || { on: false, showing: false, overlay: true, a11y: true, hideFull: true }); },
    setBubble: function (on) { var b = JSON.parse(this.bubbleState()); b.on = on; b.showing = on && b.overlay; window.__bub = b; return b.overlay || b.a11y || !on ? 'ok' : 'needs_overlay'; },
    setBubbleHideFull: function (v) { var b = JSON.parse(this.bubbleState()); b.hideFull = v; window.__bub = b; }, openMiniPanel: function () { window.__mini = (window.__mini || 0) + 1; },
    takeTab: function () { var t = window.__tab || null; window.__tab = null; return t; },
    autoState: function () { var m = window.__ap || (window.__ap = { on: true, paused: false, pausedUntil: 0, rules: { r_lowbatt: true, r_critbatt: true, r_full: true, r_night: true, r_headset: true, r_storage: true, r_memory: true, r_watched: true, r_heat: true, r_netlost: true, r_perms: true }, watched: [{ pkg: 'com.spotify.music', label: 'Spotify' }] });
      var now = Date.now(), hist = []; for (var i = 0; i < 40; i++) hist.push({ t: now - (40 - i) * 900000, b: Math.max(5, 95 - i * 2 + (i > 30 ? (i - 30) * 6 : 0)), s: 41, m: 37 });
      return JSON.stringify({ on: m.on, paused: m.paused, pausedUntil: m.pausedUntil, running: true, lastTick: now - 20000, wdLast: now - 400000, actionsToday: 5, night: false, inNight: false, debug: false, timeOverride: -1, maker: 'Google', asked_batt: true,
        rules: m.rules, params: { low_level: 20, crit_level: 10, night_start: '23:00', night_end: '07:00', night_media: 30, hp_volume: 40, spk_volume: 25, heat_c: 42, storage_pct: 10, announce: true },
        watched: m.watched, perms: { batteryOpt: true, notifications: true, exactAlarms: false, writeSettings: true, dnd: true, usage: true, a11y: false },
        snap: { level: 78, plugged: false, tempC: 31.4, storPct: 41, memPct: 37, online: true, topApps: [{ app: 'YouTube', min: 48 }, { app: 'Chrome', min: 22 }, { app: 'Wonder Assistant', min: 17 }], t: now }, history: hist }); },
    autoLog: function () { var n = Date.now(); return JSON.stringify([
      { t: n - 7.2e6, rule: 'night', msg: 'Good morning. Did: Do Not Disturb off, ringer restored.' },
      { t: n - 5.1e6, rule: 'headset', msg: 'Headphones connected: media volume set to 40% (was 87%).' },
      { t: n - 3.0e6, rule: 'storage', msg: 'Storage low (8% free). Cleared 212.4 MB of Wonder Assistant cache; Android trimmed 1.31 GB of app caches. Now 31% free.' },
      { t: n - 1.9e6, rule: 'watched', msg: 'Spotify was closed, so I reopened it.' },
      { t: n - 9.0e5, rule: 'lowbatt', msg: 'Battery low at 19%. Did: flashlight off, brightness 30%.' },
      { t: n - 2.0e5, rule: 'battery', msg: 'Charging, so battery saving was undone.' }]); },
    autoSetOn: function (on) { window.__ap.on = on; }, autoPause: function (m) { window.__ap.paused = m > 0; window.__ap.pausedUntil = Date.now() + m * 60000; },
    autoSet: function (k, v) { if (k.indexOf('r_') === 0) window.__ap.rules[k] = v === 'true'; }, autoClearLog: function () {}, autoTick: function () {}, autoFix: function () { return true; }, autoAskedBattery: function () {}, autoSimulate: function () { return 'ok'; },
    // 1.5: media sessions, apps, screen agent (desktop preview / headless tests)
    mediaAccess: function () { return window.__mediaAccess !== false; },
    mediaCmd: function (a, p, arg) { (window.__mcmd = window.__mcmd || []).push([a, arg]); var m = window.__media; if (!m) return JSON.stringify({ ok: false, via: 'none', detail: window.__mediaAccess === false ? 'needs_access' : 'nothing_playing', access: window.__mediaAccess !== false });
      if ((a === 'shuffle' || a === 'repeat' || a === 'like') && !m.custom) return JSON.stringify({ ok: false, via: 'session', app: m.app, detail: 'unsupported', access: true });
      if (a === 'pause') m.state = 'paused'; if (a === 'play') m.state = 'playing'; return JSON.stringify({ ok: true, via: 'session', pkg: m.pkg, app: m.app, access: true }); },
    nowPlaying: function () { var m = window.__media; return JSON.stringify(m ? { ok: true, access: true, pkg: m.pkg, app: m.app, title: m.title, artist: m.artist, state: m.state || 'playing' } : { ok: false, access: window.__mediaAccess !== false }); },
    playMusic: function (id, spec) { var sp = JSON.parse(spec); (window.__plays = window.__plays || []).push(sp); setTimeout(function () { var t = sp.query ? sp.query.replace(/\b\w/g, function (c) { return c.toUpperCase(); }) : 'Liked Songs'; window.__media = { pkg: 'com.spotify.music', app: 'Spotify', title: t, artist: sp.artist || 'Test Artist', state: 'playing', custom: true }; PP.cb('music', JSON.stringify({ id: id, ok: true, via: 'intent', msg: 'Playing ' + t + ' by ' + (sp.artist || 'Test Artist') + '.', title: t, artist: sp.artist || 'Test Artist' })); }, 150); },
    intent: function (j) { (window.__intents = window.__intents || []).push(JSON.parse(j)); return JSON.stringify(window.__noHandler ? { ok: false, error: 'no_handler' } : { ok: true, handlers: 1 }); },
    installed: function (p) { return (window.__installed || ['com.spotify.music', 'com.whatsapp', 'com.google.android.youtube']).indexOf(p) >= 0; },
    storePage: function (p) { window.__store = p; return true; },
    agentState: function () { return JSON.stringify({ nav: !!(g.a11yRunning || window.__nav15), running: false, recording: !!window.__rec }); },
    screenRead: function () { return JSON.stringify({ ok: !!window.__nav15, pkg: 'com.android.settings', app: 'Settings', items: [] }); },
    screenAct: function (id, spec) { var sp = JSON.parse(spec); (window.__screen = window.__screen || []).push(sp); setTimeout(function () {
      var risky = /send|buy|delete|post/i.test((sp.target || '') + ' ' + (sp.enter ? sp.text : ''));
      var r = risky && !sp.confirmed && (sp.do === 'tap' || sp.do === 'type') ? { ok: false, needsConfirm: true, msg: 'Should I tap “' + sp.target + '”?' } : { ok: true, msg: sp.do === 'read' ? 'Settings shows: Network, Display, Sound.' : sp.do === 'tap' ? 'Tapped ' + sp.target + '.' : sp.do === 'nth' ? 'Tapped item ' + sp.nth + '.' : sp.do === 'type' ? 'Typed “' + sp.text + '”.' : 'Done.' };
      r.id = id; PP.cb('screen', JSON.stringify(r)); }, 60); },
    agentRun: function (id, goal, pkg, src) { window.__agent = { goal: goal, pkg: pkg, src: src }; setTimeout(function () { PP.cb('agent', JSON.stringify({ id: id, ok: true, msg: 'Done: ' + goal + '.' })); }, 200); },
    agentStop: function () { window.__agentStopped = true; }, agentConfirm: function (y) { window.__agentYes = y; },
    watchStart: function () { if (!window.__nav15) return false; window.__rec = true; return true; }, watchStop: function () { window.__rec = false; window.__tab = 'watchdone'; setTimeout(function () { PP.openPendingTab(); }, 50); return window.__watch || '[]'; },
    takeWatch: function () { return window.__watch || '[]'; },
    speak: function (t, id) { setTimeout(function () { PP.cb('ttsDone', JSON.stringify({ id: id })); }, 300); }, stopSpeaking: function () {}, vibrate: function () {}, version: function () { return '1.0-demo'; }
  };
  // 1.6 Bluetooth & noise (demo)
  var nz = { sens: 5, gate: 'auto', btForce: true, phrase: 'hey pilot', samples: 0, voice: false, enrolled: false, btMic: true, route: 'phone', ignored: [], bias: 0, ignore: [] };
  var P0 = window.PilotNative;
  function routeJ() { var k = window.__route || nz.route, bt = /^(bt_sco|ble|a2dp)$/.test(k); return { kind: k === 'a2dp' ? 'phone' : k, name: k === 'a2dp' ? 'JBL Flip (no mic) → phone microphone' : bt ? (window.__car ? 'Toyota Camry' : 'Pixel Buds Pro') : 'Phone microphone', bt: bt, a2dpOnly: k === 'a2dp', car: !!window.__car, profile: window.__car ? 'car' : bt && k !== 'a2dp' ? 'bt' : 'phone', btMic: bt && k !== 'a2dp' }; }
  P0.noiseState = function () { var b = JSON.parse(P0.bgState()), r = routeJ(); b.route = r; b.sens = nz.sens; b.gate = nz.gate; b.btForce = nz.btForce; b.wakePhrase = nz.phrase; b.wakeSamples = nz.samples; b.voiceMatch = nz.voice; b.voiceEnrolled = nz.enrolled; b.btMic = nz.btMic; b.gateAvailable = true; b.gateActive = r.bt; b.effMode = b.mode === 'free' && nz.btForce && r.bt ? 'wake' : b.mode; b.meterDb = -52 + Math.random() * 8 + (window.__talk ? 25 : 0); b.floorDb = r.car ? -48 : -60; b.speech = !!window.__talk; b.effects = 'noise suppressor, echo canceller, gain control'; b.ignored = nz.ignored; b.noiseRejected = window.__nr || 0; b.speechIgnored = nz.ignored.length; b.bias = nz.bias; return JSON.stringify(b); };
  P0.noiseMeter = function (on) { window.__meter = on; };
  P0.calibrateNoise = function () { setTimeout(function () { PP.cb('noiseCal', JSON.stringify({ ok: true, profile: routeJ().profile, floorDb: routeJ().car ? -46 : -61, peakDb: routeJ().car ? -37 : -58, speechHeard: false })); }, 400); };
  P0.recordWakeSample = function () { setTimeout(function () { nz.samples = Math.min(5, nz.samples + 1); PP.cb('wakeSample', JSON.stringify({ ok: true, n: nz.samples })); }, 300); };
  P0.clearWakeSamples = function () { nz.samples = 0; };
  P0.enrollVoice = function () { setTimeout(function () { nz.enrolled = true; nz.voice = true; PP.cb('voiceEnroll', JSON.stringify({ ok: true, speechMs: 3200 })); }, 300); };
  P0.clearVoice = function () { nz.enrolled = false; nz.voice = false; };
  P0.setNoise = function (j) { var o = JSON.parse(j); if ('sens' in o) nz.sens = o.sens; if ('gate' in o) nz.gate = o.gate; if ('bt_force_wake' in o) nz.btForce = o.bt_force_wake; if ('wake_phrase' in o) { nz.phrase = o.wake_phrase; nz.samples = 0; } if ('voice_match' in o) nz.voice = o.voice_match; if ('bt_mic' in o) nz.btMic = o.bt_mic; if (o.bias_reset) { nz.bias = 0; nz.ignore = []; } window.__noise = nz; };
  P0.notForMe = function (t) { nz.bias = Math.min(0.3, nz.bias + 0.05); nz.ignore.push(t); window.__notForMe = (window.__notForMe || []).concat([t]); };
  P0.wasForMe = function (t) { nz.bias = Math.max(-0.15, nz.bias - 0.05); window.__wasForMe = t; };
  P0.wakeInfo = function () { var r = routeJ(); return JSON.stringify({ phrase: nz.phrase, btForced: nz.btForce && r.bt, window: 8000 }); };
  P0.simRoute = function (k) { window.__route = k || null; };
  P0.bgSimulateEv = function () {};
  window.__nz = nz;
  // 1.8: voices + speech events (so the robot face moves in the browser preview/tests)
  window.__voice = window.__voice || { voice: '', preset: 'natural', pitch: 1, rate: 1, effect: 'none' };
  window.__voices = window.__voices || [
    { name: 'en-us-x-sfg-local', locale: 'en-US', lang: 'English', country: 'US', countryName: 'United States', quality: 400, network: false, installed: true },
    { name: 'en-us-x-iol-local', locale: 'en-US', lang: 'English', country: 'US', countryName: 'United States', quality: 400, network: false, installed: true },
    { name: 'en-us-x-tpf-local', locale: 'en-US', lang: 'English', country: 'US', countryName: 'United States', quality: 300, network: false, installed: true },
    { name: 'en-us-x-iom-network', locale: 'en-US', lang: 'English', country: 'US', countryName: 'United States', quality: 500, network: true, installed: true },
    { name: 'en-gb-x-rjs-local', locale: 'en-GB', lang: 'English', country: 'GB', countryName: 'United Kingdom', quality: 400, network: false, installed: true },
    { name: 'en-gb-x-gba-local', locale: 'en-GB', lang: 'English', country: 'GB', countryName: 'United Kingdom', quality: 400, network: false, installed: true },
    { name: 'en-in-x-ahp-local', locale: 'en-IN', lang: 'English', country: 'IN', countryName: 'India', quality: 300, network: false, installed: true },
    { name: 'es-es-x-eee-local', locale: 'es-ES', lang: 'Spanish', country: 'ES', countryName: 'Spain', quality: 300, network: false, installed: true },
    { name: 'fr-fr-x-frd-local', locale: 'fr-FR', lang: 'French', country: 'FR', countryName: 'France', quality: 300, network: false, installed: false }];
  window.__spoken = [];
  function fakeSpeak(text, id, cfg) {
    window.__spoken.push({ text: text, id: id, cfg: cfg || window.__voice });
    var words = String(text).split(/\s+/).filter(Boolean), ms = Math.max(600, words.length * 260 / ((cfg || window.__voice).rate || 1)), env = [];
    for (var k = 0; k < ms / 20; k++) env.push(Math.round(Math.max(0, Math.sin(k / 5.3)) * Math.abs(Math.sin(k / 23)) * 100) / 100);
    var send = function (ev, d) { PP.cb('voice', JSON.stringify({ ev: ev, d: d })); };
    send('speak_start', { id: id, text: text });
    setTimeout(function () { send('mouth', { id: id, env: env, frameMs: 20, ms: ms, text: text }); }, 40);
    setTimeout(function () { send('speak_done', { id: id }); PP.cb('ttsDone', JSON.stringify({ id: id })); }, ms + (window.__ttsExtra || 60));
  }
  P0.speak = function (t, id) { fakeSpeak(t, id); };
  P0.voiceList = function () { return JSON.stringify({ ready: true, failed: false, engine: 'com.google.android.tts', voices: window.__voices, sys: 'en-US', default: 'en-us-x-sfg-local', neural: window.__nv.installed, neuralOk: true, custom: window.__cv }); };
  // 1.9 mock: self-model (what the native SelfModel returns)
  window.__self = window.__self || { muted: false, style: 'friendly', problems: [], told: {}, journal: [], open: {} };
  function selfSnap() {
    var v = window.__voice || {}, cv = (window.__cv || []).filter(function (x) { return x.id === v.cv; })[0];
    return { name: 'Wonder Assistant', assistant: 'Wonder', version: '1.9', code: 10, uptimeMs: 2 * 3600000 + 5 * 60000, updatedAt: Date.parse('2026-11-22T20:00:00'), device: 'Google Pixel 8, Android 14',
      perms: { mic: true, contacts: true, call: true, sms: true, notifications: true, usage: false, writeSettings: false, dnd: true, a11y: true, notifListener: false, batteryOpt: true, installs: false, exactAlarms: true, overlay: true, a11yBound: true, bluetooth: 'not needed' },
      features: { autopilot: true, bgListen: true, bubble: true, talkFace: true, voiceNav: true, neural: true, autoUpdate: true },
      service: { running: true, listen: 'listening', micFgs: true }, voice: { preset: v.preset, effect: v.effect || 'none', pitch: v.pitch || 1, rate: v.rate || 1, custom: v.preset === 'cv' && cv ? cv.name : undefined, engineVoice: v.voice || '' },
      ai: { model: 'qwen2.5-0.5b', ready: true, loaded: '' }, resources: { battery: 78, charging: true, memFreeMB: 3120, memTotalMB: 7800, storageFreeGB: 41.2, storageTotalGB: 128 },
      music: { mode: window.__music.mode, playing: true, app: 'Spotify', recStealsFocus: false, wakeDetector: { supported: true }, log: window.__music.log },
      crashes: { count: 0 }, events: window.__selfEvents || [], update: { available: false, latest: '1.9', lastCheck: Date.now() - 3600000 },
      problems: window.__self.problems, monitor: { muted: window.__self.muted, style: window.__self.style, lastCheck: window.__self.lastCheck || 0, notices: 0, repairs: 0, journal: window.__self.journal } };
  }
  window.__music = window.__music || { mode: 'duck', log: [] };
  P0.musicGuard = function () { return JSON.stringify({ mode: window.__music.mode, playing: true, app: 'Spotify', log: window.__music.log, wakeDetector: { supported: true } }); };
  P0.setMusicMode = function (m) { window.__music.mode = m; };
  window.__answerBg = true; P0.answerBg = function () { return window.__answerBg; }; P0.setAnswerBg = function (on) { window.__answerBg = !!on; };   // 2.0
  P0.whyOpened = function () { return 'I haven\'t opened by myself.' + (window.__answerBg ? ' Answer in background is on, so I answer over the app you\'re using and only open when you ask me to, like “open Wonder Assistant”.' : ' Answer in background is off, so I open to answer.'); };
  P0.musicTest = function () { return 'mock'; };
  P0.selfModel = function () { return JSON.stringify(selfSnap()); };
  P0.selfCheck = function () {
    var S = window.__self, now = Date.now(), fresh = [], tell = []; S.lastCheck = now;
    S.problems.forEach(function (q) { if (!S.open[q.id]) { S.open[q.id] = now; S.journal.push({ t: now, kind: 'found', id: q.id, text: q.say }); if (q.sev !== 'info') fresh.push(q); } });
    Object.keys(S.open).forEach(function (id) { if (!S.problems.some(function (q) { return q.id === id; })) { delete S.open[id]; S.journal.push({ t: now, kind: 'fixed', id: id, text: 'No longer a problem.' }); } });
    if (!S.muted) fresh.forEach(function (q) { if (!S.told[q.id]) { S.told[q.id] = now; tell.push(q); S.journal.push({ t: now, kind: 'told', id: q.id, text: q.say }); } });
    return JSON.stringify({ problems: S.problems, new: fresh, tell: tell, resolved: [], repaired: [], muted: S.muted });
  };
  P0.selfPrefs = function (j) { var o = JSON.parse(j); if ('muted' in o) window.__self.muted = !!o.muted; if (o.style) window.__self.style = o.style; };
  P0.selfRepair = function (id) { window.__self.repaired = id; window.__self.problems = window.__self.problems.filter(function (q) { return q.id !== id && q.fix !== id; }); return true; };
  P0.selfSimulate = function () { return 'mock'; };
  // 1.9 mock: custom voices + neural voices
  window.__cv = window.__cv || []; window.__nv = window.__nv || { available: true, espeak: false, installed: [], free: 4e9, downloading: [] };
  function cvEmit(ev, d) { setTimeout(function () { if (window.PP && PP.cb) PP.cb(ev, d); }, 30); }
  function cvFind(id) { return window.__cv.filter(function (x) { return x.id === id; })[0]; }
  function cvUniq(n, skip) { var b = n, i = 2; while (window.__cv.some(function (x) { return x.id !== skip && x.name.toLowerCase() === n.toLowerCase(); })) n = b + ' ' + (i++); return n; }
  P0.cvList = function () { return JSON.stringify(window.__cv); };
  P0.cvSave = function (j) { var v = JSON.parse(j), n = String(v.name || '').trim().slice(0, 40); if (!n) return JSON.stringify({ ok: false, error: 'Give the voice a name.' });
    if (!v.id) n = cvUniq(n); else if (window.__cv.some(function (x) { return x.id !== v.id && x.name.toLowerCase() === n.toLowerCase(); })) return JSON.stringify({ ok: false, error: 'You already have a voice called "' + n + '".' });
    var o = { id: v.id || ('cv' + Date.now().toString(36) + Math.floor(Math.random() * 1e4)), name: n, voice: v.voice || '', pitch: +v.pitch || 1, rate: +v.rate || 1, effect: v.effect || 'none', intensity: v.intensity == null ? 1 : +v.intensity };
    var i = window.__cv.findIndex(function (x) { return x.id === o.id; }); if (i >= 0) window.__cv[i] = o; else window.__cv.push(o); return JSON.stringify({ ok: true, voice: o }); };
  P0.cvRename = function (id, n) { var v = cvFind(id); n = String(n || '').trim(); if (!v || !n) return JSON.stringify({ ok: false, error: 'Give the voice a name.' }); if (window.__cv.some(function (x) { return x.id !== id && x.name.toLowerCase() === n.toLowerCase(); })) return JSON.stringify({ ok: false, error: 'You already have a voice called "' + n + '".' }); v.name = n; return JSON.stringify({ ok: true, voice: v }); };
  P0.cvDuplicate = function (id) { var v = cvFind(id); if (!v) return JSON.stringify({ ok: false }); var o = Object.assign({}, v, { id: 'cv' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), name: cvUniq(v.name + ' copy') }); window.__cv.push(o); return JSON.stringify({ ok: true, voice: o }); };
  P0.cvDelete = function (id) { window.__cv = window.__cv.filter(function (x) { return x.id !== id; }); if (window.__voice.cv === id) { window.__voice.preset = 'natural'; window.__voice.cv = ''; } return true; };
  P0.cvUse = function (id) { var v = cvFind(id); if (!v) return false; Object.assign(window.__voice, { preset: 'cv', cv: id, voice: v.voice, pitch: v.pitch, rate: v.rate, effect: v.effect, intensity: v.intensity }); return true; };
  P0.cvExportText = function (id) { return JSON.stringify({ type: 'phonepilot-voices', version: 1, app: 'Wonder Assistant', voices: id ? window.__cv.filter(function (x) { return x.id === id; }) : window.__cv }); };
  P0.cvImportText = function (t) { var j = JSON.parse(t), added = []; (j.voices || []).forEach(function (v) { v = Object.assign({}, v, { id: 'cv' + Math.random().toString(36).slice(2, 8), name: cvUniq(v.name) }); window.__cv.push(v); added.push(v.name); }); return JSON.stringify({ ok: true, added: added, missing: 0 }); };
  P0.cvExport = function (id, fn) { window.__cvExported = P0.cvExportText(id); cvEmit('cv_export', { ok: true, name: fn }); };
  P0.cvImport = function () { if (window.__cvImportFile) { var r = JSON.parse(P0.cvImportText(window.__cvImportFile)); r.ok = true; cvEmit('cv_import', r); } else cvEmit('cv_import', { cancelled: true }); };
  P0.cvShare = function (id) { window.__cvShared = id || 'all'; return true; };
  P0.neuralState = function () { return JSON.stringify(window.__nv); };
  P0.neuralDownload = function (j) { var sp = JSON.parse(j), tot = sp.bytes || 21e6, done = 0; window.__nv.downloading.push(sp.id);
    var t = setInterval(function () { if (window.__nv.downloading.indexOf(sp.id) < 0) { clearInterval(t); cvEmit('neural', { id: sp.id, state: 'cancelled' }); return; }
      done = Math.min(tot, done + tot / (window.__nvSteps || 4)); if (done < tot) { cvEmit('neural', { id: sp.id, state: 'downloading', done: done, total: tot }); return; }
      clearInterval(t); window.__nv.downloading = window.__nv.downloading.filter(function (x) { return x !== sp.id; }); window.__nv.espeak = true;
      window.__nv.installed.push({ id: sp.id, name: sp.name, lang: sp.lang, license: sp.license, gender: sp.gender, source: 'catalog', sampleRate: 22050, speakers: 1, bytes: tot + 18e6 }); cvEmit('neural', { id: sp.id, state: 'done', done: tot, total: tot }); }, window.__nvTick || 250);
    return JSON.stringify({ ok: true }); };
  P0.neuralCancel = function (id) { window.__nv.downloading = window.__nv.downloading.filter(function (x) { return x !== id; }); return true; };
  P0.neuralDelete = function (id) { window.__nv.installed = window.__nv.installed.filter(function (x) { return x.id !== id; }); if (window.__voice.voice === 'neural:' + id) window.__voice.voice = ''; return true; };
  P0.neuralImport = function () { cvEmit('neural_import', { busy: true }); setTimeout(function () { var m = { id: 'imp-de_de-eva_k-x_low', name: 'Eva K (de_DE)', lang: 'de_DE', license: 'see MODEL_CARD', source: 'import', sampleRate: 16000, speakers: 1, bytes: 25e6 }; window.__nv.installed.push(m); window.__nv.espeak = true; cvEmit('neural_import', { ok: true, id: m.id, name: m.name, voice: m }); }, 300); };
  P0.voiceGet = function () { return JSON.stringify(window.__voice); };
  P0.voiceSet = function (j) { window.__voice = JSON.parse(j); };
  P0.voicePreview = function (t, j) { fakeSpeak(t, 'preview' + Date.now(), j ? JSON.parse(j) : null); };
  P0.voiceInstall = function () { window.__voiceInstall = (window.__voiceInstall || 0) + 1; return true; };
  P0.voiceTtsSettings = function () { window.__ttsSettings = 1; return true; };
  // 1.8 backgrounds: a "picked" photo is a generated bright landscape-ish image (tests the readability veil)
  window.__powerSave = window.__powerSave || false;
  P0.powerSave = function () { return !!window.__powerSave; };
  P0.bgPhoto = function () { return window.__bgPhoto || ''; };
  P0.bgClearPhoto = function () { window.__bgPhoto = ''; return true; };
  P0.bgPickPhoto = function () {
    window.__bgPicks = (window.__bgPicks || 0) + 1;
    setTimeout(function () {
      if (window.__bgCancel) { PP.cb('bg_photo', '{"ok":false,"cancelled":true}'); return; }
      var c = document.createElement('canvas'); c.width = 360; c.height = 640; var x = c.getContext('2d');
      var g = x.createLinearGradient(0, 0, 0, 640); g.addColorStop(0, '#ffd59e'); g.addColorStop(0.5, '#f7a072'); g.addColorStop(1, '#3a7d44'); x.fillStyle = g; x.fillRect(0, 0, 360, 640);
      x.fillStyle = '#fff6d5'; x.beginPath(); x.arc(250, 180, 60, 0, 7); x.fill(); x.fillStyle = '#2d5a27'; x.beginPath(); x.moveTo(0, 520); x.lineTo(120, 380); x.lineTo(240, 500); x.lineTo(360, 400); x.lineTo(360, 640); x.lineTo(0, 640); x.fill();
      window.__bgPhoto = c.toDataURL('image/jpeg', 0.85); PP.cb('bg_photo', '{"ok":true,"size":"360x640"}');
    }, 150);
    return true;
  };
  window.__talkFace = window.__talkFace == null ? true : window.__talkFace; window.__overlayOk = window.__overlayOk == null ? true : window.__overlayOk;
  P0.talkFaceState = function () { return JSON.stringify({ on: window.__talkFace, overlayOk: window.__overlayOk, shown: false, decision: 'app_open' }); };
  P0.talkFaceSet = function (on) { window.__talkFace = !!on; };
  P0.overlayOk = function () { return window.__overlayOk; };
  P0.voiceDiag = function () { return '{"error":"","firstAudioMs":180,"speaking":false,"ready":true}'; };
  // 1.7: health check, diagnostics, theme
  window.__health = window.__health || [
    { id: 'mic', label: 'Microphone', ok: true, detail: 'Allowed. Test level 42 of 100.', fix: '' },
    { id: 'notif', label: 'Notifications', ok: true, detail: 'Allowed', fix: '' },
    { id: 'wake', label: 'Wake word', ok: false, detail: 'Background listening is off, so "Hey Pilot" only works with the app open.', fix: 'bglisten' },
    { id: 'bt', label: 'Bluetooth route', ok: true, warn: true, detail: 'No Bluetooth headset connected. Using the phone mic.', fix: '' },
    { id: 'a11y', label: 'Voice navigation', ok: false, detail: 'Accessibility service is off. Needed to tap, scroll and go back for you.', fix: 'a11y' },
    { id: 'overlay', label: 'Floating bubble', ok: true, detail: 'Allowed', fix: '' },
    { id: 'battery', label: 'Battery', ok: false, detail: 'Android may stop Wonder Assistant in the background.', fix: 'batteryOpt' },
    { id: 'alarms', label: 'Exact alarms', ok: true, detail: 'Allowed', fix: '' },
    { id: 'update', label: 'Update channel', ok: true, detail: 'Last checked 2 hours ago.', fix: 'update_check' },
    { id: 'crash', label: 'Crashes', ok: true, detail: 'None recorded', fix: 'diag' }];
  window.__diag = window.__diag || { count: 0, last: '', lastAt: 0, looping: false, events: 3 };
  P0.healthCheck = function () { return JSON.stringify(window.__health); };
  P0.healthNet = function () { setTimeout(function () { PP.cb('health_net', JSON.stringify({ ok: true, detail: 'Update server reachable (latest 1.7).' })); }, 120); };
  P0.diagSummary = function () { return JSON.stringify(window.__diag); };
  P0.diagReport = function () { return 'Wonder Assistant 1.7 (8)\nDevice: demo\nCrashes: ' + window.__diag.count + '\n--- events ---\nbubble: demo note'; };
  P0.diagClear = function () { window.__diag = { count: 0, last: '', lastAt: 0, looping: false, events: 0 }; };
  P0.uiPrefs = function () { return JSON.stringify({ systemDark: window.__sysDark !== false, fontScale: 1, textZoom: 100 }); };
  P0.setThemeColors = function (light) { window.__themeLight = light; };
})();

