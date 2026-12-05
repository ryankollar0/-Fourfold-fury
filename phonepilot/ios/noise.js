/* 1.6 "Bluetooth & noise" settings: mic route, live noise meter, sensitivity, calibration, wake phrase + samples, voice match, ignored lately. */
(function () {
  'use strict';
  var N = window.PilotNative, $ = function (q) { return document.querySelector(q); };
  if (!$('#noiseCard')) return;
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function st() { return (N && N.noiseState && J(N.noiseState())) || {}; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(t) { var e = $('#toast'); if (!e) return; e.textContent = t; e.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.add('hidden'); }, 2600); }
  function cap(w) { return String(w || '').replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }
  var meterOn = false, meterT = 0, busy = false;
  var ROUTE = { bt_sco: 'Bluetooth headset mic', ble: 'Bluetooth LE Audio mic', wired: 'Wired headset mic', phone: 'Phone microphone' };
  function pct(db) { return Math.max(0, Math.min(100, (db + 90) / 90 * 100)); }
  function render(full) {
    var s = st(), r = s.route || {};
    $('#nzRoute').textContent = r.bt ? (r.car ? 'Car' : 'Bluetooth') + ' connected' : 'No Bluetooth';
    $('#nzMic').textContent = (ROUTE[r.kind] || 'Phone microphone') + (r.a2dpOnly ? ' (' + (r.name || 'speaker') .replace(/ \(no mic\).*/, '') + ' has no mic)' : r.bt && r.btMic ? ': ' + r.name : '') + (s.effects ? ' · ' + (s.effects === 'none available' ? 'no built-in noise filters on this phone' : s.effects) : '');
    if (s.meterDb != null && (meterOn || s.gateActive)) {
      $('#nzLevel').style.width = pct(s.meterDb) + '%'; $('#nzLevel').classList.toggle('sp', !!s.speech);
      $('#nzFloor').style.left = pct(s.floorDb) + '%'; $('#nzThr').style.left = pct(s.floorDb + 13 - (s.sens || 5) * 0.8) + '%';
      $('#nzMeterTxt').textContent = 'Level ' + Math.round(s.meterDb) + ' dB · noise floor ' + Math.round(s.floorDb) + ' dB' + (s.speech ? ' · speech' : '');
    } else if (!meterOn) $('#nzMeterTxt').textContent = 'Noise meter off';
    if (!full) return;
    var hfOn = s.mode === 'free';
    $('#nzWakeReq').checked = !hfOn; $('#nzBtForce').checked = s.btForce !== false;
    if (document.activeElement !== $('#nzPhrase')) $('#nzPhrase').value = cap(s.wakePhrase || 'hey pilot');
    if (document.activeElement !== $('#nzSens')) $('#nzSens').value = String(s.sens == null ? 5 : s.sens);
    $('#nzSamples').textContent = String(s.wakeSamples || 0);
    $('#nzGate').value = s.gate || 'auto'; $('#nzGate').disabled = s.gateAvailable === false && s.gate !== 'off';
    $('#nzBtMic').checked = s.btMic !== false;
    $('#nzVoice').checked = !!s.voiceMatch; $('#nzVoiceTxt').textContent = s.voiceEnrolled ? 'Your voice is saved on this phone' : 'Not set up';
    $('#nzStats').textContent = (s.noiseRejected || 0) + ' sounds filtered · ' + (s.speechIgnored || 0) + ' phrases ignored';
    var ig = s.ignored || [];
    $('#nzIgnored').innerHTML = ig.length ? ig.filter(function (x) { return x.text; }).slice(0, 8).map(function (x, i) { return '<div class="nzign"><span>“' + esc(x.text) + '” <em>' + esc(x.why || '') + ' · ' + new Date(x.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</em></span><button class="btn sm ghost" data-i="' + i + '">That was for me</button></div>'; }).join('') || '<div class="muted small">Nothing yet.</div>' : '<div class="muted small">Nothing yet.</div>';
    $('#nzIgnored').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; var x = ig[+b.dataset.i]; if (x && N.wasForMe) { N.wasForMe(x.text); b.parentNode.remove(); toast('Got it. I\'ll be a little less picky.'); } };
    if (s.gateAvailable === false && s.gate !== 'off') $('#nzCalMsg').textContent = $('#nzCalMsg').textContent || 'This phone filters what the recognizer heard (the audio filter needs Android 13 or a recognizer that supports it).';
  }
  function set(o) { if (N && N.setNoise) N.setNoise(JSON.stringify(o)); setTimeout(function () { render(true); }, 300); }
  function meter(on) {
    meterOn = on; if (N.noiseMeter) N.noiseMeter(on);
    $('#nzMeterBtn').textContent = on ? 'Hide meter' : 'Show live meter';
    clearInterval(meterT); if (on) meterT = setInterval(function () { if (document.hidden) return meter(false); render(false); }, 200);
    render(false);
  }
  $('#nzMeterBtn').onclick = function () { meter(!meterOn); };
  $('#nzSens').onchange = function () { set({ sens: +this.value }); toast(+this.value <= 3 ? 'Picky: fewer false starts, speak up a little' : +this.value >= 7 ? 'Eager: hears quieter speech, may react to more noise' : 'Balanced'); };
  $('#nzCal').onclick = function () { if (busy) return; busy = true; meter(false); $('#nzCalMsg').textContent = 'Stay quiet for 4 seconds while I listen to the background…'; N.calibrateNoise(4000); };
  $('#nzReset').onclick = function () { set({ bias_reset: true, pipe_reset: true }); toast('Learning reset'); };
  $('#nzWakeReq').onchange = function () { var hf = $('#optHandsFree'); hf.checked = !this.checked; hf.dispatchEvent(new Event('change')); setTimeout(function () { render(true); }, 600); };
  $('#nzBtForce').onchange = function () { set({ bt_force_wake: this.checked }); };
  $('#nzPhraseSave').onclick = function () {
    var v = $('#nzPhrase').value.trim().toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ');
    if (v.length < 3 || v.split(' ').length > 4) { toast('Use 1 to 4 words, e.g. “Hey Pilot”'); return; }
    if (/^(hey|hi|ok|okay|hello)$/.test(v)) { toast('Add a name after “' + v + '”'); return; }
    set({ wake_phrase: v }); if (window.PP_wakeChanged) window.PP_wakeChanged(v); $('#nzPhrase').blur();
    toast('Wake phrase is now “' + cap(v) + '”. Record a few samples to help me hear it.');
  };
  $('#nzRecWake').onclick = function () { if (busy) return; busy = true; meter(false); $('#nzWakeMsg').textContent = 'Say “' + cap(st().wakePhrase || 'hey pilot') + '” now…'; N.recordWakeSample(); };
  $('#nzClearWake').onclick = function () { N.clearWakeSamples(); $('#nzWakeMsg').textContent = 'Samples cleared.'; render(true); };
  $('#nzGate').onchange = function () { set({ gate: this.value }); };
  $('#nzBtMic').onchange = function () { set({ bt_mic: this.checked }); };
  $('#nzVoice').onchange = function () { if (this.checked && !st().voiceEnrolled) { this.checked = false; toast('Tap “Teach my voice” first'); return; } set({ voice_match: this.checked }); };
  $('#nzEnroll').onclick = function () { if (busy) return; busy = true; meter(false); $('#nzVoiceTxt').textContent = 'Read this aloud: “Hey Pilot, what\'s the weather like today?”'; N.enrollVoice(); };
  var prev = window.PP && window.PP.cb;
  if (window.PP) window.PP.cb = function (ev, data) {
    var d = J(data) || {};
    if (ev === 'noiseCal') { busy = false; $('#nzCalMsg').textContent = d.ok ? 'Calibrated for ' + ({ car: 'the car', bt: 'Bluetooth', phone: 'the phone mic' }[d.profile] || d.profile) + ': background ' + Math.round(d.floorDb) + ' dB' + (d.peakDb - d.floorDb > 6 ? ', bumpy (peaks ' + Math.round(d.peakDb) + ' dB), so I\'ll ignore those swells' : '') + '.' + (d.speechHeard ? ' (I heard talking, so try again in a quiet moment.)' : '') : 'Couldn\'t calibrate: ' + (d.why || 'no audio'); render(true); return; }
    if (ev === 'wakeSample') { busy = false; $('#nzWakeMsg').textContent = d.ok ? 'Got it (' + d.n + '/5).' + (d.n < 3 ? ' Record ' + (3 - d.n) + ' more for best results.' : '') : d.why; render(true); return; }
    if (ev === 'voiceEnroll') { busy = false; render(true); $('#nzVoiceTxt').textContent = d.ok ? 'Your voice is saved. Voice match is on.' : d.why; return; }
    if (prev) prev(ev, data);
  };
  setInterval(function () { if (!document.hidden && $('#tab-voice') && $('#tab-voice').classList.contains('active') && !meterOn) render(true); }, 2500);
  setTimeout(function () { render(true);
    var s0 = st(); if (s0.freeWasOn && !localStorage.getItem('pp_v16_note')) { localStorage.setItem('pp_v16_note', '1'); if (window.PP && PP.say) PP.say('Update 1.6: I now wait for “' + cap(s0.wakePhrase || 'hey pilot') + '” before doing anything, so music, passengers and road noise can\'t set me off. Hands-free without the phrase is off. You can turn it back on under Bluetooth & noise.'); }
  }, 400);
  window.PPNoise = { render: render, meter: meter };
})();
