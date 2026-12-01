/* Timers, reminders, notes, lists helpers, math already in the brain,
   and iOS URL-scheme hand-offs (tel, sms, mailto, maps, shortcuts). */
(function (root) {
  'use strict';
  var NW = { zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

  function wordsNum(s) {
    s = String(s || '').toLowerCase().replace(/-/g, ' ').trim();
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    var parts = s.split(/\s+/), n = 0, acc = 0;
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === 'and') continue;
      if (parts[i] === 'hundred') { acc = Math.max(1, acc) * 100; continue; }
      if (parts[i] === 'thousand') { n += Math.max(1, acc) * 1000; acc = 0; continue; }
      if (NW[parts[i]] != null) acc += NW[parts[i]];
      else return null;
    }
    return n + acc;
  }
  function parseDuration(t) {
    var s = String(t || '').toLowerCase().replace(/^(?:in|for|a |an )/, '').trim(), ms = 0, m, ok = false;
    var re = /(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|forty|forty five|forty-five|half)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b/g;
    if (/^half (an )?hour$/.test(s)) return 30 * 60 * 1000;
    if (/^quarter (of an )?hour$/.test(s)) return 15 * 60 * 1000;
    while ((m = re.exec(s))) {
      var n = (m[1] === 'a' || m[1] === 'an') ? 1 : (m[1].indexOf('half') >= 0 ? 0.5 : (wordsNum(m[1].replace('forty five', 'forty-five')) || parseFloat(m[1])));
      if (!n) continue;
      var u = m[2];
      if (/^h/.test(u)) ms += n * 3600000;
      else if (/^m/.test(u) && u !== 's') ms += n * 60000;
      else ms += n * 1000;
      ok = true;
    }
    return ok ? Math.max(1000, Math.round(ms)) : null;
  }
  function parseClock(t, now) {
    now = now || new Date();
    var s = String(t || '').toLowerCase().trim(), d = new Date(now.getTime()), extra = 0;
    if (/\btomorrow\b/.test(s)) { d.setDate(d.getDate() + 1); s = s.replace(/\btomorrow\b/, '').trim(); }
    if (s === 'noon') { d.setHours(12, 0, 0, 0); return d; }
    if (s === 'midnight') { d.setHours(0, 0, 0, 0); if (d <= now) d.setDate(d.getDate() + 1); return d; }
    var m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i) || s.match(/^(\d{1,2})\s*(am|pm)$/i);
    if (!m) return null;
    var h = parseInt(m[1], 10), min = parseInt(m[2] || '0', 10), ap = (m[3] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h > 23 || min > 59) return null;
    d.setHours(h, min, 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    return d;
  }
  function fmtWhen(d) {
    var h = d.getHours(), m = d.getMinutes(), ap = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12 || 12;
    return h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }
  function fmtDur(ms) {
    var s = Math.round(ms / 1000);
    if (s < 60) return s + (s === 1 ? ' second' : ' seconds');
    var m = Math.round(s / 60);
    if (m < 60) return m + (m === 1 ? ' minute' : ' minutes');
    var h = Math.floor(m / 60); m = m % 60;
    return h + (h === 1 ? ' hour' : ' hours') + (m ? ' and ' + m + ' minutes' : '');
  }
  function digits(s) {
    var d = String(s || '').replace(/[^\d+]/g, '');
    return d.length >= 7 ? d : null;
  }
  function emailOf(s) {
    var m = String(s || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    return m ? m[0] : null;
  }

  var timers = [];
  var onChange = null;
  function setOnChange(fn) { onChange = fn; }
  function notifyChange() { if (onChange) onChange(list()); }

  function list() {
    return timers.map(function (t) {
      return { id: t.id, kind: t.kind, label: t.label, at: t.at, left: Math.max(0, t.at - Date.now()) };
    }).filter(function (t) { return t.left > 0 || t.kind === 'done'; });
  }

  function persist() {
    if (!root.WonderStore) return;
    var open = timers.filter(function (t) { return t.at > Date.now(); }).map(function (t) {
      return { id: t.id, kind: t.kind, label: t.label, at: t.at };
    });
    root.WonderStore.set('reminders', open);
  }
  function restore(fire) {
    var saved = (root.WonderStore && root.WonderStore.get('reminders')) || [];
    saved.forEach(function (t) {
      if (t.at > Date.now()) schedule(t.kind, t.label, t.at - Date.now(), t.id);
      else if (fire) fire(t);
    });
  }

  function schedule(kind, label, ms, id) {
    var t = { id: id || ('t' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)), kind: kind, label: label || (kind === 'timer' ? 'Timer' : 'Reminder'), at: Date.now() + ms };
    t.handle = setTimeout(function () { fire(t); }, ms);
    timers.push(t);
    persist(); notifyChange();
    return t;
  }
  function cancel(id) {
    timers = timers.filter(function (t) {
      if (t.id !== id) return true;
      clearTimeout(t.handle); return false;
    });
    persist(); notifyChange();
  }
  function fire(t) {
    timers = timers.filter(function (x) { return x.id !== t.id; });
    persist(); notifyChange();
    if (root.WonderApp && WonderApp.onAlarm) WonderApp.onAlarm(t);
  }

  function notes() { return (root.WonderStore && root.WonderStore.get('notes')) || []; }
  function saveNotes(arr) { return root.WonderStore.set('notes', arr); }
  function addNote(text) {
    var arr = notes();
    var n = { id: 'n' + Date.now(), t: String(text || '').trim(), at: Date.now() };
    if (!n.t) return null;
    arr.unshift(n);
    saveNotes(arr.slice(0, 200));
    return n;
  }
  function deleteNote(id) {
    var arr = notes().filter(function (n) { return n.id !== id; });
    saveNotes(arr);
  }

  function openUrl(url) {
    try { root.open(url, '_blank'); return true; } catch (e) { try { location.href = url; return true; } catch (e2) { return false; } }
  }

  function handle(raw, env) {
    var text = String(raw || '').trim();
    var s = (root.PPBrain && PPBrain.norm) ? PPBrain.norm(text) : text.toLowerCase();
    var m;

    // talk-back controls
    if (/^(?:talk back on|turn on talk back|enable talk back|unmute (?:replies|yourself|talk back)|start talking back)$/.test(s)) { env.talkBack(true); env.say('Talk back is on.'); return true; }
    if (/^(?:talk back off|turn off talk back|disable talk back|mute (?:replies|yourself|talk back)|stop talking back)$/.test(s)) { env.talkBack(false); env.say('Talk back is off. I’ll answer on screen only.'); return true; }
    if (/^(?:stop talking|be quiet|hush|shh+|shut up)$/.test(s)) { if (root.WonderTalk) WonderTalk.stop(); env.say('Okay, I’ll be quiet.'); return true; }
    if (/^(?:is talk back on|are you (?:talking|speaking)|talk back status)$/.test(s)) { env.say((root.WonderTalk && WonderTalk.enabled) ? 'Talk back is on.' : 'Talk back is off.'); return true; }
    if (/^(?:test talk back|test your voice|say something)$/.test(s)) { env.say('Talk back is working. This is Wonder Assistant on your iPhone.'); return true; }

    // conversation mode
    if (/^(?:let'?s talk|lets talk|talk to me|start (?:a )?conversation|keep listening|stay and talk)$/.test(s)) { if (env.convo) env.convo(true); env.say('Okay, let’s talk. I’m listening until you say bye.'); return true; }

    // timers
    if ((m = s.match(/^(?:set |start |make )?(?:a |an )?(?:timer|countdown)(?: for| of)? (.+)$/)) || (m = s.match(/^remind me in (.+)$/))) {
      var label = '';
      var durS = m[1];
      var lm = durS.match(/^(.+?) (?:to|about|called|labelled|labeled) (.+)$/);
      if (lm && parseDuration(lm[1])) { durS = lm[1]; label = lm[2]; }
      var ms = parseDuration(durS);
      if (!ms) { if (env.ask) env.ask('For how long?', function (a) { env.run('set a timer for ' + a); }); else env.say('For how long?'); return true; }
      var t = schedule('timer', label || 'Timer', ms);
      env.say('Timer set for ' + fmtDur(ms) + (label ? ', ' + label : '') + '.'); return true;
    }
    if (/^(?:stop|cancel|clear|delete) (?:the |my )?(?:timer|countdown|reminder)s?$/.test(s)) {
      timers.slice().forEach(function (t) { cancel(t.id); });
      env.say('Okay, I cancelled your timers and reminders.'); return true;
    }

    // reminders at a clock time
    if ((m = s.match(/^remind me (?:to |about )(.+?) (?:at|by) (.+)$/)) || (m = s.match(/^remind me (?:at|by) (.+?) (?:to|about) (.+)$/))) {
      var task, whenS;
      if (/^remind me (?:at|by)/.test(s)) { whenS = m[1]; task = m[2]; } else { task = m[1]; whenS = m[2]; }
      var at = parseClock(whenS);
      if (!at) { env.say('I didn’t catch the time. Try “remind me to ' + task + ' at 5 pm”.'); return true; }
      schedule('reminder', task, at.getTime() - Date.now());
      env.say('I’ll remind you to ' + task + ' at ' + fmtWhen(at) + '. Leave Wonder Assistant open, or added to the Home Screen with notifications allowed, so I can tap you then.'); return true;
    }
    if ((m = s.match(/^remind me (?:to |about )(.+?) in (.+)$/))) {
      var ms2 = parseDuration(m[2]);
      if (!ms2) { env.say('I didn’t catch the time. Try “in 10 minutes”.'); return true; }
      schedule('reminder', m[1], ms2);
      env.say('I’ll remind you to ' + m[1] + ' in ' + fmtDur(ms2) + '.'); return true;
    }

    // notes
    if ((m = s.match(/^(?:note(?: to self)?|memo|write down|jot down|make a note|save a note)(?: that| :)?\s*(.+)$/))) {
      var n = addNote(m[1]);
      env.say(n ? 'Noted: ' + n.t : 'What should I write down?'); return true;
    }
    if (/^(?:read(?: me)?(?: my)? notes|what(?:'s| is| are)(?: on)? my notes|show(?: me)? my notes)$/.test(s)) {
      var arr = notes();
      if (!arr.length) { env.say('You don’t have any notes yet. Say “note” and what I should write down.'); return true; }
      env.say('You have ' + arr.length + (arr.length === 1 ? ' note: ' : ' notes. The latest: ') + arr[0].t + (arr.length > 1 ? '. And ' + (arr.length - 1) + ' more on the Assistant tab.' : '.')); return true;
    }

    // camera
    if (/^(?:what am i looking at|what do you see|describe (?:this|what you see|the (?:photo|picture|camera|scene))|look at this|use the camera)$/.test(s)) {
      if (env.look) { env.look(); return true; }
    }

    // calls / texts / mail — hand off through URL schemes
    if ((m = s.match(/^(?:call|phone|dial|ring) (.+)$/))) {
      var who = m[1].replace(/^(?:to |the )/, '');
      var num = digits(who);
      if (!num) { env.ask('I can’t look up contacts from a web app on iPhone. What’s the number for ' + who + '?', function (a) { var n2 = digits(a); if (n2) { env.confirm('Call ' + n2 + '?', function () { env.say('Opening the Phone app.'); openUrl('tel:' + n2); }, function () { env.say('Okay, I won’t call.'); }); } else env.say('That didn’t look like a phone number.'); }); return true; }
      env.confirm('Call ' + who + '?', function () { env.say('Opening the Phone app.'); openUrl('tel:' + num); }, function () { env.say('Okay, I won’t call.'); }); return true;
    }
    if ((m = s.match(/^(?:text|sms|message|send a text(?: message)? to) (.+?)(?: (?:saying|that|to say) |: )(.+)$/) || s.match(/^(?:text|sms|message) (\+?[\d .()-]{7,})(?: (.+))?$/))) {
      var target = m[1], body = (m[2] || '').trim(), num2 = digits(target);
      if (!num2) { env.ask('I can’t look up contacts from a web app. What’s the number I should text' + (target ? ' for ' + target : '') + '?', function (a) { var n2 = digits(a); if (n2) env.run('text ' + n2 + (body ? ' ' + body : '')); else env.say('That didn’t look like a phone number.'); }); return true; }
      var url = 'sms:' + encodeURIComponent(num2) + (body ? '&body=' + encodeURIComponent(body) : '');
      env.confirm(body ? 'Open Messages to text ' + num2 + ': “' + body + '”?' : 'Open Messages to text ' + num2 + '?', function () { env.say('Opening Messages. You’ll send it yourself.'); openUrl(url); }, function () { env.say('Okay, I won’t text.'); }); return true;
    }
    if ((m = s.match(/^(?:email|mail|e-mail) (.+)$/))) {
      var rest = m[1], addr = emailOf(rest), subj = '', bod = '';
      var sm = rest.match(/\bsubject\s+(.+?)(?:\bbody\s+(.+))?$/i);
      if (sm) { subj = sm[1]; bod = sm[2] || ''; }
      if (!addr) { env.say('What’s the email address? I can open Mail with mailto once I have it.'); return true; }
      var mu = 'mailto:' + encodeURIComponent(addr);
      var q = [];
      if (subj) q.push('subject=' + encodeURIComponent(subj));
      if (bod) q.push('body=' + encodeURIComponent(bod));
      if (q.length) mu += '?' + q.join('&');
      env.confirm('Open Mail to ' + addr + '?', function () { env.say('Opening Mail. You can send it from there.'); openUrl(mu); }, function () { env.say('Okay.'); }); return true;
    }

    // maps
    if ((m = s.match(/^(?:navigate to|directions to|take me to|how do i get to|map(?:s)? of|where is|find) (.+)$/))) {
      var place = m[1].replace(/^the /, '');
      var maps = 'maps://?daddr=' + encodeURIComponent(place);
      env.say('Opening Maps for ' + place + '.');
      if (!openUrl(maps)) openUrl('https://maps.apple.com/?daddr=' + encodeURIComponent(place));
      return true;
    }

    // Siri Shortcuts
    if ((m = s.match(/^(?:run|launch|start|trigger) (?:the )?(?:siri )?shortcut(?: named| called)? (.+)$/))) {
      var name = m[1].replace(/^["']|["']$/g, '');
      env.confirm('Run the Siri Shortcut “' + name + '”?', function () { env.say('Opening Shortcuts.'); openUrl('shortcuts://run-shortcut?name=' + encodeURIComponent(name)); }, function () { env.say('Okay.'); }); return true;
    }

    // search (explicit)
    if ((m = s.match(/^(?:search (?:the web )?for|google|look up|search) (.+)$/))) {
      if (env.web) { env.web(m[1]); return true; }
      openUrl('https://duckduckgo.com/?q=' + encodeURIComponent(m[1]));
      env.say('Opening a search for ' + m[1] + '.'); return true;
    }

    // honest iOS limits for system toggles
    if (/^(?:turn|switch|enable|disable|toggle|put|set)\b/.test(s) && /\b(wifi|wi-fi|bluetooth|airplane|aeroplane|flight mode|mobile data|cellular|brightness|volume|do not disturb|focus mode|flashlight|torch|dark mode of the phone|night shift)\b/.test(s)) {
      env.say('On iPhone I can’t change system settings or other apps from a Home Screen web app. I can open a Shortcut you already made, or walk you through it.'); return true;
    }

    return false;
  }

  root.WonderSkills = {
    handle: handle, parseDuration: parseDuration, parseClock: parseClock, fmtDur: fmtDur, fmtWhen: fmtWhen,
    schedule: schedule, cancel: cancel, list: list, restore: restore, setOnChange: setOnChange, openUrl: openUrl,
    notes: notes, addNote: addNote, deleteNote: deleteNote
  };
})(typeof window !== 'undefined' ? window : this);
