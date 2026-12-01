/* Wonder Assistant for iPhone 1.1 — the "mind": parity with Android 2.12 where iOS allows.
   - Step-by-step reasoning for hard questions (cloud), hidden but shown on request ("how did you work that out") and in a fold-out.
   - Memory that offers to remember useful facts, recalls by topic, and summarizes the conversation.
   - Answers with numbered sources (Wikipedia / DuckDuckGo from the browser, answered by your cloud AI, or quoted on-device).
   Helpers below are shared with the Android app's mind.js (same wording and detectors). */
(function (root) {
  'use strict';
  // ---------- text helpers
  function stripThink(t) {
    var thought = '';
    var a = String(t || '').replace(/<think>([\s\S]*?)(?:<\/think>|$)/gi, function (_, x) { thought += x.trim() + '\n'; return ''; });
    if (/<\/think>/i.test(a)) { var k = a.toLowerCase().lastIndexOf('</think>'); thought += a.slice(0, k); a = a.slice(k + 8); }
    return { answer: a.trim(), thought: thought.trim() };
  }
  function speakable(t) {
    return String(t || '').replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').replace(/\s*\[(?:\d+(?:,\s*)?)+\]/g, '').replace(/\*\*|__|`+/g, '')
      .replace(/^#+\s*/gm, '').replace(/https?:\/\/\S+/g, '').replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '').replace(/\s+([.,!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
  }
  /** Visible text of a growing stream: complete <think> blocks removed, cut at an unclosed one or a half-typed tag. */
  function visibleNow(full) {
    var v = String(full).replace(/<think>[\s\S]*?<\/think>/gi, '');
    var o = v.search(/<think>/i); if (o >= 0) v = v.slice(0, o);
    var lt = v.lastIndexOf('<'); if (lt >= 0 && lt > v.length - 8 && !/>/.test(v.slice(lt))) v = v.slice(0, lt);
    return v.replace(/^\s+/, '');
  }
  /** Index just after the last sentence end in s (".", "!", "?", "…" or a line break followed by space), or -1. */
  function lastBoundary(s) {
    var re = /[.!?…](?:["”’')\]]*)(?=\s)|\n/g, m, b = -1;
    while ((m = re.exec(s))) b = m.index + m[0].length;
    return b;
  }
  function domain(u) { var m = String(u || '').match(/^https?:\/\/(?:www\.)?([^\/?#]+)/); return m ? m[1] : String(u || ''); }

  // ---------- questions that deserve step-by-step thinking
  var HARD = /^(?:why|how come|explain(?! (?:my|the|this) screen)|compare|what(?:'s| is) the difference|what would happen|what happens if|should i|is it better|help me (?:plan|decide|figure out|work out|think|choose)|plan (?:a|an|my|the)|work out|figure out|solve|prove|calculate how|how (?:many|much|long) would|how should i|what(?:'s| is) the best way|which (?:is|would be|should i)|pros and cons|think (?:step by step|it through|hard|carefully)|reason (?:it|this) out)\b/;
  function isHard(s) {
    if (/^(?:think (?:step by step|hard|carefully|it through)|reason (?:it|this) out|step by step)\b/.test(s)) return true;
    return HARD.test(s) && s.split(' ').length >= 5;
  }
  var FACTUAL = /^(?:who|what|when|where|which|how (?:many|much|old|tall|big|far|long))\b|\b(?:latest|current|today'?s|this week|news|price of|population|capital of|president|ceo of|score|release date|stock)\b/;

  // ---------- memory: suggest, topics
  var SUGGEST = /^(?:(?:you know,? |by the way,? |btw,? |fyi,? )?(my (?:favou?rite [a-z ]+|birthday|anniversary|wife|husband|partner|girlfriend|boyfriend|son|daughter|kids?|children|mom|mum|mother|dad|father|brother|sister|grandma|grandmother|grandpa|grandfather|boss|best friend|doctor|dentist|dog|cat|pet|car|blood type|allerg(?:y|ies)|address|work address|shoe size|size)(?:'s name)? (?:is|are|was) .{2,80})|(i(?:'m| am) allergic to .{2,60})|(i live (?:in|at|on|near) .{2,60})|(i work (?:at|for|as|in) .{2,60})|(i(?:'m| am) (?:a )?(?:vegetarian|vegan|pescatarian|gluten.free|lactose intolerant|diabetic|left.handed|teacher|nurse|doctor|student|engineer|developer|programmer))|(i (?:don'?t|do not|never) (?:eat|drink) .{2,40}))[.!]?$/i;
  var TOPICS = {
    family: /\b(wife|husband|partner|girlfriend|boyfriend|son|daughter|kids?|children|child|mom|mum|mother|dad|father|brother|sister|grand\w*|family|aunt|uncle|cousin|niece|nephew|baby)\b/,
    work: /\b(work|job|boss|office|company|colleague|teacher|nurse|doctor|student|engineer|developer|programmer|career|meeting)\b/,
    food: /\b(food|eat|drink|allerg\w*|vegetarian|vegan|pescatarian|gluten|lactose|favou?rite (?:food|meal|drink|restaurant|dish|snack|dessert)|coffee|tea|pizza)\b/,
    health: /\b(allerg\w*|doctor|dentist|medic\w*|blood|diabetic|health|pill|vitamin|gym|run)\b/,
    pets: /\b(dog|cat|pet|puppy|kitten|fish|bird|hamster)\b/,
    home: /\b(live|address|home|house|flat|apartment|neighbou?r|city|town)\b/,
    car: /\b(car|park\w*|drive|vehicle)\b/,
    likes: /\b(favou?rite|like|love|prefer|hate|enjoy)\b/,
    dates: /\b(birthday|anniversary|born|wedding)\b/
  };
  function topicRe(t) {
    t = String(t || '').toLowerCase().replace(/^(?:my|the|our) /, '').trim();
    for (var k in TOPICS) if (k === t || (k === 'family' && /famil|relatives/.test(t)) || (k === 'work' && /job|career|office/.test(t)) || (k === 'food' && /food|eat|diet/.test(t)) || (k === 'pets' && /pet|animal/.test(t)) || (k === 'home' && /home|house|where i live/.test(t)) || (k === 'likes' && /like|favou?rite|preference/.test(t)) || (k === 'dates' && /date|birthday/.test(t))) return TOPICS[k];
    var words = t.split(/\s+/).filter(function (w) { return w.length > 2; }).map(function (w) { return w.replace(/s$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
    return words.length ? new RegExp('\\b(?:' + words.join('|') + ')') : null;
  }


  function norm(t) { return (root.PPBrain && root.PPBrain.norm) ? root.PPBrain.norm(t) : String(t || '').toLowerCase().replace(/[?.!,]+$/g, '').replace(/\s+/g, ' ').trim(); }
  var EXPLAIN = /^(?:how did you (?:work|figure) (?:that|it) out|show (?:me )?your (?:reasoning|working|work|thinking)|explain your (?:reasoning|answer|thinking)|walk me through (?:it|that|your reasoning)|why do you (?:say|think) (?:that|so))$/;
  var SUMMARY = /^(?:summari[sz]e|recap|sum up|give me a (?:summary|recap) of)(?: (?:our|this|the|today'?s))? (?:conversation|chat|discussion|talk)(?: so far)?$|^what (?:have|did) we (?:talk(?:ed)?|discuss(?:ed)?|chat(?:ted)?) about(?: so far| today)?$/;
  var RECALL = /^what do you (?:know|remember) about (?:my |our )?(.+)$/;
  var GROUND = [/^(.+?),?\s+with (?:sources|citations|links)$/i, /^fact[- ]?check:?\s+(.+)$/i, /^(?:search|check) (?:the web|online) (?:for |about )?(.+)$/i];

  function create(brain) {
    var st = { thought: '', thoughtQ: '' };
    function now() { return Date.now(); }
    function mem() { return brain.mem.read(); }
    function you(f) { return brain.you ? brain.you(f) : f; }
    function hist(n) { return (brain.hist ? brain.hist() : []).slice(-(n || 12)); }
    function cloud(env) { try { return !!(env.cloudOn && env.cloudOn()); } catch (e) { return false; } }
    function failLine(r) {
      var m = r && r.msg ? String(r.msg) : '';
      return (m || 'I couldn\u2019t reach your cloud AI.') + ' I\u2019ll stick to my on-device brain for now.';
    }

    function addFact(f) { var m = mem(); m.facts.push({ f: f, t: now() }); brain.mem.write(m); }
    function suggest(raw, env) {
      if (env.memOn && !env.memOn()) return false;
      var m = String(raw).trim().match(SUGGEST); if (!m) return false;
      var fact = (m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || '').trim().replace(/[.!]+$/, ''); if (!fact) return false;
      var low = fact.toLowerCase();
      if (mem().facts.some(function (x) { return String(x.f).toLowerCase() === low; })) { env.say('I know, you told me ' + you(fact) + '.'); return true; }
      var f2 = fact.replace(/\b(called|named|name is|name's) ([a-z])/g, function (_, k, c) { return k + ' ' + c.toUpperCase(); });
      env.confirm('Nice to know. Want me to remember that ' + you(f2) + '?', function () { addFact(f2); env.say('Okay, I\u2019ll remember that ' + you(f2) + '.'); }, function () { env.say('Okay, I won\u2019t keep it.'); });
      return true;
    }
    function recallTopic(topic, env) {
      topic = String(topic || '').replace(/\?$/, '').trim();
      if (!topic || /^(?:me|myself|us)$/.test(topic)) return false;
      var re = topicRe(topic); if (!re) return false;
      var hits = mem().facts.filter(function (x) { return re.test(String(x.f).toLowerCase()); });
      if (!hits.length) { env.say('I don\u2019t remember anything about your ' + topic + ' yet. Tell me and I\u2019ll offer to keep it.'); return true; }
      env.say('Here\u2019s what I know about your ' + topic + ': ' + hits.slice(-6).map(function (x) { return you(x.f); }).join('; ') + '.');
      return true;
    }

    function reason(raw, env) {
      var msgs = [{ role: 'system', content: brain.sys() + '\nThis needs careful thought: first reason step by step inside <think>...</think> (the user won\u2019t see it unless they ask), then give the final answer in at most 4 short spoken sentences, no markdown.' }]
        .concat(hist(12)).concat([{ role: 'user', content: String(raw) }]);
      env.cloudStream(msgs, 1200, function (r) {
        if (!r.ok) { env.say(failLine(r)); return; }
        var cut = stripThink(r.text);
        st.thought = cut.thought; st.thoughtQ = raw;
        env.sayRich(cut.answer || 'I thought about it but couldn\u2019t reach an answer.', { thought: cut.thought });
      }, { think: true });
      return true;
    }
    function explain(env) {
      if (!st.thought) { env.say('That one didn\u2019t need step-by-step thinking, so there\u2019s nothing more to show. Ask me something harder, like \u201cshould I lease or buy a car?\u201d'); return true; }
      env.sayRich('Here\u2019s how I worked it out. ' + st.thought.replace(/\s+/g, ' ').slice(0, 900), {});
      return true;
    }

    function srcBlock(hits) {
      return hits.map(function (h, i) { return '[' + (i + 1) + '] ' + h.title + ' (' + domain(h.url) + '): ' + String(h.text || '').replace(/\s+/g, ' ').slice(0, 700); }).join('\n');
    }
    function grounded(q, env) {
      if (env.webOn && !env.webOn()) { env.say('Web lookups are off. Turn on Web on the Assistant tab and ask again.'); return true; }
      if (env.live) env.live('Checking sources\u2026');
      env.search(q).then(function (hits) {
        hits = (hits || []).filter(function (h) { return h && h.text; }).slice(0, 4);
        if (!hits.length) { env.say('I couldn\u2019t get sources for that from the browser (some sites block it). I\u2019ll open a web search instead.'); if (env.openSearch) env.openSearch(q); return; }
        if (cloud(env)) {
          var msgs = [{ role: 'system', content: brain.sys() + '\nWeb results:\n' + srcBlock(hits) + '\nAnswer the question using only these results in 2-3 short sentences, and cite them like [1]. If they don\u2019t answer it, say so.' }, { role: 'user', content: String(q) }];
          env.cloudStream(msgs, 400, function (r) {
            if (!r.ok) { env.sayRich('According to ' + (hits[0].source || domain(hits[0].url)) + ': ' + trimTo(hits[0].text, 320) + ' [1]', { sources: hits }); return; }
            var cut = stripThink(r.text);
            env.sayRich(cut.answer, { sources: hits });
          });
        } else env.sayRich('According to ' + (hits[0].source || domain(hits[0].url)) + ': ' + trimTo(hits[0].text, 320) + ' [1]', { sources: hits });
      }, function () { env.say('The lookup failed. Check your connection and try again.'); });
      return true;
    }
    function trimTo(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 10).replace(/\s+\S*$/, '') + '\u2026' : t; }

    function summarize(env) {
      var turns = (env.turns ? env.turns() : []).filter(function (x) { return !SUMMARY.test(norm(x.text)); }).slice(-40);
      var users = turns.filter(function (x) { return x.who === 'me'; });
      if (!users.length) { env.say('We haven\u2019t really talked yet. What\u2019s on your mind?'); return true; }
      var local = function () {
        var topics = users.slice(-6).map(function (x) { return trimTo(x.text, 50); });
        env.say('We talked about: ' + topics.join('; ') + '.');
      };
      if (!cloud(env)) { local(); return true; }
      var tr = turns.map(function (x) { return (x.who === 'me' ? 'User: ' : 'Assistant: ') + trimTo(x.text, 300); }).join('\n');
      env.cloudStream([{ role: 'system', content: 'Summarize this conversation for the user in 2-3 short spoken sentences, starting with \u201cWe talked about\u201d. No markdown.' }, { role: 'user', content: tr }], 220, function (r) {
        if (!r.ok) { local(); return; }
        env.say(stripThink(r.text).answer);
      });
      return true;
    }

    function handle(raw, env) {
      var s = norm(raw), m;
      if (EXPLAIN.test(s)) return explain(env);
      if (SUMMARY.test(s)) return summarize(env);
      if ((m = s.match(RECALL)) && recallTopic(m[1], env)) return true;
      for (var i = 0; i < GROUND.length; i++) if ((m = String(raw).trim().replace(/[?.!]+$/, '').match(GROUND[i]))) return grounded(m[1], env);
      if (!/^remember\b/.test(s) && suggest(raw, env)) return true;
      if (cloud(env) && (!env.think || env.think()) && isHard(s)) return reason(raw, env);
      if (cloud(env) && env.ground && env.ground() && FACTUAL.test(s) && !isHard(s)) return grounded(raw, env);
      return false;
    }
    return { handle: handle, reason: reason, grounded: grounded, summarize: summarize, suggest: suggest, recallTopic: recallTopic, explain: explain, state: function () { return { thought: st.thought }; } };
  }

  root.WonderMind = { create: create, stripThink: stripThink, speakable: speakable, visibleNow: visibleNow, isHard: isHard, SUGGEST: SUGGEST, topicRe: topicRe, domain: domain };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WonderMind;
})(typeof window !== 'undefined' ? window : this);
