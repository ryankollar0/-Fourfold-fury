/* Safari / Home Screen PilotNative. Honest substitutions, no fake buttons. */
(function (root) {
  'use strict';
  var recognizer = null, recMode = 'command', speaking = null;
  var grants = { mic: false, contacts: false, call: true, sms: false, usage: false, writeSettings: false, dnd: false, a11y: false, a11yRunning: false, notifListener: false, speechAvailable: !!(root.webkitSpeechRecognition || root.SpeechRecognition), tts: !!root.speechSynthesis, notifications: false, camera: false };
  var pickedContacts = [];
  var events = []; // locally created calendar events / reminders
  var timers = {};
  var torchWanted = false;
  var lastHeard = '';
  var talkBackOn = true;
  var settings = {};
  try { settings = JSON.parse(localStorage.getItem('pp_ios_settings') || '{}') || {}; } catch (e) {}

  function emit(ev, obj) {
    try { if (root.PP && root.PP.cb) root.PP.cb(ev, typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch (e) {}
  }
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function saveSettings() { try { localStorage.setItem('pp_ios_settings', JSON.stringify(settings)); } catch (e) {} }
  function saveEvents() { try { localStorage.setItem('pp_ios_events', JSON.stringify(events)); } catch (e) {} }
  try { events = J(localStorage.getItem('pp_ios_events')) || []; } catch (e) { events = []; }

  function notify(title, body, tag) {
    try {
      if (root.navigator.serviceWorker && root.navigator.serviceWorker.controller) {
        root.navigator.serviceWorker.controller.postMessage({ type: 'notify', title: title, body: body, tag: tag || 'wonder' });
        return true;
      }
    } catch (e) {}
    try {
      if (root.Notification && Notification.permission === 'granted') {
        new Notification(title || 'Wonder Assistant', { body: body || '', tag: tag || 'wonder' });
        return true;
      }
    } catch (e2) {}
    return false;
  }
  function beep() {
    try {
      var AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
      var ctx = new AC(), o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.08; o.start();
      setTimeout(function () { o.stop(); ctx.close(); }, 600);
    } catch (e) {}
  }
  function fireAlarm(label, kind) {
    var title = kind === 'timer' ? 'Timer' : 'Alarm';
    var body = label || (kind === 'timer' ? 'Time’s up.' : 'Alarm.');
    beep();
    try { if (root.navigator.vibrate) root.navigator.vibrate([200, 80, 200]); } catch (e) {}
    notify('Wonder Assistant — ' + title, body, kind || 'alarm');
    emit('alarm', { type: 'notify.fired', kind: kind || 'timer', label: body });
    try { if (root.PP && root.PP.say) root.PP.say(body); } catch (e2) {}
  }

  function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }
  function icsDate(d) {
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + 'T' + p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + 'Z';
  }
  function buildIcs(o) {
    var now = new Date();
    var start = o.start instanceof Date ? o.start : new Date(o.start || Date.now() + 3600000);
    var end = o.end instanceof Date ? o.end : new Date(start.getTime() + (o.minutes ? o.minutes * 60000 : 3600000));
    var uid = 'wonder-' + Date.now() + '@wonder-assistant';
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Wonder Assistant//iPhone PWA 1.2//EN', 'CALSCALE:GREGORIAN',
      o.todo ? 'BEGIN:VTODO' : 'BEGIN:VEVENT',
      'UID:' + uid,
      'DTSTAMP:' + icsDate(now),
      o.todo ? ('DUE:' + icsDate(start)) : ('DTSTART:' + icsDate(start)),
      o.todo ? '' : ('DTEND:' + icsDate(end)),
      'SUMMARY:' + icsEscape(o.title || 'Wonder Assistant'),
      o.where ? ('LOCATION:' + icsEscape(o.where)) : '',
      'DESCRIPTION:' + icsEscape(o.description || 'Created by Wonder Assistant'),
      'BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(o.title || 'Reminder'), 'END:VALARM',
      o.todo ? 'END:VTODO' : 'END:VEVENT',
      'END:VCALENDAR'
    ].filter(Boolean);
    return lines.join('\r\n') + '\r\n';
  }
  function downloadIcs(name, text) {
    try {
      var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name || 'wonder-event.ics';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 2000);
      return true;
    } catch (e) { return false; }
  }
  function addEvent(o) {
    var rec = { title: o.title || 'Event', start: +new Date(o.start || Date.now() + 3600000), end: +new Date(o.end || Date.now() + 7200000), where: o.where || '', todo: !!o.todo };
    events.push(rec); saveEvents();
    var ics = buildIcs({ title: rec.title, start: new Date(rec.start), end: new Date(rec.end), where: rec.where, todo: rec.todo, description: o.description });
    downloadIcs((o.todo ? 'wonder-reminder' : 'wonder-event') + '.ics', ics);
    root.__WONDER_LAST_ICS__ = ics;
    return rec;
  }

  function batteryState() {
    var b = root.__WONDER_BATTERY__;
    if (b) return { pct: Math.round((b.level || 0) * 100), charging: !!b.charging, status: b.charging ? 2 : 3, plugged: b.charging ? 1 : 0, health: 2 };
    return { pct: null, charging: false, status: 1, plugged: 0, health: 2, unavailable: true };
  }
  function hookBattery() {
    if (!root.navigator || !root.navigator.getBattery) return;
    root.navigator.getBattery().then(function (b) {
      root.__WONDER_BATTERY__ = b;
      b.addEventListener('levelchange', function () {});
    }).catch(function () {});
  }
  hookBattery();

  function status() {
    var mem = 0;
    try { if (root.navigator.deviceMemory) mem = root.navigator.deviceMemory * 1024 * 1024 * 1024; } catch (e) {}
    var net = { type: (root.navigator && root.navigator.onLine) ? 'wifi' : 'none', validated: !!(root.navigator && root.navigator.onLine), wifiOn: !!(root.navigator && root.navigator.onLine) };
    try {
      var c = root.navigator.connection || root.navigator.webkitConnection;
      if (c && c.type) net.type = c.type === 'cellular' ? 'mobile' : c.type;
    } catch (e2) {}
    var bat = batteryState();
    return {
      battery: bat.pct == null ? { pct: '—', charging: false, status: 1, plugged: 0, health: 2, unavailable: true } : bat,
      storage: { total: 0, free: 0 },
      memory: { total: mem, avail: mem ? Math.round(mem / 3) : 0, low: false },
      cpu: { cores: (root.navigator && root.navigator.hardwareConcurrency) || 0, abi: 'wasm', freqMhz: [] },
      network: net,
      device: { maker: 'Apple', model: 'iPhone', android: 'Safari', ios: 'Safari', locale: (root.navigator && root.navigator.language) || 'en-US', screen: (root.screen ? (root.screen.width + 'x' + root.screen.height) : ''), dpi: root.devicePixelRatio || 2 },
      controls: { volume: { media: { cur: 0, max: 16 }, ring: { cur: 0, max: 16 }, alarm: { cur: 0, max: 16 }, notification: { cur: 0, max: 16 }, call: { cur: 0, max: 16 } }, torch: false, hasTorch: false, brightness: 0, autoBrightness: false, rotationLocked: false, ringer: 'normal', dnd: false },
      grants: grants
    };
  }

  function openUrl(u) {
    if (!u) return false;
    try {
      var url = String(u);
      if (/^(tel|sms|mailto|maps|shortcuts|http|https|facetime):/i.test(url) || url.indexOf('//') === 0) {
        var a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        return true;
      }
      root.open(url, '_blank'); return true;
    } catch (e) { try { root.location.href = u; return true; } catch (e2) { return false; } }
  }
  function mapsUrl(q) { return 'https://maps.apple.com/?q=' + encodeURIComponent(q || ''); }
  function shortcut(name) { return openUrl('shortcuts://run-shortcut?name=' + encodeURIComponent(name || '')); }

  function startListen(mode) {
    recMode = mode || 'command';
    var SR = root.webkitSpeechRecognition || root.SpeechRecognition;
    if (!SR) {
      emit('speech', { type: 'error', mode: recMode, code: -1, error: 'no_speech' });
      return false;
    }
    try { if (recognizer) recognizer.abort(); } catch (e) {}
    recognizer = new SR();
    recognizer.lang = (root.navigator && root.navigator.language) || 'en-US';
    recognizer.interimResults = true;
    recognizer.continuous = (recMode === 'free' || recMode === 'follow' || recMode === 'wake');
    recognizer.onstart = function () { emit('speech', { type: 'ready', mode: recMode }); };
    recognizer.onresult = function (ev) {
      var t = '', final = false;
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        t += ev.results[i][0].transcript;
        if (ev.results[i].isFinal) final = true;
      }
      lastHeard = t;
      emit('speech', { type: final ? 'final' : 'partial', mode: recMode, text: t, alts: [] });
    };
    recognizer.onerror = function (ev) {
      var code = ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 9 : ev.error === 'no-speech' ? 6 : ev.error === 'network' ? 2 : 7;
      emit('speech', { type: 'error', mode: recMode, code: code, error: ev.error || 'error' });
    };
    recognizer.onend = function () { emit('speech', { type: 'end', mode: recMode }); };
    try { recognizer.start(); return true; } catch (e2) { emit('speech', { type: 'error', mode: recMode, code: 8, error: String(e2) }); return false; }
  }

  function speak(text, id) {
    if (!root.speechSynthesis) return false;
    try { root.speechSynthesis.cancel(); } catch (e) {}
    var u = new SpeechSynthesisUtterance(String(text || ''));
    u.rate = 1;
    u.onend = function () { emit('ttsDone', { id: id || '' }); };
    u.onerror = function () { emit('ttsDone', { id: id || '', error: true }); };
    speaking = u;
    root.speechSynthesis.speak(u);
    return true;
  }

  function requestPerms(name) {
    name = String(name || '');
    function done() { emit('perms', grants); }
    if (name === 'mic' || name === 'speech') {
      if (!root.navigator.mediaDevices || !root.navigator.mediaDevices.getUserMedia) { grants.mic = false; done(); return false; }
      root.navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        grants.mic = true; done();
      }).catch(function () { grants.mic = false; done(); });
      return true;
    }
    if (name === 'notifications' || name === 'notif') {
      if (!root.Notification) { done(); return false; }
      root.Notification.requestPermission().then(function (p) { grants.notifications = p === 'granted'; done(); });
      return true;
    }
    if (name === 'camera') {
      pickPhoto(); return true;
    }
    if (name === 'contacts') {
      pickContacts(); return true;
    }
    done();
    return false;
  }

  function pickContacts() {
    var api = root.navigator && (root.navigator.contacts || root.ContactsManager);
    if (api && api.select) {
      return api.select(['name', 'tel'], { multiple: true }).then(function (list) {
        pickedContacts = (list || []).map(function (c) {
          var n = (c.name && c.name[0]) || c.name || 'Contact';
          var t = (c.tel && c.tel[0]) || c.tel || '';
          return { name: String(n), number: String(t), type: 'Mobile', primary: true };
        });
        grants.contacts = pickedContacts.length > 0;
        emit('perms', grants);
        return pickedContacts;
      }).catch(function () { emit('perms', grants); return []; });
    }
    return Promise.resolve([]);
  }

  function pickPhoto(cb) {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) { if (cb) cb(null); return; }
      var r = new FileReader();
      r.onload = function () {
        root.__WONDER_LAST_PHOTO__ = r.result;
        grants.camera = true;
        if (cb) cb(r.result);
        emit('ability', { ok: true, path: r.result, what: 'photo' });
      };
      r.readAsDataURL(f);
    };
    inp.click();
    return true;
  }

  function ability(name, args) {
    var a = typeof args === 'string' ? (J(args) || {}) : (args || {});
    if (name === 'perms') return JSON.stringify({ granted: Object.keys(grants).filter(function (k) { return grants[k]; }).length, total: 8, note: 'Safari only asks for microphone, camera, notifications and (if available) contacts.' });
    if (name === 'cal_add' || name === 'calendar_add') {
      var rec = addEvent({ title: a.title || a.text || a.name || 'Event', start: a.start || a.when, end: a.end, where: a.where || a.location, description: a.description });
      return JSON.stringify({ ok: true, title: rec.title, begin: rec.start, ics: true, msg: 'I made a calendar file. Open it to add this to your Calendar app.' });
    }
    if (name === 'cal_list' || name === 'calendar_list') {
      return JSON.stringify({ ok: true, events: events.map(function (e) { return { title: e.title, begin: e.start, end: e.end, where: e.where, allDay: false }; }), note: 'Safari cannot read your Calendar app. These are only events you asked me to create in this app.' });
    }
    if (name === 'reminder' || name === 'remind' || name === 'todo_add') {
      var rec2 = addEvent({ title: a.title || a.what || a.text || 'Reminder', start: a.when || a.start, todo: true, description: a.description });
      return JSON.stringify({ ok: true, title: rec2.title, ics: true, msg: 'I made a reminder file. Open it to add this to Reminders or Calendar.' });
    }
    if (name === 'look' || name === 'shot' || name === 'photo') {
      pickPhoto();
      return JSON.stringify({ ok: true, pending: true, msg: 'Pick or take a photo. I can’t see other apps’ screens in Safari.' });
    }
    if (name === 'torch' || name === 'flashlight') {
      return JSON.stringify({ ok: false, error: 'unsupported', msg: 'Safari cannot turn on the flashlight. Use the Control Centre torch, or the native iPhone app.' });
    }
    return JSON.stringify({ ok: false, error: 'unsupported', msg: 'Safari cannot do that. See “On this iPhone” in Setup.' });
  }

  var impl = {
    version: function () { return '1.2'; },
    status: function () { return JSON.stringify(status()); },
    uiPrefs: function () { return JSON.stringify({ systemDark: !!(root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches), fontScale: 1, textZoom: 100 }); },
    settingsAll: function () { return JSON.stringify(settings); },
    settingsPatch: function (s) { var o = typeof s === 'string' ? J(s) : s; if (o) { for (var k in o) settings[k] = o[k]; saveSettings(); } return JSON.stringify(settings); },
    contacts: function () { return JSON.stringify(pickedContacts); },
    call: function (n) { return openUrl('tel:' + String(n || '').replace(/\s+/g, '')) ? 'calling' : 'failed'; },
    sms: function (n, b) { return openUrl('sms:' + encodeURIComponent(String(n || '')) + (b ? '&body=' + encodeURIComponent(b) : '')) ? 'compose' : 'failed'; },
    smsTo: function (n, b) { return impl.sms(n, b); },
    openUrl: function (u) { return openUrl(u); },
    openApp: function (p) { if (/^https?:/i.test(p)) return openUrl(p); shortcut(String(p || '')); return false; },
    navigate: function (q) { return openUrl(mapsUrl(q)); },
    search: function (q) { return openUrl(mapsUrl(q)); },
    intent: function (u) { return openUrl(u); },
    timer: function (s, label) {
      s = Math.max(1, parseInt(s, 10) || 0);
      var id = 't' + Date.now();
      timers[id] = setTimeout(function () { delete timers[id]; fireAlarm(label || 'Time’s up.', 'timer'); }, s * 1000);
      if (root.Notification && Notification.permission === 'default') requestPerms('notifications');
      return true;
    },
    alarm: function (h, m, l) {
      var now = new Date(), when = new Date();
      when.setHours(+h || 0, +m || 0, 0, 0);
      if (when <= now) when.setDate(when.getDate() + 1);
      var ms = when.getTime() - now.getTime();
      var id = 'a' + Date.now();
      timers[id] = setTimeout(function () { delete timers[id]; fireAlarm(l || 'Alarm.', 'alarm'); }, ms);
      addEvent({ title: l || 'Alarm', start: when, minutes: 1 });
      if (root.Notification && Notification.permission === 'default') requestPerms('notifications');
      return true;
    },
    showAlarms: function () { return true; },
    torch: function () { torchWanted = !!arguments[0]; return false; },
    setVolume: function () { return 'unsupported'; },
    adjustVolume: function () { return 'unsupported'; },
    adjVol: function () { return 'unsupported'; },
    mute: function () { return 'unsupported'; },
    brightness: function () { return 'unsupported'; },
    brightnessPct: function () { return 'unsupported'; },
    rotationLock: function () { return 'unsupported'; },
    dnd: function () { shortcut('Set Focus'); return 'unsupported'; },
    wifi: function () { shortcut('Set Wi-Fi'); return 'unsupported'; },
    bluetooth: function () { shortcut('Set Bluetooth'); return 'unsupported'; },
    ringer: function () { return 'unsupported'; },
    copyText: function (t) {
      t = String(t == null ? '' : t);
      if (root.navigator.clipboard && root.navigator.clipboard.writeText) { root.navigator.clipboard.writeText(t).catch(function () {}); return true; }
      try { var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); return true; } catch (e) { return false; }
    },
    vibrate: function (ms) { try { if (root.navigator.vibrate) return !!root.navigator.vibrate(ms || 30); } catch (e) {} return false; },
    listen: function (mode) { return startListen(mode); },
    stopListening: function () { try { if (recognizer) recognizer.stop(); } catch (e) {} recognizer = null; return true; },
    speak: function (text, id) { return speak(text, id); },
    speakMore: function (text, id) { return speak(text, id); },
    stopSpeaking: function () { try { if (root.speechSynthesis) root.speechSynthesis.cancel(); } catch (e) {} emit('ttsDone', { id: '' }); return true; },
    talkBack: function () { return talkBackOn; },
    setTalkBack: function (on) { talkBackOn = !!on; return JSON.stringify({ ok: true, on: talkBackOn }); },
    requestPerms: function (n) { return requestPerms(n); },
    requestNotifications: function () { return requestPerms('notifications'); },
    grants: function () { return JSON.stringify(grants); },
    onWifi: function () { return !!(root.navigator && root.navigator.onLine); },
    isLocked: function () { return false; },
    powerSave: function () { return false; },
    updateState: function () { return JSON.stringify({ current: '1.2', currentCode: 3, auto: false, state: 'pwa', detail: 'This Home Screen app updates itself when you reopen it.' }); },
    checkUpdate: function () { emit('update', { state: 'up_to_date', current: '1.2' }); return true; },
    bgState: function () { return JSON.stringify({ bg: false, mode: 'off', wake: false, note: 'Safari cannot keep a microphone wake word running after you leave.' }); },
    wakeInfo: function () { return JSON.stringify({ phrase: 'hey wonder', siri: 'Make a Shortcut that opens this page with ?ask=…, then say Hey Siri to run it.', btForced: false, window: 0 }); },
    takeHeard: function () { var t = lastHeard; lastHeard = ''; return t ? JSON.stringify({ text: t }) : 'null'; },
    takeTab: function () { return ''; },
    ability: function (n, a) { return ability(n, a); },
    abilityAsync: function (n, a) { return ability(n, a); },
    voiceList: function () { return '[]'; },
    voiceGet: function () { return '{}'; },
    healthCheck: function () { return '{}'; },
    diagSummary: function () { return '{}'; },
    navState: function () { return JSON.stringify({ ok: false, reason: 'Safari cannot control other apps.' }); },
    bubbleState: function () { return JSON.stringify({ on: false }); },
    autoState: function () { return '{}'; },
    apps: function () { return '[]'; },
    usage: function () { return 'null'; },
    notifications: function () { return JSON.stringify({ ok: false, reason: 'Safari cannot read the notification shade.' }); },
    openSettings: function (page) { if (page) shortcut(String(page)); return false; },
    openPerms: function () { return requestPerms('mic'); },
    toBackground: function () { return false; },
    endFollowUp: function () { return true; },
    armFollowUp: function () { return true; },
    webSearch: function () { return '[]'; },
    webLookup: function () { return '[]'; }
  };

  root.PilotNative = new Proxy(impl, {
    get: function (t, name) {
      if (name in t) return t[name];
      if (name === 'then' || name === 'toJSON' || name === '$$typeof' || name === 'prototype') return undefined;
      if (typeof name !== 'string') return undefined;
      return function () {
        if (/State$|Config$|Get$|Info$|Policy$|Summary$|Guard$/.test(name)) return '{}';
        if (/List$|Log$|apps|routines/.test(name)) return '[]';
        return null;
      };
    },
    set: function (t, name, v) { t[name] = v; return true; }
  });

  root.WonderNative = { available: true, version: '1.2', parity: '2.13', shell: 'safari' };

  function shortcutHint() {
    try {
      return (root.location.origin + root.location.pathname).replace(/\/?$/, '/') + '?ask=set%20a%20timer%20for%205%20minutes';
    } catch (e) { return '?ask=…'; }
  }

  function tweak() {
    try { document.documentElement.classList.add('standalone', 'wonder-ios', 'wonder-safari'); } catch (e) {}
    var intro = document.getElementById('aiIntro');
    if (intro) {
      var bits = intro.querySelectorAll('.introList li span:last-child');
      if (bits && bits[2]) bits[2].innerHTML = '<b>Want AI with no internet?</b> Download a small offline brain (about 400 MB) or the 1.7B model (about 1.3 GB) on Wi-Fi. Optional. Safari will check the file (sha256) before keeping it.';
    }
    var setup = document.getElementById('tab-setup');
    if (setup && !document.getElementById('iosLimitsCard')) {
      var card = document.createElement('div');
      card.className = 'card limits';
      card.id = 'iosLimitsCard';
      var srcUrl = shortcutHint();
      card.innerHTML = '<div class="ctitle">On this iPhone</div>' +
        '<p class="muted small">This is the Safari / Home Screen edition of Wonder Assistant. It looks and talks like the Android and native iPhone apps. A few things Safari does not allow — I will never pretend a broken button works.</p>' +
        '<ul>' +
        '<li><b>Add to Home Screen</b> for a full-screen app and, on iOS 16.4 or later, notifications for timers that fire while this page is still running.</li>' +
        '<li><b>No always-on wake word.</b> Make a Shortcut that asks you what to say, then opens <code style="overflow-wrap:anywhere">' + srcUrl.replace(/&/g, '&amp;') + '</code> with your words in the <code>?ask=</code> parameter. Add that Shortcut to Siri, then say <b>“Hey Siri”</b> plus the name you gave it.</li>' +
        '<li><b>Flashlight</b> cannot be turned on from a web app. Use Control Centre, or the native iPhone app.</li>' +
        '<li><b>Contacts:</b> if this browser offers the Contact Picker I can use it; otherwise tell me a name and number, or use the native app.</li>' +
        '<li><b>Calendar and reminders</b> are saved as a <b>.ics</b> file you can open in Calendar or Reminders. I cannot read your existing calendar.</li>' +
        '<li><b>Timers and alarms</b> ring in this app while it is open. After you leave, Safari may pause them — add an .ics alarm or a Shortcut if it has to fire later.</li>' +
        '<li>I cannot flip system settings, control other apps, or read the notification shade. I can open a Siri Shortcut you already made (<code>shortcuts://run-shortcut?name=</code>).</li>' +
        '<li>Speech uses Safari’s recognizer and talk-back. If a banner asks for the microphone, please allow it; you can always type instead.</li>' +
        '</ul>';
      var first = setup.querySelector('.card');
      if (first && first.parentNode) first.parentNode.insertBefore(card, first);
      else setup.insertBefore(card, setup.firstChild);
    }
    var notes = document.querySelectorAll('#tab-setup p.muted.small');
    notes.forEach(function (el) {
      if (/Updates come from Wonder Assistant/.test(el.textContent)) {
        el.textContent = 'This Home Screen app updates itself when you reopen it. There is no APK or sideload step.';
      }
    });
    var sub = document.getElementById('hdrSub');
    if (sub && /Monitor/.test(sub.textContent)) sub.textContent = 'iPhone · Safari · Voice';
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tweak);
  else tweak();

  root.addEventListener('pageshow', function () {
    try {
      var u = new URL(root.location.href);
      var ask = u.searchParams.get('ask') || u.searchParams.get('q');
      if (!ask || !root.PP) return;
      try { history.replaceState({}, '', u.pathname + u.hash); } catch (e) {}
      if (root.PP.showTab) root.PP.showTab('voice');
      (root.PP.command || root.PP.run)(ask, 'siri');
    } catch (e2) {}
  });

  root.__WONDER_BUILD_ICS__ = buildIcs;
  root.__WONDER_DOWNLOAD_ICS__ = downloadIcs;
})(typeof window !== 'undefined' ? window : this);
