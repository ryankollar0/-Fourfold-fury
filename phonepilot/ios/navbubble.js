/* 1.4: Voice control health (Monitor), Voice navigation keep-on card, floating bubble settings, and the voice intents for them. */
(function () {
  'use strict';
  var N = window.PilotNative || {}, $ = function (s) { return document.querySelector(s); };
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  var nav = {}, bub = {}, lastState = null, fixWaiter = 0;

  function get() { nav = J(N.navState ? N.navState() : '{}') || {}; bub = J(N.bubbleState ? N.bubbleState() : '{}') || {}; return nav; }
  function navText(n) {
    switch (n.state) {
      case 'ok': return 'On and working';
      case 'starting': return 'Turning on…';
      case 'restricted': return 'Blocked by Android (restricted setting)';
      case 'not_bound': return 'Enabled but not running';
      default: return 'Off';
    }
  }
  function dot(el, cls) { el.className = 'nhd ' + cls; }
  function badge(el, cls, t) { el.className = 'right badge ' + cls; el.textContent = t; }

  function render() {
    get();
    var n = nav, ok = n.state === 'ok', warn = n.state === 'starting';
    // Monitor: health card
    if ($('#nhNav')) {
      $('#nhNav').textContent = navText(n); dot($('#nhNavDot'), ok ? 'ok' : warn ? 'warn' : 'bad');
      var bg = J(N.bgState ? N.bgState() : '{}') || {};
      var bgTxt = !bg.enabled ? 'Off' : bg.state === 'listening' ? (bg.mode === 'free' ? 'Hands-free' : 'Listening for “Hey Pilot”') : bg.state === 'ui' ? 'Paused (app open)' : (bg.state || 'Starting') + (bg.detail ? ': ' + bg.detail : '');
      $('#nhBg').textContent = bgTxt; dot($('#nhBgDot'), !bg.enabled ? '' : bg.state === 'listening' || bg.state === 'ui' ? 'ok' : 'warn');
      $('#nhBub').textContent = !bub.on ? 'Off' : bub.showing ? 'Showing' : (!bub.overlay && !bub.a11y) ? 'Needs “Display over other apps”' : 'Starting…';
      dot($('#nhBubDot'), !bub.on ? '' : bub.showing ? 'ok' : 'warn');
      var ab = !!(window.PilotNative && PilotNative.answerBg && PilotNative.answerBg());   // 2.0: answered in the background, nothing needs to open
      var fb = ab ? 'Not needed (I answer over your app)' : ok ? 'Not needed' : n.overlay ? 'Opens by itself (overlay permission)' : n.fsi ? 'Full-screen alert you tap' : 'Notification you tap';
      $('#nhFb').textContent = fb; dot($('#nhFbDot'), ab || ok || n.overlay ? 'ok' : 'warn');
      var allOk = ok || !n.everOn;
      badge($('#nhBadge'), ok ? 'ok' : !n.everOn ? '' : warn ? 'warn' : 'bad', ok ? 'All good' : !n.everOn ? 'Navigation not set up' : warn ? 'Fixing…' : 'Needs attention');
      $('#nhFix').classList.toggle('hidden', ok || warn);
      $('#nhFix').textContent = n.state === 'restricted' ? 'Fix (allow restricted setting)' : n.everOn ? 'Turn back on' : 'Turn on';
      void allOk;
    }
    // Setup: navigation card
    if ($('#navBadge')) {
      badge($('#navBadge'), ok ? 'ok' : warn ? 'warn' : n.state === 'off' && !n.everOn ? '' : 'bad', navText(n));
      $('#optA11y').checked = ok || warn || n.enabled;
      $('#a11yLbl').textContent = ok ? 'On' : warn ? 'Turning on…' : n.state === 'restricted' ? 'Blocked by Android – see the steps below' : n.state === 'not_bound' ? 'Enabled but not running – tap to fix' : 'Off – tap to turn on';
      $('#optNavKeep').checked = n.keep !== false;
      $('#navRestricted').classList.toggle('hidden', n.state !== 'restricted');
      $('#navWss').textContent = n.wss ? '· Always-on mode: ready ✓' : '· not set up';
      if (n.pkg) { $('#navAdbCmd').textContent = 'adb shell pm grant ' + n.pkg + ' android.permission.WRITE_SECURE_SETTINGS'; $('#navAdbCmd2').textContent = 'adb shell appops set ' + n.pkg + ' ACCESS_RESTRICTED_SETTINGS allow'; }
    }
    if ($('#optBubble')) {
      $('#optBubble').checked = !!bub.on; $('#optBubbleFull').checked = bub.hideFull !== false;
      $('#bubState').textContent = !bub.on ? '' : bub.showing ? 'showing' : (!bub.overlay && !bub.a11y) ? 'needs permission' : '';
      $('#bubLbl').textContent = bub.on && !bub.overlay && !bub.a11y ? 'On – allow “Display over other apps”' : 'Show the bubble';
    }
    if (lastState && lastState !== n.state && n.state === 'ok' && fixWaiter && Date.now() - fixWaiter < 10 * 60000) { fixWaiter = 0; PP.say('Voice navigation is on again.'); }
    lastState = n.state;
    if ($('#verFoot') && N.version) $('#verFoot').textContent = N.version();
  }

  function fix(spoken) {
    get();
    if (nav.state === 'ok') { if (spoken) PP.say('Voice navigation is already on and working.'); render(); return; }
    fixWaiter = Date.now();
    var restricted = nav.state === 'restricted', wss = nav.wss;
    var st = N.navFix ? N.navFix() : 'off';
    if (st === 'starting') { if (spoken) PP.say('Turning Voice navigation back on…'); setTimeout(function () { render(); get(); if (nav.state !== 'ok' && spoken) PP.say(nav.state === 'restricted' ? 'Android is blocking it as a restricted setting. Follow the three steps on this card.' : 'It didn\'t come back on. Check Settings, Accessibility.'); }, 6000); }
    else if (restricted) { PP.showTab('setup'); window.PPNav.focus(); if (spoken) PP.say('Android blocked Voice navigation as a restricted setting after the update. It\'s a one-time fix: try to turn it on, then in App info tap the menu and Allow restricted settings, then turn it on. The steps are on this card.'); }
    else if (spoken) PP.say(wss ? 'Opening Accessibility settings.' : 'Opening Accessibility settings. Switch on Wonder Assistant voice navigation.');
    setTimeout(render, 800);
  }
  function statusSay() {
    get();
    var bg = J(N.bgState ? N.bgState() : '{}') || {};
    var t = nav.state === 'ok' ? 'Voice navigation is on and working.' : nav.state === 'restricted' ? 'Voice navigation is blocked by Android after an update. Say “fix navigation” and I\'ll show you how to allow it.' : nav.state === 'not_bound' ? 'Voice navigation is enabled but not running. Say “fix navigation”.' : 'Voice navigation is off. Say “fix navigation” to turn it on.';
    if (nav.state === 'ok' && nav.wss) t += ' Always-on mode is set up, so I\'ll switch it back on if it ever goes off.';
    else if (nav.state !== 'ok') t += nav.overlay ? ' Background commands still open Wonder Assistant by themselves.' : ' Until then, background commands show a notification to tap.';
    if (bg.enabled) t += ' Background listening is ' + (bg.state === 'listening' || bg.state === 'ui' ? 'on.' : (bg.state || 'starting') + '.');
    PP.say(t); render();
  }
  function bubble(on, spoken) {
    var r = N.setBubble ? N.setBubble(on) : 'ok';
    if (spoken) PP.say(!on ? 'Bubble hidden.' : r === 'needs_overlay' ? 'Allow “Display over other apps” for Wonder Assistant, then the bubble appears.' : 'Bubble on. Tap it from any app for the mini panel.');
    setTimeout(render, 500);
  }

  window.PPNav = { render: render, onNav: function () { render(); }, fix: fix, statusSay: statusSay, bubble: bubble,
    focus: function () { render(); [60, 500, 1400].forEach(function (ms) { setTimeout(function () { var c = $('#navCard'); if (c) c.scrollIntoView({ block: 'start' }); }, ms); }); } }; // repeated: the tab may still be laying out right after launch

  // wiring
  function on(id, ev, fn) { var e = $(id); if (e) e[ev] = fn; }
  on('#optA11y', 'onclick', function (e) {
    e.preventDefault(); get();
    if (nav.state === 'ok' || nav.state === 'starting') {
      PP.showModal('Turn off Voice navigation?', 'Home/Back by voice, reopening apps and opening Wonder Assistant by itself in the background will stop working. Wonder Assistant won\'t turn it back on while “Keep it on” is off.', function () { N.navOff && N.navOff(); setTimeout(render, 800); });
      return;
    }
    if (nav.state === 'restricted') { fix(false); return; }
    if (nav.wss) { fix(false); return; }
    PP.showModal('Voice navigation', 'Android will open <b>Accessibility</b> settings. Tap <b>Wonder Assistant voice navigation</b> and switch it on.<br><br>Wonder Assistant only acts when you give a command. It reads the screen only while doing something you asked in an app, and never stores or sends your screen content.', function () { fix(false); });
  });
  on('#optNavKeep', 'onchange', function () { N.navKeep && N.navKeep(this.checked); setTimeout(render, 300); });
  on('#navAppInfo', 'onclick', function () { N.navOpen && N.navOpen('appinfo'); });
  on('#navList', 'onclick', function () { N.navOpen && N.navOpen('a11y'); });
  on('#navCopy', 'onclick', function () { var ok = N.copyText && N.copyText($('#navAdbCmd').textContent); PP.toast(ok ? 'Command copied' : 'Copy failed'); });
  on('#nhFix', 'onclick', function () { fix(false); });
  on('#nhMore', 'onclick', function () { PP.showTab('setup'); window.PPNav.focus(); });
  on('#optBubble', 'onchange', function () { bubble(this.checked, false); });
  on('#optBubbleFull', 'onchange', function () { N.setBubbleHideFull && N.setBubbleHideFull(this.checked); });
  on('#bubTry', 'onclick', function () { N.openMiniPanel && N.openMiniPanel(); });
  render();
  setInterval(function () { if (!document.hidden) render(); }, 5000);
})();
