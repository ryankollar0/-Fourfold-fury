/* 2.1 "search the web without the app opened": turns a web look-up (WebTools.lookup, fetched by the service) into a short spoken answer,
   a caption and follow-ups ("tell me more", "open that", "what about tomorrow"). Pure functions: used by mini.js (panel + headless engine). */
(function (root) {
  'use strict';
  var W = {};
  function norm(t) { return String(t || '').toLowerCase().replace(/[“”"]/g, '').replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim(); }
  function host(u) { var m = /^https?:\/\/(?:www\.|m\.)?([^\/?#]+)/.exec(u || ''); return m ? m[1] : ''; }
  function sentences(t) { return (String(t || '').replace(/\s+/g, ' ').trim().match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || []).map(function (s) { return s.trim(); }).filter(Boolean); }
  function firstN(t, n, max) { var s = sentences(t), out = ''; for (var i = 0; i < s.length && i < n; i++) { if (out && (out + ' ' + s[i]).length > (max || 260)) break; out += (out ? ' ' : '') + s[i]; } return { text: out || String(t || '').slice(0, max || 260), rest: s.slice(Math.max(1, sentences(out).length)) }; }
  function cleanTitle(t) { return String(t || '').replace(/\s+[-|–]\s+[^-|–]{2,40}$/, '').trim(); }
  function titleCase(t) { return String(t).replace(/\b[a-z]/g, function (x) { return x.toUpperCase(); }); }
  function speakable(t) { return String(t || '').replace(/https?:\/\/\S+/g, '').replace(/[*_#`>•]+/g, '').replace(/°([FC])\b/g, ' degrees').replace(/\s+/g, ' ').trim(); }
  W.host = host; W.sentences = sentences; W.speakable = speakable;

  var WEATHER = /\b(weather|forecast|temperature|how (hot|cold|warm)|(going to|gonna|will it) (rain|snow)|raining|snowing|umbrella|sunny)\b/;
  var NEWS = /\b(news|headlines?)\b/;
  var DAYS = { today: 0, tonight: 0, now: 0, 'right now': 0, tomorrow: 1, 'day after tomorrow': 2 };

  /** What kind of look-up: {kind: 'weather'|'news'|'web', q, place?, day?, rainQ?} */
  W.classify = function (text, r) {
    var raw = String(text || '').replace(/^(?:hey|ok|okay)?\s*pilot[,!.]?\s*/i, '').trim(), s = norm(raw);
    var q = r && r.intent === 'search' && r.query && !r.fallback && !r.weather ? String(r.query) : raw;
    q = q.replace(/^(?:can you |could you |please )?(?:search(?: the web| online| google)?|google|look up|lookup|find online|web search)\s+(?:for\s+|about\s+)?/i, '').replace(/[?!.]+$/, '').trim();
    if ((r && r.weather) || WEATHER.test(s)) {
      var day = 0; Object.keys(DAYS).forEach(function (k) { if (new RegExp('\\b' + k + '\\b').test(s)) day = Math.max(day, DAYS[k]); });
      var m = /\b(?:in|for|at|near)\s+([a-z][a-z .'\-]*?)(?:\s+(?:today|tonight|tomorrow|this week(?:end)?|right now|now|later|like|going to be))*\s*$/i.exec(raw.replace(/[?!.]+$/, ''));
      var place = m && !/^(the|a|my|this|here|today|tomorrow)\b/i.test(m[1]) ? titleCase(m[1].trim()) : '';
      return { kind: 'weather', q: place, place: place, day: day, rainQ: /\b(rain|snow|umbrella)\b/.test(s), week: /\b(week|weekend|next few days)\b/.test(s) };
    }
    if (NEWS.test(s)) {
      var t = s.replace(/\b(what'?s|what is|what are|tell me|give me|read me|the|latest|top|today'?s?|news|headlines?|any|in|on|about|for|me|some|is there)\b/g, ' ').replace(/\s+/g, ' ').trim();
      return { kind: 'news', q: t, topic: t };
    }
    return { kind: 'web', q: q || raw };
  };
  W.lookingLine = function (c) {
    if (c.kind === 'weather') return 'Checking the weather' + (c.place ? ' in ' + c.place : '') + '.';
    if (c.kind === 'news') return c.topic ? 'Checking the news on ' + c.topic + '.' : 'Getting the headlines.';
    return 'Looking up ' + (c.q.length > 60 ? 'that' : c.q) + '.';
  };
  W.errorLine = function (res, c) {
    var e = res && res.error;
    if (e === 'offline') return 'I can\'t reach the internet right now. Check Wi-Fi or mobile data, then ask me again.';
    if (e === 'timeout') return 'The search took too long, so I stopped. Please try again in a moment.';
    if (e) return 'I couldn\'t get ' + (c && c.kind === 'weather' ? 'the weather' : 'search results') + ' right now. Please try again later.';
    return c && c.kind === 'weather' ? 'I couldn\'t find the weather' + (c.place ? ' for ' + c.place : '') + '.' : 'I couldn\'t find anything about ' + ((c && c.q) || 'that') + '.';
  };

  function weatherLine(w, c) {
    var where = w.place || w.area || '', u = '°' + (w.unit || 'F'), days = w.days || [], d = days[Math.min(c.day || 0, days.length - 1)] || {};
    var inP = where ? ' in ' + where : '';
    var rain = function (x) { var p = +x.rain || 0, sn = +x.snow || 0; if (sn >= 20) return sn + '% chance of snow'; if (p >= 20) return p + '% chance of rain'; return c.rainQ ? 'no rain expected' : ''; };
    var main;
    if (!c.day) {
      var feels = +w.feels, temp = +w.temp;
      main = 'Right now' + inP + ' it\'s ' + w.temp + u + ' and ' + String(w.desc || 'clear').toLowerCase() + (isFinite(feels) && isFinite(temp) && Math.abs(feels - temp) >= 4 ? ', feels like ' + w.feels + u : '') + '.';
      if (d.max) { var r0 = rain(d); main += ' Today: high ' + d.max + u + ', low ' + d.min + u + (r0 ? ', ' + r0 : '') + '.'; }
    } else {
      var lbl = c.day === 1 ? 'Tomorrow' : 'The day after tomorrow', r1 = rain(d);
      main = lbl + inP + ': ' + (d.desc ? String(d.desc).toLowerCase() + ', ' : '') + 'high ' + d.max + u + ', low ' + d.min + u + (r1 ? ', ' + r1 : '') + '.';
    }
    var more = days.slice((c.day || 0) + 1).map(function (x, i) { var r2 = rain(x), lb = (c.day || 0) + i + 1 === 1 ? 'Tomorrow' : 'After that'; return lb + ': ' + (x.desc ? String(x.desc).toLowerCase() + ', ' : '') + 'high ' + x.max + u + ', low ' + x.min + u + (r2 ? ', ' + r2 : '') + '.'; });
    if (c.week && more.length) { main += ' ' + more.join(' '); more = []; }
    return { say: main, show: main, more: more };
  }
  function newsLines(news, topic) {
    var t = news.map(function (x) { return cleanTitle(x.title); });
    var head = topic ? 'Latest on ' + topic + ': ' : 'Top headlines: ';
    var top = t.slice(0, 3).join('. ') + '.';
    return { say: head + top, show: head + '\n' + news.slice(0, 3).map(function (x) { return '• ' + cleanTitle(x.title) + (x.source ? ' (' + x.source + ')' : ''); }).join('\n'),
      more: t.slice(3).map(function (x, i) { return (i === 0 ? 'Also: ' : '') + x + '.'; }), url: news[0] && news[0].url };
  }
  var FRESH = /\b(today|tonight|yesterday|latest|current(ly)?|right now|this (week|month|year)|score|who won|winner|price|stock|open now|hours|20[2-3]\d)\b/;

  /** {say, show, more: [next chunks for "tell me more"], url: results page, open: best single link, source} */
  W.answer = function (res, c) {
    res = res || {}; c = c || { kind: 'web', q: res.query || '' };
    var out = null, url = res.url || '';
    if (c.kind === 'weather' && res.weather) out = weatherLine(res.weather, c);
    else if ((c.kind === 'news' || FRESH.test(norm(c.q))) && res.news && res.news.length) { out = newsLines(res.news, c.kind === 'news' ? c.topic : ''); out.open = out.url; }
    else {
      var results = res.results || [], fresh = FRESH.test(norm(c.q)), extra = [];
      results.slice(0, 4).forEach(function (x) { if (x.snippet) extra.push(host(x.url) + ': ' + firstN(x.snippet, 1, 200).text); });
      if (res.answer) { var a = firstN(res.answer, 2); out = { say: a.text, show: a.text, more: a.rest.slice(0, 4).concat(extra), open: /^https?:/.test(res.answerSource || '') ? res.answerSource : '', source: host(res.answerSource) || 'DuckDuckGo' }; }
      else if (res.wiki && !(fresh && results.length)) { var wk = firstN(res.wiki.extract, 2); out = { say: wk.text, show: wk.text, more: wk.rest.slice(0, 4).concat(extra), open: res.wiki.url, source: 'Wikipedia' }; }
      else if (results.length) {
        var r0 = results[0], sn = firstN(r0.snippet, 2, 240).text;
        out = { say: (sn || r0.title), show: cleanTitle(r0.title) + ': ' + sn, more: results.slice(1, 5).map(function (x) { return host(x.url) + ' says: ' + firstN(x.snippet || x.title, 1, 200).text; }), open: r0.url, source: host(r0.url) };
        if (res.wiki) out.more.push(firstN(res.wiki.extract, 2).text);
      } else if (res.news && res.news.length) { out = newsLines(res.news, ''); out.open = out.url; }
    }
    if (!out) return null;
    out.url = url || out.url || out.open || '';
    if (!out.open) out.open = out.url;
    out.say = speakable(out.say);
    if (out.source) out.show += '\n— ' + out.source;
    out.show += '\nSay “tell me more” or “open that”.';
    return out;
  };

  var MORE = /^(?:(?:ok(?:ay)?|and|so|yes|yeah|please)[, ]+)?(?:tell me more|more|go on|continue|keep going|what else|anything else|more (?:details|info|information)|say more|read more|read me more|more about (?:that|it)|and then|next)(?: please)?$/;
  var OPEN = /^(?:(?:ok(?:ay)?|yes|yeah|please)[, ]+)?(?:open (?:that|it|this|them|those|the (?:results?|link|page|article|story|site|website|search|first (?:one|result|link)))|open (?:that|it) (?:up|in (?:the |my )?browser)|show (?:me )?(?:that|it|the results?|the page|the article|more on (?:my )?screen)|open results|see (?:the )?results)(?: please)?$/;
  W.isMore = function (t) { return MORE.test(norm(t)); };
  W.isOpen = function (t) { return OPEN.test(norm(t)); };
  /** "what about tomorrow" right after a weather answer → new classify */
  W.weatherFollow = function (t, prev) {
    if (!prev || prev.kind !== 'weather') return null; var s = norm(t);
    var m = /^(?:and |ok(?:ay)? )?(?:what|how) about (today|tonight|tomorrow|the day after tomorrow|(?:in |for )?([a-z][a-z .'\-]+))$/.exec(s) || /^(?:and )?(tomorrow|today)$/.exec(s);
    if (!m) return null;
    var c = { kind: 'weather', q: prev.place, place: prev.place, day: 0, rainQ: prev.rainQ };
    if (DAYS[m[1]] !== undefined) c.day = DAYS[m[1]]; else if (m[1] === 'the day after tomorrow') c.day = 2; else { c.place = c.q = (m[2] || m[1]).replace(/^(in|for) /, '').replace(/\b[a-z]/g, function (x) { return x.toUpperCase(); }); c.day = prev.day || 0; }
    return c;
  };
  root.PPWeb = W;
})(this);
