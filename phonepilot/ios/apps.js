/* Wonder Assistant 1.5: "use any app". Shared by the main app and the mini panel.
   - music: Spotify (no account/API key: Android's media search intent, spotify: links, the media session, and a tap on Spotify's own Play button),
     YouTube Music / YouTube / the default player, plus shuffle/repeat/like/seek and "what's playing" from the media session
   - deep actions: WhatsApp/Telegram/Signal/Messenger, email, camera, calendar, settings pages, Play Store, Uber/Lyft, Netflix/YouTube, Waze
   - screen actions in the app you're in (tap/type/scroll/the second one) and the step-by-step agent ("in Clock start the stopwatch")
   - "watch me": records taps and typing as a named command.
   Pure helpers (intent builders, app resolution) are unit-tested in Node. */
(function (root) {
  'use strict';
  var P = root.PilotParser || (typeof require !== 'undefined' ? require('./parser.js') : null);
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  var LS = root.localStorage || { getItem: function () { return null; }, setItem: function () {} };

  // ---- well-known apps (for "not installed → Play Store" and deep links)
  var KNOWN = { spotify: 'com.spotify.music', 'youtube music': 'com.google.android.apps.youtube.music', 'yt music': 'com.google.android.apps.youtube.music', youtube: 'com.google.android.youtube',
    whatsapp: 'com.whatsapp', telegram: 'org.telegram.messenger', signal: 'org.thoughtcrime.securesms', messenger: 'com.facebook.orca', waze: 'com.waze', 'google maps': 'com.google.android.apps.maps', maps: 'com.google.android.apps.maps',
    netflix: 'com.netflix.mediaclient', uber: 'com.ubercab', lyft: 'me.lyft.android', instagram: 'com.instagram.android', facebook: 'com.facebook.katana', tiktok: 'com.zhiliaoapp.musically', snapchat: 'com.snapchat.android',
    x: 'com.twitter.android', twitter: 'com.twitter.android', gmail: 'com.google.android.gm', chrome: 'com.android.chrome', duolingo: 'com.duolingo', 'amazon': 'com.amazon.mshop.android.shopping', 'prime video': 'com.amazon.avod.thirdpartyclient',
    'disney plus': 'com.disney.disneyplus', hulu: 'com.hulu.plus', pandora: 'com.pandora.android', soundcloud: 'com.soundcloud.android', discord: 'com.discord', reddit: 'com.reddit.frontpage', pinterest: 'com.pinterest',
    zoom: 'us.zoom.videomeetings', teams: 'com.microsoft.teams', outlook: 'com.microsoft.office.outlook', 'google calendar': 'com.google.android.calendar', 'doordash': 'com.dd.doordash', 'ubereats': 'com.ubercab.eats', 'uber eats': 'com.ubercab.eats', 'venmo': 'com.venmo', 'cash app': 'com.squareup.cash', 'paypal': 'com.paypal.android.p2pmobile', 'shazam': 'com.shazam.android' };
  var MSG = { whatsapp: 'com.whatsapp', telegram: 'org.telegram.messenger', signal: 'org.thoughtcrime.securesms', messenger: 'com.facebook.orca' };
  var NAME = { whatsapp: 'WhatsApp', telegram: 'Telegram', signal: 'Signal', messenger: 'Messenger', spotify: 'Spotify', ytmusic: 'YouTube Music', youtube: 'YouTube', netflix: 'Netflix', uber: 'Uber', lyft: 'Lyft', waze: 'Waze' };
  var SETTINGS = { wifi: 'android.settings.WIFI_SETTINGS', bluetooth: 'android.settings.BLUETOOTH_SETTINGS', display: 'android.settings.DISPLAY_SETTINGS', sound: 'android.settings.SOUND_SETTINGS', battery: 'android.intent.action.POWER_USAGE_SUMMARY',
    storage: 'android.settings.INTERNAL_STORAGE_SETTINGS', location: 'android.settings.LOCATION_SOURCE_SETTINGS', security: 'android.settings.SECURITY_SETTINGS', privacy: 'android.settings.PRIVACY_SETTINGS', accessibility: 'android.settings.ACCESSIBILITY_SETTINGS',
    'date and time': 'android.settings.DATE_SETTINGS', date: 'android.settings.DATE_SETTINGS', time: 'android.settings.DATE_SETTINGS', language: 'android.settings.LOCALE_SETTINGS', languages: 'android.settings.LOCALE_SETTINGS', keyboard: 'android.settings.INPUT_METHOD_SETTINGS',
    developer: 'android.settings.APPLICATION_DEVELOPMENT_SETTINGS', 'developer options': 'android.settings.APPLICATION_DEVELOPMENT_SETTINGS', 'about phone': 'android.settings.DEVICE_INFO_SETTINGS', 'data usage': 'android.settings.DATA_USAGE_SETTINGS', network: 'android.settings.WIRELESS_SETTINGS',
    vpn: 'android.settings.VPN_SETTINGS', account: 'android.settings.SYNC_SETTINGS', accounts: 'android.settings.SYNC_SETTINGS', nfc: 'android.settings.NFC_SETTINGS', cast: 'android.settings.CAST_SETTINGS', 'default apps': 'android.settings.MANAGE_DEFAULT_APPS_SETTINGS',
    app: 'android.settings.APPLICATION_SETTINGS', apps: 'android.settings.APPLICATION_SETTINGS', application: 'android.settings.APPLICATION_SETTINGS', 'dark mode': 'android.settings.DARK_THEME_SETTINGS', update: 'android.settings.SYSTEM_UPDATE_SETTINGS', 'system update': 'android.settings.SYSTEM_UPDATE_SETTINGS' };
  var SEND = 'android.intent.action.SEND', VIEW = 'android.intent.action.VIEW';
  function enc(s) { return encodeURIComponent(String(s || '')); }
  function digits(n) { var d = String(n || '').replace(/[^\d+]/g, ''); if (d[0] === '+') return d.slice(1); if (d.length === 10) return '1' + d; if (d.length === 11 && d[0] === '1') return d; return d; }

  // ---- pure intent builders (tested)
  var B = {
    whatsapp: function (number, msg) { return { action: VIEW, data: 'https://wa.me/' + digits(number) + '?text=' + enc(msg), pkg: 'com.whatsapp' }; },
    share: function (pkg, msg) { return { action: SEND, type: 'text/plain', pkg: pkg, extras: { 'android.intent.extra.TEXT': msg } }; },
    email: function (to, subject, body) { var q = []; if (subject) q.push('subject=' + enc(subject)); if (body) q.push('body=' + enc(body)); return { action: 'android.intent.action.SENDTO', data: 'mailto:' + (/@/.test(to || '') ? to.replace(/\s+/g, '') : '') + (q.length ? '?' + q.join('&') : '') }; },
    camera: function (mode, selfie) { var e = selfie ? { 'android.intent.extras.CAMERA_FACING': 1, 'android.intent.extras.LENS_FACING_FRONT': 1, 'android.intent.extra.USE_FRONT_CAMERA': true } : {}; return { action: mode === 'video' ? 'android.media.action.VIDEO_CAMERA' : 'android.media.action.STILL_IMAGE_CAMERA', extras: e }; },
    calendar: function (title, start, allDay) { var e = { title: title || 'Event' }; if (start) { e.beginTime = start; e.endTime = start + (allDay ? 86400000 : 3600000); e.allDay = !!allDay; } return { action: 'android.intent.action.INSERT', data: 'content://com.android.calendar/events', extras: e }; },
    store: function (pkg) { return { action: VIEW, data: 'market://details?id=' + pkg }; },
    storeSearch: function (name) { return { action: VIEW, data: 'market://search?q=' + enc(name) + '&c=apps' }; },
    storeWeb: function (name) { return { action: VIEW, data: 'https://play.google.com/store/search?q=' + enc(name) + '&c=apps' }; },
    uber: function (place) { return { action: VIEW, data: 'uber://?action=setPickup&pickup=my_location' + (place ? '&dropoff[formatted_address]=' + enc(place) : ''), pkg: 'com.ubercab' }; },
    uberWeb: function (place) { return { action: VIEW, data: 'https://m.uber.com/ul/?action=setPickup&pickup=my_location' + (place ? '&dropoff[formatted_address]=' + enc(place) : '') }; },
    lyft: function (place) { return { action: VIEW, data: 'lyft://ridetype?id=lyft' + (place ? '&destination[address]=' + enc(place) : ''), pkg: 'me.lyft.android' }; },
    youtube: function (q) { return { action: 'android.intent.action.SEARCH', pkg: 'com.google.android.youtube', extras: { query: q } }; },
    youtubeWeb: function (q) { return { action: VIEW, data: 'https://www.youtube.com/results?search_query=' + enc(q) }; },
    netflix: function (q) { return { action: VIEW, data: 'https://www.netflix.com/search?q=' + enc(q), pkg: 'com.netflix.mediaclient' }; },
    webVideo: function (q, app) { return { action: VIEW, data: 'https://www.google.com/search?q=' + enc(q + ' ' + app) }; },
    waze: function (place) { return { action: VIEW, data: 'https://waze.com/ul?q=' + enc(place) + '&navigate=yes', pkg: 'com.waze' }; },
    settings: function (page) { var a = SETTINGS[page] || SETTINGS[String(page).replace(/s$/, '')]; return a ? { action: a } : null; },
    chromeSearch: function (q, pkg) { return { action: VIEW, data: 'https://www.google.com/search?q=' + enc(q), pkg: pkg || 'com.android.chrome' }; }
  };

  // ---- app resolution: learned aliases, fuzzy labels, disambiguation
  function aliases() { return J(LS.getItem('pp_app_alias')) || {}; }
  function learnAlias(name, pkg) { var a = aliases(); a[String(name).toLowerCase().trim()] = pkg; LS.setItem('pp_app_alias', JSON.stringify(a)); }
  /** → {app} | {choices:[a,b]} | {missing: pkg|null} */
  function resolveApp(name, apps) {
    var n = String(name || '').toLowerCase().trim(); apps = apps || [];
    var al = aliases()[n]; if (al) { var hit = apps.filter(function (a) { return a.pkg === al; })[0]; if (hit) return { app: hit, learned: true }; }
    var sc = P.appScores(n, apps);
    if (!sc.length) return { missing: KNOWN[n.replace(/\s+app$/, '')] || null };
    if (sc[0].score < 100 && sc[1] && sc[0].score - sc[1].score <= 5 && sc[0].app.label !== sc[1].app.label) return { choices: [sc[0].app, sc[1].app] };
    return { app: sc[0].app };
  }
  function pickChoice(answer, choices) {
    var a = String(answer || '').toLowerCase();
    if (/\b(first|1st|one|1)\b/.test(a)) return choices[0]; if (/\b(second|2nd|two|2|other|last)\b/.test(a)) return choices[1];
    var s = P.appScores(a.replace(/^(the|open)\s+/, ''), choices); return s.length ? s[0].app : null;
  }

  // ---- music memory (favorite artists, the usual)
  function mem() { return J(LS.getItem('pp_music')) || { artists: {}, last: null, n: 0 }; }
  function remember(d) {
    if (!d || !d.ok) return; var m = mem();
    if (d.artist) { var k = d.artist.split(/,|&| feat\.? /)[0].trim(); if (k) m.artists[k] = (m.artists[k] || 0) + 1; }
    if (d.spec && (d.spec.query || d.spec.uri)) m.last = d.spec; m.n++;
    try { LS.setItem('pp_music', JSON.stringify(m)); } catch (e) {}
  }
  function favArtists(n) { var a = mem().artists; return Object.keys(a).sort(function (x, y) { return a[y] - a[x]; }).slice(0, n || 3); }

  // ---- async results from Java
  var cbs = {}, seq = 0, lastEnv = null;
  function nid(p) { return (p || 'a') + (++seq) + '_' + Date.now(); }
  function onEvent(ev, d) {
    d = d || {};
    if (ev === 'agent' && d.ask && lastEnv) { var e = lastEnv; e.confirm(d.ask, function () { e.N.agentConfirm(true); }, function () { e.N.agentConfirm(false); }); return; }
    var f = d.id && cbs[d.id]; if (f) { delete cbs[d.id]; f(d); return; }
    if (ev === 'watch' && lastEnv && lastEnv.where === 'mini') { /* the main app names it (opened by Java) */ }
  }

  function a11yOn(env) { var s = J(env.N.agentState ? env.N.agentState() : '{}') || {}; return !!s.nav; }
  function needNav(env, what) { env.say('For ' + what + ' I need Voice navigation (Wonder Assistant\'s accessibility service). Say “fix navigation” to turn it on.', 'a11y'); }
  function intent(env, spec) { return J(env.N.intent(JSON.stringify(spec))) || {}; }
  function installed(env, pkg) { return !!(env.N.installed && env.N.installed(pkg)); }
  function screen(env, spec, then) { if (env.where === 'mini') spec.say = true; var id = nid('s'); if (then) cbs[id] = then; env.N.screenAct(id, JSON.stringify(spec)); }
  function offerStore(env, label, pkg, alt) {
    env.confirm(label + ' isn\'t installed. Want me to open it in the Play Store?', function () { if (pkg ? env.N.storePage(pkg) : (intent(env, B.storeSearch(label)).ok || intent(env, B.storeWeb(label)).ok)) env.say('Here it is in the Play Store. Tap Install if you want it.'); else env.say('I couldn\'t open the Play Store.'); }, alt || function () { env.say('Okay.'); });
  }
  function open(env, a) { return env.where === 'mini' ? env.N.launch(a.pkg) : env.N.openApp(a.pkg); }

  // ---- music
  var MEDIA_SAY = { play: 'Playing.', pause: 'Paused.', next: 'Next track.', previous: 'Previous track.', stop: 'Stopped.', restart: 'From the top.', like: 'Saved to your library.', shuffle: 'Shuffle switched.', repeat: 'Repeat switched.' };
  function musicApp(env, want) {
    if (want && want !== 'any') return want;
    if (installed(env, KNOWN.spotify)) return 'spotify';
    if (installed(env, KNOWN['youtube music'])) return 'ytmusic';
    return 'youtube';
  }
  function playMusic(env, r) {
    var spec = {}; ['query', 'focus', 'artist', 'album', 'title', 'playlist', 'uri', 'shuffle', 'genre'].forEach(function (k) { if (r[k] != null && r[k] !== '') spec[k] = r[k]; });
    if (r.kind === 'fav_artist') { var fa = favArtists(1)[0]; if (!fa) { env.say('I don\'t know your favorite artist yet. Play a few songs through me and I\'ll learn.'); return; } spec = { query: fa, focus: 'artist', artist: fa }; }
    if (r.kind === 'usual') { var u = mem().last; if (!u) { env.say('I don\'t know your usual yet. Ask me to play something first.'); return; } spec = u; }
    var app = musicApp(env, r.app || (r.uri ? 'spotify' : ''));
    if (r.resume && !r.app) { spec.app = 'any'; }
    else spec.app = app;
    if (app === 'spotify' && !installed(env, KNOWN.spotify)) {
      var alt = installed(env, KNOWN['youtube music']) ? 'ytmusic' : 'youtube';
      env.confirm('Spotify isn\'t installed. Want me to open it in the Play Store? Say no and I\'ll use ' + NAME[alt] + ' instead.', function () { env.N.storePage(KNOWN.spotify); env.say('Here\'s Spotify in the Play Store. Tap Install, sign in once, and then ask me again.'); },
        function () { if (!spec.query && !spec.uri) { delete spec.app; spec.app = 'any'; } else { spec.app = alt; delete spec.uri; } go(); });
      return;
    }
    if (spec.uri && spec.app !== 'spotify') { delete spec.uri; spec.query = spec.query || 'liked songs'; }
    if (r.searchOnly && spec.app === 'spotify') { intent(env, { action: VIEW, data: 'spotify:search:' + enc(spec.query), pkg: KNOWN.spotify }); env.say('Searching Spotify for ' + spec.query + '.'); return; }
    go();
    function go() {
      var id = nid('m'); spec.say = env.where === 'mini';
      cbs[id] = function (d) {
        d.spec = spec; remember(d);
        if (d.via === 'not_installed') { offerStore(env, 'Spotify', KNOWN.spotify); return; }
        env.say(d.msg || (d.ok ? 'Playing.' : 'That didn\'t work.'));
        if (d.ok && env.N.mediaAccess && !env.N.mediaAccess() && !LS.getItem('pp_media_asked')) { LS.setItem('pp_media_asked', '1'); setTimeout(function () { env.say('Tip: allow Wonder Assistant\'s notification reader and I can see what\'s playing, shuffle, repeat and like songs, and control Spotify directly.', 'notifListener'); }, 2500); }
      };
      var what = spec.query || (spec.uri ? 'your liked songs' : '');
      if (env.where !== 'mini') env.note(what ? 'Starting ' + what + ' on ' + (NAME[spec.app] || 'your music app') + '…' : 'Resuming your music…');
      env.N.playMusic(id, JSON.stringify(spec));
    }
  }
  function media(env, r) {
    var arg = '', cmd = r.cmd;
    if (cmd === 'seek') arg = (r.rel >= 0 ? '+' : '-') + Math.abs(r.rel) * 1000;
    var res = J(env.N.mediaCmd(cmd, '', arg)) || {};
    if (!res.ok) {
      if (res.detail === 'unsupported') { env.say((res.app || 'This app') + ' doesn\'t let other apps change ' + (cmd === 'like' ? 'likes' : cmd) + '. Try it in the app' + (cmd === 'shuffle' || cmd === 'repeat' ? ', or say “in ' + (res.app || 'Spotify') + ' tap ' + cmd + '”.' : '.')); return; }
      if (res.detail === 'needs_access' || !res.access) { env.say('To ' + (cmd === 'seek' ? 'skip within a song' : cmd === 'like' ? 'like songs' : cmd + ' ') + ' I need the notification reader so I can reach the player.', 'notifListener'); return; }
      env.say(res.detail === 'nothing_playing' ? 'Nothing is playing right now.' : 'That didn\'t work.'); return;
    }
    if (cmd === 'seek') { env.say((r.rel >= 0 ? 'Skipped ahead ' : 'Back ') + Math.abs(r.rel) + ' seconds.'); return; }
    if (cmd === 'shuffle' || cmd === 'repeat') { setTimeout(function () { var n = J(env.N.nowPlaying('')) || {}; env.say((cmd === 'shuffle' ? 'Shuffle' : 'Repeat') + ' switched' + (n.app ? ' in ' + n.app : '') + '.'); }, 500); return; }
    env.say(MEDIA_SAY[cmd] || 'Okay.', null, true);
  }
  function nowPlaying(env, r) {
    var n = J(env.N.nowPlaying('')) || {};
    if (!n.access) { env.say('I need the notification reader to see what\'s playing.', 'notifListener'); return null; }
    if (!n.title) { env.say('Nothing is playing right now.'); return null; }
    if (r && r.ask === 'artist') env.say(n.artist ? 'That\'s ' + n.artist + (n.title ? ', “' + n.title + '”' : '') + '.' : 'I can see “' + n.title + '” but not who sings it.');
    else if (r) env.say((n.state === 'playing' ? 'Playing ' : 'Paused: ') + '“' + n.title + '”' + (n.artist ? ' by ' + n.artist : '') + (n.app ? ' on ' + n.app : '') + '.');
    return n;
  }
  function similar(env, r) {
    var n = J(env.N.nowPlaying('')) || {};
    if (!n.title && !n.artist) { if (!n.access) env.say('I need the notification reader to know what\'s playing.', 'notifListener'); else env.say('Nothing is playing, so I don\'t know what to match.'); return; }
    var app = n.pkg === KNOWN.spotify ? 'spotify' : n.pkg === KNOWN['youtube music'] ? 'ytmusic' : musicApp(env, '');
    // a collection (Liked Songs, a mix…) isn't a song: use the favourite or last artist instead
    if (/^(liked songs|your library|discover weekly|release radar|daily mix ?\d*|on repeat)$/i.test(n.title || '') || /^(you|spotify)$/i.test(n.artist || '')) {
      var fav = (favArtists()[0] || '');
      if (!fav) { env.say('That\'s a playlist, so I\'m not sure what to match. Tell me an artist or song.'); return; }
      playMusic(env, { query: fav + ' radio', focus: 'playlist', app: app }); return;
    }
    if (r.byArtist && n.artist) playMusic(env, { query: n.artist, focus: 'artist', artist: n.artist, app: app });
    else playMusic(env, { query: (n.title ? n.title + ' ' : '') + (n.artist || '') + ' radio', focus: 'playlist', app: app });
  }

  // ---- messaging apps
  function im(env, r) {
    var pkg = MSG[r.app], label = NAME[r.app] || r.app;
    if (!installed(env, pkg)) { offerStore(env, label, pkg); return; }
    if (!env.contacts) { env.full(); return; }
    env.contacts(function (cs) {
      var who = r.contact, msg = r.message;
      if (!who && r.rest) { var sp = P.splitContactMessage(r.rest, cs); who = sp.contact; msg = sp.message; }
      if (!who) { env.say('Who should I message on ' + label + '?'); return; }
      var m = P.matchContact(who, cs); if (!m.length) { env.say('I couldn\'t find ' + who + ' in your contacts.'); return; }
      var ct = m[0];
      var send = function (text) {
        text = env.origCase ? env.origCase(text) : text;
        env.confirm('Send on ' + label + ' to ' + ct.name + ': “' + text + '”?', function () {
          var nav = a11yOn(env);
          if (r.app === 'whatsapp') {
            var res = intent(env, B.whatsapp(ct.number, text));
            if (!res.ok) { env.say('I couldn\'t open WhatsApp.'); return; }
            if (!nav) { env.say('Your WhatsApp message to ' + ct.name + ' is ready. Tap send. (Turn on Voice navigation and I can press send for you.)'); return; }
            screen(env, { do: 'tap', target: 'send', confirmed: true, wait: 9000, scroll: false }, function (d) { env.say(d.ok ? 'Sent on WhatsApp to ' + ct.name + '.' : 'It\'s ready in WhatsApp but I couldn\'t press send. Tap send.'); if (d.ok && env.logAction) env.logAction('apps', 'WhatsApp to ' + ct.name + ': “' + text + '”'); });
            return;
          }
          var r2 = intent(env, B.share(pkg, text));
          if (!r2.ok) { env.say('I couldn\'t open ' + label + '.'); return; }
          if (!nav) { env.say('I opened ' + label + ' with your message. Pick ' + ct.name + ' and tap send.'); return; }
          screen(env, { do: 'tap', target: ct.name.split(' ')[0], wait: 7000, scroll: false }, function (d) {
            if (!d.ok) { env.say('Pick ' + ct.name + ' in ' + label + ' and tap send.'); return; }
            screen(env, { do: 'tap', target: 'send', confirmed: true, wait: 6000, scroll: false }, function (d2) { env.say(d2.ok ? 'Sent on ' + label + ' to ' + ct.name + '.' : 'It\'s ready in ' + label + '. Tap send.'); });
          });
        });
      };
      if (!msg) env.ask('What should the ' + label + ' message to ' + ct.name + ' say?', send); else send(msg);
    });
  }

  // ---- agent
  var NATIVE_IN = { play_query: 1, watch_video: 1, im: 1, navigate: 1, email: 1, timer: 1, alarm: 1, calendar: 1, camera: 1, media: 1, now_playing: 1 };
  function agent(env, r) {
    var apps = env.apps(), best = null;
    (r.cands || []).forEach(function (c) { var s = P.appScores(c.app, apps)[0], al = aliases()[c.app]; if (al) s = { app: apps.filter(function (a) { return a.pkg === al; })[0], score: 101 }; if (s && s.app && (!best || s.score > best.score)) best = { app: s.app, score: s.score, goal: c.goal, name: c.app }; });
    if (!best) {
      var c0 = (r.cands || [])[0] || {}, known = null;
      (r.cands || []).forEach(function (c) { if (!known && KNOWN[c.app]) known = c; });
      if (known) { offerStore(env, known.app.replace(/\b\w/g, function (x) { return x.toUpperCase(); }), KNOWN[known.app]); return true; }
      if (r.weak) return false;
      env.say('I couldn\'t find an app called ' + c0.app + '.'); return true;
    }
    var g = P.parse(best.goal, new Date()), pk = best.app.pkg;
    // things Wonder Assistant does better directly
    if (g.intent === 'play_query' || (g.intent === 'search' && /spotify|music/.test(pk))) { if (/spotify/.test(pk)) g.app = 'spotify'; else if (/youtube\.music/.test(pk)) g.app = 'ytmusic'; else if (/youtube/.test(pk)) { exec({ intent: 'watch_video', query: g.query, app: 'youtube' }, env); return true; } if (g.intent === 'search') g = { intent: 'play_query', query: g.query, app: 'spotify', searchOnly: true }; playMusic(env, g); return true; }
    if (g.intent === 'search' && /youtube/.test(pk)) { exec({ intent: 'watch_video', query: g.query, app: 'youtube', searchOnly: true }, env); return true; }
    if (g.intent === 'search' && /chrome|browser|firefox|opera|brave|edge/.test(pk)) { if (intent(env, B.chromeSearch(g.query, pk)).ok) env.say('Searching for ' + g.query + ' in ' + best.app.label + '.'); else env.say('I couldn\'t open ' + best.app.label + '.'); return true; }
    if (g.intent === 'text' && MSG[Object.keys(MSG).filter(function (k) { return MSG[k] === pk; })[0]]) { g.intent = 'im'; g.app = Object.keys(MSG).filter(function (k) { return MSG[k] === pk; })[0]; im(env, g); return true; }
    if (g.intent === 'navigate' && /waze/.test(pk)) { g.app = 'waze'; exec(g, env); return true; }
    if (NATIVE_IN[g.intent] && g.intent !== 'play_query' && !/^(media|now_playing)$/.test(g.intent)) { if (exec(g, env)) return true; }
    if (!a11yOn(env)) { open(env, best.app); needNav(env, 'doing things inside ' + best.app.label); return true; }
    var id = nid('g'); lastEnv = env;
    cbs[id] = function (d) { if (env.src === 'typed' || env.where === 'main') env.note(d.msg); if (d.ok && env.logAction) env.logAction('apps', 'In ' + best.app.label + ': ' + best.goal + ' — ' + d.msg); };
    env.note('Working in ' + best.app.label + ': ' + best.goal + '…');
    env.N.agentRun(id, best.goal, pk, env.src === 'typed' ? 'typed' : 'voice');
    return true;
  }

  // ---- screen step in the current app
  function screenStep(env, r) {
    if (!a11yOn(env)) { needNav(env, 'tapping and typing in other apps'); return; }
    var spec = { do: r.do };
    if (r.target) spec.target = r.target; if (r.nth) spec.nth = r.nth; if (r.dir) spec.dir = r.dir; if (r.on != null) spec.on = r.on;
    if (r.do === 'type') { spec.text = env.origCase ? env.origCase(r.value, true) : r.value; spec.field = r.field || ''; spec.enter = !!r.enter; }
    if (r.do === 'toggle' && r.weak) { if (env.where === 'main') spec.do = 'settings_toggle'; else spec.orSettings = true; }
    var risky = /\b(send|buy|pay|purchase|order|checkout|post|publish|tweet|share|delete|remove|erase|uninstall|transfer|subscribe)\b/i.test((spec.target || '') + ' ' + (spec.enter ? spec.text : ''));
    var run = function (confirmed) {
      if (confirmed) spec.confirmed = true;
      if (env.where === 'main' && spec.do !== 'settings_toggle') { env.toBack(); screen(env, { do: 'wait', ms: 900 }); }
      screen(env, spec, function (d) {
        if (d.needsConfirm) { env.confirm(d.msg, function () { run(true); }); return; }
        if (d.msg === 'off') { needNav(env, 'that'); return; }
        if (spec.do === 'read') { env.say(d.msg); return; }
        env.say(d.msg || (d.ok ? 'Done.' : 'That didn\'t work.'), null, d.ok && env.where === 'mini');
      });
    };
    if (risky) env.confirm('Should I ' + (spec.do === 'type' ? 'type “' + spec.text + '” and press enter' : 'tap “' + spec.target + '”') + '?', function () { run(true); }); else run(false);
  }

  /** Taught commands that tap/type run in order on the Java queue (each step waits for its screen). → true when handled */
  function runSteps(steps, env, run1) {
    var parsed = steps.map(function (x) { return P.parse(x, new Date()); });
    if (!parsed.some(function (r) { return r.intent === 'screen'; })) return false;
    if (!a11yOn(env)) { needNav(env, 'that command (it taps and types in apps)'); return true; }
    var apps = env.apps(), id = null;
    parsed.forEach(function (r, i) {
      if (r.intent === 'open_app') { var a = resolveApp(r.app, apps).app; if (a) { screen(env, { do: 'open', pkg: a.pkg }); return; } }
      if (r.intent === 'screen') { var sp = { do: r.do, target: r.target, nth: r.nth, dir: r.dir, on: r.on, field: r.field || '', enter: !!r.enter, wait: 6000, confirmed: false }; if (r.do === 'type') sp.text = r.value; if (i === parsed.length - 1) { id = nid('s'); cbs[id] = function (d) { if (d.needsConfirm) env.confirm(d.msg, function () { sp.confirmed = true; screen(env, sp, function (d2) { env.say(d2.msg); }); }); else env.say(d.ok ? 'Done.' : d.msg); }; env.N.screenAct(id, JSON.stringify(sp)); } else screen(env, sp, function (d) { if (d.needsConfirm) env.confirm(d.msg, function () { sp.confirmed = true; screen(env, sp); }); }); return; }
      setTimeout(function () { run1(steps[i]); }, i * 300);
    });
    if (env.where === 'main') setTimeout(function () { env.toBack(); }, 400);
    return true;
  }

  // ---- the executor
  function exec(r, env) {
    lastEnv = env;
    var N = env.N, res, a;
    if (!N.mediaCmd && /^(media|now_playing|play_similar|play_query)$/.test(r.intent)) return false; // older bridge
    if (!N.intent && r.intent !== 'open_app') return false;
    switch (r.intent) {
      case 'open_app': {
        if (/^settings?$/.test(r.app)) return false;
        var ra = resolveApp(r.app, env.apps());
        if (ra.app) { if (open(env, ra.app)) env.say('Opening ' + ra.app.label + '.', null, true); else env.say('I couldn\'t open ' + ra.app.label + '.'); return true; }
        if (ra.choices) { env.ask('Which one: ' + ra.choices[0].label + ' or ' + ra.choices[1].label + '?', function (ans) { var c = pickChoice(ans, ra.choices); if (!c) { env.say('Okay, never mind.'); return; } learnAlias(r.app, c.pkg); open(env, c); env.say('Opening ' + c.label + '. I\'ll remember that “' + r.app + '” means ' + c.label + '.'); }); return true; }
        if (r.alt === 'email') { if (intent(env, B.email('', '', '')).ok) { env.say('Opening your email.'); return true; } }
        if (ra.missing) { offerStore(env, r.app.replace(/\b\w/g, function (x) { return x.toUpperCase(); }), ra.missing); return true; }
        env.say('I couldn\'t find an app called ' + r.app + '.'); return true;
      }
      case 'play_query': if (r.resume && !r.app) { playMusic(env, { resume: true }); return true; } playMusic(env, r); return true;
      case 'media':
        if (r.cmd === 'play') { var m0 = J(N.mediaCmd('play', '', '')) || {}; if (!m0.ok && m0.via === 'none') { playMusic(env, { resume: true }); return true; } env.say('Playing.', null, true); return true; }
        media(env, r); return true;
      case 'now_playing': nowPlaying(env, r); return true;
      case 'play_similar': similar(env, r); return true;
      case 'im': im(env, r); return true;
      case 'email': {
        res = intent(env, B.email(r.to, r.subject, r.body));
        if (!res.ok) { env.say('I didn\'t find an email app.'); return true; }
        env.say('Your email' + (r.to ? ' to ' + r.to : '') + ' is ready. ' + (r.to && !/@/.test(r.to) ? 'Add ' + r.to + '\'s address, check it' : 'Check it') + ' and tap send.');
        return true;
      }
      case 'camera': {
        res = intent(env, B.camera(r.mode, r.selfie));
        if (!res.ok) { env.say('I couldn\'t find a camera app.'); return true; }
        if (!a11yOn(env)) { env.say('Camera\'s open. Tap the ' + (r.mode === 'video' ? 'record' : 'shutter') + ' button.'); return true; }
        screen(env, { do: 'wait', ms: 1800 });
        screen(env, { do: 'tap', target: r.mode === 'video' ? 'start recording|record video|record|video shutter|shutter' : 'shutter|take photo|take picture|capture|camera shutter', min: 7, wait: 5000, scroll: false }, function (d) {
          env.say(d.ok ? (r.mode === 'video' ? 'I tapped record. Say “stop recording” when you\'re done.' : 'I tapped the shutter.') : 'Camera\'s open' + (d.msg && /can.t find/.test(d.msg) ? ', but I don\'t see the shutter yet (maybe a setup screen)' : '') + '. Tap the ' + (r.mode === 'video' ? 'record' : 'shutter') + ' button.');
          if (d.ok && r.mode === 'video') LS.setItem('pp_rec', String(Date.now()));
        });
        return true;
      }
      case 'calendar': {
        var add = function (c) {
          res = intent(env, B.calendar(c.title, c.start, c.allDay));
          if (!res.ok) { env.say('I didn\'t find a calendar app.'); return; }
          var when = c.start ? (c.allDay ? new Date(c.start).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }) : new Date(c.start).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })) : '';
          if (!a11yOn(env)) { env.say('Here\'s “' + (c.title || 'your event') + '”' + (when ? ' on ' + when : '') + '. Check it and tap Save.'); return; }
          screen(env, { do: 'tap', target: 'save|done', wait: 7000, scroll: false }, function (d) { env.say(d.ok ? 'Added “' + (c.title || 'event') + '”' + (when ? ' on ' + when : '') + ' to your calendar.' : 'Here\'s “' + (c.title || 'your event') + '”. Check it and tap Save.'); });
        };
        if (!r.title) { env.ask('What\'s the event?', function (t) { var c = P.calWhen(t, new Date()); if (r.start) { c.start = r.start; c.allDay = r.allDay; } add(c); }); return true; }
        add(r); return true;
      }
      case 'install': {
        var k = String(r.app).toLowerCase(), pk = KNOWN[k];
        var have = resolveApp(k, env.apps()).app;
        if (have && P.appScores(k, [have])[0].score >= 85) { env.say(have.label + ' is already installed. Say “open ' + have.label + '”.'); return true; }
        if (pk ? N.storePage(pk) : (intent(env, B.storeSearch(r.app)).ok || intent(env, B.storeWeb(r.app)).ok)) env.say('Here\'s ' + r.app + ' in the Play Store. Tap Install. I won\'t install or buy anything by myself.');
        else env.say('I couldn\'t open the Play Store.');
        return true;
      }
      case 'ride': {
        var isU = r.app !== 'lyft', pkg = isU ? KNOWN.uber : KNOWN.lyft;
        if (!installed(env, pkg)) { if (isU) { intent(env, B.uberWeb(r.place)); env.say('Uber isn\'t installed, so I opened Uber on the web' + (r.place ? ' with ' + r.place + ' as the destination' : '') + '. You confirm the ride there.'); } else offerStore(env, 'Lyft', pkg); return true; }
        intent(env, isU ? B.uber(r.place) : B.lyft(r.place));
        env.say('Opening ' + (isU ? 'Uber' : 'Lyft') + (r.place ? ' to ' + r.place : '') + '. Check the price and confirm the ride yourself; I won\'t book it.');
        return true;
      }
      case 'watch_video': {
        var app = String(r.app || 'youtube').toLowerCase();
        if (app === 'netflix') { if (installed(env, KNOWN.netflix)) intent(env, B.netflix(r.query)); else { offerStore(env, 'Netflix', KNOWN.netflix); return true; } env.say('Searching Netflix for ' + r.query + '.'); return true; }
        if (app === 'youtube music') { playMusic(env, { query: r.query, app: 'ytmusic' }); return true; }
        if (app !== 'youtube') { intent(env, B.webVideo(r.query, app)); env.say('Looking up ' + r.query + ' on ' + app + '.'); return true; }
        var yt = installed(env, KNOWN.youtube) && intent(env, B.youtube(r.query)).ok;
        if (!yt) intent(env, B.youtubeWeb(r.query));
        if (r.searchOnly || !yt || !a11yOn(env)) { env.say('Here\'s ' + r.query + ' on YouTube.'); return true; }
        screen(env, { do: 'wait', ms: 2500 });
        screen(env, { do: 'nth', nth: 1 }, function (d) { env.say(d.ok ? 'Playing the top result for ' + r.query + '.' : 'Here are the results for ' + r.query + '.'); });
        return true;
      }
      case 'navigate':
        if (r.app === 'waze') { if (installed(env, KNOWN.waze)) intent(env, B.waze(r.place)); else intent(env, { action: VIEW, data: 'https://waze.com/ul?q=' + enc(r.place) + '&navigate=yes' }); env.say('Starting Waze to ' + r.place + '.'); return true; }
        return false;
      case 'settings_page': {
        var sp = B.settings(r.page);
        if (sp && intent(env, sp).ok) { env.say('Opening ' + r.page + ' settings.', null, true); return true; }
        if (a11yOn(env)) { screen(env, { do: 'settings_open', target: r.page }, function (d) { env.say(d.ok ? d.msg : 'I opened Settings but couldn\'t find ' + r.page + '.'); }); return true; }
        intent(env, { action: 'android.settings.SETTINGS' }); env.say('Opening Settings. Look for ' + r.page + '.'); return true;
      }
      case 'screen':
        if (r.weak && !a11yOn(env)) return false;
        screenStep(env, r); return true;
      case 'agent': return agent(env, r);
      case 'agent_stop': N.agentStop(); env.say('Stopped.'); return true;
      case 'watch': {
        if (!r.on) {
          var stt = J(N.agentState()) || {};
          if (!stt.recording && LS.getItem('pp_rec') && Date.now() - +LS.getItem('pp_rec') < 3600000) { LS.setItem('pp_rec', ''); screen(env, { do: 'tap', target: 'stop|stop recording|shutter', wait: 2500, scroll: false }, function (d) { env.say(d.ok ? 'Recording stopped.' : 'Tap stop in the camera.'); }); return true; }
          if (!stt.recording) { env.say('I wasn\'t watching anything.'); return true; }
          N.watchStop(); return true;
        }
        if (!N.watchStart()) { needNav(env, 'watching and learning'); return true; }
        env.say('I\'m watching. Go to the app and do the steps. Then tap Done on the bar at the top, or say “stop watching”. I don\'t record passwords.');
        if (env.where === 'main') setTimeout(function () { env.toBack(); }, 2200);
        return true;
      }
    }
    return false;
  }
  /** The "watch me" recording finished: name it and save it as a taught command. */
  function watchDone(env, stepsJson, save) {
    var steps = (J(stepsJson) || []).filter(Boolean);
    if (!steps.length) { env.say('I didn\'t see any taps or typing, so there\'s nothing to save.'); return; }
    env.ask('I saw ' + steps.length + ' step' + (steps.length === 1 ? '' : 's') + ': ' + steps.slice(0, 6).join(', then ') + (steps.length > 6 ? ' …' : '') + '. What should I call this command?', function (name) {
      name = String(name || '').replace(/^(?:call it|name it|let'?s call it)\s+/i, '').replace(/[“”"]/g, '').trim();
      if (!name || /^(no|nope|never ?mind|cancel)$/i.test(name)) { env.say('Okay, I didn\'t save it.'); return; }
      save(name, steps);
    });
  }

  var api = { exec: exec, onEvent: onEvent, runSteps: runSteps, watchDone: watchDone, resolveApp: resolveApp, pickChoice: pickChoice, learnAlias: learnAlias, B: B, KNOWN: KNOWN, digits: digits, favArtists: favArtists, remember: remember, musicApp: musicApp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PPApps = api;
})(this);
