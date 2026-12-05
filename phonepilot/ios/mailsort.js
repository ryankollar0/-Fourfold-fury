/* Wonder Assistant 2.6 — "Make it able to decipher which emails to keep and delete automatically, have it check with the user
 * before getting rid of emails". This file sorts scanned inbox mail into Keep vs "suggest Trash" with a reason for each,
 * using rules (contacts, people you've written to, replies, receipts, banking, security codes, calendar invites, list /
 * bulk headers, social sites, spam phrases, old automated mail), the user's learned sender rules ("always keep from X"),
 * and optionally the on-device AI for mail the rules aren't sure about (AI picks are left unticked). It never deletes:
 * the native side (Mail.java) only moves mail to Trash after the user confirms ("delete them", the review screen, or the
 * notification button), and "undo" moves it back. Runs in the full app, the mini panel / bubble, the background engine
 * and in node for tests. */
(function (root) {
  'use strict';
  var M = {};
  var DAY = 86400000;
  M.CATS = {
    promo: ['promotion', 'promotions'], newsletter: ['newsletter', 'newsletters'], social: ['social notification', 'social notifications'],
    spam: ['spam-like email', 'spam-like emails'], auto: ['old automated email', 'old automated emails'], bulk: ['mailing-list email', 'mailing-list emails'],
    oldcode: ['old security code', 'old security codes'], rule: ['email you said to always delete', 'emails you said to always delete'], ai: ['maybe (the on-device AI)', 'maybes (the on-device AI)']
  };
  var SOCIAL_DOM = /(^|\.)(facebookmail\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|tiktok\.com|pinterest\.com|reddit\.com|redditmail\.com|nextdoor\.com|quora\.com|snapchat\.com|discord\.com|tumblr\.com|threads\.net|meetup\.com|strava\.com)$/;
  var BANK_DOM = /(^|\.)(chase\.com|bankofamerica\.com|bofa\.com|wellsfargo\.com|citi\.com|citibank\.com|capitalone\.com|americanexpress\.com|aexp\.com|discover\.com|usbank\.com|pnc\.com|schwab\.com|fidelity\.com|vanguard\.com|paypal\.com|venmo\.com|ally\.com|sofi\.com|chime\.com|navyfederal\.org|tdbank\.com|irs\.gov)$/;
  var RX = {
    social: /\b(liked your|commented on|new follower|started following|mentioned you|tagged you|friend request|people you may know|new connection|endorsed you|reacted to|see what you missed|you have \d+ new notifications?|notifications? you('ve)? missed|wants to connect|viewed your profile)\b/,
    spam: /\b(you('ve| have)? won|winner|claim your (prize|reward|gift)|lottery|act now|urgent(ly)? (action|response|reply) (required|needed)|bitcoin (opportunity|profit)|crypto (opportunity|investment|profit)|inheritance|beneficiary|next of kin|100% free|risk[- ]free|miracle|lose \d+ (lbs|pounds)|viagra|casino|hot singles|congratulations!? you('ve| have)? been selected|your account will be (suspended|closed) unless)\b/,
    security: /\b(verification code|security code|one[- ]time (code|password|passcode)|passcode|sign[- ]in (code|attempt|alert)|login (code|attempt|alert)|new (sign[- ]in|login)|2-step|two[- ]factor|verify your (email|account|identity)|confirm your (email|account)|password reset|reset your password|security alert|otp)\b/,
    calendarSubj: /^(updated )?(invitation|accepted|declined|tentatively accepted|tentative|canceled event|cancelled event|new event)\b|\binvitation:|\.ics\b/,
    bank: /\b(bank|statement is (ready|available)|account balance|payment (received|due|confirmation|scheduled|posted)|direct deposit|credit card|card ending|transaction alert|bill is (ready|due)|autopay|1099|w-2|tax (return|document|form)|payroll|pay stub|mortgage|loan payment|insurance (policy|claim|card)|you (sent|received) \$|wire transfer (sent|received|confirmation))\b/,
    receipt: /\b(receipt|order confirmation|order #|order no\.?|order number|your order (has|is|was|of)|order (confirmed|shipped|delivered|received)|has shipped|has been shipped|out for delivery|was delivered|has been delivered|tracking number|shipment|invoice|booking confirm(ation|ed)|reservation (confirmed|confirmation)|your reservation|itinerary|e-?ticket|boarding pass|your tickets?|refund (issued|processed)|purchase confirmation|thanks for your (order|purchase))\b/,
    promo: /(\d+\s?% off|\bsale\b|\bdeals?\b|\boffer(s)?\b|\bdiscount|\bpromo|\bcoupon|limited[- ]time|shop now|free shipping|\bsave \$?\d+|clearance|black friday|cyber monday|new arrivals|last chance|ends (tonight|today|soon|sunday|midnight)|\bexclusive\b|\bbogo\b|members[- ]only|flash sale|don'?t miss)/,
    newsletter: /\b(newsletter|digest|weekly|monthly|edition|issue #?\d+|roundup|this week in|daily briefing|morning brew|top stories)\b/,
    noreply: /^(no-?reply|noreply|donotreply|do-not-reply|notifications?|notify|alerts?|mailer(-daemon)?|news|newsletter|info|marketing|offers|deals|promo(tions)?|updates?|hello|team|support|digest|automated|system|postmaster|bounce[s]?)([+.\-_]|@)/
  };
  function lc(s) { return String(s == null ? '' : s).toLowerCase(); }
  function domainOf(a) { a = lc(a); var i = a.lastIndexOf('@'); return i < 0 ? '' : a.slice(i + 1); }
  function nameOf(m) { return (m.name && String(m.name).trim()) || m.addr || 'unknown sender'; }
  M.domainOf = domainOf;
  /** Learned rules: entries are lower-case addresses ("a@b.com"), domains ("@b.com" / "b.com") or spoken words ("groupon"). */
  function ruleHit(list, m) {
    if (!list || !list.length) return null;
    var a = lc(m.addr), d = domainOf(a), n = lc(m.name);
    for (var i = 0; i < list.length; i++) {
      var r = lc(list[i]).trim(); if (!r) continue;
      if (r === a) return list[i];
      var rd = r.charAt(0) === '@' ? r.slice(1) : r;
      if (rd.indexOf('.') > 0 && (d === rd || d.slice(-rd.length - 1) === '.' + rd)) return list[i];
      if (r.indexOf('@') < 0 && r.indexOf('.') < 0) { var re = new RegExp('(^|[^a-z0-9])' + r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s._-]*') + '($|[^a-z0-9])'); if (re.test(n) || re.test(a)) return list[i]; }
    }
    return null;
  }
  M.ruleHit = ruleHit;
  /** 2.7: encrypted / confidential mail → always kept, never suggested for Trash, never auto-deleted, never decrypted.
   *  m.enc comes from MailClient (Content-Type + the start of the raw body); the same tests run here on ctype + snippet. */
  var ENC = {
    smime: /application\/(x-)?pkcs7-mime/i,
    pgpmime: /multipart\/encrypted|application\/pgp-encrypted/i,
    pgp: /-----BEGIN PGP MESSAGE-----/,
    conf: /(sent (you )?(a |an |this )?(message|email) (with|using|in) (gmail[’']?s )?confidential mode|has sent you a confidential (email|message)|this (message|email) was sent (with|using) (gmail[’']?s )?confidential mode|confidential mode (email|message) from|gmail confidential mode)/i
  };
  M.encKind = function (m) {
    if (!m) return '';
    if (m.enc) return String(m.enc);
    var ct = String(m.ctype || ''), sn = String(m.snippet || ''), sub = String(m.subject || '');
    if (ENC.smime.test(ct) || ENC.smime.test(sn)) return 'smime';
    if (ENC.pgpmime.test(ct)) return 'pgp';
    if (ENC.pgp.test(sn)) return 'pgp';
    if (ENC.conf.test(sn) || ENC.conf.test(sub)) return 'confidential';
    return '';
  };
  var ENC_WHY = { smime: 'S/MIME encrypted', pgp: 'PGP encrypted', confidential: 'Gmail confidential mode' };
  /** One message → {verdict:'keep'|'delete'|'unsure', cat, reason, prot}. prot = protected (the AI may never suggest it). */
  M.classify1 = function (m, ctx) {
    ctx = ctx || {}; var now = ctx.now || Date.now(), rules = ctx.rules || {};
    var a = lc(m.addr), d = domainOf(a), local = a.split('@')[0] || '', who = nameOf(m);
    var subj = lc(m.subject), text = subj + ' \n ' + lc(m.snippet), age = m.date ? Math.max(0, Math.floor((now - m.date) / DAY)) : 0;
    var flags = (m.flags || []).map(lc), known = ctx.known || {};
    var bulk = !!(m.lu || m.listId || /^(bulk|list|junk)$/.test(lc(m.prec)));
    var auto = !!(m.auto && lc(m.auto) !== 'no') || RX.noreply.test(a);
    function K(cat, reason) { return { verdict: 'keep', cat: cat, reason: reason, prot: true }; }
    function D(cat, reason) { return { verdict: 'delete', cat: cat, reason: reason, prot: false }; }
    var ek = M.encKind(m); if (ek) return { verdict: 'keep', cat: 'encrypted', reason: 'Encrypted, kept (' + (ENC_WHY[ek] || ek) + '; not opened)', prot: true, enc: ek };   // 2.7: before every rule, even "always delete"
    var r = ruleHit(rules.keep, m); if (r) return K('rule', 'you said to always keep email from ' + r);
    r = ruleHit(rules.delete, m); if (r) return D('rule', 'you said to always delete email from ' + r);
    if (flags.indexOf('\\flagged') >= 0) return K('starred', 'you starred it');
    if (known[a] === 'contact') return K('contact', 'from your contact ' + who);
    if (known[a] === 'sent' || known[a] === true) return K('sent', "from someone you've written to");
    if (flags.indexOf('\\answered') >= 0) return K('replied', 'you replied to it');
    if (m.irt && !bulk && !auto) return K('reply', 'a reply in one of your conversations');
    if (RX.spam.test(text) && !BANK_DOM.test(d)) return D('spam', 'looks like spam ("' + (text.match(RX.spam) || [''])[0] + '")');
    if (/text\/calendar/.test(lc(m.ctype)) || RX.calendarSubj.test(subj)) return K('calendar', 'a calendar invite or update');
    if (RX.security.test(text)) return age <= 7 ? K('security', 'a recent security code or sign-in alert') : D('oldcode', 'an old security code or sign-in alert (' + age + ' days old)');
    if (BANK_DOM.test(d) || RX.bank.test(text)) return K('bank', 'banking or bills');
    if (RX.receipt.test(text)) return K('receipt', 'a receipt, order or booking');
    if (SOCIAL_DOM.test(d) || (auto || bulk) && RX.social.test(text)) return D('social', 'a social-media notification from ' + who);
    if ((bulk || auto) && RX.promo.test(text)) return D('promo', 'a promotion from ' + who + (m.lu ? ' (it has an unsubscribe link)' : ''));
    if (bulk && (RX.newsletter.test(text) || m.listId)) return D('newsletter', 'a newsletter from ' + who);
    if (bulk) return D('bulk', 'mailing-list email from ' + who);
    if (auto && age > 30) return D('auto', 'old automated email (' + age + ' days old)');
    if (auto) return { verdict: 'unsure', cat: 'auto-recent', reason: 'a recent automated email', prot: false };
    return K('personal', 'looks like a personal email from ' + who);
  };
  // ------------------------------------------------------------------ the review list
  /** scan = {msgs, uidv, exists, account, trash, known}. Returns the review the user confirms (nothing is touched yet). */
  M.buildReview = function (scan, ctx) {
    ctx = ctx || {}; var now = ctx.now || Date.now();
    var c2 = { now: now, rules: ctx.rules || {}, known: ctx.known || scan.known || {} };
    var items = (scan.msgs || []).map(function (m) {
      var r = M.classify1(m, c2);
      return { uid: m.uid, msgid: m.msgid || '', name: nameOf(m), addr: m.addr || '', subject: m.subject || '(no subject)', date: m.date || 0,
        verdict: r.verdict, cat: r.cat, reason: r.reason, prot: !!r.prot, enc: r.enc || '', checked: r.verdict === 'delete' };
    });
    var order = ['rule', 'spam', 'promo', 'newsletter', 'social', 'bulk', 'auto', 'oldcode', 'ai'];
    items.sort(function (x, y) { var a = x.verdict === 'delete' ? order.indexOf(x.cat) : 99, b = y.verdict === 'delete' ? order.indexOf(y.cat) : 99; return a - b || (y.date - x.date); });
    return { v: 1, id: 'r' + now, at: now, lastAt: now, account: scan.account || '', exists: scan.exists || items.length, scanned: items.length,
      uidv: scan.uidv || 0, trash: scan.trash || '', items: items, done: false, trashed: null };
  };
  /** The on-device AI's picks among "unsure" mail become unticked suggestions (never protected mail). */
  M.applyAi = function (rv, junkIdx) {
    var uns = rv.items.filter(function (x) { return x.verdict === 'unsure'; }), n = 0;
    (junkIdx || []).forEach(function (i) { var it = uns[i]; if (it && !it.prot && !it.enc) { it.verdict = 'delete'; it.cat = 'ai'; it.reason = 'the on-device AI thinks this can go (not sure, so I left it unticked)'; it.checked = false; n++; } });
    return n;
  };
  M.aiPrompt = function (rv) {
    var uns = rv.items.filter(function (x) { return x.verdict === 'unsure'; }).slice(0, 15);
    if (!uns.length) return null;
    return [{ role: 'system', content: 'You sort emails. For each numbered email answer one line: the number, then KEEP or JUNK. JUNK only means ads, newsletters, automatic notifications or spam. If unsure, answer KEEP.' },
      { role: 'user', content: uns.map(function (x, i) { return (i + 1) + '. From: ' + x.name + ' <' + x.addr + '> | Subject: ' + String(x.subject).slice(0, 90); }).join('\n') }];
  };
  /** 2.6 opt-in "Auto-delete junk": which categories may be moved to Trash without asking (high-confidence only). Never
   *  protected mail (contacts, people you wrote to, replies, starred, always-keep senders, receipts, banking, codes, calendar),
   *  never the AI's maybes, never mail picked by hand. */
  M.AUTO_OK = ['spam', 'rule', 'promo', 'social', 'newsletter'];
  M.AUTO_DEFAULT = ['spam', 'rule'];
  M.markAuto = function (rv, cfg) {
    if (!cfg || !cfg.autoJunk) return 0;
    var cats = (cfg.autoCats && cfg.autoCats.length ? cfg.autoCats : M.AUTO_DEFAULT).filter(function (k) { return M.AUTO_OK.indexOf(k) >= 0; }), n = 0;
    rv.items.forEach(function (x) { if (x.checked && !x.trashed && x.verdict === 'delete' && !x.prot && !x.enc && cats.indexOf(x.cat) >= 0) { x.auto = true; n++; } });
    return n;
  };
  M.parseAi = function (text) { var out = [], re = /(\d+)\s*[.:)\-]?\s*(KEEP|JUNK)/gi, m; while ((m = re.exec(String(text || '')))) if (/junk/i.test(m[2])) out.push(+m[1] - 1); return out; };
  M.counts = function (rv) {
    var c = { keep: 0, del: 0, maybe: 0, unsure: 0, enc: 0, byCat: {} };
    (rv && rv.items || []).forEach(function (x) {
      if (x.trashed || x.restored) return;
      if (x.verdict === 'delete' || x.checked) { if (x.checked) { c.del++; c.byCat[x.cat] = (c.byCat[x.cat] || 0) + 1; } else c.maybe++; }
      else { c.keep++; if (x.verdict === 'unsure') c.unsure++; if (x.enc) c.enc++; }
    });
    return c;
  };
  function plural(n, w) { return n + ' ' + (n === 1 ? w[0] : w[1]); }
  M.catLine = function (byCat) {
    var parts = [];
    ['promo', 'newsletter', 'social', 'spam', 'bulk', 'auto', 'oldcode', 'rule', 'ai', 'manual'].forEach(function (k) { if (byCat[k]) parts.push(plural(byCat[k], M.CATS[k] || ['email you picked', 'emails you picked'])); });
    if (parts.length > 1) parts[parts.length - 1] = 'and ' + parts[parts.length - 1];
    return parts.join(parts.length > 2 ? ', ' : ' ');
  };
  M.summary = function (rv) {
    var c = M.counts(rv);
    if (!rv.items.length) return 'Your inbox is empty, so there is nothing to clean.';
    var at = rv.autoTrashed && !rv.autoTrashed.undone ? rv.autoTrashed : null;
    var head = 'I checked your ' + plural(rv.scanned, ['newest email', 'newest emails']) + (rv.account ? ' in ' + rv.account : '') + '. ';
    if (at) head += 'Auto-delete junk is on, so I moved ' + plural(at.items.length, ['junk email', 'junk emails']) + ' straight to Trash (' + M.catLine(at.byCat || {}) + '); say "undo" to restore ' + (at.items.length === 1 ? 'it' : 'them') + '. ';
    if (!c.del && !c.maybe) return head + (at ? 'Everything else looks' : 'They all look') + ' worth keeping, so I won\'t suggest deleting anything' + (at ? ' else' : '') + '.';
    var s = head + (at ? 'Of the rest, I\'d' : 'I\'d') + ' keep ' + c.keep + (c.enc ? ' (' + c.enc + ' of them encrypted or confidential, which I never touch)' : '') + ' and move ' + plural(c.del, ['email', 'emails']) + ' to Trash: ' + M.catLine(c.byCat) + '.';
    if (c.maybe) s += ' ' + plural(c.maybe, ['other one', 'others']) + ' might be junk too, but I left ' + (c.maybe === 1 ? 'it' : 'them') + ' unticked.';
    return s + ' Nothing is deleted until you say so. Say "delete them", "keep the ones from" someone, "read them", or "cancel".';
  };
  /** A short spoken list: who the ticked mail is from, per category. */
  M.listText = function (rv, max) {
    max = max || 12; var by = {}, order = [];
    rv.items.forEach(function (x) { if (!x.checked || x.trashed) return; if (!by[x.cat]) { by[x.cat] = {}; order.push(x.cat); } by[x.cat][x.name] = (by[x.cat][x.name] || 0) + 1; });
    if (!order.length) return 'Nothing is ticked to delete right now.';
    var n = 0, out = [];
    order.forEach(function (k) { var w = M.CATS[k] || ['picked', 'picked'], names = Object.keys(by[k]); var bits = [];
      names.forEach(function (nm) { if (n < max) { bits.push(nm + (by[k][nm] > 1 ? ' (' + by[k][nm] + ')' : '')); n++; } });
      if (bits.length) out.push(w[1].charAt(0).toUpperCase() + w[1].slice(1) + ': ' + bits.join(', ') + '.'); });
    var total = M.counts(rv).del;
    return 'Ticked to delete, ' + total + ' in all. ' + out.join(' ') + (n < Object.keys(by).reduce(function (s, k) { return s + Object.keys(by[k]).length; }, 0) ? ' And a few more.' : '');
  };
  function matchWho(it, who) { return !!ruleHit([who], it) || lc(it.name).indexOf(lc(who)) >= 0 && lc(who).length >= 3; }
  /** "keep the one from Amazon" → untick every ticked email from that sender. Returns how many changed. */
  M.keepFrom = function (rv, who) { var n = 0; rv.items.forEach(function (x) { if (x.checked && matchWho(x, who)) { x.checked = false; x.verdict = 'keep'; x.reason = 'you said to keep it'; n++; } }); return n; };
  M.keepAbout = function (rv, what) { var w = lc(what), n = 0; rv.items.forEach(function (x) { if (x.checked && lc(x.subject).indexOf(w) >= 0) { x.checked = false; x.verdict = 'keep'; x.reason = 'you said to keep it'; n++; } }); return n; };
  M.keepCat = function (rv, cat) { var n = 0; rv.items.forEach(function (x) { if (x.checked && x.cat === cat) { x.checked = false; x.verdict = 'keep'; x.reason = 'you said to keep these'; n++; } }); return n; };
  M.deleteFrom = function (rv, who) { var n = 0; rv.items.forEach(function (x) { if (!x.checked && !x.enc && matchWho(x, who)) { x.checked = true; if (x.verdict !== 'delete') { x.verdict = 'delete'; x.cat = 'manual'; x.reason = 'you asked to delete it'; } n++; } }); return n; };
  M.whoMatches = function (rv, who) { return rv.items.filter(function (x) { return matchWho(x, who); }).length; };
  /** Add a learned rule (and drop the opposite one). rules = {keep:[], delete:[]}. */
  M.learn = function (rules, kind, who) {
    rules = rules || {}; rules.keep = rules.keep || []; rules.delete = rules.delete || [];
    var w = lc(who).trim().replace(/^(the|my)\s+/, ''); if (!w) return rules;
    var other = kind === 'keep' ? 'delete' : 'keep';
    rules[other] = rules[other].filter(function (r) { return lc(r) !== w; });
    if (rules[kind].map(lc).indexOf(w) < 0) rules[kind].push(w);
    return rules;
  };
  M.CATWORDS = { promo: /^promo(tion)?s?$|^ads$|^sales?$|^deals?$/, newsletter: /^newsletters?$/, social: /^social( media)?( notifications?)?$|^notifications?$/, spam: /^spam$|^junk$/,
    auto: /^(old )?automated( e-?mails?)?$/, oldcode: /^(old )?(security )?codes?$/, ai: /^maybes?$/, bulk: /^mailing[- ]lists?$/ };
  M.catOf = function (w) { w = lc(w).trim().replace(/^(the|all( the)?|those|these)\s+/, '').replace(/\s+(ones|emails?)$/, ''); for (var k in M.CATWORDS) if (M.CATWORDS[k].test(w)) return k; return null; };
  // ------------------------------------------------------------------ voice commands
  var MAILW = '(e-?mails?|inbox|gmail|mail ?box|mail)';
  function norm(t) { return lc(t).replace(/^\s*(hey|hi|ok|okay)?,?\s*(phone ?)?pilot[,!.]?\s*/, '').replace(/[“”"!?]/g, '').replace(/\s+/g, ' ').replace(/[.,]+$/, '').trim(); }
  M.norm = norm;
  /** st = {setup, pending (a fresh review waits), asked (I just asked "delete them?"), trashed (undo possible), recent (mail talk in the last 10 min)}. */
  M.detect = function (text, st) {
    st = st || {}; var t = norm(text), m;
    if (!t) return null;
    if (/\b(write|send|compose|draft|read me|forward|reply to|text)\b/.test(t) && !/\b(clean|junk|spam|trash|delete)\b/.test(t)) return null;
    var cleanWord = '\\b(clean(ing)?( up| out)?|clear(ing)?( out| up)?|tidy(ing)?( up)?|sort(ing)?( out| through)?|declutter(ing)?|go(ing)? through|sweep|purge|scan(ning)?)\\b';
    var cleanRx = new RegExp(cleanWord + '.*\\b' + MAILW + '\\b');
    // 2.6: opt-in auto-delete of junk ("turn on auto delete junk", "automatically delete spam", "auto delete promotions too", "stop auto deleting")
    var autoRx = /\b(auto[- ]?(delete|deleting|trash|trashing|remove|removing|clean|cleaning)|automatic(ally)? (delete|deleting|trash|trashing|remove|removing|clean|cleaning|get rid of))\b/;
    if (autoRx.test(t) && (new RegExp('\\b' + MAILW + '\\b').test(t) || /\b(junk|spam|promotions?|promo|ads|newsletters?|social|notifications?|unimportant)\b/.test(t))) {
      var cats = [];
      [['spam', /\b(spam|junk|scams?)\b/], ['promo', /\b(promotions?|promos?|ads|adverts|marketing|deals|sales)\b/], ['social', /\bsocial|notifications?\b/], ['newsletter', /\bnewsletters?\b/]]
        .forEach(function (p) { if (p[1].test(t)) cats.push(p[0]); });
      if (/\bunimportant\b/.test(t)) cats = ['spam', 'promo', 'social', 'newsletter'];
      var off = /\b(stop|don'?t|do not|turn off|disable|no more|quit|never)\b/.test(t);
      return { op: 'autojunk', on: !off, cats: cats, add: /\b(too|also|as well)\b/.test(t) };
    }
    if (/\bauto[- ]?delete\b/.test(t) && /^(turn |switch )?(on|off|enable|disable)\b|\b(on|off)$/.test(t)) return { op: 'autojunk', on: !/\b(off|disable)\b/.test(t), cats: [] };
    var daily = /\b(every (day|morning|night|evening)|daily|each day|automatically|on a schedule|every \d+ hours)\b/;
    if (/\b(stop|don'?t|do not|turn off|disable|no more|quit)\b/.test(t) && (cleanRx.test(t) || new RegExp(cleanWord).test(t) && daily.test(t))) return { op: 'schedule', on: false };
    var junkRx = new RegExp('\\b' + MAILW + '\\b.*\\b(junk|spam|clutter)\\b|\\b(junk|spam|clutter)\\b.*\\b' + MAILW + '\\b');
    if ((cleanRx.test(t) || junkRx.test(t)) && daily.test(t)) return { op: 'schedule', on: true };
    if ((m = t.match(/\b(always|never)\b(?: ever)?\s+(keep|save|delete|trash|remove|bin|get rid of)\b\s*(?:any |all )?(?:(?:of )?(?:the |my )?(?:e-?mails?|mail|messages|ones|anything|everything|stuff)\s+)?(?:from|by)\s+(.+)$/))) {
      var keep = (m[1] === 'always') === /keep|save/.test(m[2]);
      return { op: 'rule', kind: keep ? 'keep' : 'delete', who: m[3].replace(/^(the|my)\s+/, '').trim() };
    }
    if ((m = t.match(/\bdon'?t ever (delete|trash|remove) (?:(?:the |my )?(?:e-?mails?|mail|messages|ones|anything) )?from (.+)$/))) return { op: 'rule', kind: 'keep', who: m[2].trim() };
    if (new RegExp('\\b(connect|set ?up|link|add|sign (me )?in to|log ?in to)\\b.*\\b(e-?mail|gmail|inbox|mail account|imap)\\b').test(t) && !cleanRx.test(t)) return { op: 'setup' };
    if (/\b(disconnect|sign (me )?out of|log ?out of|forget|remove|unlink)\b\s+(my )?(e-?mail|gmail|mail)( account| password)?$/.test(t)) return { op: 'forget' };
    if (st.trashed && (/\b(undo|undelete)\b.*\b(e-?mails?|clean ?up|delet(e|ion)|trash)\b/.test(t) || /\b(bring|put|move)\b (them|those|these|my e-?mails?|the e-?mails?) back\b/.test(t) ||
      /\brestore (them|those|these|the e-?mails?|my e-?mails?)\b/.test(t) || st.recent && /^(undo|undo (that|it)|oops undo( that)?)$/.test(t))) return { op: 'undo' };
    if (cleanRx.test(t) || new RegExp('\\b' + MAILW + '\\b.*\\b(junk|spam|clutter)\\b').test(t) || new RegExp('\\b(junk|spam|clutter)\\b.*\\b' + MAILW + '\\b').test(t) ||
      /\bwhat (e-?mails?|mail) (can|should) i (delete|get rid of|trash)\b/.test(t) || /\b(delete|get rid of|trash) (my )?(junk|spam|old) (e-?mails?|mail)\b/.test(t)) {
      if (/\b(clean|sort|check|scan)\b.*\b(my )?(phone|storage|cache|screen|room|car)\b/.test(t) && !new RegExp(MAILW).test(t)) return null;
      return { op: 'scan' };
    }
    if (!st.pending && st.recent && /^(show|open|see)( me)? (the |my )?(e-?mail |cleanup |review )?(list|review|e-?mails? list)$/.test(t)) return { op: 'show' };   // right after a cleanup / undo
    if (!st.pending) return null;
    // a review is waiting for an answer
    var them = '(them|those|these|all( of)? them|them all|the (e-?mails?|ones?|junk|rest|lot)|the ticked ones|(the )?ticked( ones)?|all ticked)';
    if (new RegExp('^(yes|yeah|yep|yup|ok(ay)?|sure|go ahead|please|alright)?[ ,]*(please )?(go ahead and )?(delete|trash|remove|bin|get rid of|move|clean up|clear) ' + them + '( to (the )?trash)?( please| now| for me)?$').test(t) ||
      /^(move|put) (them|those|these|the e-?mails?) (in|into|to) (the )?(trash|bin)( please)?$/.test(t) ||
      st.asked && /^(yes|yeah|yep|yup|sure|ok(ay)?|go ahead|do it|yes please|please do|confirm(ed)?)( (delete|trash) (them|it))?$/.test(t)) return { op: 'confirm' };
    if (st.asked && /^(no( thanks| thank you)?|nope)$/.test(t) || /^(cancel|cancel (it|that|the clean ?up)|never ?mind|don'?t delete (anything|them|any of them)|keep (them all|everything|all( of them)?|them)|leave (them|it|everything)( alone)?|forget it)$/.test(t)) return { op: 'cancel' };
    if ((m = t.match(/^(?:please )?(?:keep|save|don'?t (?:delete|trash|remove)|leave|untick|uncheck|spare) (?:the |all |any )?(?:(?:ones?|e-?mails?|messages?|mail|stuff) )?(?:from|by) (.+)$/))) return { op: 'keepfrom', who: m[1].replace(/^(the|my)\s+/, '').trim() };
    if ((m = t.match(/^(?:please )?(?:keep|save|don'?t (?:delete|trash|remove)|untick|uncheck) (?:the |all |any )?(?:ones?|e-?mails?|messages?) (?:about|called|titled|that says) (.+)$/))) return { op: 'keepabout', what: m[1].trim() };
    if ((m = t.match(/^(?:please )?(?:keep|save|don'?t (?:delete|trash|remove)|untick|uncheck) (.+)$/)) && M.catOf(m[1])) return { op: 'keepcat', cat: M.catOf(m[1]) };
    if ((m = t.match(/^(?:please )?(?:also )?(?:delete|trash|remove|tick) (?:the |all )?(?:(?:ones?|e-?mails?|messages?) )?(?:from|by) (.+?)( too| as well)?$/))) return { op: 'deletefrom', who: m[1].trim() };
    if (/\b(read|list|tell me|go through|what are|which( ones)?|who are|who('s| is) it from|say)\b.*\b(them|those|ones|e-?mails?|list|it)\b|^(which ones|what are they|who are they from)$/.test(t)) return { op: 'read' };
    if (/\b(show|open|see|display|review)\b.*\b(list|them|e-?mails?|review|it|those)\b|^let me (see|look|check)/.test(t)) return { op: 'show' };
    if ((m = t.match(/^keep (.+)$/)) && st.whoOk && st.whoOk(m[1])) return { op: 'keepfrom', who: m[1].replace(/^(the|my)\s+/, '').trim() };
    return null;
  };
  // ------------------------------------------------------------------ the controller (same in the app, the bubble and the background)
  // env = {N, say(text) for answers that arrive later, llm(msgs, n, cb)|null, openSetup(), now, quiet (scheduled scan: notify only)}
  var req = null, FRESH = 30 * 60000;
  function J(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  M.review = function (N) { return N && N.mailReviewGet ? J(N.mailReviewGet(), null) : null; };
  function save(N, rv) { if (rv) { rv.lastAt = Date.now(); N.mailReviewSet(JSON.stringify(rv)); } }
  M.state = function (N, now) {
    now = now || Date.now(); var cfg = J(N.mailConfig ? N.mailConfig() : '{}', {}), rv = M.review(N);
    var pending = !!(rv && !rv.done && now - (rv.lastAt || rv.at) < FRESH && M.counts(rv).del + M.counts(rv).maybe > 0);
    return { setup: !!cfg.ready, cfg: cfg, rv: rv, pending: pending, asked: !!(pending && rv.asked && now - rv.lastAt < 5 * 60000),
      trashed: !!(rv && rv.trashed && rv.trashed.items && rv.trashed.items.length && !rv.trashed.undone && now - rv.trashed.at < DAY),
      recent: !!(rv && now - (rv.lastAt || 0) < 10 * 60000), whoOk: function (w) { return !!(rv && M.whoMatches(rv, w)); } };
  };
  M.wants = function (text, N) { if (!N || !N.mailConfig) return false; try { return !!M.detect(text, M.state(N)); } catch (e) { return false; } };
  function start(env, kind, args) { var id = 'ms' + Date.now() + Math.floor(Math.random() * 1000); req = { id: id, kind: kind, quiet: !!env.quiet, env: env }; return id; }
  M.busy = function () { return !!req; };
  M.run = function (text, env) {
    var N = env.N; if (!N || !N.mailConfig) return null;
    var st = M.state(N, env.now), d = M.detect(text, st); if (!d) return null;
    var rv = st.rv, c;
    switch (d.op) {
      case 'setup': if (env.openSetup) env.openSetup(); return st.setup ? 'Your email is connected as ' + st.cfg.email + '. I\'m opening the email cleanup settings.' : M.SETUP_SAY;
      case 'forget': N.mailForget(); return 'Okay, I removed your email account and password from this phone.';
      case 'schedule':
        if (!st.setup && d.on) { if (env.openSetup) env.openSetup(); return M.SETUP_SAY; }
        N.mailSchedule(d.on, 9);
        return d.on ? 'Okay, every morning I\'ll check your inbox and send you a notification with what could go to Trash. I never delete anything until you confirm.' : 'Okay, I stopped the daily email check.';
      case 'scan':
        if (!st.setup) { if (env.openSetup) env.openSetup(); return M.SETUP_SAY; }
        if (req && req.kind === 'scan') return 'I\'m still checking your inbox.';
        N.mailScan(start(env, 'scan'), 200);
        return 'Checking your newest emails' + (st.cfg.email ? ' in ' + st.cfg.email : '') + '. I won\'t delete anything without asking you first.';
      case 'confirm':
        c = M.counts(rv);
        if (!c.del) return 'Nothing is ticked to delete, so I didn\'t move anything.' + (c.maybe ? ' Say "delete the ones from" a sender to tick some.' : '');
        N.mailTrashReview(start(env, 'trash'), 'confirm');
        return 'Moving ' + plural(c.del, ['email', 'emails']) + ' to Trash…';
      case 'cancel': rv.done = true; rv.asked = false; save(N, rv); if (N.mailClearNotice) N.mailClearNotice(); return 'Okay, I won\'t delete anything. Your inbox is untouched.';
      case 'keepfrom': case 'keepabout': {
        var n = d.op === 'keepfrom' ? M.keepFrom(rv, d.who) : M.keepAbout(rv, d.what);
        if (!n) return 'I don\'t see anything ticked ' + (d.op === 'keepfrom' ? 'from ' + d.who : 'about ' + d.what) + '. Say "read them" to hear the list.';
        rv.asked = true; save(N, rv); c = M.counts(rv); if (N.mailNotifyReview) N.mailNotifyReview();
        return 'Okay, I\'ll keep ' + (n === 1 ? 'that one' : 'those ' + n) + '. ' + (c.del ? 'Now ' + plural(c.del, ['email is', 'emails are']) + ' ticked to go to Trash. Say "delete them" when you\'re ready.' : 'Nothing is ticked any more.');
      }
      case 'keepcat': {
        var k = M.keepCat(rv, d.cat); c = M.counts(rv); rv.asked = true; save(N, rv); if (N.mailNotifyReview) N.mailNotifyReview();
        return k ? 'Okay, keeping the ' + (M.CATS[d.cat] || ['', 'those'])[1] + '. ' + plural(c.del, ['email is', 'emails are']) + ' still ticked for Trash.' : 'None of those are ticked.';
      }
      case 'deletefrom': {
        var t = M.deleteFrom(rv, d.who); c = M.counts(rv); rv.asked = true; save(N, rv); if (N.mailNotifyReview) N.mailNotifyReview();
        return t ? 'Okay, ticked ' + plural(t, ['more email', 'more emails']) + ' from ' + d.who + '. ' + plural(c.del, ['email is', 'emails are']) + ' ticked now. Say "delete them" to move them to Trash.' : 'I didn\'t find anything else from ' + d.who + ' in this list.';
      }
      case 'read': rv.asked = true; save(N, rv); return M.listText(rv) + ' Say "delete them", or "keep the ones from" someone.';
      case 'show': if (N.mailOpenReview() === false) { if (!rv.done) { rv.asked = true; save(N, rv); } return 'I put the list in your notifications. Tap it to open it.'; } if (!rv.done) { rv.asked = true; save(N, rv); return 'Here\'s the list. Untick anything you want to keep, then tap Move to Trash.'; } return 'Here\'s the list from your last email check.';
      case 'rule': {
        var rules = M.learn(J(N.mailRules(), {}), d.kind, d.who); N.mailRulesSet(JSON.stringify(rules));
        var ch = 0; if (rv && !rv.done) { ch = d.kind === 'keep' ? M.keepFrom(rv, d.who) : M.deleteFrom(rv, d.who); if (ch) { save(N, rv); if (N.mailNotifyReview) N.mailNotifyReview(); } }
        return d.kind === 'keep' ? 'Got it. I\'ll always keep email from ' + d.who + (ch ? ', and I unticked ' + (ch === 1 ? 'one' : ch + ' of them') + ' in this list' : '') + '.'
          : 'Got it. From now on I\'ll suggest Trash for email from ' + d.who + (ch ? ' and I ticked ' + (ch === 1 ? 'one' : ch + ' of them') + ' here' : '') + '. I\'ll still ask before deleting.';
      }
      case 'autojunk': {
        var cfg = st.cfg || {}, cur = cfg.autoCats && cfg.autoCats.length ? cfg.autoCats.slice() : M.AUTO_DEFAULT.slice();
        if (d.on) {
          if (!st.setup) { if (env.openSetup) env.openSetup(); return M.SETUP_SAY; }
          var want = d.cats.length ? (d.add || cfg.autoJunk ? cur.concat(d.cats) : ['spam', 'rule'].concat(d.cats)) : cur;
          want = want.filter(function (k, i) { return M.AUTO_OK.indexOf(k) >= 0 && want.indexOf(k) === i; });
          N.mailAutoSet(true, JSON.stringify(want));
          return 'Okay, auto-delete junk is on for ' + M.autoWords(want) + '. When I check your email I\'ll move those straight to Trash, never permanently, and send a notification with Undo. Anything I\'m not sure about, and mail from your contacts, people you\'ve written to or senders you always keep, still waits for you to confirm.';
        }
        if (d.cats.length && cfg.autoJunk) {
          var left = cur.filter(function (k) { return d.cats.indexOf(k) < 0; });
          if (left.length) { N.mailAutoSet(true, JSON.stringify(left)); return 'Okay, I won\'t auto-delete ' + M.autoWords(d.cats) + ' any more. Still automatic: ' + M.autoWords(left) + '.'; }
        }
        N.mailAutoSet(false, JSON.stringify(cur));
        return 'Okay, auto-delete junk is off. I\'ll always ask before moving anything to Trash.';
      }
      case 'undo': N.mailUndo(start(env, 'undo'), 'last'); return 'Putting ' + plural(rv.trashed.items.length, ['email', 'emails']) + ' back in your inbox…';
    }
    return null;
  };
  M.autoWords = function (cats) {
    var w = { spam: 'spam', rule: 'senders you said to always delete', promo: 'promotions', social: 'social notifications', newsletter: 'newsletters' };
    var a = cats.map(function (k) { return w[k] || k; }); if (a.length > 1) a[a.length - 1] = 'and ' + a[a.length - 1];
    return a.join(a.length > 2 ? ', ' : ' ');
  };
  M.SETUP_SAY = 'First I need to connect to your email. For Gmail that\'s your address plus a Google app password (Google account → Security → 2-Step Verification → App passwords). I\'m opening the setup in Wonder Assistant.';
  /** The scheduled (daily) check: scan quietly, then only a notification. */
  M.auto = function (env) { var st = M.state(env.N); if (!st.setup || req) return false; env.quiet = true; env.N.mailScan(start(env, 'scan'), 200); return true; };
  function finish(e, rv) {
    var N = e.N;
    if (!rv.autoDone) { rv.autoDone = true; var cfg = J(N.mailConfig(), {});
      if (M.markAuto(rv, cfg) && N.mailTrashReview) { save(N, rv); N.mailTrashReview(start(e, 'autotrash'), 'auto'); return; } }
    rv.asked = !e.quiet; save(N, rv);
    var c = M.counts(rv);
    if (c.del || c.maybe) N.mailNotifyReview(); else if (N.mailClearNotice) N.mailClearNotice();
    if (!e.quiet && e.say) e.say(M.summary(rv));
  }
  /** Native 'mail' events. Returns true when it was ours. */
  M.onEvent = function (d, env) {
    if (!req || !d || d.id !== req.id) return false;
    var r = req, e = r.env || env, N = e.N; req = null;
    var sayIt = function (s) { if (!e.quiet && e.say) e.say(s); };
    if (!d.ok && r.kind === 'autotrash') { var rv3 = M.review(N) || {}; rv3.autoDone = true; (rv3.items || []).forEach(function (x) { x.auto = false; }); finish(e, rv3); return true; }
    if (!d.ok) { sayIt((r.kind === 'scan' ? 'I couldn\'t check your email: ' : r.kind === 'trash' ? 'I couldn\'t move them to Trash, so nothing was deleted: ' : 'I couldn\'t put them back: ') + (d.error || 'unknown error') + '.'); return true; }
    if (r.kind === 'scan') {
      var rv = M.buildReview(d, { now: Date.now(), rules: J(N.mailRules(), {}), known: d.known || {} });
      var pr = e.llm ? M.aiPrompt(rv) : null;
      if (pr && e.llm(pr, 120, function (txt) { if (txt) M.applyAi(rv, M.parseAi(txt)); finish(e, rv); })) return true;
      finish(e, rv); return true;
    }
    if (r.kind === 'autotrash') { var rv2 = M.review(N) || {}; rv2.autoDone = true; finish(e, rv2); return true; }
    if (r.kind === 'trash') {
      var s = 'Moved ' + plural(d.moved || 0, ['email', 'emails']) + ' to ' + (d.trash || 'Trash') + '.';
      if (d.failed) s += ' ' + d.failed + ' couldn\'t be moved and ' + (d.failed === 1 ? 'is' : 'are') + ' still in your inbox.';
      sayIt(s + ' They can still be recovered from Trash. Say "undo" to put them back.'); return true;
    }
    if (r.kind === 'undo') { sayIt('Done, I put ' + plural(d.restored || 0, ['email', 'emails']) + ' back in your inbox.' + (d.failed ? ' ' + d.failed + ' couldn\'t be found in Trash.' : '')); return true; }
    return true;
  };
  root.PPMail = M;
  if (typeof module !== 'undefined' && module.exports) module.exports = M;
})(typeof window !== 'undefined' ? window : this);
