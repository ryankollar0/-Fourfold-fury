/* 2.11: the "Conversation & memory" and "cloud AI" cards in the Assistant tab. Memory lives in pp_talk_mem and options in pp_opts
   (both sealed with Tink by vaultls.js); the cloud key is sealed natively (CloudAI.java / AppVault). */
(function () {
  'use strict';
  var N = window.PilotNative, $ = function (id) { return document.getElementById(id); };
  if (!$('talkCard')) return;
  function J(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function opts() { return J(localStorage.getItem('pp_opts'), {}) || {}; }
  function setOpt(k, v) { var o = opts(); o[k] = v; localStorage.setItem('pp_opts', JSON.stringify(o)); localStorage.setItem('pp_opts_rev', String(Date.now())); }
  var B = window.PPBrain ? PPBrain.create(localStorage) : null;
  function you(f) { return String(f).replace(/\bI am\b/gi, 'you are').replace(/\bI'm\b/gi, 'you\'re').replace(/\bmy\b/gi, 'your').replace(/\bme\b/gi, 'you').replace(/\bI\b/gi, 'you'); }
  function renderMem() {
    if (!B) return; var m = B.memory.list(), h = [];
    if (m.name) h.push('<div class="memRow"><span>Your name is <b>' + esc(m.name) + '</b></span> <button class="btn ghost tiny" data-forget="name" aria-label="Forget your name">Forget</button></div>');
    m.facts.slice().reverse().forEach(function (x) { h.push('<div class="memRow"><span>' + esc(you(x.f)) + '</span> <button class="btn ghost tiny" data-forget="' + x.i + '" aria-label="Forget: ' + esc(you(x.f)) + '">Forget</button></div>'); });
    $('memList').innerHTML = h.length ? h.join('') : '<p class="empty">Nothing remembered yet. Tell me something like “my favorite color is blue” and I\'ll offer to keep it.</p>';
    $('talkState').textContent = (m.facts.length + (m.name ? 1 : 0)) + ' remembered';
    Array.prototype.forEach.call($('memList').querySelectorAll('[data-forget]'), function (b) { b.onclick = function () { var k = b.getAttribute('data-forget'); B.memory.forget(k === 'name' ? 'name' : +k); renderMem(); }; });
  }
  var o0 = opts();
  $('optConvoAuto').checked = o0.convoAuto !== false; $('optConvoAuto').onchange = function () { setOpt('convoAuto', this.checked); };
  $('optTalkMem').checked = o0.talkMemory !== false; $('optTalkMem').onchange = function () { setOpt('talkMemory', this.checked); };
  $('memClear').onclick = function () { if (!B) return; if (!confirm('Forget everything you told me?')) return; B.memory.clear(); renderMem(); };
  // ---- cloud AI
  var testId = null;
  function cstate() { return N && N.cloudState ? J(N.cloudState(), {}) : {}; }
  function renderCloud(msg) {
    var c = cstate(); if (!N || !N.cloudState) { $('cloudCard').classList.add('hidden'); return; }
    $('cloudOn').checked = !!c.on; $('cloudBase').value = c.base || ''; $('cloudModel').value = c.model || '';
    // 2.12 presets and switches
    var sel = $('cloudProv');
    if (sel && c.presets && sel.options.length !== c.presets.length) sel.innerHTML = c.presets.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.label) + '</option>'; }).join('');
    if (sel) sel.value = c.provider || 'custom';
    var pr = (c.presets || []).filter(function (p) { return p.id === c.provider; })[0];
    if ($('cloudKeyAt')) $('cloudKeyAt').textContent = pr && pr.keyAt ? 'Get a key at ' + pr.keyAt + '. Usage is billed by that service to you.' : 'Any server that speaks the OpenAI chat-completions API works.';
    if ($('cloudVModel')) $('cloudVModel').value = c.visionModel || '';
    if ($('cloudStream')) $('cloudStream').checked = c.stream !== false;
    if ($('cloudTools')) $('cloudTools').checked = c.tools !== false;
    if ($('cloudGround')) $('cloudGround').checked = !!c.ground;
    $('cloudKey').placeholder = c.hasKey ? 'Key saved (' + (c.keyHint || '…') + '). Paste a new one to replace it.' : 'API key (sk-…)';
    $('cloudStateTx').textContent = c.usable ? 'on' : c.hasKey ? 'off (key saved)' : 'off';
    if ($('cloudAdv') && (c.provider === 'custom' || !c.base || !c.model)) $('cloudAdv').open = true;   // 2.13: custom servers need the address + model
    if (msg != null) $('cloudMsg').textContent = msg;
  }
  // 2.13: a key pasted for the wrong service is the most common setup mistake: spot it from the prefix
  var KEYHINT = [[/^sk-ant-/, 'anthropic', 'Anthropic Claude'], [/^xai-/, 'xai', 'xAI Grok'], [/^AIza/, 'gemini', 'Google Gemini'], [/^sk-or-/, 'openrouter', 'OpenRouter'], [/^sk-(?:proj-)?[A-Za-z0-9_-]{20,}/, 'openai', 'OpenAI']];
  function keyMismatch(k, prov) {
    if (!k || prov === 'custom') return null;
    for (var i = 0; i < KEYHINT.length; i++) if (KEYHINT[i][0].test(k)) return KEYHINT[i][1] === prov ? null : KEYHINT[i][2];
    return null;
  }
  function friendly(d) {
    var e = d && d.error, prov = $('cloudProv') ? $('cloudProv').options[$('cloudProv').selectedIndex].text : 'the service';
    if (e === 'auth') return 'The service refused this key. Check you copied all of it and that it is a ' + prov + ' key.';
    if (e === 'quota') return prov + ' says the key is over its quota or rate limit. Check your plan or billing there.';
    if (e === 'offline') return 'I couldn\'t reach ' + prov + '. Check your internet connection, then tap Test again.';
    if (e === 'http404') return 'The service doesn\'t know that model. Open Advanced and check the model name.';
    return (d && (d.msg || d.error)) || 'unknown error';
  }
  function save(extra) {
    var k = $('cloudKey').value.trim(), cfg = { on: $('cloudOn').checked, base: $('cloudBase').value.trim(), model: $('cloudModel').value.trim() };
    if ($('cloudVModel')) { cfg.visionModel = $('cloudVModel').value.trim(); cfg.stream = $('cloudStream').checked; cfg.tools = $('cloudTools').checked; cfg.ground = $('cloudGround').checked; }
    if (k) cfg.key = k; for (var x in extra || {}) cfg[x] = extra[x];
    if (cfg.on && !k && !cstate().hasKey) { cfg.on = false; renderCloud('Paste your API key first.'); }
    N.cloudConfig(JSON.stringify(cfg)); $('cloudKey').value = ''; return cstate();
  }
  if (N && N.cloudConfig) {
    $('cloudSave').onclick = function () { var wrong = keyMismatch($('cloudKey').value.trim(), $('cloudProv') ? $('cloudProv').value : ''); var c = save(); if (wrong) { renderCloud('Saved, but that looks like a ' + wrong + ' key. Pick ' + wrong + ' under Service if it is.'); return; } renderCloud(c.usable ? 'Saved. I\'ll use your cloud AI and fall back to on-device when it\'s offline.' : c.hasKey ? 'Saved. Turn the switch on to use it.' : 'Saved.'); };
    $('cloudOn').onchange = function () { var c = save(); renderCloud(c.usable ? 'Cloud AI on.' : c.hasKey ? 'Cloud AI off. The on-device brain answers.' : 'Paste your API key first.'); };
    if ($('cloudProv')) $('cloudProv').onchange = function () { var c = J(N.cloudConfig(JSON.stringify({ provider: this.value })), {}); renderCloud(c.hasKey ? 'Switched to ' + this.options[this.selectedIndex].text + ' (its saved key is used).' : 'Switched to ' + this.options[this.selectedIndex].text + '. Paste its API key and Save.'); };
    ['cloudStream', 'cloudTools', 'cloudGround'].forEach(function (id) { if ($(id)) $(id).onchange = function () { save(); renderCloud('Saved.'); }; });
    $('cloudClear').onclick = function () { N.cloudConfig(JSON.stringify({ clearKey: true })); renderCloud('Key removed. Back to the on-device brain.'); };
    $('cloudTest').onclick = function () {
      var c = save(); if (!c.usable) { renderCloud(c.hasKey ? 'Turn the switch on, then test.' : 'Paste your API key and turn the switch on first.'); return; }
      testId = 'uitest_' + Date.now(); renderCloud('Testing…');
      N.cloudAsk(testId, JSON.stringify([{ role: 'system', content: 'Reply with a short friendly hello.' }, { role: 'user', content: 'Say hello in five words.' }]), 40);
    };
  }
  window.PPBrainUI = {
    render: function () { renderMem(); renderCloud(); },
    onCloud: function (d) { if (!d || d.id !== testId) return false; testId = null; renderCloud(d.ok ? 'It works! The AI said: “' + String(d.text || '').slice(0, 120) + '”' : 'Didn\'t work: ' + friendly(d)); return true; }
  };
  renderMem(); renderCloud();
  document.addEventListener('click', function (e) { var t = e.target && e.target.closest && e.target.closest('[data-tab="assistant"]'); if (t) setTimeout(renderMem, 50); });
})();
