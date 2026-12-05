/* Hands-free helpers (pure, unit-tested in Node): decide whether something heard without the wake phrase should be acted on. */
(function (root) {
  'use strict';
  var P = root.PilotParser || (typeof require !== 'undefined' ? require('./parser.js') : null);
  var FILLER = { uh: 1, um: 1, umm: 1, hmm: 1, hm: 1, mm: 1, mhm: 1, ah: 1, oh: 1, huh: 1, er: 1, eh: 1, the: 1, a: 1, and: 1, so: 1, like: 1, well: 1, yeah: 1, ok: 1, okay: 1, hey: 1, hi: 1, what: 1, oops: 1, wow: 1, cool: 1, nice: 1, thanks: 1, thank: 1, you: 1, bye: 1 };
  function words(t) { return P.basicNorm(t).replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean); }
  // share of the heard words that were in what Wonder Assistant just said (its own voice coming back through the mic)
  function echoScore(heard, spoken) {
    var h = words(heard), s = words(spoken); if (!h.length || !s.length) return 0;
    var set = {}; s.forEach(function (w) { set[w] = 1; });
    return h.filter(function (w) { return set[w]; }).length / h.length;
  }
  /**
   * mode: 'follow' (window after a reply) or 'free' (hands-free).
   * ctx: { lastSpoken, msSinceTts, pending, assistant }
   * returns { ok, text, why }
   */
  function judge(text, mode, ctx) {
    ctx = ctx || {};
    var raw = String(text || '').trim();
    var w = P.extractWake(raw);                 // saying the phrase anyway is fine
    var t = w.woke ? w.rest : P.basicNorm(raw);
    var ws = words(t);
    if (!ws.length) return { ok: !!w.woke, text: '', why: w.woke ? 'wake' : 'empty' };
    // 1.6 wake gate: dormant until the wake phrase, unless a command window is open (follow-up after a reply) or an answer is pending
    if (ctx.wakeRequired && !w.woke && !ctx.windowOpen && !ctx.pending) return { ok: false, text: t, why: 'no wake phrase' };
    // 1.6 noise gate evidence: sound that didn't look like speech, or our own voice coming back
    if (!w.woke && !ctx.pending && ctx.vad != null && ctx.vad >= 0 && ctx.vad < 0.35) return { ok: false, text: t, why: 'noise' };
    if (!w.woke && ctx.echo && !ctx.pending) { var r0 = P.parse(t, new Date()); if (r0.intent !== 'cancel') return { ok: false, text: t, why: 'echo' }; }
    if (t.replace(/[^a-z0-9]/g, '').length < 2) return { ok: false, text: t, why: 'too short' };
    // short control phrases ("stop listening", "cancel") always count, even if Wonder Assistant just said them
    var r = P.parse(t, new Date());
    if (r.intent === 'cancel' || r.intent === 'handsfree') return { ok: true, text: t, why: 'control' };
    if (!ctx.pending && ctx.lastSpoken && (ctx.msSinceTts == null || ctx.msSinceTts < 5000) && ws.length >= 2 && echoScore(t, ctx.lastSpoken) >= 0.7) return { ok: false, text: t, why: 'echo' };
    if (ctx.pending) return { ok: true, text: t, why: 'answer' };
    if (ws.every(function (x) { return FILLER[x]; })) return { ok: false, text: t, why: 'filler' };
    if (ctx.assistant) return ws.length >= 2 || w.woke ? { ok: true, text: t, why: 'assistant' } : { ok: false, text: t, why: 'too short' };
    if (r.intent === 'unknown' || r.intent === 'empty') return w.woke ? { ok: true, text: t, why: 'wake' } : { ok: false, text: t, why: 'not a command' };
    return { ok: true, text: t, why: 'command' };
  }
  // 1.6: how sure are we that this was meant for Wonder Assistant (0..1)? Mirrors the native Gate for in-app speech.
  function confidence(text, ctx) {
    ctx = ctx || {};
    var w = P.extractWake(text), t = w.woke ? w.rest : P.basicNorm(text), ws = words(t);
    var sc = 0.35 + (w.woke ? 0.35 : ctx.windowOpen ? 0.2 : 0);
    var r = P.parse(t, new Date()); if (r.intent !== 'unknown' && r.intent !== 'empty') sc += 0.15;
    if (ws.length >= 1 && ws.length <= 10) sc += 0.08; else if (ws.length > 16) sc -= 0.2;
    if (ctx.conf != null && ctx.conf >= 0) sc += (ctx.conf - 0.6) * 0.5;
    if (ctx.vad != null && ctx.vad >= 0) sc += (ctx.vad - 0.5) * 0.3;
    if (ctx.echo) sc -= 0.45;
    if (ctx.bias) sc -= ctx.bias;
    return Math.max(0, Math.min(1, sc));
  }
  // things that must never happen on a shaky hearing: texts, calls, emails/IMs, rides, installs, deleting, screen-agent taps
  var RISKY = { call: 1, text: 1, im: 1, email: 1, agent: 1, ride: 1, install: 1, delete_note: 1, screen: 1, app_task: 1, purchase: 1 };
  function risky(intent) { return !!RISKY[intent]; }
  /** gate: native decision {action, score} or null (typed / tapped = sure). */
  function needsConfirm(intent, gate) { return !!gate && risky(intent) && (gate.action === 'ask' || (gate.score != null && gate.score < 0.85)); }
  function policyText(p, min) {
    if (!p || !p.block) return '';
    return p.reason === 'night' ? 'Autopilot paused hands-free listening for night hours.' : p.reason === 'battery' ? 'Autopilot paused hands-free listening because the battery is low' + (p.level >= 0 ? ' (' + p.level + '%)' : '') + '.' : 'Autopilot paused hands-free listening because Battery Saver is on.';
  }
  // ---------- auto-confirm helpers ----------
  /** Is the best contact match clear enough to act without asking? → { sure, low, choices } */
  function certainty(matches) {
    var m = matches || []; if (!m.length) return { sure: false, choices: [] };
    var top = m[0];
    var close = m.filter(function (c, i) { return i > 0 && top.score - c.score < 8; });
    var otherPeople = close.filter(function (c) { return c.name !== top.name; });
    var sameNums = close.filter(function (c) { return c.name === top.name && c.score === top.score; });
    if (otherPeople.length) return { sure: false, low: false, choices: [top].concat(otherPeople).slice(0, 4) };
    if (sameNums.length) return { sure: false, low: false, choices: [top].concat(sameNums).slice(0, 4), numbers: true };
    if (top.score < 90) return { sure: false, low: true, choices: [top] };
    return { sure: true, choices: [top] };
  }
  var ORD = { first: 0, one: 0, '1': 0, '1st': 0, second: 1, two: 1, '2': 1, '2nd': 1, third: 2, three: 2, '3': 2, '3rd': 2, fourth: 3, four: 3, '4': 3, last: -1 };
  /** Which of the offered choices did the user mean? ("the second one", "Anna Smith", "mobile") */
  function pickChoice(answer, choices) {
    var t = P.basicNorm(answer).replace(/^(the|my|um|uh)\s+/, ''), ws = words(t);
    for (var i = 0; i < ws.length; i++) if (ORD[ws[i]] !== undefined) { var k = ORD[ws[i]]; return choices[k < 0 ? choices.length - 1 : k] || null; }
    var best = null, bs = 0;
    choices.forEach(function (c) {
      var n = words(c.name + ' ' + (c.type || '')), hit = ws.filter(function (w) { return n.indexOf(w) >= 0; }).length;
      var digits = t.replace(/\D/g, ''); if (digits.length >= 3 && c.number.replace(/\D/g, '').slice(-digits.length) === digits) hit += 5;
      if (hit > bs) { bs = hit; best = c; }
    });
    return best;
  }
  function choiceLabel(c, numbers) { return numbers ? (c.type || 'number ending ' + c.number.replace(/\D/g, '').slice(-4)) : c.name + (c.type ? ' (' + c.type + ')' : ''); }
  function listOr(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1]; }
  /** Is this a "stop it" answer during a countdown? 'cancel' | 'now' | null */
  function countdownReply(text) {
    var n = P.basicNorm(text);
    if (/\b(stop|cancel|no|nope|don'?t|do not|wait|hold on|never ?mind|abort|halt)\b/.test(n)) return 'cancel';
    if (/^(yes|yeah|yep|send( it)?( now)?|call( now)?|go( ahead)?|do it( now)?|now)$/.test(n)) return 'now';
    return null;
  }
  var api = { judge: judge, confidence: confidence, risky: risky, needsConfirm: needsConfirm, RISKY: RISKY, echoScore: echoScore, policyText: policyText, certainty: certainty, pickChoice: pickChoice, choiceLabel: choiceLabel, listOr: listOr, countdownReply: countdownReply };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PilotConv = api;
})(typeof window !== 'undefined' ? window : this);
