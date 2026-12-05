/* Wonder Assistant 2.7 — "full access to all features on the phone".
 * Voice / bubble commands for the phone abilities added in 2.7 (calendar, contacts, SMS inbox, call log, answer / hang up,
 * camera, audio recording, location, notification reply / clear, files, uninstall, clipboard, sensors, home-screen shortcuts)
 * and the "give yourself full access" guided permissions flow. Native side: Abilities.java via N.ability / N.abilityAsync.
 * Safety: anything that sends a message, calls someone, deletes data or changes contacts / calendar asks first ("…?" → yes).
 * Used by the bubble + background engine (mini.js) and the full app (app.js). Pure functions are exported for tests. */
(function (root) {
  'use strict';

  /** What Android doesn't let any app do without root. Shown on the Permissions screen and said for "what can't you do". */
  var LIMITS = [
    ['Other apps\u2019 private data', 'Android sandboxes every app. I can read what\u2019s on the screen and in notifications, but not another app\u2019s files, chats or databases.'],
    ['Mobile data, airplane mode and Wi-Fi switches', 'Since Android 10 no app can flip these directly. I open the quick-settings panel instead, and tap it for you when Voice navigation is on.'],
    ['Silent installs and uninstalls', 'Android always shows its own confirm screen before an app is installed or removed. I open it; you tap OK.'],
    ['Secure screens', 'Banking apps, password fields and some video apps block screenshots and screen reading (FLAG_SECURE), so I can\u2019t see or tap reliably there.'],
    ['Recording phone calls', 'Android blocks call audio for all apps since Android 10.'],
    ['Hearing you during a call', 'The call takes the microphone, so I may not hear \u201chang up\u201d mid-call. Say it while it\u2019s ringing, or tap the bubble.'],
    ['Reading the clipboard in the background', 'Android 10+ only shows the clipboard to the app in front. Ask while my panel is open.'],
    ['Camera with no screen', 'Android only allows the camera while one of my screens is showing, so a photo opens a small camera view for a second.'],
    ['Unlocking the phone or skipping your PIN', 'I can lock the phone, but never unlock it or get around your PIN, fingerprint or face unlock.'],
    ['Settings that need a computer or root', 'Things like becoming the default assistant without asking you, changing secure settings, or granting myself permissions all need you, adb, or root.']
  ];

  var DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, 'forty five': 45 };

  function norm(t) {
    var s = String(t || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').trim();
    s = s.replace(/^(?:hey |ok |okay )?pilot[,\s]+/, '').replace(/^(?:please |can you |could you |would you |will you |i want you to |i'd like you to )+/, '').replace(/[?.!]+$/, '').replace(/\s+(?:please|for me|now)$/, '').trim();
    return s;
  }
  function cap(s) { s = String(s || '').trim(); return s.charAt(0).toUpperCase() + s.slice(1); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(d) { d = new Date(d); var h = d.getHours(), m = d.getMinutes(); return (h % 12 || 12) + (m ? ':' + pad(m) : '') + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function sameDay(a, b) { a = new Date(a); b = new Date(b); return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function fmtDay(d, now) {
    d = new Date(d); now = new Date(now || Date.now());
    if (sameDay(d, now)) return 'today'; var t = new Date(now); t.setDate(t.getDate() + 1); if (sameDay(d, t)) return 'tomorrow';
    var M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return cap(DAYS[d.getDay()]) + ', ' + M[d.getMonth()] + ' ' + d.getDate();
  }
  function fmtWhen(o, now) { return o.allDay ? fmtDay(o.start, now) + ' (all day)' : fmtDay(o.start, now) + ' at ' + fmtTime(o.start); }
  function fmtBytes(b) { b = +b || 0; return b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b >= 1e3 ? Math.round(b / 1e3) + ' KB' : b + ' bytes'; }
  function ago(t, now) { var m = Math.round(((now || Date.now()) - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' minute' + (m === 1 ? '' : 's') + ' ago' : m < 1440 ? Math.round(m / 60) + ' hour' + (Math.round(m / 60) === 1 ? '' : 's') + ' ago' : Math.round(m / 1440) + ' day' + (Math.round(m / 1440) === 1 ? '' : 's') + ' ago'; }
  function list(a) { return a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function digits(s) { return String(s || '').replace(/[^\d+]/g, ''); }
  function spellNum(n) { return String(n || '').replace(/\D/g, '').split('').join(' '); }

  /** "tomorrow at 3pm", "on friday at 10:30", "december 5 at noon", "in 2 days", "tonight" → {start: ms, allDay, rest: text without the time words}. */
  function parseWhen(s, now) {
    now = new Date(now || Date.now()); var d = new Date(now), rest = ' ' + String(s || '') + ' ', dayHit = false, m, hour = null, min = 0, dur = null;
    function cut(re) { var mm = rest.match(re); if (mm) rest = rest.replace(mm[0], ' '); return mm; }
    rest = rest.replace(/\b(\d{1,2})\s*([ap])\.?\s*m\.?(?=\s)/g, '$1$2m');
    if ((m = cut(/\s(?:on\s)?(?:the\s)?day after tomorrow\s/))) { d.setDate(d.getDate() + 2); dayHit = true; }
    else if ((m = cut(/\s(?:on\s)?tomorrow(?:\s(morning|afternoon|evening|night))?\s/))) { d.setDate(d.getDate() + 1); dayHit = true; if (m[1]) hour = { morning: 9, afternoon: 15, evening: 18, night: 20 }[m[1]]; }
    else if ((m = cut(/\s(?:later\s)?today\s/))) dayHit = true;
    else if ((m = cut(/\s(tonight|this evening)\s/))) { dayHit = true; hour = m[1] === 'tonight' ? 20 : 18; }
    else if ((m = cut(/\s(this morning|this afternoon)\s/))) { dayHit = true; hour = m[1] === 'this morning' ? 9 : 15; }
    else if ((m = cut(/\sin\s(\d+|a|an|one|two|three|four|five|six|seven)\s(day|week)s?\s/))) { var n = /^\d+$/.test(m[1]) ? +m[1] : (NUMW[m[1]] || 1); d.setDate(d.getDate() + n * (m[2] === 'week' ? 7 : 1)); dayHit = true; }
    else if ((m = cut(/\snext week\s/))) { d.setDate(d.getDate() + 7); dayHit = true; }
    else if ((m = cut(new RegExp('\\s(?:on\\s)?(?:(this|next)\\s)?(' + DAYS.join('|') + ')(?:\\s(morning|afternoon|evening|night))?\\s')))) {
      var want = DAYS.indexOf(m[2]), diff = (want - d.getDay() + 7) % 7; if (diff === 0) diff = m[1] === 'next' ? 7 : 0; else if (m[1] === 'next' && diff < 7 && false) diff += 7;
      d.setDate(d.getDate() + diff); dayHit = true; if (m[3]) hour = { morning: 9, afternoon: 15, evening: 18, night: 20 }[m[3]];
    }
    else if ((m = cut(new RegExp('\\s(?:on\\s)?(' + MONTHS.join('|') + ')[a-z]*\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s(\\d{4}))?\\s'))) || (m = cut(new RegExp('\\s(?:on\\s)?(?:the\\s)?(\\d{1,2})(?:st|nd|rd|th)?\\sof\\s(' + MONTHS.join('|') + ')[a-z]*(?:\\s(\\d{4}))?\\s')))) {
      var mo, dd; if (/^\d/.test(m[1])) { dd = +m[1]; mo = MONTHS.indexOf(m[2]); } else { mo = MONTHS.indexOf(m[1]); dd = +m[2]; }
      d = new Date(m[3] ? +m[3] : now.getFullYear(), mo, dd, 0, 0, 0, 0); if (!m[3] && d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d.setFullYear(d.getFullYear() + 1); dayHit = true;
    }
    else if ((m = cut(/\s(?:on\s)?the\s(\d{1,2})(?:st|nd|rd|th)\s/))) { var dd2 = +m[1]; d.setDate(dd2); if (d.getDate() < now.getDate() || d.getMonth() !== now.getMonth()) { d = new Date(now.getFullYear(), now.getMonth() + 1, dd2); } dayHit = true; }
    if ((m = cut(/\s(?:for|lasting)\s(an?|one|two|three|\d+|half an)\s?(hour|hr|minute|min)s?\s/))) { var q = m[1] === 'half an' ? 0.5 : /^\d+$/.test(m[1]) ? +m[1] : (NUMW[m[1]] || 1); dur = q * (/^h/.test(m[2]) ? 3600000 : 60000); }
    if ((m = cut(/\s(?:at\s)?(noon|midday|midnight)\s/))) { hour = m[1] === 'midnight' ? 0 : 12; min = 0; }
    else if ((m = cut(/\s(?:from\s)?(?:at\s|@\s?)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)?(?:\s?(?:-|to|until|till)\s?(\d{1,2})(?::(\d{2}))?\s?(am|pm)?)?(?:\s(?:in the\s)?(morning|afternoon|evening|at night|tonight))?(?=\s)/)) && (m[3] || m[6] || /\s(?:at|from|@)\s?\d/.test(m[0]) || m[7] || m[2])) {
      hour = +m[1]; min = m[2] ? +m[2] : 0; var ap = m[3] || m[6] || (m[7] ? (m[7] === 'morning' ? 'am' : 'pm') : null);
      if (hour > 23 || min > 59) return null;
      if (ap === 'pm' && hour < 12) hour += 12; else if (ap === 'am' && hour === 12) hour = 0; else if (!ap && hour >= 1 && hour <= 7) hour += 12;
      if (m[4]) { var eh = +m[4], em = m[5] ? +m[5] : 0; var eap = m[6] || ap; if (eap === 'pm' && eh < 12) eh += 12; else if (!eap && eh < hour % 12 + (hour >= 12 ? 12 : 0) && eh < 12) eh += 12; var e = new Date(d); e.setHours(eh, em, 0, 0); dur = null; d.setHours(hour, min, 0, 0); if (e > d) dur = e - d; }
    }
    rest = rest.replace(/\s(?:at|on|for|from|in)\s*$/, ' ').replace(/^\s*(?:at|on|for)\s/, ' ').replace(/\s+/g, ' ').trim();
    if (hour == null && !dayHit) return { start: null, allDay: false, rest: rest };
    if (hour == null) { var a = new Date(d); a.setHours(0, 0, 0, 0); return { start: a.getTime(), end: a.getTime() + 86400000, allDay: true, rest: rest, dayOnly: true }; }
    d.setHours(hour, min, 0, 0);
    if (!dayHit && d.getTime() < now.getTime() - 60000) d.setDate(d.getDate() + 1);
    return { start: d.getTime(), end: d.getTime() + (dur || 3600000), allDay: false, rest: rest };
  }
  /** "today", "tomorrow", "friday", "this week" → {from, to, label}. */
  function parseRange(s, now) {
    now = new Date(now || Date.now()); s = String(s || '').trim();
    var a = new Date(now); a.setHours(0, 0, 0, 0);
    if (!s || /^(?:today|for today|now)$/.test(s)) return { from: a.getTime(), to: a.getTime() + 86400000, label: 'today' };
    if (/^(?:this |the )?week$|^(?:this|the) week ahead$|^(?:the )?next (?:7|seven) days$/.test(s)) return { from: now.getTime(), to: a.getTime() + 7 * 86400000, label: 'this week' };
    if (/^(?:the rest of )?(?:this )?weekend$/.test(s)) { var sat = new Date(a); sat.setDate(a.getDate() + ((6 - a.getDay() + 7) % 7)); return { from: sat.getTime(), to: sat.getTime() + 2 * 86400000, label: 'this weekend' }; }
    var w = parseWhen(s, now); if (!w || !w.start) return null;
    var b = new Date(w.start); b.setHours(0, 0, 0, 0);
    return { from: b.getTime(), to: b.getTime() + 86400000, label: fmtDay(b, now) };
  }

  var PHONE = '([+\\d][\\d\\s().-]{4,}\\d)';
  /** text → intent {k: …} or null (not mine). */
  function detect(text, ctx) {
    var s = norm(text), m; ctx = ctx || {};
    if (!s) return null;
    // permissions / full access / limits
    if (/^(?:give|grant|get)(?: yourself| you| phone ?pilot| pilot)? (?:full|all|every|complete|total)(?: the)? (?:access|permissions?|control)(?: to (?:everything|my phone|all (?:the )?features|the phone))?$/.test(s) || /^(?:give|grant) yourself (?:access|permissions?|everything)(?: to everything)?$/.test(s) ||
        /^(?:take|have) full (?:access|control)(?: of (?:my|the) phone)?$/.test(s) || /^(?:full access|enable everything|unlock all features|set ?up (?:all )?(?:the )?permissions)$/.test(s)) return { k: 'perms_flow' };
    if (/^(?:open|show)(?: me)?(?: the| your| my)? permissions?(?: screen| page| settings)?$|^permissions$/.test(s)) return { k: 'perms_open' };
    if (/^what (?:permissions|access) (?:do you have|do you need|are you missing|are missing)$|^(?:do you have|have you got) full access$|^what are you missing$/.test(s)) return { k: 'perms_status' };
    if (/^what can(?:'t| ?not) you do$|^what (?:doesn't|does not|won't|will not) android (?:let you do|let you|allow)$|^what are your limits$|^what can't you access$/.test(s)) return { k: 'limits' };
    // 2.8 battery: my own usage, eco mode, listening with the screen off
    if (/^(?:how much (?:battery|power|energy|juice) (?:are|do|did|have) (?:you|phone ?pilot|pilot)(?: been)? (?:using|use|used|take|taking|eating|draining)(?: up)?(?: today)?|(?:are|is) (?:you|phone ?pilot|pilot) (?:draining|eating|using (?:a lot of|too much)) (?:my )?(?:battery|power)|(?:your|phone ?pilot(?:'s)?|pilot's) (?:battery|power|energy) (?:usage|use)|how (?:power|battery) hungry are you)$/.test(s)) return { k: 'power_usage' };
    if ((m = s.match(/^(?:turn |switch |put )?(?:(on|off) )?(?:the |your |phone ?pilot(?:'s)? |pilot's )?(?:battery saver|power saver|eco|battery saving|power saving|low power) mode(?: (on|off|auto|automatic))?$/)) && (m[1] || m[2])) return { k: 'eco_set', v: (m[2] || m[1]).replace('automatic', 'auto') };
    if ((m = s.match(/^(?:turn |switch )?(?:(on|off) )?(?:eco|battery saver mode|power saver mode) (on|off|auto|automatic)?$/)) && (m[1] || m[2])) return { k: 'eco_set', v: (m[2] || m[1]).replace('automatic', 'auto') };
    if ((m = s.match(/^(?:turn |switch )?(on|off)? ?listen(?:ing)? (?:with|when|while) (?:the )?screen(?: is)? off(?: (on|off))?$/)) && (m[1] || m[2])) return { k: 'screenoff_set', on: (m[2] || m[1]) === 'on' };
    if (/^(?:keep )?listen(?:ing)? (?:with|when|while) (?:the )?screen(?: is)? off$/.test(s)) return { k: 'screenoff_set', on: true };
    if (/^(?:stop|don't|do not) listen(?:ing)? (?:with|when|while) (?:the )?screen(?: is)? off$/.test(s)) return { k: 'screenoff_set', on: false };
    // calendar
    if ((m = s.match(/^(?:what(?:'s| is)|whats|read|tell me|show|check)(?: me)?(?: what's)? (?:on )?(?:my )?(?:calendar|schedule|agenda|events|meetings|appointments|plans)(?: (?:for|on|like))?(?: (.+))?$/)) ||
        (m = s.match(/^(?:what do i have(?: going on| on| planned)?|do i have (?:anything|any (?:meetings|events|appointments|plans))(?: on| planned)?|am i (?:free|busy))(?: (?:on|for))?(?: (.+))?$/))) {
      var rg = parseRange(m[1] || 'today', ctx.now); if (rg) return { k: 'cal_list', range: rg };
    }
    if (/^(?:what(?:'s| is)|when(?:'s| is)) my next (?:meeting|event|appointment)$/.test(s)) return { k: 'cal_next' };
    if ((m = s.match(/^(?:add|put|schedule|create|make|book|save)(?: an?| the)?(?: new)?(?: (?:event|meeting|appointment))?(?: called| for| named)? (.+?) (?:to|on|in|into) (?:my |the )?calendar(?: (?:for|on|at))?(?: (.*))?$/))) return { k: 'cal_add', text: (m[1] + ' ' + (m[2] || '')).trim() };
    if ((m = s.match(/^(?:schedule|(?:create|add|make|book|set ?up) (?:an? |the )?(?:new )?(?:event|meeting|appointment)|new (?:event|meeting|appointment))(?: called| for| named| with)? (.+)$/)) && !/\b(?:email|mail|inbox|cleanup|clean ?up|scan|check)\b/.test(m[1])) return { k: 'cal_add', text: m[1] };
    // contacts
    if ((m = s.match(new RegExp('^(?:add|save|create|make)(?: a)?(?: new)? contact(?: for| called| named)? (.+?),? (?:with |at )?(?:(?:the |a )?(?:phone |mobile |cell )?number(?: is)?|phone|mobile|at) ' + PHONE + '(?: and (?:email|e-mail) (\\S+@\\S+))?$'))) ||
        (m = s.match(new RegExp('^add (.+?) to (?:my )?contacts?,? (?:with |at )?(?:(?:the )?(?:phone |mobile )?number |phone )?' + PHONE + '(?: and (?:email|e-mail) (\\S+@\\S+))?$')))) return { k: 'contact_add', name: cap(m[1].replace(/\b\w/g, function (x) { return x.toUpperCase(); })), phone: digits(m[2]), email: m[3] || '' };
    if ((m = s.match(new RegExp('^save ' + PHONE + ' as (?:a contact (?:called |named )?)?(.+)$')))) return { k: 'contact_add', name: m[2].replace(/\b\w/g, function (x) { return x.toUpperCase(); }), phone: digits(m[1]), email: '' };
    if ((m = s.match(new RegExp("^(?:change|update|set|edit) (.+?)(?:'s| s)(?: (?:phone|mobile|cell))? (?:number|phone)(?: to| as)? " + PHONE + '$')))) return { k: 'contact_phone', name: m[1], phone: digits(m[2]) };
    // SMS inbox (plain "read my messages" stays with the notification reader)
    if ((m = s.match(/^(?:read|check|show)(?: me)? (?:my )?(?:(latest|last|newest|new|unread|recent) )?(?:texts?|text messages?|sms(?: messages)?)(?: from (.+))?$/)) ||
        (m = s.match(/^(?:do i have|did i get|have i got|are there|any) (?:any )?(?:(new|unread) )?(?:texts|text messages|sms)(?: from (.+))?$/))) return { k: 'sms_list', which: m[1] || '', from: m[2] || '' };
    if ((m = s.match(/^what did (.+?) (?:text|send|message)(?: me)?$/)) || (m = s.match(/^read (?:me )?(?:the |my )?(?:last |latest )?text from (.+)$/))) return { k: 'sms_list', which: 'last', from: m[1] };
    // call log + call back
    if (/^(?:who (?:just )?called(?: me)?|who was (?:that|calling)|who was on the phone)$/.test(s)) return { k: 'calls_list', type: 'all', n: 1 };
    if (/^(?:(?:did i (?:have|get|miss)|do i have|have i got) )?(?:any )?missed calls?$|^(?:read|check|show)(?: me)? (?:my )?(?:missed calls|call (?:log|history)|recent calls)$/.test(s)) return { k: 'calls_list', type: /missed/.test(s) ? 'missed' : 'all', n: 3 };
    if (/^(?:call (?:them|him|her) back|call back(?: the last (?:caller|number|missed call))?|return (?:the |my |that )?(?:last |missed )?call|call the last (?:caller|person who called)|call back whoever (?:just )?called)$/.test(s)) return { k: 'call_back' };
    if (/^(?:redial|call the last number(?: i called)?|call (?:that number )?again)$/.test(s)) return { k: 'redial' };
    // answer / hang up
    if (/^(?:answer|pick up|accept|take)(?: (?:the|this|my|it))?(?: (?:phone|call))?(?: call)?$|^answer it$/.test(s) && !/^take$/.test(s)) return { k: 'call_answer' };
    if (/^(?:hang up|end (?:the |this |my )?call|decline(?: (?:the|this|it))?(?: call)?|reject(?: (?:the|this|it))?(?: call)?|ignore (?:the |this )?call|hang up (?:the )?(?:phone|call)|stop ringing)$/.test(s)) return { k: 'call_end' };
    // camera
    if ((m = s.match(/^(?:take|snap|grab|capture|shoot)(?: me)?(?: a| an)? (selfie|photo|picture|pic|snapshot|shot)(?: (?:of|with) (?:me|myself|the front camera|the back camera|the selfie camera))?(?: (?:in|after) (\d+|three|five|ten) seconds?)?(?: (?:with|using) the (front|back|selfie) camera)?$/))) {
      var dl = m[2] ? (/^\d+$/.test(m[2]) ? +m[2] : NUMW[m[2]]) : 0;
      return { k: 'photo', front: m[1] === 'selfie' || /front|selfie|of me|myself/.test(s.replace(/^take a selfie/, 'take a selfie')) && !/back camera/.test(s), delayMs: Math.min(30, dl || 0) * 1000 };
    }
    // recording
    if (/^(?:stop|end|finish|save)(?: the| my)? (?:recording|voice (?:memo|recording)|memo|audio recording)$|^stop recording$/.test(s)) return { k: 'record_stop' };
    if (/^(?:am i|are you|is it) (?:still )?recording$/.test(s)) return { k: 'record_status' };
    if ((m = s.match(/^(?:start (?:a |an )?|begin (?:a )?)?(?:record(?:ing)?|make a recording|voice (?:memo|recording))(?: (?:audio|sound|a voice (?:memo|note|recording)|an? (?:audio )?(?:memo|recording)|(?:this|the) (?:meeting|lecture|conversation|class|call)|this|me))?(?: for (\d+|a|an|one|two|five|ten|thirty) (minute|second|hour)s?)?$/)) && !/screen/.test(s)) {
      var q = m[1] ? (/^\d+$/.test(m[1]) ? +m[1] : (NUMW[m[1]] || 1)) : 0;
      return { k: 'record_start', maxSecs: q ? q * (m[2] === 'hour' ? 3600 : m[2] === 'minute' ? 60 : 1) : 600 };
    }
    // location
    if (/^(?:where am i|where are we|where am i right now|what(?:'s| is) my (?:current )?(?:location|address|position)|what (?:city|town|street|neighbou?rhood) am i (?:in|on)|my location)$/.test(s)) return { k: 'where' };
    if ((m = s.match(/^(?:share|send|text) (?:my )?(?:current |live )?location (?:to|with) (.+)$/)) || (m = s.match(/^(?:text|send|tell) (.+?) (?:my (?:current )?location|where i am)$/))) return { k: 'share_location', who: m[1] };
    // notifications
    if ((m = s.match(/^(?:reply|respond|answer) to (?:the )?(?:last |latest )?(?:message |notification |text )?(?:from )?(.+?)(?:,)? (?:saying|with|that says|and say|say|:) (.+)$/)) || (m = s.match(/^(?:reply|respond)(?: back)? (?:saying|with|:) ()(.+)$/))) return { k: 'notif_reply', who: m[1] || '', text: m[2] };
    if ((m = s.match(/^(?:clear|dismiss|remove|swipe away|get rid of)(?: all)?(?: of)?(?: (?:my|the))? notifications?(?: from (.+))?$/))) return { k: 'notif_dismiss', who: m[1] || '' };
    // files
    if (/^(?:how much (?:storage|space|room)(?: do i have| have i got| is (?:left|free|there|used))?(?: left| free)?(?: on (?:my|the) phone)?|storage(?: status| left| space)?|(?:is )?my (?:phone|storage) (?:almost )?full|how full is my (?:phone|storage))$/.test(s)) return { k: 'storage' };
    if (/^(?:open|show)(?: me)? (?:my |the )?(?:latest|last|newest|most recent) download(?:ed file)?$/.test(s)) return { k: 'latest_download', open: true };
    if (/^what did i (?:just )?download$|^(?:show|list|what are) (?:me )?my (?:recent )?downloads$/.test(s)) return { k: 'latest_download', open: false };
    if ((m = s.match(/^(?:find|search for|look for|locate|where(?:'s| is| are))(?: my| the)? (?:files?|documents?|docs?|downloads?)(?: called| named| about| with)? (.+)$/)) || (m = s.match(/^(?:find|search for|look for|locate) (?:my |the )?(.+? (?:pdf|document|doc|spreadsheet|file|download|apk|zip|photo|video|recording))s?$/))) return { k: 'files_find', q: m[1].replace(/ (?:file|document|doc|download)$/, '') };
    var recent = ctx.files && ctx.filesAt && (ctx.now || Date.now()) - ctx.filesAt < 10 * 60000;
    if (recent && (m = s.match(/^open (?:it|that|that file|the file|the (first|1st|second|2nd|third|3rd|last) one|number (\d))$/))) return { k: 'file_open', i: pickIndex(m[1], m[2], ctx.files.length) };
    if ((m = s.match(/^delete (?:the )?file (?:called |named )?(.+)$/))) return { k: 'file_delete_find', q: m[1] };
    if (recent && (m = s.match(/^delete (?:it|that|that file|the file|the (first|1st|second|2nd|third|3rd|last) one|number (\d))$/))) return { k: 'file_delete', i: pickIndex(m[1], m[2], ctx.files.length) };
    // uninstall
    if ((m = s.match(/^(?:uninstall|delete the app|remove the app|get rid of the app)(?: called)? (.+?)(?: app)?$/))) return { k: 'uninstall', app: m[1] };
    if ((m = s.match(/^(?:delete|remove|get rid of) (?:the |my )?(.+?) app$/))) return { k: 'uninstall', app: m[1], soft: true };   // soft: an app the user made with Wonder Assistant (2.5) wins
    // clipboard
    if (/^copy (?:that|this|it|the (?:last )?(?:reply|answer|response)|what you (?:just )?said)(?: to (?:the |my )?clipboard)?$/.test(s)) return { k: 'clip_copy_last' };
    if ((m = s.match(/^copy (.+?) to (?:the |my )?clipboard$/))) return { k: 'clip_set', text: m[1] };
    if (/^(?:what(?:'s| is) (?:on|in) (?:the |my )?clipboard|read (?:me )?(?:the |my )?clipboard|what did i (?:just )?copy)$/.test(s)) return { k: 'clip_get' };
    // sensors
    if (/^(?:how many steps(?: have i (?:taken|walked|done))?(?: today)?|(?:my |what's my )?step count|my steps(?: today)?|steps today)$/.test(s)) return { k: 'steps' };
    if (/^(?:how (?:bright|dark) is it(?: here| in here| around me)?|(?:what's the )?(?:ambient )?light level)$/.test(s)) return { k: 'light' };
    if (/^is nfc (?:on|enabled|turned on|working)$|^nfc status$/.test(s)) return { k: 'nfc' };
    if (/^(?:what|which) sensors (?:do you have|does (?:my|this) phone have)$|^list (?:the |my )?sensors$/.test(s)) return { k: 'sensors' };
    // home-screen shortcut
    if ((m = s.match(/^(?:make|add|create|put|pin)(?: me)? a (?:home ?screen )?shortcut (?:for|to|that says|that does|that runs) (.+?)(?: on (?:my |the )?home ?screen)?$/)) || (m = s.match(/^(?:add|pin|put) "?(.+?)"? (?:to|on) (?:my |the )?home ?screen$/))) return { k: 'shortcut', command: m[1].replace(/^"|"$/g, '') };
    return null;
  }
  function pickIndex(word, num, n) {
    if (num) return Math.max(0, Math.min(n - 1, +num - 1));
    if (!word) return 0;
    if (/second|2nd/.test(word)) return Math.min(1, n - 1); if (/third|3rd/.test(word)) return Math.min(2, n - 1); if (word === 'last') return n - 1; return 0;
  }

  // ------------------------------------------------------------------ controller
  var ctxState = { files: null, filesAt: 0 }, waits = {}, seq = 0;
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function call(env, name, args) { return J(env.N.ability(name, JSON.stringify(args || {}))) || { ok: false, error: 'no answer' }; }
  function callAsync(env, name, args, cb) { var id = 'ab' + Date.now() + '_' + (++seq); waits[id] = { cb: cb, env: env, at: Date.now() }; env.N.abilityAsync(id, name, JSON.stringify(args || {})); return id; }
  function needSay(env, r) {
    var lab = r.label || r.need;
    env.confirm('I need the ' + lab + ' permission for that. Want me to open the Permissions screen?', function () { openPerms(env, false); }, function () { env.say('Okay. Say \u201cgive yourself full access\u201d any time.'); });
    return '';
  }
  function openPerms(env, flow) {
    var r = call(env, 'open_perms', { flow: !!flow }), p = call(env, 'perms');
    var head = flow ? (p.granted === p.total ? 'I already have full access: all ' + p.total + ' permissions. ' : 'Let\u2019s give me full access. ' + p.granted + ' of ' + p.total + ' are on; I\u2019ll take you through the other ' + (p.total - p.granted) + ', one at a time. ') : '';
    var tail = r.how === 'notified' ? 'Android wants a tap first: I put the Permissions screen in your notifications.' : flow ? 'Grant each one, then press Back and I\u2019ll open the next.' : 'Here are my permissions: ' + p.granted + ' of ' + p.total + ' granted.';
    env.say(head + tail);
  }
  function fail(env, r, what) { if (r && r.need) return needSay(env, r); return 'Sorry, I couldn\u2019t ' + what + (r && r.error ? ': ' + r.error : '') + '.'; }
  function contacts(env) { var c = env.contacts ? env.contacts() : J(env.N.contacts ? env.N.contacts() : 'null'); return c || []; }
  function matchContact(env, who) {
    var cs = contacts(env), P = root.PilotParser;
    if (P && P.matchContact) { var m = P.matchContact(who, cs, ''); return m && m.length ? m[0] : null; }
    var w = String(who).toLowerCase(); for (var i = 0; i < cs.length; i++) if (String(cs[i].name).toLowerCase().indexOf(w) === 0) return cs[i];
    return null;
  }

  /** Run a command. Returns what to say ('' = already said / will say when the result comes back), or null if it isn't mine. */
  function run(text, env) {
    var it = detect(text, { files: ctxState.files, filesAt: ctxState.filesAt, now: Date.now() });
    if (!it) return null;
    var N = env.N; if (!N || !N.ability) return null;
    var r, now = Date.now();
    switch (it.k) {
      case 'perms_flow': openPerms(env, true); return '';
      case 'perms_open': openPerms(env, false); return '';
      case 'power_usage': return powerSay(call(env, 'power_usage'));
      case 'eco_set': {
        r = call(env, 'power_set', { eco: it.v });
        if (it.v === 'on') return 'Eco mode is on. I\u2019ll listen with a cheap sound check first, rest the talking face and animations, free idle engines sooner and check things less often. Say \u201ceco mode off\u201d to undo.';
        if (it.v === 'off') return 'Eco mode is off' + (r && r.saver ? ', even though Battery Saver is on right now.' : ', even when Battery Saver comes on.') + ' Say \u201ceco mode auto\u201d to follow Battery Saver again.';
        return 'Eco mode is automatic: it comes on with Battery Saver or below 15% battery' + (r && r.eco ? ', and it\u2019s on now because ' + r.ecoWhy + '.' : '.');
      }
      case 'screenoff_set': call(env, 'power_set', { listenScreenOff: !!it.on });
        return it.on ? 'Okay, I\u2019ll keep listening for \u201chey pilot\u201d with the screen off. That uses more battery; I pause when the phone is in a pocket or face down.' : 'Okay, I\u2019ll stop listening while the screen is off. That saves battery. Turn the screen on and I\u2019m listening again.';
      case 'perms_status': {
        r = call(env, 'perms'); var miss = (r.list || []).filter(function (p) { return !p.granted; }).map(function (p) { return p.label; });
        return miss.length ? 'I have ' + r.granted + ' of ' + r.total + ' permissions. Missing: ' + list(miss) + '. Say \u201cgive yourself full access\u201d to go through them.' : 'I have full access: all ' + r.total + ' permissions Android allows.';
      }
      case 'limits': return 'Even with every permission, Android doesn\u2019t let any app ' + 'touch other apps\u2019 private data, flip mobile data or airplane mode directly, install or uninstall silently, see secure screens like banking apps, record calls, read the clipboard in the background, or get around your lock screen. The full list is on my Permissions screen.';
      case 'cal_list': case 'cal_next': {
        var a = it.k === 'cal_next' ? { from: now, to: now + 14 * 86400000 } : { from: it.range.from, to: it.range.to };
        r = call(env, 'cal_list', a); if (!r.ok) return fail(env, r, 'read your calendar');
        var ev = (r.events || []).filter(function (e) { return it.k !== 'cal_next' || e.begin >= now - 60000; });
        if (it.k === 'cal_next') { if (!ev.length) return 'Nothing on your calendar in the next two weeks.'; var e0 = ev[0]; return 'Your next event is ' + e0.title + ', ' + (e0.allDay ? fmtDay(e0.begin) : fmtDay(e0.begin) + ' at ' + fmtTime(e0.begin)) + (e0.where ? ', at ' + e0.where : '') + '.'; }
        var lab = it.range.label;
        if (!ev.length) return 'Nothing on your calendar ' + (/^(today|tomorrow|this week|this weekend)$/.test(lab) ? lab : 'on ' + lab) + '.';
        var parts = ev.slice(0, 6).map(function (e) { return e.title + (e.allDay ? ' (all day)' : ' at ' + fmtTime(e.begin)) + (lab === 'this week' || lab === 'this weekend' ? ' ' + fmtDay(e.begin) : ''); });
        return 'You have ' + ev.length + ' thing' + (ev.length === 1 ? '' : 's') + ' ' + (/^(today|tomorrow|this week|this weekend)$/.test(lab) ? lab : 'on ' + lab) + ': ' + list(parts) + (ev.length > 6 ? ', and more' : '') + '.';
      }
      case 'cal_add': {
        var w = parseWhen(it.text);
        if (!w || !w.start) { env.ask ? env.ask('When is ' + cap(it.text) + '?', function (t) { var w2 = parseWhen(t); if (!w2 || !w2.start) { env.say('Sorry, I didn\u2019t catch a day or time.'); return; } calAddConfirm(env, cap(it.text), w2); }) : env.say('Tell me when, like \u201cadd dentist to my calendar tomorrow at 3pm\u201d.'); return ''; }
        calAddConfirm(env, cap(w.rest || 'Event'), w); return '';
      }
      case 'contact_add':
        env.confirm('Add ' + it.name + ', ' + spellNum(it.phone) + (it.email ? ', ' + it.email : '') + ' to your contacts?', function () {
          var x = call(env, 'contact_add', { name: it.name, phone: it.phone, email: it.email }); env.say(x.ok ? 'Added ' + it.name + ' to your contacts.' : fail(env, x, 'add the contact'));
        }, function () { env.say('Okay, I didn\u2019t add it.'); });
        return '';
      case 'contact_phone': {
        var ct = matchContact(env, it.name), nm = ct ? ct.name : cap(it.name);
        env.confirm('Change ' + nm + '\u2019s number to ' + spellNum(it.phone) + '? The old number will be replaced.', function () {
          var x = call(env, 'contact_set_phone', { name: nm, phone: it.phone }); env.say(x.ok ? 'Done. ' + nm + '\u2019s number is now ' + spellNum(it.phone) + '.' : fail(env, x, 'change the number'));
        }, function () { env.say('Okay, I left it as it was.'); });
        return '';
      }
      case 'sms_list': {
        var one = it.which === 'last' || it.which === 'latest' || it.which === 'newest' || !!it.from;
        r = call(env, 'sms_list', { unread: it.which === 'new' || it.which === 'unread', from: it.from, n: one ? 1 : 3 }); if (!r.ok) return fail(env, r, 'read your texts');
        var ms = r.messages || [];
        if (!ms.length) return it.from ? 'No texts from ' + it.from + '.' : it.which === 'new' || it.which === 'unread' ? 'No unread texts.' : 'Your text inbox is empty.';
        return (r.unread && !it.from ? 'You have ' + r.unread + ' unread. ' : '') + ms.map(function (x) { return (ms.length > 1 ? '' : 'Latest ') + 'from ' + (x.from && x.from !== x.number ? x.from : spellNum(x.number)) + ', ' + ago(x.date) + ': ' + x.body; }).join('. ') + '.';
      }
      case 'calls_list': {
        r = call(env, 'calls_list', { type: it.type, n: it.n }); if (!r.ok) return fail(env, r, 'read your call history');
        var cl = r.calls || [];
        if (!cl.length) return it.type === 'missed' ? 'No missed calls.' : 'Your call history is empty.';
        if (it.n === 1) { var c0 = cl[0]; return 'The last call was ' + (c0.type === 'outgoing' ? 'you calling ' : c0.type + ' from ') + (c0.name && c0.name !== c0.number ? c0.name : spellNum(c0.number)) + ', ' + ago(c0.date) + '. Say \u201ccall them back\u201d to call.'; }
        return (it.type === 'missed' ? 'Missed calls: ' : 'Recent calls: ') + list(cl.map(function (c) { return (c.name && c.name !== c.number ? c.name : spellNum(c.number)) + (it.type === 'missed' ? '' : ' (' + c.type + ')') + ', ' + ago(c.date); })) + '.';
      }
      case 'call_back': case 'redial': {
        r = call(env, 'calls_list', { type: 'all', n: 10 }); if (!r.ok) return fail(env, r, 'read your call history');
        var pick = null; (r.calls || []).some(function (c) { if (it.k === 'redial' ? c.type === 'outgoing' : c.type !== 'outgoing') { pick = c; return true; } return false; });
        if (!pick) return it.k === 'redial' ? 'You haven\u2019t called anyone recently.' : 'Nobody has called recently.';
        var who = pick.name && pick.name !== pick.number ? pick.name : spellNum(pick.number);
        env.confirm('Call ' + who + '?', function () { var res = N.call(pick.number); env.say(res === 'calling' ? 'Calling ' + who + '.' : res === 'dialer' ? 'I opened the dialer for ' + who + '. Tap call.' : 'Sorry, I couldn\u2019t start the call.'); }, function () { env.say('Okay, call cancelled.'); });
        return '';
      }
      case 'call_answer': r = call(env, 'call_answer'); return r.ok ? '' : fail(env, r, 'answer');
      case 'call_end': r = call(env, 'call_end'); return r.ok ? (r.was === 'ringing' ? 'Declined.' : '') : fail(env, r, 'end the call');
      case 'photo': {
        var id = 'ab' + now + '_' + (++seq); waits[id] = { env: env, at: now, cb: function (d) { env.say(d.ok ? 'Got it. The photo is saved in Pictures, Wonder Assistant.' : fail(env, d, 'take the photo')); } };
        r = call(env, 'photo', { id: id, front: !!it.front, delayMs: it.delayMs }); if (!r.ok) { delete waits[id]; return fail(env, r, 'open the camera'); }
        if (r.how === 'notified') return 'Android needs a tap before I can use the camera from the background. Tap Take photo in your notifications.';
        return it.delayMs ? 'Photo in ' + (it.delayMs / 1000) + ' seconds.' : '';
      }
      case 'record_start': r = call(env, 'record_start', { maxSecs: it.maxSecs }); return r.ok ? 'Recording. Say \u201cstop recording\u201d or tap Stop in the notification.' + (it.maxSecs !== 600 ? '' : ' I\u2019ll stop by myself after 10 minutes.') : fail(env, r, 'start recording');
      case 'record_stop': r = call(env, 'record_stop'); return r.ok ? 'Saved the recording (' + durWords(r.secs) + ') in Recordings, Wonder Assistant.' : r.error === 'I\'m not recording' || r.error === 'I\u2019m not recording' ? 'I\u2019m not recording.' : fail(env, r, 'stop the recording');
      case 'record_status': r = call(env, 'recording'); return r.on ? 'Yes, recording for ' + durWords(r.secs) + ' so far.' : 'No, I\u2019m not recording.';
      case 'where':
        callAsync(env, 'location', {}, function (d) {
          if (!d.ok) { env.say(d.need ? (needSay(env, d), '') : 'Sorry, I couldn\u2019t find where you are' + (d.error ? ': ' + d.error : '') + '.'); return; }
          env.say(d.address ? 'You\u2019re at ' + d.address + '.' : 'You\u2019re at ' + d.lat.toFixed(4) + ', ' + d.lng.toFixed(4) + ', give or take ' + d.accuracy + ' meters.');
        });
        if (N.busy) N.busy(14000);
        return '';
      case 'share_location': {
        var ct2 = matchContact(env, it.who); if (!contacts(env).length) return needSay(env, { need: 'contacts', label: 'Contacts' });
        if (!ct2) return 'I couldn\u2019t find ' + it.who + ' in your contacts.';
        callAsync(env, 'location', {}, function (d) {
          if (!d.ok) { if (d.need) needSay(env, d); else env.say('Sorry, I couldn\u2019t get your location' + (d.error ? ': ' + d.error : '') + '.'); return; }
          var msg = 'I\u2019m here: ' + (d.address ? d.address + ' ' : '') + d.map;
          env.confirm('Send ' + ct2.name + ' your location' + (d.address ? ', ' + d.address : '') + '?', function () {
            var res = N.sms(ct2.number, msg, !!env.directSms);
            env.say(res === 'sent' ? 'Sent your location to ' + ct2.name + '.' : res === 'compose' ? 'Your location is ready to send to ' + ct2.name + ' in Messages. Tap send.' : 'Sorry, I couldn\u2019t send it.');
          }, function () { env.say('Okay, I didn\u2019t send it.'); });
        });
        if (N.busy) N.busy(14000);
        return '';
      }
      case 'notif_reply': {
        var msg2 = cap(it.text);
        r = call(env, 'notif_list', { who: it.who }); if (!r.ok) return fail(env, r, 'see your notifications');
        var target = (r.items || []).filter(function (x) { return x.canReply; })[0];
        if (!target) return it.who ? 'There\u2019s no message from ' + it.who + ' I can reply to.' : 'There\u2019s no message I can reply to.';
        env.confirm('Reply to ' + target.title + ' in ' + target.app + ': \u201c' + msg2 + '\u201d?', function () {
          var x = call(env, 'notif_reply', { who: it.who || target.title, text: msg2 }); env.say(x.ok ? 'Replied to ' + x.to + '.' : fail(env, x, 'send the reply'));
        }, function () { env.say('Okay, I didn\u2019t send it.'); });
        return '';
      }
      case 'notif_dismiss': r = call(env, 'notif_dismiss', { who: it.who }); if (!r.ok) return fail(env, r, 'clear notifications'); return r.cleared ? 'Cleared ' + r.cleared + ' notification' + (r.cleared === 1 ? '' : 's') + (it.who ? ' from ' + it.who : '') + '.' : 'There was nothing to clear' + (it.who ? ' from ' + it.who : '') + '.';
      case 'storage': r = call(env, 'storage'); return r.ok ? 'You have ' + fmtBytes(r.free) + ' free of ' + fmtBytes(r.total) + ' (' + Math.round(100 * r.used / r.total) + '% used).' : fail(env, r, 'check storage');
      case 'latest_download': {
        r = call(env, 'files_find', { where: 'Download', n: it.open ? 1 : 3 }); if (!r.ok) return fail(env, r, 'look in your downloads');
        if (!r.files.length) return 'Your Downloads folder is empty.';
        ctxState.files = r.files; ctxState.filesAt = now;
        if (!it.open) return 'Recent downloads: ' + list(r.files.map(function (f) { return f.name + ', ' + ago(f.modified); })) + '. Say \u201copen it\u201d or \u201copen number 2\u201d.';
        return openFile(env, r.files[0]);
      }
      case 'files_find': {
        r = call(env, 'files_find', { q: it.q, n: 5 }); if (!r.ok) return fail(env, r, 'search your files');
        if (!r.files.length) return 'I didn\u2019t find any file matching ' + it.q + '.';
        ctxState.files = r.files; ctxState.filesAt = now;
        return 'I found ' + r.files.length + ': ' + list(r.files.slice(0, 3).map(function (f, i) { return (r.files.length > 1 ? (i + 1) + ', ' : '') + f.name + ' in ' + folderOf(f.path) + ', ' + ago(f.modified); })) + '. Say \u201copen it\u201d' + (r.files.length > 1 ? ' or \u201copen number 2\u201d' : '') + '.';
      }
      case 'file_open': return openFile(env, ctxState.files[it.i]);
      case 'file_delete_find': {
        r = call(env, 'files_find', { q: it.q, n: 5 }); if (!r.ok) return fail(env, r, 'search your files');
        if (!r.files.length) return 'I didn\u2019t find a file called ' + it.q + '.';
        ctxState.files = r.files; ctxState.filesAt = now;
        if (r.files.length > 1) return 'I found ' + r.files.length + ' files: ' + list(r.files.slice(0, 3).map(function (f, i) { return (i + 1) + ', ' + f.name; })) + '. Say \u201cdelete number 1\u201d, or the number you mean.';
        deleteFile(env, r.files[0]); return '';
      }
      case 'file_delete': deleteFile(env, ctxState.files[it.i]); return '';
      case 'uninstall': {
        if (it.soft && isCreation(env, it.app)) return null;
        r = call(env, 'find_app', { app: it.app }); if (!r.ok) return it.soft ? null : 'I couldn\u2019t find an app called ' + it.app + '.';
        var ap = r.app;
        if (ap.self) return 'I won\u2019t uninstall myself by voice. Use the phone\u2019s settings for that.';
        if (ap.system) return ap.label + ' is a system app, Android doesn\'t let anyone uninstall it. You can turn it off in Settings, Apps, if it allows that.';
        env.confirm('Uninstall ' + ap.label + '? Its data on this phone will be deleted.', function () {
          var x = call(env, 'uninstall', { pkg: ap.pkg, label: ap.label });
          env.say(!x.ok ? fail(env, x, 'uninstall it') : x.how === 'notified' ? 'Android needs a tap first: tap Uninstall in your notifications, then OK.' : 'Android will ask once more. Tap OK to uninstall ' + ap.label + '.');
        }, function () { env.say('Okay, I kept ' + ap.label + '.'); });
        return '';
      }
      case 'clip_copy_last': { var lr = env.lastReply ? env.lastReply() : ''; if (!lr) return 'There\u2019s nothing to copy yet.'; call(env, 'clip_set', { text: lr }); return 'Copied.'; }
      case 'clip_set': call(env, 'clip_set', { text: it.text }); return 'Copied \u201c' + it.text + '\u201d.';
      case 'clip_get': r = call(env, 'clip_get'); return r.ok ? (r.text ? 'Your clipboard says: ' + r.text : 'Your clipboard is empty.') : 'Android only shows the clipboard to the app in front. Tap the bubble and ask me again while my panel is open.';
      case 'steps': case 'light':
        callAsync(env, it.k, {}, function (d) {
          if (!d.ok) { if (d.need) needSay(env, d); else env.say('Sorry, ' + (d.error || 'that sensor isn\u2019t available') + '.'); return; }
          env.say(it.k === 'steps' ? 'About ' + Math.round(d.value).toLocaleString('en-US') + ' steps since your phone last restarted.' : 'The light level is ' + Math.round(d.value) + ' lux, ' + (d.value < 10 ? 'pretty dark' : d.value < 200 ? 'dim indoor light' : d.value < 1000 ? 'bright indoor light' : 'daylight bright') + '.');
        });
        return '';
      case 'nfc': r = call(env, 'nfc'); return !r.present ? 'This phone doesn\u2019t have NFC.' : r.on ? 'NFC is on.' : 'NFC is off. Say \u201cturn on NFC\u201d and I\u2019ll open its switch.';
      case 'sensors': r = call(env, 'sensors'); return r.ok ? 'This phone has ' + r.sensors.length + ' sensors, including ' + list(r.sensors.slice(0, 5)) + '.' : 'Sorry, I couldn\u2019t list the sensors.';
      case 'shortcut': r = call(env, 'shortcut', { command: it.command, label: cap(it.command) }); return r.ok ? 'Your home screen will ask to add \u201c' + r.label + '\u201d. Tap Add. Tapping it will run the command.' : fail(env, r, 'make the shortcut');
    }
    return null;
  }
  function isCreation(env, name) {
    if (!env.N.crList) return false; var L = J(env.N.crList()) || [], n = String(name).toLowerCase();
    return L.some(function (c) { var x = String(c.name || '').toLowerCase(); return x === n || x.indexOf(n) === 0 || n.indexOf(x) === 0; });
  }
  function powerSay(u) {
    if (!u || !u.ok) return 'Sorry, I couldn\u2019t read my battery use right now.';
    var pct = u.windowCpuPct != null ? u.windowCpuPct : u.cpuPct, span = u.windowMin != null ? u.windowMin : u.runMin;
    if (span < 3) return 'I only started ' + (span < 1 ? 'a moment' : span + ' minute' + (span === 1 ? '' : 's')) + ' ago, and starting up costs extra, so ask me again in a few minutes for a fair number.' + (u.eco ? ' Eco mode is on (' + u.ecoWhy + ').' : '');
    var t = 'Over the last ' + (span >= 120 ? Math.round(span / 60) + ' hours' : span + ' minutes') + ' I used about ' + pct + '% of one processor core';
    t += u.micMin > 0 ? ', and the microphone was on for ' + u.micMin + ' minute' + (u.micMin === 1 ? '' : 's') + (u.gateMin > 0 ? ' (' + u.gateMin + ' of them with the cheap sound check)' : '') + '.' : ', and I didn\u2019t keep the microphone on.';
    t += pct < 1 ? ' That\u2019s light.' : pct < 4 ? ' That\u2019s moderate; most of it is listening for \u201chey pilot\u201d.' : (u.eco ? ' That\u2019s high, even in eco mode; most of it is the work you asked for.' : ' That\u2019s high; say \u201ceco mode on\u201d or stop listening while the screen is off to cut it.');
    t += u.eco ? ' Eco mode is on (' + u.ecoWhy + ').' : u.listenScreenOff ? ' I keep listening with the screen off, which costs the most.' : ' I rest while the screen is off.';
    return t + ' Android\u2019s own battery screen has the exact share.';
  }
  function durWords(s) { s = +s || 0; return s < 60 ? s + ' second' + (s === 1 ? '' : 's') : Math.floor(s / 60) + ' minute' + (Math.floor(s / 60) === 1 ? '' : 's') + (s % 60 ? ' ' + (s % 60) + ' second' + (s % 60 === 1 ? '' : 's') : ''); }
  function folderOf(p) { var a = String(p || '').split('/'); a.pop(); var f = a.pop() || ''; return f === '0' ? 'your storage' : f; }
  function openFile(env, f) {
    if (!f) return 'Which file?';
    var r = call(env, 'file_open', { id: f.id, mime: f.mime, name: f.name });
    if (!r.ok) return fail(env, r, 'open ' + f.name);
    return r.how === 'notified' ? 'Tap Open in your notifications to see ' + f.name + '.' : 'Opening ' + f.name + '.';
  }
  function deleteFile(env, f) {
    if (!f) { env.say('Which file?'); return; }
    env.confirm('Delete ' + f.name + ' (' + fmtBytes(f.size) + ') from your phone? It can\u2019t be undone.', function () {
      var x = call(env, 'file_delete', { path: f.path }); if (x.ok) { ctxState.files = (ctxState.files || []).filter(function (y) { return y.path !== f.path; }); }
      env.say(x.ok ? 'Deleted ' + f.name + '.' : fail(env, x, 'delete it'));
    }, function () { env.say('Okay, I kept it.'); });
  }
  function calAddConfirm(env, title, w) {
    env.confirm('Add \u201c' + title + '\u201d to your calendar, ' + fmtWhen(w) + '?', function () {
      var x = call(env, 'cal_add', { title: title, start: w.start, end: w.end, allDay: !!w.allDay });
      env.say(x.ok ? 'Added ' + title + ', ' + fmtWhen(w) + '.' : fail(env, x, 'add it'));
    }, function () { env.say('Okay, I didn\u2019t add it.'); });
  }
  /** 'ability' events from Java. Returns true when one of my waits was answered. bg: only the background engine speaks broadcast events. */
  function onEvent(d, env, bg) {
    if (!d) return false;
    if (d.id && waits[d.id]) { var w = waits[d.id]; delete waits[d.id]; try { w.cb(d); } catch (e) {} return true; }
    if (!bg) return false;
    if (d.event === 'record_auto_stop' && d.ok) { env.say('I stopped recording after the time limit. ' + durWords(d.secs) + ' saved in Recordings, Wonder Assistant.'); return true; }
    if (d.event === 'perms_flow_done') { env.say(d.granted === d.total ? 'All set. I have full access to everything Android allows.' : 'Done. I have ' + d.granted + ' of ' + d.total + ' permissions. You can grant the rest on the Permissions screen any time.'); return true; }
    return false;
  }
  function wants(text) { return !!detect(text, { files: ctxState.files, filesAt: ctxState.filesAt, now: Date.now() }); }

  var API = { LIMITS: LIMITS, norm: norm, detect: detect, parseWhen: parseWhen, parseRange: parseRange, fmtTime: fmtTime, fmtDay: fmtDay, fmtWhen: fmtWhen, fmtBytes: fmtBytes, run: run, onEvent: onEvent, wants: wants,
    _state: ctxState, _waits: waits };
  root.PPAbilities = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : this);
