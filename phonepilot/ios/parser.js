/* Wonder Assistant command parser. Pure functions, no Android calls, so it can be unit-tested in Node. */
(function (root) {
  'use strict';
  var UNITS = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  var TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

  function basicNorm(text) {
    return String(text || '').toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\b([ap])\.\s?m\.?/g, '$1m')
      .replace(/(\d+)\s*%/g, '$1 percent')
      .replace(/(\d):(\d\d)/g, '$1 $2')
      .replace(/\s*:(\s|$)/g, ' : ')
      .replace(/\bwi[\s-]?fi\b/g, 'wifi')
      .replace(/\bflash\s+light\b/g, 'flashlight')
      .replace(/\bblue\s+tooth\b/g, 'bluetooth')
      .replace(/\bscreen\s+shot\b/g, 'screenshot')
      .replace(/\bdo\s*not\s*disturb\b|\bd\s?n\s?d\b/g, 'dnd')
      .replace(/\bauto[\s-]?rotat(e|ion)\b/g, 'autorotate')
      .replace(/[^a-z0-9'+#@.:\s-]/g, ' ')
      .replace(/(^|\s)[-.]+(?=\s|$)/g, ' ')
      .replace(/\.(?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // converts number words to digits: "twenty five" -> "25", "one hundred" -> "100"
  function wordsToDigits(s) {
    var t = s.split(' '), out = [], i = 0;
    while (i < t.length) {
      var w = t[i];
      if (w in UNITS || w in TENS || (w === 'hundred' && out.length && /^\d+$/.test(out[out.length - 1]))) {
        var val = 0, used = 0, any = false;
        if (w === 'hundred') { val = parseInt(out.pop(), 10) * 100; i++; any = true; }
        while (i < t.length) {
          var x = t[i];
          if (x in TENS && val % 100 === 0 && (val % 1000) < 100) { val += TENS[x]; any = true; i++; }
          else if (x in UNITS && (val % 10 === 0) && (val % 100 === 0 || val % 100 >= 20) && !(x === 'oh' && !any)) { val += UNITS[x]; any = true; i++; }
          else if (x === 'hundred' && any && val < 100) { val *= 100; i++; }
          else if (x === 'and' && val >= 100 && i + 1 < t.length && (t[i + 1] in UNITS || t[i + 1] in TENS)) { i++; }
          else break;
          used++;
          if (val % 100 > 0 && val % 100 < 20 && !(t[i] === 'hundred')) break;
        }
        out.push(String(val));
      } else { out.push(w); i++; }
    }
    return out.join(' ');
  }

  var WAKE = /^(?:(?:hey|hi|hello|ok|okay|yo|a|hay)\s+)?pilots?\b[\s,]*/;
  var WAKE_STRICT = /^(?:hey|hi|hello|ok|okay|yo|a|hay)\s+pilots?\b[\s,]*/;
  var WAKE_ANY = /\b(?:hey|ok|okay|hi)\s+pilots?\b[\s,]*/;
  // 2.10 (renamed to Wonder Assistant): the app's names always wake it, whatever wake phrase is chosen: "Hey Wonder", "(Hey) Wonder Assistant", and "Hey Pilot" (the old name, so the habit keeps working)
  var APP_WAKE = /^(?:(?:hey|hi|hello|ok|okay|hay|a)\s+)?wonder\s+assistant\b[\s,]*|^(?:hey|hi|hello|ok|okay|hay|a)\s+(?:wonder|pilots?)\b[\s,]*|\b(?:hey|ok|okay|hi)\s+(?:wonder\s+assistant|wonder|pilots?)\b[\s,]*/;
  var WAKE_PHRASE = 'hey pilot';
  var GREET = 'hey|hi|hello|ok|okay|yo|a|hay';
  function esc(x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  /** 1.6: the wake phrase can be changed in settings ("hey pilot", "ok computer", "jarvis"…). */
  function setWakePhrase(phrase) {
    var w = String(phrase || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim() || 'hey pilot';
    WAKE_PHRASE = w;
    var ws = w.split(' '), name = esc(ws[ws.length - 1]) + 's?', lead = ws.slice(0, -1).map(esc).join('\\s+');
    var greeting = ws.length > 1 && new RegExp('^(' + GREET + ')$').test(ws[0]) && ws.length === 2;
    var head = greeting ? '(?:' + GREET + ')\\s+' : lead ? lead + '\\s+' : '(?:(?:' + GREET + ')\\s+)?';
    WAKE_STRICT = new RegExp('^' + head + name + '\\b[\\s,]*');
    WAKE_ANY = new RegExp('\\b' + (greeting ? '(?:hey|ok|okay|hi)\\s+' : lead ? lead + '\\s+' : '') + name + '\\b[\\s,]*');
    if (!greeting && !lead) WAKE_ANY = new RegExp('^(?:(?:' + GREET + ')\\s+)?' + name + '\\b[\\s,]*'); // a single word only counts at the start
    return WAKE_PHRASE;
  }
  function wakePhrase() { return WAKE_PHRASE; }
  function extractWake(text) {
    var n = basicNorm(text);
    var m = n.match(WAKE_STRICT) || n.match(WAKE_ANY) || n.match(APP_WAKE);
    if (!m) return { woke: false, rest: n };
    return { woke: true, rest: n.slice(m.index + m[0].length).trim() };
  }

  function parseYesNo(text) {
    var n = basicNorm(text);
    if (/^(yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|confirm|correct|right|affirmative|please do|send it|call|send|go)\b/.test(n) && !/\b(no|not|don't|dont)\b/.test(n)) return 'yes';
    if (/^(no|nope|nah|cancel|stop|don't|dont|never ?mind|negative|wait|abort)\b/.test(n)) return 'no';
    return null;
  }

  // ---- durations & times ----
  function parseDuration(s) {
    s = wordsToDigits(basicNorm(s)).replace(/\b(a|an|one)\s+(hour|minute|second|min|sec)s?\s+and\s+a\s+half\b/g, function (m, a, u) { return '1.5 ' + u; })
      .replace(/\b(\d+)\s+and\s+a\s+half\s+(hour|minute|second|min|sec)s?\b/g, function (m, n, u) { return (parseFloat(n) + 0.5) + ' ' + u; })
      .replace(/\bhalf\s+an?\s+hour\b/g, '30 minutes').replace(/\bquarter\s+of\s+an?\s+hour\b|\ba\s+quarter\s+hour\b/g, '15 minutes')
      .replace(/\b(a|an)\s+(hour|minute|second|min|sec)\b/g, '1 $2');
    var total = 0, found = false, re = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/g, m;
    while ((m = re.exec(s))) {
      var v = parseFloat(m[1]), u = m[2][0];
      total += u === 'h' ? v * 3600 : u === 'm' ? v * 60 : v; found = true;
    }
    return found ? Math.round(total) : null;
  }

  // returns {hour, minute} 24h or null. now: Date for resolving am/pm ambiguity.
  function parseClock(s, now, preferAm) {
    s = wordsToDigits(basicNorm(s));
    now = now || new Date();
    var h = null, mi = 0, ap = null, m;
    if (/\bnoon\b|\bmidday\b/.test(s)) return { hour: 12, minute: 0 };
    if (/\bmidnight\b/.test(s)) return { hour: 0, minute: 0 };
    if ((m = s.match(/\b(quarter|half|\d{1,2})\s+(?:minutes?\s+)?(past|after|to|till|before)\s+(\d{1,2})\b(?:\s+(am|pm))?/))) {
      var off = m[1] === 'quarter' ? 15 : m[1] === 'half' ? 30 : parseInt(m[1], 10);
      h = parseInt(m[3], 10); ap = m[4] || null;
      if (/past|after/.test(m[2])) mi = off; else { mi = 60 - off; h = h - 1; if (h < 0) h = 23; if (h === 0 && !ap) h = 12; }
    } else if ((m = s.match(/\b(\d{1,2})\s+(\d{2})\s*(am|pm|in the morning|in the evening|at night|tonight|in the afternoon)?\b/)) && parseInt(m[2], 10) < 60) {
      h = parseInt(m[1], 10); mi = parseInt(m[2], 10); ap = m[3] || null;
    } else if ((m = s.match(/\b(\d{3,4})\s*(am|pm|in the morning|in the evening|at night|tonight|in the afternoon)\b/))) {
      var v = m[1]; h = parseInt(v.slice(0, v.length - 2), 10); mi = parseInt(v.slice(-2), 10); ap = m[2];
    } else if ((m = s.match(/\b(\d{1,2})\s*(?:o'?clock\s*)?(am|pm|in the morning|in the evening|at night|tonight|in the afternoon)?\b/))) {
      h = parseInt(m[1], 10); ap = m[2] || null;
      if (!ap && /o'?clock/.test(s.slice(m.index))) ap = null;
    }
    if (h === null || h > 23 || mi > 59) return null;
    if (ap) {
      var pm = /pm|evening|night|afternoon/.test(ap);
      if (h > 12) return { hour: h, minute: mi };
      if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0;
    } else if (h <= 12 && preferAm) {
      if (h === 12) h = 0;
    } else if (h <= 12) {
      // choose the next upcoming occurrence
      var cand = [h % 12, (h % 12) + 12], best = null, nowMin = now.getHours() * 60 + now.getMinutes();
      for (var i = 0; i < 2; i++) { var d = (cand[i] * 60 + mi - nowMin + 1440) % 1440; if (d === 0) d = 1440; if (best === null || d < best.d) best = { d: d, h: cand[i] }; }
      h = best.h;
    }
    return { hour: h, minute: mi };
  }

  function parseLevel(s) {
    // returns {pct} or {dir} for volume/brightness style values
    if (/\b(max|maximum|full|highest|all the way up|100 percent)\b/.test(s)) return { pct: 100 };
    if (/\b(min|minimum|lowest|zero|all the way down)\b/.test(s)) return { pct: 0 };
    if (/\bhalf(way)?\b/.test(s)) return { pct: 50 };
    var m = s.match(/(\d+(?:\.\d+)?)\s*(percent|out of 10|out of ten)?/);
    if (m) {
      var n = parseFloat(m[1]);
      if (m[2] === 'percent' || n > 10) return { pct: Math.max(0, Math.min(100, Math.round(n))) };
      return { pct: Math.round(n * 10) };
    }
    if (/\b(up|louder|higher|raise|increase|brighter|more)\b/.test(s)) return { dir: 1 };
    if (/\b(down|quieter|softer|lower|decrease|reduce|dimmer|dim|less)\b/.test(s)) return { dir: -1 };
    return null;
  }

  function onOff(s) {
    if (/\b(on|enable|enabled|activate|start|open)\b/.test(s)) return true;
    if (/\b(off|disable|disabled|deactivate|stop|kill)\b/.test(s)) return false;
    return null;
  }

  function strip(s, re) { return s.replace(re, '').replace(/\s+/g, ' ').trim(); }
  function cleanTail(s) { return s.replace(/^(the|a|an|my)\s+/, '').replace(/\s+(app|application|please|for me|now)$/g, '').replace(/\s+(app|application|please|for me|now)$/g, '').trim(); }

  // ---- main parser ----
  // 1.8: app background ("change background", "use the space background", "use a photo as my background")
  function bgCmd(s) {
    if (!/\b(?:background|backgrounds|wallpaper|backdrop)\b/.test(s)) return null;
    if (/\b(?:listen|listening|noise|noises|music|sound|sounds|app|apps|data|refresh|location|process|processes|running|check|task|tasks|voices?|chatter|people|talking)\b/.test(s)) return null;
    var BGN = { space: 'space', 'deep space': 'space', starry: 'space', stars: 'space', starfield: 'space', galaxy: 'space', circuit: 'circuit', 'circuit board': 'circuit', pcb: 'circuit', synthwave: 'synthwave', 'neon grid': 'synthwave', neon: 'synthwave', 'retro grid': 'synthwave', retrowave: 'synthwave', outrun: 'synthwave',
      aurora: 'aurora', 'northern lights': 'aurora', carbon: 'carbon', 'carbon fiber': 'carbon', 'carbon fibre': 'carbon', ocean: 'ocean', sea: 'ocean', underwater: 'ocean', water: 'ocean', midnight: 'midnight', sunset: 'sunset', lagoon: 'lagoon', teal: 'lagoon', mint: 'mint', green: 'mint', ember: 'ember', fire: 'ember', sky: 'sky', pastel: 'sky',
      solid: 'solid', plain: 'solid', normal: 'solid', default: 'solid', simple: 'solid' };
    if (/^(?:show|open)(?: me)? (?:the |your |my )?(?:background|wallpaper)s?(?: options| settings| picker| choices)?$|^(?:background|wallpaper) (?:options|settings)$|^what backgrounds (?:do you have|are there|can i (?:use|pick))$/.test(s)) return { op: 'open' };
    if (/\b(?:photo|picture|pic|image|gallery|my own)\b/.test(s)) return { op: 'photo' };
    if (/\b(?:remove|clear|reset|no|turn off|get rid of)\b.*\b(?:background|wallpaper)\b/.test(s) && !/\banimation\b/.test(s)) return { op: 'set', id: 'solid' };
    if (/\b(?:stop|pause|freeze|turn off|disable)\b.*\banimat|\bstill background\b|\bbackground still\b|\bdon'?t animate\b|\b(?:stop|pause|freeze)\b.*\b(?:moving|motion)\b/.test(s)) return { op: 'still' };
    if (/\b(?:animate|start|turn on|enable)\b.*\b(?:background|animation)\b|\banimated background\b/.test(s) && !/\b(?:stop|off)\b/.test(s)) return { op: 'move' };
    var keys = Object.keys(BGN).sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < keys.length; i++) if (new RegExp('\\b' + keys[i] + '\\b').test(s)) return { op: 'set', id: BGN[keys[i]] };
    if (/\b(?:change|switch|next|another|different|new|cycle|swap|other)\b/.test(s)) return { op: 'next' };
    return null;
  }
  // 1.9: custom voice names the app registers (setCustomVoices) so "switch to Captain" finds the user's own voice.
  var CVN = [];
  function normName(n) { return String(n || '').toLowerCase().replace(/[^a-z0-9\u00c0-\u024f ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function setCustomVoices(names) { CVN = (names || []).map(function (n) { return { name: n, n: normName(n) }; }).filter(function (x) { return x.n; }); }
  function lev(a, b) { var d = [], i, j; for (i = 0; i <= a.length; i++) d[i] = [i]; for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
  /** Best registered custom voice for a spoken name: exact, then without "voice"/"the", then close spelling (speech-to-text slips). */
  function matchVoiceName(spoken, list) {
    var L = list ? list.map(function (n) { return { name: n, n: normName(n) }; }) : CVN, w = normName(spoken).replace(/^(?:my|the|a) /, '').replace(/ voice$/, '').trim();
    if (!w) return '';
    var i; for (i = 0; i < L.length; i++) if (L[i].n === w) return L[i].name;
    for (i = 0; i < L.length; i++) if (L[i].n.replace(/ voice$/, '') === w) return L[i].name;
    var best = '', bd = 99; for (i = 0; i < L.length; i++) { var d = lev(L[i].n, w), lim = L[i].n.length >= 8 ? 2 : L[i].n.length >= 4 ? 1 : 0; if (d <= lim && d < bd) { bd = d; best = L[i].name; } }
    return best;
  }
  // 1.9 self-awareness: questions about Wonder Assistant itself (answered from its own state, never "I'm alive")
  function selfCmd(s) {
    var t = String(s).toLowerCase().replace(/[’`]/g, "'").replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(hey |ok |okay )?(pilot|phonepilot|phone pilot|wonder assistant|wonder)\s+/, '');
    var m;
    // 2.0: why Wonder Assistant came on screen / answering without switching apps
    if (/^(why|how come) (did|do|does|have|are|were) (you|phonepilot|phone pilot|wonder assistant|wonder|the app|this app|pilot) (just |always |keep |keeps )?(open(ed|ing)?|pop(ped|ping)? up|come up|came up|show(ed|ing|n)? up|switch(ed|ing)?( apps| to (you|yourself|the app))?|take (me )?over|took (me )?over|jump(ed|ing)? (in|up)|appear(ed)?|launch(ed)?|start(ed)?|on (the |my )?screen|open)( (by yourself|on (your|its) own|again|just now|on me|over my app))?$|^why (are|were) you (open|on (the |my )?screen|showing)( now| just now)?$|^why did (you|it|phonepilot) (open|switch|change)( to)? (the |your )?app$/.test(t)) return { op: 'whyopen' };
    if ((m = t.match(/^(?:turn |switch )?(on|off) (?:answer(?:ing)? in (?:the )?background|background answers)$|^(?:turn |switch )?(?:answer(?:ing)? in (?:the )?background|background answers) (on|off)$|^(answer|talk|speak|reply) (?:in (?:the )?background|without (?:opening|switching|changing to) (?:the )?app|(?:right )?here|over (?:my|the) app)$|^(stop|don't|do not) (?:answer(?:ing)? in (?:the )?background|switch(?:ing)? apps)$/))) {
      var on = m[1] || m[2] ? (m[1] || m[2]) === 'on' : m[3] ? true : m[4] ? /switch/.test(t) : true;
      return { op: 'answerbg', on: on };
    }
    // 1.9: music while I listen
    if (/^(why|how come) (did|does|is|was|has) (my |the )?(music|song|spotify|podcast|audio|playback)( keep)? (stop|stopped|pause|paused|pausing|stopping|get(ting)? paused|so quiet|quiet|cut out|cutting out)( again| just now| every time)?$|^(did|do) you (just )?(pause|stop|mute|interrupt) (my |the )?(music|song|spotify|podcast|audio)( again)?$|^who (paused|stopped|interrupted) (my |the )?(music|song|spotify|podcast)$|^what (paused|stopped) (my |the )?(music|song|spotify|podcast)$/.test(t)) return { op: 'music' };
    if ((m = t.match(/^(?:please )?(keep|leave|lower|duck|turn down|pause|stop|don't pause|do not pause|never pause|stop pausing) (?:my |the )?(?:music|songs?|audio|spotify)(?: playing| down)?(?: (?:while|when) (?:you(?:'re| are)? listen(?:ing)?|you hear (?:me|something)|i (?:talk|speak) to you|i give (?:you )?(?:a )?commands?)| every time (?:you hear (?:something|me|anything)|i talk to you))$/))) {
      var mm = /^(keep|leave)$/.test(m[1]) ? 'keep' : /^(lower|duck|turn down|don't pause|do not pause|never pause|stop pausing)$/.test(m[1]) ? 'duck' : 'pause';
      if (mm === 'pause' && !/while|when|every time/.test(t)) return null;
      return { op: 'musicmode', mode: mm };
    }
    if (/^(are you|r u) (self[- ]?aware|alive|conscious|sentient|aware|real|a (real )?person|human|a robot|an ai|ai|living|thinking)( or (not|something|what))?$|^do you (have|feel) (feelings|emotions|a mind|consciousness|a soul|anything)$|^do you (really )?(think|feel|dream|exist|know (that )?you exist)$|^(think|feel)$|^are you (actually|really) (self[- ]?aware|alive|conscious|thinking)$|^what are you( exactly| really)?$|^who are you$|^tell me about yourself$|^introduce yourself$|^describe yourself$/.test(t)) return { op: 'aware' };
    if (/^(what|which) (things |stuff )?(can|could) you do( for me)?$|^what are (you able|your (features|abilities|skills|capabilities))( to do)?$|^what do you do$|^what are you capable of$|^what features do you have$/.test(t)) return { op: 'capabilities' };
    if (/^(how are you|how're you|how are you doing|how are you feeling|how do you feel|how('s| is) it going|are you (ok|okay|alright|working|healthy|feeling ok)|(give me |show me )?(a |your )?status( report| update| check)?|(run |do )?(a )?(self[- ]?(check|test|diagnosis|diagnostic)|diagnostics?|system check|health check)( on yourself| now)?|check (yourself|your health|on yourself)|how('s| is) your health|system status)$/.test(t)) return { op: 'status' };
    if (/^(what|which) version (are you|is this|of (?:phonepilot|wonder assistant)( is this| are you)?|am i (on|running)|are you (on|running))( running| on)?$|^what('s| is) your version( number)?$|^(your |app )?version( number)?$|^what version$/.test(t)) return { op: 'version' };
    if (/^(what|which) voice (are you using|are you speaking (in|with)|is this|do you (use|have)|am i hearing)( now| right now)?$|^what('s| is) your (current )?voice( called)?$/.test(t)) return { op: 'voice' };
    if (/^what (have you|did you|do you) (learn(ed|t)?|picked up)( so far| from me| lately| recently)?$|^what('s| is) (your )?learn(ed|ing)( so far)?$|^how much have you learn(ed|t)$/.test(t)) return { op: 'learned' };
    if (/^((why )?(didn't|did not|doesn't|does not|won't|wouldn't) (that|it|this) work|what went wrong|why did (that|it|this) (fail|not work)|what (happened|was the problem|was wrong)( there| just now)?|why did that fail|what('s| is) wrong( with you)?|why can't you( do that)?|what was that error|explain (that|the|your) (error|failure|mistake))$/.test(t)) return { op: 'why' };
    if (/^what are you (doing|up to|working on)( right now| now| at the moment)?$|^are you (busy|listening|doing anything)( right now| now)?$|^what('s| is) running( now)?$/.test(t)) return { op: 'doing' };
    if (/^(what('s| is) (missing|not (working|set up)|broken|turned off)( on (you|your end|this phone))?|what (do you need|permissions? (are|is) missing|permissions do you need|are you missing)( from me)?|(is|are) (anything|any permissions?) missing( for you)?|what should i (fix|turn on|set up)( for you)?)$/.test(t)) return { op: 'missing' };
    if (/^how (accurate|reliable|good) (are you|have you been)|^how (often|many times) (do|did) you (get (it|things|me) wrong|make mistakes|mishear( me)?)|^what (mistakes|errors) (have you made|did you make)|^(your|show me your|show your) (mistakes|accuracy)|^are you getting better|^how (well|good) (do you understand me|are you understanding me)/.test(t)) return { op: 'accuracy' };
    if (/^(open |show( me)?( the)? )?(about me|about you|about yourself|your about (page|screen)|self[- ]?awareness( screen| page)?|your (self|status) (screen|page))$|^(open|show)( me)? (your|the) (self[- ]?awareness|about) (screen|page|card)$/.test(t)) return { op: 'about' };
    if ((m = t.match(/^(mute|silence|stop|turn off|disable|pause) (your |the )?(self[- ]?(check|monitor(ing)?)|health|status|problem|proactive)? ?(notices|alerts|warnings|check[- ]?ins|notifications|reports)( about yourself)?$/))) return { op: 'notices', on: false };
    if ((m = t.match(/^(unmute|resume|turn on|enable|start) (your |the )?(self[- ]?(check|monitor(ing)?)|health|status|problem|proactive)? ?(notices|alerts|warnings|check[- ]?ins|notifications|reports)( about yourself)?$/))) return { op: 'notices', on: true };
    if ((m = t.match(/^(?:talk|speak) (?:about yourself )?(?:more )?(plainly|plain|normally|friendly|friendlier|like a robot|robotic(?:ally)?)$|^be (?:more )?(plain|friendly|friendlier|robotic|like a robot)$|^(?:set |change )?(?:your )?(?:personality|self[- ]?talk|style) (?:to )?(plain|friendly|robot|robotic)$/))) {
      var w = (m[1] || m[2] || m[3]); return { op: 'style', style: /robot/.test(w) ? 'robot' : /friend/.test(w) ? 'friendly' : 'plain' };
    }
    return null;
  }
  function cvCmd(s) {
    var m;
    if (/^(?:clone|copy) my (?:own )?voice$|^(?:make|create|build) (?:a |an )?(?:voice|copy|clone) (?:from|of|out of) my (?:own )?voice$|^(?:sound|talk|speak) like me$|^use my (?:real |own )voice$/.test(s)) return { op: 'clone' };
    if ((m = s.match(/^(?:use|switch to|change to|try|pick|choose|load|select|talk with|speak with|talk in|speak in|go to) (?:my|the) (?:custom |saved )?voice (?:called |named )?(.+)$/))) return { op: 'custom', name: m[1], want: true };
    if ((m = s.match(/^(?:use|switch to|change to|try|pick|choose|select|talk with|speak with|talk like|sound like|be|go to|change (?:your|the) voice to|switch (?:your|the) voice to) (?:my |the )?(.+?)(?: voice)?$/))) { var hit = matchVoiceName(m[1]); if (hit) return { op: 'custom', name: hit }; }
    // 2.2: custom voice from a video / audio clip
    if (/^(?:make|create|build|clone|copy|get|extract|take) (?:me )?(?:a |my |the |an )?(?:new )?(?:custom )?voice (?:from|out of|using|based on|off) (?:my |a |an |this |that |the )?(?:own )?(?:video|clip|recording|audio|mp4|m4a|mp3|wav|voice memo|voice note|movie|file|sound file|audio file|video file)s?(?: file)?$|^(?:use|turn) (?:my |a |an |this |that |the )?(?:video|mp4|clip|recording|audio file|voice memo) (?:for|as|into) (?:a |my |the )?(?:custom |new )?voice$|^(?:extract|get|pull) (?:the )?voice (?:from|out of) (?:my |a |an |this |the )?(?:video|mp4|clip|recording|movie)s?$|^voice from (?:a |my )?(?:video|clip|mp4)$/.test(s)) return { op: 'clip' };
    if (/^(?:play|say) (?:my |the )?(?:greeting|voice clip|clip|voice sample|sample)(?: (?:from|of) my (?:voice|video))?$/.test(s)) return { op: 'clip_play' };
    if (/^(?:make|create|build|add|design|start) (?:me )?(?:a |an )?(?:new )?(?:custom )?voice$|^new (?:custom )?voice$|^(?:make|create) (?:my own|a custom|a new) voice$/.test(s)) return { op: 'cv_new' };
    if (/^(?:list|show|show me|what are|tell me) (?:me )?(?:all )?(?:of )?my (?:custom |saved )?voices$|^what (?:custom |saved )?voices (?:have i|did i) (?:made|make|got|saved|save)$|^my voices$/.test(s)) return { op: 'cv_list' };
    if (/^(?:get|download|add|install|show|find|browse) (?:me )?(?:more |new |better |some |extra )*(?:neural |natural |offline |realistic |ai |human |downloadable )?voices$|^(?:get|download|add|install|show|find|browse) (?:me )?(?:an? )?(?:neural|natural|offline|realistic|ai|human) voice$|^neural voices?$/.test(s)) return { op: 'neural_open' };
    if (/^(?:export|back ?up|save|share) (?:all )?(?:of )?my (?:custom )?voices(?: to a file)?$/.test(s)) return { op: 'cv_export' };
    if (/^(?:import|load|restore) (?:a )?(?:custom )?voices?(?: file| from a file)?$/.test(s)) return { op: 'cv_import' };
    return null;
  }
  function voiceCmd(s) {
    var VS = '(?:your |a |an |the |my |that )?', m;
    var P = { robot: 'robot', robotic: 'robot', 'robot-like': 'robot', computer: 'retro', retro: 'retro', '8-bit': 'retro', '8 bit': 'retro', 'retro computer': 'retro', calm: 'calm', relaxed: 'calm', energetic: 'energetic', excited: 'energetic', upbeat: 'energetic', deep: 'deep', deeper: 'deep', natural: 'natural', normal: 'natural', default: 'natural', regular: 'natural', whisper: 'whisper', whispering: 'whisper', soft: 'whisper', quiet: 'whisper', 'whisper-soft': 'whisper' };
    var G = { female: 'F', woman: 'F', "woman's": 'F', girl: 'F', lady: 'F', male: 'M', man: 'M', "man's": 'M', guy: 'M', boy: 'M' };
    var A = { british: 'UK', english: 'UK', uk: 'UK', american: 'US', us: 'US', australian: 'Australia', aussie: 'Australia', indian: 'India', canadian: 'Canada', irish: 'Ireland' };
    if (/^(?:change|switch|pick|choose) (?:your|the|my) voice$|^(?:show|open)(?: me)? (?:your |the )?voice(?:s| options| settings| picker)$|^voice (?:options|settings)$|^what voices (?:do you have|can you do|are there)$/.test(s)) return { op: 'open' };
    if (/^(?:next|another|a different|different|other) voice$|^(?:try|use|give me) (?:another|a different|the next) voice$|^change (?:your|the) voice again$/.test(s)) return { op: 'next' };
    if (/^(?:next|another|a different) (?:installed |phone )?(?:voice from (?:my|the) phone|installed voice)$/.test(s)) return { op: 'next_installed' };
    if (/^(?:reset|restore) (?:your |the )?voice$|^(?:go back to|use) (?:your )?(?:normal|regular|default|original) voice$|^(?:talk|speak) normal(?:ly)? again$/.test(s)) return { op: 'reset' };
    if (/^(?:talk|speak|sound) like a robot$|^be a robot$|^robot (?:voice|mode)(?: on)?$/.test(s)) return { op: 'preset', preset: 'robot' };
    if ((m = s.match(new RegExp('^(?:use|switch to|change to|try|give me|set|pick|choose|go|turn on|change (?:your|the) voice to|switch (?:your|the) voice to|i want|let me hear|can i (?:get|have)) ' + VS + '(.+?)(?: voice| accent| sounding voice| one)?$')))) {
      var w = m[1].replace(/ (?:voice|accent)$/, '').trim();
      if (P[w]) return { op: 'preset', preset: P[w] };
      if (G[w]) return { op: 'gender', g: G[w] };
      var gm = w.match(/^(british|english|american|australian|aussie|indian|canadian|irish|uk|us) (female|woman|girl|lady|male|man|guy|boy)$/); if (gm) return { op: 'gender', g: G[gm[2]], region: A[gm[1]] };
      if (A[w] && /voice|accent/.test(s)) return { op: 'accent', region: A[w] };
    }
    if ((m = s.match(/^(?:talk|speak|sound)(?: a bit| a little| a lot)? (deeper|lower|higher|squeakier|faster|quicker|slower|more slowly|softer|quieter|more quietly|calmer|more calmly|like normal|normally|normal speed|at normal speed|robotic)(?: please)?$|^(?:be |sound )?(deeper|higher|faster|slower)(?: voice)?$/))) {
      var k = m[1] || m[2];
      if (/slower|slowly/.test(k)) return { op: 'rate', dir: -1 };
      if (/deeper|\blower/.test(k)) return { op: 'pitch', dir: -1 };
      if (/higher|squeakier/.test(k)) return { op: 'pitch', dir: 1 };
      if (/faster|quicker/.test(k)) return { op: 'rate', dir: 1 };
      if (/slower|slowly/.test(k)) return { op: 'rate', dir: -1 };
      if (/softer|quieter|quietly/.test(k)) return { op: 'preset', preset: 'whisper' };
      if (/calm/.test(k)) return { op: 'preset', preset: 'calm' };
      if (/robotic/.test(k)) return { op: 'preset', preset: 'robot' };
      return { op: 'normal_speed' };
    }
    if ((m = s.match(/^(robot|robotic|retro|computer|calm|energetic|deep|natural|normal|whisper|soft|female|male) voice$/))) return P[m[1]] ? { op: 'preset', preset: P[m[1]] } : { op: 'gender', g: G[m[1]] };
    if (/^(?:show|bring back|turn on) (?:your|the|my|the robot) face$|^face on$/.test(s)) return { op: 'face_on' };
    if (/^(?:hide|turn off|remove) (?:your|the|my|the robot) face$|^face off$/.test(s)) return { op: 'face_off' };
    if (/^(?:change|switch|next|another|new) (?:your |the )?face$|^(?:use|try|give me) (?:a |another |a different )?(?:face|face style)$/.test(s)) return { op: 'face_next' };
    return null;
  }
  function parse(text, now) {
    var w = extractWake(text);
    var raw = w.rest;
    raw = raw.replace(/^(please|can you|could you|would you|will you|i want to|i want you to|i'd like to|i need to|let's|lets)\s+/, '')
             .replace(/^(please)\s+/, '').replace(/\s+please$/, '');
    var s = wordsToDigits(raw);
    var r = function (intent, o) { o = o || {}; o.intent = intent; o.text = raw; return o; };
    var m;
    if (!s) return r('empty');
    // 1.8: voice + face commands
    var sc = selfCmd(s); if (sc) return r('self', sc);   // 1.9 self-awareness
    var cr = cvCmd(s); if (cr) return r('voice', cr);   // 1.9: custom / neural voices
    var vr = voiceCmd(s); if (vr) return r('voice', vr);
    var br = bgCmd(s); if (br) return r('bg', br);
    // "in <well-known app> <do something>" is a job for the screen agent, before topic rules (battery, wifi…) grab words in the goal
    if ((m = raw.match(/^(?:in|inside|using|with|on) (?:the )?(settings|clock|files|contacts|chrome|camera|calendar|messages|gmail|maps|google maps|photos|phone|calculator|play store|youtube music|youtube|spotify|whatsapp|telegram|netflix)(?: app)?,? (.+)$/)) && !/^(on|off)$/.test(m[2])) {
      var ac0 = agentCands(m[1] + ' ' + m[2], ' '); if (ac0.length) return r('agent', { cands: ac0 });
    }

    // night / bedtime mode (Autopilot night hours now)
    if (/^((turn|switch) (on|off) )?(the )?(night|bedtime|sleep) ?(mode|time)( (on|off|now))?$|^(start|end|stop|begin|exit|enable|disable) (the )?(night|bedtime|sleep) ?mode$|^(it'?s )?bedtime$/.test(s)) {
      return r('night_mode', { on: !/\b(off|end|stop|exit|disable)\b/.test(s) });
    }
    // hands-free / conversation mode
    s = s.replace(/\bhands ?free\b/g, 'hands-free');
    if (/^(show|bring back|open|turn on|enable|start)( the| my)? (floating )?(bubble|overlay|floating button|floating mic)( on)?$|^(floating )?bubble on$/.test(s)) return r('bubble', { on: true });
    if (/^(hide|remove|close|turn off|disable|get rid of|dismiss)( the| my)? (floating )?(bubble|overlay|floating button|floating mic)( off)?$|^(floating )?bubble off$/.test(s)) return r('bubble', { on: false });
    if (/^(is |check )?(voice )?navigation( service)? (on|working|enabled|status)\??$|^(navigation|accessibility) (status|health)$|^is (the )?accessibility( service)? on\??$/.test(s)) return r('nav_status', {});
    if (/^(fix|repair|restore|turn on|enable|re-?enable|switch on)( the| my)? (voice )?navigation( service)?$|^(fix|turn on|enable)( the)? accessibility( service)?$|^(voice )?navigation on$|^keep (voice )?navigation on$/.test(s)) return r('nav_fix', {});
    // 1.6: "that wasn't for you" — background speech was picked up by mistake; be pickier about it
    if (/^(that|this|it) (was ?n'?t|was not|wasnt|is ?n'?t|is not) (for|meant for|to|directed at) (you|pilot|phone ?pilot)\b|^(i was ?n'?t|i wasnt|i was not|i'?m not|im not|i am not) (talking|speaking) to you\b|^stop listening to (that|this|them|him|her|the (radio|tv|music|song|podcast|car))\b|^(not you|not for you|ignore that|ignore them|you misheard( me)?|nobody was talking to you|wrong person)\b/.test(s)) return r('not_for_me');
    if (/^(stop listening|stop hands-free|hands-free off|(turn|switch) off hands-free( mode)?|(turn|switch) hands-free( mode)? off|disable hands-free|exit hands-free( mode)?|end (the )?conversation( mode)?|conversation mode off|that'?s all( for now)?|go to sleep|you can stop listening|stop always listening)$/.test(s)) return r('handsfree', { on: false });
    if (/^(stay listening|keep listening|keep on listening|hands-free( mode)?( on)?|(turn|switch) on hands-free( mode)?|(turn|switch) hands-free( mode)? on|enable hands-free( mode)?|start hands-free( mode)?|always listen(ing)?( mode)?( on)?|start listening( again)?|resume listening|listen to me|listen (all the time|continuously|constantly)|start (a )?conversation( mode)?|conversation mode( on)?|(don't|dont|do not) stop listening|(don't|dont|do not|stop) mak(e|ing) me say (the |a )?(wake|activation|trigger) (word|phrase))$/.test(s)) return r('handsfree', { on: true });
    if (/^(cancel|never ?mind|forget it|stop talking|be quiet|shut up|quiet)$/.test(s) || s === 'stop') return r('cancel');
    if (/^(help|help me|what can you do|what can i say|commands|show commands|list commands|what are the commands|show help)$/.test(s) || /^what (else )?can you do\b/.test(s)) return r('help');

    // ---- 1.5: "watch me" (learn by demonstration), screen agent, media extras ----
    if ((m = raw.match(/^(?:open|launch|go to|start|switch to)\s+(?:up\s+)?(?:the\s+)?(.+?)\s+(?:app\s+)?(?:and|then|and then)\s+(.+)$/)) && parse(m[2], now).intent === 'screen') return r('agent', { cands: [{ app: cleanTail(m[1]), goal: m[2] }] });
    if (/^(watch me|watch (what i do|and learn|how i do (it|this|that))|learn (this|it|that)? ?by watching( me)?|record (a |my )?(macro|steps|demo|demonstration)|let me show you( how)?|i'?ll show you( how)?)$/.test(s)) return r('watch', { on: true });
    if (/^(stop|done|finish|end) (watching|recording)( me)?$|^(i'?m |i am )?(done|finished) (showing( you)?|recording)$|^that'?s (it|how)( you do it)?$/.test(s)) return r('watch', { on: false });
    if (/^(stop|cancel|abort|quit) (the )?(task|agent|that task|working|what you'?re doing|doing that)$|^stop working$/.test(s)) return r('agent_stop');
    if (/^(?:read|what'?s on|what is on|describe|tell me what'?s on|what do you see on) (?:the |my |this )?screen$|^what do you see$|^read (?:this|it) (?:to me|out)$/.test(s)) return r('screen', { do: 'read' });
    if ((m = raw.match(/^(?:(?:tap|click|press|select|choose|pick|open|play|hit) (?:on )?)?the (first|second|third|fourth|fifth|last|top|1st|2nd|3rd|4th|5th) (?:one|result|item|option|video|song|link|entry|match|thing|chat|message|email|contact|app)$|^(?:tap|click|press|select|choose|pick) (?:on )?(?:the )?(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)(?: one)?$|^(?:tap|click|press|select|choose|pick|open|play) (?:result|item|number) (\d)$/))) {
      var ow = m[1] || m[2] || m[3], ON = { first: 1, top: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, last: -1 };
      return r('screen', { do: 'nth', nth: ON[ow] || parseInt(ow, 10) || 1 });
    }
    // what's playing / who sings this
    if (/^(what('s| is) (this|that) (song|track|tune)|what song is (this|that|playing|on)|what('s| is) playing( now| right now)?|what am i listening to|(what'?s |what is )?(the )?name of (this|that|the) song|which song is (this|that)|what('s| is) the song( called)?|now playing|song name)$/.test(s)) return r('now_playing', { ask: 'song' });
    if (/^(who (sings|sang|is singing|performs|made|wrote) (this|that|it)( song| track)?|who('s| is) (this|the|that) (artist|singer|band)|who is this|what artist is this|who('s| is) singing)$/.test(s)) return r('now_playing', { ask: 'artist' });
    if (/^(play )?(more|something|songs|music|stuff|tracks) (like|similar to) (this|that|it|this song|that song|this one)$|^play similar( songs| music| stuff)?$|^more like this( please)?$|^(play )?(more|other) songs by (this|that|the same) (artist|singer|band)$|^more from (this|that) (artist|band)$/.test(s)) return r('play_similar', { byArtist: /\b(artist|singer|band)\b/.test(s) });
    if ((m = s.match(/^(?:(turn|switch) (on|off) )?shuffle(?: mode)?(?: (on|off))?$|^shuffle (?:the |my |this )?(?:music|songs|playlist|this|it|tracks)$|^(?:(turn|switch) )?shuffle (on|off)$|^(un)?shuffle$/))) return r('media', { cmd: 'shuffle', on: !/\b(off)\b|^unshuffle/.test(s) });
    if (/^(?:(turn|switch) (on|off) )?(repeat|loop)(?: mode)?(?: (on|off))?$|^(repeat|loop) (this|the|that) (song|track|one)$|^(repeat|loop) (it|this|one|this one)$|^(stop|no) (repeating|looping)$|^(repeat|loop) (all|everything|the playlist)$/.test(s)) return r('media', { cmd: 'repeat', on: !/\b(off|stop|no)\b/.test(s), one: /\b(song|track|one|it|this)\b/.test(s) && !/\b(all|playlist|everything)\b/.test(s) });
    if (/^(like|save|heart|love|favorite|favourite) (this|this song|the song|that song|this track|the track|it)( to (my )?(library|liked songs|favorites|favourites))?$|^add (this|this song|it|the song) to (my )?(liked songs|library|favorites|favourites)$|^i (like|love) this song$/.test(s)) return r('media', { cmd: 'like' });
    if ((m = s.match(/^(skip|fast forward|go forward|jump ahead|jump forward|forward|skip ahead|rewind|go back|jump back|skip back|back up)(?: by)? (\d+) (seconds?|secs?|minutes?|mins?)$/))) {
      var sk = parseInt(m[2], 10) * (/^m/.test(m[3]) ? 60 : 1); return r('media', { cmd: 'seek', rel: /rewind|back/.test(m[1]) ? -sk : sk });
    }
    if (/^(restart|start over|replay)( (the|this) (song|track))?$|^play (it|this|the song|this song) (from|again from) the (start|beginning)$|^(start|play) (the|this) song (over|again)$/.test(s)) return r('media', { cmd: 'restart' });
    // settings pages (before notifications / wifi rules catch the words)
    if ((m = s.match(/^(?:open |show |go to |take me to )?(?:the |my )?(apps?|application|notifications?|location|security|privacy|accessibility|date and time|date|time|language|languages|keyboard|developer|developer options|about phone|data usage|network|vpn|accounts?|wallpaper|dark mode|display|sound|battery|storage|wifi|bluetooth|nfc|cast|default apps|lock screen|passwords?|backup|update|system update|system) settings$/))) return r('settings_page', { page: m[1] });
    if (/^(open |show )?(developer options|about (this |my )?phone)$/.test(s)) return r('settings_page', { page: /developer/.test(s) ? 'developer' : 'about phone' });

    // Autopilot
    s = s.replace(/\bauto[ -]pilot\b/g, 'autopilot');
    if (/\bautopilot\b/.test(s)) {
      if (/\b(what (did|has|have) (the )?autopilot (do|done|been doing|changed)|autopilot('s)? (log|history|activity|actions)|what (has )?autopilot (did|done)|what (did|has) autopilot (changed|been up to))\b/.test(s)) return r('autopilot_log');
      if (/\b(is (the )?autopilot (on|off|running|enabled|working)|autopilot status|status of (the )?autopilot|how('s| is) (the )?autopilot)\b/.test(s)) return r('autopilot_status');
      if ((m = s.match(/\b(pause|snooze|hold) (the )?autopilot\b(.*)$/))) { var ps = parseDuration(m[3] || ''); return r('autopilot_pause', { minutes: ps ? Math.max(1, Math.round(ps / 60)) : 60 }); }
      if (/\b(resume|unpause|continue|restart) (the )?autopilot\b/.test(s)) return r('autopilot_pause', { minutes: 0 });
      if (/\b((turn|switch) on (the )?autopilot|(turn|switch) (the )?autopilot (back )?on|autopilot (back )?on|(enable|start|activate) (the )?autopilot)\b/.test(s)) return r('autopilot', { on: true });
      if (/\b((turn|switch) off (the )?autopilot|(turn|switch) (the )?autopilot off|autopilot off|(disable|stop|deactivate|kill) (the )?autopilot)\b/.test(s)) return r('autopilot', { on: false });
      if (/^(how|why|what|when|which|does|do|did|can|will|would|should|is|are|tell me)\b/.test(s)) return r('autopilot_ask', { question: raw });
    }

    if (/\b(check (for )?(app |phonepilot |wonder assistant )?updates?|update (the |this |your )?(app|phonepilot|wonder assistant|yourself)|update (phonepilot|wonder assistant)|is there (an |a new )?update|any (new )?updates|app update|software update|what version (is this|are you))\b/.test(s)) return r('check_updates');

    // screenshot before note/take
    if (/\b(take|grab|capture)?\s*(a\s+)?screenshot\b/.test(s)) return r('global', { action: 'screenshot' });

    // notes
    if ((m = raw.match(/^(?:take|make|add|create|write|save|jot down)\s+(?:a\s+|an?\s+)?note(?:\s+(?:that|saying|to say|of))?\s*:?\s*(.*)$/)) ||
        (m = raw.match(/^(?:note(?:\s+to self)?|memo|write down|jot down|remember that|remember to|remind me that)\s*:?\s+(.+)$/))) {
      var nt = m[1].trim();
      if (/^remember to/.test(raw)) nt = 'to ' + nt;
      return r('note', { note: nt });
    }
    if (/^(read|show|list|open|what are|what's in)( me)? (my |the )?notes\b|^my notes$/.test(s)) return r('read_notes');
    if (/^(delete|remove|erase) (my |the )?last note\b/.test(s)) return r('delete_note');

    // notifications
    // 1.7: "any new messages", "read my last text" → read message notifications
    if (/^(?:(?:do i have |are there |got )?any (?:new |unread )?(?:messages|texts)|(?:read|check|show)(?: me)? (?:my )?(?:last|latest|new|unread|recent)? ?(?:messages?|texts?|sms)|what(?:'s| is| was) (?:my |the )?(?:last|latest) (?:message|text)|who (?:texted|messaged) me)$/.test(s)) return r('read_notifications', { filter: 'messages' });
    if (/\b(read|tell me|what are|check|any|show|do i have any)\b.*\bnotifications?\b/.test(s) && !/\b(open|pull down|expand)\b.*\b(shade|panel|bar)\b/.test(s) && !/^(open|pull down|show) (the )?notification (shade|panel|bar)/.test(s)) {
      if (/^(open|pull down|expand)\b/.test(s)) return r('global', { action: 'notifications' });
      return r('read_notifications');
    }

    // global navigation (accessibility)
    if (/^(go |take me |back to )?(the )?home( screen)?$|^go home\b|^home screen$/.test(s)) return r('global', { action: 'home' });
    if (/^(go )?back$|^go back\b(?!.*\bsong\b)|^press back$/.test(s)) return r('global', { action: 'back' });
    if (/\b(recent apps|recents|app switcher|overview|multitask|recent screens)\b/.test(s)) return r('global', { action: 'recents' });
    if (/\b(open|pull down|show|expand)\b.*\bnotification (shade|panel|bar|drawer)\b|^(open|pull down|show) notifications$/.test(s)) return r('global', { action: 'notifications' });
    if (/\bquick settings\b/.test(s)) return r('global', { action: 'quick_settings' });
    if (/^(lock|turn off) (the |my )?(phone|screen|device)\b|^lock( screen)?$|^lock it$/.test(s)) return r('global', { action: 'lock' });
    if (/\bscroll (down|forward)\b|^page down$/.test(s)) return r('global', { action: 'scroll_down' });
    if (/\bscroll (up|back)\b|^page up$/.test(s)) return r('global', { action: 'scroll_up' });
    if (/\b(power menu|power options|power dialog)\b/.test(s)) return r('global', { action: 'power_dialog' });
    if (/\bsplit screen\b/.test(s)) return r('global', { action: 'split_screen' });
    // screen actions in whatever app is open (Voice navigation)
    if ((m = raw.match(/^(?:tap|click|press|hit|touch|tap on|click on)\s+(?:on\s+)?(?:the\s+)?(.+?)(?:\s+(?:button|tab|link|icon|option|menu|item))?$/)) && !/^(back|home)$/.test(m[1])) return r('screen', { do: 'tap', target: m[1].replace(/^["“]|["”]$/g, '') });
    if ((m = raw.match(/^(?:type|enter|input)\s+(.+?)(?:\s+(?:in|into)\s+(?:the\s+)?(.+?)(?:\s+(?:field|box|bar))?)?(\s+and\s+(?:press\s+|hit\s+)?(?:enter|search|go|submit|send))?$/))) return r('screen', { do: 'type', value: m[1].replace(/^["“]|["”]$/g, ''), field: m[2] || '', enter: !!m[3], risky: !!(m[3] && /send|submit/.test(m[3])) });
    if ((m = s.match(/^(?:turn|switch|toggle) (on|off) (?:the )?(.+?) (?:switch|toggle|option|setting|checkbox)$|^(?:turn|switch) (?:the )?(.+?) (?:switch|toggle|option|setting|checkbox) (on|off)$|^(check|uncheck|tick|untick) (?:the )?(.+?) (?:box|checkbox)$/))) {
      if (m[1]) return r('screen', { do: 'toggle', target: m[2], on: m[1] === 'on' });
      if (m[3]) return r('screen', { do: 'toggle', target: m[3], on: m[4] === 'on' });
      return r('screen', { do: 'toggle', target: m[6], on: /^(check|tick)$/.test(m[5]) });
    }
    if ((m = s.match(/^(?:scroll|swipe) (left|right)$/))) return r('screen', { do: 'scroll', dir: m[1] === 'left' ? 'left' : 'right' });

    // flashlight
    if (/\b(flashlight|torch|flash)\b/.test(s) && !/\b(flash ?card|flash sale)\b/.test(s)) {
      var fo = onOff(s); return r('flashlight', { on: fo === null ? 'toggle' : fo });
    }
    if (/^(lights? (on|off)|turn (on|off) (the |my )?lights?|turn (the |my )?lights? (on|off))$/.test(s)) return r('flashlight', { on: /on/.test(s) });

    // DND / ringer
    if (/\bdnd\b/.test(s)) { var d = onOff(s); return r('dnd', { on: d === null ? true : d }); }
    if (/\b(silent|silence|mute my phone|silence my phone)\b.*\b(mode|phone|ringer)?/.test(s) && !/\b(volume|music|media)\b/.test(s) && /\b(silent|silence)\b/.test(s)) {
      if (/\b(off|disable|turn off)\b/.test(s)) return r('ringer', { mode: 'normal' });
      return r('ringer', { mode: 'silent' });
    }
    if (/\bvibrat(e|ion)( mode| only)?\b/.test(s) && !/\b(turn off|disable)\b/.test(s)) return r('ringer', { mode: 'vibrate' });
    if (/\b(ring(er)? mode|normal mode|sound mode|sound on|ringer on|turn on (the )?(ringer|sound)|unsilence|general mode)\b/.test(s)) return r('ringer', { mode: 'normal' });

    // connectivity
    if (/\bwifi\b/.test(s) && !/\bpassword\b/.test(s)) {
      if (/\b(status|connected|signal|strength|what|which|am i)\b/.test(s)) return r('network');
      return r('wifi', { on: onOff(s) });
    }
    if (/\bbluetooth\b/.test(s)) return r('bluetooth', { on: onOff(s) });
    if (/\b(airplane|aeroplane|flight) mode\b/.test(s)) return r('panel', { name: 'airplane', on: onOff(s) });
    if (/\b(location|gps)\b/.test(s) && /\b(on|off|turn|enable|disable|settings|toggle)\b/.test(s)) return r('panel', { name: 'location', on: onOff(s) });
    if (/\b(hotspot|tethering)\b/.test(s)) return r('panel', { name: 'hotspot', on: onOff(s) });
    if (/\bnfc\b/.test(s)) return r('panel', { name: 'nfc', on: onOff(s) });
    if (/\b(mobile data|cellular data)\b/.test(s) && /\b(on|off|turn|enable|disable|settings)\b/.test(s)) return r('panel', { name: 'internet', on: onOff(s) });

    // rotation
    if (/\bautorotate\b/.test(s)) { var ar = onOff(s); return r('rotation', { locked: ar === null ? false : !ar }); }
    if (/\brotate lock\b|\block (the )?rotat(e|ion)\b|\brotation\b|\b(lock|unlock) (the )?(screen )?orientation\b|\bportrait (mode|lock)\b/.test(s)) {
      if (/\bunlock\b|\bunlocked\b|\boff\b/.test(s)) return r('rotation', { locked: false });
      return r('rotation', { locked: true });
    }

    // brightness
    if (/\b(brightness|brighter|dimmer|dim the|screen (light|bright)|auto ?brightness|adaptive brightness)\b/.test(s)) {
      if (/\b(auto|adaptive|automatic) ?brightness\b/.test(s)) { var ab = onOff(s); return r('brightness', { auto: ab === null ? true : ab }); }
      var bl = parseLevel(s.replace(/\bbrightness\b/, ''));
      if (/\bbrighter\b/.test(s)) bl = { dir: 1 }; if (/\b(dimmer|dim)\b/.test(s)) bl = { dir: -1 };
      return r('brightness', bl || { query: true });
    }

    // volume
    var volWord = /\b(volume|louder|quieter|softer|turn it (up|down)|turn (the )?(sound|music) (up|down)|unmute|mute)\b/;
    if (volWord.test(s)) {
      var stream = /\bring(tone|er)?\b/.test(s) ? 'ring' : /\balarms?\b/.test(s) ? 'alarm' : /\bnotifications?\b/.test(s) ? 'notification' : /\b(call|voice)\b/.test(s) ? 'call' : 'media';
      if (/\bunmute\b/.test(s)) return r('volume', { stream: stream, action: 'unmute' });
      if (/\bmute\b/.test(s)) return r('volume', { stream: stream, action: 'mute' });
      var vl = parseLevel(s.replace(/\bvolume\b/, '').replace(/\b(ring(tone|er)?|alarms?|notifications?|media|music)\b/g, ''));
      if (!vl) return r('volume', { stream: stream, action: 'query' });
      if (vl.dir) return r('volume', { stream: stream, action: vl.dir > 0 ? 'up' : 'down' });
      return r('volume', { stream: stream, action: 'set', pct: vl.pct });
    }

    // media
    if (/^(next|skip)( (song|track|one|this song))?$|^(play )?(the )?next (song|track)$|^skip (this )?(song|track)$/.test(s)) return r('media', { cmd: 'next' });
    if (/^(previous|last|go back a|back a|play (the )?previous|play (the )?last)( song| track)?$|^(previous|last) (song|track)$/.test(s)) return r('media', { cmd: 'previous' });
    if (/^(pause|stop)( the| my)?( music| song| playback| track| video| audio| it)?$/.test(s)) return r('media', { cmd: 'pause' });
    if (/^(play|resume|continue|unpause|start)( the| my)?( music| song| playback| track| video| audio| it)?$/.test(s)) return r('media', { cmd: 'play' });
    if (/^(play|resume) (spotify|youtube music|yt music)$/.test(s)) return r('play_query', { query: '', app: /spotify/.test(s) ? 'spotify' : 'ytmusic' });
    if ((m = raw.match(/^(?:play|put on|shuffle|listen to|i want to (?:hear|listen to)|queue up)\s+(.+)$/)) && !/^(a |the )?(game|video game)\b/.test(m[1])) { var mq = musicQuery(m[1], /^shuffle/.test(raw)); if (mq) return r('play_query', mq); }
    if ((m = raw.match(/^(?:watch|stream)\s+(.+?)\s+on\s+(netflix|youtube|prime video|amazon prime|disney plus|disney\+|hulu|max|hbo max)$/))) return r('watch_video', { query: m[1], app: m[2] });
    if ((m = raw.match(/^(?:search|look up|find)\s+(.+?)\s+on\s+(youtube|youtube music|netflix|spotify)$/)) || (m = raw.match(/^search\s+(youtube|youtube music|netflix|spotify)\s+for\s+(.+)$/))) { var sa = /^(youtube|youtube music|netflix|spotify)$/.test(m[1]) ? m[1] : m[2], sq = sa === m[1] ? m[2] : m[1]; return r(sa === 'spotify' ? 'play_query' : 'watch_video', sa === 'spotify' ? { query: sq, app: 'spotify', searchOnly: true } : { query: sq, app: sa, searchOnly: true }); }
    if ((m = raw.match(/^watch\s+(.+)$/)) && !/^(me|what i do|and learn|how)\b/.test(m[1])) return r('watch_video', { query: m[1].replace(/\s+on\s+youtube$/, ''), app: 'youtube' });

    // timers & alarms
    // 1.7: "remind me to X at 5pm" / "remind me at 5pm to X" → alarm labelled X; "remind me to X in 10 minutes" → timer labelled X
    if ((m = raw.match(/^remind me (?:to |about )(.+?) (?:at|by) (.+)$/)) || (m = raw.match(/^remind me (?:at|by) (.+?) (?:to|about) (.+)$/))) {
      var rTask = /^remind me (?:at|by)/.test(raw) ? m[2] : m[1], rWhen = /^remind me (?:at|by)/.test(raw) ? m[1] : m[2], rt = parseClock(rWhen, now);
      if (rt) return r('alarm', { hour: rt.hour, minute: rt.minute, label: rTask });
    }
    if ((m = raw.match(/^remind me (?:to |about )(.+?) in (.+)$/))) { var rds = parseDuration('in ' + m[2]) || parseDuration(m[2]); if (rds) return r('timer', { seconds: rds, label: m[1] }); }
    if (/\b(timer|countdown|count down)\b/.test(s) || /^remind me in\b/.test(s)) {
      if (/\b(cancel|stop|delete|show|list|how much time)\b/.test(s)) return r('show_alarms');
      var secs = parseDuration(s);
      var label = '';
      if ((m = raw.match(/\b(?:for|to|called|named|labeled)\s+((?:the\s+)?[a-z][a-z' ]*?)$/)) && !/\b(minute|second|hour|min|sec)s?\b/.test(m[1])) label = m[1].replace(/^the /, '');
      if ((m = raw.match(/^remind me in .+? (?:to|about) (.+)$/))) label = m[1];
      return r('timer', { seconds: secs, label: label });
    }
    if (/\b(alarms?|wake me( up)?|get me up)\b/.test(s)) {
      if (/\b(cancel|delete|remove|turn off|stop|show|list|my alarms)\b/.test(s)) return r('show_alarms');
      var lab = ''; if ((m = raw.match(/\b(?:called|named|labeled|for|to)\s+([a-z][a-z' ]+)$/)) && !/\b(am|pm|morning|evening|night|minutes?|hours?|o'?clock|noon|midnight|tomorrow|tonight)\b/.test(m[1])) lab = m[1];
      if (/\bin\s+\d|\bin (a|an|half)\b/.test(s)) {
        var ds = parseDuration(s.replace(/^.*?\bin\s+/, ''));
        if (ds) { var t = new Date((now || new Date()).getTime() + ds * 1000); return r('alarm', { hour: t.getHours(), minute: t.getMinutes(), label: lab, relative: ds }); }
      }
      var am = /\b(wake me|get me up)\b/.test(s) && !/\b(pm|evening|night|afternoon|tonight)\b/.test(s);
      var tm = parseClock(s.replace(/^.*?\b(at|for)\b/, '') || s, now, am);
      if (!tm) tm = parseClock(s, now, am);
      return r('alarm', tm ? { hour: tm.hour, minute: tm.minute, label: lab } : { hour: null, minute: null, label: lab });
    }

    // status queries
    if (/\b(phone|device|battery|my) (temperature|temp)\b|\b(temperature|temp) of (my |the )?(phone|battery)\b|^how (hot|warm) is (my |the )?(phone|battery)\b|\b(is )?(my |the )?phone (too |getting |running )?(hot|warm|overheating)\b/.test(s)) return r('battery', { ask: 'temp' });
    if (/\b(battery|charge|charging|power level)\b/.test(s) && !/\bsaver settings\b/.test(s)) return r('battery');
    if (/\b(storage|disk space|free space|space left|how much space|memory card)\b/.test(s)) return r('storage');
    if (/\b(ram|memory)\b/.test(s)) return r('memory');
    if ((m = s.match(/^how (?:long|much time) (?:have i|did i)? ?(?:spent |been )?(?:on |using |used |use )(.+?)(?: today)?$/)) || (m = s.match(/^(?:screen time|time spent|usage) (?:for|on|of) (.+?)(?: today)?$/))) { if (!/^(?:my |the )?phone$/.test(m[1])) return r('screen_time', { app: m[1].replace(/^(?:the |my )/, '') }); return r('screen_time'); }
    if (/\b(screen time|used (my phone|the most)|most used|app usage|time on my phone)\b/.test(s)) return r('screen_time');
    if (/\b(network|signal|internet|connection|am i (online|connected)|data usage|how much data)\b/.test(s) && !/^(search|google|look up)/.test(s) && !/^(send (a |an )?)?signal\b(?! strength)/.test(s)) return r('network');
    if (/\b(device info|phone info|about (my |this )?phone|what phone|android version|which android)\b/.test(s)) return r('device');
    if (/\b(cpu|processor)\b/.test(s)) return r('cpu');
    if (/\bwhat('s| is)? (the )?time\b|^time$|\bwhat time is it\b|\bcurrent time\b|\btell me the time\b/.test(s)) return r('time');
    if (/\bwhat('s| is)? (the |today's )?date\b|\bwhat day is (it|today)\b|\btoday's date\b/.test(s)) return r('date');

    // calls
    if ((m = raw.match(/^(?:call|phone|dial|ring up|ring(?! (?:mode|tone|volume|the bell))|give .+? a call|video call)\s+(.+)$/)) || (m = raw.match(/^give\s+(.+?)\s+a\s+(?:call|ring)$/))) {
      var who = m[1].replace(/^(up\s+)/, ''), kind = '', spk = false;
      var sm = who.match(/\s+(?:on|with|using) (?:the )?speaker(?: ?phone)?$/); if (sm) { spk = true; who = who.slice(0, sm.index); }
      var km = who.match(/\s+(?:on|at)\s+(?:(?:his|her|their|the)\s+)?(mobile|cell|work|home|office)(?:\s+(?:number|phone))?$/);
      if (km) { kind = km[1] === 'cell' ? 'mobile' : km[1] === 'office' ? 'work' : km[1]; who = who.slice(0, km.index); }
      who = cleanTail(who);
      var digits = who.replace(/[\s-]/g, '');
      if (/^\+?\d{3,15}$/.test(wordsToDigits(who).replace(/[\s-]/g, ''))) return r('call', { number: wordsToDigits(who).replace(/[\s-]/g, '') });
      return r('call', spk ? { contact: who, kind: kind, speaker: true } : { contact: who, kind: kind });
    }

    // messaging apps (WhatsApp, Telegram, Signal, Messenger) — before plain texts
    var IMRE = /\s+(?:on|via|with|using|through|in)\s+(whatsapp|whats app|telegram|signal|messenger|facebook messenger)\b/;
    if ((m = raw.match(IMRE)) && /^(send|text|message|tell|msg|write|ask|whatsapp)\b/.test(raw)) {
      var ima = m[1].replace('whats app', 'whatsapp').replace('facebook messenger', 'messenger'), imr = raw.slice(0, m.index) + raw.slice(m.index + m[0].length);
      var imp = parse(imr.replace(/^whatsapp\s+/, 'text '), now);
      if (imp.intent === 'text') return r('im', { app: ima, contact: imp.contact, message: imp.message, rest: imp.rest || null });
    }
    if ((m = raw.match(/^(?:send (?:a |an )?)?(whatsapp|telegram|signal|messenger)(?: message| text| msg)?(?: to)?\s+(.+)$/))) {
      var imp2 = parse('text ' + m[2], now);
      if (imp2.intent === 'text') return r('im', { app: m[1], contact: imp2.contact, message: imp2.message, rest: imp2.rest || null });
    }
    // email
    if ((m = raw.match(/^(?:send|write|compose|draft|start)\s+(?:an?\s+)?(?:e-?mail|mail)(?:\s+to\s+(.+?))?(?:\s+(?:about|subject|with (?:the )?subject|re)\s+(.+?))?(?:\s+(?:saying|that says|says|with the message|body)\s+(.+))?$/)) ||
        (m = raw.match(/^e-?mail\s+(.+?)(?:\s+(?:about|subject)\s+(.+?))?(?:\s+(?:saying|that says|says)\s+(.+))?$/))) return r('email', { to: m[1] ? cleanTail(m[1]) : '', subject: m[2] || '', body: m[3] || '' });
    if (/^(check|read|open|show)( me)? (my )?(e-?mails?|inbox|mail)$/.test(s)) return r('open_app', { app: 'gmail', alt: 'email' });
    // camera
    if (/^(take|snap|grab|shoot) (a |an )?(photo|picture|pic|selfie|snapshot)( of me)?$|^(say cheese|selfie( time)?)$/.test(s)) return r('camera', { mode: 'photo', selfie: /selfie|of me|cheese/.test(s) });
    if (/^(record|take|shoot|film|start recording|capture) (a |an )?(video|clip|movie)( of me)?$|^start (a )?video$/.test(s)) return r('camera', { mode: 'video', selfie: /of me/.test(s) });
    // calendar
    if ((m = raw.match(/^(?:add|put|create|make|schedule|set up|book)\s+(?:an?\s+)?(?:new\s+)?(?:(?:calendar\s+)?(?:event|meeting|appointment|reminder)\s+)?(?:called\s+|named\s+|for\s+)?(.+?)\s+(?:to|in|on|into)\s+(?:my\s+|the\s+)?calendar$/)) ||
        (m = raw.match(/^(?:schedule|create|add|make|set up|book)\s+(?:an?\s+)?(?:new\s+)?(?:calendar\s+)?(?:event|meeting|appointment)\s*(?:called\s+|named\s+|for\s+|with\s+)?(.*)$/))) return r('calendar', calWhen(m[1] || '', now));
    if (/^(open|show|check|what'?s on|what is on)( me)? (my |the )?calendar( for (today|tomorrow))?$|^(what'?s|what is) my schedule( today| tomorrow)?$/.test(s)) return r('open_app', { app: 'calendar' });
    // installs (Play Store), rides
    if ((m = raw.match(/^(?:install|download|get)\s+(?:the\s+)?(.+?)\s+app$/)) || (m = raw.match(/^install\s+(?:the\s+)?(.+?)(?:\s+from (?:the )?(?:play store|google play))?$/))) return r('install', { app: cleanTail(m[1]) });
    if ((m = raw.match(/^(?:get|call|order|book|request)\s+(?:me\s+)?(?:an?\s+)?(uber|lyft|ride|taxi|cab|car)(?:\s+(?:to|for)\s+(.+))?$/))) return r('ride', { app: /lyft/.test(m[1]) ? 'lyft' : 'uber', place: m[2] || '' });

    // texts
    if (!/^tell (?:me|us|a|an|the|about|what|how|why|who|when|where|more|something|everything|jokes?|stories|story)\b/.test(raw) && (m = raw.match(/^(?:send (?:a |an )?(?:text|message|sms|text message) to|text message|send (?:a |an )?(?:text|message|sms)|text|message|sms|tell|msg)\s+(.+)$/))) {
      var rest = m[1];
      var sp = rest.match(/^(.+?)\s*(?::|\b(?:saying|that says|says|that|which says|with the message|with message|message|and say|and tell (?:him|her|them)))\s+(.+)$/);
      if (sp && !/^(to)$/.test(sp[1])) return r('text', { contact: cleanTail(sp[1].replace(/^to\s+/, '')), message: sp[2] });
      return r('text', { contact: null, rest: rest.replace(/^to\s+/, ''), message: null });
    }

    // navigation
    if ((m = raw.match(/^(?:navigate|directions|get directions|drive|take me|walk|route|guide me)\s+(?:to|for|towards)\s+(.+)$/)) ||
        (m = raw.match(/^how (?:do|can) i get to\s+(.+)$/)) || (m = raw.match(/^(?:show me|find|where is|where's)\s+(.+?)\s+on (?:the )?map$/)) ||
        (m = raw.match(/^(?:navigate|directions)\s+(.+)$/))) { var np = m[1].replace(/^the\s+nearest\s+/, 'nearest '), nap = np.match(/\s+(?:on|with|using|in|via)\s+(waze|google maps|maps)$/); return r('navigate', nap ? { place: np.slice(0, nap.index), app: nap[1] === 'waze' ? 'waze' : 'maps' } : { place: np }); }
    if ((m = raw.match(/^(?:where is|where's) (?:the )?(nearest .+)$/))) return r('navigate', { place: m[1] });

    // search
    if ((m = raw.match(/^(?:search|google|look up|lookup|search the web|search online|search google|web search|find online)\s+(?:for\s+|about\s+)?(.+)$/))) return r('search', { query: m[1] });

    // settings panels
    if (/^(open |show )?(the )?(phone |system )?settings$/.test(s)) return r('panel', { name: 'settings' });
    if (/^open (the )?(sound|display|battery|storage) settings$/.test(s)) return r('panel', { name: s.match(/(sound|display|battery|storage)/)[1] });

    // agent: do something inside an app ("in Clock start the stopwatch", "use Chrome to search cats", "open Settings and turn on dark mode")
    if ((m = raw.match(/^(?:in|on|inside|within|from|with|using)\s+(?:the\s+)?(?!\d)(.+)$/)) && !/^(a |an |the )?(minute|hour|second|moment|bit)\b/.test(m[1])) { var ac = agentCands(m[1], ' '); if (ac.length) return r('agent', { cands: ac }); }
    if ((m = raw.match(/^use\s+(?:the\s+)?(.+?)\s+(?:app\s+)?(?:to|and)\s+(.+)$/))) return r('agent', { cands: [{ app: cleanTail(m[1]), goal: m[2] }] });
    if ((m = raw.match(/^(?:open|launch|go to|start)\s+(?:up\s+)?(?:the\s+)?(.+?)\s+(?:app\s+)?(?:and|then|and then)\s+(.+)$/))) return r('agent', { cands: [{ app: cleanTail(m[1]), goal: m[2] }] });
    if ((m = raw.match(/^(?:go to|open|show me|find)\s+(.+?)\s+in\s+(?:the\s+)?(.+?)(?:\s+app)?$/)) && !/\b(minutes?|hours?|seconds?)$/.test(m[2])) return r('agent', { cands: [{ app: cleanTail(m[2]), goal: 'open ' + m[1] }], weak: true });
    if ((m = s.match(/^(?:turn|switch) (on|off) (?:the )?(.+)$|^(?:turn|switch) (?:the )?(.+) (on|off)$|^(enable|disable) (?:the )?(.+)$/))) return r('screen', { do: 'toggle', target: m[2] || m[3] || m[6], on: (m[1] || m[4] || m[5]) === 'on' || m[5] === 'enable', weak: true });

    // open app
    if ((m = raw.match(/^(?:open|launch|start|run|go to|switch to|bring up|show me)\s+(?:up\s+)?(.+)$/))) return r('open_app', { app: cleanTail(m[1]) });

    // question fallback -> web search
    if (/\b(weather|forecast|temperature outside|going to rain|gonna rain|will it (rain|snow))\b/.test(s)) return r('search', { query: raw, weather: true });
    if (/^(what|who|when|where|why|how|which|is|are|does|do|can|define|tell me about)\b/.test(s)) return r('search', { query: raw, fallback: true });
    return r('unknown');
  }

  // ---- 1.5 music / calendar / agent helpers ----
  var MUSIC_APPS = { 'spotify': 'spotify', 'youtube music': 'ytmusic', 'yt music': 'ytmusic', 'youtube': 'youtube', 'my music app': 'any', 'the radio': 'any' };
  var MOODS = 'chill|chilled|relaxing|relaxed|calm|calming|upbeat|happy|sad|energetic|workout|gym|running|party|focus|study|studying|sleep|sleepy|romantic|dinner|morning|evening|lo-?fi|lofi|jazzy|mellow|feel good|feel-good|hype|motivational|peaceful|road trip|summer|rainy day|cozy|dance|throwback';
  /** "drake on spotify" / "my liked songs" / "the album abbey road by the beatles" / "something chill" → {query, app, focus, artist, album, title, uri, kind} or null. */
  function musicQuery(q0, shuffle) {
    var q = String(q0).trim().replace(/[.!?]+$/, ''), o = { query: '', app: '' }, m;
    if ((m = q.match(/\s+(?:on|in|with|using|from|via)\s+(spotify|youtube music|yt music|youtube|my music app)$/))) { o.app = MUSIC_APPS[m[1]]; q = q.slice(0, m.index).trim(); }
    if (/^(?:it|that|this|the music|music|some music|my music|songs|some songs|a song|something|anything|tunes|some tunes|audio|the song|the video|playback)$/.test(q) || q === '') { o.resume = true; return o; }
    if (shuffle) o.shuffle = true;
    if (/^(?:my )?(?:favorite|favourite|top|most played) (?:artist|band|singer)$/.test(q)) { o.kind = 'fav_artist'; return o; }
    if (/^(?:my |the )?usual(?: music| stuff| playlist)?$|^what i usually (?:listen to|play)$/.test(q)) { o.kind = 'usual'; return o; }
    if (/^(?:my )?(?:liked|saved|favorite|favourite|loved) (?:songs|music|tracks)$|^(?:my )?(?:library|liked|likes|favorites|favourites|collection)$|^songs i (?:like|liked|saved)$/.test(q)) { o.kind = 'liked'; o.uri = 'spotify:collection:tracks'; o.query = 'liked songs'; o.app = o.app || 'spotify'; return o; }
    if ((m = q.match(/^(?:my )?(discover weekly|release radar|daily mix(?: \d)?|on repeat|repeat rewind|time capsule|daylist|top songs(?: \d{4})?|your top songs(?: \d{4})?)(?: playlist)?$/))) { o.query = m[1]; o.focus = 'playlist'; o.playlist = m[1]; o.kind = 'made_for_you'; o.app = o.app || 'spotify'; return o; }
    if ((m = q.match(new RegExp('^(?:some(?:thing)? |a little |some more )?(' + MOODS + ')(?: music| songs| vibes| playlist| stuff| tunes| beats| mix)?$'))) || (m = q.match(new RegExp('^(?:a |some )?(' + MOODS + ') (?:music|songs|vibes|playlist|tunes|beats|mix)$'))) || (m = q.match(new RegExp('^music (?:for|to) (' + MOODS + '|working out|studying|sleeping|relaxing|cooking|cleaning|driving)$')))) {
      o.query = m[1].replace(/^lo-?fi$/, 'lofi') + ' ' + (/(beats|mix)$/.test(q) ? q.split(' ').pop() : 'playlist'); o.focus = 'playlist'; o.kind = 'mood'; o.mood = m[1]; return o;
    }
    if ((m = q.match(/^(?:some |a little )?(rock|pop|jazz|hip hop|hip-hop|rap|country|classical|blues|metal|r&b|r and b|reggae|reggaeton|edm|house|techno|indie|folk|soul|funk|gospel|k-?pop|latin|disco|punk|ambient|afrobeats?|salsa|bachata|trap|drill)(?: music| songs)?$/))) { o.query = m[1]; o.focus = 'genre'; o.genre = m[1]; return o; }
    if ((m = q.match(/^(?:the )?(?:album|record|lp)\s+(.+?)(?:\s+by\s+(.+))?$/)) || (m = q.match(/^(.+?)\s+(?:album|record)(?:\s+by\s+(.+))?$/))) { o.focus = 'album'; o.album = m[1]; if (m[2]) o.artist = m[2]; o.query = m[1] + (m[2] ? ' ' + m[2] : ''); return o; }
    if ((m = q.match(/^(?:the |my )?playlist\s+(.+)$/)) || (m = q.match(/^(?:my |the )?(.+?)\s+playlist$/))) { o.focus = 'playlist'; o.playlist = m[1]; o.query = m[1]; return o; }
    if ((m = q.match(/^(?:the |my )?(?:podcast|show)\s+(.+)$/)) || (m = q.match(/^(?:the )?(.+?)\s+podcast$/)) || (m = q.match(/^(?:the )?(?:latest|newest|new) (?:episode )?(?:of )?(.+?)(?: podcast)?$/))) { o.focus = 'podcast'; o.query = m[1]; o.kind = 'podcast'; return o; }
    if ((m = q.match(/^(?:some |more )?(?:songs|music|tracks|stuff|something|anything|hits|the hits|top songs|greatest hits) (?:by|from)\s+(.+)$/)) || (m = q.match(/^(?:the )?artist\s+(.+)$/)) || (m = q.match(/^(?:some )?(.+?)(?:'s)? (?:songs|music|hits|greatest hits|top songs)$/))) { o.focus = 'artist'; o.artist = m[1]; o.query = m[1]; return o; }
    if ((m = q.match(/^(?:the )?(?:song|track)\s+(.+?)(?:\s+by\s+(.+))?$/)) || (m = q.match(/^(.+?)\s+by\s+(.+)$/))) { o.focus = 'song'; o.title = m[1]; if (m[2]) o.artist = m[2]; o.query = m[1] + (m[2] ? ' ' + m[2] : ''); return o; }
    o.query = q; return o;
  }
  var WDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  /** "dentist tomorrow at 3pm" → {title:'dentist', start: ms|null, allDay} */
  function calWhen(t0, now) {
    now = now || new Date(); var t = String(t0).trim(), m, day = null, d = new Date(now.getTime());
    if ((m = t.match(/\b(today|tonight|tomorrow|day after tomorrow)\b/))) { day = m[1] === 'tomorrow' ? 1 : m[1] === 'day after tomorrow' ? 2 : 0; t = t.replace(m[0], ''); }
    else if ((m = t.match(/\b(?:on |this |next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) { var wd = WDAYS.indexOf(m[1]); day = (wd - now.getDay() + 7) % 7 || 7; if (/^next /.test(m[0]) && day < 7) day += 0; t = t.replace(m[0], ''); }
    var tm = null;
    if ((m = t.match(/\b(?:at|from|@)\s+(\d{1,2}(?:[: ]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|noon|midnight)\b/)) || (m = t.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/))) { tm = parseClock(m[1].replace(':', ' '), now); t = t.replace(m[0], ''); }
    var title = t.replace(/\s+(?:at|on|for|from)\s*$/, '').replace(/^\s*(?:for|called|named)\s+/, '').replace(/\s+/g, ' ').trim();
    if (day === null && !tm) return { title: title, start: null, allDay: false };
    d.setDate(d.getDate() + (day || 0)); d.setSeconds(0, 0);
    if (tm) { d.setHours(tm.hour, tm.minute); if (day === null && d.getTime() < now.getTime()) d.setDate(d.getDate() + 1); return { title: title, start: d.getTime(), allDay: false }; }
    d.setHours(0, 0); return { title: title, start: d.getTime(), allDay: true };
  }
  /** "clock start a timer" → [{app:'clock', goal:'start a timer'}, {app:'clock start', goal:'a timer'} …] (the app list picks the real one). */
  function agentCands(rest, sep) {
    var w = String(rest).replace(/,/g, ' , ').split(/\s+/).filter(Boolean), out = [];
    for (var n = 1; n <= Math.min(4, w.length - 1); n++) {
      var app = w.slice(0, n).join(' ').replace(/\s*,\s*$/, ''), goal = w.slice(n).join(' ').replace(/^,\s*/, '').replace(/^(?:app\s+)?(?:,\s*)?/, '').replace(/^(?:please|go ahead and|can you|and)\s+/, '').trim();
      if (/,/.test(app) || !goal) continue;
      out.push({ app: cleanTail(app), goal: goal.replace(/\s+,\s+/g, ', ') });
    }
    return out;
  }

  // ---- fuzzy matching ----
  function lev(a, b) {
    if (a === b) return 0; var al = a.length, bl = b.length; if (!al) return bl; if (!bl) return al;
    var prev = new Array(bl + 1), cur = new Array(bl + 1), i, j;
    for (j = 0; j <= bl; j++) prev[j] = j;
    for (i = 1; i <= al; i++) { cur[0] = i; for (j = 1; j <= bl; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); var t = prev; prev = cur; cur = t; }
    return prev[bl];
  }
  function sim(a, b) { var l = Math.max(a.length, b.length); return l ? 1 - lev(a, b) / l : 1; }
  function key(s) { return basicNorm(s).replace(/[^a-z0-9 ]/g, '').trim(); }

  var APP_ALIASES = { 'wonder assistant': ['phonepilot', 'phone pilot', 'pilot', 'wonder'], 'youtube': ['you tube'], 'whatsapp': ['whats app', "what's app", 'what sapp'], 'instagram': ['insta', 'ig'], 'facebook': ['fb'], 'messages': ['texts', 'sms', 'text messages', 'messaging'],
    'phone': ['dialer', 'phone app'], 'chrome': ['browser', 'google chrome', 'internet'], 'camera': ['cam'], 'gallery': ['photos', 'pictures', 'google photos'], 'photos': ['gallery', 'pictures'], 'play store': ['google play', 'app store', 'playstore'],
    'clock': ['alarms', 'alarm clock'], 'maps': ['google maps', 'map'], 'gmail': ['email', 'mail', 'g mail'], 'spotify': ['music'], 'tiktok': ['tik tok'], 'snapchat': ['snap'], 'x': ['twitter'], 'contacts': ['people'], 'calculator': ['calc'], 'settings': ['setting'] };

  /** All apps scoring ≥ 52 for a spoken name, best first: [{app, score}] */
  function appScores(name, apps) {
    var q = key(name).replace(/\s+app$/, ''); if (!q || !apps || !apps.length) return [];
    var qn = q.replace(/\s+/g, ''), out = [];
    apps.forEach(function (a) {
      var l = key(a.label), ln = l.replace(/\s+/g, ''), sc = 0;
      if (l === q || ln === qn) sc = 100;
      else {
        var al = APP_ALIASES[l] || [];
        if (al.indexOf(q) >= 0) sc = 95;
        else if (ln.indexOf(qn) === 0 && qn.length >= 3) sc = 85 - Math.min(10, ln.length - qn.length);
        else if (l.split(' ').indexOf(q) >= 0) sc = 80;
        else if (qn.length >= 4 && ln.indexOf(qn) > 0) sc = 70;
        else { var sm = sim(qn, ln); if (sm >= 0.7) sc = Math.round(sm * 75); }
        if (!sc && a.pkg && qn.length >= 4 && a.pkg.toLowerCase().indexOf(qn) >= 0) sc = 60;
      }
      if (sc >= 52) out.push({ app: a, score: sc });
    });
    out.sort(function (x, y) { return y.score - x.score; });
    return out;
  }
  function matchApp(name, apps) { var s = appScores(name, apps); return s.length ? s[0].app : null; }

  var REL = { mom: ['mom', 'mum', 'mother', 'mommy', 'mama', 'ma'], dad: ['dad', 'father', 'daddy', 'papa', 'pop', 'pops'], grandma: ['grandma', 'grandmother', 'nana', 'granny'], grandpa: ['grandpa', 'grandfather', 'granddad', 'pop pop'],
    wife: ['wife', 'wifey'], husband: ['husband', 'hubby'], brother: ['brother', 'bro'], sister: ['sister', 'sis'] };
  function relSet(q) { for (var k in REL) if (REL[k].indexOf(q) >= 0) return REL[k]; return null; }

  // returns sorted candidates [{name, number, type, score}] (best first)
  function matchContact(name, contacts, kind) {
    var q = key(name).replace(/^(my|the)\s+/, '').replace(/'s (cell|mobile|phone|number)$/, ''); if (!q || !contacts) return [];
    var rs = relSet(q), out = [];
    contacts.forEach(function (c) {
      var n = key(c.name), parts = n.split(' '), sc = 0;
      if (n === q) sc = 100;
      else if (rs && (rs.indexOf(n) >= 0 || parts.some(function (p) { return rs.indexOf(p) >= 0; }))) sc = 95;
      else if (parts[0] === q) sc = 90;
      else if (parts.indexOf(q) >= 0) sc = 82;
      else if (n.indexOf(q) === 0 && q.length >= 3) sc = 78;
      else {
        var qs = q.split(' ');
        if (qs.length > 1 && qs.every(function (x) { return parts.some(function (p) { return p.indexOf(x) === 0; }); })) sc = 80;
        else { var bs = Math.max(sim(q, n), sim(q, parts[0]), parts.length > 1 ? sim(q, parts[0] + ' ' + parts[parts.length - 1]) : 0); if (bs >= 0.72) sc = Math.round(bs * 75); }
      }
      if (sc) {
        if (kind && c.type && c.type.toLowerCase().indexOf(kind) >= 0) sc += 3;
        if (c.primary) sc += 1;
        out.push({ name: c.name, number: c.number, type: c.type || '', score: sc });
      }
    });
    out.sort(function (a, b) { return b.score - a.score; });
    // collapse duplicates of same name keeping best number
    var seen = {}, res = [];
    out.forEach(function (c) { var k = c.name + '|' + c.number.replace(/\D/g, ''); if (!seen[k]) { seen[k] = 1; res.push(c); } });
    return res;
  }

  // "mom i'm on my way" -> {contact:"mom", message:"i'm on my way"} using the contact list to find the split
  function splitContactMessage(rest, contacts) {
    var words = rest.split(' '), best = null;
    for (var n = Math.min(4, words.length - 1); n >= 1; n--) {
      var cand = words.slice(0, n).join(' '), ms = matchContact(cand, contacts);
      if (ms.length && ms[0].score >= 78 && (!best || ms[0].score > best.score + 4)) best = { contact: cand, message: words.slice(n).join(' '), score: ms[0].score };
    }
    if (best) return { contact: best.contact, message: best.message };
    return { contact: words[0], message: words.slice(1).join(' ') };
  }

  function fmtDuration(sec) {
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60, p = [];
    if (h) p.push(h + (h === 1 ? ' hour' : ' hours')); if (m) p.push(m + (m === 1 ? ' minute' : ' minutes')); if (s) p.push(s + (s === 1 ? ' second' : ' seconds'));
    return p.join(' and ') || '0 seconds';
  }
  function fmtClock(h, m) { var ap = h >= 12 ? 'PM' : 'AM', hh = h % 12 || 12; return hh + ':' + (m < 10 ? '0' : '') + m + ' ' + ap; }

  // "flashlight on and set a timer for 5 minutes" -> ["flashlight on", "set a timer for 5 minutes"] (only when every part is a command)
  var NO_SPLIT = { text: 1, note: 1, search: 1, navigate: 1, unknown: 1, empty: 1, play_query: 1, help: 1, cancel: 1, agent: 1, im: 1, email: 1, calendar: 1, watch_video: 1, screen_type: 1 };
  function splitCompound(text, now) {
    var parts = String(text || '').split(/\s*(?:,\s*)?\b(?:and then|and also|then|and)\b\s*|\s*[,;]\s+/i).map(function (x, i) { return i === 0 ? extractWake(x).rest : basicNorm(x); }).filter(function (x) { return x && x.trim(); });
    if (parts.length < 2 || parts.length > 4) return null;
    var first = parse(parts[0], now);
    if (NO_SPLIT[first.intent]) return null;
    for (var i = 0; i < parts.length; i++) { var r = parse(parts[i], now); if (NO_SPLIT[r.intent] && !(r.intent === 'text' && i === parts.length - 1)) return null; }
    if (/^(open_app|panel|settings_page)$/.test(first.intent)) for (var j = 1; j < parts.length; j++) if (parse(parts[j], now).intent === 'screen') return null; // "open X and tap Y" runs as one in-app task (agent)
    return parts;
  }

  var api = { selfCmd: selfCmd, setCustomVoices: setCustomVoices, matchVoiceName: matchVoiceName, parse: parse, splitCompound: splitCompound, basicNorm: basicNorm, wordsToDigits: wordsToDigits, extractWake: extractWake, setWakePhrase: setWakePhrase, wakePhrase: wakePhrase, parseYesNo: parseYesNo, parseDuration: parseDuration,
    parseClock: parseClock, parseLevel: parseLevel, musicQuery: musicQuery, calWhen: calWhen, agentCands: agentCands, matchApp: matchApp, appScores: appScores, matchContact: matchContact, splitContactMessage: splitContactMessage, fmtDuration: fmtDuration, fmtClock: fmtClock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PilotParser = api;
})(this);
