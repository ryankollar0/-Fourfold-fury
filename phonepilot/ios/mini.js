/* Mini panel over other apps (1.4). Runs safe device commands itself, follows up on "turn it up more"-style requests, runs taught commands and
   chats with the on-device model (sharing the conversation with the Assistant tab). Calls, texts and anything else go to the full app. */
(function (root) {
  'use strict';
  var P = root.PilotParser, N = root.MiniNative, PW = root.PPWeb;
  // 2.0: HL = the invisible copy run by the service for "Hey Pilot" (nothing on screen); bgMode = never open Wonder Assistant unless asked
  var HL = !!(N.headless && N.headless());
  function bgMode() { return HL || !!(N.answerBg && N.answerBg()); }
  var $ = function (s) { return document.getElementById(s); };
  var st = {}, apps = null, listening = false, lastSrc = 'typed';
  var Lr = root.PilotLearn ? root.PilotLearn.create(localStorage) : null, Dg = root.PilotDialog ? root.PilotDialog.create(P) : null, A = root.AssistCore;
  var NEWCONV = /^(?:(?:start )?(?:a )?new conversation|start over|fresh start|clear (?:the )?(?:chat|conversation)|forget (?:this|our) conversation|let'?s start over|reset (?:the )?conversation)$/i;
  var CHAT_KEY = 'pp_chat', SUM_KEY = 'pp_chat_sum', cur = null, reqN = 0;
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function modelReady() { var m = N.llmState ? J(N.llmState()) : null; return !!(m && m.models && m.models.some(function (x) { return x.id === m.active && x.ready; })); }
  function looksLikeChat(t) {
    var n = String(t).trim().toLowerCase();
    return /\?$/.test(n) || /^(what|who|whom|whose|why|how|when|where|which|is|are|was|were|do|does|did|can|could|would|should|will|tell me|explain|describe|i think|i feel|i'm|i am|i was|you're|you are|let's|lets|thanks|thank you|hi|hello|hey|good (morning|night|evening|afternoon)|write|give me|help me)\b/.test(n) || n.split(/\s+/).length > 9;
  }
  /** On-device chat with the same rolling history as the Assistant tab (localStorage pp_chat + summary). */
  function chat(text) {
    if (!modelReady() || !A) { if (bgMode() && PW && N.webLookup) { webAsk(text); return; } full(text); return; }   // 2.1: no AI model: answer from the web
    if (cur) N.llmStop();
    var hist = J(localStorage.getItem(CHAT_KEY)) || [], sum = localStorage.getItem(SUM_KEY) || '';
    var sys = A.systemPrompt(new Date(), N.device ? N.device() : '') + (Lr && Lr.promptBlock() ? '\n' + Lr.promptBlock() : '') + (root.PPSelfCore && N.selfModel ? (function () { try { return '\n' + root.PPSelfCore.promptBlock(JSON.parse(N.selfModel()), { learned: Lr ? Lr.summary() : {} }); } catch (e) { return ''; } })() : '') + (sum ? '\nEarlier in this conversation (summary): ' + sum : '') + (convo.on ? '\nYou are in a spoken, hands-free conversation (the user is in another app). Be warm and natural like a friendly companion: 1-3 short sentences, often end with a question back. You are software: never claim to be human or to have feelings. ' + (T ? T.promptBlock() : '') : '\nThe user is talking to you from a small floating panel over another app: answer in 1-2 short sentences.');
    var msgs = [{ role: 'system', content: sys }].concat(A.FEW_SHOT || []);
    hist.filter(function (m) { return !m.ephemeral; }).slice(-12).forEach(function (m) { msgs.push({ role: m.role, content: String(m.content).slice(0, 1200) }); });
    var pu = null; for (var j = hist.length - 1; j >= 0; j--) if (hist[j].role === 'user' && !hist[j].ephemeral) { pu = hist[j].content; break; }
    msgs.push({ role: 'user', content: A.followUpHint ? A.followUpHint(text, pu) : text });
    cur = { id: 'mini' + (++reqN) + '_' + Date.now(), user: text, text: '', convo: convo.on };
    if (convo.on && N.busy) N.busy(LLM_GIVEUP);
    if (Dg && Dg.noteChat) Dg.noteChat();
    $('replyHd').textContent = 'You: ' + text; $('replyText').textContent = '…'; live('Thinking…');
    N.llmGenerate(cur.id, JSON.stringify(msgs), 160, 0.6);
  }
  function onLlm(d) {
    if (!cur || !d || d.id !== cur.id) return;
    if (cur.web) { onWebLlm(d); return; }   // 2.1: summarizing web results
    if (d.type === 'loading') live('Waking up the AI…');
    else if (d.type === 'loaded') live('Thinking…');
    else if (d.type === 'token') { cur.text += d.text; $('replyText').textContent = A.visibleStream(cur.text).trim() || '…'; }
    else if (d.type === 'done' || d.type === 'error') {
      var c = cur; cur = null; live('');
      if (d.type === 'error') { if (bgMode()) { offerOpen(c.user, 'The AI had a problem (' + (d.error || 'error') + ').'); return; } reply('The AI had a problem (' + (d.error || 'error') + '). Opening Wonder Assistant.', false); setTimeout(function () { N.openFull(c.user); }, 900); return; }
      var t = A.parseTools(d.text || c.text), ans = t.clean || (t.cmds.length ? 'On it.' : 'Hmm, I\'m not sure.');
      if (t.searches.length && bgMode() && PW && N.webLookup) { webAsk(c.user, null, t.searches[0]); return; }   // 2.1: look it up right here
      if (t.searches.length && !(bgMode() && t.clean)) { full(c.user, 'Let me look that up in Wonder Assistant…'); return; }
      var hist = J(localStorage.getItem(CHAT_KEY)) || [];
      hist.push({ role: 'user', content: c.user }); hist.push({ role: 'assistant', content: d.text || c.text });
      try { localStorage.setItem(CHAT_KEY, JSON.stringify(hist.slice(-40))); } catch (e) {}
      $('replyText').textContent = ans; N.reply(ans);
      var sp = A.shortSpeech ? A.shortSpeech(A.forSpeech(ans)) : ans;
      if (c.convo && PT && N.speakAs) { var md = PT.moodOf(sp); if (md !== 'neutral') N.speakAs(sp, md); else N.speak(sp); } else N.speak(sp);
      if (c.convo && convo.on) { t.cmds.forEach(function (cmd, i) { setTimeout(function () { run1(cmd); }, 600 + i * 800); }); convoListen(); return; }
      t.cmds.forEach(function (cmd, i) { setTimeout(function () { run1(cmd); }, 600 + i * 800); });
      if (lastSrc === 'voice' && /\?\s*$/.test(ans)) setTimeout(function () { if (!listening && !cur) MINI.listen(); }, Math.min(9000, 900 + sp.length * 65)); // follow-up: answer its question without tapping
    }
  }
  // 2.5: apps and websites made by voice (assets/creator.js); the on-device AI writes the wording when a model is ready
  var CR = root.PPCreator, crReq = null;
  function crEnv() {
    return { N: N, store: localStorage,
      llm: modelReady() && N.llmGenerate ? function (msgs, n, cb) { if (cur || crReq) return false; crReq = { id: 'cr' + Date.now(), cb: cb, text: '' }; N.llmGenerate(crReq.id, JSON.stringify(msgs), n, 0.5); return true; } : null };
  }
  function crLlm(d) {
    if (!crReq || !d || d.id !== crReq.id) return false;
    if (d.type === 'token') crReq.text += d.text || '';
    else if (d.type === 'done' || d.type === 'error') { var r = crReq; crReq = null; try { r.cb(d.type === 'done' ? (d.text || r.text) : null); } catch (e) {} }
    return true;
  }
  function creator(text) {
    if (!CR || !N.crSave) return false;
    var say; try { say = CR.run(text, crEnv()); } catch (e) { console.error('creator', e); say = 'Sorry, I couldn’t make that just now. Please try again, or say it a bit differently.'; }
    if (say == null) return false;
    reply(say); return true;
  }
  // 2.6: email cleanup (assets/mailsort.js): sorts the inbox into keep / suggest Trash and always asks before moving
  var ML = root.PPMail, mlReq = null;
  function mlEnv() {
    return { N: N, say: function (t) { reply(t); },
      openSetup: function () { setTimeout(function () { if (N.openTab) N.openTab('mail'); }, 4500); },
      llm: modelReady() && N.llmGenerate ? function (msgs, n, cb) { if (cur || mlReq) return false; mlReq = { id: 'ml' + Date.now(), cb: cb, text: '' }; N.llmGenerate(mlReq.id, JSON.stringify(msgs), n, 0.2); return true; } : null };
  }
  function mlLlm(d) {
    if (!mlReq || !d || d.id !== mlReq.id) return false;
    if (d.type === 'token') mlReq.text += d.text || '';
    else if (d.type === 'done' || d.type === 'error') { var r = mlReq; mlReq = null; try { r.cb(d.type === 'done' ? (d.text || r.text) : null); } catch (e) {} }
    return true;
  }
  function mail(text) {
    if (!ML || !N.mailConfig) return false;
    var say; try { say = ML.run(text, mlEnv()); } catch (e) { console.error('mail', e); say = 'Sorry, I couldn’t finish that email task. Please try again in a moment.'; }
    if (say == null) return false;
    if (ML.busy() && N.busy) N.busy(25000);
    reply(say); return true;
  }
  // 2.11: the shared brain (assets/brain.js): conversation, maths, units, lists, memory, translations, summaries, plans, honest fallback
  var BR = root.PPBrain ? root.PPBrain.create(localStorage) : null, cloudBusy = false;
  function brEnv() {
    var a = appsEnv();
    return { N: N, limits: AB ? AB.LIMITS : null,
      say: function (t) { reply(t); },
      run: function (cmd) { exec(cmd); },
      ask: a.ask, confirm: a.confirm,
      busy: function () { return !!(pend || webReq || cur || cloudBusy); },
      busy0: function (on) { cloudBusy = on; if (N.busy) N.busy(on ? LLM_GIVEUP : 0); if (on) { live('Thinking…'); } },
      web: function (q) { if (bgMode() && PW && N.webLookup) { var r = P.parse(q, new Date()); webAsk(q, r.intent === 'search' ? r : { intent: 'search', query: q }); return; } reply('Searching for ' + q + '…', false); N.search(q); },
      openUrl: function (u) { if (N.openUrl) N.openUrl(u); },
      bg: bgMode(),
      convo: function (on) { if (on) { if (convo.on) { convo.quiet = false; sayM('I\'m listening. Just talk, no wake word needed. Say bye when you\'re done.'); return; } startConvo(); } else if (convo.on) endConvo('bye'); else reply('Conversation mode is already off.'); },
      endTalk: function () { if (convo.on) { convo.on = false; convo.quiet = false; if (N.setConversation) N.setConversation(false); clearTimeout(relistenT); } },
      memOn: function () { return popt('talkMemory', true) !== false; },
      findApp: function (s0) { var best = null; (a.apps() || []).forEach(function (x) { var l = String(x.label || '').toLowerCase(); if (l.length >= 3 && !/^(phone|settings|files|clock|google|wonder assistant)$/.test(l) && new RegExp('\\b' + l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(s0) && (!best || l.length > best.label.length)) best = x; }); return best; },
      valid: function (x) { var r = P.parse(x, new Date()); return !/^(unknown|empty)$/.test(r.intent) || !!(Lr && Lr.find(x)); },
      live: function (t) { live(t); },
      // 2.12: answers with sources (shown) vs what is spoken; streamed answers spoken sentence by sentence (queued)
      sayShow: function (show, spoken, url) { var sp = spoken || show; if (BR) BR.noteReply(sp); $('replyHd').textContent = 'Last reply'; $('replyText').textContent = show; live(''); if (url && N.webSay) N.webSay(sp, show, url); else N.speak(sp); mindAfter(sp); },
      stream: { chunk: function (t) { $('replyHd').textContent = 'Last reply'; $('replyText').textContent = t; live(''); N.speak(t); },
        done: function (show, tail, spokenAll) { if (BR) BR.noteReply(spokenAll || show); $('replyText').textContent = show; live(''); if (tail) N.speak(tail); else N.reply(show); mindAfter(spokenAll || show); } },
      offline: function (user, d, kind) { if ((kind === 'chat' || kind === 'plan') && user && modelReady()) { chat(user); return true; } if (kind === 'chat' && user && T) { sayTalk(T.respond(user)); return true; } return false; }
    };
  }
  function mindCloud(env) { return !!(BR && BR.mind && N.cloudStream && BR.cloudOn(env || brEnv())); }
  function mindAfter(sp) { convoAfter(); if (!convo.on && lastSrc === 'voice' && /\?\s*$/.test(sp)) setTimeout(function () { if (!listening && !cur) MINI.listen(); }, Math.min(9000, 900 + sp.length * 65)); }
  function brain(text) { if (!BR || (T && T.game()) || (Lr && Lr.find && Lr.find(text))) return false; try { return BR.handle(text, brEnv()); } catch (e) { console.error('brain', e); return false; } }
  // 2.7: full access (assets/abilities.js + Abilities.java): every phone ability by voice, sends / calls / deletes confirmed first
  var AB = root.PPAbilities, abPrev = '';
  function abEnv() {
    var a = appsEnv(), o = J(localStorage.getItem('pp_opts')) || {}, g = J(N.grants ? N.grants() : '{}') || {};
    return { N: N, say: function (t) { reply(t); }, confirm: a.confirm, ask: a.ask, contacts: function () { return J(N.contacts ? N.contacts() : 'null'); },
      lastReply: function () { return abPrev; }, directSms: !!(o.directSms && g.sms) };
  }
  function abilities(text) {
    if (!AB || !N.ability) return false;
    var prev = $('replyText').textContent, say;
    try { if (!AB.wants(text)) return false; abPrev = prev; say = AB.run(text, abEnv()); } catch (e) { console.error('abilities', e); say = 'Sorry, that didn’t work. Please try again, or say it a bit differently.'; }
    if (say == null) return false;
    if (say) reply(say); return true;
  }
  function newConversation() { try { localStorage.removeItem(CHAT_KEY); localStorage.removeItem(SUM_KEY); } catch (e) {} if (Dg) Dg.reset(); reply('Okay, fresh start. What\'s up?'); }
  function runSteps(steps) { if (root.PPApps && root.PPApps.runSteps(steps, appsEnv(), run1)) return; steps.forEach(function (x, i) { setTimeout(function () { run1(x); }, i * 900); }); }
  // 1.5: Spotify / any app (apps.js). The panel closes when an app opens, so Java speaks results for actions started here.
  var pend = null;
  function appsEnv() {
    return { N: N, where: 'mini', src: lastSrc,
      say: function (t, grant, brief) { if (grant && bgMode()) { offerTab(grant === 'a11y' ? 'navfix' : 'setup', t); return; } if (grant) { reply(t + ' Opening Wonder Assistant…'); setTimeout(function () { N.openTab(grant === 'a11y' ? 'navfix' : 'setup'); }, 2200); return; } reply(t, brief ? false : undefined); },
      note: function (t) { reply(t, false); },
      confirm: function (q, yes, no) { pend = { yes: yes, no: no, at: Date.now() }; reply(q); $('replyHd').textContent = 'Say or type yes / no'; if (lastSrc === 'voice') setTimeout(function () { if (pend && !listening) MINI.listen(); }, Math.min(7000, 1200 + q.length * 60)); },
      ask: function (q, fn) { pend = { answer: fn, at: Date.now() }; reply(q); if (lastSrc === 'voice') setTimeout(function () { if (pend && !listening) MINI.listen(); }, Math.min(7000, 1200 + q.length * 60)); },
      apps: function () { if (!apps) { try { apps = JSON.parse(N.apps()); } catch (e) { apps = []; } } return apps; },
      contacts: null, full: function () { full(cur0); }, toBack: function () { N.close(); }, logAction: N.logAction ? function (a, b) { N.logAction(a, b); } : null };
  }
  var cur0 = '';

  function state() { try { st = JSON.parse(N.state()); } catch (e) { st = {}; } paint(); return st; }
  function paint() {
    $('tTorch').classList.toggle('on', !!st.torch); $('tDnd').classList.toggle('on', !!st.dnd);
    $('tAuto').classList.toggle('on', !!st.autopilot); $('tFree').classList.toggle('on', !!st.handsFree);
    if (st.vol != null) { $('vol').value = st.vol; $('volPct').textContent = st.vol + '%'; }
    var d = $('navDot'); d.className = 'dot' + (st.nav === 'ok' ? '' : st.nav === 'starting' ? ' warn' : ' bad');
    d.title = st.nav === 'ok' ? 'Voice navigation is on' : 'Voice navigation is off: tap to fix';
    if (st.lastReply && $('replyText').textContent.indexOf('Hi!') === 0) $('replyText').textContent = st.lastReply;
  }
  var SJ = root.PPSelfCore ? root.PPSelfCore.createJournal(localStorage) : null, selfReply = false;   // 1.9 shared command journal
  function reply(t, speak) { if (BR) BR.noteReply(t); if (SJ && !selfReply) try { if (root.PPSelfCore.looksLikeFailure(t)) SJ.failed(t); } catch (e) {} $('replyHd').textContent = 'Last reply'; $('replyText').textContent = t; if (speak !== false) N.speak(t); else N.reply(t); convoAfter(); }
  function live(t) { $('live').textContent = t || ''; }

  function pct(n) { return Math.max(0, Math.min(100, Math.round(n))); }
  function full(text, why) { if (bgMode()) { offerOpen(text, why ? why.replace(/\s*(Opening Wonder Assistant[^.]*\.|Let me look that up in Wonder Assistant…)\s*$/, '') : ''); return; } reply(why || 'Opening Wonder Assistant for that…', false); setTimeout(function () { N.openFull(text); }, 350); }
  /** 2.0: never switch apps on my own: say what's needed and open Wonder Assistant only if the user says yes. */
  function offerOpen(text, why) {
    var q = (why ? why + ' ' : 'I can\'t do that one without opening Wonder Assistant. ') + 'Want me to open Wonder Assistant?';
    pend = { yes: function () { reply('Opening Wonder Assistant.', false); setTimeout(function () { N.openFull(text || ''); }, 300); }, no: function () { reply('Okay, staying here.'); } };
    reply(q); if (lastSrc === 'voice') MINI.listen();
  }
  function offerTab(tab, why) {
    pend = { yes: function () { reply('Opening Wonder Assistant.', false); setTimeout(function () { N.openTab(tab); }, 300); }, no: function () { reply('Okay, staying here.'); } };
    reply((why ? why + ' ' : '') + 'Want me to open Wonder Assistant for that?'); if (lastSrc === 'voice') MINI.listen();
  }
  function openTabOr(tab, msg) { if (bgMode()) { offerTab(tab, msg.replace(/^Opening /, 'That\'s in Wonder Assistant: ').replace(/…$/, '.')); return; } reply(msg, false); setTimeout(function () { N.openTab(tab); }, 300); }
  function needDnd() { if (bgMode()) { offerTab('setup', 'Android needs Do Not Disturb access for that.'); return; } reply('Android needs Do Not Disturb access for that. Opening Wonder Assistant to allow it.', true); setTimeout(function () { N.openTab('setup'); }, 1500); }

  /** Returns true when handled here. */
  function exec(text) {
    text = String(text || '').trim(); if (!text) return;
    if (P.setCustomVoices && N.cvList) { try { P.setCustomVoices(JSON.parse(N.cvList()).map(function (x) { return x.name; })); } catch (e) {} }   // 1.9
    live('“' + text + '”');
    if (/\bwake ?(?:up )?(?:word|phrase|name)\b/i.test(text) && settingsCmd(text)) return;   // 2.2: "change wake word to hey pilot" (before the wake phrase is cut off)
    var w = P.extractWake ? P.extractWake(text) : null; if (w && w.woke) { if (!w.rest) { MINI.listen(); return; } text = w.rest; }
    if (pend && pend.at && Date.now() - pend.at > 90000) pend = null;   // 2.11: an old unanswered question doesn't swallow a new request
    if (pend) { var p0 = pend; pend = null; if (p0.answer) { if (/^(cancel|never ?mind|no)$/i.test(text)) { reply('Okay.'); return; } p0.answer(text); return; } var yn = P.parseYesNo(text); if (yn === 'yes') { p0.yes(); return; } if (yn === 'no') { if (p0.no) p0.no(); else reply('Okay, I didn\'t do it.'); return; } }
    if (abilities(text)) return;   // 2.7: calendar, contacts, texts, calls, camera, recording, location, files, notifications… (asks before sending / calling / deleting)
    if (mail(text)) return;   // 2.6: clean my email / delete them / keep the one from X / undo (always asks before deleting)
    if (creator(text)) return;   // 2.5: make / change / share apps and websites by voice (before settings: "make the text bigger" edits an open creation)
    if (settingsCmd(text)) return;   // 2.2: every option by voice, without opening Wonder Assistant
    if (HL && lastSrc === 'voice' && !convo.on && popt('convoAuto', true) !== false && T) { convo.on = true; convo.quiet = true; convo.at = Date.now(); convo.turns = 0; if (N.setConversation) N.setConversation(true); }   // 2.11: keep listening after replies until bye / quiet
    if (convo.on && !(T && T.game()) && brain(text)) { convo.at = Date.now(); convo.turns++; return; }
    if (!convo.on && brain(text)) return;
    if (talk(text)) return;   // 2.2: conversation mode, singing, voices with feeling
    if (webFollow(text)) return;   // 2.1: "tell me more" / "open that" / "what about tomorrow" after a web answer
    if (NEWCONV.test(text.replace(/[.!?]+$/, ''))) { newConversation(); return; }
    if (Lr) { var rw = Lr.rewrite(text); if (rw.via) { live('“' + text + '” → ' + (rw.steps || [rw.text]).join(' → ')); if (Lr.markUsed) Lr.markUsed(text); runSteps(rw.steps || [rw.text]); return; } }
    if (Dg) {
      var rs = Dg.resolve(text);
      if (rs && rs.text) { live('“' + text + '” → ' + rs.text); for (var ri = 0; ri < (rs.repeat || 1); ri++) (function (i) { setTimeout(function () { run1(rs.text); }, i * 350); })(ri); return; }
      if (rs && rs.chat) { chat(text); return; }
      if (rs && rs.ask) { reply(rs.ask); return; }
    }
    var r0 = P.parse(text, new Date());
    if (wantsWeb(text, r0)) { webAsk(text, r0); return; }   // 2.1
    if ((r0.intent === 'unknown' || (r0.intent === 'search' && r0.fallback)) && looksLikeChat(text) && modelReady()) { chat(text); return; }
    var parts = (P.splitCompound && P.splitCompound(text)) || [text];
    if (parts.length > 1) { parts.forEach(run1); return; }
    run1(text);
  }
  function run1(text) {
    var r = P.parse(text, new Date()), res; cur0 = text; if (BR && !/^(unknown|empty|cancel)$/.test(r.intent)) BR.noteCmd(text); if (r.intent !== 'search' && r.intent !== 'unknown') lastCmdAt = Date.now();
    if (SJ && r.intent !== 'self') SJ.note(text, r.intent, 'bubble');
    if (root.PPApps && root.PPApps.exec(r, appsEnv())) { if (Dg) Dg.note(r, text); return; }
    switch (r.intent) {
      case 'flashlight': N.torch(r.on) ? reply('Flashlight ' + (r.on ? 'on.' : 'off.')) : reply('This phone has no flashlight I can use.'); break;
      case 'volume': {
        var s = r.stream === 'call' ? 'media' : r.stream, name = { media: 'Media', ring: 'Ring', alarm: 'Alarm', notification: 'Notification' }[s] || 'Media';
        if (r.action === 'query') { reply(name + ' volume is ' + N.vol(s) + ' percent.'); break; }
        if (r.action === 'set') res = N.setVol(s, r.pct);
        else if (r.action === 'up' || r.action === 'down') { res = N.adjVol(s, r.action === 'up' ? 1 : -1); N.adjVol(s, r.action === 'up' ? 1 : -1); }
        else res = N.mute(s, r.action === 'mute');
        if (res === 'needs_dnd') { needDnd(); break; }
        reply(r.action === 'mute' ? name + ' muted.' : r.action === 'unmute' ? name + ' unmuted.' : name + ' volume ' + N.vol(s) + ' percent.'); break;
      }
      case 'brightness': {
        if (r.query) { reply('Brightness is ' + N.brightnessPct() + ' percent.'); break; }
        var p = r.auto !== undefined ? 0 : r.pct != null ? r.pct : pct(N.brightnessPct() + (r.dir || 0) * 18);
        res = N.brightness(p, r.auto === true);
        if (res !== 'ok') { full(text, 'Brightness needs “Modify system settings”. Opening Wonder Assistant.'); break; }
        reply(r.auto !== undefined ? 'Auto brightness ' + (r.auto ? 'on.' : 'off.') : 'Brightness ' + p + ' percent.'); break;
      }
      case 'dnd': res = N.dnd(r.on); res === 'ok' ? reply('Do Not Disturb ' + (r.on ? 'on.' : 'off.')) : needDnd(); break;
      case 'ringer': res = N.ringer(r.mode); res === 'ok' ? reply({ silent: 'Silent mode.', vibrate: 'Vibrate mode.' }[r.mode] || 'Ringer on.') : needDnd(); break;
      case 'media': N.media(r.cmd); reply({ play: 'Playing.', pause: 'Paused.', next: 'Next track.', previous: 'Previous track.', stop: 'Stopped.' }[r.cmd] || 'Okay.', false); break;
      case 'global': {
        res = N.global(r.action);
        if (res === 'ok') { reply('Done.', false); break; }
        if (res === 'off') { reply('That needs Voice navigation, which is off. Tap the red dot to fix it.'); break; }
        reply(res === 'unsupported' ? 'This Android version can\'t do that.' : 'That didn\'t work here.'); break;
      }
      case 'autopilot': N.autopilot(r.on); reply('Autopilot ' + (r.on ? 'on.' : 'off.')); break;
      case 'autopilot_pause': N.autoPause(r.minutes || 60); reply('Autopilot paused for ' + (r.minutes || 60) + ' minutes.'); break;
      case 'handsfree': N.handsFree(r.on); reply(r.on ? 'Hands-free on. Just talk, no “Hey Pilot” needed.' : 'Hands-free off.'); break;
      case 'bubble': N.bubble(r.on); reply(r.on ? 'Bubble on.' : 'Bubble hidden. Say “show bubble” in Wonder Assistant to bring it back.'); if (!r.on) setTimeout(function () { N.close(); }, 1200); break;
      case 'night_mode': N.night(r.on); reply('Night mode ' + (r.on ? 'on.' : 'off.')); break;
      case 'timer': N.timer(r.seconds, r.label || '') ? reply('Timer set for ' + (P.fmtDuration ? P.fmtDuration(r.seconds) : r.seconds + ' seconds') + '.') : full(text); break;
      case 'alarm': N.alarm(r.hour, r.minute, r.label || '') ? reply('Alarm set for ' + (P.fmtClock ? P.fmtClock(r.hour, r.minute) : r.hour + ':' + r.minute) + '.') : full(text); break;
      case 'open_app': {
        if (!apps) { try { apps = JSON.parse(N.apps()); } catch (e) { apps = []; } }
        var m = P.matchApp(r.app, apps);
        if (m && m.pkg) { reply('Opening ' + m.label + '.', false); N.launch(m.pkg); } else reply('I couldn\'t find an app called ' + r.app + '.');
        break;
      }
      case 'search': if (bgMode() && PW && N.webLookup) { if (r.fallback && modelReady() && !(A && A.needsWeb(text))) { chat(text); return; } webAsk(text, r); return; } if (r.fallback && modelReady()) { chat(text); return; } N.search(r.query); break;
      case 'navigate': N.navigate(r.place || r.query || ''); break;
      case 'time': { var d = new Date(); reply('It\'s ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'); break; }
      case 'date': reply('Today is ' + new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }) + '.'); break;
      case 'battery': reply('Battery ' + N.batteryLine() + '.'); break;
      case 'bg': {   // 1.8: backgrounds live in the full app; the panel just tints to match
        var ob = {}; try { ob = JSON.parse(localStorage.getItem('pp_opts') || '{}'); } catch (e) {}
        if (r.op === 'open' || r.op === 'photo' || (r.op === 'set' && r.id === 'photo')) { openTabOr('setup', r.op === 'photo' ? 'Opening Wonder Assistant so you can pick a photo…' : 'Opening backgrounds…'); return; }
        if (r.op === 'still' || r.op === 'move') { ob.bgMotion = r.op === 'move'; localStorage.setItem('pp_opts', JSON.stringify(ob)); reply(r.op === 'move' ? 'Background animation on.' : 'Background animation off.'); return; }
        var B = window.PPBg, bgNow = ob.bg || 'solid', nb = r.op === 'next' ? (B ? B.next(bgNow, false) : 'solid') : r.id;
        ob.bg = nb; localStorage.setItem('pp_opts', JSON.stringify(ob)); if (window.PPBgMini) PPBgMini.apply();
        reply(nb === 'solid' ? 'Back to the plain background.' : 'Here\'s the ' + (B ? B.get(nb).name : nb) + ' background.'); break;
      }
      case 'self': {   // 1.9: answers about itself from the same self-model as the full app
        var SC = root.PPSelfCore; if (!SC || !N.selfModel) { reply('I\'m Wonder Assistant, an assistant app on your phone. I\'m not alive or conscious.'); break; }
        if (r.op === 'whyopen') { reply(N.whyOpened ? N.whyOpened() : 'I only open when you ask me to.'); break; }   // 2.0
        if (r.op === 'answerbg' && N.setAnswerBg) { N.setAnswerBg(r.on); reply(r.on ? 'Okay, I\'ll answer right here and keep you in your app.' : 'Okay, I\'ll open Wonder Assistant when I answer.'); break; }
        if (r.op === 'musicmode' && N.setMusicMode) { N.setMusicMode(r.mode); reply({ keep: 'Okay, I\'ll keep your music playing while I listen.', duck: 'Okay, I won\'t pause your music. I\'ll just lower it while you talk to me.', pause: 'Okay, I\'ll pause your music while you talk to me, then start it again.' }[r.mode]); break; }
        if (/^(about|notices|style)$/.test(r.op)) { openTabOr('self', 'Opening About me…'); return; }
        var SM = {}; try { SM = JSON.parse(N.selfModel()); } catch (e) {}
        var jr = SJ || SC.createJournal(localStorage), sctx = { stats: jr.stats(7), lastFailure: jr.lastFailure(30 * 60000), lastEntry: jr.last(), learned: Lr ? Lr.summary() : {} };
        try { sctx.face = (JSON.parse(localStorage.getItem('pp_opts') || '{}') || {}).faceStyle || 'classic'; } catch (e) {}
        selfReply = true; try { reply(SC.answer(r.op, SM, sctx, (SM.monitor && SM.monitor.style) || 'friendly').text); } finally { selfReply = false; } break;
      }
      case 'voice': {   // 1.8: same voice settings as the full app (stored natively)
        if (r.op === 'clip') {   // 2.2: the voice maker opens in the settings panel over your app (Android's file picker is the only other screen)
          if (N.clipPickQuick && N.openSettings && N.settingsAll) { reply('Here\'s the voice maker. Confirm it\'s your voice or you have permission, then pick a video or audio clip.'); N.clipPickQuick(); return; }
          reply('Opening the voice maker. Pick a video or audio clip with someone talking.', false); if (HL) N.speak('Opening the voice maker. Pick a video or audio clip.'); setTimeout(function () { N.openTab('voiceclip'); }, 600); return; }   // 2.2: opens the picker (asked for)
        if (r.op === 'clip_play') { if (!(N.playGreeting && N.playGreeting(false))) reply('You haven\'t made a voice from a clip yet. Say “make a voice from my video”.'); else { $('replyHd').textContent = 'Playing'; $('replyText').textContent = '🎙 Your voice clip'; } return; }
        if (/^(custom|cv_new|cv_list|neural_open|cv_export|cv_import|clone)$/.test(r.op)) {   // 1.9: custom / neural voices
          var vl = {}; try { vl = JSON.parse(N.voiceList()); } catch (e) {} var cl = vl.custom || [];
          if (r.op === 'custom') { var cn = P.matchVoiceName ? P.matchVoiceName(r.name, cl.map(function (x) { return x.name; })) : '', cvo = cl.filter(function (x) { return x.name === cn; })[0];
            if (cvo && N.cvUse) { N.cvUse(cvo.id); reply('Okay, this is ' + cvo.name + '.'); } else reply(cl.length ? 'I don\'t have a voice called ' + r.name + '.' : 'You haven\'t made any custom voices yet. Say “make a new voice” in Wonder Assistant.'); break; }
          if (r.op === 'cv_list') { reply(cl.length ? 'Your voices: ' + cl.map(function (x) { return x.name; }).join(', ') + '.' : 'You haven\'t made any custom voices yet.'); break; }
          if (r.op === 'clone') { reply('I can\'t copy a real person\'s voice on this phone. Open Wonder Assistant to make your own custom voice instead.'); break; }
          openTabOr('voice', 'Opening voice options…'); return;
        }
        if (r.op === 'open') { openTabOr('voice', 'Opening voice options…'); return; }
        if (/^face_/.test(r.op)) { var o0 = {}; try { o0 = JSON.parse(localStorage.getItem('pp_opts') || '{}'); } catch (e) {}
          if (r.op === 'face_next') { var FL = ['classic', 'visor', 'crt'], nx = FL[(FL.indexOf(o0.faceStyle || 'classic') + 1) % 3]; o0.faceStyle = nx; reply('This is my ' + { classic: 'Classic Bot', visor: 'Visor', crt: 'Retro CRT' }[nx] + ' face.'); }
          else { o0.faceOn = r.op === 'face_on'; reply(o0.faceOn ? 'Here I am.' : 'Okay, face hidden.'); }
          localStorage.setItem('pp_opts', JSON.stringify(o0)); if (window.PPFace) PPFace.applyPrefs(); break; }
        var vNow = {}; try { vNow = JSON.parse(N.voiceGet()); } catch (e) {}
        var raw = {}; try { raw = JSON.parse(N.voiceList()); } catch (e) {}
        var out = window.PPVoice ? PPVoice.command(r, vNow, PPVoice.flat(PPVoice.group(raw.voices || [], raw.sys))) : { reply: 'Open Wonder Assistant to change my voice.' };
        if (out.settings && !out.missing) N.voiceSet(JSON.stringify(out.settings));
        reply(out.reply); break;
      }
      case 'nav_status': state(); reply(st.nav === 'ok' ? 'Voice navigation is on and working.' : 'Voice navigation is off. Tap the red dot or say “fix navigation”.'); break;
      case 'nav_fix': N.navFix(); break;
      case 'cancel': pend = null; if (HL) reply('Okay.'); else N.close(); break;
      case 'not_for_me': return;
      case 'help': reply('You can say things like: turn on the flashlight, call Mom, text Sam I\'m on my way, set a timer for 5 minutes, open Spotify, what\'s the weather, let\'s talk, tell me a joke, sing happy birthday to Sam, or make a voice from my video.'); break;
      case 'call': case 'text': callOrText(r, text); return;   // 2.0: confirmations by voice, right here
      case 'note': if (!r.note) { pend = { answer: addNote }; reply('What should the note say?'); if (lastSrc === 'voice') MINI.listen(); return; } addNote(r.note); break;
      case 'read_notes': { var ns = notes(); if (!ns.length) { reply('You don\'t have any notes yet.'); break; } reply('You have ' + ns.length + (ns.length === 1 ? ' note' : ' notes') + '. ' + ns.slice(-5).reverse().map(function (x, i) { return (i + 1) + ': ' + x.text; }).join('. ') + '.'); break; }
      case 'delete_note': { var dn = notes(); if (!dn.length) { reply('There are no notes to delete.'); break; } var gone = dn.pop(); localStorage.setItem('pp_notes', JSON.stringify(dn)); reply('Deleted: ' + gone.text); break; }
      case 'empty': break;
      case 'unknown': if (BR && BR.cloudOn(brEnv()) && looksLikeChat(text) && (mindCloud(brEnv()) || !(A && A.needsWeb(text)))) { BR.cloudChat(text, brEnv()); return; } if (looksLikeChat(text) && modelReady()) { chat(text); return; } if (BR && BR.fallback(text, brEnv())) return; if (bgMode() && PW && N.webLookup && (looksLikeChat(text) || (A && A.needsWeb(text)))) { webAsk(text, r); return; } full(text); return; // full app asks what it should do and learns it
      default: full(text); return; // calls, texts, notes, assistant: full app (confirmations live there)
    }
    if (Dg) Dg.note(r, text);
    setTimeout(state, 400);
  }

  // ---------- 2.2: conversation mode (no wake phrase between turns), singing, humming, laughing, voices with feeling ----------
  var PT = root.PPTalk, PS = root.PPSongs, T = PT ? PT.create(localStorage) : null;
  var convo = { on: false, at: 0, turns: 0 }, perfN = 0, relistenT = null, lastPerfAt = 0;
  function popt(k, d) { try { var o = JSON.parse(localStorage.getItem('pp_opts') || '{}'); return o[k] === undefined ? d : o[k]; } catch (e) { return d; } }
  function convoIdle() { var v = +popt('convoIdle', 15); return (isFinite(v) && v >= 5 ? v : 15) * 1000; }
  // ---------- 2.2: settings by voice (assets/settings.js; native ones go through SettingsHub) ----------
  function settingsCmd(text) {
    var PSET = window.PPSettings; if (!PSET || !N.settingsAll) return false;
    var nv = {}, llm = {}; try { nv = JSON.parse(N.settingsAll()); } catch (e) {} try { llm = N.llmState ? JSON.parse(N.llmState()) : {}; } catch (e) {}
    var ctx = PSET.ctxOf(nv, llm), c = PSET.parse(text, ctx); if (!c) return false;
    if (convo.on) convo.at = Date.now();
    if (c.op === 'show') {
      var ok = N.openSettings && N.openSettings();
      reply(ok ? 'Here are all my settings. Your app stays in front.' : 'I need “Display over other apps” to show settings here. Opening that Android screen.');
      if (!ok && N.openOverlaySettings) N.openOverlaySettings(); return true;
    }
    var vals = PSET.values(nv, localStorage);
    if (c.op === 'list') { reply(PSET.summary(vals, ctx)); return true; }
    if (c.op === 'get') { reply(PSET.describe(c.key, vals, ctx)); return true; }
    if (c.op === 'bad') { var d = PSET.BY[c.key]; reply('I didn\'t catch the value for ' + d.l.toLowerCase() + '.' + (d.ch || d.dyn ? ' Options: ' + PSET.dynChoices(d, ctx).map(function (x) { return x[1]; }).join(', ') + '.' : '')); return true; }
    var r = PSET.apply(N, localStorage, c.key, c.value, ctx);
    if (!r.ok && r.need && N.openSettings) { N.openSettings(); reply(r.say + ' I opened settings so you can allow it.'); return true; }
    reply(r.say || 'Okay.'); return true;
  }
  var CONVO_IDLE = 15000;
  function noMem(s) { if (popt('talkMemory', true) !== false || !/^(remember|my name is|call me|i'?m called)\b/i.test(s)) return false; sayM('Chat memory is off, so I won\'t keep that. Say “turn on conversation memory” to change it.'); return true; }
  function convoListen() {
    if (!convo.on || pend) return;
    if (HL) { if (N.listenFor) N.listenFor(convo.quiet ? Math.min(convoIdle(), 10000) : convoIdle()); return; }   // the service waits until I've finished speaking, then listens ~15 s
    if (lastSrc !== 'voice') return;
    clearTimeout(relistenT); relistenT = setTimeout(function () { if (convo.on && !listening && !cur && !webReq) MINI.listen(); }, Math.min(9000, 900 + ($('replyText').textContent || '').length * 60));
  }
  function convoAfter() { if (convo.on && !webReq && !cur) convoListen(); }
  function sayM(t, mood) {   // speak with feeling (the chosen / custom voice, with pitch and pace changed by mood)
    if (!t) return; if (PT && t.length > 60 && mood !== 'neutral' && !(T && T.game())) t = PT.humanize(t, mood);
    if (mood && mood !== 'neutral' && N.speakAs) { $('replyHd').textContent = 'Last reply'; $('replyText').textContent = t; N.speakAs(t, mood); convoAfter(); }
    else reply(t);
  }
  function perform(d) {
    if (!N.perform || !d) { reply('I can\'t sing on this version.'); return; }
    perfN++; lastPerfAt = Date.now();
    $('replyHd').textContent = d.kind === 'sing' ? '🎵 Singing' : d.kind === 'hum' ? '🎵 Humming' : d.kind === 'whistle' ? '🎵 Whistling' : '😄';
    var show = d.say || (d.score && d.score.title ? '🎵 ' + d.score.title : '');
    $('replyText').textContent = show;
    if (d.say && d.kind !== 'laugh') N.speak(d.say);   // "Here's Happy Birthday for Sam!" then the song (queued after it)
    N.perform(d.kind, JSON.stringify(d.score || {}), show || d.kind);
    if (SJ) try { SJ.note(d.kind, 'perform', 'bubble'); } catch (e) {}
    convoAfter();
  }
  function startConvo() {
    convo.on = true; convo.quiet = false; convo.at = Date.now(); convo.turns = 0; if (N.setConversation) N.setConversation(true);
    if (HL && N.playGreeting) try { N.playGreeting(true); } catch (e) {}   // 2.2: greet with the clip from a voice made from a video (when turned on)
    var r = T.start(); sayM(r.say, r.mood);
  }
  function endConvo(why) {
    if (!convo.on) return; if (convo.quiet && why !== 'bye') { convo.on = false; convo.quiet = false; if (N.setConversation) N.setConversation(false); clearTimeout(relistenT); return; }   // 2.11: the automatic follow-up just ends quietly
    convo.quiet = false; var r = T.end(why); convo.on = false; if (N.setConversation) N.setConversation(false);
    clearTimeout(relistenT); sayM(r.say, r.mood);
  }
  function sayTalk(r) {
    if (!r) return;
    if (r.web) { webAsk(r.web); return; }
    sayM(r.say, r.mood);
    if (r.sfx === 'laugh' && PS && N.perform) { var l = PS.detect('laugh'); if (l) N.perform('laugh', JSON.stringify(l.score), '😄'); }
  }
  var PERSONAL = /^(my name is|my name's|call me|i'm called|you can call me|what'?s my name|what is my name|do you (know|remember) my name|who am i|(please )?remember (that )?(my|i|i'm|i am)\b|what do you (remember|know) about me|what do you remember|what have i told you|what'?s my favou?rite|what is my favou?rite|forget everything|forget my name|what were we talking about|what did we talk about)/i;
  var CHATTY = /^(tell me a (joke|funny joke|story|bedtime story)|(tell me |say )?something funny|make me laugh|(let'?s |can we )?play (a game|trivia|20 questions|twenty questions|would you rather|rock,? paper,? scissors)|quiz me|would you rather|are you (human|a human|a person|real|alive|conscious|sentient)|do you have feelings|i (feel|am feeling|'m feeling|'m|am) (so |really |very |kind of |a bit )?(sad|lonely|stressed|anxious|bored|happy|tired|down|worried|excited)|i love you)\b/i;
  /** Returns true when handled. */
  function talk(text) {
    if (!T) return false;
    var s = String(text).trim().replace(/[.!?]+$/, ''), sl = s.toLowerCase();
    if (convo.on && Date.now() - convo.at > 3 * 60000) { convo.on = false; if (N.setConversation) N.setConversation(false); }   // stale (the timeout event was missed)
    if (convo.on && T.game() && !/^(stop singing|stop talking|bye|goodbye)$/i.test(s)) { convo.at = Date.now(); convo.turns++; sayTalk(T.respond(s)); return true; }   // "stop" ends the game, not the chat
    // stop singing / stop talking
    if (/^(stop|stop it|quiet|be quiet|shush|hush|stop singing|stop humming|stop whistling|enough|that'?s enough|shut up)( please)?$/i.test(s)) {
      if (Date.now() - lastPerfAt < 3 * 60000 && /sing|hum|whistl/.test(sl) || (!convo.on && Date.now() - lastPerfAt < 90000)) { lastPerfAt = 0; if (convo.quiet) endConvo('timeout'); reply('Okay.', !HL); return true; }   // speaking anything stops the song (barge-in)
      if (convo.on && !convo.quiet) { endConvo('bye'); return true; }
      if (convo.on) endConvo('timeout');   // 2.11: "stop" also ends the automatic follow-up (quietly)
      return false;
    }
    // performances and voices with feeling work in and out of conversation
    var d = PS ? PS.detect(s) : null;
    if (d && popt('singOn', true) === false) { sayM('Singing is turned off. Say “turn on singing” to bring it back.'); return true; }
    if (d) { if (convo.on) { convo.at = Date.now(); convo.turns++; } perform(d); return true; }
    var sa = PT.sayAs(s);
    if (sa) { if (convo.on) convo.at = Date.now(); sayM(sa.text, sa.mood); return true; }
    if (!convo.on) {
      if (T.isStart(s)) { startConvo(); return true; }
      if (PERSONAL.test(s) && noMem(s)) return true;
      if (PERSONAL.test(s)) { var mc = T.memoryCmd(s); if (mc) { sayM(mc.say, mc.mood); return true; } }
      if (popt('chatStart', true) !== false && CHATTY.test(s) && !(modelReady() && /^(are you|do you|i love)/i.test(s))) {   // jokes, stories, games, feelings: answer and keep the conversation going
        convo.on = true; convo.at = Date.now(); convo.turns = 1; if (N.setConversation) N.setConversation(true);
        sayTalk(T.respond(s)); return true;
      }
      return false;
    }
    // ----- a turn in the conversation -----
    convo.at = Date.now(); convo.turns++;
    if (convo.quiet && T.isStart(s)) { convo.on = false; startConvo(); return true; }   // 2.11: "let's talk" during the automatic follow-up
    if (T.isEnd(s)) { endConvo('bye'); return true; }
    if (T.game()) { sayTalk(T.respond(s)); return true; }
    if (PERSONAL.test(s) && noMem(s)) return true;
    if (PERSONAL.test(s)) { var m2 = T.memoryCmd(s); if (m2) { sayM(m2.say, m2.mood); return true; } }
    if (CHATTY.test(s) && !/^(are you|do you)/i.test(s)) { sayTalk(T.respond(s)); return true; }
    var r0 = P.parse(s, new Date());
    var ACT = /^(flashlight|volume|brightness|dnd|ringer|media|global|autopilot|autopilot_pause|handsfree|bubble|night_mode|timer|alarm|open_app|navigate|time|date|battery|bg|self|voice|nav_status|nav_fix|help|call|text|note|read_notes|delete_note|play|play_query|music|spotify|weather|news)$/;
    if (r0.intent === 'play_query' && /^(trivia|20 questions|twenty questions|a game)$/i.test(r0.query || '')) { sayTalk(T.respond(s)); return true; }
    if (ACT.test(r0.intent) || (r0.intent === 'search' && !r0.fallback) || (PW && PW.classify && /^(weather|news)/.test((PW.classify(s, r0) || {}).kind || '') && wantsWeb(s, r0))) {
      if (Lr) { var rw = Lr.rewrite(s); if (rw.via) { runSteps(rw.steps || [rw.text]); return true; } }
      if (wantsWeb(s, r0)) { webAsk(s, r0); return true; }
      var parts = (P.splitCompound && P.splitCompound(s)) || [s]; parts.forEach(run1); return true;   // phone commands work mid-conversation; reply() listens again
    }
    // 2.11: any other command (texts, notes, reminders, apps…) takes the normal path mid-conversation instead of a canned reply
    if (!/^(unknown|empty)$/.test(r0.intent) && !(r0.intent === 'search' && r0.fallback)) return false;
    if (Lr && Lr.find && Lr.find(s)) return false;
    var env = BR ? brEnv() : null, q = looksLikeChat(s);
    if (q && mindCloud(env) && !/^(weather|news)/.test(((PW && PW.classify && PW.classify(s, r0)) || {}).kind || '')) { BR.cloudChat(s, env); return true; }   // 2.12: the cloud agent searches the web itself and cites sources
    if (q && wantsWeb(s, r0)) { webAsk(s, r0); return true; }   // fresh facts (weather, news, prices…)
    if (BR && BR.cloudOn(env)) { if (q) BR.cloudChat(s, env); else BR.cloudPlan(s, env); return true; }   // questions/chat → reply; requests → a confirmed plan   // the user's own cloud AI, when turned on
    if (modelReady()) { chat(s); return true; }   // the on-device AI, with my memory of you
    if (BR && !q && /^(?:\w+ )?(?:open|set|turn|start|add|send|book|buy|order|find|show|make|create|delete|remove|play|go|check|get|tell|text|call|post|like|follow)\b/i.test(s) && BR.fallback(s, env)) return true;
    if (q && bgMode() && PW && N.webLookup && !/^(i |i'm|i am|you |you're|you are|are you|do you|will you|would you|lets|let's)/i.test(s)) { webAsk(s, r0, s); return true; }   // a real question: look it up instead of a canned line
    sayTalk(T.respond(s)); return true;
  }

  // ---------- 2.1: web search from the background (the service fetches; nothing opens unless asked) ----------
  var webReq = null, lastWeb = null, lastCmdAt = 0;
  var WEB_BUDGET = 9000, WEB_GIVEUP = 12000, LLM_GIVEUP = 20000;
  /** Search-type requests answered from the web right here: explicit searches, weather/news, and questions that need fresh facts. */
  function wantsWeb(text, r) {
    if (!bgMode() || !PW || !N.webLookup) return false;
    if (r.intent === 'search') return !r.fallback || !!(A && A.needsWeb(text)) || !modelReady();
    if (r.intent === 'unknown') return !!(A && A.needsWeb(text)) && !/\b(set|turn|open|call|text|play|remind)\b/i.test(text);
    return false;
  }
  function webAsk(text, r, query) {
    var c = query ? { kind: 'web', q: String(query).trim() } : PW.classify(text, r);
    var o = c; o.user = String(text || '');
    var net = N.netState ? N.netState() : 'ok';
    if (net === 'offline') { webReq = null; reply(PW.errorLine({ error: 'offline' }, c)); return; }
    var id = 'w' + (++reqN) + '_' + Date.now(); webReq = { id: id, c: c, user: o.user, t0: Date.now() }; if (BR && o.user) BR.noteCmd(o.user);
    if (N.busy) N.busy(WEB_GIVEUP + 1500);
    $('replyHd').textContent = 'You: ' + o.user; reply(PW.lookingLine(c)); live('Searching…');
    N.webLookup(id, c.q, c.kind, WEB_BUDGET);
    setTimeout(function () { if (webReq && webReq.id === id) { webReq = null; live(''); if (N.busy) N.busy(0); reply(PW.errorLine({ error: 'timeout' }, c)); } }, WEB_GIVEUP);
  }
  function onWeb(d) {
    if (!webReq || !d || d.id !== webReq.id) return;
    var w = webReq, res = d.result || {}; webReq = null; live('');
    if (res.error || res.empty) { if (N.busy) N.busy(0); reply(PW.errorLine(res, w.c)); return; }
    var a = PW.answer(res, w.c);
    if (!a) { if (N.busy) N.busy(0); reply(PW.errorLine({ empty: true }, w.c)); return; }
    // on-device AI writes the answer from the results when it's ready (weather and headlines are already short and exact)
    if (w.c.kind === 'web' && !res.answer && modelReady() && A && N.llmGenerate) {
      var sys = A.systemPrompt(new Date(), N.device ? N.device() : '') + '\nYou are answering out loud while the user is in another app: 1-2 short sentences, no lists, no links, no [[tags]]. If the results don\'t answer it, say so briefly.';
      var msgs = [{ role: 'system', content: sys }, { role: 'user', content: 'Web search results for "' + w.c.q + '" (fetched just now):\n' + A.webContext(res, 1500) + '\n\nUsing these results, answer briefly: ' + w.user }];
      if (cur) N.llmStop();
      cur = { id: 'mweb' + (++reqN) + '_' + Date.now(), user: w.user, text: '', web: { a: a, c: w.c } };
      if (N.busy) N.busy(LLM_GIVEUP + 2000); live('Thinking…');
      var me = cur; setTimeout(function () { if (cur === me) { cur = null; N.llmStop(); deliverWeb(a, w.c); } }, LLM_GIVEUP);
      N.llmGenerate(cur.id, JSON.stringify(msgs), 120, 0.4); return;
    }
    deliverWeb(a, w.c);
  }
  function onWebLlm(d) {
    if (d.type === 'loading') { live('Waking up the AI…'); return; }
    if (d.type === 'token') { cur.text += d.text; return; }
    if (d.type !== 'done' && d.type !== 'error') return;
    var c = cur; cur = null; live('');
    var txt = d.type === 'done' ? A.parseTools(d.text || c.text).clean : '';
    var a = c.web.a;
    if (txt && txt.length > 8) { var spoken = A.shortSpeech(A.forSpeech(txt)).replace(/ The rest is on screen\.$/, ''); a = { say: PW.speakable(spoken), show: txt + '\n— from ' + (a.source || 'the web') + ' results (summarized on this phone)\nSay “tell me more” or “open that”.', more: [a.say].concat(a.more || []), url: a.url, open: a.open, source: a.source, ai: true }; }
    deliverWeb(a, c.web.c);
  }
  function deliverWeb(a, c) {
    lastWeb = { a: a, c: c, at: Date.now(), i: 0 };
    if (N.busy) N.busy(0);
    if (SJ) try { SJ.note(c.user || c.q, 'web', 'bubble'); } catch (e) {}
    $('replyHd').textContent = 'Web answer'; $('replyText').textContent = a.show;
    if (N.webSay) N.webSay(a.say, a.show, a.url || ''); else N.speak(a.say);
    if (convo.on) convoListen(); else if (HL && lastSrc === 'voice' && N.listenFor) N.listenFor(6000);   // a short window for "tell me more" / "open that" without the wake phrase
  }
  function webFollow(text) {
    if (!lastWeb || Date.now() - lastWeb.at > 5 * 60000 || lastCmdAt > lastWeb.at || !PW) return false;
    var a = lastWeb.a;
    if (PW.isMore(text)) {
      var next = (a.more || [])[lastWeb.i];
      lastWeb.at = Date.now();
      if (!next) { reply('That\'s all I found. Say “open that” to see the results.'); return true; }
      lastWeb.i++;
      $('replyHd').textContent = 'More'; $('replyText').textContent = next;
      if (N.webSay) N.webSay(PW.speakable(next), next, a.url || ''); else N.speak(next);
      if (HL && lastSrc === 'voice' && N.listenFor && lastWeb.i < (a.more || []).length) N.listenFor(6000);
      return true;
    }
    if (PW.isOpen(text)) {
      var u = a.open || a.url; lastWeb.at = 0;
      if (!u || !N.openUrl) { reply('I don\'t have a page to open for that.'); return true; }
      if (N.canOpen && !N.canOpen()) { reply('Android won\'t let me open the browser from the background. Tap “Open results” in my notification.'); if (N.captionUrl) setTimeout(function () { N.captionUrl('Tap to open the results for “' + (lastWeb ? lastWeb.c.q : '') + '”.', u); }, 400); return true; }
      var lk = N.isLocked && N.isLocked();
      reply(lk ? 'Opening it. Unlock your phone to see it.' : 'Opening it.', !!lk);
      setTimeout(function () { if (!N.openUrl(u)) reply('I couldn\'t open a browser.'); }, lk ? 900 : 250);
      return true;
    }
    var wf = PW.weatherFollow(text, lastWeb.c);
    if (wf) { wf.user = text; webAskC(text, wf); return true; }
    return false;
  }
  function webAskC(text, c) {   // same as webAsk with a ready classification
    var net = N.netState ? N.netState() : 'ok';
    if (net === 'offline') { reply(PW.errorLine({ error: 'offline' }, c)); return; }
    var id = 'w' + (++reqN) + '_' + Date.now(); webReq = { id: id, c: c, user: text, t0: Date.now() };
    if (N.busy) N.busy(WEB_GIVEUP + 1500);
    reply(PW.lookingLine(c)); N.webLookup(id, c.q, c.kind, WEB_BUDGET);
    setTimeout(function () { if (webReq && webReq.id === id) { webReq = null; if (N.busy) N.busy(0); reply(PW.errorLine({ error: 'timeout' }, c)); } }, WEB_GIVEUP);
  }

  // ---------- 2.0: notes, calls and texts without the full app ----------
  function notes() { return J(localStorage.getItem('pp_notes')) || []; }
  function addNote(t) { t = String(t || '').trim(); if (!t) { reply('Okay, no note.'); return; } t = t.charAt(0).toUpperCase() + t.slice(1); var ns = notes(); ns.push({ text: t, t: Date.now() }); localStorage.setItem('pp_notes', JSON.stringify(ns)); reply('Noted: ' + t); }
  function askNext(q, o) { pend = o; if (o && !o.at) o.at = Date.now(); reply(q); if (lastSrc === 'voice') MINI.listen(); }
  function callOrText(r, text) {
    if (!N.contacts) { full(text); return; }
    if (N.isLocked && N.isLocked()) { reply('Unlock your phone first, then ask me again.'); return; }
    var opts = J(localStorage.getItem('pp_opts')) || {}, g = J(N.grants ? N.grants() : '{}') || {};
    var sms = function (ct, m) { m = String(m || '').trim(); if (!m) { reply('Okay, I didn\'t send anything.'); return; } m = m.charAt(0).toUpperCase() + m.slice(1);
      askNext('Send to ' + ct.name + ': “' + m + '”?', { yes: function () { var res = N.sms(ct.number, m, !!(opts.directSms && g.sms)); if (Dg && res !== 'failed') Dg.person('text', ct.name, m); if (Lr && res !== 'failed') Lr.useContact(ct.name);
        reply(res === 'sent' ? 'Sent to ' + ct.name + '.' : res === 'compose' ? 'Your text to ' + ct.name + ' is ready in Messages. Tap send.' : 'Sorry, I could not open Messages.'); }, no: function () { reply('Okay, I didn\'t send it.'); } }); };
    var dial = function (num, who) { askNext('Call ' + who + '?', { yes: function () { var res = N.call(num); if (Dg && res !== 'failed') Dg.person('call', who); if (Lr && res !== 'failed' && who !== num) Lr.useContact(who);
        reply(res === 'calling' ? 'Calling ' + who + '.' : res === 'dialer' ? 'I opened the dialer for ' + who + '. Tap call.' : 'Sorry, I could not start the call.', res !== 'calling'); }, no: function () { reply('Okay, call cancelled.'); } }); };
    if (r.intent === 'call' && r.number) { dial(r.number, r.number.split('').join(' ')); return; }
    var cs = J(N.contacts()); if (!cs) { offerTab('setup', 'I need access to your contacts to find who to ' + (r.intent === 'call' ? 'call.' : 'text.')); return; }
    var who = r.contact, msg = r.message;
    if (r.intent === 'text' && !who) { var sp = P.splitContactMessage(r.rest, cs); who = sp.contact; msg = sp.message; }
    if (!who) { askNext(r.intent === 'call' ? 'Who should I call?' : 'Who should I text?', { answer: function (t) { var r2 = {}; for (var k in r) r2[k] = r[k]; r2.contact = t; callOrText(r2, text); } }); return; }
    var m = P.matchContact(who, cs, r.kind || ''); if (Lr && Lr.rankContacts) m = Lr.rankContacts(who, m);
    if (!m.length) { reply('I couldn\'t find ' + who + ' in your contacts.'); return; }
    var ct = m[0];
    if (r.intent === 'call') { dial(ct.number, ct.name + (ct.type ? ', ' + ct.type : '')); return; }
    if (!msg) { askNext('What should the message to ' + ct.name + ' say?', { answer: function (t) { sms(ct, t); } }); return; }
    sms(ct, msg);
  }

  function setListening(on) { listening = on; $('mic').classList.toggle('on', on); }
  var MINI = root.MINI = {
    listen: function () { if (HL) { N.listen(); return; } setListening(true); live('Listening…'); N.listen(); },   // 2.11: the service opens its own follow-up window (no 'heard' event comes back here)
    exec: exec, chat: chat, newConversation: newConversation,
    convoState: function () { return JSON.stringify({ on: convo.on, turns: convo.turns, name: T ? T.name() : '', game: T && T.game() ? T.game().k : null, performed: perfN, memory: T ? T.memory() : null }); },
    webState: function () { return JSON.stringify({ pending: !!webReq, last: lastWeb ? { kind: lastWeb.c.kind, q: lastWeb.c.q, say: lastWeb.a.say, url: lastWeb.a.url, open: lastWeb.a.open, more: (lastWeb.a.more || []).length, i: lastWeb.i } : null }); },
    /** 2.0: from the service (Answer in background). ask: the wake gate wasn't sure it was meant for me. */
    bg: function (text, o) { o = o || {}; lastSrc = 'voice';
      if (o.ask && !pend && !convo.on) { askNext('Did you mean “' + text + '”?', { yes: function () { exec(text); }, no: function () { reply('Okay.'); } }); return; }
      exec(text); },
    mailAuto: function () { return !!(ML && N.mailConfig && ML.auto(mlEnv())); },   // 2.6 the daily check (quiet)
    on: function (ev, d) {
      if (root.PPMind && /^(?:cloudDelta|llm|ability|mindWeb)$/.test(ev) && root.PPMind.route(ev, d)) return;   // 2.12 requests made by assets/mind.js
      if (ev === 'llm') { if (!mlLlm(d) && !crLlm(d)) onLlm(d); }
      else if (ev === 'ability') { if (AB) AB.onEvent(d, abEnv(), HL); }
      else if (ev === 'mail') { if (ML) { var mine = ML.onEvent(d, mlEnv()); if (mine && N.busy) N.busy(0); } }
      else if (ev === 'listen_end') { if (convo.on && !webReq && !cur && !pend) endConvo('timeout'); }
      else if (ev === 'web') onWeb(d);
      else if (ev === 'cloud') { if (root.PPBrain) root.PPBrain.onCloud(d); }
      else if (ev === 'music' || ev === 'screen' || ev === 'agent' || ev === 'watch') { if (root.PPApps) root.PPApps.onEvent(ev, d); }
      else if (ev === 'torch') { st.torch = d; paint(); }
      else if (ev === 'partial') live('“' + d + '”');
      else if (ev === 'heard') { setListening(false); if (d) { lastSrc = 'voice'; exec(d); } else { live('I didn\'t catch that.'); if (convo.on && !HL) endConvo('timeout'); } }
      else if (ev === 'listen') {
        if (d.state === 'ready') live('Listening…'); else if (d.state === 'thinking') live('…');
        else if (d.state === 'error') { setListening(false); if (convo.on && !HL) endConvo('timeout'); live(d.error === 7 ? 'I didn\'t catch that.' : d.error === 'no_speech' ? 'No speech service on this phone.' : 'Mic problem (' + d.error + ').'); }
      }
    }
  };
  function send() { var t = $('txt').value; $('txt').value = ''; $('txt').blur(); lastSrc = 'typed'; exec(t); }
  $('send').onclick = send;
  $('txt').addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
  $('mic').onclick = function () { if (listening) { N.stopListening(); setListening(false); live(''); } else MINI.listen(); };
  $('bClose').onclick = function () { N.close(); };
  $('bFull').onclick = function () { N.openFull(''); };
  if ($('bSet')) $('bSet').onclick = function () { if (!(N.openSettings && N.openSettings())) N.openFull('settings'); };   // 2.2: all options over the current app
  $('navDot').onclick = function () { if (st.nav !== 'ok') N.navFix(); };
  $('tTorch').onclick = function () { run1(st.torch ? 'flashlight off' : 'flashlight on'); };
  $('tDnd').onclick = function () { run1(st.dnd ? 'do not disturb off' : 'do not disturb on'); };
  $('tAuto').onclick = function () { run1(st.autopilot ? 'autopilot off' : 'autopilot on'); };
  $('tFree').onclick = function () { run1(st.handsFree ? 'stop listening' : 'stay listening'); };
  $('vDown').onclick = function () { N.adjVol('media', -1); state(); };
  $('vUp').onclick = function () { N.adjVol('media', 1); state(); };
  $('vol').onchange = function () { var r = N.setVol('media', +this.value); if (r === 'needs_dnd') needDnd(); state(); };
  state();
  N.setPanelHeight(Math.ceil(document.getElementById('card').getBoundingClientRect().height + 2));
})(this);
