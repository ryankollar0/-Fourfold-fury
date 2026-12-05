/* Assistant tab: free on-device chat (llama.cpp + open model), free web lookups, and Wonder Assistant commands as tools. */
(function () {
  'use strict';
  var N = window.PilotNative, P = window.PilotParser, A = window.AssistCore;
  var $ = function (s) { return document.querySelector(s); };
  var CHAT_KEY = 'pp_chat', SUM_KEY = 'pp_chat_sum';
  var history = (function () { try { return (JSON.parse(localStorage.getItem(CHAT_KEY)) || []).filter(function (m) { return m && m.role && m.content && !m.ephemeral; }); } catch (e) { return []; } })(); // [{role, content, t}] persisted across sessions
  var summary = localStorage.getItem(SUM_KEY) || '';   // rolling summary of older turns
  var side = {};                  // side generations (summaries, command mapping) by request id
  function persist() { try { localStorage.setItem(CHAT_KEY, JSON.stringify(history.filter(function (m) { return !m.ephemeral; }).slice(-40))); localStorage.setItem(SUM_KEY, summary); } catch (e) {} }
  var cur = null;                 // current generation {id, el, text, round, sources, src}
  var webWait = {}, seq = 0, st = null, poll = null, isActive = false, listening = false;
  var aopts = JSON.parse(localStorage.getItem('pp_aopts') || '{"web":true,"mobileDl":false}');
  function save() { localStorage.setItem('pp_aopts', JSON.stringify(aopts)); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function gb(b) { return b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : Math.round(b / 1e6) + ' MB'; }

  // ---------- chat bubbles ----------
  function bubble(cls, html) { var d = document.createElement('div'); d.className = 'bub ' + cls; d.innerHTML = html; $('#chat').appendChild(d); scroll(); return d; }
  function scroll() { window.scrollTo(0, document.body.scrollHeight); }
  function setAi(el, text, done) { el.innerHTML = A.md(text, esc) || (done ? '' : '…'); el.classList.toggle('typing', !done); scroll(); }
  function addSources(el, src) { if (!src || !src.length) return; var d = document.createElement('div'); d.className = 'src'; d.innerHTML = src.map(function (s) { return '<a href="#" data-url="' + esc(s.url) + '">' + esc(s.name) + '</a>'; }).join(''); el.appendChild(d); }
  function addMeta(el, t) { var d = document.createElement('div'); d.className = 'meta'; d.textContent = t; el.appendChild(d); }
  $('#chat').addEventListener('click', function (e) { var a = e.target.closest('a[data-url]'); if (a) { e.preventDefault(); N.openUrl(a.dataset.url); } });

  // ---------- model card ----------
  function activeModel() { if (!st) return null; for (var i = 0; i < st.models.length; i++) if (st.models[i].id === st.active && st.models[i].ready) return st.models[i]; return null; }
  function refreshState() {
    st = J(N.llmState()); if (!st) return;
    var ready = st.models.filter(function (m) { return m.ready; }), act = activeModel(), downloading = false;
    $('#brainState').textContent = act ? '● ' + act.name.split(' (')[0] + (st.loaded ? ' · loaded' : '') : ready.length ? 'choose a model' : 'not downloaded';
    $('#brainCard').classList.toggle('compact', !!act);
    $('#modelList').innerHTML = st.models.map(function (m) {
      var s = m.status, pct = m.done && m.bytes ? Math.floor(100 * m.done / m.bytes) : 0, row;
      if (m.ready && m.kind === 'vision') row = '<span class="tag ok">Ready: “what am I looking at?” works offline</span><button class="btn sm ghost" data-del="' + m.id + '">Delete</button>';   // 2.12 offline eyes
      else if (m.ready) row = (m.id === st.active ? '<span class="tag ok">In use</span>' : '<button class="btn sm" data-use="' + m.id + '">Use this</button>') + '<button class="btn sm ghost" data-del="' + m.id + '">Delete</button>';
      else if (s === 'downloading' || s === 'waiting' || s === 'waiting_wifi' || s === 'waiting_network' || s === 'paused') {
        downloading = true;
        row = '<div class="bar"><div style="width:' + pct + '%"></div></div><small>' + (s === 'downloading' ? pct + '% · ' + gb(m.done || 0) + ' of ' + gb(m.bytes) : s === 'waiting_wifi' ? 'Waiting for Wi-Fi… (resumes automatically)' : s === 'waiting_network' ? 'Waiting for connection… (resumes automatically)' : s === 'paused' ? 'Paused, will resume' : 'Starting…') + '</small><button class="btn sm ghost" data-cancel="' + m.id + '">Cancel</button>';
      } else if (s === 'verifying') { downloading = true; row = '<small>Checking the file (sha256)…</small>'; }
      else row = (s === 'failed' ? '<small class="bad" role="status">' + (m.reason === 1006 ? 'Not enough free storage. Free up ' + gb(m.bytes + 3e8) + ' and try again.' : m.reason === 1007 ? 'Storage isn\'t available right now. Try again.' : 'The download stopped (connection or server problem). Tap Download to try again; finished parts are re-checked.') + '</small>' : s === 'checksum_failed' ? '<small class="bad" role="status">The file didn\'t match its checksum, so I deleted it to keep you safe. Try again.</small>' : '') + '<button class="btn sm" data-dl="' + m.id + '">Download ' + gb(m.bytes) + '</button>';
      return '<div class="model"><div class="mh"><b>' + esc(m.name) + '</b><span class="tag">' + gb(m.bytes) + '</span><span class="tag">' + m.license + '</span>' + (st.recommended === m.id ? '<span class="tag ok">Best for this phone</span>' : '') + (m.kind === 'vision' ? '<span class="tag">👁 vision</span>' : /^qwen3/.test(m.id) ? '<span class="tag">🧠 thinks step by step</span>' : '') + '</div><p>' + esc(m.note) + '</p><div class="row">' + row + '</div></div>';
    }).join('') + (st.lib ? '' : '<p class="muted small">The assistant engine is missing on this device (' + esc(st.libErr || '') + ').</p>');
    $('#aiInfo').textContent = act ? 'On-device · private · free' : 'No model yet: I can still run commands and look things up on the web';
    clearInterval(poll); poll = null;
    if (downloading && isActive) poll = setInterval(function () { if (!document.hidden) refreshState(); }, 1500);   // 2.13: no polling while the app is in the background
  }
  $('#modelList').addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.dataset.dl) {
      var m = st.models.filter(function (x) { return x.id === t.dataset.dl; })[0];
      var ram = PP.status() && PP.status().memory ? PP.status().memory.total : 0;
      var warn = m.id === 'qwen3-4b' && ram && ram < 7e9 ? '<br><br><b>Heads-up:</b> your phone has ' + gb(ram) + ' of RAM. Qwen3 4B needs about 8 GB; Qwen3 1.7B will run much more smoothly.' : /^qwen(2\.5-1\.5b|3-1\.7b)$/.test(m.id) && ram && ram < 5.5e9 ? '<br><br><b>Heads-up:</b> your phone has ' + gb(ram) + ' of RAM. The Lite model will run more smoothly.' : '';
      var wifi = N.onWifi();
      var body = 'This downloads <b>' + esc(m.name) + '</b> (' + gb(m.bytes) + ') once from Hugging Face. It is free and open source (Apache-2.0). ' + (m.kind === 'vision' ? 'After that “what am I looking at?” and “explain my screen” give a short description even offline (cloud vision, if you add a key, is far better).' : 'After that the assistant works offline, except for web lookups.') + '<br><br>' +
        (aopts.mobileDl ? 'Mobile data is allowed for this download.' : 'Wi-Fi only' + (wifi ? '.' : '. You\'re not on Wi-Fi right now, so it will start when you connect.')) + ' If the connection drops, the download resumes, and the file is checked with sha256 when it finishes.' + warn;
      document.getElementById('mTitle').textContent = m.kind === 'vision' ? 'Download offline vision?' : 'Download assistant brain?';
      document.getElementById('mBody').innerHTML = body;
      document.getElementById('modal').classList.remove('hidden');
      document.getElementById('mOk').onclick = function () {
        document.getElementById('modal').classList.add('hidden');
        var r = N.llmDownload(m.id, !!aopts.mobileDl);
        if (r === 'no_space') bubble('sys', 'Not enough free storage for this model. Free up ' + gb(m.bytes + 3e8) + ' and try again.');
        refreshState();
      };
      document.getElementById('mCancel').onclick = function () { document.getElementById('modal').classList.add('hidden'); };
    } else if (t.dataset.cancel) { N.llmCancel(t.dataset.cancel); refreshState(); }
    else if (t.dataset.del) {   // 2.13: deleting a 1+ GB download by accident is painful: ask first
      var dm = st.models.filter(function (x) { return x.id === t.dataset.del; })[0] || { name: 'this model', bytes: 0 };
      document.getElementById('mTitle').textContent = 'Delete ' + dm.name + '?';
      document.getElementById('mBody').innerHTML = 'This frees ' + gb(dm.bytes) + '. You can download it again later.';
      document.getElementById('modal').classList.remove('hidden');
      document.getElementById('mOk').onclick = function () { document.getElementById('modal').classList.add('hidden'); N.llmDelete(dm.id || t.dataset.del); refreshState(); };
      document.getElementById('mCancel').onclick = function () { document.getElementById('modal').classList.add('hidden'); };
    }
    else if (t.dataset.use) { N.llmActive(t.dataset.use); refreshState(); }
  });
  $('#optMobileDl').checked = aopts.mobileDl; $('#optMobileDl').onchange = function () { aopts.mobileDl = this.checked; save(); };
  $('#optWeb').checked = aopts.web; $('#optWeb').onchange = function () { aopts.web = this.checked; save(); };

  // ---------- conversation ----------
  var lastSrcA = 'typed';
  // after a spoken answer to a spoken question, keep listening briefly for a follow-up (no wake phrase)
  function speak(text, then) {
    var full = A.forSpeech(text), s = A.shortSpeech(full);
    if (!isActive && PP.say) { if (full) PP.say(full, then, null, s); else if (then) then(); return; } // conversation from the Voice tab / background: reply there
    if (s) PP.speak(s, then); else if (then) then();
    if (!then && s && lastSrcA === 'voice' && !PP.hasPending() && PP.armFollow) PP.armFollow();
  }
  function busy(on) { $('#aiSend').classList.toggle('hidden', on); $('#aiStop').classList.toggle('hidden', !on); }

  // run a Wonder Assistant command and collect what it says
  function runCommand(text, src, done) {
    var outs = [], asked = false, el = null;
    PP.setCapture(function (msg, action, isQuestion) {
      outs.push(msg); if (isQuestion) asked = true;
      el = bubble('ai act', esc(msg));
      if (action) { var b = document.createElement('button'); b.className = 'btn sm'; b.style.marginTop = '8px'; b.style.display = 'block'; b.textContent = action.label; b.onclick = action.run; el.appendChild(b); }
      if (isQuestion) { var row = document.createElement('div'); row.className = 'row2'; row.innerHTML = '<button class="btn sm ok">Yes</button><button class="btn sm ghost">No</button>'; row.children[0].onclick = function () { send('yes', 'typed'); }; row.children[1].onclick = function () { send('no', 'typed'); }; el.appendChild(row); }
    });
    PP.command(text, src);
    // async replies (permission prompts etc.) keep flowing into the chat while the tab is open
    var parts = P.splitCompound(text, new Date());
    setTimeout(function () { if (!isActive) PP.setCapture(null); done && done(outs.join(' '), asked); }, parts ? parts.length * 700 + 150 : 60);
  }

  function send(text, src) {
    text = String(text || '').trim(); if (!text) return;
    src = src || 'typed'; lastSrcA = src;
    if (cur) { N.llmStop(); }
    bubble('me', esc(text));
    $('#aiIn').value = ''; autosize();
    // a pending yes/no or follow-up question from a command takes priority
    if (PP.hasPending() || (window.PP_learnCommand && PP_learnCommand(text))) { runCommand(text, src, after(src)); return; }
    if (window.PPAbilities && PPAbilities.wants(text)) { history.push({ role: 'user', content: text, t: Date.now() }); persist(); runCommand(text, src, after(src)); return; }   // 2.7
    if (window.PPMailUI && PPMailUI.wants(text)) { history.push({ role: 'user', content: text, t: Date.now() }); persist(); runCommand(text, src, after(src)); return; }   // 2.6
    if (window.PPCreatorUI && PPCreatorUI.wants(text)) { history.push({ role: 'user', content: text, t: Date.now() }); persist(); runCommand(text, src, after(src)); return; }   // 2.5
    var rt = A.route(text);
    if (/^(?:(?:start )?(?:a )?new conversation|start over|fresh start|clear (?:the )?(?:chat|conversation)|forget (?:this|our) conversation|let'?s start over|reset (?:the )?conversation)$/i.test(text)) { newConversation(true); return; }
    if (rt.kind === 'command') { history.push({ role: 'user', content: text, t: Date.now() }); persist(); runCommand(text, src, after(src)); return; }
    chat(text, src);
  }
  function after(src) {
    return function (said, asked) {
      if (said) { history.push({ role: 'assistant', content: said, t: Date.now() }); persist(); }
      if (said) speak(said, asked && src === 'voice' ? function () { listen(); } : null);
    };
  }

  function chat(text, src) {
    if (window.PPDg && PPDg.noteChat) PPDg.noteChat();
    var act = activeModel();
    var wantWeb = aopts.web && A.needsWeb(text);
    if (window.AP && /\bauto ?pilot\b/i.test(text)) { var st0 = JSON.parse(N.autoState() || '{}'), ex = AP.explain(JSON.parse(N.autoLog() || '[]'), text, Date.now(), st0.params); if (ex) { setAi(bubble('ai', ''), ex, true); speak(ex); return; } }
    if (!act && window.AP && /\bauto ?pilot\b/i.test(text)) { var aps = AP.summarize(JSON.parse(N.autoLog() || '[]'), Date.now()); setAi(bubble('ai', ''), aps, true); speak(aps); return; }
    if (!act) { // canned path: no model downloaded
      if (aopts.web) {
        var el = bubble('ai typing', 'Looking that up…');
        lookup(text, function (res) {
          var ans = A.cannedAnswer(res, A.needsWeb(text));
          el.classList.remove('typing');
          if (ans) { setAi(el, ans + '\n\n*(Web answer. Download the free assistant brain above for real conversations.)*', true); addSources(el, A.sources(res)); speak(ans); }
          else { setAi(el, 'I couldn\'t find an answer online. For full conversations, download the free on-device brain above (one time, Wi-Fi).', true); speak('I couldn\'t find an answer online.'); }
        });
      } else {
        var m = 'To chat about anything, download the free on-device brain above (one-time, ' + (st && st.models[0] ? gb(st.models[1].bytes) + ' to ' + gb(st.models[0].bytes) : 'about 0.5 to 1.1 GB') + ', Wi-Fi). I can still run phone commands like “flashlight on” or “set a timer for 5 minutes”.';
        setAi(bubble('ai', ''), m, true); speak(m);
      }
      return;
    }
    history.push({ role: 'user', content: text, t: Date.now() }); persist();
    if (window.AP && /\bauto ?pilot\b/i.test(text)) history.push({ role: 'user', ephemeral: true, content: AP.logContext(JSON.parse(N.autoLog() || '[]'), Date.now(), 12, text) + '\n\nUsing this log, answer: ' + text });
    cur = { id: 'g' + (++seq), el: bubble('ai typing', '…'), text: '', round: 0, sources: [], src: src, q: text, t0: Date.now() };
    busy(true);
    if (wantWeb) {
      setAi(cur.el, '_Searching the web…_', false);
      var me = cur;
      lookup(text, function (res) { if (cur !== me) return; attachWeb(res, text); generate(); });
    } else generate();
  }
  function attachWeb(res, q) {
    var ctx = A.webContext(res);
    if (!ctx) return;
    cur.sources = cur.sources.concat(A.sources(res));
    var last = history[history.length - 1];
    var ask = last.role === 'user' ? last.content : q;
    var withCtx = 'Web search results for "' + q + '" (fetched just now):\n' + ctx + '\n\n' + (res.news && res.news.length ? 'Summarize the 2-3 most important recent headlines above (mention dates), then answer: ' : 'Using these results where relevant, answer: ') + ask;
    history.push({ role: 'user', content: withCtx, ephemeral: true });
  }
  function messages() {
    var dev = PP.status() && PP.status().device ? PP.status().device.maker + ' ' + PP.status().device.model + ', Android ' + PP.status().device.android : '';
    var h = history.slice(-12), out = [{ role: 'system', content: A.systemPrompt(new Date(), dev) + (window.PPLearn && PPLearn.promptBlock() ? '\n' + PPLearn.promptBlock() : '') + (window.PPSelf && PPSelf.promptBlock() ? '\n' + PPSelf.promptBlock() : '') + (summary ? '\nEarlier in this conversation (summary): ' + summary : '') }].concat(A.FEW_SHOT);
    // collapse: if an ephemeral web message follows a user message, keep only the ephemeral one
    for (var i = 0; i < h.length; i++) {
      if (h[i].role === 'user' && h[i + 1] && h[i + 1].ephemeral) continue;
      out.push({ role: h[i].role, content: h[i].content.slice(0, 2400) });
    }
    var last = out[out.length - 1];
    if (last && last.role === 'user' && A.followUpHint) { var pu = null; for (var j = h.length - 2; j >= 0; j--) if (h[j].role === 'user' && !h[j].ephemeral) { pu = h[j].content; break; } last.content = A.followUpHint(last.content, pu); }
    return out;
  }
  function generate() {
    cur.text = '';
    setAi(cur.el, '…', false);
    N.llmGenerate(cur.id, JSON.stringify(messages()), 384, 0.6);
  }
  function finish(meta) {
    var c = cur; cur = null; busy(false);
    var t = A.parseTools(c.text);
    var shown = t.clean;
    // drop the ephemeral web context from history now that it's been used, and keep the answer
    history = history.filter(function (m) { return !m.ephemeral; });
    if (shown) history.push({ role: 'assistant', content: shown, t: Date.now() });
    persist(); setTimeout(compact, 1500);
    setAi(c.el, shown || (t.cmds.length ? '' : '(no answer)'), true);
    c.el.classList.remove('typing');
    addSources(c.el, c.sources);
    if (meta) addMeta(c.el, meta);
    if (!shown && t.cmds.length) c.el.remove();
    var said = [];
    if (!t.cmds.length) { var imp = A.impliedCommand(c.q, shown); if (imp) t.cmds.push(imp); }
    t.cmds.slice(0, 3).forEach(function (cmd) { runCommand(cmd, c.src, function (out) { if (out) { said.push(out); history.push({ role: 'assistant', content: '(done: ' + out + ')' }); } }); });
    setTimeout(function () { var s = [shown].concat(said).filter(Boolean).join(' '); if (s) speak(s); }, 120);
  }

  function lookup(q, cb) { var id = 'w' + (++seq); webWait[id] = cb; N.webLookup(id, q); setTimeout(function () { if (webWait[id]) { delete webWait[id]; cb({}); } }, 20000); }

  // ---------- native events ----------
  window.PA = {
    active: function () { return isActive; },
    send: send,
    tabChanged: function (t) {
      isActive = t === 'assistant';
      if (isActive) { PP.setCapture(null); refreshState(); if (!$('#chat').children.length) greet(); }
      else { PP.setCapture(null); clearInterval(poll); poll = null; }
    },
    onWeb: function (d) { var f = webWait[d.id]; delete webWait[d.id]; if (f) f(d.result || {}); },
    onLlm: function (d) {
      if (d.type === 'model') { refreshState(); if (d.ok) bubble('sys', 'Assistant brain downloaded and verified ✓'); else bubble('sys', 'The downloaded file failed its check, so I deleted it. Please try again.'); return; }
      if (d.type === 'progress') { refreshState(); return; }
      if (side[d.id]) { var sd = side[d.id]; if (d.type === 'token') sd.text += d.text; else if (d.type === 'done' || d.type === 'error') { delete side[d.id]; clearTimeout(sd.timer); sd.cb(d.type === 'done' ? (d.text || sd.text) : null); } return; }
      if (!cur || d.id !== cur.id) return;
      if (d.type === 'loading') setAi(cur.el, '_Loading the assistant brain (first time takes a few seconds)…_', false);
      else if (d.type === 'loaded') { refreshState(); setAi(cur.el, '…', false); }
      else if (d.type === 'token') { cur.text += d.text; setAi(cur.el, A.visibleStream(cur.text), false); }
      else if (d.type === 'done') {
        cur.text = d.text || cur.text;
        var t = A.parseTools(cur.text);
        var gen = d.ms - (d.firstMs || 0), tps = d.tokens > 1 && gen > 0 ? ((d.tokens - 1) / (gen / 1000)).toFixed(1) : '';
        if (t.searches.length && cur.round < 2 && aopts.web) {
          cur.round++; var q = t.searches[0], me = cur;
          setAi(cur.el, '_Searching the web for “' + esc(q) + '”…_', false);
          lookup(q, function (res) { if (cur !== me) return; history = history.filter(function (m) { return !m.ephemeral; }); attachWeb(res, q); generate(); });
          return;
        }
        finish(d.tokens ? d.tokens + ' tokens · ' + (tps ? tps + ' tok/s · ' : '') + 'first word ' + ((d.firstMs || 0) / 1000).toFixed(1) + 's · on-device' : '');
      } else if (d.type === 'error') {
        var c = cur; cur = null; busy(false); c.el.classList.remove('typing');
        history = history.filter(function (m) { return !m.ephemeral; });
        if (/no_model/.test(d.error)) { c.el.remove(); history.pop(); refreshState(); chat(c.q, c.src); return; }
        setAi(c.el, /load_failed/.test(d.error) ? 'I couldn\'t load the model. Your phone may be low on memory. Close other apps, or switch to the Lite model.' : 'Something went wrong: ' + d.error, true);
      }
    },
    onSpeech: function (e) {
      if (e.type === 'ready') { listening = true; $('#aiMic').classList.add('on'); $('#aiIn').placeholder = 'Listening…'; }
      else if (e.type === 'partial') { if (e.text) $('#aiIn').value = e.text; }
      else if (e.type === 'final') { listening = false; $('#aiMic').classList.remove('on'); $('#aiIn').placeholder = 'Ask anything, or tell me to do something…'; send(e.text, 'voice'); }
      else if (e.type === 'error') { listening = false; $('#aiMic').classList.remove('on'); $('#aiIn').placeholder = e.code === 7 || e.code === 6 ? 'Didn\'t catch that. Tap the mic to try again' : 'Ask anything, or tell me to do something…'; }
    }
  };
  function listen() { PP.ensureMic(function (ok) { if (ok || PP.grants().mic) { N.stopSpeaking(); N.listen('assistant'); } }); }
  function greet(fresh) {
    if (!fresh && history.length) {
      history.slice(-16).forEach(function (m) { if (m.role === 'user') bubble('me', esc(m.content)); else { var el = bubble('ai', ''); setAi(el, m.content, true); } });
      var s0 = bubble('sys', 'Continuing our conversation · '); var a0 = document.createElement('a'); a0.href = '#'; a0.textContent = 'New conversation'; a0.onclick = function (e) { e.preventDefault(); newConversation(true); }; s0.appendChild(a0);
      return;
    }
    var act = activeModel();
    bubble('ai', A.md(act ? 'Hi! I\'m Wonder, your free on-device assistant. Ask me anything, like “explain black holes simply”, “write a birthday message for my mom” or “what\'s the latest news on SpaceX”. I can also control your phone: try “turn on the flashlight and set a timer for 5 minutes”.'
      : 'Hi! I\'m Wonder. For **free AI chat that runs on your phone**, download a model above (one time). Until then I can run phone commands and give quick answers from the web.', esc));
  }

  // ---------- input wiring ----------
  function autosize() { var t = $('#aiIn'); t.style.height = 'auto'; t.style.height = Math.min(120, t.scrollHeight) + 'px'; }
  $('#aiIn').addEventListener('input', autosize);
  $('#aiIn').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($('#aiIn').value, 'typed'); } });
  $('#aiForm').onsubmit = function (e) { e.preventDefault(); send($('#aiIn').value, 'typed'); };
  $('#aiStop').onclick = function () { N.llmStop(); };
  $('#aiNew').onclick = function () { newConversation(true); };
  $('#aiMic').onclick = function () { if (listening) { N.stopListening(); listening = false; $('#aiMic').classList.remove('on'); } else listen(); };
  // ---------- 1.4: conversation memory, Voice-tab conversation, command mapping ----------
  function sideGen(msgs, maxTok, cb) {
    var id = 's' + (++seq); side[id] = { text: '', cb: cb, timer: setTimeout(function () { if (side[id]) { delete side[id]; N.llmStop(); cb(null); } }, 60000) };
    N.llmGenerate(id, JSON.stringify(msgs), maxTok, 0.2); return id;
  }
  function modelReady() { if (!st) st = J(N.llmState()); return !!activeModel(); }
  /** Keep the prompt small: when the history is long, fold the oldest turns into a short summary (model if available, else a compact digest). */
  function compact() {
    if (history.length <= 24 || cur || Object.keys(side).length) return;
    var old = history.slice(0, history.length - 12);
    var digest = old.map(function (m) { return (m.role === 'user' ? 'User: ' : 'Wonder: ') + m.content.replace(/\s+/g, ' ').slice(0, 160); }).join('\n');
    var drop = function (sum) { summary = sum.slice(0, 900); history = history.filter(function (m) { return old.indexOf(m) < 0; }); persist(); };
    if (modelReady()) {
      sideGen([{ role: 'system', content: 'Summarize this chat between a user and their phone assistant in at most 4 short bullet points: facts about the user, their preferences, open topics and anything promised. No intro.' },
        { role: 'user', content: (summary ? 'Earlier summary: ' + summary + '\n\n' : '') + digest }], 160, function (t) { drop(t && t.trim() ? t.trim() : fallback()); });
    } else drop(fallback());
    function fallback() { return (summary ? summary + ' ' : '') + 'Earlier the user talked about: ' + old.filter(function (m) { return m.role === 'user'; }).map(function (m) { return '“' + m.content.slice(0, 60) + '”'; }).join(', ') + '.'; }
  }
  var MAP_SYS = 'You turn a short spoken phrase into Wonder Assistant phone commands. Commands you may use: flashlight on, flashlight off, volume N percent, volume up, volume down, mute, brightness N, auto brightness on, do not disturb on, do not disturb off, silent mode, vibrate mode, ringer on, open <app>, call <name>, text <name> <message>, set a timer for N minutes, set an alarm for <time>, navigate to <place>, play music, pause, next song, wifi on, bluetooth on, night mode on, night mode off, go home, take a screenshot, lock the phone, autopilot on, autopilot off, take a note <text>, show bubble.\nReply ONLY with lines like [[CMD: flashlight on]], one per step. If the phrase is not clearly a phone action, reply NONE.';
  var MAP_SHOT = [{ role: 'user', content: 'lights out' }, { role: 'assistant', content: '[[CMD: flashlight off]]' }, { role: 'user', content: 'movie night' }, { role: 'assistant', content: '[[CMD: do not disturb on]]\n[[CMD: brightness 20]]' }, { role: 'user', content: 'what is love' }, { role: 'assistant', content: 'NONE' }];
  function mapToActions(text, cb) {
    if (!modelReady()) { cb(null); return; }
    sideGen([{ role: 'system', content: MAP_SYS }].concat(MAP_SHOT, [{ role: 'user', content: text }]), 80, function (out) {
      if (!out || /^\s*NONE/i.test(out)) { cb(null); return; }
      var cmds = A.parseTools(out).cmds.slice(0, 4); cb(cmds.length ? cmds : null);
    });
  }
  /** A question/chat from the Voice tab or a follow-up: same conversation memory, reply shown and spoken in the Voice tab. */
  function converse(text, src) { lastSrcA = src || 'typed'; if (cur) N.llmStop(); bubble('me', esc(text)); chat(text, src); }
  function newConversation(spoken) {
    if (cur) N.llmStop(); history = []; summary = ''; persist(); $('#chat').innerHTML = ''; greet(true);
    if (spoken) { var m = 'Okay, fresh start. What\'s on your mind?'; setAi(bubble('ai', ''), m, true); speak(m); }
  }
  window.PA.converse = converse; window.PA.mapToActions = mapToActions; window.PA.modelReady = modelReady; window.PA.newConversation = function () { newConversation(false); };
  window.PA.test = { history: function () { return history; }, state: function () { return st; }, summary: function () { return summary; }, compact: compact, setModel: function (s) { st = s; } };
})();
