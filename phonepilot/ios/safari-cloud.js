/* Cloud AI for the Safari PWA: same presets as Android 2.13, incremental SSE, keys only in PPVault/localStorage. */
(function (root) {
  'use strict';
  var PRESETS = [
    { id: 'xai', label: 'xAI Grok', base: 'https://api.x.ai/v1', model: 'grok-4.7', protocol: 'openai', keyAt: 'console.x.ai' },
    { id: 'openai', label: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', protocol: 'openai', keyAt: 'platform.openai.com' },
    { id: 'anthropic', label: 'Anthropic Claude', base: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5', protocol: 'anthropic', keyAt: 'console.anthropic.com' },
    { id: 'gemini', label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash', protocol: 'gemini', keyAt: 'aistudio.google.com' },
    { id: 'openrouter', label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', protocol: 'openai', keyAt: 'openrouter.ai/keys' },
    { id: 'custom', label: 'Other (OpenAI-compatible)', base: '', model: '', protocol: 'openai', keyAt: '' }
  ];
  var STORE = 'pp_cloud_ios';
  var cfg = { on: false, provider: 'openai', keys: {}, base: '', model: '', stream: true, tools: true, ground: false, visionModel: '', key: '' };
  var abort = null;

  function emit(ev, obj) {
    try { if (root.PP && root.PP.cb) root.PP.cb(ev, JSON.stringify(obj)); } catch (e) {}
  }
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function preset(id) { for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i]; return PRESETS[PRESETS.length - 1]; }
  function load() {
    try {
      var s = J(localStorage.getItem(STORE)) || {};
      cfg.on = !!s.on;
      cfg.provider = s.provider || 'openai';
      cfg.keys = s.keys || {};
      cfg.stream = s.stream !== false;
      cfg.tools = s.tools !== false;
      cfg.ground = !!s.ground;
      cfg.visionModel = s.visionModel || '';
      var p = preset(cfg.provider);
      var k = cfg.keys[cfg.provider] || {};
      cfg.key = k.key || s.key || '';
      cfg.base = k.base || s.base || p.base || '';
      cfg.model = k.model || s.model || p.model || '';
    } catch (e) {}
  }
  function persist() {
    var keys = cfg.keys || {};
    keys[cfg.provider] = { key: cfg.key, base: cfg.base, model: cfg.model };
    cfg.keys = keys;
    localStorage.setItem(STORE, JSON.stringify({
      on: !!cfg.on, provider: cfg.provider, keys: keys, stream: cfg.stream !== false,
      tools: cfg.tools !== false, ground: !!cfg.ground, visionModel: cfg.visionModel || '',
      base: cfg.base, model: cfg.model
    }));
  }
  function hint() { return cfg.key ? ('…' + String(cfg.key).slice(-4)) : ''; }
  function state() {
    var p = preset(cfg.provider);
    return {
      on: !!cfg.on, hasKey: !!cfg.key, keyHint: hint(), base: cfg.base || p.base || '',
      model: cfg.model || p.model || '', provider: cfg.provider, protocol: p.protocol,
      stream: cfg.stream !== false, tools: cfg.tools !== false, ground: !!cfg.ground,
      usable: !!(cfg.on && cfg.key && (cfg.base || p.base) && (cfg.model || p.model)),
      visionModel: cfg.visionModel || '', presets: PRESETS, label: p.label, keyAt: p.keyAt
    };
  }
  function configure(raw) {
    var o = typeof raw === 'string' ? J(raw) : raw; if (!o) return state();
    if (o.clearKey) {
      cfg.key = '';
      if (cfg.keys[cfg.provider]) cfg.keys[cfg.provider].key = '';
      persist(); return state();
    }
    if (o.provider && o.provider !== cfg.provider) {
      var keys = cfg.keys || {};
      keys[cfg.provider] = { key: cfg.key, base: cfg.base, model: cfg.model };
      cfg.keys = keys;
      cfg.provider = o.provider;
      var k = keys[cfg.provider] || {};
      var p = preset(cfg.provider);
      cfg.key = k.key || '';
      cfg.base = k.base || p.base || '';
      cfg.model = k.model || p.model || '';
    }
    if (o.on != null) cfg.on = !!o.on;
    if (o.key) cfg.key = String(o.key).trim();
    if (o.base != null) cfg.base = String(o.base).trim().replace(/\/+$/, '');
    if (o.model != null) cfg.model = String(o.model).trim();
    if (o.visionModel != null) cfg.visionModel = String(o.visionModel).trim();
    if (o.stream != null) cfg.stream = !!o.stream;
    if (o.tools != null) cfg.tools = !!o.tools;
    if (o.ground != null) cfg.ground = !!o.ground;
    persist();
    return state();
  }

  function headers(kind) {
    var h = { 'Content-Type': 'application/json' };
    if (kind === 'anthropic') {
      h['x-api-key'] = cfg.key;
      h['anthropic-version'] = '2023-06-01';
      h['anthropic-dangerous-direct-browser-access'] = 'true';
    } else {
      h.Authorization = 'Bearer ' + cfg.key;
      if (cfg.provider === 'openrouter') {
        h['HTTP-Referer'] = location.origin;
        h['X-Title'] = 'Wonder Assistant';
      }
    }
    return h;
  }
  function label() { return preset(cfg.provider).label; }
  function errKind(status, t) {
    if (status === 401 || status === 403) return { error: 'auth', msg: label() + ' refused this key. Check you copied all of it and that it is a ' + label() + ' key.' };
    if (status === 429) return { error: 'quota', msg: label() + ' says the key is over its quota or rate limit. Check your plan or billing there.' };
    if (status === 404) return { error: 'http404', msg: label() + ' doesn’t know the model “' + cfg.model + '”. Check the model name under Advanced.' };
    var m; try { var j = JSON.parse(t); m = (j.error && (j.error.message || j.error)) || t.slice(0, 160); } catch (e) { m = (t || ('HTTP ' + status)).slice(0, 160); }
    return { error: 'http' + status, msg: label() + ' had a problem (' + status + '): ' + m };
  }
  function netErr() {
    return { error: 'offline', msg: (root.navigator && root.navigator.onLine === false)
      ? 'You’re offline, so I can’t reach ' + label() + '.'
      : 'I couldn’t reach ' + label() + '. Check your internet connection (or the address under Advanced).' };
  }

  function readSse(res, onDelta, pick) {
    if (!res.body || !res.body.getReader) {
      return res.text().then(function (t) {
        var full = '', tools = [];
        t.split('\n').forEach(function (line) {
          if (line.indexOf('data:') !== 0) return;
          var raw = line.slice(5).trim(); if (!raw || raw === '[DONE]') return;
          try { var got = pick(JSON.parse(raw)); if (got) { if (got.text) { full += got.text; if (onDelta) onDelta(got.text, full); } if (got.tools) tools = tools.concat(got.tools); } } catch (e) {}
        });
        return { text: full, tools: tools };
      });
    }
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = '', full = '', tools = [];
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return { text: full, tools: tools };
        buf += dec.decode(r.value, { stream: true });
        var parts = buf.split('\n'); buf = parts.pop();
        for (var i = 0; i < parts.length; i++) {
          var line = parts[i].replace(/\r$/, '');
          if (line.indexOf('data:') !== 0) continue;
          var raw = line.slice(5).trim(); if (!raw || raw === '[DONE]') continue;
          try {
            var got = pick(JSON.parse(raw));
            if (got && got.text) { full += got.text; if (onDelta) onDelta(got.text, full); }
            if (got && got.tools) tools = tools.concat(got.tools);
          } catch (e) {}
        }
        return pump();
      });
    }
    return pump();
  }

  function asOpenAiTools(tools) {
    if (!tools || !tools.length) return null;
    return tools.map(function (t) {
      if (t.type === 'function' && t.function) return t;
      return { type: 'function', function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } } };
    });
  }

  function chat(req, onDelta) {
    var p = preset(cfg.provider);
    var kind = p.protocol;
    var msgs = (req && req.messages) || [];
    var maxTok = (req && (req.maxTok || req.max_tokens)) || 400;
    var temp = (req && req.temp != null) ? req.temp : undefined;
    var tools = (cfg.tools !== false) ? asOpenAiTools(req && req.tools) : null;
    var fetcher = (root.WonderCloud && root.WonderCloud._fetch) || root.fetch;
    if (root.navigator && root.navigator.onLine === false && !(root.WonderCloud && root.WonderCloud._fetch)) {
      return Promise.reject(netErr());
    }
    if (abort) { try { abort.abort(); } catch (e) {} }
    abort = new AbortController();
    var signal = abort.signal;
    var base = (cfg.base || p.base || '').replace(/\/+$/, '');

    if (kind === 'anthropic') {
      var sys = [], rest = [];
      msgs.forEach(function (m) { if (m.role === 'system') sys.push(m.content); else rest.push({ role: m.role === 'assistant' ? 'assistant' : (m.role === 'tool' ? 'user' : 'user'), content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }); });
      var body = { model: cfg.model || p.model, max_tokens: maxTok, stream: cfg.stream !== false, messages: rest };
      if (sys.length) body.system = sys.join('\n');
      if (temp != null) body.temperature = temp;
      var url = base.replace(/\/v1$/, '') + '/v1/messages';
      return Promise.resolve(fetcher.call(root, url, { method: 'POST', headers: headers('anthropic'), body: JSON.stringify(body), signal: signal }))
        .then(function (res) {
          if (!res.ok) return res.text().then(function (t) { throw errKind(res.status, t); });
          var toolAcc = {};
          return readSse(res, onDelta, function (j) {
            if (j.type === 'content_block_delta' && j.delta && j.delta.text) return { text: j.delta.text };
            if (j.type === 'content_block_start' && j.content_block && j.content_block.type === 'tool_use') {
              toolAcc[j.index] = { id: j.content_block.id, name: j.content_block.name, args: '' };
            }
            if (j.type === 'content_block_delta' && j.delta && j.delta.partial_json && toolAcc[j.index]) {
              toolAcc[j.index].args += j.delta.partial_json;
            }
            if (j.type === 'message_stop') {
              var ts = Object.keys(toolAcc).map(function (k) { var t = toolAcc[k]; return { id: t.id, name: t.name, args: t.args || '{}' }; });
              return ts.length ? { tools: ts } : null;
            }
            return null;
          });
        });
    }

    if (kind === 'gemini') {
      var sys2 = [], contents = [];
      msgs.forEach(function (m) {
        if (m.role === 'system') { sys2.push(m.content); return; }
        contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }] });
      });
      var urlG = base + '/models/' + encodeURIComponent(cfg.model || p.model) + ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(cfg.key);
      var gBody = { contents: contents, generationConfig: { maxOutputTokens: maxTok } };
      if (sys2.length) gBody.systemInstruction = { parts: [{ text: sys2.join('\n') }] };
      if (temp != null) gBody.generationConfig.temperature = temp;
      return Promise.resolve(fetcher.call(root, urlG, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gBody), signal: signal }))
        .then(function (res) {
          if (!res.ok) return res.text().then(function (t) { throw errKind(res.status, t); });
          return readSse(res, onDelta, function (j) {
            var c = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
            if (!c) return null;
            return { text: c.map(function (x) { return x.text || ''; }).join('') };
          });
        });
    }

    var urlO = base + '/chat/completions';
    var oBody = { model: cfg.model || p.model, messages: msgs, max_tokens: maxTok, stream: cfg.stream !== false };
    if (temp != null) oBody.temperature = temp;
    if (tools) oBody.tools = tools;
    var accTools = {};
    return Promise.resolve(fetcher.call(root, urlO, { method: 'POST', headers: headers('openai'), body: JSON.stringify(oBody), signal: signal }))
      .then(function (res) {
        if (!res.ok) return res.text().then(function (t) { throw errKind(res.status, t); });
        return readSse(res, onDelta, function (j) {
          var ch = j.choices && j.choices[0] && j.choices[0].delta;
          if (!ch) return null;
          var out = {};
          if (ch.content) out.text = ch.content;
          if (ch.tool_calls) {
            out.tools = [];
            ch.tool_calls.forEach(function (c) {
              var i = c.index || 0;
              if (!accTools[i]) accTools[i] = { id: c.id || ('t' + i), name: (c.function && c.function.name) || '', args: '' };
              if (c.id) accTools[i].id = c.id;
              if (c.function && c.function.name) accTools[i].name = c.function.name;
              if (c.function && c.function.arguments) accTools[i].args += c.function.arguments;
            });
            out.tools = Object.keys(accTools).map(function (k) { var t = accTools[k]; return { id: t.id, name: t.name, args: t.args || '{}' }; });
          }
          return (out.text || out.tools) ? out : null;
        });
      });
  }

  function run(id, req) {
    var st = state();
    if (!st.usable) {
      emit('cloud', { id: id, ok: false, error: 'off', msg: 'Cloud AI is off or no key is saved.' });
      return;
    }
    chat(req || {}, function (piece) { emit('cloudDelta', { id: id, text: piece }); })
      .then(function (r) { emit('cloud', { id: id, ok: true, text: (r && r.text) || '', tools: (r && r.tools) || [] }); })
      .catch(function (err) {
        if (err && err.name === 'AbortError') { emit('cloud', { id: id, ok: false, error: 'cancel', msg: 'Stopped.' }); return; }
        var e = err && err.error ? err : (err && err.msg ? err : netErr());
        emit('cloud', { id: id, ok: false, error: e.error || 'error', msg: e.msg || (err && err.message) || 'The AI service didn’t answer.' });
      });
  }

  load();
  root.WonderCloud = {
    state: state, configure: configure, run: run, chat: chat, presets: PRESETS,
    stop: function () { if (abort) try { abort.abort(); } catch (e) {} },
    applyPreset: function (id) { configure({ provider: id }); return state(); },
    save: function (o) { return Promise.resolve(configure(o || {})); },
    load: function () { return Promise.resolve(state()); },
    usable: function () { return state().usable; },
    PRESETS: PRESETS.reduce(function (a, p) { a[p.id] = p; return a; }, {})
  };
  var N = root.PilotNative;
  if (N) {
    N.cloudState = function () { return JSON.stringify(state()); };
    N.cloudConfig = function (s) { return JSON.stringify(configure(s)); };
    N.cloudAsk = function (id, msgs, maxTok) {
      var m = typeof msgs === 'string' ? J(msgs) : msgs;
      run(id, { messages: m || [], maxTok: maxTok || 220 });
      return true;
    };
    N.cloudStream = function (id, req) {
      var r = typeof req === 'string' ? J(req) : req;
      run(id, r || {});
      return true;
    };
  }
})(typeof window !== 'undefined' ? window : this);
