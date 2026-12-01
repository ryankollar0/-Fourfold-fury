/* Wonder Assistant for iPhone — UI, conversation loop, brain adapter, tabs. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var brain = null, mind = null, turns = [], pendingAsk = null, pendingConfirm = null, convoOn = false, handling = false;
  var settings = { speak: true, convoAuto: true, mem: true, web: true, faceOn: true, faceStyle: 'classic', theme: 'dark', think: true, ground: false };

  function toast(t) {
    var el = $('toast'); if (!el) return;
    el.textContent = t; el.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.add('hidden'); }, 2800);
  }
  function modal(title, body) {
    $('mTitle').textContent = title;
    $('mBody').innerHTML = body;
    $('modal').classList.remove('hidden');
  }
  $('mOk').addEventListener('click', function () { $('modal').classList.add('hidden'); });
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) $('modal').classList.add('hidden'); });

  function opts() { try { return JSON.parse(localStorage.getItem('pp_opts') || '{}'); } catch (e) { return {}; } }
  function saveOpts(p) {
    var o = Object.assign(opts(), p);
    localStorage.setItem('pp_opts', JSON.stringify(o));
    return o;
  }
  function loadSettings() {
    var o = opts();
    var stored = (window.WonderStore && WonderStore.get('settings')) || {};
    settings.speak = stored.speak != null ? stored.speak : (o.speak !== false);
    settings.convoAuto = stored.convoAuto != null ? stored.convoAuto : true;
    settings.mem = stored.mem != null ? stored.mem : true;
    settings.web = stored.web != null ? stored.web : true;
    settings.faceOn = o.faceOn !== false;
    settings.faceStyle = o.faceStyle || 'classic';
    settings.theme = stored.theme || o.theme || 'dark';
    settings.think = stored.think != null ? stored.think : true;
    settings.ground = stored.ground != null ? stored.ground : false;
    applySettings();
  }
  function persistSettings() {
    if (WonderStore) WonderStore.set('settings', settings);
    saveOpts({ speak: settings.speak, faceOn: settings.faceOn, faceStyle: settings.faceStyle, theme: settings.theme });
  }
  function applySettings() {
    var light = settings.theme === 'light' || (settings.theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    var tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.setAttribute('content', light ? '#f4f6fb' : '#0b0f17');
    if ($('cloudThink')) $('cloudThink').checked = settings.think;
    if ($('cloudGround')) $('cloudGround').checked = settings.ground;
    ['optSpeak', 'optSpeak2'].forEach(function (id) { if ($(id)) $(id).checked = settings.speak; });
    ['optConvoAuto', 'optConvo2'].forEach(function (id) { if ($(id)) $(id).checked = settings.convoAuto; });
    if ($('optTalkMem')) $('optTalkMem').checked = settings.mem;
    if ($('optWeb')) $('optWeb').checked = settings.web;
    if ($('optFace')) $('optFace').checked = settings.faceOn;
    if ($('faceStyle')) $('faceStyle').value = settings.faceStyle;
    if ($('themeSel')) $('themeSel').value = settings.theme;
    if (window.WonderTalk) WonderTalk.enabled = settings.speak;
    if (window.PPFace) PPFace.applyPrefs();
    syncTalkChip();
  }
  function syncTalkChip() {
    var on = !!(window.WonderTalk && WonderTalk.enabled);
    if ($('talkDot')) $('talkDot').classList.toggle('on', on);
    if ($('chipTalk')) $('chipTalk').title = on ? 'Talk back is on' : 'Talk back is off';
    if ($('speakHint')) $('speakHint').textContent = on
      ? 'Answers are read out loud after you speak or type.'
      : 'Talk back is off. Answers stay on screen.';
  }

  /* ---------- tabs ---------- */
  function showTab(name) {
    document.querySelectorAll('main .tab').forEach(function (s) { s.classList.toggle('active', s.id === 'tab-' + name); });
    document.querySelectorAll('nav.tabs button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === name); });
    window.scrollTo(0, 0);
    if (window.PPFace) PPFace.applyPrefs();
  }
  document.querySelectorAll('nav.tabs button').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });

  /* ---------- install banner ---------- */
  function isStandalone() {
    return window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  }
  if (isStandalone()) document.documentElement.classList.add('standalone');
  if (localStorage.getItem('wa_hide_install') || isStandalone()) {
    var ib = $('installBanner'); if (ib) ib.classList.add('hidden');
  }
  $('installHide').addEventListener('click', function () {
    localStorage.setItem('wa_hide_install', '1');
    $('installBanner').classList.add('hidden');
  });
  function installHelp() {
    showTab('settings');
    $('installCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('installHow').addEventListener('click', installHelp);

  /* ---------- net chip ---------- */
  function netChip() {
    var on = navigator.onLine;
    $('chipNet').textContent = on ? 'Online' : 'Offline';
    if ($('aiInfo') && !WonderCloud.usable()) $('aiInfo').textContent = on ? 'On-device brain' : 'Offline · on-device brain';
  }
  window.addEventListener('online', netChip);
  window.addEventListener('offline', netChip);

  /* ---------- log + chat ---------- */
  function bubble(host, who, text, extra) {
    if (!host) return null;
    host.classList.remove('hidden');
    var d = document.createElement('div');
    d.className = (host.id === 'chat' ? 'bub ' : 'msg ') + (who === 'me' ? 'me' : 'ai bot');
    d.textContent = text;
    if (extra) extra(d);
    host.appendChild(d);
    host.scrollTop = host.scrollHeight;
    return d;
  }
  function logBoth(who, text) {
    turns.push({ who: who, text: String(text), at: Date.now() }); if (turns.length > 80) turns = turns.slice(-60);   // for “summarize our conversation”
    bubble($('log'), who, text);
    bubble($('chat'), who, text);
  }

  /* ---------- memory UI ---------- */
  function renderMem() {
    var box = $('memList'); if (!box || !brain) return;
    var m = brain.memory.list();
    var html = '';
    if (m.name) html += '<div class="memRow"><span>Your name is <b>' + esc(m.name) + '</b></span><button class="btn sm ghost" type="button" data-forget="name">Forget</button></div>';
    (m.facts || []).forEach(function (x) {
      html += '<div class="memRow"><span>' + esc(x.f) + '</span><button class="btn sm ghost" type="button" data-forget="' + x.i + '">Forget</button></div>';
    });
    box.innerHTML = html || '<div class="empty">Nothing stored yet. Say “remember that my sister is called Anna”.</div>';
    box.querySelectorAll('[data-forget]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-forget');
        brain.memory.forget(v === 'name' ? 'name' : parseInt(v, 10));
        renderMem(); toast('Forgotten.');
      });
    });
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function renderNotes() {
    var box = $('notesList'); if (!box) return;
    var arr = WonderSkills.notes();
    if ($('notesCount')) $('notesCount').textContent = arr.length ? String(arr.length) : '';
    box.innerHTML = arr.length ? arr.map(function (n) {
      return '<div class="itemrow" data-id="' + n.id + '"><div class="body">' + esc(n.t) + '<small>' + new Date(n.at).toLocaleString() + '</small></div><button class="btn sm ghost" type="button" data-del="' + n.id + '">Delete</button></div>';
    }).join('') : '<div class="empty">No notes yet.</div>';
    box.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () { WonderSkills.deleteNote(b.getAttribute('data-del')); renderNotes(); });
    });
  }
  function renderLists() {
    var box = $('listsView'); if (!box || !brain) return;
    var L = brain.lists.all();
    var names = Object.keys(L);
    if (!names.length) { box.innerHTML = '<div class="empty">No lists yet. Say “add milk to my shopping list”.</div>'; return; }
    box.innerHTML = names.map(function (n) {
      var items = (L[n] || []);
      var rows = items.map(function (x) {
        return '<div class="itemrow' + (x.done ? ' done' : '') + '"><div class="body">' + esc(x.t) + '</div></div>';
      }).join('') || '<div class="empty">Empty.</div>';
      return '<div class="ctitle" style="margin-top:8px">' + esc(n) + '</div>' + rows;
    }).join('');
  }
  function renderTimers() {
    var box = $('timerList'); if (!box) return;
    var list = WonderSkills.list().filter(function (t) { return t.left > 0; });
    if (!list.length) { box.innerHTML = '<div class="empty">No timers or reminders running.</div>'; return; }
    box.innerHTML = list.map(function (t) {
      return '<div class="itemrow"><div class="body"><b>' + esc(t.kind === 'timer' ? 'Timer' : 'Reminder') + '</b> — ' + esc(t.label) + '<small>' + WonderSkills.fmtDur(t.left) + ' left</small></div><button class="btn sm ghost" type="button" data-cancel="' + t.id + '">Cancel</button></div>';
    }).join('');
    box.querySelectorAll('[data-cancel]').forEach(function (b) {
      b.addEventListener('click', function () { WonderSkills.cancel(b.getAttribute('data-cancel')); });
    });
  }

  /* ---------- confirm / ask ---------- */
  function hideConfirm() { $('confirmBox').classList.add('hidden'); pendingConfirm = null; }
  function showConfirm(q, yes, no) {
    pendingConfirm = { yes: yes, no: no };
    $('confirmQ').textContent = q;
    $('confirmBox').classList.remove('hidden');
    showTab('voice');
  }
  $('cYes').addEventListener('click', function () { var p = pendingConfirm; hideConfirm(); if (p && p.yes) p.yes(); });
  $('cNo').addEventListener('click', function () { var p = pendingConfirm; hideConfirm(); if (p && p.no) p.no(); });

  function setLive(t, dim) {
    var el = $('liveText');
    el.textContent = t;
    el.classList.toggle('dim', !!dim);
  }
  function setConvoUi() {
    var el = $('convState');
    $('mic').classList.toggle('convo', convoOn && !WonderVoice.listening());
    $('mic').classList.toggle('follow', convoOn && WonderVoice.listening());
    if (convoOn) {
      el.classList.remove('off');
      el.textContent = WonderVoice.listening() ? 'Conversation on — I’m listening. Say “bye” to stop.' : 'Conversation on — tap the mic if I go quiet, or say “bye”.';
    } else {
      el.classList.add('off');
      el.textContent = 'iPhone has no always-on wake word. Tap the mic, or say “let’s talk” after you start.';
    }
  }

  function talkBack(on) {
    settings.speak = !!on;
    if (window.WonderTalk) WonderTalk.enabled = settings.speak;
    persistSettings(); applySettings();
  }

  /* ---------- env for the brain ---------- */
  var streamEl = null, stopBtn = $('aiStop');

  function env() {
    return {
      say: say,
      run: function (t, silent) { return handle(t, { fromRun: true, silent: silent }); },
      confirm: function (q, yes, no) { say(q); showConfirm(q, yes, no); },
      ask: function (q, cb) { pendingAsk = cb; say(q); startListen(false); },
      convo: function (on) { convoOn = !!on; setConvoUi(); if (on) startListen(true); else stopListen(); },
      endTalk: function () { convoOn = false; stopListen(); setConvoUi(); },
      memOn: function () { return settings.mem; },
      talkBack: talkBack,
      openUrl: function (u) { WonderSkills.openUrl(u); },
      web: function (q) { doWeb(q); },
      look: function () { showTab('assistant'); startCameraThenAsk(); },
      cloudOn: function () { return WonderCloud.usable(); },
      cloudAsk: function (id, msgs, maxTok, kind) { doCloudAsk(id, msgs, maxTok, kind); },
      busy0: function (on) { if (window.PPFace) PPFace.thinking(on); if ($('aiInfo')) $('aiInfo').textContent = on ? 'Thinking with your cloud AI…' : (WonderCloud.usable() ? 'Cloud AI ready' : 'On-device brain'); },
      busy: function () { return handling; },
      valid: function () { return true; },
      // 1.1: the mind (reasoning, sources, memory suggestions, summaries)
      cloudStream: cloudStream,
      sayRich: sayRich,
      search: function (q) { return WonderWeb.search(q); },
      openSearch: function (q) { WonderSkills.openUrl(WonderWeb.searchUrl(q)); },
      webOn: function () { return settings.web; },
      think: function () { return settings.think; },
      ground: function () { return settings.ground; },
      turns: function () { return turns.slice(); },
      live: function (t) { setLive(t, true); },
      iosLimit: 'On iPhone I can’t do that from a Home Screen web app.',
      limits: {
        1: [1, 'iOS doesn’t let a web app flip airplane mode or mobile data.'],
        2: [2, 'I can’t install or uninstall apps silently on iPhone.'],
        3: [3, 'I can’t open or read your banking apps.'],
        4: [4, 'I can’t record phone calls.'],
        8: [8, 'I can’t unlock or bypass the lock screen.'],
        9: [9, 'I can’t jailbreak or root your iPhone.'],
        0: [0, 'I can’t read private message history from other apps.']
      }
    };
  }

  function say(text, opt) {
    opt = opt || {};
    text = String(text || '').trim();
    if (!text) return Promise.resolve();
    if (brain) { brain.noteReply(text); if (say._lastUser) brain.noteChat(say._lastUser, text); }
    if (streamEl && (streamEl.textContent || '').trim() === text) {
      bubble($('log'), 'bot', text);
      streamEl.classList.remove('stream');
      streamEl = null;
    } else {
      logBoth('bot', text);
    }
    setLive(text, false);
    renderMem(); renderLists(); renderNotes();
    var p = (settings.speak || opt.force) ? WonderTalk.speak(opt.spoken || text, opt) : Promise.resolve({ spoke: false, muted: !settings.speak });
    return p.then(function () {
      if (opt.end) { convoOn = false; stopListen(); setConvoUi(); return; }
      if (convoOn && opt.keep !== false) startListen(true);
    });
  }

  /* 1.1: stream a cloud reply into a chat bubble, hiding any <think> block while it streams */
  function cloudStream(msgs, maxTok, done) {
    var host = $('chat');
    streamEl = bubble(host, 'bot', '', function (d) { d.classList.add('stream'); d.innerHTML = '<span class="cursor"></span>'; });
    if (stopBtn) stopBtn.classList.remove('hidden');
    if (window.PPFace) PPFace.thinking(true);
    WonderCloud.chat({ messages: msgs, maxTokens: maxTok, onDelta: function (piece, full) {
      if (streamEl) { var v = WonderMind.visibleNow(full); streamEl.innerHTML = (v ? esc(v) : '<i class="muted">Thinking it through\u2026</i>') + '<span class="cursor"></span>'; host.scrollTop = host.scrollHeight; }
    } }).then(function (text) {
      if (stopBtn) stopBtn.classList.add('hidden'); if (window.PPFace) PPFace.thinking(false);
      done({ ok: true, text: text });
    }).catch(function (err) {
      if (stopBtn) stopBtn.classList.add('hidden'); if (window.PPFace) PPFace.thinking(false);
      if (streamEl) { streamEl.remove(); streamEl = null; }
      if (err && err.name === 'AbortError') return;
      done({ ok: false, msg: err && err.message ? err.message : String(err) });
    });
  }
  /* an answer with extras: numbered source links and a fold-out of the hidden reasoning; only the plain answer is spoken */
  function sayRich(text, x) {
    x = x || {};
    var shown = String(text || '').trim(), spoken = WonderMind.speakable(shown);
    if (streamEl) streamEl.textContent = shown;
    var p = say(shown, { spoken: spoken });
    var el = $('chat').lastElementChild;
    if (el && (x.sources && x.sources.length || x.thought)) {
      var extra = document.createElement('div'); extra.className = 'extras';
      if (x.sources && x.sources.length) extra.innerHTML += '<div class="srcs" role="list" aria-label="Sources">' + x.sources.map(function (h, i) { return '<a role="listitem" href="' + esc(h.url) + '" target="_blank" rel="noopener">[' + (i + 1) + '] ' + esc(h.title || WonderMind.domain(h.url)) + ' <small>' + esc(WonderMind.domain(h.url)) + '</small></a>'; }).join('') + '</div>';
      if (x.thought) extra.innerHTML += '<details class="why"><summary>How I worked it out</summary><p>' + esc(x.thought) + '</p></details>';
      el.appendChild(extra);
      var lg = $('log').lastElementChild; if (lg) lg.appendChild(extra.cloneNode(true));
    }
    return p;
  }

  function doWeb(q) {
    if (!settings.web) { say('Web lookups are off. Turn on Web on the Assistant tab, or ask me something I can do on the device.'); return; }
    setLive('Looking that up…', true);
    if (window.PPFace) PPFace.thinking(true);
    WonderWeb.lookup(q).then(function (hit) {
      if (window.PPFace) PPFace.thinking(false);
      var line = WonderWeb.sayFor(hit, q);
      if (line) { say(line); return; }
      say('I couldn’t fetch a result in the browser (some sites block that). I’ll open a search for “' + q + '”.');
      WonderSkills.openUrl(WonderWeb.searchUrl(q));
    }).catch(function () {
      if (window.PPFace) PPFace.thinking(false);
      say('The lookup failed, so I’m opening a search instead.');
      WonderSkills.openUrl(WonderWeb.searchUrl(q));
    });
  }

  function doCloudAsk(id, msgs, maxTok, kind) {
    var host = $('chat');
    streamEl = bubble(host, 'bot', '', function (d) { d.classList.add('stream'); d.innerHTML = '<span class="cursor"></span>'; });
    if (stopBtn) stopBtn.classList.remove('hidden');
    WonderCloud.ask(id, msgs, maxTok, kind, function (piece, full) {
      if (streamEl) { streamEl.innerHTML = esc(full) + '<span class="cursor"></span>'; host.scrollTop = host.scrollHeight; }
    }).then(function (res) {
      if (stopBtn) stopBtn.classList.add('hidden');
      if (streamEl) {
        streamEl.classList.remove('stream');
        if (res && res.ok && res.text) streamEl.textContent = res.text;
      }
      if (window.PPBrain) PPBrain.onCloud(res);
      /* say() reuses streamEl when the text already matches, so we don't get a second bubble */
    });
  }

  /* ---------- main handle ---------- */
  function handle(text, meta) {
    text = String(text || '').trim();
    if (!text) return Promise.resolve(false);
    meta = meta || {};

    if (pendingConfirm) {
      var p = pendingConfirm;
      if (/^(yes|yeah|yep|yup|ok|okay|sure|do it|go ahead|please|confirm|affirmative)$/i.test(text)) { hideConfirm(); p.yes(); return Promise.resolve(true); }
      if (/^(no|nope|cancel|stop|don't|do not|never mind|nah)$/i.test(text)) { hideConfirm(); p.no(); return Promise.resolve(true); }
    }
    if (pendingAsk) {
      var cb = pendingAsk; pendingAsk = null;
      cb(text); return Promise.resolve(true);
    }

    if (!meta.fromRun) {
      logBoth('me', text);
      if (brain) brain.noteCmd(text);
      say._lastUser = text;
    }

    var e = env();
    handling = true;
    if (window.PPFace) PPFace.thinking(true);

    try {
      if (mind && mind.handle(text, e)) { handling = false; if (window.PPFace && !streamEl) PPFace.thinking(false); renderAll(); return Promise.resolve(true); }
      if (WonderSkills.handle(text, e)) { handling = false; if (window.PPFace) PPFace.thinking(false); renderAll(); return Promise.resolve(true); }
      if (brain && brain.handle(text, e)) { handling = false; if (window.PPFace) PPFace.thinking(false); renderAll(); return Promise.resolve(true); }
      if (brain && brain.fallback(text, e)) { handling = false; if (window.PPFace) PPFace.thinking(false); renderAll(); return Promise.resolve(true); }
    } catch (err) {
      handling = false; if (window.PPFace) PPFace.thinking(false);
      say('Something went wrong on my side: ' + (err && err.message ? err.message : 'unknown error') + '.');
      return Promise.resolve(false);
    }

    handling = false;
    if (window.PPFace) PPFace.thinking(false);
    // last-resort chat: cloud already tried in fallback; if it didn't, be honest
    if (WonderCloud.usable()) {
      // fallback should have started a cloud plan; if we got here it didn't
    }
    say('I’m not sure how to do that on iPhone yet. I can chat, remember facts, do maths and conversions, take notes, run timers, translate short phrases, look things up, use your cloud AI if you’ve added a key, or hand off a call, text, email, map or Shortcut.');
    return Promise.resolve(false);
  }

  function renderAll() { renderMem(); renderLists(); renderNotes(); renderTimers(); }

  /* ---------- voice mic ---------- */
  var listenFrom = null;
  function setMicOn(on) {
    ['mic', 'aiMic'].forEach(function (id) { if ($(id)) $(id).classList.toggle('on', on); });
    setConvoUi();
  }
  function startListen(continuous) {
    if (!WonderVoice.available()) {
      setLive('Voice input isn’t available in this browser. Type instead — that’s the fallback on iPhone if speech recognition is blocked.', true);
      return;
    }
    WonderVoice.start(!!continuous && convoOn);
    setMicOn(true);
    setLive('Listening…', false);
  }
  function stopListen() {
    WonderVoice.stop();
    setMicOn(false);
  }
  WonderVoice.bind({
    onStart: function () { setMicOn(true); setLive('Listening…', false); },
    onInterim: function (t) { setLive(t, false); },
    onResult: function (t) { setLive(t, false); if (settings.convoAuto) { convoOn = true; setConvoUi(); } handle(t); },
    onEnd: function () { setMicOn(false); if (!convoOn) setLive('Tap the mic and speak', true); },
    onError: function (err) {
      setMicOn(false);
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        setLive('Microphone permission is off. You can type instead, or allow the mic in Settings → Safari.', true);
      } else if (err === 'unsupported') {
        setLive('This browser has no speech recognition. Type a command, or open this page in Safari on iOS 14.5+.', true);
      } else if (err === 'no-speech') {
        setLive(convoOn ? 'I didn’t catch that. Tap the mic and try again.' : 'I didn’t catch that. Tap the mic and speak.', true);
      } else {
        setLive('Voice input paused. Tap the mic or type.', true);
      }
    }
  });
  $('mic').addEventListener('click', function () {
    if (WonderVoice.listening()) stopListen();
    else startListen(false);
  });
  $('aiMic').addEventListener('click', function () {
    showTab('assistant');
    if (WonderVoice.listening()) stopListen();
    else startListen(false);
  });
  $('typeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = $('typeIn').value; $('typeIn').value = '';
    handle(t);
  });
  $('aiForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = $('aiIn').value; $('aiIn').value = '';
    $('aiIn').style.height = 'auto';
    handle(t);
  });
  $('aiIn').addEventListener('input', function () {
    this.style.height = 'auto'; this.style.height = Math.min(120, this.scrollHeight) + 'px';
  });
  $('aiIn').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('aiForm').dispatchEvent(new Event('submit', { cancelable: true })); }
  });
  $('aiNew').addEventListener('click', function () {
    $('chat').innerHTML = ''; turns = [];
    if (brain) { /* keep memory; clear short history by noting a new session */ }
    toast('New conversation.');
  });
  $('aiStop').addEventListener('click', function () {
    WonderCloud.stop();
    $('aiStop').classList.add('hidden');
    if (streamEl) { streamEl.classList.remove('stream'); streamEl = null; }
  });
  $('noteForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = $('noteIn').value; $('noteIn').value = '';
    if (t.trim()) handle('note ' + t.trim());
  });

  /* ---------- talk back UI ---------- */
  function hookSpeak(id) {
    if (!$(id)) return;
    $(id).addEventListener('change', function () { talkBack($(id).checked); });
  }
  hookSpeak('optSpeak'); hookSpeak('optSpeak2');
  $('speakTest').addEventListener('click', function () {
    setLive('Testing talk back…', false);
    WonderTalk.test().then(function (r) {
      if (r && r.spoke) { $('speakHint').textContent = 'Talk back finished that sentence successfully.'; toast('Talk back works.'); }
      else $('speakHint').textContent = (r && r.error === 'unsupported')
        ? 'This browser can’t speak. Try Safari.'
        : 'I couldn’t finish the spoken test. Tap again after interacting with the page — iOS needs a tap first.';
    });
  });
  $('optConvoAuto').addEventListener('change', function () {
    settings.convoAuto = $('optConvoAuto').checked; persistSettings(); applySettings();
    if (settings.convoAuto) { convoOn = true; setConvoUi(); }
    else { convoOn = false; stopListen(); setConvoUi(); }
  });
  $('optConvo2').addEventListener('change', function () {
    settings.convoAuto = $('optConvo2').checked; persistSettings(); applySettings();
  });
  $('optTalkMem').addEventListener('change', function () { settings.mem = $('optTalkMem').checked; persistSettings(); });
  $('optWeb').addEventListener('change', function () { settings.web = $('optWeb').checked; persistSettings(); });
  $('optFace').addEventListener('change', function () {
    settings.faceOn = $('optFace').checked; persistSettings(); applySettings();
  });
  $('faceStyle').addEventListener('change', function () {
    settings.faceStyle = $('faceStyle').value; persistSettings(); applySettings();
  });
  $('themeSel').addEventListener('change', function () {
    settings.theme = $('themeSel').value; persistSettings(); applySettings();
  });
  $('memClear').addEventListener('click', function () {
    if (brain) brain.memory.clear();
    renderMem(); say('Okay, I forgot everything you asked me to remember.', { keep: false });
  });

  /* ---------- cloud form ---------- */
  function fillCloudForm() {
    var st = WonderCloud.state();
    $('cloudOn').checked = st.on;
    $('cloudProvider').value = st.provider;
    $('cloudKey').value = st.hasKey ? '••••••••' : '';
    $('cloudKey').placeholder = st.hasKey ? 'Key saved (' + st.keyHint + '). Paste a new one to replace it.' : 'Paste your ' + (st.label || '') + ' API key';
    if ($('cloudKeyAt')) $('cloudKeyAt').textContent = st.keyAt ? 'Get a key at ' + st.keyAt + '. Usage is billed by that service to you.' : 'Any server that speaks the OpenAI chat-completions API works.';
    if ($('cloudAdv') && (st.provider === 'compatible' || !st.base || !st.model)) $('cloudAdv').open = true;
    $('cloudBase').value = st.base || '';
    $('cloudModel').value = st.model || '';
    $('cloudStateTx').textContent = st.usable ? 'on · ' + (st.model || st.provider) : (st.hasKey && st.on ? 'key saved, check URL/model' : 'off');
    $('aiInfo').textContent = st.usable ? 'Cloud AI ready' : 'On-device brain';
  }
  var _cloudSave = WonderCloud.save;
  WonderCloud.save = function () {
    return _cloudSave.apply(WonderCloud, arguments).then(function (r) { fillCloudForm(); return r; });
  };
  $('cloudProvider').addEventListener('change', function () {
    var id = $('cloudProvider').value;
    WonderCloud.applyPreset(id);
    var st = WonderCloud.state();
    fillCloudForm();
    $('cloudMsg').textContent = st.hasKey ? 'Switched to ' + st.label + ' (its saved key is used). Tap Save to keep it.' : 'Switched to ' + st.label + '. Paste its API key and tap Save.';
  });
  $('cloudSave').addEventListener('click', function () {
    var key = $('cloudKey').value;
    var patch = {
      on: $('cloudOn').checked,
      provider: $('cloudProvider').value,
      base: $('cloudBase').value,
      model: $('cloudModel').value
    };
    if (key && key.indexOf('•') < 0) patch.key = key;
    else if (!WonderCloud.state().hasKey && (!key || key.indexOf('•') >= 0)) {
      $('cloudMsg').textContent = 'Paste an API key first. I never ship one with the app.';
      return;
    }
    if (key && key.indexOf('•') >= 0) delete patch.key;
    WonderCloud.save(patch).then(function () {
      $('cloudKey').value = WonderCloud.state().hasKey ? '••••••••' : '';
      fillCloudForm();
      $('cloudMsg').textContent = WonderCloud.usable() ? 'Saved and encrypted on this iPhone. I’ll use this service for conversation.' : 'Saved. Turn the switch on and check the URL and model to use it.';
    });
  });
  $('cloudOn').addEventListener('change', function () {
    WonderCloud.save({ on: $('cloudOn').checked }).then(fillCloudForm);
  });
  $('cloudClear').addEventListener('click', function () {
    WonderCloud.clear().then(function () { fillCloudForm(); $('cloudMsg').textContent = 'Keys removed from this iPhone. Back to the on-device brain.'; });
  });
  $('cloudTest').addEventListener('click', function () {
    if (!WonderCloud.state().hasKey) { $('cloudMsg').textContent = 'Save a key first.'; return; }
    $('cloudMsg').textContent = 'Testing…';
    WonderCloud.save({
      on: true,
      provider: $('cloudProvider').value,
      base: $('cloudBase').value,
      model: $('cloudModel').value,
      key: ($('cloudKey').value && $('cloudKey').value.indexOf('•') < 0) ? $('cloudKey').value : WonderCloud.cfg.key
    }).then(function () {
      return WonderCloud.test();
    }).then(function (text) {
      $('cloudMsg').textContent = 'It works! The AI said: \u201c' + String(text).slice(0, 160) + '\u201d';
      fillCloudForm();
    }).catch(function (err) {
      $('cloudMsg').textContent = 'Didn\u2019t work: ' + (err && err.message ? err.message : String(err));
    });
  });

  ['cloudThink', 'cloudGround'].forEach(function (id) {
    if ($(id)) $(id).addEventListener('change', function () { settings[id === 'cloudThink' ? 'think' : 'ground'] = $(id).checked; persistSettings(); });
  });
  if (window.matchMedia) { var mq = matchMedia('(prefers-color-scheme: light)'); var onMq = function () { if (settings.theme === 'auto') applySettings(); }; if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq); }

  /* 1.1: first-run card: what works on the iPhone, and the optional cloud key, in plain words */
  (function () {
    var c = $('aiIntro'); if (!c || localStorage.getItem('wa_ai_intro')) return;
    c.classList.remove('hidden');
    var done = function () { localStorage.setItem('wa_ai_intro', '1'); c.classList.add('hidden'); };
    $('aiIntroOk').addEventListener('click', done);
    $('aiIntroKey').addEventListener('click', function () { done(); showTab('assistant'); setTimeout(function () { $('cloudCard').scrollIntoView({ block: 'start' }); $('cloudKey').focus(); }, 80); });
  })();

  /* ---------- camera ---------- */
  function camMsg(t) { $('camMsg').textContent = t || ''; }
  function startCameraThenAsk() {
    if (!WonderCam.supported()) { camMsg('This browser can’t use the camera.'); say('I can’t open the camera in this browser.'); return; }
    $('camStart').classList.add('hidden');
    $('camSnap').classList.remove('hidden');
    $('camStop').classList.remove('hidden');
    camMsg('Starting the camera…');
    WonderCam.start().then(function () { camMsg('Point at something, then tap Capture & ask.'); })
      .catch(function (err) { camMsg(err.message || 'Camera permission was denied.'); $('camStart').classList.remove('hidden'); });
  }
  $('camStart').addEventListener('click', startCameraThenAsk);
  $('camStop').addEventListener('click', function () {
    WonderCam.stop();
    $('camStart').classList.remove('hidden');
    $('camSnap').classList.add('hidden');
    $('camStop').classList.add('hidden');
    $('camShot').classList.add('hidden');
    camMsg('');
  });
  $('camSnap').addEventListener('click', function () {
    WonderCam.capture().then(function (shot) {
      if (!WonderCloud.usable()) {
        camMsg('I have the photo, but describing it needs a cloud AI key with a vision model. Add one in the card above.');
        say('I took a photo, but I need your own cloud AI key (with a vision model like Grok, GPT-4o, Claude or Gemini) to describe what you’re looking at. I don’t ship a key.');
        return;
      }
      camMsg('Sending the photo to your cloud AI…');
      if (window.PPFace) PPFace.thinking(true);
      var host = $('chat');
      logBoth('me', 'What am I looking at?');
      streamEl = bubble(host, 'bot', '', function (d) { d.classList.add('stream'); d.innerHTML = '<span class="cursor"></span>'; });
      $('aiStop').classList.remove('hidden');
      WonderCloud.chat({
        image: shot,
        maxTokens: 280,
        messages: [
          { role: 'system', content: 'You are Wonder Assistant. Describe what the user is looking at in 2-4 short spoken sentences. Be specific and helpful. No markdown.' },
          { role: 'user', content: 'What am I looking at? Describe this photo.' }
        ],
        onDelta: function (piece, full) {
          if (streamEl) { streamEl.innerHTML = esc(full) + '<span class="cursor"></span>'; host.scrollTop = host.scrollHeight; }
        }
      }).then(function (text) {
        $('aiStop').classList.add('hidden');
        if (streamEl) { streamEl.classList.remove('stream'); streamEl.textContent = text; streamEl = null; }
        if (window.PPFace) PPFace.thinking(false);
        camMsg('Done.');
        if (brain) { brain.noteReply(text); brain.noteChat('What am I looking at?', text); }
        bubble($('log'), 'bot', text);
        setLive(text, false);
        if (settings.speak) WonderTalk.speak(text);
      }).catch(function (err) {
        $('aiStop').classList.add('hidden');
        if (window.PPFace) PPFace.thinking(false);
        camMsg(err.message || 'The vision request failed.');
        say('I couldn’t reach your cloud AI to describe that. ' + (err.message || ''));
      });
    }).catch(function (err) { camMsg(err.message || 'Capture failed.'); });
  });

  /* ---------- suggestions ---------- */
  var SUGGEST = ['Let’s talk', 'Remember that my sister is called Anna', 'Convert 5 miles to km', 'Set a timer for 2 minutes', 'What am I looking at', 'Translate thank you to Spanish'];
  (function () {
    var box = $('suggest');
    SUGGEST.forEach(function (s) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = s;
      b.addEventListener('click', function () { handle(s); });
      box.appendChild(b);
    });
  })();

  /* ---------- notifications + alarms ---------- */
  function notifLabel() {
    if (!('Notification' in window)) { $('notifState').textContent = 'This browser has no Notification API.'; return; }
    $('notifState').textContent = Notification.permission === 'granted' ? 'Allowed' : Notification.permission === 'denied' ? 'Blocked in Settings' : 'Not decided yet';
  }
  $('notifAsk').addEventListener('click', function () {
    if (!('Notification' in window)) { toast('Notifications aren’t available here.'); return; }
    Notification.requestPermission().then(function () { notifLabel(); toast(Notification.permission === 'granted' ? 'Notifications allowed.' : 'Permission not granted.'); });
  });
  function notify(title, body, tag) {
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title, { body: body, tag: tag || 'wonder', icon: 'icons/icon-192.png' }); } catch (e) {}
    }
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'notify', title: title, body: body, tag: tag });
    }
  }
  window.WonderApp = {
    onAlarm: function (t) {
      var line = t.kind === 'timer' ? ('Your ' + (t.label || 'timer') + ' is up.') : ('Reminder: ' + (t.label || 'it’s time.'));
      notify('Wonder Assistant', line, t.id);
      toast(line);
      say(line, { keep: false, force: true });
      renderTimers();
    }
  };
  WonderSkills.setOnChange(renderTimers);
  setInterval(function () { if (!document.hidden) renderTimers(); }, 1000); document.addEventListener("visibilitychange", function () { if (!document.hidden) renderTimers(); });   // 1.1: no work while hidden

  /* ---------- wipe / about ---------- */
  $('wipeAll').addEventListener('click', function () {
    if (!confirm('Delete all memory, notes, lists, reminders and your saved API key from this iPhone?')) return;
    WonderStore.wipe().then(function () {
      localStorage.removeItem('pp_opts');
      localStorage.removeItem('wa_hide_install');
      location.reload();
    });
  });

  /* ---------- service worker ---------- */
  function registerSw() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.register('sw.js').then(function (reg) { return reg; });
  }

  /* ---------- boot ---------- */
  function boot() {
    if (window.PPFace) {
      if ($('faceMain')) PPFace.mount($('faceMain'));
      if ($('faceAi')) PPFace.mount($('faceAi'));
    }
    netChip();
    notifLabel();
    loadSettings();
    return WonderStore.init().then(function () {
      loadSettings();
      return WonderCloud.load();
    }).then(function () {
      brain = window.PPBrain.create(WonderStore.ls, {});
      mind = window.WonderMind ? WonderMind.create(brain) : null;
      fillCloudForm();
      WonderSkills.restore();
      renderAll();
      setConvoUi();
      if (settings.convoAuto) { /* don't auto-listen until a gesture */ }
      return registerSw();
    }).then(function (reg) {
      window.__WA = {
        version: '1.1',
        mind: function () { return mind; },
        turns: function () { return turns.slice(); },
        handle: handle,
        say: say,
        brain: function () { return brain; },
        store: WonderStore,
        cloud: WonderCloud,
        talk: WonderTalk,
        voice: WonderVoice,
        skills: WonderSkills,
        settings: function () { return settings; },
        talkBack: talkBack,
        startListen: startListen,
        tab: showTab,
        sw: reg,
        convo: function (on) { convoOn = !!on; setConvoUi(); }
      };
    }).catch(function (err) {
      console.error(err);
      toast('Startup issue: ' + (err && err.message ? err.message : err));
      window.__WA = { handle: handle, error: err };
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
