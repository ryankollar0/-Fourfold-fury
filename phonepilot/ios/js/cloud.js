/* Optional cloud AI with the user's own key. Streaming for OpenAI-compatible,
   Anthropic, and Gemini. The key is stored encrypted locally and is never shipped. */
(function (root) {
  'use strict';
  /* 1.1: same presets and default models as the Android app (2.12/2.13); the user can edit the model. */
  var PRESETS = {
    xai:        { name: 'xAI Grok',          base: 'https://api.x.ai/v1',                              model: 'grok-4.7',          kind: 'openai',    keyAt: 'console.x.ai' },
    openai:     { name: 'OpenAI',            base: 'https://api.openai.com/v1',                         model: 'gpt-6.2-sol',       kind: 'openai',    keyAt: 'platform.openai.com' },
    anthropic:  { name: 'Anthropic Claude',  base: 'https://api.anthropic.com/v1',                      model: 'claude-sonnet-5-5', kind: 'anthropic', keyAt: 'console.anthropic.com' },
    gemini:     { name: 'Google Gemini',     base: 'https://generativelanguage.googleapis.com/v1beta',  model: 'gemini-3.8-flash',  kind: 'gemini',    keyAt: 'aistudio.google.com' },
    openrouter: { name: 'OpenRouter',        base: 'https://openrouter.ai/api/v1',                      model: 'openrouter/auto',   kind: 'openai',    keyAt: 'openrouter.ai/keys' },
    compatible: { name: 'Other (OpenAI-compatible)', base: '',                                          model: '',                  kind: 'openai' }
  };
  var cfg = { on: false, provider: 'xai', key: '', base: PRESETS.xai.base, model: PRESETS.xai.model };
  var abort = null;

  function presets() { return PRESETS; }
  /* each service keeps its own key, address and model (switching back restores them), like the Android app */
  function applyPreset(id) {
    var p = PRESETS[id] || PRESETS.compatible, keys = cfg.keys || {};
    if (cfg.provider) keys[cfg.provider] = { key: cfg.key, base: cfg.base, model: cfg.model };
    cfg.keys = keys;
    cfg.provider = PRESETS[id] ? id : 'compatible';
    var k = keys[cfg.provider] || {};
    cfg.key = k.key || '';
    cfg.base = k.base || p.base || '';
    cfg.model = k.model || p.model || '';
  }
  function label() { return (PRESETS[cfg.provider] || PRESETS.compatible).name; }
  function usable() { return !!(cfg.on && cfg.key && cfg.base && cfg.model); }
  function state() { var p = PRESETS[cfg.provider] || PRESETS.compatible; return { on: cfg.on, provider: cfg.provider, label: p.name, keyAt: p.keyAt || '', protocol: p.kind, base: cfg.base, model: cfg.model, hasKey: !!cfg.key, keyHint: cfg.key ? '\u2026' + cfg.key.slice(-4) : '', usable: usable() }; }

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
      cfg.keys = s.keys || {};
      return state();
    });
  }
  function save(next) {
    cfg = Object.assign({}, cfg, next || {});
    cfg.key = String(cfg.key || '').trim();
    cfg.base = String(cfg.base || '').trim().replace(/\/+$/, '');
    cfg.model = String(cfg.model || '').trim();
    var keys = cfg.keys || {}; keys[cfg.provider] = { key: cfg.key, base: cfg.base, model: cfg.model }; cfg.keys = keys;
    return root.WonderStore.set('cloud', { on: !!cfg.on, provider: cfg.provider, key: cfg.key, base: cfg.base, model: cfg.model, keys: keys });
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
    return Promise.resolve().then(function () { return fn.call(root, url, init); }).catch(function (err) { throw netErr(err); });
  }

  function chat(opts) {
    opts = opts || {};
    if (!usable() && !opts.force) return Promise.reject(new Error('Cloud AI is off or no key is saved.'));
    if (root.navigator && root.navigator.onLine === false && !root.WonderCloud._fetch) return Promise.reject(netErr());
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
      return doFetch(cfg.base.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/messages', { method: 'POST', headers: headers('anthropic'), body: JSON.stringify(body), signal: signal })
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
    if (status === 401 || status === 403) return label() + ' refused this key. Check you copied all of it and that it is a ' + label() + ' key.';
    if (status === 429) return label() + ' says the key is over its quota or rate limit. Check your plan or billing there.';
    if (status === 404) return label() + ' doesn\u2019t know the model \u201c' + cfg.model + '\u201d. Check the model name under Advanced.';
    var m; try { var j = JSON.parse(t); m = (j.error && (j.error.message || j.error)) || t.slice(0, 160); } catch (e) { m = (t || 'HTTP ' + status).slice(0, 160); }
    return label() + ' had a problem (' + status + '): ' + m;
  }
  function netErr(err) {
    if (err && err.name === 'AbortError') return err;
    var e = new Error(root.navigator && root.navigator.onLine === false ? 'You\u2019re offline, so I can\u2019t reach ' + label() + '.' : 'I couldn\u2019t reach ' + label() + '. Check your internet connection (or the address under Advanced).');
    e.offline = true; return e;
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
    label: label,
    get cfg() { return cfg; }
  };
})(typeof window !== 'undefined' ? window : this);
