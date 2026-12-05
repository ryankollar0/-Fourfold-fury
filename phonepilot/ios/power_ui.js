/* 2.8: Battery card (Monitor tab): Wonder Assistant's own use, eco mode, listening with the screen off. */
(function () {
  var N = window.PilotNative; if (!N || !N.ability) return;
  function $(i) { return document.getElementById(i); }
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  var LBL = { listening: 'yes', screen_off: 'resting (screen off)', pocket: 'paused (pocket)', battery: 'paused (battery)', paused: 'paused', mic_busy: 'paused (mic busy)', ui: 'in the app', off: 'off', blocked: 'stopped', idle: 'idle' };
  function render() {
    var u = J(N.ability('power_usage', '{}')); if (!u || !u.ok || !$('pwCard')) return;
    var pct = u.windowCpuPct != null ? u.windowCpuPct : u.cpuPct, span = u.windowMin != null ? u.windowMin : u.runMin;
    var early = span < 3;   // the first minutes include start-up work and say nothing about steady use
    $('pwCpu').textContent = early ? 'measuring… (just started)' : pct + '% of one core over ' + (span >= 120 ? Math.round(span / 60) + ' h' : span + ' min');
    $('pwMic').textContent = early ? 'measuring… (just started)' : u.micMin + ' min' + (u.micPct ? ' (' + u.micPct + '%)' : '') + (u.gateMin ? ', ' + u.gateMin + ' min with sound check' : '');
    $('pwListen').textContent = LBL[u.listen] || u.listen || '--';
    $('pwBadge').textContent = u.eco ? 'Eco on' : early ? 'Measuring' : pct < 1 ? 'Light' : pct < 4 ? 'Moderate' : 'High';
    $('pwBadge').title = u.eco ? 'Eco mode: ' + u.ecoWhy : '';
    if (document.activeElement !== $('pwEco')) $('pwEco').value = u.ecoSetting;
    $('pwScreenOff').checked = !!u.listenScreenOff; $('pwPocket').checked = u.pocketPause !== false; $('pwPocket').disabled = !u.listenScreenOff;
  }
  function set(o) { N.ability('power_set', JSON.stringify(o)); setTimeout(render, 300); }
  function init() {
    if (!$('pwCard')) return;
    $('pwEco').addEventListener('change', function () { set({ eco: this.value }); });
    $('pwScreenOff').addEventListener('change', function () { set({ listenScreenOff: this.checked }); });
    $('pwPocket').addEventListener('change', function () { set({ pocketPause: this.checked }); });
    render(); setInterval(function () { var t = $('tab-monitor'); if (!document.hidden && t && t.classList.contains('active')) render(); }, 30000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });
    window.PPPower = { render: render };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
