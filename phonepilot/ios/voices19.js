/* 1.9: custom voices (named voice = base voice + pitch + speed + effect + intensity) and offline neural voices (sherpa-onnx + Piper).
   Pure helpers are unit-tested in test/v19.test.js; the UI cards live on the Voice tab under "Voice & face". Everything is stored
   natively so the bubble, the talking face, background replies and the lock screen speak with the same voice. */
(function (root) {
  'use strict';
  var BASE_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-';
  // Curated Piper voices with clear open licences (from each voice's MODEL_CARD). int8 packages, ~21 MB each incl. pronunciation data.
  var CATALOG = [
    { id: 'pp-en_us-kristin-medium', pkg: 'en_US-kristin-medium', name: 'Kristin', lang: 'en_US', langName: 'English (US)', gender: 'F', quality: 'medium', license: 'Public domain', bytes: 20882061 },
    { id: 'pp-en_us-ljspeech-medium', pkg: 'en_US-ljspeech-medium', name: 'Linda', lang: 'en_US', langName: 'English (US)', gender: 'F', quality: 'medium', license: 'Public domain', bytes: 21090429 },
    { id: 'pp-en_us-john-medium', pkg: 'en_US-john-medium', name: 'John', lang: 'en_US', langName: 'English (US)', gender: 'M', quality: 'medium', license: 'Public domain', bytes: 20800096 },
    { id: 'pp-en_us-joe-medium', pkg: 'en_US-joe-medium', name: 'Joe', lang: 'en_US', langName: 'English (US)', gender: 'M', quality: 'medium', license: 'CC0', bytes: 21230019 },
    { id: 'pp-en_us-norman-medium', pkg: 'en_US-norman-medium', name: 'Norman', lang: 'en_US', langName: 'English (US)', gender: 'M', quality: 'medium', license: 'Public domain', bytes: 20987233 },
    { id: 'pp-en_us-bryce-medium', pkg: 'en_US-bryce-medium', name: 'Bryce', lang: 'en_US', langName: 'English (US)', gender: 'M', quality: 'medium', license: 'Public domain', bytes: 20910568 },
    { id: 'pp-en_us-sam-medium', pkg: 'en_US-sam-medium', name: 'Sam', lang: 'en_US', langName: 'English (US)', gender: 'M', quality: 'medium', license: 'Apache-2.0', bytes: 20874946 },
    { id: 'pp-en_gb-cori-medium', pkg: 'en_GB-cori-medium', name: 'Cori', lang: 'en_GB', langName: 'English (UK)', gender: 'F', quality: 'medium', license: 'CC BY 4.0', bytes: 20768736 },
    { id: 'pp-en_gb-alba-medium', pkg: 'en_GB-alba-medium', name: 'Alba', lang: 'en_GB', langName: 'English (UK)', gender: 'F', quality: 'medium', license: 'CC BY 4.0', bytes: 21104326 },
    { id: 'pp-en_gb-southern_english_female-low', pkg: 'en_GB-southern_english_female-low', name: 'Southern English', lang: 'en_GB', langName: 'English (UK)', gender: 'F', quality: 'low', license: 'CC BY-SA 4.0', bytes: 21207615 },
    { id: 'pp-en_gb-northern_english_male-medium', pkg: 'en_GB-northern_english_male-medium', name: 'Northern English', lang: 'en_GB', langName: 'English (UK)', gender: 'M', quality: 'medium', license: 'CC BY-SA 4.0', bytes: 21100291 },
    { id: 'pp-de_de-thorsten-medium', pkg: 'de_DE-thorsten-medium', name: 'Thorsten', lang: 'de_DE', langName: 'German', gender: 'M', quality: 'medium', license: 'CC0', bytes: 20949833 },
    { id: 'pp-fr_fr-siwis-medium', pkg: 'fr_FR-siwis-medium', name: 'Siwis', lang: 'fr_FR', langName: 'French', gender: 'F', quality: 'medium', license: 'CC BY 4.0', bytes: 20914888 },
    { id: 'pp-es_es-davefx-medium', pkg: 'es_ES-davefx-medium', name: 'Davefx', lang: 'es_ES', langName: 'Spanish (Spain)', gender: 'M', quality: 'medium', license: 'CC0', bytes: 21171632 },
    { id: 'pp-es_mx-claude-high', pkg: 'es_MX-claude-high', name: 'Claude', lang: 'es_MX', langName: 'Spanish (Mexico)', gender: 'M', quality: 'high', license: 'Apache-2.0', bytes: 21216685 },
    { id: 'pp-it_it-paola-medium', pkg: 'it_IT-paola-medium', name: 'Paola', lang: 'it_IT', langName: 'Italian', gender: 'F', quality: 'medium', license: 'CC0', bytes: 21143212 },
    { id: 'pp-pt_br-faber-medium', pkg: 'pt_BR-faber-medium', name: 'Faber', lang: 'pt_BR', langName: 'Portuguese (Brazil)', gender: 'M', quality: 'medium', license: 'CC0', bytes: 21336772 },
    { id: 'pp-pl_pl-gosia-medium', pkg: 'pl_PL-gosia-medium', name: 'Gosia', lang: 'pl_PL', langName: 'Polish', gender: 'F', quality: 'medium', license: 'CC0', bytes: 21109262 }
  ];
  var EFFECTS = [
    { id: 'none', name: 'None', desc: 'Plain voice' }, { id: 'robot', name: 'Robot', desc: 'Metallic ring' }, { id: 'retro', name: 'Retro', desc: '8-bit chip' },
    { id: 'soft', name: 'Whisper', desc: 'Soft and breathy' }, { id: 'echo', name: 'Echo', desc: 'Repeats' }, { id: 'radio', name: 'Radio', desc: 'Walkie-talkie' },
    { id: 'alien', name: 'Alien', desc: 'Sci-fi wobble' }, { id: 'cave', name: 'Cave', desc: 'Big room reverb' }
  ];
  var STARTERS = [
    { name: 'Captain Robo', pitch: 0.8, rate: 0.95, effect: 'robot', intensity: 0.85 },
    { name: 'Radio Host', pitch: 0.95, rate: 1.1, effect: 'radio', intensity: 0.7 },
    { name: 'Cave Echo', pitch: 0.9, rate: 0.9, effect: 'cave', intensity: 0.6 },
    { name: 'Little Alien', pitch: 1.35, rate: 1.05, effect: 'alien', intensity: 0.75 }
  ];
  function effect(id) { for (var i = 0; i < EFFECTS.length; i++) if (EFFECTS[i].id === id) return EFFECTS[i]; return EFFECTS[0]; }
  function catalogItem(id) { for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === id) return CATALOG[i]; return null; }
  function urlFor(item) { return BASE_URL + item.pkg + '-int8.tar.bz2'; }
  function spec(item) { return { id: item.id, url: urlFor(item), name: item.name + ' (' + item.langName.replace(/ \((.*)\)$/, ', $1') + ')', lang: item.lang, license: item.license, gender: item.gender, bytes: item.bytes }; }
  function fmtMB(b) { b = +b || 0; return b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + ' MB'; }
  function langs() { var seen = {}, out = []; CATALOG.forEach(function (c) { var f = c.lang.split('_')[0]; if (!seen[f]) { seen[f] = 1; out.push({ lang: f, name: c.langName.replace(/ \(.*/, '') }); } }); return out; }   // by family: English = US + UK
  /** Catalog for a language family ("en" matches en_US + en_GB), or all. */
  function catalogFor(lang) { var f = String(lang || '').split(/[-_]/)[0].toLowerCase(); return CATALOG.filter(function (c) { return !f || f === 'all' || c.lang.toLowerCase().indexOf(f) === 0; }); }
  function progressText(d) { if (!d) return ''; var pct = d.total > 0 ? Math.min(100, Math.floor(d.done * 100 / d.total)) : 0; return (d.total > 0 ? pct + '% · ' + fmtMB(d.done) + ' of ' + fmtMB(d.total) : fmtMB(d.done)); }
  function pct(d) { return d && d.total > 0 ? Math.min(100, Math.floor(d.done * 100 / d.total)) : 0; }
  /** Name check like the native store: required, ≤40 chars, unique (case-insensitive). Returns '' or a message. */
  function nameProblem(name, list, exceptId) {
    var n = String(name || '').trim(); if (!n) return 'Give the voice a name.'; if (n.length > 40) return 'Keep the name under 40 letters.';
    for (var i = 0; i < (list || []).length; i++) if (String(list[i].name).toLowerCase() === n.toLowerCase() && list[i].id !== exceptId) return 'You already have a voice called "' + list[i].name + '".';
    return '';
  }
  /** One-line description: "Kristin (neural) · pitch 0.80 · speed 1.10 · Robot 85%". baseLabel(name) resolves voice names. */
  function describe(v, baseLabel) {
    var base = !v.voice ? 'Phone default' : (baseLabel ? baseLabel(v.voice) : v.voice), fx = effect(v.effect);
    return (v.source === 'clip' ? '🎬 from a clip' + (v.match ? ' (' + v.match.after + '% match' + (v.match.reached === false ? ', under 50%' : '') + ')' : '') + ' · ' : '') + base + ' · pitch ' + Number(v.pitch || 1).toFixed(2) + ' · speed ' + Number(v.rate || 1).toFixed(2) + (v.formant && v.formant !== 1 ? ' · size ' + Number(v.formant).toFixed(2) : '') + (fx.id !== 'none' ? ' · ' + fx.name + ' ' + Math.round((v.intensity == null ? 1 : v.intensity) * 100) + '%' : '');
  }
  function neuralLabel(m) { return (m.name || m.id) + ' · neural'; }

  var api = { CATALOG: CATALOG, EFFECTS: EFFECTS, STARTERS: STARTERS, effect: effect, catalogItem: catalogItem, urlFor: urlFor, spec: spec, fmtMB: fmtMB, langs: langs, catalogFor: catalogFor, progressText: progressText, pct: pct, nameProblem: nameProblem, describe: describe, neuralLabel: neuralLabel };
  if (typeof module !== 'undefined') { module.exports = api; return; }
  root.PPVoices = api;

  // ================= UI (app only) =================
  var N = window.PilotNative || {}, $ = function (q) { return document.querySelector(q); };
  function J(x) { try { return JSON.parse(x); } catch (e) { return null; } }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(t) { if (window.PP && PP.toast) PP.toast(t); }
  var list = [], neural = { installed: [] }, dl = {}, editing = null, delArm = '', moreOpen = '', langSel = '';
  var SAMPLE = 'Hi, I\'m Wonder Assistant. This is my custom voice.';

  function loadList() { list = N.cvList ? (J(N.cvList()) || []) : []; if (window.PilotParser && PilotParser.setCustomVoices) PilotParser.setCustomVoices(list.map(function (v) { return v.name; })); return list; }
  function loadNeural() { neural = N.neuralState ? (J(N.neuralState()) || { installed: [] }) : { installed: [] }; return neural; }
  function settings() { return N.voiceGet ? (J(N.voiceGet()) || {}) : {}; }
  function baseLabel(name) {
    if (!name) return 'Phone default';
    if (/^neural:/.test(name)) { var id = name.slice(7), m = (neural.installed || []).filter(function (x) { return x.id === id; })[0]; return m ? m.name + ' (neural)' : 'missing neural voice'; }
    var g = window.PPVoiceUI && PPVoiceUI.groups ? PPVoiceUI.groups() : [], f = [];
    g.forEach(function (gr) { gr.voices.forEach(function (v) { f.push(v); }); });
    var v = f.filter(function (x) { return x.name === name; })[0]; return v ? v.label + ' (' + v.locale + ')' : 'phone voice';
  }
  function preview(v, text) { var o = { voice: v.voice || '', pitch: v.pitch, rate: v.rate, effect: v.effect, intensity: v.intensity == null ? 1 : v.intensity, preset: 'custom' }; if (v.formant != null) { o.formant = v.formant; o.tilt = v.tilt || 0; o.breath = v.breath || 0; } if (N.voicePreview) N.voicePreview(text || SAMPLE, JSON.stringify(o)); }
  function refreshAll() { loadList(); renderList(); if (window.PPVoiceUI) PPVoiceUI.render(); }

  // ---------- My voices ----------
  function renderList() {
    var box = $('#cvList'); if (!box) return;
    var s = settings(), active = s.preset === 'cv' ? s.cv : '';
    $('#cvCount') && ($('#cvCount').textContent = list.length ? list.length + ' saved' : '');
    if (!list.length) {
      box.innerHTML = '<p class="muted small">No custom voices yet. Tap <b>+ New voice</b>, or start from an idea:</p><div class="vchips" id="cvStarters">' +
        STARTERS.map(function (t, i) { return '<button class="vchip" data-starter="' + i + '"><b>' + esc(t.name) + '</b><small>' + esc(effect(t.effect).name) + ' · pitch ' + t.pitch.toFixed(2) + '</small></button>'; }).join('') + '</div>';
      return;
    }
    box.innerHTML = list.map(function (v) {
      var on = v.id === active, missing = /^neural:/.test(v.voice) && baseLabel(v.voice) === 'missing neural voice';
      return '<div class="cvrow' + (on ? ' on' : '') + '" data-id="' + esc(v.id) + '"><div class="cvmain"><b>' + esc(v.name) + (on ? ' <span class="cvtag">In use</span>' : '') + '</b><small>' + esc(describe(v, baseLabel)) + (missing ? ' · <span class="warn">base voice missing, using phone default</span>' : '') + (v.missingBase ? ' · <span class="warn">its original voice isn\'t on this phone</span>' : '') + '</small></div>' +
        '<div class="cvbtns"><button class="btn sm ghost" data-cvprev="' + esc(v.id) + '" aria-label="Preview ' + esc(v.name) + '">▶</button>' +
        (on ? '<button class="btn sm" disabled aria-label="' + esc(v.name) + ' is in use">✓</button>' : '<button class="btn sm" data-cvuse="' + esc(v.id) + '" aria-label="Use ' + esc(v.name) + ' everywhere">Use</button>') +
        '<button class="btn sm ghost" data-cvedit="' + esc(v.id) + '" aria-label="Edit ' + esc(v.name) + '">Edit</button><button class="btn sm ghost" data-cvmore="' + esc(v.id) + '" aria-label="More for ' + esc(v.name) + '" aria-expanded="' + (moreOpen === v.id) + '">⋯</button></div>' +
        (moreOpen === v.id ? '<div class="cvmore"><button class="btn sm ghost" data-cvrename="' + esc(v.id) + '">Rename</button>' + (v.clip ? '<button class="btn sm ghost" data-clipplay="' + esc(v.id) + '">▶ Clip</button><button class="btn sm ghost" data-clipgreet="' + esc(v.id) + '" aria-pressed="' + !!v.greeting + '">' + (v.greeting ? '✓ Greets with clip' : 'Greet with clip') + '</button>' : '') + '<button class="btn sm ghost" data-cvdup="' + esc(v.id) + '">Duplicate</button><button class="btn sm ghost" data-cvexp="' + esc(v.id) + '">Export</button><button class="btn sm ghost" data-cvshare="' + esc(v.id) + '">Share</button><button class="btn sm ' + (delArm === v.id ? 'danger' : 'ghost') + '" data-cvdel="' + esc(v.id) + '">' + (delArm === v.id ? 'Tap again to delete' : 'Delete') + '</button></div>' : '') +
        '</div>';
    }).join('');
  }
  function baseOptions(sel) {
    var g = window.PPVoiceUI && PPVoiceUI.groups ? PPVoiceUI.groups() : [], h = '<option value="">Phone default voice</option>';
    var ni = (neural.installed || []);
    if (ni.length) h += '<optgroup label="Neural voices (offline)">' + ni.map(function (m) { var v = 'neural:' + m.id; return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</optgroup>';
    g.forEach(function (gr) { h += '<optgroup label="' + esc(gr.name) + '">' + gr.voices.map(function (v) { return '<option value="' + esc(v.name) + '"' + (v.name === sel ? ' selected' : '') + '>' + esc(v.label) + '</option>'; }).join('') + '</optgroup>'; });
    if (sel && h.indexOf('value="' + esc(sel) + '"') < 0) h += '<option value="' + esc(sel) + '" selected>(missing) ' + esc(sel) + '</option>';
    return h;
  }
  function openEditor(v, focusName) {
    loadNeural();
    editing = Object.assign({ id: '', name: '', voice: '', pitch: 1, rate: 1, effect: 'none', intensity: 0.8 }, v || {});
    var ed = $('#cvEditor'); if (!ed) return;
    ed.classList.remove('hidden');
    $('#cvEdTitle').textContent = editing.id ? 'Edit "' + editing.name + '"' : 'New voice';
    $('#cvName').value = editing.name; $('#cvBase').innerHTML = baseOptions(editing.voice);
    $('#cvPitch').value = editing.pitch; $('#cvRate').value = editing.rate; $('#cvInt').value = editing.intensity;
    $('#cvMsg').textContent = '';
    syncEditor();
    setTimeout(function () { ed.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (focusName) $('#cvName').focus(); }, 60);
  }
  function syncEditor() {
    if (!editing) return;
    $('#cvPitchV').textContent = Number(editing.pitch).toFixed(2); $('#cvRateV').textContent = Number(editing.rate).toFixed(2) + '×';
    $('#cvIntV').textContent = Math.round(editing.intensity * 100) + '%';
    $('#cvInt').disabled = editing.effect === 'none'; $('#cvIntRow').classList.toggle('dim', editing.effect === 'none');
    $('#cvFx').innerHTML = EFFECTS.map(function (f) { var on = f.id === editing.effect; return '<button class="vchip' + (on ? ' on' : '') + '" data-fx="' + f.id + '" aria-pressed="' + on + '"><b>' + esc(f.name) + '</b><small>' + esc(f.desc) + '</small></button>'; }).join('');
  }
  function readEditor() { editing.name = $('#cvName').value.trim(); editing.voice = $('#cvBase').value; editing.pitch = +$('#cvPitch').value; editing.rate = +$('#cvRate').value; editing.intensity = +$('#cvInt').value; return editing; }
  function closeEditor() { editing = null; var ed = $('#cvEditor'); if (ed) ed.classList.add('hidden'); }
  function saveEditor(andUse) {
    var v = readEditor(), prob = nameProblem(v.name, list, v.id);
    if (prob) { $('#cvMsg').textContent = prob; $('#cvName').focus(); return; }
    var r = N.cvSave ? J(N.cvSave(JSON.stringify(v))) : null;
    if (!r || !r.ok) { $('#cvMsg').textContent = (r && r.error) || 'Couldn\'t save.'; return; }
    if (andUse && N.cvUse) N.cvUse(r.voice.id);
    closeEditor(); refreshAll();
    toast(andUse ? 'Now using "' + r.voice.name + '" everywhere' : 'Saved "' + r.voice.name + '"');
    if (andUse) preview(r.voice, 'Okay, this is ' + r.voice.name + '.');
  }
  function useVoice(id, speak) {
    var v = list.filter(function (x) { return x.id === id; })[0]; if (!v || !N.cvUse) return false;
    N.cvUse(id); refreshAll(); if (speak !== false) preview(v, 'Okay, this is ' + v.name + '.'); return true;
  }

  // ---------- Neural voices ----------
  function renderNeural() {
    var mine = $('#nvMine'), cat = $('#nvCat'); if (!mine || !cat) return;
    loadNeural();
    var st = $('#nvState'); if (st) st.textContent = neural.available === false ? 'not supported on this phone' : (neural.installed || []).length ? (neural.installed.length + ' on phone') : '';
    if (neural.available === false) { mine.innerHTML = '<p class="muted small">' + esc(neural.error || 'The neural voice engine needs a 64-bit (arm64) phone.') + '</p>' + (neural.crashed ? '<button class="btn sm ghost" id="nvRetry">Try neural voices again</button>' : ''); cat.innerHTML = ''; return; }
    var s = settings(), have = {};
    (neural.installed || []).forEach(function (m) { have[m.id] = m; });
    mine.innerHTML = (neural.installed || []).length ? neural.installed.map(function (m) {
      var on = s.voice === 'neural:' + m.id && s.preset !== 'cv';
      return '<div class="cvrow' + (on ? ' on' : '') + '"><div class="cvmain"><b>' + esc(m.name) + (on ? ' <span class="cvtag">In use</span>' : '') + '</b><small>' + esc(m.lang || '') + (m.gender ? ' · ' + (m.gender === 'F' ? 'female' : 'male') : '') + ' · ' + fmtMB(m.bytes) + ' · ' + esc(m.license || '') + (m.source === 'import' ? ' · imported' : '') + '</small></div>' +
        '<div class="cvbtns"><button class="btn sm ghost" data-nvprev="' + esc(m.id) + '" aria-label="Preview ' + esc(m.name) + '">▶</button>' + (on ? '<button class="btn sm" disabled>✓</button>' : '<button class="btn sm" data-nvuse="' + esc(m.id) + '" aria-label="Use ' + esc(m.name) + '">Use</button>') +
        '<button class="btn sm ghost" data-nvnew="' + esc(m.id) + '" aria-label="Make a custom voice from ' + esc(m.name) + '">+ Custom</button><button class="btn sm ' + (delArm === 'n:' + m.id ? 'danger' : 'ghost') + '" data-nvdel="' + esc(m.id) + '">' + (delArm === 'n:' + m.id ? 'Tap again' : 'Delete') + '</button></div></div>';
    }).join('') : '<p class="muted small">None yet. Download one below (Wi-Fi recommended), or import a voice file.</p>';
    var sel = $('#nvLang'); if (sel && !sel.options.length) { sel.innerHTML = '<option value="all">All languages</option>' + langs().map(function (l) { return '<option value="' + l.lang + '">' + esc(l.name) + '</option>'; }).join(''); var sys = (navigator.language || 'en').split('-')[0]; langSel = langSel || (CATALOG.some(function (c) { return c.lang.indexOf(sys) === 0; }) ? sys : 'all'); sel.value = sel.querySelector('option[value^="' + langSel + '"]') ? sel.querySelector('option[value^="' + langSel + '"]').value : 'all'; }
    var items = catalogFor(sel ? (sel.value === 'all' ? 'all' : sel.value) : langSel);
    cat.innerHTML = items.map(function (c) {
      var d = dl[c.id], done = have[c.id];
      var right = done ? '<span class="muted small">On phone ✓</span>' : d && d.state === 'downloading' ? '<button class="btn sm ghost" data-nvcancel="' + c.id + '">Cancel</button>' : '<button class="btn sm" data-nvdl="' + c.id + '" aria-label="Download ' + esc(c.name) + ', ' + fmtMB(c.bytes) + '">Download</button>';
      return '<div class="cvrow"><div class="cvmain"><b>' + esc(c.name) + '</b><small>' + esc(c.langName) + ' · ' + (c.gender === 'F' ? 'female' : 'male') + ' · ' + c.quality + ' · ' + fmtMB(c.bytes) + ' · ' + esc(c.license) + '</small>' +
        (d && d.state === 'downloading' ? '<div class="pbar" role="progressbar" aria-valuenow="' + pct(d) + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pct(d) + '%"></i></div><small class="muted">' + esc(progressText(d)) + '</small>' : '') +
        (d && d.state === 'error' ? '<small class="warn">' + esc(d.error || 'Download failed') + '</small>' : '') + '</div><div class="cvbtns">' + right + '</div></div>';
    }).join('');
  }
  function useNeural(id) { var s = settings(); s.voice = 'neural:' + id; if (s.preset === 'cv') { s.preset = 'natural'; s.cv = ''; s.pitch = 1; s.rate = 1; s.effect = 'none'; s.intensity = 1; }  if (N.voiceSet) N.voiceSet(JSON.stringify(s)); if (window.PPVoiceUI) PPVoiceUI.render(); renderNeural(); renderList(); }
  function onNeural(d) {
    dl[d.id] = d;
    if (d.state === 'done') { delete dl[d.id]; var c = catalogItem(d.id); toast((c ? c.name : 'Voice') + ' is ready. Tap Use or ▶.'); if (window.PPVoiceUI) PPVoiceUI.render(); }
    if (d.state === 'cancelled') delete dl[d.id];
    var row = d.state === 'downloading' && document.querySelector('[data-nvcancel="' + d.id + '"]');
    if (row) { var r = row.closest('.cvrow'), b = r.querySelector('.pbar i'), t = r.querySelector('.pbar + small'); if (b) { b.style.width = pct(d) + '%'; r.querySelector('.pbar').setAttribute('aria-valuenow', pct(d)); } if (t) t.textContent = progressText(d); return; }
    renderNeural();
  }

  // ---------- wiring ----------
  function wire() {
    var card = $('#cvCard'), nv = $('#nvCard'); if (!card || card.__w) return; card.__w = true;
    card.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return; var d = t.dataset;
      if (t.id === 'cvNew') openEditor(null, true);
      else if (d.starter != null) { var st = STARTERS[+d.starter]; openEditor(Object.assign({}, st), false); }
      else if (d.cvprev) { var v = list.filter(function (x) { return x.id === d.cvprev; })[0]; if (v) preview(v); }
      else if (d.cvuse) useVoice(d.cvuse);
      else if (d.cvedit) openEditor(list.filter(function (x) { return x.id === d.cvedit; })[0], false);
      else if (d.cvrename) { openEditor(list.filter(function (x) { return x.id === d.cvrename; })[0], true); }
      else if (d.cvmore) { moreOpen = moreOpen === d.cvmore ? '' : d.cvmore; delArm = ''; renderList(); }
      else if (d.cvdup) { var r = J(N.cvDuplicate(d.cvdup)); if (r && r.ok) { toast('Made "' + r.voice.name + '"'); moreOpen = ''; refreshAll(); } }
      else if (d.cvexp) { N.cvExport && N.cvExport(d.cvexp, (list.filter(function (x) { return x.id === d.cvexp; })[0] || {}).name + '.ppvoice.json'); }
      else if (d.cvshare) { N.cvShare && N.cvShare(d.cvshare); }
      else if (d.clipplay) { N.clipPlay && N.clipPlay(d.clipplay, ''); }
      else if (d.clipgreet) { var gv = list.filter(function (x) { return x.id === d.clipgreet; })[0]; if (gv && N.clipGreeting) { N.clipGreeting(gv.id, !gv.greeting); refreshAll(); toast(!gv.greeting ? 'I\'ll play this clip when we start a conversation' : 'Greeting off'); } }
      else if (t.id === 'cvFromClip') { if (window.PPClip) PPClip.open(true); }
      else if (d.cvdel) { if (delArm !== d.cvdel) { delArm = d.cvdel; renderList(); setTimeout(function () { if (delArm === d.cvdel) { delArm = ''; renderList(); } }, 4000); return; }
        var nm = (list.filter(function (x) { return x.id === d.cvdel; })[0] || {}).name; N.cvDelete(d.cvdel); delArm = ''; moreOpen = ''; refreshAll(); toast('Deleted "' + nm + '"'); }
      else if (t.id === 'cvImport') { N.cvImport && N.cvImport(); }
      else if (t.id === 'cvExportAll') { if (!list.length) toast('Make a custom voice first'); else N.cvExport && N.cvExport('', 'Wonder Assistant voices.json'); }
      else if (t.id === 'cvShareAll') { if (!list.length) toast('Make a custom voice first'); else N.cvShare && N.cvShare(''); }
      else if (d.fx) { readEditor(); editing.effect = d.fx; if (d.fx !== 'none' && editing.intensity < 0.05) editing.intensity = 0.8; syncEditor(); preview(editing); }
      else if (t.id === 'cvPrev') preview(readEditor());
      else if (t.id === 'cvSave') saveEditor(false);
      else if (t.id === 'cvSaveUse') saveEditor(true);
      else if (t.id === 'cvCancel') closeEditor();
    });
    ['cvPitch', 'cvRate', 'cvInt'].forEach(function (id) { var el = $('#' + id); if (!el) return; el.oninput = function () { readEditor(); syncEditorValues(); }; el.onchange = function () { preview(readEditor()); }; });
    $('#cvBase') && ($('#cvBase').onchange = function () { preview(readEditor()); });
    if (nv) nv.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return; var d = t.dataset;
      if (d.nvdl) { var c = catalogItem(d.nvdl); if (!c) return; dl[c.id] = { id: c.id, state: 'downloading', done: 0, total: c.bytes }; renderNeural(); N.neuralDownload && N.neuralDownload(JSON.stringify(spec(c))); }
      else if (d.nvcancel) { N.neuralCancel && N.neuralCancel(d.nvcancel); }
      else if (d.nvuse) { useNeural(d.nvuse); var m = (neural.installed || []).filter(function (x) { return x.id === d.nvuse; })[0]; if (N.voicePreview) N.voicePreview('Okay, I\'ll use this voice now.', JSON.stringify(Object.assign(settings(), { voice: 'neural:' + d.nvuse }))); toast('Now using ' + (m ? m.name : 'that voice')); }
      else if (d.nvprev) { if (N.voicePreview) N.voicePreview('Hi, I\'m Wonder Assistant. This is a neural voice that runs on your phone.', JSON.stringify({ voice: 'neural:' + d.nvprev, pitch: 1, rate: 1, effect: 'none', intensity: 1 })); }
      else if (d.nvnew) { var mm = (neural.installed || []).filter(function (x) { return x.id === d.nvnew; })[0]; openEditor({ name: (mm ? mm.name.replace(/ \(.*/, '') : 'Neural') + ' custom', voice: 'neural:' + d.nvnew, effect: 'none', intensity: 0.8 }, true); }
      else if (d.nvdel) { if (delArm !== 'n:' + d.nvdel) { delArm = 'n:' + d.nvdel; renderNeural(); setTimeout(function () { if (delArm === 'n:' + d.nvdel) { delArm = ''; renderNeural(); } }, 4000); return; } N.neuralDelete(d.nvdel); delArm = ''; renderNeural(); renderList(); if (window.PPVoiceUI) PPVoiceUI.render(); toast('Voice deleted'); }
      else if (t.id === 'nvRetry') { N.neuralRetry && N.neuralRetry(); renderNeural(); }
      else if (t.id === 'nvImport') { $('#nvMsg').textContent = ''; N.neuralImport && N.neuralImport(); }
    });
    $('#nvLang') && ($('#nvLang').onchange = function () { langSel = $('#nvLang').value; renderNeural(); });
  }
  function syncEditorValues() { $('#cvPitchV').textContent = Number(editing.pitch).toFixed(2); $('#cvRateV').textContent = Number(editing.rate).toFixed(2) + '×'; $('#cvIntV').textContent = Math.round(editing.intensity * 100) + '%'; }
  function hook() {
    if (!window.PP || PP.__v19) return; PP.__v19 = true; var prev = PP.cb;
    PP.cb = function (ev, data) {
      var d = null; if (/^(neural|neural_import|cv_import|cv_export)$/.test(ev)) { try { d = typeof data === 'string' ? JSON.parse(data) : data; } catch (e) { d = {}; } }
      if (ev === 'neural') { onNeural(d || {}); return; }
      if (ev === 'neural_import') { var m = $('#nvMsg'); if (d.busy) { if (m) m.textContent = 'Importing… (big models take a few seconds)'; return; } if (m) m.textContent = d.cancelled ? '' : d.ok ? 'Imported "' + d.name + '". Tap ▶ to hear it.' : (d.error || 'Couldn\'t import that.'); if (d.ok) { renderNeural(); if (window.PPVoiceUI) PPVoiceUI.render(); } return; }
      if (ev === 'cv_import') { if (d.cancelled) return; if (d.ok) { refreshAll(); toast('Imported ' + d.added.length + ' voice' + (d.added.length === 1 ? '' : 's') + (d.missing ? ' (' + d.missing + ' use the phone default: their original voice isn\'t here)' : '')); } else toast(d.error || 'Couldn\'t import that file.'); return; }
      if (ev === 'cv_export') { if (d.cancelled) return; toast(d.ok ? 'Saved ' + (d.name || 'the voice file') : (d.error || 'Couldn\'t save the file.')); return; }
      return prev.apply(this, arguments);
    };
  }

  /** Voice commands for 1.9 ops. Returns true when handled. say(text) speaks (with the new voice). */
  function run(r, say) {
    loadList();
    var open = function (sel) { if (window.PP && PP.showTab) PP.showTab('voice'); setTimeout(function () { var c = $(sel); if (c) c.scrollIntoView({ behavior: 'smooth' }); }, 150); };
    switch (r.op) {
      case 'custom': {
        var nm = window.PilotParser && PilotParser.matchVoiceName ? PilotParser.matchVoiceName(r.name, list.map(function (v) { return v.name; })) : '';
        var v = list.filter(function (x) { return x.name === nm; })[0];
        if (!v) { say(list.length ? 'I don\'t have a voice called ' + r.name + '. Your voices are ' + list.map(function (x) { return x.name; }).join(', ') + '.' : 'You haven\'t made any custom voices yet. Say "make a new voice" to start.'); return true; }
        useVoice(v.id, false); say('Okay, this is ' + v.name + '.'); return true;
      }
      case 'cv_new': open('#cvCard'); setTimeout(function () { openEditor(null, true); }, 300); say('Let\'s make a voice. Pick a name, a base voice, and an effect, then tap Save.'); return true;
      case 'cv_list': open('#cvCard'); say(list.length ? 'You have ' + list.length + ' custom voice' + (list.length > 1 ? 's' : '') + ': ' + list.map(function (x) { return x.name; }).join(', ') + '.' : 'You haven\'t made any custom voices yet.'); return true;
      case 'neural_open': open('#nvCard'); say('Here are the offline neural voices. Each one is about 21 megabytes.'); return true;
      case 'cv_export': if (!list.length) { say('You don\'t have any custom voices to export yet.'); return true; } open('#cvCard'); N.cvExport && N.cvExport('', 'Wonder Assistant voices.json'); say('Choose where to save your voices.'); return true;
      case 'cv_import': open('#cvCard'); N.cvImport && N.cvImport(); say('Pick the voice file to import.'); return true;
      case 'clip': if (window.PPClip) { PPClip.open(true); say('Pick a video or audio clip with someone talking. I\'ll find the speech and match a voice to it.'); } else say('The voice maker needs the app to finish loading.'); return true;
      case 'clip_play': { var cl = list.filter(function (x) { return x.clip; }), act = settings().cv, vv = cl.filter(function (x) { return x.id === act; })[0] || cl[cl.length - 1]; if (!vv) { say('You haven\'t made a voice from a clip yet. Say "make a voice from my video".'); return true; } N.clipPlay && N.clipPlay(vv.id, ''); return true; }
      case 'clone': if (window.PPClip) { PPClip.open(true); say('I can match a voice to a clip of you, or of someone who said it\'s okay. It\'s a close preset, not an exact copy. Pick a video or audio clip.'); return true; } open('#cvCard'); say(window.PPClone && PPClone.available() ? 'Okay. Let\'s record a short sample of your voice.' : 'I can\'t copy a real person\'s voice on this phone. You can make your own custom voice from any voice with pitch, speed and effects instead.'); if (window.PPClone && PPClone.available()) PPClone.open(); return true;
    }
    return false;
  }
  function init() {
    hook();
    if (!$('#cvCard')) return;
    loadList(); loadNeural(); wire(); renderList(); renderNeural();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { loadList(); renderList(); renderNeural(); } });
  }
  root.PPVoicesUI = { init: init, run: run, refresh: refreshAll, renderNeural: renderNeural, list: function () { return loadList(); }, openEditor: openEditor, useVoice: useVoice };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(this);
