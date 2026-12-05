/* 1.8: voice options. Pure helpers (friendly names, grouping, presets, voice commands) are unit-tested in test/v18.test.js;
   the settings UI (Voice tab → "Voice & face") runs in the app. Settings live natively (pp_voice prefs) so the floating bubble
   and background replies use the same voice. */
(function (root) {
  'use strict';
  var PRESETS = [
    { id: 'natural', name: 'Natural', pitch: 1.0, rate: 1.0, effect: 'none', desc: 'The voice as installed' },
    { id: 'calm', name: 'Calm', pitch: 0.94, rate: 0.86, effect: 'none', desc: 'Slower and lower' },
    { id: 'energetic', name: 'Energetic', pitch: 1.14, rate: 1.2, effect: 'none', desc: 'Brighter and quicker' },
    { id: 'deep', name: 'Deep', pitch: 0.7, rate: 0.93, effect: 'none', desc: 'Low and steady' },
    { id: 'robot', name: 'Robot', pitch: 0.86, rate: 0.95, effect: 'robot', desc: 'Metallic ring-modulated robot' },
    { id: 'retro', name: 'Retro computer', pitch: 1.0, rate: 0.9, effect: 'retro', desc: '8-bit 80s speech chip' },
    { id: 'whisper', name: 'Whisper-soft', pitch: 1.02, rate: 0.84, effect: 'soft', desc: 'Quiet and breathy' }
  ];
  function preset(id) { for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i]; return null; }

  // Google speech services voice codes whose gender is documented/obvious from the sample. Unknown codes get no gender.
  var GENDER = { sfg: 'F', tpc: 'F', tpd: 'M', tpf: 'F', iob: 'F', iog: 'F', iol: 'M', iom: 'M', gba: 'F', gbb: 'M', gbc: 'F', gbd: 'M', gbg: 'F', rjs: 'M', fis: 'F',
    aua: 'F', aub: 'M', auc: 'F', aud: 'M', afh: 'F', ahp: 'F', cxx: 'F', ene: 'F', end: 'M', enc: 'F', ena: 'F', enb: 'M',
    'female': 'F', 'male': 'M' };
  var REGION = { US: 'US', GB: 'UK', AU: 'Australia', IN: 'India', CA: 'Canada', IE: 'Ireland', NZ: 'New Zealand', ZA: 'South Africa', NG: 'Nigeria', SG: 'Singapore' };
  function genderOf(name) {
    var n = String(name || '').toLowerCase(), m = n.match(/-x-([a-z]{3})(?:-|$)/);
    if (m && GENDER[m[1]]) return GENDER[m[1]];
    if (/female|woman|girl/.test(n)) return 'F';
    if (/(^|[^e])male|\bman\b|\bboy\b/.test(n)) return 'M';
    return '';
  }
  function regionOf(v) { return REGION[v.country] || v.countryName || v.country || ''; }
  /** Raw voices (from Voice.voicesJson) → groups by language: system language first, then alphabetical; inside, offline first,
      then quality. Each voice gets a friendly label like "Female US 1", "Male UK", "US voice 3". Uninstalled voices are dropped. */
  function group(raw, sysTag) {
    var vs = (raw || []).filter(function (v) { return v && v.name && v.installed !== false; });
    var sysLang = String(sysTag || 'en-US').split('-')[0];
    var by = {};
    vs.forEach(function (v) { var l = String(v.locale || '').split('-')[0] || '?'; (by[l] = by[l] || { lang: l, name: v.lang || l, voices: [] }).voices.push(v); });
    var groups = Object.keys(by).map(function (k) { return by[k]; });
    groups.forEach(function (g) {
      var sysT = String(sysTag || '').toLowerCase();
      g.voices.sort(function (a, b) { return (a.network === b.network ? 0 : a.network ? 1 : -1) || ((String(b.locale).toLowerCase() === sysT) - (String(a.locale).toLowerCase() === sysT)) || String(a.locale).localeCompare(b.locale) || (b.quality || 0) - (a.quality || 0) || String(a.locale).localeCompare(b.locale) || String(a.name).localeCompare(b.name); });
      var count = {}, seen = {};
      g.voices.forEach(function (v) { if (/-language$/.test(v.name)) return; var k = genderOf(v.name) + '|' + regionOf(v) + '|' + (v.network ? 'n' : 'o'); count[k] = (count[k] || 0) + 1; });
      g.voices.forEach(function (v) {
        var gd = genderOf(v.name), rg = regionOf(v), k = gd + '|' + rg + '|' + (v.network ? 'n' : 'o');
        var std0 = /-language$/.test(v.name); if (!std0) seen[k] = (seen[k] || 0) + 1;
        var std = /-language$/.test(v.name);
        var base = std ? (rg ? rg + ' standard' : 'Standard') : gd ? (gd === 'F' ? 'Female' : 'Male') + (rg ? ' ' + rg : '') : (rg ? rg + ' voice' : 'Voice');
        var num = std ? '' : count[k] > 1 || !gd ? ' ' + seen[k] : '';
        v.label = base + num + (v.network ? ' (online)' : '');
        v.offline = !v.network; v.gender = gd; v.region = rg;
      });
    });
    groups.sort(function (a, b) { return (a.lang === sysLang ? -1 : b.lang === sysLang ? 1 : 0) || String(a.name).localeCompare(b.name); });
    return groups;
  }
  function flat(groups) { var out = []; (groups || []).forEach(function (g) { g.voices.forEach(function (v) { out.push(v); }); }); return out; }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, Math.round(v * 100) / 100)); }
  /** Apply a parsed voice command (from parser intent 'voice') to settings. Returns {settings, reply, preview, open, face}. */
  function command(r, cur, voices) {
    var s = Object.assign({ voice: '', preset: 'natural', pitch: 1, rate: 1, effect: 'none' }, cur || {}), out = { settings: s, reply: '', preview: true };
    function usePreset(id) { var p = preset(id) || PRESETS[0]; s.preset = p.id; s.pitch = p.pitch; s.rate = p.rate; s.effect = p.effect; s.intensity = 1; s.cv = ''; out.reply = 'Okay, this is my ' + p.name + ' voice.'; }
    switch (r.op) {
      case 'preset': usePreset(r.preset); break;
      case 'reset': usePreset('natural'); s.voice = ''; out.reply = 'Back to my normal voice.'; break;
      case 'next': {
        var i = PRESETS.map(function (p) { return p.id; }).indexOf(s.preset), p = PRESETS[(i + 1) % PRESETS.length]; usePreset(p.id); break;
      }
      case 'pitch': if (s.preset === 'cv') s.preset = 'custom'; s.pitch = clamp(s.pitch + (r.dir > 0 ? 0.15 : -0.15), 0.5, 2); s.preset = 'custom'; out.reply = r.dir > 0 ? 'Okay, a bit higher.' : 'Okay, a bit deeper.'; if (s.pitch === 0.5 || s.pitch === 2) out.reply = r.dir > 0 ? 'That\'s as high as I go.' : 'That\'s as deep as I go.'; break;
      case 'rate': if (s.preset === 'cv') s.preset = 'custom'; s.rate = clamp(s.rate + (r.dir > 0 ? 0.2 : -0.15), 0.5, 2.5); s.preset = 'custom'; out.reply = r.dir > 0 ? 'Okay, a bit faster.' : 'Okay, a bit slower.'; if (s.rate === 0.5 || s.rate === 2.5) out.reply = r.dir > 0 ? 'That\'s as fast as I go.' : 'That\'s as slow as I go.'; break;
      case 'normal_speed': s.rate = (preset(s.preset) || PRESETS[0]).rate; if (s.preset === 'custom') s.rate = 1; out.reply = 'Okay, normal speed.'; break;
      case 'gender': case 'accent': {
        var list = (voices || []).filter(function (v) { return v.offline !== false; }).concat((voices || []).filter(function (v) { return v.offline === false; }));
        var want = list.filter(function (v) { return (r.op === 'gender' ? v.gender === r.g : v.region === r.region) && (r.op !== 'gender' || !r.region || v.region === r.region); });
        if (!want.length) { out.reply = r.op === 'gender' ? 'I don\'t have a ' + (r.g === 'F' ? 'female' : 'male') + ' voice installed that I can identify. Tap "Install more voices" in Voice settings.' : 'I don\'t have a ' + r.region + ' voice installed. Tap "Install more voices" in Voice settings.'; out.preview = false; out.missing = true; break; }
        var at = want.map(function (v) { return v.name; }).indexOf(s.voice), v = want[(at + 1) % want.length];
        s.voice = v.name; out.reply = 'Okay, I\'m using ' + v.label + '.'; break;
      }
      case 'next_installed': {
        var vs = (voices || []); if (!vs.length) { out.reply = 'I only have the default voice right now. Tap "Install more voices" in Voice settings.'; out.preview = false; out.missing = true; break; }
        var k = vs.map(function (v) { return v.name; }).indexOf(s.voice), nv = vs[(k + 1) % vs.length]; s.voice = nv.name; out.reply = 'Okay, I\'m using ' + nv.label + '.'; break;
      }
      case 'open': out.open = true; out.preview = false; out.reply = 'Here are my voices. Pick one, or say "use a robot voice".'; break;
      case 'face_on': out.face = { faceOn: true }; out.preview = false; out.reply = 'Here I am.'; break;
      case 'face_off': out.face = { faceOn: false }; out.preview = false; out.reply = 'Okay, face hidden.'; break;
      case 'face_next': out.face = { next: true }; out.preview = false; out.reply = ''; break;
      default: out.reply = ''; out.preview = false;
    }
    return out;
  }
  function describe(s) { var p = preset(s.preset); return (s.preset === 'cv' && s.name ? 'My voice “' + s.name + '”' : p ? p.name : 'Custom') + ' · pitch ' + Number(s.pitch).toFixed(2) + ' · speed ' + Number(s.rate).toFixed(2) + (s.effect && s.effect !== 'none' ? ' · ' + s.effect + ' effect' : ''); }

  var api = { PRESETS: PRESETS, preset: preset, genderOf: genderOf, group: group, flat: flat, command: command, describe: describe };
  if (typeof module !== 'undefined') { module.exports = api; return; }
  root.PPVoice = api;

  // ================= UI (app only) =================
  var N = window.PilotNative || {}, $ = function (q) { return document.querySelector(q); };
  function J(x) { try { return JSON.parse(x); } catch (e) { return null; } }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function opts() { return J(localStorage.getItem('pp_opts')) || {}; }
  function setOpt(k, v) { var o = opts(); o[k] = v; localStorage.setItem('pp_opts', JSON.stringify(o)); }
  var groups = [], cur = null, tries = 0, neuralList = [];
  function get() { var s = N.voiceGet ? J(N.voiceGet()) : null; return s || { voice: '', preset: 'natural', pitch: 1, rate: 1, effect: 'none' }; }
  function set(s) { cur = s; if (N.voiceSet) N.voiceSet(JSON.stringify(s)); renderSettings(); }
  var SAMPLE = 'Hi, I\'m Wonder Assistant. This is how I sound.';
  function preview(s, text) { if (N.voicePreview) N.voicePreview(text || SAMPLE, JSON.stringify(s)); }
  function load() {
    var raw = N.voiceList ? J(N.voiceList()) : null;
    if (raw && !raw.ready && !raw.failed && tries++ < 20) { setTimeout(function () { load(); render(); }, 500); }
    groups = raw ? group(raw.voices, raw.sys) : [];
    neuralList = raw && raw.neural ? raw.neural : [];
    return raw;
  }
  function renderSettings() {
    var s = cur || get();
    var cvs = N.cvList ? (J(N.cvList()) || []) : [];   // 1.9: custom voices sit next to the presets
    if (s.preset === 'cv') { var a0 = cvs.filter(function (x) { return x.id === s.cv; })[0]; if (a0) s = Object.assign({}, s, a0, { preset: 'cv', cv: a0.id, name: a0.name }); }
    var pv = $('#vcPresets'); if (pv) pv.innerHTML = PRESETS.map(function (p) { return '<button class="vchip' + (s.preset === p.id ? ' on' : '') + '" data-preset="' + p.id + '" aria-pressed="' + (s.preset === p.id) + '"><b>' + esc(p.name) + '</b><small>' + esc(p.desc) + '</small></button>'; }).join('') +
      cvs.map(function (v) { var on = s.preset === 'cv' && s.cv === v.id; return '<button class="vchip cvchip' + (on ? ' on' : '') + '" data-cv="' + esc(v.id) + '" aria-pressed="' + on + '" aria-label="My voice ' + esc(v.name) + '"><b>' + esc(v.name) + '</b><small>My voice' + (v.effect && v.effect !== 'none' ? ' · ' + esc(v.effect === 'soft' ? 'whisper' : v.effect) : '') + '</small></button>'; }).join('');
    if ($('#vcPitch')) { $('#vcPitch').value = s.pitch; $('#vcPitchV').textContent = Number(s.pitch).toFixed(2); }
    if ($('#vcRate')) { $('#vcRate').value = s.rate; $('#vcRateV').textContent = Number(s.rate).toFixed(2) + '×'; }
    if ($('#vcNow')) $('#vcNow').textContent = describe(s) + (s.voice ? ' · ' + labelOf(s.voice) : ' · phone default voice');
    document.querySelectorAll('#vcList [data-voice]').forEach(function (b) { var on = b.dataset.voice === s.voice; b.closest('.vrow').classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  }
  function labelOf(name) { if (/^neural:/.test(name || '')) { var nm = (neuralList || []).filter(function (x) { return 'neural:' + x.id === name; })[0]; return nm ? nm.name + ' (neural)' : 'neural voice (missing)'; } var v = flat(groups).filter(function (x) { return x.name === name; })[0]; return v ? v.label : name; }
  function render() {
    var raw = load(), list = $('#vcList'); if (!list) return;
    var s = cur = get();
    var nhtml = neuralList.length ? '<details class="vgrp" open><summary>Neural voices <span class="muted small">' + neuralList.length + ' downloaded · offline</span></summary>' + neuralList.map(function (m) { var nm = 'neural:' + m.id; return '<div class="vrow' + (s.voice === nm ? ' on' : '') + '"><button class="vpick" data-voice="' + esc(nm) + '" aria-pressed="' + (s.voice === nm) + '"><b>' + esc(m.name) + '</b><small>' + esc(m.lang || '') + ' · neural · offline</small></button><button class="btn sm ghost vprev" data-prev="' + esc(nm) + '" aria-label="Preview ' + esc(m.name) + '">▶</button></div>'; }).join('') + '</details>' : '';
    if (!raw || raw.failed) list.innerHTML = '<p class="muted small">No text-to-speech engine is working on this phone. Install one (for example Speech Services by Google), then come back.</p>';
    else if (!raw.ready) list.innerHTML = '<p class="muted small">Loading voices…</p>';
    else if (!groups.length) list.innerHTML = '<p class="muted small">Only the default voice is available. Tap <b>Install more voices</b> to add some (free, works offline).</p>';
    else list.innerHTML = '<div class="vrow' + (!s.voice ? ' on' : '') + '"><button class="vpick" data-voice="" aria-pressed="' + !s.voice + '"><b>Phone default</b><small>Whatever your phone uses</small></button><button class="btn sm ghost vprev" data-prev="" aria-label="Preview phone default voice">▶</button></div>' +
      groups.map(function (g, gi) {
        var open = gi === 0 ? ' open' : '';
        return '<details class="vgrp"' + open + '><summary>' + esc(g.name) + ' <span class="muted small">' + g.voices.length + ' voice' + (g.voices.length > 1 ? 's' : '') + '</span></summary>' +
          g.voices.map(function (v) {
            return '<div class="vrow' + (s.voice === v.name ? ' on' : '') + '"><button class="vpick" data-voice="' + esc(v.name) + '" aria-pressed="' + (s.voice === v.name) + '"><b>' + esc(v.label) + '</b><small>' + esc(v.locale) + (v.offline ? ' · offline' : ' · needs internet') + (v.quality >= 400 ? ' · high quality' : '') + '</small></button>' +
              '<button class="btn sm ghost vprev" data-prev="' + esc(v.name) + '" aria-label="Preview ' + esc(v.label) + '">▶</button></div>';
          }).join('') + '</details>';
      }).join('');
    if (nhtml) list.innerHTML = nhtml + list.innerHTML;   // 1.9
    renderSettings();
  }
  function wire() {
    var card = $('#voiceCard'); if (!card || card.__w) return; card.__w = true;
    card.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.dataset.preset != null) { var p = preset(t.dataset.preset), s = Object.assign({}, cur || get(), { preset: p.id, pitch: p.pitch, rate: p.rate, effect: p.effect, intensity: 1, cv: '' }); set(s); preview(s); }
      else if (t.dataset.cv != null) { if (window.PPVoicesUI) PPVoicesUI.useVoice(t.dataset.cv); cur = get(); renderSettings(); }
      else if (t.dataset.voice != null) { var s2 = Object.assign({}, cur || get(), { voice: t.dataset.voice }); if (s2.preset === 'cv') { s2.preset = 'custom'; s2.cv = ''; } set(s2); preview(s2); }
      else if (t.dataset.prev != null) { preview(Object.assign({}, cur || get(), { voice: t.dataset.prev })); }
      else if (t.id === 'vcInstall') { if (!(N.voiceInstall && N.voiceInstall())) PP.toast && PP.toast('Open Android Settings → Text-to-speech to add voices'); }
      else if (t.id === 'vcTts') { N.voiceTtsSettings && N.voiceTtsSettings(); }
      else if (t.id === 'vcPreview') preview(cur || get());
      else if (t.dataset.face) { setOpt('faceStyle', t.dataset.face); renderFace(); PPFace.applyPrefs(); }
    });
    ['vcPitch', 'vcRate'].forEach(function (id) {
      var el = $('#' + id); if (!el) return;
      el.oninput = function () { var s = Object.assign({}, cur || get()); s[id === 'vcPitch' ? 'pitch' : 'rate'] = +el.value; s.preset = 'custom'; s.cv = ''; cur = s; renderSettings(); };
      el.onchange = function () { set(cur); preview(cur); };
    });
    var fo = $('#optFace'); if (fo) fo.onchange = function () { setOpt('faceOn', fo.checked); PPFace.applyPrefs(); };
  }
  function renderFace() {
    var o = opts(), st = o.faceStyle || 'classic';
    if ($('#optFace')) $('#optFace').checked = o.faceOn !== false;
    document.querySelectorAll('#faceStyles [data-face]').forEach(function (b) { var on = b.dataset.face === st; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  }
  /** Run a voice command (intent 'voice'). say = PP's say(text). */
  function run(r, say) {
    if (window.PPVoicesUI && PPVoicesUI.run(r, say)) return;   // 1.9 custom / neural voice commands
    if (r.op === 'face_next') { var st = opts().faceStyle || 'classic', nx = PPFace.STYLES[(PPFace.STYLES.indexOf(st) + 1) % PPFace.STYLES.length]; setOpt('faceStyle', nx); renderFace(); PPFace.applyPrefs(); say('This is my ' + PPFace.NAMES[nx] + ' face.'); return; }
    if (!groups.length) load();
    var o = command(r, cur || get(), flat(groups));
    if (o.face) { if ('faceOn' in o.face) { setOpt('faceOn', o.face.faceOn); renderFace(); PPFace.applyPrefs(); } say(o.reply); return; }
    if (o.open) { if (window.PP && PP.showTab) PP.showTab('voice'); setTimeout(function () { var c = $('#voiceCard'); if (c) c.scrollIntoView({ behavior: 'smooth' }); }, 120); say(o.reply); return; }
    if (!o.missing) set(o.settings);
    say(o.reply);   // spoken with the new voice, which is the preview
  }
  function init() {
    (function talkFace() {   // 1.8: talking face over other apps
      var N0 = window.PilotNative || {}, cb = document.getElementById('optTalkFace'), note = document.getElementById('talkFaceNote'), allow = document.getElementById('talkFaceAllow');
      if (!cb) return;
      var upd = function () {
        var st = {}; try { st = JSON.parse(N0.talkFaceState ? N0.talkFaceState() : '{}'); } catch (e) {}
        cb.checked = st.on !== false; var ok = !!st.overlayOk;
        allow.classList.toggle('hidden', ok || !cb.checked);
        note.textContent = !cb.checked ? 'Off: I just speak, nothing pops up.' : ok ? 'When I speak while you\'re in another app, my face pops up next to the bubble and hides when I\'m done. Drag it, tap for the mini panel, long-press to dismiss. Locked screen: voice only.'
          : 'Needs “Display over other apps”. Until then you\'ll see a quiet “Wonder Assistant is speaking” notification instead.';
      };
      cb.onchange = function () { if (N0.talkFaceSet) N0.talkFaceSet(cb.checked); upd(); };
      allow.onclick = function () { if (N0.grant) N0.grant('overlay'); };
      document.addEventListener('visibilitychange', function () { if (!document.hidden) upd(); });
      upd();
    })();
    if (!$('#voiceCard')) return;
    wire(); render(); renderFace();
    var fm = $('#faceMain'); if (fm && window.PPFace) { PPFace.mount(fm); fm.onclick = function () { var m = $('#mic'); if (m) m.click(); }; }
    var fa = $('#faceAi'); if (fa && window.PPFace) PPFace.mount(fa);
    document.querySelectorAll('#faceStyles canvas').forEach(function (c) { PPFace.mount(c, { style: c.dataset.style }); });
  }
  root.PPVoiceUI = { init: init, render: render, run: run, get: get, set: set, preview: preview, groups: function () { return groups; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(this);
