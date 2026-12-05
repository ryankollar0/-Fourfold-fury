/* 2.2: every Wonder Assistant option in one registry, so it can be changed without opening the app: by voice (mini panel / background
   engine) and from the floating settings panel (settings.html). Native options go through MiniNative/SetNative.settingSet → SettingsHub;
   the app's own page options (pp_opts, pp_aopts) are written to the shared page storage (the app re-reads them when it opens). */
(function (root) {
  'use strict';
  var ON = 'on', OFF = 'off';
  // k key, l label, g group, t type (bool|choice|text|num), w where (n native, o pp_opts, a pp_aopts), r spoken name (regex), ch choices [value, label, spoken regex], v false = not by voice here (an older command already does it)
  var DEFS = [
    { k: 'answer_bg', l: 'Answer in background', g: 'Listening', t: 'bool', w: 'n', r: 'answer(?:ing|s)? (?:me )?in (?:the )?background|background answers?|answer(?:ing)? in bg', h: 'Answer right where you are; Wonder Assistant stays closed' },
    { k: 'bg_listen', l: 'Listen while Wonder Assistant is closed', g: 'Listening', t: 'bool', w: 'n', r: 'background listening|listen(?:ing)? in (?:the )?background|listen(?:ing)? (?:when|while) (?:the app is |phonepilot is |you\'re |you are )?closed|always listen(?:ing)?', h: 'Hear the wake phrase from any app' },
    { k: 'listen_mode', l: 'Listening mode', g: 'Listening', t: 'choice', w: 'n', r: 'listening mode|listen mode', ch: [['off', 'Off', 'off|never|nothing'], ['wake', 'Wake phrase', 'wake (?:word|phrase)|wake'], ['free', 'Hands-free', 'hands[- ]?free|free|always']] },
    { k: 'wake_phrase', l: 'Wake phrase', g: 'Listening', t: 'text', w: 'n', r: 'wake ?(?:up )?(?:word|phrase|name)' },
    { k: 'auto_off', l: 'Stop listening after quiet minutes', g: 'Listening', t: 'num', w: 'n', r: 'auto(?:matic)?[- ]?off|listening time ?out', ch: [[0, 'Never'], [2, '2 min'], [5, '5 min'], [10, '10 min'], [30, '30 min']], unit: 'min' },
    { k: 'mute_beep', l: 'Mute the listening beep', g: 'Listening', t: 'bool', w: 'n', r: '(?:listening )?beep mute|mute (?:the )?(?:listening )?beep' },
    { k: 'chime', l: 'Chime when I start listening', g: 'Listening', t: 'bool', w: 'n', r: '(?:listening )?chime|listening sound' },
    { k: 'followUp', l: 'Keep listening after replies (in the app)', g: 'Listening', t: 'bool', w: 'o', r: 'follow[- ]?ups?|follow[- ]?up listening|keep listening after (?:replies|answers)' },
    { k: 'followSec', l: 'Follow-up window', g: 'Listening', t: 'num', w: 'o', r: 'follow[- ]?up (?:time|window|length)', ch: [[5, '5 s'], [8, '8 s'], [10, '10 s'], [15, '15 s'], [20, '20 s']], unit: 's' },
    { k: 'tone', l: 'Listening tone (in the app)', g: 'Listening', t: 'bool', w: 'o', r: 'listening tone|tone' },
    { k: 'gate', l: 'Noise filter', g: 'Listening', t: 'choice', w: 'n', r: 'noise (?:filter|gate)', ch: [['auto', 'Auto', 'auto(?:matic)?'], ['on', 'On', 'on'], ['off', 'Off', 'off']] },
    { k: 'sens', l: 'Mic sensitivity', g: 'Listening', t: 'num', w: 'n', r: 'mic(?:rophone)? sensitivity|sensitivity', min: 0, max: 10 },
    { k: 'voice_match', l: 'Only answer my voice', g: 'Listening', t: 'bool', w: 'n', r: 'voice match(?:ing)?|only my voice|voice lock' },
    { k: 'bt_force_wake', l: 'Wake phrase with Bluetooth', g: 'Listening', t: 'bool', w: 'n', r: 'bluetooth wake (?:phrase|word)' },

    { k: 'convoIdle', l: 'Conversation ends after silence', g: 'Conversation & singing', t: 'num', w: 'o', r: 'conversation (?:time ?out|silence|timer)|chat time ?out', ch: [[10, '10 s'], [15, '15 s'], [20, '20 s'], [30, '30 s'], [45, '45 s'], [60, '60 s']], unit: 's', d: 15 },
    { k: 'convoAuto', l: 'Keep the conversation going (no wake word between turns)', g: 'Conversation & singing', t: 'bool', w: 'o', r: 'continuous conversation(?: mode)?|conversation mode|keep(?:ing)? the conversation going|keep listening after (?:i talk|we talk)', d: true },
    { k: 'talkMemory', l: 'Remember what I tell you in chats', g: 'Conversation & singing', t: 'bool', w: 'o', r: 'conversation memory|chat memory|remember(?:ing)? (?:what i tell you|things)', d: true },
    { k: 'chatStart', l: 'Small talk starts a conversation', g: 'Conversation & singing', t: 'bool', w: 'o', r: 'small talk (?:starts? (?:a )?)?(?:conversations?|chats?)|auto(?:matic)? conversations?', d: true },
    { k: 'singOn', l: 'Singing, humming and laughing', g: 'Conversation & singing', t: 'bool', w: 'o', r: 'singing|songs', d: true },
    { k: 'speak', l: 'Talk back (spoken replies)', g: 'Conversation & singing', t: 'bool', w: 'n', r: 'speak(?:ing)? (?:the )?replies|spoken replies|voice replies|talk(?:ing)? ?back|read(?:ing)? replies (?:out loud|aloud)' },

    { k: 'preset', l: 'Voice style', g: 'Voice', t: 'choice', w: 'n', r: 'voice (?:style|preset)', ch: [['natural', 'Natural', 'natural|normal'], ['calm', 'Calm', 'calm'], ['energetic', 'Energetic', 'energetic|excited'], ['deep', 'Deep', 'deep'], ['robot', 'Robot', 'robot'], ['retro', 'Retro computer', 'retro(?: computer)?'], ['whisper', 'Whisper-soft', 'whisper(?:[- ]soft)?|soft']] },
    { k: 'custom_voice', l: 'Custom voice', g: 'Voice', t: 'choice', w: 'n', r: 'custom voice', dyn: 'voices' },
    { k: 'pitch', l: 'Pitch', g: 'Voice', t: 'num', w: 'n', r: 'pitch|voice pitch', min: 0.5, max: 2, step: 0.05 },
    { k: 'rate', l: 'Speed', g: 'Voice', t: 'num', w: 'n', r: 'speed|voice speed|speaking (?:speed|rate)|rate', min: 0.5, max: 2.5, step: 0.05 },
    { k: 'effect', l: 'Voice effect', g: 'Voice', t: 'choice', w: 'n', r: 'voice effect|effect', ch: [['none', 'None', 'none|no effect|nothing|off'], ['robot', 'Robot', 'robot'], ['retro', 'Retro', 'retro'], ['soft', 'Soft', 'soft'], ['echo', 'Echo', 'echo'], ['radio', 'Radio', 'radio'], ['alien', 'Alien', 'alien'], ['cave', 'Cave', 'cave']] },
    { k: 'clip_greeting', l: 'Greet with the clip (voice from a video)', g: 'Voice', t: 'bool', w: 'n', r: 'clip greeting|greeting clip|greet(?:ing)? (?:me )?with (?:the |my )?clip' },

    { k: 'music_mode', l: 'Music while I listen', g: 'Music & sound', t: 'choice', w: 'n', r: 'music mode|music (?:while|when) (?:you\'re |you are |i\'m |i am )?(?:listening|talking)|music', ch: [['keep', 'Keep playing', 'keep(?: playing)?|play(?:ing)?|normal|nothing|leave it'], ['duck', 'Lower it', 'duck(?:ed)?|lower(?:ed)?|quiet(?:er)?|soft(?:er)?|turn(?:ed)? down'], ['pause', 'Pause it', 'paused?|stop(?:ped)?']] },

    { k: 'bubble', l: 'Floating bubble', g: 'Look & bubble', t: 'bool', w: 'n', r: 'floating bubble|bubble', v: false },
    { k: 'bubble_hide_full', l: 'Hide the bubble in full-screen apps', g: 'Look & bubble', t: 'bool', w: 'n', r: '(?:hide (?:the )?)?bubble in full[- ]?screen(?: apps)?' },
    { k: 'talk_face', l: 'Talking face over other apps', g: 'Look & bubble', t: 'bool', w: 'n', r: '(?:talking |floating )?face over (?:other )?apps|talking face|floating face' },
    { k: 'faceOn', l: 'Robot face in the app', g: 'Look & bubble', t: 'bool', w: 'o', r: '(?:robot )?face in (?:the )?app|app face|robot face' },
    { k: 'faceStyle', l: 'Face style', g: 'Look & bubble', t: 'choice', w: 'o', r: 'face style', ch: [['classic', 'Classic', 'classic|normal'], ['visor', 'Visor', 'visor'], ['crt', 'CRT', 'crt|tv|retro']] },
    { k: 'theme', l: 'Theme', g: 'Look & bubble', t: 'choice', w: 'o', r: 'theme|dark mode|dark theme', ch: [['auto', 'Auto', 'auto(?:matic)?|system'], ['dark', 'Dark', 'dark|on'], ['light', 'Light', 'light|off']] },
    { k: 'bgMotion', l: 'Background animation', g: 'Look & bubble', t: 'bool', w: 'o', r: 'background (?:animation|motion)', v: false },
    { k: 'keepScreen', l: 'Keep the screen on while listening', g: 'Look & bubble', t: 'bool', w: 'o', r: 'keep (?:the )?screen on|screen on' },
    { k: 'quick_notif', l: 'Quick settings notification', g: 'Look & bubble', t: 'bool', w: 'n', r: 'quick (?:settings )?notification' },

    { k: 'ai_model', l: 'On-device AI model', g: 'AI & web', t: 'choice', w: 'n', r: '(?:on-?device )?ai(?: model)?|ai brain|language model|llm|model', dyn: 'models' },
    { k: 'web', l: 'Search the web for answers', g: 'AI & web', t: 'bool', w: 'a', r: 'web search(?:es)?|search(?:ing)? the web|internet search|web answers', d: true },
    { k: 'mobileDl', l: 'Allow AI downloads on mobile data', g: 'AI & web', t: 'bool', w: 'a', r: '(?:ai |model )?downloads? on mobile data|mobile data downloads', d: false },

    { k: 'autoCall', l: 'Call without asking', g: 'Phone actions', t: 'bool', w: 'o', r: 'auto(?:matic)?[- ]?call(?:s|ing)?' },
    { k: 'autoText', l: 'Text without asking', g: 'Phone actions', t: 'bool', w: 'o', r: 'auto(?:matic)?[- ]?text(?:s|ing)?' },
    { k: 'directSms', l: 'Send texts directly', g: 'Phone actions', t: 'bool', w: 'o', r: 'direct (?:sms|texts?|texting)|send texts directly' },
    { k: 'autoDelay', l: 'Countdown before calling or texting', g: 'Phone actions', t: 'num', w: 'o', r: 'auto(?:matic)? delay|countdown', ch: [[0, 'None'], [1, '1 s'], [2, '2 s'], [3, '3 s'], [5, '5 s'], [7, '7 s'], [10, '10 s']], unit: 's' },

    { k: 'autopilot', l: 'Autopilot', g: 'Autopilot & system', t: 'bool', w: 'n', r: 'autopilot', v: false },
    { k: 'night', l: 'Night mode now', g: 'Autopilot & system', t: 'bool', w: 'n', r: 'night mode', v: false },
    { k: 'learning', l: 'Learn my habits', g: 'Autopilot & system', t: 'bool', w: 'n', r: 'learning|learn(?:ing)? my habits|habit learning' },
    { k: 'self_style', l: 'Health check style', g: 'Autopilot & system', t: 'choice', w: 'n', r: 'health (?:check )?style|monitor style|self[- ]check style', ch: [['plain', 'Plain', 'plain'], ['friendly', 'Friendly', 'friendly'], ['robot', 'Robot', 'robot']] },
    { k: 'auto_update', l: 'Automatic updates', g: 'Autopilot & system', t: 'bool', w: 'n', r: 'auto(?:matic)?[- ]?updates?|updates' }
  ];
  var BY = {}; DEFS.forEach(function (d) { BY[d.k] = d; d.re = new RegExp('^(?:' + d.r + ')$'); });
  var MIRROR = { bg_listen: 'bgListen', mute_beep: 'muteBeep', auto_off: 'autoOffMin', speak: 'speak' };

  function norm(t) {
    return String(t || '').toLowerCase().replace(/[“”"]/g, '').replace(/(\d)\.(\d)/g, '$1\u0001$2').replace(/[.!,;]+/g, ' ').replace(/\u0001/g, '.').replace(/\?/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(?:hey |ok |okay )?pilot,? /, '').replace(/^(?:please |can you |could you |would you |will you |i want you to |i'd like you to |go ahead and )+/, '').replace(/ please$/, '').trim();
  }
  function clean(t) { return t.replace(/^(?:the|my|your|our) /, '').replace(/ (?:setting|option|switch|feature)s?$/, '').trim(); }
  /** The option a spoken name refers to (exact name first, then the longest option name inside it). */
  function findDef(name, voiceOnly) {
    var n = clean(name), best = null, bl = 0;
    for (var i = 0; i < DEFS.length; i++) { var d = DEFS[i]; if (voiceOnly && d.v === false) continue; if (d.re.test(n)) return d; }
    for (i = 0; i < DEFS.length; i++) { d = DEFS[i]; if (voiceOnly && d.v === false) continue; var m = n.match(new RegExp('\\b(?:' + d.r + ')\\b')); if (m && m[0].length > bl && m[0].length >= n.length * 0.6) { best = d; bl = m[0].length; } }
    return best;
  }
  function choiceOf(d, v, ctx) {
    v = clean(String(v).trim()).replace(/^(?:be |use |the )/, '');
    var ch = dynChoices(d, ctx);
    for (var i = 0; i < ch.length; i++) { var c = ch[i]; if (String(c[0]).toLowerCase() === v || String(c[1]).toLowerCase() === v || (c[2] && new RegExp('^(?:' + c[2] + ')$').test(v))) return c[0]; }
    for (i = 0; i < ch.length; i++) { c = ch[i]; var nm = String(c[1]).toLowerCase(); if (nm && (v.indexOf(nm) >= 0 || nm.indexOf(v) >= 0) && v.length >= 3) return c[0]; }
    return undefined;
  }
  function dynChoices(d, ctx) {
    ctx = ctx || {};
    if (d.dyn === 'voices') return [['none', 'None (normal voice)', 'none|normal|off|no custom voice']].concat((ctx.voices || []).map(function (v) { return [v.id, v.name]; }));
    if (d.dyn === 'models') return [['none', 'None (built-in + web)', 'none|off|no model|nothing']].concat((ctx.models || []).map(function (m) { return [m.id, m.name + (m.ready ? '' : ' (not downloaded)')]; }));
    return d.ch || [];
  }
  var WORDNUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, 'forty five': 45, sixty: 60 };
  function numOf(d, v) {
    v = String(v).trim();
    if (/^(?:never|off|none|no)$/.test(v) && d.ch && d.ch[0][0] === 0) return 0;
    var m = v.match(/-?\d+(?:\.\d+)?/), n = m ? +m[0] : WORDNUM[v.replace(/ (?:seconds?|secs?|minutes?|mins?)$/, '')];
    if (n === undefined || isNaN(n)) { if (/max|highest|most/.test(v) && d.max !== undefined) n = d.max; else if (/min|lowest|least/.test(v) && d.min !== undefined) n = d.min; else if (/normal|default/.test(v)) n = d.k === 'sens' ? 5 : 1; else return undefined; }
    if (/minute|min\b/.test(v) && d.unit === 's') n *= 60;
    if (d.k === 'pitch' || d.k === 'rate') { if (/%|percent/.test(v) || n > 3) n = n / 100; }
    if (d.ch) { var best = d.ch[0][0]; d.ch.forEach(function (c) { if (Math.abs(c[0] - n) < Math.abs(best - n)) best = c[0]; }); return best; }
    if (d.min !== undefined) n = Math.max(d.min, Math.min(d.max, n));
    return n;
  }
  function valueOf(d, v, ctx) {
    if (d.t === 'bool') { if (/^(?:on|true|yes|enabled?|1|active)$/.test(v)) return true; if (/^(?:off|false|no|disabled?|0)$/.test(v)) return false; return undefined; }
    if (d.t === 'choice') return choiceOf(d, v, ctx);
    if (d.t === 'num') return numOf(d, v);
    if (d.t === 'text') { v = String(v).replace(/^(?:say |to say )/, '').trim(); return v.length >= 3 ? v : undefined; }
  }

  /** Spoken / typed text → a settings command, or null when it isn't one. ctx: {voices:[{id,name}], models:[{id,name,ready}]}. */
  function parse(text, ctx) {
    var s = norm(text), m, d;
    if (!s) return null;
    if (/^(?:show|open|bring up|display|pull up|go to)(?: me)?(?: (?:all )?(?:my|your|the|phonepilot's|phone pilot's|wonder assistant's|quick))? (?:settings|options|preferences|quick settings)(?: panel| page| menu)?(?: here| without (?:opening )?the app)?$|^(?:quick )?settings(?: panel)?$/.test(s)) return { op: 'show' };
    if (/^(?:what are|tell me|read(?: me)?|list|say|go through)(?: all)? (?:my|your|the|phonepilot's|wonder assistant's|current)? ?(?:current )?(?:settings|options|preferences)(?: are)?$|^(?:settings|options) (?:summary|status)$|^how (?:are you|is phonepilot) set up$/.test(s)) return { op: 'list' };
    // music while listening
    if ((m = s.match(/^(?:please )?(lower|duck|quieten|quiet|turn down|soften|pause|stop|keep|don't (?:pause|lower|duck|stop|touch)|do not (?:pause|lower|duck|touch)|leave) (?:the |my )?music(?: playing)?(?: (?:while|when) (?:you(?:'re| are)? |i(?:'m| am)? )?(?:listening|listen|talking|talk|speaking|answering))?$/))) {
      var w = m[1]; return { op: 'set', key: 'music_mode', value: /^(?:lower|duck|quieten|quiet|turn down|soften)$/.test(w) ? 'duck' : /^(?:pause|stop)$/.test(w) ? 'pause' : 'keep' };
    }
    // wake phrase
    if ((m = s.match(/^(?:change|set|make|switch|update) (?:the |my |your )?wake ?(?:up )?(?:word|phrase|name) to (.+)$/)) || (m = s.match(/^(?:use|make) (.+?) (?:as )?(?:the |my |your )?wake ?(?:up )?(?:word|phrase)$/)) || (m = s.match(/^(?:wake (?:up )?(?:to|on) )(.+)$/)))
      return { op: 'set', key: 'wake_phrase', value: m[1].replace(/^["'“]|["'”]$/g, '').trim() };
    // voice by name (a custom voice or a style; phone voices go to the older voice commands)
    if ((m = s.match(/^(?:set|change|switch) (?:your |the |my )?voice to (.+)$/)) || (m = s.match(/^use (?:the |my )?(.+?) voice$/))) {
      var nm = m[1].trim(), cv = (ctx && ctx.voices || []).filter(function (v) { return v.name.toLowerCase() === nm || v.name.toLowerCase() === nm.replace(/^the /, ''); })[0];
      if (cv) return { op: 'set', key: 'custom_voice', value: cv.id };
      var pr = choiceOf(BY.preset, nm); if (pr !== undefined && /^(?:set|change|switch)/.test(s)) return { op: 'set', key: 'preset', value: pr };
      return null;
    }
    // 2.9: talk back (spoken replies), every way people say it
    if ((m = s.match(/^(?:talk ?back|spoken replies|voice replies|speak(?:ing)? replies|reply out loud) (on|off)$/))) return { op: 'set', key: 'speak', value: m[1] === 'on' };
    if ((m = s.match(/^(start|stop|keep) talking back$/))) return { op: 'set', key: 'speak', value: m[1] !== 'stop' };
    if ((m = s.match(/^(mute|unmute) (?:your |the )?(?:replies|answers|voice replies)$/))) return { op: 'set', key: 'speak', value: m[1] === 'unmute' };
    if (/^(?:mute|silence) (?:the )?(?:listening )?beep$/.test(s)) return { op: 'set', key: 'mute_beep', value: true };
    if (/^unmute (?:the )?(?:listening )?beep$/.test(s)) return { op: 'set', key: 'mute_beep', value: false };
    if ((m = s.match(/^(stop|start|don't|do not|never|always|keep) (answering|answer) (?:me )?in (?:the )?background$/))) return { op: 'set', key: 'answer_bg', value: /^(?:start|always|keep)$/.test(m[1]) };
    if ((m = s.match(/^(stop|start|don't|do not|never|always|keep) (?:speaking|reading|saying) (?:the |your )?(?:replies|answers)(?: out loud| aloud)?$/))) return { op: 'set', key: 'speak', value: /^(?:start|always|keep)$/.test(m[1]) };
    if ((m = s.match(/^(stop|start|don't|do not|never|always) (?:listening|listen) (?:when|while) (?:the app is |phonepilot is |wonder assistant is |you're |you are )?closed$/))) return { op: 'set', key: 'bg_listen', value: /^(?:start|always)$/.test(m[1]) };
    if ((m = s.match(/^(stop|start|don't|do not) (?:searching|search) the web$/))) return { op: 'set', key: 'web', value: /^start$/.test(m[1]) };
    if ((m = s.match(/^(stop|start|don't|do not) learning(?: my habits)?$/))) return { op: 'set', key: 'learning', value: /^start$/.test(m[1]) };
    if (/^(?:turn|switch) (?:on|off) (?:the )?dark (?:mode|theme)$/.test(s)) return { op: 'set', key: 'theme', value: / on /.test(s) ? 'dark' : 'light' };
    // on / off
    if ((m = s.match(/^(?:turn|switch|set|put) (on|off) (.+)$/)) || (m = s.match(/^(?:turn|switch|set|put) (.+?) (on|off)$/)) || (m = s.match(/^(enable|disable|activate|deactivate) (.+)$/))) {
      var onoff = /^(?:on|off|enable|disable|activate|deactivate)$/.test(m[1]) ? m[1] : m[2], name = onoff === m[1] ? m[2] : m[1];
      var val = /^(?:on|enable|activate)$/.test(onoff);
      d = findDef(name, true); if (!d) return null;
      if (d.t === 'bool') return { op: 'set', key: d.k, value: val };
      if (d.k === 'theme') return { op: 'set', key: 'theme', value: val ? 'dark' : 'light' };
      if (d.k === 'ai_model' && !val) return { op: 'set', key: 'ai_model', value: 'none' };
      if (d.k === 'custom_voice' && !val) return { op: 'set', key: 'custom_voice', value: 'none' };
      if (d.ch && !val && choiceOf(d, 'off') !== undefined) return { op: 'set', key: d.k, value: choiceOf(d, 'off') };
      return null;
    }
    // set X to Y
    if ((m = s.match(/^(?:set|change|switch|make|put|turn) (?:the |my |your )?(.+?) (?:to|=|at) (.+)$/))) {
      d = findDef(m[1], true); if (!d) return null;
      var v = valueOf(d, m[2].trim(), ctx);
      if (v === undefined) return { op: 'bad', key: d.k, heard: m[2] };
      return { op: 'set', key: d.k, value: v };
    }
    if ((m = s.match(/^use (?:the )?(.+?) (?:ai )?model$/))) { var mo = choiceOf(BY.ai_model, m[1], ctx); return mo === undefined ? null : { op: 'set', key: 'ai_model', value: mo }; }
    // questions
    if ((m = s.match(/^(?:is|are) (?:the |my |your )?(.+?) (?:on|off|enabled|disabled|turned on|turned off)$/)) || (m = s.match(/^what(?:'s| is) (?:the |my |your )?(.+?)(?: set to| setting| set at)?$/)) || (m = s.match(/^what (?:is |are )?(?:the |my |your )?(.+?) set to$/))) {
      d = findDef(m[1], false); return d ? { op: 'get', key: d.k } : null;
    }
    return null;
  }

  function fmt(d, v, ctx) {
    if (v === undefined || v === null) return 'not set';
    if (d.t === 'bool') return v ? 'on' : 'off';
    if (d.k === 'wake_phrase') return '“' + v + '”';
    var ch = dynChoices(d, ctx); for (var i = 0; i < ch.length; i++) if (String(ch[i][0]) === String(v)) return ch[i][1];
    if (d.k === 'custom_voice' || d.k === 'ai_model') return v ? String(v) : 'none';
    if (d.t === 'num') return (Math.round(v * 100) / 100) + (d.unit ? ' ' + d.unit : '');
    return String(v);
  }
  function readOpts(store, key) { try { return JSON.parse(store.getItem(key) || '{}') || {}; } catch (e) { return {}; } }
  /** Every option's current value: native ones from SettingsHub (nativeAll JSON), page ones from storage. */
  function values(nativeAll, store) {
    var o = {}, n = nativeAll || {}, po = readOpts(store, 'pp_opts'), ao = readOpts(store, 'pp_aopts');
    var D = (root.PPOpts && root.PPOpts.DEFAULTS) || (typeof module !== 'undefined' && typeof require === 'function' ? require('./opts.js').DEFAULTS : {}) || {};
    DEFS.forEach(function (d) {
      if (d.w === 'n') o[d.k] = d.k === 'custom_voice' ? (n.custom_voice || 'none') : d.k === 'ai_model' ? (n.ai_model || 'none') : n[d.k];
      else if (d.w === 'o') o[d.k] = po[d.k] !== undefined ? po[d.k] : D[d.k] !== undefined ? D[d.k] : d.d;
      else o[d.k] = ao[d.k] !== undefined ? ao[d.k] : d.d;
    });
    return o;
  }
  function ctxOf(nativeAll, llm) {
    var c = { voices: [], models: [] };
    try { (nativeAll && nativeAll.custom_voices || []).forEach(function (v) { c.voices.push({ id: v.id, name: v.name }); }); } catch (e) {}
    try { (llm && llm.models || []).forEach(function (m) { c.models.push({ id: m.id, name: m.name, ready: !!m.ready }); }); } catch (e) {}
    return c;
  }
  function confirmText(d, v, ctx) {
    var on = v === true, f = fmt(d, v, ctx);
    switch (d.k) {
      case 'speak': return on ? 'Okay, I\'ll speak my replies.' : 'Okay, I\'ll answer on screen without speaking.';
      case 'followUp': return on ? 'After a reply I\'ll keep listening, so you can just keep talking.' : 'I won\'t keep listening after replies.';
      case 'convoAuto': return on ? 'Conversation mode is on: after I answer a "Hey Wonder" request I keep listening, no wake word needed, until you say bye or go quiet.' : 'Conversation mode is off: say the wake word for each request.';
      case 'convoIdle': return 'Okay, conversations end after ' + v + ' seconds of silence.';
      case 'talkMemory': return on ? 'I\'ll remember what you tell me in our chats.' : 'Okay, I won\'t remember new things from our chats.';
      case 'chatStart': return on ? 'Small talk will start a conversation.' : 'Small talk won\'t start a conversation; say “let\'s talk” for that.';
      case 'singOn': return on ? 'Singing is on.' : 'Okay, no singing, humming or laughing.';
      case 'web': return on ? 'I\'ll search the web when I don\'t know something.' : 'Okay, no web searches.';
      case 'theme': return 'Theme: ' + f + '.';
    }
    return 'Okay, ' + d.l.charAt(0).toLowerCase() + d.l.slice(1) + (d.t === 'bool' ? ' ' + f : ': ' + f) + '.';
  }
  /** Apply one change. nat = the native bridge (settingSet); store = localStorage. Returns {ok, say, need?}. */
  function apply(nat, store, key, value, ctx) {
    var d = BY[key]; if (!d) return { ok: false, say: 'I don\'t have that setting.' };
    if (d.w === 'n') {
      var r = {}; try { r = JSON.parse(nat.settingSet(key, String(value === true ? 'on' : value === false ? 'off' : value))); } catch (e) { r = { ok: false, say: 'That setting isn\'t available here.' }; }
      if (r.ok) {   // keep the app's own copy in step
        var po = readOpts(store, 'pp_opts'), ch = false;
        if (MIRROR[key]) { po[MIRROR[key]] = key === 'auto_off' ? +value : !!value; ch = true; }
        if (key === 'bg_listen' && value) { po.wake = true; ch = true; }
        if (key === 'listen_mode') { po.wake = value !== 'off'; if (value !== 'off') po.bgListen = true; ch = true; }
        if (ch) { store.setItem('pp_opts', JSON.stringify(po)); store.setItem('pp_opts_rev', String(Date.now())); }
      }
      return r;
    }
    var sk = d.w === 'o' ? 'pp_opts' : 'pp_aopts', o = readOpts(store, sk);
    if (d.w === 'a' && !Object.keys(o).length) o = { web: true, mobileDl: false };
    o[key] = value; store.setItem(sk, JSON.stringify(o)); store.setItem('pp_opts_rev', String(Date.now()));
    return { ok: true, say: confirmText(d, value, ctx), key: key, value: value };
  }
  function describe(key, vals, ctx) {
    var d = BY[key]; if (!d) return '';
    var v = vals[key];
    if (key === 'wake_phrase') return 'Your wake phrase is ' + fmt(d, v) + '.';
    if (key === 'music_mode') return 'While I listen, your music ' + (v === 'pause' ? 'pauses' : v === 'keep' ? 'keeps playing' : 'is lowered') + '.';
    return d.l + ' is ' + fmt(d, v, ctx) + '.';
  }
  function summary(vals, ctx) {
    var p = [];
    p.push('Answer in background is ' + (vals.answer_bg ? 'on' : 'off') + '.');
    p.push(vals.bg_listen ? 'I listen for ' + fmt(BY.wake_phrase, vals.wake_phrase) + ' even when Wonder Assistant is closed' + (vals.listen_mode === 'free' ? ', hands-free.' : '.') : 'I only listen while Wonder Assistant is open.');
    p.push(describe('music_mode', vals));
    var cvn = (ctx && ctx.voices || []).filter(function (v) { return v.id === vals.custom_voice; })[0];
    p.push('My voice: ' + (cvn ? cvn.name : fmt(BY.preset, vals.preset)) + (vals.effect && vals.effect !== 'none' ? ', ' + vals.effect + ' effect' : '') + '.');
    p.push('AI model: ' + fmt(BY.ai_model, vals.ai_model, ctx).replace(/ \(.*\)$/, '') + '. Web search ' + (vals.web === false ? 'off' : 'on') + '.');
    p.push('Conversations end after ' + (vals.convoIdle || 15) + ' seconds of silence.');
    p.push('Spoken replies ' + (vals.speak === false ? 'off' : 'on') + ', bubble ' + (vals.bubble ? 'on' : 'off') + ', talking face ' + (vals.talk_face ? 'on' : 'off') + '.');
    p.push('Say “show settings” to change anything.');
    return p.join(' ');
  }
  var api = { DEFS: DEFS, BY: BY, parse: parse, apply: apply, values: values, ctxOf: ctxOf, fmt: fmt, describe: describe, summary: summary, dynChoices: dynChoices, norm: norm, findDef: findDef, valueOf: valueOf };
  if (typeof module !== 'undefined') module.exports = api; else root.PPSettings = api;
})(this);
