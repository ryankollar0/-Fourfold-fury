/* Wonder Assistant 2.12 — the "mind": the parts that need a big model.
   - Cloud agent with the user's own key: streaming replies spoken sentence by sentence, tool/function calling mapped to the
     app's phone commands (risky steps still confirmed by brain.startPlan), long context with rolling summaries, memory facts.
   - Vision: "what am I looking at?" (camera) and "explain my screen" (screenshot): cloud vision, or the offline SmolVLM2 model,
     or honest on-device basics (brightness / colours) plus the screen's own text.
   - Step-by-step reasoning for hard questions (cloud, or Qwen3 thinking on the phone), hidden but explainable on request.
   - Smarter memory: suggests remembering useful facts, recalls by topic, summarizes long chats.
   - Web-grounded answers with numbered sources.
   brain.js stays first for fast commands; when nothing here applies, everything works exactly as in 2.11. */
(function (root) {
  'use strict';
  function J(s) { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch (e) { return null; } }
  var waits = {}, seq = 0;
  function rid(p) { return p + (++seq) + '_' + Date.now(); }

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

  // ---------- tools the cloud model may call (each maps to a phone command the app already understands)
  var TOOLS = [
    { name: 'phone_command', description: 'Do something on the phone using one plain-English command, worded the way the user would say it to the assistant. Examples: "set a timer for 10 minutes", "set an alarm for 7 am", "remind me at 6 pm to call the bank", "turn on the flashlight", "open Spotify", "play some jazz", "navigate to the airport", "add milk to my shopping list", "note buy stamps", "turn on do not disturb", "take a photo", "what\'s my battery". Use one call per action. Texts, calls, deletions and anything that costs money are confirmed with the user by the app first.', parameters: { type: 'object', properties: { command: { type: 'string', description: 'One command in plain English' } }, required: ['command'] } },
    { name: 'set_timer', description: 'Start a countdown timer.', parameters: { type: 'object', properties: { minutes: { type: 'number' }, label: { type: 'string' } }, required: ['minutes'] } },
    { name: 'set_reminder', description: 'Set a reminder at a time.', parameters: { type: 'object', properties: { what: { type: 'string' }, when: { type: 'string', description: 'e.g. "at 6 pm", "tomorrow at 9 am", "in 20 minutes"' } }, required: ['what', 'when'] } },
    { name: 'send_text', description: 'Send a text message (the user confirms first).', parameters: { type: 'object', properties: { to: { type: 'string' }, message: { type: 'string' } }, required: ['to', 'message'] } },
    { name: 'make_call', description: 'Phone someone (the user confirms first).', parameters: { type: 'object', properties: { contact: { type: 'string' } }, required: ['contact'] } },
    { name: 'open_app', description: 'Open an app on the phone.', parameters: { type: 'object', properties: { app: { type: 'string' } }, required: ['app'] } },
    { name: 'remember_fact', description: 'Save a useful fact the user told you about themselves (only when they want it remembered or it is clearly useful later).', parameters: { type: 'object', properties: { fact: { type: 'string', description: 'In the user\'s words, e.g. "my sister is called Anna"' } }, required: ['fact'] } },
    { name: 'recall_memory', description: 'Look up facts the user asked you to remember, by topic.', parameters: { type: 'object', properties: { topic: { type: 'string' } } } },
    { name: 'web_search', description: 'Search the web for current facts. Returns results with links; cite them like [1].', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'read_screen', description: 'Read the text that is on the phone screen right now (needs the accessibility service).', parameters: { type: 'object', properties: {} } },
    { name: 'read_notifications', description: 'Read the phone\'s current notifications (needs notification access).', parameters: { type: 'object', properties: {} } }
  ];
  var INFO = /^(recall_memory|web_search|read_screen|read_notifications|remember_fact)$/;
  function toolCommand(name, a) {
    a = a || {};
    switch (name) {
      case 'phone_command': return String(a.command || '').trim();
      case 'set_timer': { var mn = +a.minutes; if (!(mn > 0)) return ''; return 'set a timer for ' + (mn < 1 ? Math.round(mn * 60) + ' seconds' : (mn % 1 ? mn : Math.round(mn)) + (mn === 1 ? ' minute' : ' minutes')); }
      case 'set_reminder': return a.what ? 'remind me ' + String(a.when || '').trim() + ' to ' + String(a.what).replace(/^to /i, '').trim() : '';
      case 'send_text': return a.to && a.message ? 'text ' + a.to + ' ' + a.message : '';
      case 'make_call': return a.contact ? 'call ' + a.contact : '';
      case 'open_app': return a.app ? 'open ' + a.app : '';
    }
    return '';
  }

  // ------------------------------------------------------------------ one mind per brain
  function create(B) {
    var st = { thought: '', thoughtQ: '', summary: null, sugg: null };
    function now() { return B.now(); }
    function cloud(env) { return B.cloudOn(env) && env.N && !!env.N.cloudStream; }
    function cstate(env) { try { return J(env.N.cloudState()) || {}; } catch (e) { return {}; } }
    function localReady(env) { try { var s = J(env.N.llmState ? env.N.llmState() : null); return !!(s && s.lib && s.models && s.models.some(function (m) { return m.ready && m.kind !== 'vision' && m.id === s.active; })) ? s : null; } catch (e) { return null; } }
    function visionLocal(env) { try { var s = J(env.N.llmState ? env.N.llmState() : null); return !!(s && s.vision); } catch (e) { return false; } }
    function summary() { var m = B.memRead(); return m.summary || ''; }
    function sysFull(extra) {
      var s = summary();
      return B.sys() + (s ? '\nEarlier in your conversations (summary): ' + s : '') + (extra ? '\n' + extra : '');
    }
    // cloud turns (st.hist) + the on-device turns (st.log: timers, maths, small talk…) in time order, so the cloud sees the whole chat
    function history(n, cur) {
      var h = B.st.hist.map(function (x) { return { role: x.role, content: String(x.content), at: x.at || 0 }; });
      var key = function (x) { return x.role + '|' + String(x.content).slice(0, 200); }, seen = {};
      h.forEach(function (x) { seen[key(x)] = 1; });
      var lg = (B.st.log || []).filter(function (x) { return now() - x.at < 3 * 3600000 && !seen[key(x)]; });
      var all = h.concat(lg).map(function (x, i) { x.i = i; return x; }).sort(function (a, b) { return (a.at - b.at) || (a.i - b.i); });
      var last = all[all.length - 1];
      if (cur && last && last.role === 'user' && String(cur).slice(0, 200).toLowerCase() === last.content.slice(0, 200).toLowerCase()) all.pop();
      return all.slice(-(n || 24)).map(function (x) { return { role: x.role, content: x.content }; });
    }

    // ---------- speaking a stream sentence by sentence
    function streamer(env, o) {
      o = o || {};
      var sp = { full: '', sent: 0, spoke: false, chunks: 0 };
      sp.push = function (piece) {
        sp.full += piece; if (o.silent || !env.stream) return;
        var vis = visibleNow(sp.full), rest = vis.slice(sp.sent), b = lastBoundary(rest), min = sp.chunks ? 60 : 24;
        if (b > 0 && b >= min) { var t = speakable(rest.slice(0, b)); sp.sent += b; if (t) { env.stream.chunk(t, !sp.spoke); sp.spoke = true; sp.chunks++; } }
      };
      /** End: shows `show` and speaks whatever wasn't spoken yet. */
      sp.end = function (answer, show, url) {
        var spoken = speakable(answer);
        if (env.stream && sp.spoke) {
          var vis = speakable(visibleNow(sp.full).slice(sp.sent));
          // the final answer can differ from the raw stream (tool rounds); speak only the unspoken tail of the same text
          var tail = spoken.indexOf(speakable(visibleNow(sp.full).slice(0, sp.sent))) === 0 ? vis : '';
          env.stream.done(show || answer, tail, spoken, url);
        } else if (env.sayShow) env.sayShow(show || answer, spoken, url);
        else env.say(spoken || show);
      };
      return sp;
    }

    // ---------- cloud requests
    function send(env, req, w) {
      var id = rid('m'); w.env = env; w.mind = api; w.t0 = now(); waits[id] = w;
      if (env.busy0) env.busy0(true);
      env.N.cloudStream(id, JSON.stringify(req)); return id;
    }
    function fail(w, d) {
      var env = w.env;
      if (w.onFail && w.onFail(d)) return;
      var why = d && d.error === 'auth' ? 'The AI service refused your key' : d && d.error === 'quota' ? 'The AI service says you\'re over your quota' : 'I couldn\'t reach the cloud AI';
      // a hard question needs real thinking: small talk would be a non-answer, so be honest instead
      if (w.user && w.kind === 'agent' && isHard(B.norm(w.user)) && !localReady(env)) { env.say(why + ', and that one needs real thinking. Ask me again when you\'re online, or download an offline brain in the Assistant tab.'); return; }
      if (d && (d.error === 'auth' || d.error === 'quota')) { env.say(d.msg + ' I\'ll stick to my on-device brain for now.'); return; }
      // with an offline brain downloaded, it answers on the phone; otherwise say so plainly (small talk would be a non-answer)
      if (localReady(env) && env.offline && w.user && env.offline(w.user, d, 'chat')) return;
      env.say(why + '. I\'ll stick to my on-device brain for now, so ask me something simpler or try again in a bit.');
    }

    /** The main conversation turn with tools: chat + actions in one. */
    function agent(text, env, o) {
      if (!cloud(env)) return false;
      o = o || {};
      var hard = o.hard || isHard(B.norm(text));
      var extra = 'You can act on the phone with the tools: use them for actions instead of describing them, one call per action, and never say something is done before a tool did it (the app will confirm texts, calls, deletions and purchases with the user). For questions and chat just answer. Use web_search for current events, prices, scores or anything after your training data, and cite sources like [1].' +
        (hard ? '\nThis needs careful thought: first reason step by step inside <think>...</think> (the user won\'t hear it), then give the final answer in at most 4 short spoken sentences.' : '');
      var msgs = [{ role: 'system', content: sysFull(extra) }].concat(history(o.ctxTurns || 24, text));
      msgs.push({ role: 'user', content: String(text) });
      var w = { kind: 'agent', user: text, msgs: msgs, round: 0, actions: [], sources: [], hard: hard, sp: streamer(env), env: env };
      send(env, { messages: msgs, tools: TOOLS, maxTok: hard ? 1400 : 500, temp: hard ? 0.3 : 0.6 }, w);
      if (env.live) env.live(hard ? 'Thinking it through…' : 'Thinking…');
      return true;
    }
    function agentDone(w, d) {
      var env = w.env, calls = d.tools || [];
      var cut = stripThink(d.text || ''); if (cut.thought) { st.thought = cut.thought; st.thoughtQ = w.user; }
      if (calls.length && w.round < 3) {
        var results = [], pendingAsync = 0, needNext = false;
        calls.forEach(function (c) {
          var a = J(c.args) || {}, out;
          if (INFO.test(c.name)) {
            needNext = true;
            if (c.name === 'web_search') { pendingAsync++; webSearch(env, a.query || w.user, function (r) { var t = sourcesBlock(r, w.sources); results.push({ c: c, out: t || 'No results.' }); if (--pendingAsync === 0) next(); }); return; }
            out = infoTool(env, c.name, a);
          } else {
            var cmd = toolCommand(c.name, a);
            if (cmd && (!env.valid || env.valid(cmd) || c.name !== 'phone_command')) { w.actions.push(cmd); out = 'Queued: "' + cmd + '". It runs right after your reply' + (B.RISKY.test(cmd) ? ', once the user confirms.' : '.'); }
            else out = cmd ? 'The phone doesn\'t understand "' + cmd + '". Tell the user what you can do instead.' : 'Missing details.';
          }
          results.push({ c: c, out: out });
        });
        function next() {
          if (!needNext && !pendingAsync) { finishAgent(w, cut.answer); return; }
          w.round++;
          w.msgs.push({ role: 'assistant', content: d.text || '', tool_calls: calls.map(function (c) { return { id: c.id, name: c.name, args: c.args || '{}' }; }) });
          calls.forEach(function (c) { var r = results.filter(function (x) { return x.c === c; })[0]; w.msgs.push({ role: 'tool', tool_call_id: c.id, content: String(r ? r.out : 'done').slice(0, 6000) }); });
          w.sp.full += ' '; w.sp.sent = Math.min(w.sp.sent, visibleNow(w.sp.full).length);
          var nw = { kind: 'agent', user: w.user, msgs: w.msgs, round: w.round, actions: w.actions, sources: w.sources, hard: w.hard, sp: w.sp, prefix: (w.prefix || '') + (cut.answer ? cut.answer + ' ' : '') };
          send(env, { messages: w.msgs, tools: TOOLS, maxTok: w.hard ? 1400 : 500, temp: 0.5 }, nw);
        }
        if (!pendingAsync) next();
        return;
      }
      if (calls.length) calls.forEach(function (c) { var cmd = toolCommand(c.name, J(c.args) || {}); if (cmd) w.actions.push(cmd); });
      finishAgent(w, cut.answer);
    }
    function finishAgent(w, answer) {
      var env = w.env, full = ((w.prefix || '') + (answer || '')).trim(), acts = w.actions.filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 8);
      if (!full && acts.length) full = acts.length === 1 ? 'On it.' : 'Okay, ' + acts.length + ' steps.';
      if (!full) full = 'Hmm, I\'m not sure.';
      var show = full + (w.sources.length ? '\n\nSources: ' + w.sources.map(function (s, i) { return '[' + (i + 1) + '] ' + domain(s.url); }).join('  ') : '');
      B.api.noteChat(w.user, full); compact(env);
      if (acts.length && (acts.length > 1 || acts.some(function (x) { return B.RISKY.test(x); })))  /* several steps, or a risky one: show the plan and ask first */ { w.sp.end(full, show); setTimeout(function () { B.startPlan(acts, env, null, true); }, 400); return; }
      w.sp.end(full, show, w.sources[0] ? w.sources[0].url : '');
      if (acts.length) setTimeout(function () { B.runPlan(acts, env); }, 500);
    }
    function infoTool(env, name, a) {
      var N = env.N || {};
      if (name === 'remember_fact') { if (env.memOn && !env.memOn()) return 'Memory is off; not saved.'; addFact(a.fact); return 'Saved.'; }
      if (name === 'recall_memory') { var f = factsAbout(a.topic); return f.length ? f.join('\n') : 'Nothing saved about that.'; }
      if (name === 'read_screen') { var o = N.screenRead ? J(N.screenRead()) : null, it = (o && (o.items || o.nodes)) || []; if (!o || o.error || !it.length) return 'Screen reading is off (needs the accessibility service).'; return ('App: ' + (o.app || o.label || o.pkg || '?') + '\n' + it.map(function (x) { return (x.role === 'button' ? '[button] ' : '') + (x.t || ''); }).filter(Boolean).join('\n')).slice(0, 5000); }
      if (name === 'read_notifications') { var r = N.ability ? J(N.ability('notif_list', '{}')) : null; if (!r || r.need || !r.items) return 'Notification access is off.'; return JSON.stringify(r.items.slice(0, 25).map(function (x) { return { app: x.app, title: x.title, text: String(x.text || '').slice(0, 200) }; })); }
      return 'Unknown tool.';
    }

    // ---------- memory
    function addFact(f) {
      f = String(f || '').trim().replace(/[.!]+$/, ''); if (!f) return;
      var m = B.memRead(), low = f.toLowerCase();
      if (/^my name is /i.test(f)) { m.name = f.replace(/^my name is /i, '').replace(/^\w/, function (c) { return c.toUpperCase(); }); B.memWrite(m); return; }
      var kre = /^my ([a-z' ]+?)(?:'s name)? (?:is|are|was)\b/, key = (low.match(kre) || [])[1];
      if (key) m.facts = m.facts.filter(function (x) { return (x.f.toLowerCase().match(kre) || [])[1] !== key; });
      if (!m.facts.some(function (x) { return x.f.toLowerCase() === low; })) m.facts.push({ f: f.replace(/^i\b/, 'I'), t: now(), auto: true });
      B.memWrite(m);
    }
    function factsAbout(topic) {
      var m = B.memRead(), re = topic ? topicRe(topic) : null, out = [];
      if (!topic || /^(?:me|myself|everything|all|anything)$/i.test(String(topic).trim())) { if (m.name) out.push('Your name is ' + m.name); return out.concat(m.facts.map(function (x) { return B.you(x.f); })); }
      m.facts.forEach(function (x) { if (re && re.test(x.f.toLowerCase())) out.push(B.you(x.f)); });
      return out;
    }
    function suggest(raw, env) {
      if (env.memOn && !env.memOn()) return false;
      var m = String(raw).trim().match(SUGGEST); if (!m) return false;
      var fact = (m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || m[7] || '').trim().replace(/[.!]+$/, '');
      if (!fact) return false;
      var mem = B.memRead(), low = fact.toLowerCase();
      if (mem.facts.some(function (x) { return x.f.toLowerCase() === low; }) || (/^my name is/i.test(fact) && mem.name && low.indexOf(mem.name.toLowerCase()) > 0)) { env.say('I know, you told me ' + B.you(fact) + '.'); return true; }
      var f2 = fact.replace(/\b(called|named|name is|name's) ([a-z])/g, function (_, k, c) { return k + ' ' + c.toUpperCase(); });
      env.confirm('Nice to know. Want me to remember that ' + B.you(f2) + '?', function () { addFact(f2); env.say('Okay, I\'ll remember that ' + B.you(f2) + '.'); }, function () { env.say('Okay, I won\'t keep it.'); });
      return true;
    }
    function recallTopic(topic, env) {
      var f = factsAbout(topic), t = String(topic || '').trim();
      if (!f.length) { env.say(!t || /^(?:me|myself)$/i.test(t) ? 'You haven\'t told me anything to remember yet. Say “remember that …” any time.' : 'You haven\'t told me anything about ' + t.replace(/^my /i, 'your ') + ' yet.'); return true; }
      var head = !t || /^(?:me|myself)$/i.test(t) ? 'Here\'s what I know about you: ' : 'Here\'s what I know about ' + t.replace(/^my /i, 'your ').replace(/^(?!your |the )/, 'your ') + ': ';
      env.say(head + f.slice(0, 6).join('; ') + (f.length > 6 ? '; and ' + (f.length - 6) + ' more in the memory card.' : '.'));
      return true;
    }
    /** Long chats: keep the last turns verbatim and fold older ones into a short summary (cloud, or a simple local one). */
    function compact(env) {
      var h = B.st.hist; if (h.length <= 30) return;
      var old = h.splice(0, h.length - 20), prev = summary();
      var local = localSummary(old, prev);
      var m = B.memRead(); m.summary = local; B.memWrite(m);
      if (cloud(env)) {
        var msgs = [{ role: 'system', content: 'Update the running summary of a conversation between a user and their phone assistant. Keep facts, decisions, open questions and the user\'s preferences. At most 90 words, plain text.' }, { role: 'user', content: (prev ? 'Summary so far: ' + prev + '\n' : '') + 'New turns:\n' + old.map(function (x) { return x.role + ': ' + x.content; }).join('\n').slice(0, 8000) }];
        send(env, { messages: msgs, maxTok: 200, stream: false }, { kind: 'summ', quiet: true });
      }
    }
    function localSummary(turns, prev) {
      var topics = turns.filter(function (x) { return x.role === 'user'; }).map(function (x) { return String(x.content).replace(/[?.!]+$/, '').slice(0, 60); });
      var s = (prev ? prev + ' ' : '') + 'Talked about: ' + topics.slice(-8).join('; ') + '.';
      return s.length > 700 ? s.slice(s.length - 700) : s;
    }
    function summarizeChat(env) {
      var h = B.st.hist.length ? B.st.hist : (B.st.log || []).filter(function (x) { return now() - x.at < 6 * 3600000 && !/^(?:summari[sz]e|recap|sum up|what (?:have|did) we)/i.test(x.content); }), prev = summary();
      if (!h.length && !prev) { env.say('We haven\'t really talked yet. What\'s on your mind?'); return true; }
      if (cloud(env)) {
        var msgs = [{ role: 'system', content: 'Summarize this conversation between the user and you (their phone assistant) in 2-3 short spoken sentences: the main topics, anything decided, anything still open. Speak to the user ("we talked about…").' }, { role: 'user', content: (prev ? 'Earlier summary: ' + prev + '\n' : '') + h.map(function (x) { return x.role + ': ' + x.content; }).join('\n').slice(-9000) }];
        send(env, { messages: msgs, maxTok: 220 }, { kind: 'say', user: '', sp: streamer(env), onFail: function () { env.say(localRecap(h, prev)); return true; } });
        return true;
      }
      env.say(localRecap(h, prev)); return true;
    }
    function localRecap(h, prev) {
      var u = h.filter(function (x) { return x.role === 'user'; }).map(function (x) { return String(x.content).replace(/[?.!]+$/, ''); });
      if (!u.length) return prev ? 'Earlier, ' + prev.replace(/^Talked about: /, 'we talked about: ') : 'We haven\'t really talked yet.';
      return 'So far we talked about ' + (u.length > 1 ? u.slice(-5, -1).join(', ') + ' and ' + u[u.length - 1] : u[0]) + '.';
    }

    // ---------- web-grounded answers
    function webSearch(env, q, cb) {
      var N = env.N || {};
      if (!N.webGround) { cb({}); return; }
      var id = rid('mw'); waits[id] = { kind: 'web', cb: cb, env: env, mind: api };
      setTimeout(function () { if (waits[id]) { delete waits[id]; cb({ error: 'timeout' }); } }, 14000);
      N.webGround(id, String(q));
    }
    function sourcesBlock(r, sources) {
      r = r || {}; var lines = [];
      function add(title, url, text) { if (!url || sources.some(function (s) { return s.url === url; })) return; sources.push({ title: title, url: url }); lines.push('[' + sources.length + '] ' + title + ' (' + url + ')\n' + String(text || '').slice(0, 600)); }
      if (r.answer) add('Instant answer', /^https?:/.test(r.answerSource || '') ? r.answerSource : 'https://duckduckgo.com/?q=' + encodeURIComponent(r.query || ''), r.answer);
      if (r.wiki && r.wiki.url) add('Wikipedia: ' + r.wiki.title, r.wiki.url, r.wiki.extract);
      (r.news || []).slice(0, 3).forEach(function (n) { add(n.title, n.url, (n.source || '') + ' ' + (n.date || '')); });
      (r.results || []).slice(0, 5).forEach(function (x) { add(x.title, x.url, x.snippet); });
      return lines.join('\n\n');
    }
    function grounded(q, env) {
      if (env.live) env.live('Searching the web…');
      var w0 = { user: q, sources: [] };
      webSearch(env, q, function (r) {
        var block = sourcesBlock(r, w0.sources);
        if (!block) { if (r && r.error === 'offline') env.say('I\'m offline, so I can\'t check the web right now.'); else env.say('I couldn\'t find good sources for that.'); return; }
        var sysT = 'Answer the user\'s question using these web results. Cite the results you use like [1] or [2]. If they don\'t answer it, say so briefly. At most 3 short spoken sentences, no lists.\n\nWeb results (' + new Date(now()).toDateString() + '):\n' + block;
        var show = function (a) { return a + '\n\nSources: ' + w0.sources.slice(0, 5).map(function (s, i) { return '[' + (i + 1) + '] ' + domain(s.url); }).join('  '); };
        if (cloud(env)) {
          send(env, { messages: [{ role: 'system', content: sysFull(sysT) }].concat(history(8, q)).concat([{ role: 'user', content: q }]), maxTok: 350, temp: 0.2 },
            { kind: 'ground', user: q, sources: w0.sources, show: show, sp: streamer(env), onFail: function () { snippetAnswer(env, r, w0, show); return true; } });
          return;
        }
        if (localReady(env)) { localAsk(env, [{ role: 'system', content: sysT }, { role: 'user', content: q }], { maxTok: 220, show: show, user: q, sources: w0.sources }); return; }
        snippetAnswer(env, r, w0, show);
      });
      return true;
    }
    function snippetAnswer(env, r, w0, show) {
      var best = r.answer || (r.wiki && r.wiki.extract) || ((r.results || [])[0] || {}).snippet || '';
      best = String(best).split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
      var src = w0.sources[0] ? domain(w0.sources[0].url) : 'the web';
      var a = 'According to ' + src + ': ' + best + ' [1]';
      B.api.noteChat(w0.user, a);
      if (env.sayShow) env.sayShow(show(a), speakable(a), w0.sources[0] ? w0.sources[0].url : ''); else env.say(speakable(a));
    }

    // ---------- on-device model (Qwen3 thinks step by step when asked)
    function localAsk(env, msgs, o) {
      var s = localReady(env); if (!s || !env.N.llmGenerate) return false;
      o = o || {};
      var last = msgs[msgs.length - 1]; if (o.think) last.think = true;
      var id = rid('mL'); waits[id] = { kind: 'local', env: env, mind: api, user: o.user, show: o.show, sources: o.sources || [], sp: streamer(env), think: !!o.think };
      if (env.busy0) env.busy0(true);
      env.N.llmGenerate(id, JSON.stringify(msgs), o.maxTok || 200, o.temp == null ? 0.5 : o.temp);
      return true;
    }
    function reason(q, env) {
      if (cloud(env)) return agent(q, env, { hard: true });
      var s = localReady(env); if (!s) return false;
      var qwen3 = /^qwen3/.test(s.active || '');
      if (env.live) env.live('Thinking it through on the phone…');
      return localAsk(env, [{ role: 'system', content: 'You are Wonder, a careful, honest phone assistant. ' + (qwen3 ? 'Think it through, then answer in at most 4 short spoken sentences.' : 'Work through the problem step by step in a few short lines, then give the final answer on the last line starting with "So".') }, { role: 'user', content: String(q) }],
        { think: qwen3, maxTok: qwen3 ? 900 : 320, temp: 0.3, user: q });
    }

    // ---------- vision
    function look(env, q) {
      var N = env.N || {};
      if (!N.ability) return false;
      var id = rid('mv'), r = J(N.ability('look', JSON.stringify({ id: id })));
      if (!r) { env.say('I couldn\'t open the camera.'); return true; }
      if (r.need) { env.say('I need permission to use the camera for that. Say “allow camera” or open Wonder Assistant’s permissions.'); return true; }
      if (!r.ok) { env.say('I couldn\'t open the camera: ' + (r.error || 'unknown problem') + '.'); return true; }
      waits[id] = { kind: 'shot', what: 'camera', q: q, env: env, mind: api };
      if (env.live) env.live('Looking…');
      return true;
    }
    function screen(env, q) {
      var N = env.N || {};
      if (!N.abilityAsync || !(cloud(env) || visionLocal(env))) return false;   // no image brain: the screen's text (brain.summarizeScreen) is better
      var id = rid('ms'); waits[id] = { kind: 'shot', what: 'screen', q: q, env: env, mind: api };
      if (env.live) env.live('Looking at your screen…');
      N.abilityAsync(id, 'screenshot_ai', '{}');
      return true;
    }
    function screenText(env) {
      var o = env.N && env.N.screenRead ? J(env.N.screenRead()) : null, it = (o && (o.items || o.nodes)) || [];
      if (!o || o.error || !it.length) return '';
      return ('App: ' + (o.app || o.label || o.pkg || '?') + '\n' + it.map(function (x) { return (x.role === 'button' ? '[button] ' : '') + (x.t || ''); }).filter(Boolean).join('\n')).slice(0, 3000);
    }
    function onShot(w, d) {
      var env = w.env;
      if (!d.ok || !d.path) {
        if (w.what === 'screen') { if (B.summarizeScreen) B.summarizeScreen(env, true); else env.say('I couldn\'t take a screenshot: ' + (d.error || 'unknown problem') + '.'); return; }
        if (d.need) { env.say('I need permission to use the camera for that.'); return; }
        env.say(/cancel/.test(d.error || '') ? 'Okay, I stopped looking.' : 'I couldn\'t take a picture: ' + (d.error || 'unknown problem') + '.'); return;
      }
      st.img = { path: d.path, at: now(), what: w.what };
      var q = w.q, txt = w.what === 'screen' ? screenText(env) : '';
      var prompt = w.what === 'screen'
        ? (q || 'Explain what is on my phone screen and what I can do next.') + (txt ? '\n\nText the phone reports on screen (exact):\n' + txt : '')
        : (q || 'What am I looking at? Name the main things, read any important text, and add one useful tip if there is one.');
      analyze(env, d.path, prompt, w.what, txt);
    }
    function analyze(env, path, prompt, what, txt) {
      var sysV = 'You are Wonder, the user\'s phone assistant, looking ' + (what === 'screen' ? 'at a screenshot of their phone screen' : 'through their phone camera') + '. Answer in 1-3 short spoken sentences. Name the main things, read important text exactly, say if you\'re unsure, and never identify real people from their face.';
      var user = what === 'screen' ? 'Explain my screen' : 'What am I looking at?';
      if (cloud(env)) {
        send(env, { messages: [{ role: 'system', content: sysV }, { role: 'user', content: prompt, image: path }], vision: true, maxTok: 380, temp: 0.4 },
          { kind: 'vision', user: user, sp: streamer(env), onFail: function (d) { if (visionLocal(env)) { localVision(env, path, what, txt, user, (d && d.msg) ? d.msg + ' ' : ''); return true; } basics(env, path, what, (d && d.msg) ? d.msg + ' ' : ''); return true; } });
        return;
      }
      if (visionLocal(env)) { localVision(env, path, what, txt, user, ''); return; }
      basics(env, path, what, '');
    }
    function localVision(env, path, what, txt, user, pre) {
      var id = rid('mV'); waits[id] = { kind: 'vlocal', env: env, mind: api, user: user, what: what, txt: txt, pre: pre, sp: streamer(env, { silent: true }) };
      if (env.busy0) env.busy0(true); if (env.live) env.live('Looking with my offline eyes…');
      env.N.llmVision(id, path, what === 'screen' ? 'Describe this phone screenshot in one or two sentences.' : 'Describe what you see in one or two sentences, and read any large text.', 120);
    }
    function basics(env, path, what, pre) {
      if (what === 'screen') { if (B.summarizeScreen) { B.summarizeScreen(env, false); return; } }
      var r = env.N.ability ? J(env.N.ability('image_info', JSON.stringify({ path: path }))) : null;
      var tell = r && r.ok ? 'From the picture alone I can tell it\'s ' + r.light + (r.colors && r.colors.length ? ', mostly ' + r.colors.join(', ').replace(/, ([^,]*)$/, ' and $1') : '') + '. ' : '';
      env.say(pre + tell + 'To recognise things I need my offline vision model (a 279 MB download in Assistant, On-device AI) or a cloud AI key.');
    }

    // ---------- the entry points used by brain.js
    var LOOK = /^(?:(?:hey |ok |okay )?(?:wonder|pilot)[,\s]+)?(?:what am i looking at|what(?:'s| is) (?:this|that)(?: thing| object| plant| animal| sign)?(?: in front of me| here)?|what(?:'s| is) in front of me|what do you see|look at this|take a look(?: at this)?|describe what you see|can you see (?:this|that)|identify this|what kind of [a-z ]+ is this|read this(?: sign| label| page| menu)?(?: for me)?|what does this (?:sign|label|say)(?: say)?)(?: for me)?(?: please)?\??$/;
    var SCREEN = /^(?:(?:hey |ok |okay )?(?:wonder|pilot)[,\s]+)?(?:(?:explain|describe|analy[sz]e|look at|check)(?: (?:the|this|my))? screen(?: for me)?|what(?:'s| is) on my screen|what am i looking at on (?:my|the) screen|explain (?:this|what i'?m seeing)(?: page| app)?|help me with (?:this|what'?s on my) screen|what should i (?:do|tap|press) (?:here|on this screen))(?: please)?\??$/;
    function handle(raw, s, env) {
      var m;
      if (/^(?:how did you (?:work|figure) (?:that|it) out|show (?:me )?your (?:reasoning|working|work|thinking)|explain your (?:reasoning|answer|thinking)|walk me through (?:it|that|your reasoning)|why do you (?:say|think) (?:that|so))\??$/.test(s)) {
        if (!st.thought) { env.say('I answered that one directly, without a long chain of reasoning.'); return true; }
        var steps = st.thought.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).slice(0, 4).join(' ');
        if (env.sayShow) env.sayShow('How I worked it out:\n' + st.thought.slice(0, 3000), 'Here\'s how I worked it out. ' + speakable(steps)); else env.say('Here\'s how I worked it out. ' + speakable(steps));
        return true;
      }
      if (/^(?:summari[sz]e|recap|sum up|give me a (?:summary|recap) of)(?: (?:our|this|the|today'?s))? (?:conversation|chat|discussion|talk)(?: so far)?$|^what (?:have|did) we (?:talk(?:ed)?|discuss(?:ed)?|chat(?:ted)?) about(?: so far| today)?$/.test(s)) return summarizeChat(env);
      if ((m = s.match(/^(?:what do you (?:know|remember) about|what have i told you about|tell me (?:everything |what )?you know about|what do you know of) (me|myself|my [a-z' ]+|[a-z' ]+)$/))) return recallTopic(m[1].replace(/^my /, ''), env);
      if (/^(?:what do you (?:know|remember)(?: about me)?|what have i told you(?: so far)?|what do you remember about me)$/.test(s)) return recallTopic('me', env);
      if (SCREEN.test(s)) { if (screen(env, null)) return true; return false; }
      if (LOOK.test(s)) { var q = /^read |say$/.test(s) ? 'Read out the important text in this picture.' : (m = s.match(/^what kind of ([a-z ]+) is this/)) ? 'What kind of ' + m[1] + ' is this? Answer briefly.' : null; return look(env, q); }
      if ((m = s.match(/^(?:(?:search|check) (?:the web|online) (?:for |about )?|look up |find out |fact.check:? |research )?(.+?),? (?:with|and (?:cite|give me|show)(?: me)?(?: the)?|citing(?: your)?|plus) (?:sources|citations|links|references)$/)) || (m = s.match(/^(?:fact.check|research):? (.+)$/))) return grounded(m[1], env);
      if ((m = s.match(/^(?:think (?:step by step|hard|carefully|it through)|reason (?:it|this) out|step by step)(?: about| on|:)?,? (.{6,})$/))) { if (reason(m[1], env)) return true; }
      if (suggest(raw, env)) return true;
      // hard questions: the on-device thinking model when cloud AI is off (cloud handles them in chat())
      if (!cloud(env) && isHard(s) && localReady(env) && /\?$|^(?:why|how|what|should|which|explain|compare|help|plan)/.test(s)) return reason(raw, env);
      return false;
    }
    /** A conversational turn for the cloud (replaces 2.11's cloudChat/cloudPlan when streaming is available). */
    function chat(text, env) {
      if (!cloud(env)) return false;
      var s = B.norm(text), cs = cstate(env);
      if (st.img && now() - st.img.at < 120000 && /\b(it|this|that|they|them|these|those|the (?:picture|photo|image|screen|sign|label|text))\b/.test(s) && !/^(?:set|open|call|text|turn|play|remind)\b/.test(s)) {
        var hist = history(6, text);
        send(env, { messages: [{ role: 'system', content: sysFull('You are looking at the picture the user just showed you (' + (st.img.what === 'screen' ? 'their screen' : 'their camera') + '). Answer in 1-3 short spoken sentences.') }].concat(hist).concat([{ role: 'user', content: text, image: st.img.path }]), vision: true, maxTok: 350 }, { kind: 'vision', user: text, sp: streamer(env) });
        return true;
      }
      if (cs.ground && FACTUAL.test(s) && !isHard(s)) return grounded(text, env);
      return agent(text, env);
    }

    // ---------- results
    function onCloud(d) {
      var w = waits[d.id]; if (!w) return false; delete waits[d.id];
      var env = w.env; if (env && env.busy0) env.busy0(false);
      if (w.kind === 'summ') { if (d.ok && d.text) { var mm = B.memRead(); mm.summary = String(d.text).slice(0, 900); B.memWrite(mm); } return true; }
      if (!d.ok) { fail(w, d); return true; }
      if (w.kind === 'agent') { agentDone(w, d); return true; }
      var cut = stripThink(d.text || '');
      if (w.user) B.api.noteChat(w.user, cut.answer);
      if (w.kind === 'ground') { w.sp.end(cut.answer, w.show(cut.answer), w.sources[0] ? w.sources[0].url : ''); return true; }
      w.sp.end(cut.answer || 'Hmm, I\'m not sure.');
      return true;
    }
    function onLlm(d) {
      var w = waits[d.id]; if (!w) return false;
      var env = w.env;
      if (d.type === 'loading') { if (env.live) env.live(w.kind === 'vlocal' ? 'Waking up my offline eyes…' : 'Waking up the offline AI…'); return true; }
      if (d.type === 'loaded') return true;
      if (d.type === 'token') { w.sp.push(d.text || ''); return true; }
      delete waits[d.id]; if (env.busy0) env.busy0(false);
      if (d.type === 'error') {
        if (w.kind === 'vlocal') { basics(env, (st.img || {}).path, w.what, ''); return true; }
        env.say('My offline AI had a problem (' + (d.error || 'error') + ').'); return true;
      }
      var cut = stripThink(d.text || w.sp.full);
      if (cut.thought) { st.thought = cut.thought; st.thoughtQ = w.user; }
      var ans = cut.answer.replace(/^\s*(?:So[,:]?\s+)(?=[A-Z0-9])/, '');
      if (w.kind === 'vlocal') {
        ans = ans.replace(/\s+/g, ' ').trim();
        if (!ans) { basics(env, (st.img || {}).path, w.what, ''); return true; }
        var say = w.pre + 'My offline eyes are basic, but it looks like ' + ans.replace(/^(?:the image (?:shows|depicts)|this image shows|in this image,?|i see)\s*/i, '').replace(/^\w/, function (c) { return c.toLowerCase(); }) + (w.what === 'screen' && w.txt ? '' : '');
        B.api.noteChat(w.user, say); env.say(say); return true;
      }
      if (/\n\s*So\b/.test(cut.answer) && !w.think) { var last = cut.answer.split(/\n\s*(?=So\b)/).pop(); st.thought = cut.answer; ans = last.replace(/^So[,:]?\s*/, '').replace(/^\w/, function (c) { return c.toUpperCase(); }); }
      if (w.user) B.api.noteChat(w.user, ans);
      var show = w.show ? w.show(ans) : ans;
      w.sp.end(ans || 'Hmm, I\'m not sure.', show, w.sources && w.sources[0] ? w.sources[0].url : '');
      return true;
    }

    var api = { handle: handle, chat: chat, agent: agent, grounded: grounded, reason: reason, look: look, screen: screen, suggest: suggest, recallTopic: recallTopic, summarizeChat: summarizeChat,
      onCloud: onCloud, onLlm: onLlm, onShot: onShot, factsAbout: factsAbout, addFact: addFact, compact: compact, state: function () { return { thought: st.thought, img: st.img ? st.img.what : null, summary: summary() }; } };
    return api;
  }

  /** Native events for requests this module made (ids it created). True = consumed. */
  function route(ev, d) {
    d = J(d) || d; if (!d || !d.id || !waits[d.id]) return false;
    var w = waits[d.id];
    if (ev === 'cloudDelta') { if (w.sp) w.sp.push(d.text || ''); return true; }
    if (ev === 'cloud') return w.mind.onCloud(d);
    if (ev === 'llm') return w.mind.onLlm(d);
    if (ev === 'ability' && w.kind === 'shot') { delete waits[d.id]; w.mind.onShot(w, d); return true; }
    if (ev === 'mindWeb' && w.kind === 'web') { delete waits[d.id]; w.cb(d.result || {}); return true; }
    return false;
  }

  root.PPMind = { create: create, route: route, onCloud: function (d) { return route('cloud', d); }, TOOLS: TOOLS, toolCommand: toolCommand, stripThink: stripThink, speakable: speakable, visibleNow: visibleNow, lastBoundary: lastBoundary, isHard: isHard, SUGGEST: SUGGEST, topicRe: topicRe, pending: function () { return Object.keys(waits).length; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PPMind;
})(typeof window !== 'undefined' ? window : this);
