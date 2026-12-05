/* On-device GGUF via vendored wllama (llama.cpp WASM). Models are optional sha-checked downloads. */
(function (root) {
  'use strict';
  var MODELS = [
    { id: 'qwen3-0.6b', name: 'Qwen3 0.6B (Q4_K_M)',
      url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
      bytes: 396705472, sha256: 'ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a',
      note: 'Smallest offline brain for iPhone. About 400 MB. Best starting point in Safari.', kind: 'chat' },
    { id: 'qwen3-1.7b', name: 'Qwen3 1.7B (Q4_K_M)',
      url: 'https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
      bytes: 1282439264, sha256: 'd2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5',
      note: 'Same file as Android. About 1.3 GB. Needs a recent iPhone with plenty of free memory.', kind: 'chat' }
  ];
  var CACHE = 'wonder-models-v1';
  var ready = {};      // id -> true once sha-checked blob is cached
  var progress = {};   // id -> {status, done, reason}
  var active = 'qwen3-0.6b';
  var loadedId = null;
  var engine = null;
  var loadingLib = null;
  var cancel = {};
  var libOk = typeof WebAssembly === 'object';

  function emit(obj) {
    try { if (root.PP && root.PP.cb) root.PP.cb('llm', JSON.stringify(obj)); } catch (e) {}
  }
  function byId(id) { for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === id) return MODELS[i]; return null; }

  /* Incremental SHA-256 (public-domain style compact hasher). */
  function Sha256() {
    this.h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    this.k = new Uint32Array([
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ]);
    this.buf = new Uint8Array(64);
    this.buflen = 0;
    this.n = 0;
  }
  Sha256.prototype.update = function (u8) {
    var i = 0;
    this.n += u8.length;
    if (this.buflen) {
      while (i < u8.length && this.buflen < 64) this.buf[this.buflen++] = u8[i++];
      if (this.buflen === 64) { this._block(this.buf, 0); this.buflen = 0; }
    }
    while (i + 64 <= u8.length) { this._block(u8, i); i += 64; }
    while (i < u8.length) this.buf[this.buflen++] = u8[i++];
    return this;
  };
  Sha256.prototype._block = function (u8, off) {
    var w = new Uint32Array(64), i, a, b, c, d, e, f, g, h, s0, s1, t1, t2, ch, maj, rr;
    for (i = 0; i < 16; i++) w[i] = (u8[off+i*4]<<24)|(u8[off+i*4+1]<<16)|(u8[off+i*4+2]<<8)|u8[off+i*4+3];
    for (i = 16; i < 64; i++) {
      s0 = ((w[i-15]>>>7)|(w[i-15]<<25))^((w[i-15]>>>18)|(w[i-15]<<14))^(w[i-15]>>>3);
      s1 = ((w[i-2]>>>17)|(w[i-2]<<15))^((w[i-2]>>>19)|(w[i-2]<<13))^(w[i-2]>>>10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    a=this.h[0];b=this.h[1];c=this.h[2];d=this.h[3];e=this.h[4];f=this.h[5];g=this.h[6];h=this.h[7];
    for (i = 0; i < 64; i++) {
      s1 = ((e>>>6)|(e<<26))^((e>>>11)|(e<<21))^((e>>>25)|(e<<7));
      ch = (e & f) ^ (~e & g);
      t1 = (h + s1 + ch + this.k[i] + w[i]) >>> 0;
      s0 = ((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10));
      maj = (a & b) ^ (a & c) ^ (b & c);
      t2 = (s0 + maj) >>> 0;
      h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
    }
    this.h[0]=(this.h[0]+a)>>>0; this.h[1]=(this.h[1]+b)>>>0; this.h[2]=(this.h[2]+c)>>>0; this.h[3]=(this.h[3]+d)>>>0;
    this.h[4]=(this.h[4]+e)>>>0; this.h[5]=(this.h[5]+f)>>>0; this.h[6]=(this.h[6]+g)>>>0; this.h[7]=(this.h[7]+h)>>>0;
  };
  Sha256.prototype.hex = function () {
    var bit = this.n * 8, buflen = this.buflen, buf = new Uint8Array(64);
    buf.set(this.buf.subarray(0, buflen));
    buf[buflen] = 0x80;
    var h = this.h, saved = new Uint32Array(h);
    if (buflen > 55) { this._block(buf, 0); buf = new Uint8Array(64); }
    buf[56] = (Math.floor(bit / 0x100000000) >>> 24) & 255;
    buf[57] = (Math.floor(bit / 0x100000000) >>> 16) & 255;
    buf[58] = (Math.floor(bit / 0x100000000) >>> 8) & 255;
    buf[59] = (Math.floor(bit / 0x100000000)) & 255;
    buf[60] = (this.n << 3 >>> 24) & 255;
    buf[61] = (this.n << 3 >>> 16) & 255;
    buf[62] = (this.n << 3 >>> 8) & 255;
    buf[63] = (this.n << 3) & 255;
    this._block(buf, 0);
    var out = '', i, v;
    for (i = 0; i < 8; i++) { v = this.h[i]; out += ('00000000' + v.toString(16)).slice(-8); }
    this.h = saved;
    return out;
  };

  function cacheKey(m) { return new Request('https://wonder.local/models/' + m.id + '.gguf'); }

  function openCache() { return caches.open(CACHE); }

  function rememberReady() {
    try { localStorage.setItem('pp_llm_ready', JSON.stringify(ready)); localStorage.setItem('pp_llm_active', active); } catch (e) {}
  }
  function restoreReady() {
    try {
      var r = JSON.parse(localStorage.getItem('pp_llm_ready') || '{}');
      var a = localStorage.getItem('pp_llm_active');
      if (a) active = a;
      return openCache().then(function (c) {
        return Promise.all(MODELS.map(function (m) {
          if (!r[m.id]) return null;
          return c.match(cacheKey(m)).then(function (res) { if (res) ready[m.id] = true; });
        }));
      }).catch(function () {});
    } catch (e) { return Promise.resolve(); }
  }

  function state() {
    var mock = !!root.__WONDER_LLM_MOCK__;
    return {
      models: MODELS.map(function (m) {
        var p = progress[m.id] || {};
        return {
          id: m.id, name: m.name, bytes: m.bytes, sha256: m.sha256, kind: m.kind, note: m.note,
          ready: !!ready[m.id], status: p.status || (ready[m.id] ? 'ready' : ''), done: p.done || (ready[m.id] ? m.bytes : 0)
        };
      }),
      active: active,
      lib: mock || libOk,
      loaded: mock ? !!ready[active] && loadedId === active : loadedId === active,
      inferReady: mock ? !!(ready[active] && loadedId === active) : !!(engine && loadedId === active),
      engine: mock ? 'mock' : 'wllama-4.0.0',
      recommended: 'qwen3-0.6b',
      vision: false
    };
  }

  function download(id, allowMobile) {
    var m = byId(id); if (!m) return 'unknown';
    if (ready[id]) return 'ok';
    if (progress[id] && (progress[id].status === 'downloading' || progress[id].status === 'verifying')) return 'busy';
    if (root.navigator && root.navigator.onLine === false) {
      progress[id] = { status: 'waiting_network', done: 0 };
      emit({ type: 'progress', id: id });
      return 'waiting';
    }
    if (root.__WONDER_LLM_MOCK__) {
      progress[id] = { status: 'downloading', done: 0 };
      setTimeout(function () {
        progress[id] = { status: 'verifying', done: m.bytes };
        emit({ type: 'progress', id: id });
        setTimeout(function () {
          ready[id] = true; progress[id] = { status: 'ready', done: m.bytes }; rememberReady();
          emit({ type: 'model', id: id, ok: true }); emit({ type: 'progress', id: id });
        }, 20);
      }, 20);
      return 'ok';
    }
    cancel[id] = false;
    progress[id] = { status: 'downloading', done: 0 };
    emit({ type: 'progress', id: id });
    var fetcher = (root.WonderLlm && root.WonderLlm._fetch) || root.fetch;
    Promise.resolve(fetcher.call(root, m.url, { mode: 'cors' })).then(function (res) {
      if (!res.ok || !res.body) throw new Error('http ' + res.status);
      var reader = res.body.getReader();
      var chunks = [];
      var hasher = new Sha256();
      var got = 0;
      function pump() {
        if (cancel[id]) { throw new Error('cancel'); }
        return reader.read().then(function (r) {
          if (r.done) return;
          chunks.push(r.value); hasher.update(r.value); got += r.value.length;
          progress[id] = { status: 'downloading', done: got };
          if (got % (2 * 1024 * 1024) < r.value.length) emit({ type: 'progress', id: id });
          return pump();
        });
      }
      return pump().then(function () {
        if (cancel[id]) throw new Error('cancel');
        progress[id] = { status: 'verifying', done: got };
        emit({ type: 'progress', id: id });
        var hex = hasher.hex();
        if (hex !== m.sha256) {
          progress[id] = { status: 'checksum_failed', done: 0 };
          emit({ type: 'model', id: id, ok: false }); emit({ type: 'progress', id: id });
          return;
        }
        var blob = new Blob(chunks, { type: 'application/octet-stream' });
        return openCache().then(function (c) { return c.put(cacheKey(m), new Response(blob, { headers: { 'Content-Type': 'application/octet-stream', 'X-SHA256': hex } })); }).then(function () {
          ready[id] = true; progress[id] = { status: 'ready', done: m.bytes }; rememberReady();
          emit({ type: 'model', id: id, ok: true }); emit({ type: 'progress', id: id });
        });
      });
    }).catch(function (err) {
      if (String(err && err.message) === 'cancel') { progress[id] = { status: '', done: 0 }; emit({ type: 'progress', id: id }); return; }
      progress[id] = { status: 'failed', done: progress[id] && progress[id].done || 0 };
      emit({ type: 'progress', id: id });
    });
    return 'ok';
  }

  function loadLib() {
    if (root.__WONDER_LLM_MOCK__) return Promise.resolve(null);
    if (engine) return Promise.resolve(engine);
    if (loadingLib) return loadingLib;
    var wasm = new URL('wllama/wllama-compat.wasm', document.baseURI).href;
    var mod = new URL('wllama/wllama.min.mjs', document.baseURI).href;
    loadingLib = import(mod).then(function (ns) {
      var Wllama = ns.Wllama || ns.default;
      var w = new Wllama({ default: wasm });
      if (w.setCompat) w.setCompat({ wasm: wasm });
      engine = w;
      return w;
    }).catch(function (err) {
      loadingLib = null; libOk = false; throw err;
    });
    return loadingLib;
  }

  function blobFor(id) {
    var m = byId(id);
    return openCache().then(function (c) { return c.match(cacheKey(m)); }).then(function (res) { return res ? res.blob() : null; });
  }

  function ensureLoaded(id, reqId) {
    if (root.__WONDER_LLM_MOCK__) { loadedId = id; return Promise.resolve(true); }
    if (engine && loadedId === id) return Promise.resolve(true);
    emit({ type: 'loading', id: reqId });
    return loadLib().then(function (w) {
      return blobFor(id).then(function (blob) {
        if (!blob) throw new Error('missing');
        var file = new File([blob], id + '.gguf', { type: 'application/octet-stream' });
        return w.loadModelFromBlob ? w.loadModelFromBlob(file, { n_ctx: 2048, n_threads: 1 }) : w.loadModel(file, { n_ctx: 2048, n_threads: 1 });
      }).then(function () { loadedId = id; emit({ type: 'loaded', id: reqId }); return true; });
    });
  }

  function generate(id, msgs, maxTok, temp) {
    msgs = typeof msgs === 'string' ? (function () { try { return JSON.parse(msgs); } catch (e) { return []; } })() : (msgs || []);
    var mid = active;
    if (!ready[mid] && !(root.__WONDER_LLM_MOCK__ && ready[mid])) {
      emit({ type: 'error', id: id, error: 'no_model', text: '' });
      return false;
    }
    if (root.__WONDER_LLM_MOCK__) {
      loadedId = mid;
      emit({ type: 'loading', id: id });
      setTimeout(function () {
        emit({ type: 'loaded', id: id });
        var text = (root.__WONDER_LLM_MOCK__.reply) || 'Hello from the on-device brain.';
        var i = 0;
        function tick() {
          if (i >= text.length) { emit({ type: 'done', id: id, text: text }); return; }
          var piece = text.slice(i, i + 8); i += 8;
          emit({ type: 'token', id: id, text: piece });
          setTimeout(tick, 5);
        }
        tick();
      }, 10);
      return true;
    }
    ensureLoaded(mid, id).then(function (w) {
      var inst = engine;
      var opts = { nPredict: maxTok || 200, sampling: { temp: temp == null ? 0.5 : temp } };
      function onTok(tok) { if (tok) emit({ type: 'token', id: id, text: String(tok) }); }
      var p;
      if (inst.createChatCompletion) p = inst.createChatCompletion({ messages: msgs, nPredict: opts.nPredict, sampling: opts.sampling, onNewToken: function (t) { onTok(t); } });
      else if (inst.chat) p = inst.chat(msgs, { nPredict: opts.nPredict, temp: opts.sampling.temp, onNewToken: onTok });
      else p = inst.createCompletion ? inst.createCompletion(msgs.map(function (m) { return (m.role || '') + ': ' + m.content; }).join('\n') + '\nassistant:', opts) : Promise.reject(new Error('no api'));
      return Promise.resolve(p).then(function (out) {
        var text = typeof out === 'string' ? out : (out && (out.content || out.text || (out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content))) || '';
        emit({ type: 'done', id: id, text: text });
      });
    }).catch(function (err) {
      emit({ type: 'error', id: id, error: String(err && err.message || err || 'error') });
    });
    return true;
  }

  restoreReady();

  root.WonderLlm = { state: state, download: download, generate: generate, models: MODELS, Sha256: Sha256 };

  var N = root.PilotNative;
  if (N) {
    N.llmState = function () { return JSON.stringify(state()); };
    N.llmInfo = N.llmState;
    N.llmDownload = function (id, allowMobile) { return download(id, allowMobile); };
    N.llmCancel = function (id) { cancel[id] = true; if (progress[id]) progress[id].status = 'paused'; emit({ type: 'progress', id: id }); return true; };
    N.llmDelete = function (id) {
      ready[id] = false; progress[id] = { status: '', done: 0 }; if (loadedId === id) loadedId = null; rememberReady();
      openCache().then(function (c) { return c.delete(cacheKey(byId(id) || { id: id })); }).catch(function () {});
      return true;
    };
    N.llmActive = function (id) { if (byId(id)) { active = id; rememberReady(); } return true; };
    N.llmGenerate = function (id, msgs, maxTok, temp) { return generate(id, msgs, maxTok, temp); };
    N.llmStop = function () { try { if (engine && engine.stop) engine.stop(); } catch (e) {} return true; };
    N.llmVision = function (id) { emit({ type: 'error', id: id, error: 'no_vision' }); return false; };
  }
})(typeof window !== 'undefined' ? window : this);
