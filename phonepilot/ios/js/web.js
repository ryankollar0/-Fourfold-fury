/* On-device web lookups where CORS allows (Wikipedia). Otherwise open a search page. */
(function (root) {
  'use strict';

  function wiki(q) {
    var url = 'https://en.wikipedia.org/w/api.php?origin=*&action=opensearch&limit=1&namespace=0&format=json&search=' + encodeURIComponent(q);
    return fetch(url).then(function (r) { return r.json(); }).then(function (arr) {
      var title = arr && arr[1] && arr[1][0], snip = arr && arr[2] && arr[2][0], link = arr && arr[3] && arr[3][0];
      if (!title) return null;
      if (snip && snip.length > 40) return { title: title, text: snip, url: link, source: 'Wikipedia' };
      var sum = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title);
      return fetch(sum).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (!j) return { title: title, text: snip || title, url: link, source: 'Wikipedia' };
        return { title: j.title || title, text: j.extract || snip || title, url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || link, source: 'Wikipedia' };
      });
    }).catch(function () { return null; });
  }

  function ddg(q) {
    var url = 'https://api.duckduckgo.com/?q=' + encodeURIComponent(q) + '&format=json&no_redirect=1&no_html=1';
    return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j) return null;
      var text = j.AbstractText || (j.RelatedTopics && j.RelatedTopics[0] && j.RelatedTopics[0].Text) || '';
      var href = j.AbstractURL || (j.RelatedTopics && j.RelatedTopics[0] && j.RelatedTopics[0].FirstURL) || '';
      if (!text) return null;
      return { title: j.Heading || q, text: text, url: href, source: j.AbstractSource || 'DuckDuckGo' };
    }).catch(function () { return null; });
  }

  function lookup(q) {
    q = String(q || '').trim();
    if (!q) return Promise.resolve(null);
    return wiki(q).then(function (w) { return w || ddg(q); });
  }

  /* 1.1: several sources for "… with sources": Wikipedia full-text search (top 2 summaries) + DuckDuckGo instant answer */
  function wikiSearch(q) {
    var url = 'https://en.wikipedia.org/w/api.php?origin=*&action=query&list=search&srlimit=2&format=json&srsearch=' + encodeURIComponent(q);
    return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var titles = ((j && j.query && j.query.search) || []).map(function (x) { return x.title; });
      return Promise.all(titles.map(function (t) {
        return fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t)).then(function (r) { return r.ok ? r.json() : null; }).then(function (s) {
          return s && s.extract ? { title: s.title || t, text: s.extract, url: (s.content_urls && s.content_urls.desktop && s.content_urls.desktop.page) || ('https://en.wikipedia.org/wiki/' + encodeURIComponent(t)), source: 'Wikipedia' } : null;
        }).catch(function () { return null; });
      }));
    }).catch(function () { return []; });
  }
  function search(q) {
    q = String(q || '').trim();
    if (!q) return Promise.resolve([]);
    return Promise.all([wikiSearch(q), ddg(q)]).then(function (r) {
      var out = [], seen = {};
      (r[0] || []).concat([r[1]]).forEach(function (h) { if (h && h.text && !seen[h.url]) { seen[h.url] = 1; out.push(h); } });
      return out;
    });
  }

  function searchUrl(q) { return 'https://duckduckgo.com/?q=' + encodeURIComponent(q); }

  function sayFor(hit, q) {
    if (!hit) return null;
    var t = String(hit.text || '').replace(/\s+/g, ' ').trim();
    if (t.length > 420) t = t.slice(0, 400).replace(/\s+\S*$/, '') + '…';
    return t + (hit.source ? ' (from ' + hit.source + ')' : '');
  }

  root.WonderWeb = { lookup: lookup, search: search, wikiSearch: wikiSearch, wiki: wiki, ddg: ddg, searchUrl: searchUrl, sayFor: sayFor };
})(typeof window !== 'undefined' ? window : this);
