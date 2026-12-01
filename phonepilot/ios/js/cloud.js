/* Optional cloud AI with the user's own key. Streaming for OpenAI-compatible,
   Anthropic, and Gemini. The key is stored encrypted locally and is never shipped. */
(function (root) {
  'use strict';
  var PRESETS = {
    xai:        { name: 'xAI Grok',         base: 'https://api.x.ai/v1',                         model: 'grok-4',           kind: 'openai' },
    openai:     { name: 'OpenAI',           base: 'https://api.openai.com/v1',                    model: 'gpt-4o-mini',      kind: 'openai' },
    anthropic:  { name: 'Anthropic',        base: 'https://api.anthropic.com',                    model: 'claude-sonnet-4-5', kind: 'anthropic' },
    gemini:     { name: 'Google Gemini',    base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash', kind: 'gemini' },
    openrouter: { name: 'OpenRouter',       base: 'https://openrouter.ai/api/v1',                 model: 'openai/gpt-4o-mini', kind: 'openai' },
    compatible: { name: 'OpenAI-compatible', base: '',                                           model: '',                 kind: 'openai' }
  };
  var cfg = { on: false, provider: 'xai', key: '', base: PRESETS.xai.base, model: PRESETS.xai.model };
  var abort = null;

  function presets() { return PRESETS; }
  function applyPreset(id) {
    var p = PRESETS[id] || PRESETS.xai;
    cfg.provider = PRESETS[id] ? id : 'compatible';
    if (p.base) cfg.base = p.base;
    if (p.model) cfg.model = p.model;
  }
  function usable() { return !!(cfg.on && cfg.key && cfg.base && cfg.model); }
  function state() { return { on: cfg.on, provider: cfg.provider, base: cfg.base, model: cfg.model, hasKey: !!cfg.key, usable: usable() }; }

  function loadFromStore() {
    var S = root.WonderStore;
    if (!S) return Promise.resolve(state());
    return S.ready().then(function () {
      var s = S.get('cloud') || {};
      cfg.on = !!s.on;
      cfg.provider = s.provider || 'xai';
      cfg.key = s.key || '';
      cfg.base = s.base || (PRESETS[cfg.provider] || PRESETS.xai).base;
      cfg.model = s.model || (PRESETS[cfg.provider] || PRESETS.xai).model;
      return state();
    });
  }
  function save(next) {
    cfg = Object.assign({}, cfg, next || {});
    cfg.key = String(cfg.key || '').trim();
    cfg.base = String(cfg.base || '').trim().replace(/\/+$/, '');
    cfg.model = String(cfg.model || '').trim();
    return root.WonderStore.set('cloud', { on: !!cfg.on, provider: cfg.provider, key: cfg.key, base: cfg.base, model: cfg.model });
  }
  function clear() {
    cfg = { on: false, provider: 'xai', key: '', base: PRESETS.xai.base, model: PRESETS.xai.model };
    return root.WonderStore.del('cloud').then(function () { return state(); });
  }

  function stop() { if (abort) { try { abort.abort(); } catch (e) {} abort = null; } }

  function headers(kind) {
    var h = { 'Content-Type': 'application/json' };
    if (kind === 'anthropic') {
      h['x-api-key'] = cfg.key;
      h['anthropic-version'] = '2023-06-01';
      h['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (kind === 'gemini') {
      /* key goes in the query string */
    } else {
      h.Authorization = 'Bearer ' + cfg.key;
      if (cfg.provider === 'openrouter') {
        h['HTTP-Referer'] = location.origin;
        h['X-Title'] = 'Wonder Assistant';
      }
    }
    return h;
  }

  function splitSys(msgs) {
    var sys = [], rest = [];
    (msgs || []).forEach(function (m) {
      if (m.role === 'system') sys.push(m.content);
      else rest.push(m);
    });
    return { sys: sys.join('\n'), rest: rest };
  }

  function readSse(res, onDelta, pick) {
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = '', full = '';
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return full;
        buf += dec.decode(r.value, { stream: true });
        var parts = buf.split('\n'); buf = parts.pop();
        for (var i = 0; i < parts.length; i++) {
          var line = parts[i].replace(/\r$/, '');
          if (!line.indexOf('data:') && line.slice(5).trim() === '[DONE]') continue;
          if (line.indexOf('data:') !== 0) continue;
          var raw = line.slice(5).trim(); if (!raw) continue;
          try {
            var piece = pick(JSON.parse(raw));
            if (piece) { full += piece; if (onDelta) onDelta(piece, full); }
          } catch (e) {}
        }
        return pump();
      });
    }
    return pump();
  }

  function doFetch(url, init) {
    var fn = (root.WonderCloud && root.WonderCloud._fetch) || root.fetch;
    return fn.call(root, url, init);
  }

  function chat(opts) {
    opts = opts || {};
    if (!usable() && !opts.force) return Promise.reject(new Error('Cloud AI is off or no key is saved.'));
    var kind = (PRESETS[cfg.provider] || PRESETS.compatible).kind;
    var msgs = opts.messages || [];
    var maxTok = opts.maxTokens || 400;
    var onDelta = opts.onDelta;
    var image = opts.image; // { mime, data } base64 no prefix
    stop();
    abort = new AbortController();
    var signal = opts.signal || abort.signal;

    if (image) {
      // attach image to last user message
      var last = null;
      for (var i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') { last = msgs[i]; break; }
      if (last) {
        var text = typeof last.content === 'string' ? last.content : '';
        if (kind === 'anthropic') {
          last.content = [
            { type: 'image', source: { type: 'base64', media_type: image.mime || 'image/jpeg', data: image.data } },
            { type: 'text', text: text || 'What am I looking at? Describe it clearly.' }
          ];
        } else if (kind === 'gemini') {
          /* handled below */
        } else {
          last.content = [
            { type: 'text', text: text || 'What am I looking at? Describe it clearly.' },
            { type: 'image_url', image_url: { url: 'data:' + (image.mime || 'image/jpeg') + ';base64,' + image.data } }
          ];
        }
      }
    }

    if (kind === 'anthropic') {
      var sp = splitSys(msgs);
      var body = { model: cfg.model, max_tokens: maxTok, stream: true, messages: sp.rest.map(function (m) { return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }; }) };
      if (sp.sys) body.system = sp.sys;
      return doFetch(cfg.base.replace(/\/+$/, '') + '/v1/messages', { method: 'POST', headers: headers('anthropic'), body: JSON.stringify(body), signal: signal })
        .then(function (res) {
          if (!res.ok) return res.text().then(function (t) { throw new Error(errMsg(res.status, t)); });
          return readSse(res, onDelta, function (j) {
            if (j.type === 'content_block_delta' && j.delta && j.delta.text) return j.delta.text;
            return '';
          });
        });
    }

    if (kind === 'gemini') {
      var sp2 = splitSys(msgs);
      var contents = [];
      msgs.forEach(function (m) {
        if (m.role === 'system') return;
        var parts = [];
        if (image && m.role === 'user' && m === msgs[msgs.length - 1]) {
          parts.push({ text: (typeof m.content === 'string' ? m.content : '') || 'What am I looking at? Describe it clearly.' });
          parts.push({ inline_data: { mime_type: image.mime || 'image/jpeg', data: image.data } });
        } else {
          parts.push({ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) });
        }
        contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: parts });
      });
      var url = cfg.base.replace(/\/+$/, '') + '/models/' + encodeURIComponent(cfg.model) + ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(cfg.key);
      var gBody = { contents: contents, generationConfig: { maxOutputTokens: maxTok } };
      if (sp2.sys) gBody.systemInstruction = { parts: [{ text: sp2.sys }] };
      return doFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gBody), signal: signal })
        .then(function (res) {
          if (!res.ok) return res.text().then(function (t) { throw new Error(errMsg(res.status, t)); });
          return readSse(res, onDelta, function (j) {
            var c = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
            if (!c) return '';
            return c.map(function (p) { return p.text || ''; }).join('');
          });
        });
    }

    // OpenAI-compatible (xAI, OpenAI, OpenRouter, custom)
    var url2 = cfg.base.replace(/\/+$/, '') + '/chat/completions';
    var oBody = { model: cfg.model, messages: msgs, max_tokens: maxTok, stream: true };
    return doFetch(url2, { method: 'POST', headers: headers('openai'), body: JSON.stringify(oBody), signal: signal })
      .then(function (res) {
        if (!res.ok) return res.text().then(function (t) { throw new Error(errMsg(res.status, t)); });
        return readSse(res, onDelta, function (j) {
          var ch = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
          return ch || '';
        });
      });
  }

  function errMsg(status, t) {
    try { var j = JSON.parse(t); return (j.error && (j.error.message || j.error)) || t.slice(0, 200); }
    catch (e) { return (t || 'HTTP ' + status).slice(0, 200); }
  }

  function test() {
    return chat({
      force: true,
      maxTokens: 40,
      messages: [
        { role: 'system', content: 'Reply with a short confirmation that you are working, in one sentence, as Wonder Assistant.' },
        { role: 'user', content: 'Please confirm you can hear me.' }
      ]
    });
  }

  /* Adapter used by PPBrain.askCloud via env.cloudAsk(id, msgs, maxTok, kind). */
  function ask(id, msgs, maxTok, kind, onDelta) {
    return chat({ messages: msgs, maxTokens: maxTok || 220, onDelta: onDelta }).then(function (text) {
      return { id: id, ok: true, text: text, kind: kind };
    }).catch(function (err) {
      return { id: id, ok: false, msg: err && err.message ? err.message : String(err), kind: kind };
    });
  }

  root.WonderCloud = {
    PRESETS: PRESETS, presets: presets, applyPreset: applyPreset,
    load: loadFromStore, save: save, clear: clear, state: state, usable: usable,
    chat: chat, test: test, ask: ask, stop: stop,
    get cfg() { return cfg; }
  };
})(typeof window !== 'undefined' ? window : this);
