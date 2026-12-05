/* Assistant helpers (pure functions, unit-tested in Node): routing, tool-call parsing, web context, speech cleanup. */
(function (root) {
  'use strict';
  var P = root.PilotParser || (typeof require !== 'undefined' ? require('./parser.js') : null);
  var LLM_INTENTS = { unknown: 1, search: 1, help: 0, empty: 1 };

  // Decide whether a message is a phone command (run directly) or a chat message (go to the model).
  function route(text) {
    var r = P.parse(text, new Date());
    var n = P.basicNorm(text);
    if (r.intent === 'empty') return { kind: 'none', r: r };
    if (P.splitCompound(text, new Date())) return { kind: 'command', r: r, compound: true };
    if (r.intent === 'self') return { kind: 'command', r: r };   // 1.9: questions about itself are answered from its self-model
    var body = n.replace(/^(hey |ok |okay |hi )?pilot,? /, '').replace(/^(please|can you|could you|would you|will you|i want you to|help me)\s+/, '');
    if (/^(write|compose|draft|create|generate|make up|come up with|tell me (a|an|about|why|how|what|more)|explain|describe|summari[sz]e|translate|define|teach me|give me (an? |some |a few |\w+ )?(idea|ideas|tip|tips|list|example|examples|recipe|summary|joke|fact|facts|quote|way|ways|reason|reasons)|brainstorm|rewrite|fix my|proofread|plan|suggest|recommend|compare|hi$|hello|hey$|thanks|thank you)\b/.test(body)) return { kind: 'llm', r: r };
    if (/^(why|how (do|does|can|should|would|to)|what (is|are|was|were|does|do|should|would|if)|who (is|was|are)|is it|should i)\b/.test(body) &&
        !/^(what time is it|what('s| is) the (time|date)|what day is it|what is the volume)/.test(body) && ['battery', 'storage', 'memory', 'time', 'date', 'screen_time', 'network', 'cpu', 'volume', 'brightness', 'device'].indexOf(r.intent) < 0)
      return { kind: 'llm', r: r };
    if (LLM_INTENTS[r.intent]) return { kind: 'llm', r: r };
    if (r.intent === 'text' && /^(tell|message) (me|us)\b/.test(n.replace(/^(hey |ok )?pilot,? /, ''))) return { kind: 'llm', r: r };
    if ((r.intent === 'call' || r.intent === 'text') && r.contact && /^(me|us|you|him|her|them|it)\b/.test(r.contact)) return { kind: 'llm', r: r };
    if (r.intent === 'text' && !r.contact && r.rest && /^(me|us|you)\b/.test(r.rest)) return { kind: 'llm', r: r };
    if (r.intent === 'open_app' && /^(up|my mind|a can of|the door|an account)\b/.test(r.app)) return { kind: 'llm', r: r };
    if (r.intent === 'note' && /^(poem|story|song|essay|letter|email|list)\b/.test(r.note)) return { kind: 'llm', r: r };
    if (r.intent === 'play_query' && /\b(game|chess|trivia|20 questions|riddle)\b/.test(r.query)) return { kind: 'llm', r: r };
    return { kind: 'command', r: r };
  }

  var WEB_RE = /\b(today|tonight|tomorrow|yesterday|latest|current(ly)?|right now|news|recent(ly)?|this (week|month|year|weekend)|weather|forecast|temperature outside|price of|stock|score|who won|winner|election|president|prime minister|ceo of|release date|came out|coming out|20[2-3]\d|what happened|search|look up|google|near me|open now|hours of|how old is|net worth|population of|exchange rate|convert .* to (usd|eur|dollars?|euros?))\b/;
  function needsWeb(text) { return WEB_RE.test(P.basicNorm(text)); }

  var TOOL_RE = /\[\[\s*(CMD|COMMAND|SEARCH|WEB)\s*:\s*([^\]\n]{1,300}?)\s*\]\]/gi;
  function parseTools(text) {
    var cmds = [], searches = [], m;
    TOOL_RE.lastIndex = 0;
    while ((m = TOOL_RE.exec(text))) { var k = m[1].toUpperCase(), v = m[2].trim().replace(/^["']|["']$/g, ''); if (k === 'CMD' || k === 'COMMAND') cmds.push(v); else searches.push(v); }
    var clean = text.replace(TOOL_RE, '').replace(/\n{3,}/g, '\n\n').trim();
    return { clean: clean, cmds: cmds, searches: searches };
  }
  // text to show while streaming: hide tool tags, including a half-written one at the end
  function visibleStream(text) { return text.replace(TOOL_RE, '').replace(/\[\[[^\]]*$/, '').replace(/\[$/, ''); }

  function host(u) { var m = /^https?:\/\/(?:www\.)?([^\/]+)/.exec(u || ''); return m ? m[1] : ''; }
  function webContext(res, maxChars) {
    maxChars = maxChars || 1800;
    var parts = [];
    if (res.news && res.news.length) parts.push('Recent headlines:\n' + res.news.slice(0, 5).map(function (x) { return '- ' + x.title + (x.date ? ' (' + x.date + ')' : ''); }).join('\n'));
    var hasNews = res.news && res.news.length;
    if (res.answer && !hasNews) parts.push('Instant answer: ' + res.answer);
    (res.results || []).slice(0, hasNews ? 2 : 5).forEach(function (r, i) { parts.push((i + 1) + '. ' + r.title + ' (' + host(r.url) + '): ' + r.snippet); });
    if (res.wiki && !(res.news && res.news.length)) parts.push('Wikipedia, ' + res.wiki.title + ': ' + res.wiki.extract);
    var s = parts.join('\n');
    return s.length > maxChars ? s.slice(0, maxChars) + '…' : s;
  }
  function sources(res) {
    var out = [];
    (res.news || []).slice(0, 2).forEach(function (r) { out.push({ name: r.source || 'news', url: r.url }); });
    (res.results || []).slice(0, 3).forEach(function (r) { out.push({ name: host(r.url), url: r.url }); });
    if (res.wiki) out.push({ name: 'Wikipedia', url: res.wiki.url });
    return out;
  }
  // answer built only from web results (used when no model is downloaded)
  function cannedAnswer(res, fresh) {
    if (res.answer) return res.answer.split(/(?<=[.!?])\s+/).slice(0, 3).join(' ');
    if (fresh && res.news && res.news.length) return res.news.slice(0, 4).map(function (x) { return '• ' + x.title + (x.date ? ' (' + x.date.slice(5) + ')' : ''); }).join('\n');
    var top = (res.results || []).slice(0, 3);
    if (fresh && top.length) return top.map(function (x) { return '• ' + x.title + ': ' + x.snippet; }).join('\n');
    if (res.wiki && res.wiki.extract) return res.wiki.extract.split(/(?<=\.)\s/).slice(0, 3).join(' ');
    var r = (res.results || []).slice(0, 3);
    if (!r.length) return null;
    return r.map(function (x) { return '• ' + x.title + ': ' + x.snippet; }).join('\n');
  }
  function forSpeech(text) {
    return String(text).replace(/```[\s\S]*?```/g, ' (code shown on screen) ').replace(/[*_#`>]+/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '').replace(/^\s*[-•]\s*/gm, '').replace(/\s+/g, ' ').trim().slice(0, 700);
  }
  /** Short version for text-to-speech: first 2 sentences (max ~220 chars); the full answer stays on screen. */
  function shortSpeech(text) {
    var t = String(text || '').trim(); if (t.length <= 240) return t;
    var parts = t.match(/[^.!?]+[.!?]+(\s|$)/g) || [t], out = '';
    for (var i = 0; i < parts.length && i < 2; i++) { if ((out + parts[i]).length > 240 && out) break; out += parts[i]; }
    out = out.trim() || t.slice(0, 220);
    return out + (out.length < t.length - 20 ? ' The rest is on screen.' : '');
  }
  /** Small models often miss that "what about Germany" continues the last question: spell it out in the prompt (the screen shows the user's words). */
  var FOLLOW_RE = /^(?:and |but |ok(?:ay)?,? )?(?:what|how) about\b|^and (?:in|for|on|at|what|why|how|when|where|who)\b|^(?:why|how come|really|tell me more|go on|explain that|what do you mean|like what|such as|and then)\??$/i;
  function followUpHint(text, prevUser) {
    if (!prevUser || !FOLLOW_RE.test(String(text).trim())) return text;
    return text + '\n(Follow-up to my previous question: "' + String(prevUser).slice(0, 200) + '". Answer it the same way for this.)';
  }
  function systemPrompt(now, deviceLine) {
    var d = now || new Date();
    return 'You are Wonder, the assistant built into the Wonder Assistant app. You run entirely on the user\'s Android phone, privately and for free.\n' +
      'Personality: warm, upbeat and a little playful, like a helpful friend. Talk naturally, not like a manual.\n' +
      'Today is ' + d.toDateString() + '.' + (deviceLine ? ' Phone: ' + deviceLine + '.' : '') + '\n' +
      'Keep replies short and conversational: usually 1-3 sentences (lists only when asked). If you are not sure, say so instead of guessing.\n' +
      'This is an ongoing conversation: use earlier turns to understand follow-ups like "what about tomorrow", "and her?" or "why?". If a request is unclear, ask one short clarifying question instead of guessing.\n' +
      'TOOLS. To make the phone do something, put a line exactly like [[CMD: <command>]] in your reply, using simple Wonder Assistant commands such as: ' +
      '"flashlight on", "set a timer for 10 minutes", "set an alarm for 7 am", "open YouTube", "call Mom", "text Sarah running late", "navigate to the airport", "volume 50 percent", "brightness 30", "do not disturb on", "play music", "take a note buy milk", "go home", "take a screenshot", "autopilot off", "pause autopilot for 30 minutes", "what did autopilot do".\n' +
      'Wonder Assistant also has Autopilot, which runs by itself in the background (battery, night-hours, storage, memory, overheat, network and watched-app rules) and logs what it does.\n' +
      'To look up current information on the web, reply with only [[SEARCH: <query>]] and wait for the results.\n' +
      'Only use a tool when the user wants an action or needs fresh facts. Never invent search results.';
  }
  // short examples that teach small models the tool format (same prefix every turn, so it is cached)
  var FEW_SHOT = [
    { role: 'user', content: 'It\'s really dark in here.' }, { role: 'assistant', content: 'Turning on your flashlight. [[CMD: flashlight on]]' },
    { role: 'user', content: 'What\'s the weather in Paris right now?' }, { role: 'assistant', content: '[[SEARCH: weather in Paris now]]' },
    { role: 'user', content: 'Who wrote Hamlet?' }, { role: 'assistant', content: 'Hamlet was written by William Shakespeare, around 1600.' }
  ];
  // Safety net for small models that answer "Flashlight on." without the tool tag: run it only if the user asked for an action.
  var SAFE_ACTIONS = { flashlight: 1, volume: 1, brightness: 1, dnd: 1, ringer: 1, rotation: 1, timer: 1, media: 1, open_app: 1, wifi: 1, bluetooth: 1 };
  function impliedCommand(userText, reply) {
    var u = P.basicNorm(userText), rp = P.basicNorm(reply).replace(/^(ok|okay|sure|done|alright|got it)\s*/, '').replace(/^(i('ll| will)|i'm|i am|let me)\s+/, '').replace(/^(turning|turn|setting|set|opening|open|starting|start)\b/, function (m) { return { turning: 'turn', setting: 'set', opening: 'open', starting: 'start' }[m] || m; });
    if (!/\b(can you|could you|please|turn|switch|set|make|start|open|need|want|help|too (dark|loud|quiet|bright))\b/.test(u)) return null;
    if (rp.split(' ').length > 12) return null;
    var r = P.parse(rp, new Date());
    return SAFE_ACTIONS[r.intent] ? rp : null;
  }
  function md(text, esc) {
    var t = esc(text);
    t = t.replace(/```(\w*)\n?([\s\S]*?)```/g, function (m, l, c) { return '<pre>' + c + '</pre>'; })
      .replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|\s)\*([^*\n]+)\*/g, '$1<i>$2</i>')
      .replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*[-•*]\s+(.+)$/gm, '• $1').replace(/\n/g, '<br>');
    return t;
  }
  var api = { FEW_SHOT: FEW_SHOT, impliedCommand: impliedCommand, route: route, needsWeb: needsWeb, parseTools: parseTools, visibleStream: visibleStream, webContext: webContext, sources: sources, cannedAnswer: cannedAnswer, forSpeech: forSpeech, shortSpeech: shortSpeech, followUpHint: followUpHint, systemPrompt: systemPrompt, md: md, host: host };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AssistCore = api;
})(this);
