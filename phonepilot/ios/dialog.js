/* 1.4 conversation context: resolves follow-ups and pronouns against what just happened.
   "turn it up more" (after volume/brightness) · "turn it off" (after flashlight/DND/…) · "text her too" / "call him back" (last contact)
   "and Dad" / "what about Sarah" (same action, new person) · "what about 8" (after an alarm) · "do that again" · "louder" / "dimmer".
   Questions that need world knowledge ("what about tomorrow" after a weather question) go to the assistant with the conversation context. */
(function (root) {
  'use strict';
  function norm(s) { return String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ').trim(); }
  var TOGGLES = { flashlight: 'flashlight', dnd: 'do not disturb', bubble: 'bubble', night_mode: 'night mode', autopilot: 'autopilot', handsfree: 'hands-free', wifi: 'wifi', bluetooth: 'bluetooth' };
  var PRON = '(?:her|him|them|that person|the same person)';

  function create(P) {
    var D = { ctx: { t: 0 } }, c = D.ctx;
    /** Remember what a command did. r = parsed intent, text = the command text that ran. */
    D.note = function (r, text, now) {
      if (!r || /^(unknown|empty|cancel|help)$/.test(r.intent)) return;
      now = now || Date.now();
      c.t = now; c.last = { r: r, text: text };
      if (r.intent === 'volume') c.adjust = { kind: 'volume', stream: r.stream || 'media' };
      else if (r.intent === 'brightness') c.adjust = { kind: 'brightness' };
      if (TOGGLES[r.intent] && typeof r.on === 'boolean') c.toggle = r.intent;
      if ((r.intent === 'call' || r.intent === 'text') && r.contact) { c.contact = r.contact; c.person = { intent: r.intent, contact: r.contact, message: r.message || r.body || '' }; c.personT = now; }
      if (r.intent === 'alarm' || r.intent === 'timer') c.timeish = r.intent;
      if (r.intent === 'search' || r.intent === 'navigate') c.query = r.query || r.place;
    };
    D.setContact = function (name) { if (name) c.contact = name; };
    /** After a call/text actually went to someone (the parser leaves names to contact matching). */
    D.person = function (intent, name, message, now) { if (!name) return; c.contact = name; c.person = { intent: intent, contact: name, message: message || '' }; c.t = c.personT = now || Date.now(); };
    /** A chat turn happened (so "what about X" is about the conversation, not a contact). */
    D.noteChat = function (now) { c.chat = c.t = now || Date.now(); };
    D.fresh = function (now) { return c.t && (now || Date.now()) - c.t < 10 * 60000; };
    D.reset = function () { for (var k in c) delete c[k]; c.t = 0; };

    /** → null (not a follow-up) | { text, how } (rewritten command) | { ask, choices } (clarifying question) | { chat: true } (send to the assistant with context) */
    D.resolve = function (text, now) {
      var n = norm(text), m;
      if (!n) return null;
      var fresh = D.fresh(now);
      // repeat
      if (/^(?:do (?:it|that) again|again|repeat that|one more time|same again|do that one more time)$/.test(n)) return fresh && c.last ? { text: c.last.text, how: 'repeat' } : { ask: 'Do what again? I haven\'t done anything yet.' };
      // up / down
      var up = /^(?:(?:turn|crank|bump|push|make) it (?:up|higher|louder|brighter)|it up|up|higher|louder|brighter|more|a (?:bit|little) more|even more|keep going|turn it up (?:more|a bit|a little|again)|(?:turn|make) it (?:up )?(?:even )?(?:more|a bit more|a little more|louder|brighter)|more please|go higher|a lot more|way more)$/;
      var down = /^(?:(?:turn|bring|make) it (?:down|lower|quieter|dimmer|softer)|it down|down|lower|quieter|softer|dimmer|less|a (?:bit|little) less|even less|turn it down (?:more|a bit|a little|again)|(?:turn|make) it (?:down )?(?:even )?(?:less|a bit less|quieter|dimmer|lower)|go lower|a lot less|way less)$/;
      var isUp = up.test(n), isDown = !isUp && down.test(n);
      if (isUp || isDown) {
        var big = /a lot|way|even/.test(n);
        var kind = /louder|quieter|softer/.test(n) ? 'volume' : /brighter|dimmer/.test(n) ? 'brightness' : (fresh && c.adjust ? c.adjust.kind : null);
        if (!kind) return { ask: isUp ? 'Turn up what: the volume or the brightness?' : 'Turn down what: the volume or the brightness?', choices: { volume: isUp ? 'volume up' : 'volume down', brightness: isUp ? 'make it brighter' : 'dim the screen' } };
        if (kind === 'volume') { var s = c.adjust && c.adjust.kind === 'volume' ? c.adjust.stream : 'media', st = s === 'media' ? '' : s + ' ';
          return { text: (st + 'volume ' + (isUp ? 'up' : 'down')).trim(), how: 'adjust', repeat: big ? 2 : 1 }; }
        return { text: isUp ? 'make it brighter' : 'dim the screen', how: 'adjust', repeat: big ? 2 : 1 };
      }
      // it on / off
      if ((m = n.match(/^(?:(?:turn|switch|put) (?:it|that) (on|off|back on)|(?:turn|switch) (on|off) (?:it|that)|(?:it|that) (on|off)|(?:and )?(?:now )?(?:turn|switch) it (on|off|back on))$/))) {
        var on = /on/.test(m[1] || m[2] || m[3] || m[4]);
        if (fresh && c.toggle) return { text: TOGGLES[c.toggle] + (on ? ' on' : ' off'), how: 'toggle' };
        return { ask: 'Turn what ' + (on ? 'on' : 'off') + '?' };
      }
      // pronoun person: text her too / call him back / text them saying X
      if ((m = n.match(new RegExp('^(?:and |also |now |then )?(call|ring|phone|text|message) ' + PRON + '(?: back| too| as well| also| again)?(?:[, ]+(?:saying|say|that|and say)[ :]+(.+)| (.+))?$')))) {
        var verb = /call|ring|phone/.test(m[1]) ? 'call' : 'text';
        if (!c.contact) return { ask: 'Who do you mean?' , pendingVerb: verb };
        var msg = m[2] || m[3] || '';
        if (verb === 'text' && !msg && c.person && c.person.intent === 'text' && c.person.message) msg = c.person.message;
        return { text: verb + ' ' + c.contact + (msg ? ' ' + msg : ''), how: 'pronoun' };
      }
      // same action, new person with the verb: "text Dad too" / "call Sarah as well" (keeps the message)
      if (fresh && c.person && (m = n.match(/^(?:and |also |now )?(call|ring|phone|text|message) ([a-z][a-z' -]{1,30}?) (?:too|as well|also)$/))) {
        var v2 = /call|ring|phone/.test(m[1]) ? 'call' : 'text', w2 = m[2].trim();
        if (!/^(her|him|them|it|that)$/.test(w2) && (!D.isContact || D.isContact(w2)))
          return { text: v2 + ' ' + w2 + (v2 === 'text' && c.person.message ? ' ' + c.person.message : ''), how: 'same_for' };
      }
      // same action, new person: "and Dad too" / "what about Sarah" / "Dad as well" — only if it's a contact and we weren't just chatting
      if (fresh && c.person && !(c.chat && c.chat > (c.personT || 0)) && (m = n.match(/^(?:and |also |what about |how about |now |same for |same to |do the same for )?([a-z][a-z' -]{1,30}?)(?: too| as well| also)?$/)) && /^(?:and |also |what about |how about |same |do the same)|(?: too| as well| also)$/.test(n)) {
        var who = m[1].replace(/^(?:to |for )/, '').trim();
        if (who && !/^(it|that|this|them|her|him|tomorrow|today|tonight|later)$/.test(who) && who.split(' ').length <= 3 && (!D.isContact || D.isContact(who)))
          return { text: c.person.intent + ' ' + who + (c.person.intent === 'text' && c.person.message ? ' ' + c.person.message : ''), how: 'same_for' };
      }
      // what about <time> after an alarm
      if (fresh && c.timeish === 'alarm' && (m = n.match(/^(?:what about|how about|make it|change it to|actually|no,? make it)\s+(.+)$/)) && /\d|o'?clock|noon|midnight|am|pm|half|quarter/.test(m[1]))
        return { text: 'set an alarm for ' + m[1], how: 'alarm_change' };
      if (fresh && c.timeish === 'timer' && (m = n.match(/^(?:what about|how about|make it|change it to|actually)\s+(.+)$/)) && /\d|minute|hour|second|half/.test(m[1]))
        return { text: 'set a timer for ' + m[1], how: 'timer_change' };
      // world-knowledge follow-ups ("what about tomorrow", "and in Paris?", "why?", "tell me more") → assistant with the conversation so far
      if (/^(?:what|how) about\b|^and (?:in|for|on|at|what|why|how|when|where)\b|^(?:why|how come|really|tell me more|go on|explain that|what do you mean|like what|such as)\??$|\b(?:it|that|they|those|this)\b.*\?$/.test(n)) return { chat: true };
      return null;
    };
    /** The answer to a clarifying question with choices (e.g. "volume"). */
    D.pick = function (answer, choices) {
      var n = norm(answer);
      for (var k in choices) if (n.indexOf(k) >= 0) return choices[k];
      if (/sound|music|loud/.test(n) && choices.volume) return choices.volume;
      if (/screen|light|bright/.test(n) && choices.brightness) return choices.brightness;
      return null;
    };
    return D;
  }
  var api = { create: create, norm: norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PilotDialog = api;
})(this);
