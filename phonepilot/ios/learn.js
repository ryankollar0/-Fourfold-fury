/* On-device learning: everything stays in this phone's local storage and is never uploaded.
   Contact ranking, correction memory, taught/learned phrases, habit suggestions, assistant memory. */
(function (root) {
  'use strict';
  var P = root.PilotParser || (typeof require !== 'undefined' ? require('./parser.js') : null);
  var KEY = 'pp_learn', DAY = 864e5;
  function norm(t) { return P.basicNorm(String(t || '')).replace(/[“”"'.!?]+/g, ' ').replace(/^(hey|ok|okay) pilots?\s*/, '').replace(/\s+/g, ' ').trim(); }
  function blank() { return { v: 1, on: true, contacts: {}, corrections: {}, aliases: {}, pairs: {}, habits: [], suggest: {}, facts: [], lastUnknown: null, seqs: {}, recent: [], lastCmd: null }; }
  function hm(min) { min = ((Math.round(min) % 1440) + 1440) % 1440; return ('0' + Math.floor(min / 60)).slice(-2) + ':' + ('0' + (min % 60)).slice(-2); }
  function clock(min) { var h = Math.floor(min / 60), m = min % 60, ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + (m ? ':' + ('0' + m).slice(-2) : '') + ' ' + ap; }
  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }

  function create(store) {
    var st;
    try { st = JSON.parse(store.getItem(KEY)) || blank(); } catch (e) { st = blank(); }
    try { Object.keys(st.aliases || {}).forEach(function (k) { if (/^(yes|yeah|yep|sure|ok|okay|no|nope|stop|cancel|never ?mind|nevermind)$/.test(k)) delete st.aliases[k]; }); } catch (e) {} // 1.4 could save these by accident
    var b = blank(); for (var k in b) if (st[k] === undefined) st[k] = b[k];
    function save() { try { store.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
    var L = { state: function () { return st; }, save: save };
    L.on = function () { return !!st.on; };
    L.setOn = function (v) { st.on = !!v; save(); };

    // ---------- 1. contact ranking ----------
    L.useContact = function (name, now) {
      if (!st.on || !name) return; now = now || Date.now();
      var c = st.contacts[name] || (st.contacts[name] = { n: 0, last: 0 }); c.n++; c.last = now; save();
    };
    L.contactBonus = function (name, now) {
      var c = st.contacts[name]; if (!c || !st.on) return 0; now = now || Date.now();
      return Math.min(9, c.n * 3) + (now - c.last < 7 * DAY ? 2 : 0);
    };
    /** Re-score contact matches with usage and corrections (copy; best first). */
    L.rankContacts = function (query, matches, now) {
      var meant = st.on ? st.corrections['contact:' + norm(query)] : null;
      var out = (matches || []).map(function (m) {
        var c = {}; for (var k in m) c[k] = m[k];
        c.score += L.contactBonus(m.name, now) + (meant && meant.to === m.name ? 20 : 0);
        return c;
      });
      out.sort(function (a, b) { return b.score - a.score; });
      return out;
    };

    // ---------- 2. correction memory ----------
    L.correct = function (kind, from, to) {
      if (!from || !to) return; var k = kind + ':' + norm(from); if (!norm(from)) return;
      if (kind === 'contact' && norm(from) === norm(to)) return;
      var c = st.corrections[k] || (st.corrections[k] = { kind: kind, from: norm(from), to: to, n: 0 }); c.to = to; c.n++; c.t = Date.now(); save();
    };
    /** "no, I meant X" / "I said X" / "no, call X" → X (or null). */
    L.parseMeant = function (text) {
      var n = norm(text), m;
      if ((m = n.match(/^(?:no|nope|wrong)?[, ]*(?:i meant|i mean|i said|i was saying|not that[, ]+i meant)\s+(.+)$/))) return m[1].trim();
      if ((m = n.match(/^(?:no|nope|wrong)[, ]+(?:not \w+[, ]+)?((?:call|text|message|ring|phone)\s+.+)$/))) return m[1].trim();
      return null;
    };

    // ---------- 3. phrases ----------
    /** Explicit teaching: "when I say bedtime do night mode", "teach: X means Y", "forget the phrase X". */
    L.parseTeach = function (text) {
      var n = norm(text), m;
      if ((m = n.match(/^forget (?:the |my )?(?:phrase|shortcut|alias|command|saying)\s+(.+)$/))) return { forget: m[1].replace(/\s+means.*$/, '').trim() };
      if ((m = n.match(/^(?:from now on[, ]+)?when(?:ever)? i say\s+(.+?)(?:[, ]+(?:do|run|then|it means|that means|means|you should|i want you to|please|go ahead and)\s+|\s*,\s*|\s+(?=(?:turn|switch|set|open|start|call|text|play|put|enable|disable|night|flashlight|dnd|do not disturb|silent|vibrate|brightness|volume|lights?)\b))(.+)$/))) return { phrase: m[1].replace(/^(?:the word |the phrase )/, '').trim(), command: m[2].trim() };
      if ((m = n.match(/^(?:teach|learn)(?: that| this)?[: ]+(.+?)\s+means\s+(.+)$/))) return { phrase: m[1].trim(), command: m[2].trim() };
      return null;
    };
    // answers and control words can never become commands (they'd hijack every confirmation)
    var RESERVED = /^(yes|yeah|yep|yup|sure|ok|okay|no|nope|nah|stop|cancel|never ?mind|nevermind|wait|help|back|home|done|thanks|thank you|again|repeat|what|huh|hi|hello|hey)$/;
    L.reserved = function (phrase) { return RESERVED.test(norm(phrase)); };
    L.teach = function (phrase, command, taught) {
      var k = norm(phrase); if (!k || !norm(command) || RESERVED.test(k)) return false;
      st.aliases[k] = { phrase: k, command: norm(command), taught: taught !== false, n: (st.aliases[k] && st.aliases[k].n) || 0, t: Date.now() }; save(); return true;
    };
    L.forgetAlias = function (phrase) {
      var k = norm(phrase);
      if (!st.aliases[k]) { for (var key in st.aliases) if (st.aliases[key].param && templateRe(key).test(k)) { k = key; break; } }
      if (!st.aliases[k]) { var tk = Object.keys(st.aliases).filter(function (x) { return x.replace(/\{x\}/g, '').trim() === k || x.indexOf(k) === 0; })[0]; if (tk) k = tk; else return false; }
      delete st.aliases[k]; if (st.lastCmd === k) st.lastCmd = null; save(); return k;
    };

    // ---------- 3b. learned commands (macros, parameters) ----------
    function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    function templateRe(phrase) { return new RegExp('^' + esc(phrase).replace('\\{x\\}', '(.+?)') + '$'); }
    /** Split "turn on the flashlight and then set volume to 20, then open spotify" into steps. */
    L.splitSteps = function (text) {
      var t = String(text || '').trim().replace(/[.!]+$/, ''); if (!t) return [];
      var parts = t.split(/\s*(?:,?\s*\band then\b|,?\s*\bthen\b|;|,\s*and\b|,)\s*/i).filter(Boolean);
      var out = [];
      parts.forEach(function (p) { var c = P.splitCompound ? P.splitCompound(p, new Date()) : null; if (c) out = out.concat(c); else out.push(p.trim()); });
      return out.filter(function (x) { return x && x.length > 1; });
    };
    /** Slot values a step uses (contact, app, place, query, message) for generalizing. */
    function slots(step) {
      var r = P.parse(step, new Date()), v = [];
      ['contact', 'app', 'place', 'query'].forEach(function (k) { if (r[k]) v.push(String(r[k])); });
      if ((r.intent === 'text' || r.intent === 'call') && !r.contact && r.rest) { var w = r.rest.split(' '); v.push(w[0]); if (w.length > 1) v.push(w[0] + ' ' + w[1]); }
      return v.map(norm).filter(function (x) { return x && x.length >= 2; });
    }
    /** Generalize: if a word span of the phrase is a slot value in the steps, replace it with {x} in both. */
    L.generalize = function (phrase, steps) {
      var ph = norm(phrase), best = null;
      steps.forEach(function (s) { slots(s).forEach(function (v) { if (new RegExp('(^| )' + esc(v) + '($| )').test(ph) && (!best || v.length > best.length)) best = v; }); });
      if (!best || ph === best) return null;
      var re = new RegExp('(^| )' + esc(best) + '($| )');
      var tSteps = steps.map(function (s) { return String(s).trim().replace(new RegExp('(^|\\s)' + esc(best).replace(/ /g, '\\s+') + '(?=$|[\\s,.!?])', 'gi'), '$1{x}'); });
      if (!tSteps.some(function (s) { return s.indexOf('{x}') >= 0; })) return null;
      return { phrase: ph.replace(re, '$1{x}$2'), steps: tSteps, example: best };
    };
    /** Save a learned command. opts: {taught, param:false to forbid generalizing}. Returns the entry. */
    L.teachSteps = function (phrase, steps, opts) {
      opts = opts || {};
      var k = norm(phrase); steps = (steps || []).map(function (x) { return String(x).trim(); }).filter(Boolean);
      if (!k || !steps.length || RESERVED.test(k)) return null;
      var g = opts.param === false ? null : L.generalize(k, steps);
      var e = g ? { phrase: g.phrase, steps: g.steps, command: g.steps.join(' and then '), param: true, example: g.example }
        : { phrase: k, steps: steps, command: steps.join(' and then '), param: false };
      e.taught = opts.taught !== false; e.n = 0; e.t = Date.now(); e.src = opts.src || 'dialog';
      if (g) delete st.aliases[k];
      st.aliases[e.phrase] = e; st.lastCmd = e.phrase; save(); return e;
    };
    L.describe = function (e) {
      var steps = e.steps || [e.command];
      var say = steps.length === 1 ? '“' + steps[0] + '”' : steps.map(function (x, i) { return (i === steps.length - 1 ? 'then ' : '') + '“' + x + '”'; }).join(', ');
      return e.param ? say.replace(/\{x\}/g, '…') + ' (the … is whatever you say in its place, like “' + e.phrase.replace('{x}', e.example || 'Mom') + '”)' : say;
    };
    L.commands = function () { return Object.keys(st.aliases).map(function (k) { return st.aliases[k]; }).sort(function (a, b) { return (b.t || 0) - (a.t || 0); }); };
    L.lastCommand = function () { return st.lastCmd && st.aliases[st.lastCmd] ? st.aliases[st.lastCmd] : null; };
    L.find = function (phrase) { var k = norm(phrase); if (st.aliases[k]) return st.aliases[k]; for (var key in st.aliases) if (st.aliases[key].param && templateRe(key).test(k)) return st.aliases[key]; return null; };
    /** Voice management: "forget that command", "forget the command X", "list my commands", "change the command X", "learn a new command". */
    L.parseManage = function (text) {
      var n = norm(text), m;
      if (/^(?:forget|delete|remove|undo) (?:that|the last|this) (?:command|shortcut|phrase)$/.test(n)) return { op: 'forget_last' };
      if ((m = n.match(/^(?:forget|delete|remove) (?:the |my )?(?:command|shortcut)s? (?:called |named )?(.+)$/))) return { op: 'forget', phrase: m[1] };
      if (/^(?:list|show|tell me|what are|read) (?:me )?(?:my|the|all|all my|your)? ?(?:learned |custom |taught )?(?:commands|shortcuts)(?: (?:you know|you have learned|i taught you|you learned))?$|^what (?:commands|shortcuts) (?:have i taught you|did i teach you|have you learned|do you know)$/.test(n)) return { op: 'list' };
      if ((m = n.match(/^(?:change|edit|update|fix) (?:the |my )?(?:command|shortcut) (?:called |named )?(.+?)(?: to (.+))?$/))) return { op: 'edit', phrase: m[1], steps: m[2] || null };
      if (/^(?:learn|teach you|let me teach you|i want to teach you|add|make|create) (?:a )?(?:new )?(?:command|shortcut|trick)$|^new command$/.test(n)) return { op: 'learn' };
      return null;
    };
    /** Repeated multi-step sequences: commands less than 75 s apart form a session; the same 2–4 steps in ≥2 sessions → suggest a shortcut. */
    L.recordSeq = function (cmd, now) {
      if (!st.on) return null; now = now || Date.now(); cmd = norm(cmd); if (!cmd) return null;
      var r = st.recent; if (r.length && now - r[r.length - 1].t > 75000) r.length = 0;
      if (r.length && r[r.length - 1].c === cmd) return null;
      r.push({ c: cmd, t: now }); if (r.length > 6) r.shift();
      var found = null;
      for (var len = Math.min(4, r.length); len >= 2; len--) {
        var seq = r.slice(-len).map(function (x) { return x.c; }), key = seq.join(' » ');
        var e = st.seqs[key] || (st.seqs[key] = { steps: seq, n: 0, last: 0 });
        if (now - e.last > 10 * 60000) { e.n++; e.last = now; }
        if (!found && e.n >= 2 && !e.offered && !L.hasCommandFor(seq)) found = e;
      }
      var keys = Object.keys(st.seqs); if (keys.length > 80) keys.slice(0, keys.length - 80).forEach(function (k) { delete st.seqs[k]; });
      save(); return found ? { key: found.steps.join(' » '), steps: found.steps.slice() } : null;
    };
    L.hasCommandFor = function (steps) { var c = steps.join(' and then '); return Object.keys(st.aliases).some(function (k) { return st.aliases[k].command === c; }); };
    L.seqDecided = function (key) { st.recent.length = 0; /* one offer per burst, no growing chains */ if (st.seqs[key]) { st.seqs[key].offered = true; save(); } };
    /** Apply taught phrases and remembered corrections before parsing. → { text, via } */
    L.rewrite = function (text) {
      var k = norm(text), a = st.aliases[k];
      if (a && !a.param && (a.taught || st.on)) { a.n++; a.used = Date.now(); st.lastCmd = k; save(); return { text: a.command, steps: a.steps || null, via: a.steps && a.steps.length > 1 ? 'macro' : 'alias', from: k }; }
      // parameterized commands: "omw to {x}" → "text {x} I'm on my way"
      for (var key in st.aliases) {
        var t = st.aliases[key]; if (!t.param) continue;
        var mm = k.match(templateRe(t.phrase));
        if (mm && mm[1] && mm[1].trim()) {
          var val = mm[1].trim(); t.n++; t.used = Date.now(); st.lastCmd = key; save();
          var steps = (t.steps || [t.command]).map(function (x) { return x.replace(/\{x\}/g, val); });
          return { text: steps.join(' and then '), steps: steps, via: 'param', from: key, value: val };
        }
      }
      var c = st.on ? st.corrections['phrase:' + k] : null;
      if (c) return { text: c.to, via: 'correction', from: k };
      return { text: text, via: null };
    };
    /** Learn rephrasings: something not understood, then a command that worked within 40 s. Twice → remember. */
    L.noteUnknown = function (text, now) { if (!st.on) return; st.lastUnknown = { text: norm(text), t: now || Date.now() }; save(); };
    L.noteSuccess = function (text, now) {
      now = now || Date.now();
      var u = st.lastUnknown; st.lastUnknown = null;
      if (!st.on || !u || now - u.t > 40000 || !u.text || u.text === norm(text)) { save(); return null; }
      var key = u.text + '→' + norm(text), p = st.pairs[key] || (st.pairs[key] = { from: u.text, to: norm(text), n: 0 }); p.n++;
      var learned = null;
      if (p.n >= 2 && !st.aliases[u.text]) { st.aliases[u.text] = { phrase: u.text, command: norm(text), taught: false, n: 0, t: now }; learned = st.aliases[u.text]; delete st.pairs[key]; }
      save(); return learned;
    };

    // ---------- 4. habits ----------
    var NATIVE = { flashlight: 1, dnd: 1, ringer: 1, brightness: 1, night_mode: 1, volume: 1 };
    /** Stable key + a routine action for a parsed command (null = not a habit candidate). */
    L.canon = function (r, text) {
      if (!r) return null;
      switch (r.intent) {
        case 'flashlight': return r.on === 'toggle' ? null : { k: 'flashlight:' + r.on, cmd: 'flashlight ' + (r.on ? 'on' : 'off'), action: { type: 'torch', on: !!r.on } };
        case 'dnd': return { k: 'dnd:' + r.on, cmd: 'do not disturb ' + (r.on ? 'on' : 'off'), action: { type: 'dnd', on: !!r.on } };
        case 'ringer': return { k: 'ringer:' + r.mode, cmd: r.mode === 'normal' ? 'ringer on' : r.mode + ' mode', action: { type: 'ringer', mode: r.mode } };
        case 'night_mode': return { k: 'night:' + r.on, cmd: 'night mode ' + (r.on ? 'on' : 'off'), action: { type: 'night', on: !!r.on } };
        case 'brightness': var bl = r.pct != null ? r.pct : r.level; return bl != null ? { k: 'brightness:' + bl, cmd: 'brightness ' + bl + ' percent', action: { type: 'brightness', pct: bl } } : null;
        case 'volume': var vl = r.pct != null ? r.pct : r.level; return vl != null && (!r.stream || r.stream === 'media' || r.stream === 'music') ? { k: 'volume:' + vl, cmd: 'volume ' + vl + ' percent', action: { type: 'media', pct: vl } } : null;
        case 'open_app': return { k: 'open:' + norm(r.app), cmd: 'open ' + r.app, action: null };
        case 'play_query': case 'media': return r.intent === 'media' && r.action !== 'play' ? null : { k: 'play:' + norm(r.query || ''), cmd: norm(text), action: null };
        case 'call': return r.contact ? { k: 'call:' + norm(r.contact), cmd: 'call ' + r.contact, action: null } : null;
        case 'text': return r.contact ? { k: 'text:' + norm(r.contact), cmd: 'text ' + r.contact, action: null } : null;
        case 'timer': case 'alarm': return null;
        default: return null;
      }
    };
    L.recordCommand = function (r, text, now) {
      if (!st.on) return; var c = L.canon(r, text); if (!c) return;
      now = now || Date.now(); var d = new Date(now);
      st.habits.push({ k: c.k, cmd: c.cmd, a: c.action, t: now, m: d.getHours() * 60 + d.getMinutes(), dow: d.getDay() });
      if (st.habits.length > 400) st.habits = st.habits.slice(-400);
      save();
    };
    /** Routines worth suggesting: same command on ≥3 different days within ±40 min, last 21 days. */
    L.findHabits = function (now, minDays) {
      now = now || Date.now(); minDays = minDays || 3;
      var by = {};
      st.habits.forEach(function (h) { if (now - h.t < 21 * DAY) (by[h.k] = by[h.k] || []).push(h); });
      var out = [];
      Object.keys(by).forEach(function (k) {
        if (st.suggest[k]) return;
        var hs = by[k], best = null;
        hs.forEach(function (c) {   // try each occurrence as the centre of a time window
          var days = {}, sum = 0, n = 0, wk = 0;
          hs.forEach(function (h) { var dm = Math.abs(h.m - c.m); dm = Math.min(dm, 1440 - dm); if (dm <= 40 && !days[dayKey(h.t)]) { days[dayKey(h.t)] = 1; var x = h.m; if (x - c.m > 720) x -= 1440; if (c.m - x > 720) x += 1440; sum += x; n++; if (h.dow >= 1 && h.dow <= 5) wk++; } });
          if (n >= minDays && (!best || n > best.n)) best = { n: n, m: Math.round(sum / n / 5) * 5, weekdays: wk === n && n >= 4 };
        });
        if (best) { var last = hs[hs.length - 1]; out.push({ k: k, cmd: last.cmd, action: last.a || null, at: hm(best.m), when: clock(((best.m % 1440) + 1440) % 1440), days: best.n, weekdays: best.weekdays }); }
      });
      out.sort(function (a, b) { return b.days - a.days; });
      return out;
    };
    L.decide = function (k, how) { st.suggest[k] = { how: how, t: Date.now() }; save(); };
    L.suggestText = function (s) {
      var what = s.cmd.replace(/^open /, 'open ').replace(/ percent$/, '%');
      return 'I noticed you usually say “' + what + '” around ' + s.when + (s.weekdays ? ' on weekdays' : '') + ' (' + s.days + ' days so far). Want Autopilot to ' + (s.action ? 'do that for you' : 'remind you') + ' every ' + (s.weekdays ? 'weekday' : 'day') + ' at ' + s.when + '?';
    };

    // ---------- 5. assistant memory ----------
    L.parseRemember = function (text) {
      var n = String(text || '').trim().replace(/^(hey|ok|okay) pilots?[, ]*/i, ''), m;
      if (/^(what do you remember|what have you learned|what did you learn|what do you know about me)\b/i.test(n)) return { list: true };
      if ((m = n.match(/^(?:please )?forget (?:that |about )(.+?)[.!]?$/i))) return { forget: m[1] };
      if ((m = n.match(/^(?:please )?(?:remember|note|keep in mind|don't forget)(?: that|:)?\s+(?!to\b)(.+?)[.!]?$/i)) && m[1].split(/\s+/).length >= 2) return { fact: m[1].replace(/^i\b/i, 'I') };
      return null;
    };
    L.addFact = function (text) {
      var t = String(text).trim().replace(/\s+/g, ' '); if (!t) return null;
      // "my wife's name is Ana" → "The user's wife's name is Ana" for the model; keep the user's words for display
      st.facts = st.facts.filter(function (f) { return norm(f.text) !== norm(t); });
      var f = { id: 'f' + Date.now().toString(36) + Math.floor(Math.random() * 1e3), text: t, t: Date.now() };
      st.facts.push(f); if (st.facts.length > 60) st.facts = st.facts.slice(-60); save(); return f;
    };
    L.forgetFact = function (q) {
      var nq = norm(q), before = st.facts.length;
      st.facts = st.facts.filter(function (f) { var nf = norm(f.text); return f.id !== q && nf.indexOf(nq) < 0 && !(nq.length > 6 && nq.indexOf(nf) >= 0); });
      save(); return before - st.facts.length;
    };
    L.editFact = function (id, text) { st.facts.forEach(function (f) { if (f.id === id) { f.text = String(text).trim(); f.t = Date.now(); } }); st.facts = st.facts.filter(function (f) { return f.text; }); save(); };
    L.promptBlock = function () {
      if (!st.facts.length) return '';
      return 'Things the user asked you to remember (use them when relevant; "I"/"my" means the user):\n' + st.facts.slice(-20).map(function (f) { return '- ' + f.text; }).join('\n');
    };

    // ---------- view / edit / export ----------
    L.summary = function () {
      return { commands: Object.keys(st.aliases).filter(function (k) { return st.aliases[k].steps; }).length, contacts: Object.keys(st.contacts).length, corrections: Object.keys(st.corrections).length, phrases: Object.keys(st.aliases).length, facts: st.facts.length, habits: st.habits.length };
    };
    L.remove = function (section, key) {
      if (section === 'facts') return L.forgetFact(key);
      if (section === 'habits') { st.habits = st.habits.filter(function (h) { return h.k !== key; }); delete st.suggest[key]; }
      else if (st[section]) delete st[section][key];
      save(); return true;
    };
    L.reset = function () { var on = st.on; st = blank(); st.on = on; save(); };
    L.exportJson = function (extra) { var o = JSON.parse(JSON.stringify(st)); o.exported = new Date().toISOString(); if (extra) o.autopilotTuning = extra; return JSON.stringify(o, null, 2); };
    return L;
  }
  var api = { create: create, norm: norm, hm: hm, clock: clock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PilotLearn = api;
})(typeof window !== 'undefined' ? window : this);
