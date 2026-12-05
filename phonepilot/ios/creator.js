/* Wonder Assistant 2.5 — "Make it able to make apps and websites".
 * The user describes a website or an app by voice; this turns the words into a small spec (template + name + colours +
 * pages/features), optionally lets the on-device AI write the wording, and renders real multi-file HTML/CSS/JS from
 * tested template scaffolds (so the result always works). Changes by voice ("make the header blue", "add a contact page")
 * edit the spec and re-render in place. The native side (Creator.java) stores, previews, saves to Downloads, shares and
 * turns an app into an installable APK. Runs in the full app, the mini panel / bubble and the background engine, and in node for tests. */
(function (root) {
  'use strict';
  var C = {};
  // ------------------------------------------------------------------ words → colours
  var COLORS = {
    red: '#dc2626', crimson: '#be123c', maroon: '#7f1d1d', orange: '#ea580c', amber: '#d97706', gold: '#ca8a04', golden: '#ca8a04', yellow: '#eab308',
    lime: '#65a30d', green: '#16a34a', emerald: '#059669', mint: '#10b981', teal: '#0d9488', cyan: '#0891b2', turquoise: '#14b8a6', aqua: '#06b6d4',
    sky: '#0284c7', blue: '#2563eb', navy: '#1e3a8a', indigo: '#4f46e5', violet: '#7c3aed', purple: '#9333ea', lavender: '#a78bfa', magenta: '#c026d3',
    pink: '#db2777', rose: '#e11d48', coral: '#f97316', peach: '#fb923c', brown: '#92400e', chocolate: '#78350f', coffee: '#6f4e37', tan: '#b45309', beige: '#d6c7a1',
    black: '#111827', white: '#ffffff', gray: '#6b7280', grey: '#6b7280', silver: '#9ca3af', charcoal: '#374151', slate: '#475569'
  };
  var COLOR_RE = new RegExp('\\b(?:(light|dark|pale|deep|bright|soft|hot) )?(' + Object.keys(COLORS).join('|') + ')\\b|(#[0-9a-f]{6}\\b|#[0-9a-f]{3}\\b)', 'gi');
  function shade(hex, f) {   // f > 0 lighter, < 0 darker
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function m(c) { return Math.round(f > 0 ? c + (255 - c) * f : c * (1 + f)); }
    return '#' + [m(r), m(g), m(b)].map(function (x) { return ('0' + Math.max(0, Math.min(255, x)).toString(16)).slice(-2); }).join('');
  }
  function colorOf(word, mod) {
    if (!word) return null; word = word.toLowerCase();
    var c = word[0] === '#' ? (word.length === 4 ? '#' + word[1] + word[1] + word[2] + word[2] + word[3] + word[3] : word) : COLORS[word];
    if (!c) return null;
    if (/light|pale|soft/.test(mod || '')) c = shade(c, 0.45); else if (/dark|deep/.test(mod || '')) c = shade(c, -0.35); else if (/hot|bright/.test(mod || '')) c = shade(c, 0.1);
    return c;
  }
  function colorsIn(t) { var out = [], m; COLOR_RE.lastIndex = 0; while ((m = COLOR_RE.exec(t))) { var c = m[3] ? colorOf(m[3]) : colorOf(m[2], m[1]); if (c) out.push(c); } return out; }
  function lum(hex) { var n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; }
  function ink(bg) { return lum(bg) > 0.6 ? '#111827' : '#ffffff'; }
  C.colorsIn = colorsIn;

  // ------------------------------------------------------------------ text helpers
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cap(s) { s = String(s || '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : s; }
  function title(s) { return String(s || '').replace(/\b([a-z])([a-z']*)/g, function (m, a, b) { return /^(a|an|and|the|of|for|to|in|on|at|with|or|by)$/.test(m) ? m : a.toUpperCase() + b; }).replace(/^./, function (c) { return c.toUpperCase(); }); }
  function slug(s) { var x = String(s || 'creation').toLowerCase(); if (x.normalize) x = x.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); return x.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'creation'; }
  C.slug = slug;
  function pkgSlug(s) { var p = slug(s).replace(/-/g, '_'); if (!/^[a-z]/.test(p)) p = 'app_' + p; return p.slice(0, 40); }
  C.pkgSlug = pkgSlug;

  // ------------------------------------------------------------------ what to make / do
  var SITE_WORDS = '(?:web ?site|web ?page|site|landing page|home ?page|online page)';
  var APP_WORDS = '(?:web ?app|app|application|game|calculator|tracker|timer|stopwatch|to-?do list|checklist|counter|converter|quiz)';
  var MAKE = '(?:make|build|create|design|generate|code|write|put together|whip up|set up|start)';
  var LEAD = '^(?:(?:hey )?(?:pilot|phonepilot|wonder assistant|wonder)[, ]+)?(?:(?:can|could|would|will) you |please |i (?:want|need|would like|\'d like) (?:you )?(?:to )?|let\'?s |help me )?';
  var CREATE_RE = new RegExp(LEAD + MAKE + '\\b(?: me| us)?\\s+(.*)$', 'i');
  /** What does the user want? Returns { op, ... } or null. ctx.current = the creation being looked at; ctx.list = all creations. */
  C.detect = function (text, ctx) {
    ctx = ctx || {};
    var t = String(text || '').trim().replace(/[.!?]+$/, ''), l = t.toLowerCase();
    if (!t) return null;
    if (/^(?:show|open|list|see|view)(?: me)? (?:all )?(?:my|the) (?:creations|apps and (?:web)?sites|(?:web)?sites and apps|things (?:i|you) made|stuff (?:i|you) made|projects)$|^my creations$|^what (?:have i|did i|did we|have we|have you|did you) (?:made|make|built|build|created|create)(?: so far)?(?: for me)?$|^(?:what|which) (?:apps|websites|sites) (?:have|did) (?:i|you|we) (?:make|made|build|built)$/.test(l)) return { op: 'list' };
    var m = t.match(CREATE_RE);
    if (m) {
      var rest = m[1] || '', mk = rest.match(new RegExp('^(.*?)\\b(' + SITE_WORDS + '|' + APP_WORDS + ')\\b(.*)$', 'i')), rl = rest.toLowerCase();
      if (mk && !/^(?:it|that|this|the )\b/.test(rl) && mk[1].split(/\s+/).filter(Boolean).length <= 7 && !/\b(?:call|phone|alarm|reminder|note to self|playlist)\b/i.test(mk[1])) {
        var word = mk[2].toLowerCase(), isSite = new RegExp('^' + SITE_WORDS + '$', 'i').test(word);
        if (/\b(?:web ?app|progressive web app|pwa)\b/.test(l)) isSite = false;
        if (/^(?:a |an )?(?:new )?(?:alarm|timer) for \d/.test(rl)) return null;   // "set up a timer for 5 minutes" is the phone's timer, not an app
        var desc = (mk[1] + ' ' + word + ' ' + mk[3]).replace(/^(?:a|an|another|new|my own)\s+/i, '').replace(/\s+/g, ' ').trim();
        return { op: 'create', kind: isSite ? 'site' : 'app', desc: desc, text: t };
      }
    }
    var cur = ctx.current, list = ctx.list || [], a;
    var NM = '(?: (?:my|the) (.+?))?(?: (?:web ?site|site|app|page|game))?';
    function tgt(s) { return s ? C.findByName(list, s) : null; }
    if ((a = l.match(/^(?:preview|open|show(?: me)?|launch|run|view|see) (?:it|that|this)(?: again)?$|^(?:preview|show me)$/)) && cur) return { op: 'open', target: cur };
    if ((a = l.match(new RegExp('^(?:preview|open|show(?: me)?|launch|run|view|see) (?:my|the) (.+?)(?: (?:web ?site|site|app|page|game))$'))) && tgt(a[1])) return { op: 'open', target: tgt(a[1]) };
    if (/^share (?:it|that|this)(?: with .*)?$/.test(l) && cur) return { op: 'share', target: cur };
    if ((a = l.match(new RegExp('^share (?:my|the) (.+?)(?: (?:web ?site|site|app|page|game))?(?: with .*)?$'))) && tgt(a[1])) return { op: 'share', target: tgt(a[1]) };
    if (/^(?:delete|remove|trash|get rid of) (?:it|that|this(?: (?:app|site|website))?)$/.test(l) && cur) return { op: 'delete', target: cur };
    if ((a = l.match(new RegExp('^(?:delete|remove|trash|get rid of) (?:my|the) (.+?)(?: (?:web ?site|site|app|page|game))$'))) && tgt(a[1])) return { op: 'delete', target: tgt(a[1]) };
    if (/^(?:save|download|export|keep) (?:it|that|this|the (?:site|website|app))(?: (?:to|on|in) (?:my |the )?(?:phone|downloads|files))?$/.test(l) && cur) return { op: 'save', target: cur };
    if (/^(?:install|put) (?:it|that|this|the app|this app)(?: on (?:my|the) (?:phone|home ?screen))?$/.test(l) && cur) return { op: 'install', target: cur };
    if ((a = l.match(new RegExp('^install (?:my|the) (.+?)(?: (?:app|game))$'))) && tgt(a[1])) return { op: 'install', target: tgt(a[1]) };
    if ((a = l.match(new RegExp('^(?:edit|change|update|work on) (?:my|the) (.+?)(?: (?:web ?site|site|app|page|game))$'))) && tgt(a[1])) return { op: 'focus', target: tgt(a[1]) };
    if (cur && C.looksLikeEdit(l)) return { op: 'edit', target: cur, change: t };
    return null;
  };
  C.looksLikeEdit = function (l) {
    if (/\b(brightness|brighter|dimmer|volume|louder|quieter|flash ?light|torch|wi-?fi|bluetooth|ringer|ringtone|alarm|wallpaper|screen timeout|do not disturb|hotspot|airplane|silent|vibrat\w*|screen|display|keyboard)\b/.test(l)) return false;
    // 2.5: Wonder Assistant's own background / theme / face / voice commands are never edits unless they name the creation
    // (a site background with a plain colour, e.g. "change the background to light yellow", still is).
    if (/\b(background|backgrounds|wallpaper|theme|face|voice|bubble|avatar|wake word)\b/.test(l) && !/\b(site|website|web site|app|page|pages|it|its|header|section|menu|button|buttons)\b/.test(l) &&
        !(/\bbackground\b/.test(l) && colorsIn(l).length && !/\b(aurora|carbon|circuit|ember|lagoon|midnight|mint|ocean|photo|picture|sky|solid|plain|space|sunset|synthwave|next|another|random|different|default)\b/.test(l))) return false;
    if (/^(?:rename (?:it|the (?:app|site|website))|call it|name it|retitle it|title it) \S/.test(l)) return true;
    if (/^(?:make|turn|paint|colou?r) (?:it|everything)(?: all)? /.test(l) && colorsIn(l).length) return true;
    return /^(?:make|change|set|turn|paint|colou?r|use|switch|add|put|insert|include|remove|delete|drop|take out|get rid of|hide|rename|call it|name it|retitle|title it|replace|swap|give (?:it|the)|let'?s (?:make|add|change|use)|i want (?:the|a|it)|can you (?:make|add|change)|please (?:make|add|change)|my (?:phone|email|address)|the (?:phone|email|address))\b/.test(l) &&
      /\b(header|title|heading|name|everything|site|website|app|background|page|pages|section|button|buttons|colou?rs?|font|text|theme|menu|nav|footer|logo|gallery|contact|about|pricing|prices|services|faq|testimonials|reviews|team|map|hours|blog|events?|schedule|dark|light|bigger|smaller|rounded|round|square|tagline|subtitle|slogan|phone|email|address|tasks?|items?|habits?|categor(?:y|ies)|accent|links?|photos?|pictures?|images?|corners|minutes?|sided|questions?|options?)\b/.test(l);
  };
  C.findByName = function (list, s) {
    s = String(s || '').toLowerCase().replace(/\b(?:web ?site|site|app|page|game)\b/g, '').trim(); if (!s) return null;
    var best = null, bs = 0;
    (list || []).forEach(function (c) {
      var n = String(c.name || '').toLowerCase(), sc = n === s ? 3 : (n.indexOf(s) >= 0 || s.indexOf(n) >= 0) ? 2 : s.split(/\s+/).filter(function (w) { return w.length > 2 && n.indexOf(w) >= 0; }).length ? 1 : 0;
      if (sc > bs) { bs = sc; best = c; }
    });
    return best;
  };

  // ------------------------------------------------------------------ templates
  var SITE_T = [
    { id: 'restaurant', re: /\b(restaurant|cafe|café|coffee|bakery|bistro|pizzeria|pizza|diner|food truck|bar|pub|tea ?shop|sushi|tacos?|burgers?|kitchen|catering|ice cream|donuts?|brewery)\b/, pages: ['home', 'menu', 'about', 'gallery', 'contact'], icon: '🍽️' },
    { id: 'event', re: /\b(wedding|party|birthday|event|conference|reunion|fundraiser|festival|meetup|graduation|baby shower|bbq|barbecue|gala|concert|tournament)\b/, pages: ['home', 'schedule', 'rsvp', 'faq'], icon: '🎉' },
    { id: 'shop', re: /\b(shop|store|boutique|etsy|sell|selling|products|merch|jewelry|jewellery|clothing|crafts?|candles?|soap|plants?|florist|flowers?|bookstore)\b/, pages: ['home', 'products', 'about', 'contact'], icon: '🛍️' },
    { id: 'portfolio', re: /\b(portfolio|photograph\w*|designer|artist|art|illustrat\w*|my work|resume|résumé|cv|developer|freelanc\w*|model|musician|band|writer|author)\b/, pages: ['home', 'work', 'about', 'contact'], icon: '🎨' },
    { id: 'service', re: /\b(plumb\w*|electric\w*|clean\w*|landscap\w*|lawn|garden\w*|salon|barber|spa|nails?|massage|gym|fitness|trainer|yoga|tutor\w*|lessons?|dentist|doctor|clinic|vet|dog walk\w*|pets?|daycare|repair|mechanic|auto|construction|roof\w*|paint\w*|moving|law|lawyer|accountant|consult\w*|agency|real estate|realtor|church|school|nonprofit|charity)\b/, pages: ['home', 'services', 'about', 'contact'], icon: '🛠️' },
    { id: 'blog', re: /\b(blog|journal|diary|recipes?|travel|news|newsletter|stories|podcast)\b/, pages: ['home', 'posts', 'about'], icon: '✍️' },
    { id: 'club', re: /\b(club|team|league|group|community|society|choir|scouts|guild|fan ?(?:site|page)|class)\b/, pages: ['home', 'events', 'members', 'join'], icon: '🤝' },
    { id: 'personal', re: /\b(personal|about me|family|link ?in ?bio|links)\b/, pages: ['home', 'about', 'contact'], icon: '👋' }
  ];
  var APP_T = [
    { id: 'shopping', re: /\b(shopping|grocery|groceries|packing)\b/, icon: '🛒' },
    { id: 'todo', re: /\b(to-?do|todo|tasks?|checklist|chores?|errands?)\b/, icon: '✅' },
    { id: 'habit', re: /\b(habits?|streaks?|water|drink(?:ing)? water|daily goals?)\b/, icon: '📅' },
    { id: 'notes', re: /\b(notes?|notepad|journal|diary|memo)\b/, icon: '📝' },
    { id: 'tip', re: /\b(tip|tips|split the bill|bill split\w*|gratuity)\b/, icon: '💵' },
    { id: 'expense', re: /\b(expenses?|budget|spending|money tracker|finance)\b/, icon: '💰' },
    { id: 'timer', re: /\b(timer|stopwatch|countdown|pomodoro|egg timer|workout timer|interval)\b/, icon: '⏱️' },
    { id: 'counter', re: /\b(counter|tally|counting|score ?keeper|scoreboard|clicker)\b/, icon: '🔢' },
    { id: 'quiz', re: /\b(quiz|trivia|flash ?cards?|study|test me|questions)\b/, icon: '❓' },
    { id: 'converter', re: /\b(convert\w*|units?|celsius|fahrenheit|miles|kilometers|currency)\b/, icon: '🔁' },
    { id: 'dice', re: /\b(dice|die roller|random|coin ?flip|decide|decision|picker|spinner|wheel|lottery)\b/, icon: '🎲' },
    { id: 'game', re: /\b(game|memory|matching|whack|tap|reaction|guess(?:ing)?)\b/, icon: '🎮' },
    { id: 'calculator', re: /\b(calculator|calc|math)\b/, icon: '🧮' }
  ];
  C.SITE_TEMPLATES = SITE_T.map(function (x) { return x.id; }).concat(['business']);
  C.APP_TEMPLATES = APP_T.map(function (x) { return x.id; }).concat(['simple']);
  var PAGE_NAMES = { home: 'Home', menu: 'Menu', about: 'About', gallery: 'Gallery', contact: 'Contact', products: 'Products', work: 'Work', schedule: 'Schedule', rsvp: 'RSVP', faq: 'FAQ', services: 'Services', posts: 'Posts', events: 'Events', members: 'Members', join: 'Join', pricing: 'Pricing', team: 'Team', blog: 'Blog', reviews: 'Reviews', hours: 'Hours', location: 'Location' };
  C.PAGE_NAMES = PAGE_NAMES;

  /** A name from the words: "called Sweet Rolls", "named X", "for Sam's Bakery" (as typed), "for my bakery" → "Bakery". */
  C.nameFrom = function (desc) {
    var d = String(desc || ''), m;
    if ((m = d.match(/\b(?:called|named|titled)\s+["“]([^"”]{1,40})["”]/i))) return title(m[1].trim());
    if ((m = d.match(/\b(?:called|named|titled)\s+["“']?(.+?)["”']?(?:\s+(?:with|that|which|where|for|in (?:dark|light|\w+ (?:and|&) \w+)|in (?:red|orange|yellow|green|blue|purple|pink|black|white|gray|grey|gold|teal|navy|brown))\b|[,.!?]|$)/i))) return title(m[1].trim());
    if ((m = d.match(/\bfor ([A-Z][\w'’&]*(?:\s+(?:(?:and|&|of|the|de|la)\s+)?[A-Z][\w'’&]*){0,4})/))) return m[1].trim();
    if ((m = d.match(/\bfor (?:my|our|the|a|an) ((?:[\w'’&-]+ ){0,3}?[\w'’&-]+?)(?:\s+(?:with|that|which|in|where|called|named|business|company)\b|[,.!?]|$)/i))) { var x = m[1].replace(/\b(web ?site|site|app|page)\b/gi, '').trim(); if (x) return title(/'s$|s'$/.test(x) ? x : x); }
    return null;
  };
  function pick(arr, seed) { var h = 0; for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0; return arr[h % arr.length]; }
  var PALETTES = { restaurant: ['#b45309', '#9a3412', '#be123c'], shop: ['#db2777', '#7c3aed', '#0d9488'], portfolio: ['#111827', '#4f46e5', '#0f766e'], event: ['#c026d3', '#e11d48', '#ca8a04'],
    service: ['#2563eb', '#0d9488', '#16a34a'], blog: ['#334155', '#7c3aed', '#b45309'], club: ['#16a34a', '#2563eb', '#ea580c'], personal: ['#4f46e5', '#0891b2', '#db2777'], business: ['#2563eb', '#4f46e5', '#0f766e'],
    todo: ['#16a34a'], shopping: ['#ea580c'], notes: ['#ca8a04'], tip: ['#059669'], calculator: ['#4f46e5'], timer: ['#dc2626'], counter: ['#2563eb'], habit: ['#7c3aed'], expense: ['#0d9488'], quiz: ['#9333ea'], converter: ['#0891b2'], dice: ['#e11d48'], game: ['#7c3aed'], simple: ['#4f46e5'] };
  var APP_NAMES = { todo: 'To-Do', shopping: 'Shopping List', notes: 'Notes', tip: 'Tip Calculator', calculator: 'Calculator', timer: 'Timer', counter: 'Counter', habit: 'Habits', expense: 'Expenses', quiz: 'Quiz', converter: 'Converter', dice: 'Dice', game: 'Game' };

  /** Turns a description into a spec. */
  C.plan = function (desc, kind, opts) {
    opts = opts || {}; desc = String(desc || '').trim(); var l = desc.toLowerCase();
    var T = (kind === 'site' ? SITE_T : APP_T).filter(function (x) { return x.re.test(l); })[0];
    var tid = T ? T.id : kind === 'site' ? 'business' : 'simple';
    var nm = C.nameFrom(desc);
    if (!nm && kind === 'app' && APP_NAMES[tid]) nm = /water/.test(l) && tid === 'habit' ? 'Water Tracker' : /memory|match/.test(l) && tid === 'game' ? 'Memory Game' : /guess/.test(l) && tid === 'game' ? 'Guess the Number' : /score/.test(l) && tid === 'counter' ? 'Score Keeper' : /pomodoro/.test(l) ? 'Pomodoro Timer' : APP_NAMES[tid];
    if (!nm) {
      var base = l.replace(/\b(?:a|an|the|my|our|simple|small|little|quick|basic|nice|cool|new|for|me|with|that|which|to|and|in|of|dark|light|mode|page|pages|section|sections)\b/g, ' ').replace(/\b(web ?site|web ?page|site|app|application|android|phone|mobile)\b/g, ' ');
      COLOR_RE.lastIndex = 0; base = base.replace(COLOR_RE, ' ').replace(/[^\w'’& -]/g, ' ').replace(/\s+/g, ' ').trim();
      nm = title(base.split(' ').slice(0, 3).join(' ')) || (kind === 'site' ? 'My Website' : 'My App');
    }
    nm = nm.replace(/\s+/g, ' ').trim().slice(0, 40);
    var cols = colorsIn(l), primary = cols[0] || pick(PALETTES[tid] || PALETTES.business, nm), accent = cols[1] || shade(primary, 0.3);
    var dark = /\b(dark|night|black background|dark mode|moody)\b/.test(l) && !/\bdark (?:red|blue|green|purple|orange|pink|teal|gray|grey|brown)\b/.test(l.replace(/dark mode/g, ''));
    var spec = {
      v: 1, kind: kind, template: tid, name: nm, desc: desc, created: opts.now || Date.now(), edits: [],
      title: nm, tagline: C.tagline(tid, desc), icon: (T && T.icon) || (kind === 'site' ? '🌐' : '✨'),
      theme: { primary: primary, accent: accent, header: primary, bg: dark ? '#0f172a' : '#ffffff', text: dark ? '#e5e7eb' : '#1f2937', dark: dark,
        font: /\b(serif|classic|elegant|fancy)\b/.test(l) ? 'serif' : /\b(playful|fun|kids?|cute)\b/.test(l) ? 'rounded' : /\b(mono|code|techy|retro)\b/.test(l) ? 'mono' : 'sans',
        radius: /\b(square|sharp)\b/.test(l) ? 2 : /\b(round|rounded|soft|bubbly)\b/.test(l) ? 22 : 12 },
      contact: { email: (desc.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [''])[0], phone: (desc.match(/\+?\d[\d\s().-]{7,}\d/) || [''])[0], address: '' },
      pages: [], app: null
    };
    if (kind === 'site') {
      var pages = ((T && T.pages) || ['home', 'about', 'services', 'contact']).slice();
      ['gallery', 'contact', 'faq', 'pricing', 'team', 'blog', 'reviews', 'menu', 'about', 'events', 'hours'].forEach(function (p) { if (new RegExp('\\b' + p + '\\b').test(l) && pages.indexOf(p) < 0) pages.push(p); });
      if (/\b(testimonials)\b/.test(l) && pages.indexOf('reviews') < 0) pages.push('reviews');
      spec.pages = pages.map(function (id) { return C.page(id, spec); });
    } else spec.app = C.appDefaults(tid, l);
    return spec;
  };
  C.tagline = function (tid, desc) {
    var T = { restaurant: 'Fresh food, made with love, served every day.', shop: 'Handpicked goods you\'ll love.', portfolio: 'Selected work and projects.', event: 'Join us — we can\'t wait to celebrate with you.',
      service: 'Friendly, reliable service you can count on.', blog: 'Stories, ideas and notes.', club: 'Come for the fun, stay for the people.', personal: 'Hi, welcome to my corner of the web.', business: 'Simple, honest and here to help.',
      todo: 'Get things done, one tap at a time.', shopping: 'Never forget the milk again.', notes: 'Your thoughts, saved on this phone.', tip: 'Split the bill and the tip in seconds.', calculator: 'Quick sums, big buttons.',
      timer: 'Stay on time.', counter: 'Count anything.', habit: 'Small steps every day.', expense: 'Know where your money goes.', quiz: 'Test what you know.', converter: 'Convert units instantly.', dice: 'Let chance decide.', game: 'A quick game for a quick break.', simple: 'Made with Wonder Assistant.' };
    var m = String(desc || '').match(/\b(?:slogan|tagline|motto)\s+(?:is\s+|of\s+)?["“]?([^"”]+)["”]?/i);
    return m ? cap(m[1].trim()) : T[tid] || T.business;
  };
  var ITEMS = {
    restaurant: [['House special', 'Our most-loved dish, slow-cooked and full of flavour.', '$14'], ['Fresh salad', 'Crisp greens, seasonal veg and a zesty dressing.', '$9'], ['Sweet treat', 'Baked this morning. Ask what\'s fresh today.', '$5'], ['Coffee & tea', 'Locally roasted coffee and loose-leaf teas.', '$3']],
    shop: [['Bestseller', 'The one everyone comes back for.', '$24'], ['New arrival', 'Just in — limited stock.', '$32'], ['Gift set', 'Beautifully wrapped and ready to give.', '$45']],
    portfolio: [['Project one', 'A short description of this project and your role.', ''], ['Project two', 'What it was, who it was for and the result.', ''], ['Project three', 'Another piece you\'re proud of.', '']],
    event: [['4:00 PM', 'Guests arrive', ''], ['5:00 PM', 'The main event', ''], ['6:30 PM', 'Food & drinks', ''], ['8:00 PM', 'Music and dancing', '']],
    service: [['Free estimate', 'Tell us what you need and we\'ll give you an honest quote.', ''], ['Same-week service', 'Fast, tidy and on time.', ''], ['Satisfaction guarantee', 'If it\'s not right, we\'ll make it right.', '']],
    blog: [['Welcome to the blog', 'The first post: why this blog exists and what\'s coming next.', 'Today'], ['Five things I learned this month', 'A short list of lessons, links and favourites.', 'This week'], ['Behind the scenes', 'How things really get made around here.', 'Last week']],
    club: [['Weekly meetup', 'Every Thursday at 7 PM. Everyone welcome.', ''], ['Monthly outing', 'A trip, a game or a get-together.', ''], ['Annual party', 'Our big celebration of the year.', '']],
    personal: [['What I do', 'A sentence or two about your work or studies.', ''], ['What I love', 'Hobbies, causes and favourite things.', ''], ['Say hi', 'The best way to reach me.', '']],
    business: [['What we do', 'A clear one-line summary of the service.', ''], ['Why us', 'Experienced, friendly and local.', ''], ['How it works', 'Get in touch, get a plan, get it done.', '']]
  };
  /** One page of a site, with sections suited to it. */
  C.page = function (id, spec) {
    var t = spec.template, n = spec.name, S = [], items = ITEMS[t] || ITEMS.business;
    switch (id) {
      case 'home': S.push({ type: 'hero', title: spec.title, text: spec.tagline, button: t === 'event' ? 'RSVP now' : t === 'shop' ? 'Shop now' : t === 'restaurant' ? 'See the menu' : 'Get in touch' });
        S.push({ type: 'features', title: t === 'restaurant' ? 'Why people love us' : t === 'event' ? 'The details' : 'Highlights', items: t === 'event' ? [['When', 'Saturday, 4 PM', ''], ['Where', 'Add the address here', ''], ['Dress code', 'Smart casual', '']] : items.slice(0, 3) });
        S.push({ type: 'cta', title: t === 'event' ? 'Will you be there?' : 'Ready when you are', text: t === 'event' ? 'Let us know by RSVPing.' : 'Get in touch today.', button: t === 'event' ? 'RSVP' : 'Contact us' }); break;
      case 'menu': case 'products': case 'services': case 'posts': case 'events': case 'schedule': S.push({ type: 'list', title: PAGE_NAMES[id], items: items }); break;
      case 'work': S.push({ type: 'gallery', title: 'Work', items: items.map(function (x) { return [x[0], '', '']; }) }); break;
      case 'about': S.push({ type: 'text', title: 'About ' + n, text: n + ' started with a simple idea: do one thing really well and treat everyone like a neighbour. Tell your story here — who you are, what you care about and what makes you different.' }); break;
      case 'gallery': S.push({ type: 'gallery', title: 'Gallery', items: [['Photo one', '', ''], ['Photo two', '', ''], ['Photo three', '', ''], ['Photo four', '', ''], ['Photo five', '', ''], ['Photo six', '', '']] }); break;
      case 'contact': S.push({ type: 'contact', title: 'Contact', text: 'Send us a message and we\'ll get back to you.' }); break;
      case 'rsvp': S.push({ type: 'rsvp', title: 'RSVP', text: 'Please let us know if you can make it.' }); break;
      case 'faq': S.push({ type: 'faq', title: 'Questions', items: [['Where is it?', 'Add the address and a map link here.', ''], ['Is there parking?', 'Yes, free parking nearby.', ''], ['Can I bring someone?', 'Of course — just let us know.', '']] }); break;
      case 'members': case 'team': S.push({ type: 'team', title: PAGE_NAMES[id], items: [['Alex', 'Organiser', ''], ['Sam', 'Treasurer', ''], ['Jordan', 'Events', '']] }); break;
      case 'join': S.push({ type: 'contact', title: 'Join us', text: 'Leave your details and we\'ll send you the next meetup.' }); break;
      case 'pricing': S.push({ type: 'pricing', title: 'Pricing', items: [['Basic', 'For getting started', '$19'], ['Plus', 'Most popular', '$39'], ['Pro', 'Everything included', '$79']] }); break;
      case 'reviews': S.push({ type: 'quotes', title: 'What people say', items: [['“Absolutely wonderful. Highly recommend!”', 'Jamie', ''], ['“Friendly, fast and fair.”', 'Priya', ''], ['“Best in town.”', 'Chris', '']] }); break;
      case 'blog': S.push({ type: 'list', title: 'Blog', items: t === 'blog' ? items : [['First post', 'Say hello and share what\'s new.', 'Today']] }); break;
      case 'hours': case 'location': S.push({ type: 'hours', title: 'Hours & location', items: [['Mon–Fri', '8 AM – 6 PM', ''], ['Saturday', '9 AM – 4 PM', ''], ['Sunday', 'Closed', '']] }); break;
      default: S.push({ type: 'text', title: title(id.replace(/-/g, ' ')), text: 'Write about ' + id.replace(/-/g, ' ') + ' here.' });
    }
    return { id: id, title: PAGE_NAMES[id] || title(id.replace(/-/g, ' ')), sections: S };
  };
  C.appDefaults = function (tid, l) {
    l = l || '';
    switch (tid) {
      case 'todo': return { items: ['Try my new app', 'Add a task with the box above', 'Tap a task to tick it off'] };
      case 'shopping': return { items: ['Milk', 'Bread', 'Eggs', 'Apples'] };
      case 'tip': return { tips: [10, 15, 18, 20, 25], currency: /\b(euros?|eur)\b|€/.test(l) ? '€' : /\b(pounds?|gbp)\b|£/.test(l) ? '£' : '$' };
      case 'timer': return { minutes: (function () { var m = l.match(/(\d+)\s*(?:-\s*)?(?:minute|min)/); return m ? +m[1] : /pomodoro/.test(l) ? 25 : 5; })() };
      case 'counter': return { step: 1, names: /score|scoreboard|keeper/.test(l) ? ['Home', 'Away'] : ['Count'] };
      case 'habit': return { habits: /water/.test(l) ? ['Glass 1', 'Glass 2', 'Glass 3', 'Glass 4', 'Glass 5', 'Glass 6', 'Glass 7', 'Glass 8'] : ['Drink water', 'Move for 20 minutes', 'Read 10 pages'] };
      case 'expense': return { categories: ['Food', 'Transport', 'Home', 'Fun', 'Other'], currency: /\b(euros?|eur)\b|€/.test(l) ? '€' : /\b(pounds?|gbp)\b|£/.test(l) ? '£' : '$' };
      case 'quiz': return { questions: [['What is the capital of France?', ['Paris', 'Rome', 'Madrid', 'Berlin'], 0], ['How many legs does a spider have?', ['6', '8', '10', '12'], 1], ['Which planet is known as the Red Planet?', ['Venus', 'Jupiter', 'Mars', 'Saturn'], 2], ['What is 7 × 8?', ['54', '56', '58', '64'], 1]] };
      case 'converter': return { pairs: [['km', 'mi', 0.621371], ['°C', '°F', 'c2f'], ['kg', 'lb', 2.20462], ['cm', 'in', 0.393701], ['L', 'gal', 0.264172]] };
      case 'dice': return { sides: (function () { var m = l.match(/\bd(\d+)\b|(\d+)[- ]sided/); return m ? +(m[1] || m[2]) : 6; })(), options: [] };
      case 'game': return { mode: /memory|match/.test(l) ? 'memory' : /guess/.test(l) ? 'guess' : 'tap' };
      default: return { sections: ['Welcome', 'How to use it', 'About'] };
    }
  };

  // ------------------------------------------------------------------ changes by voice
  var SECTION_WORDS = { gallery: 'gallery', photos: 'gallery', pictures: 'gallery', images: 'gallery', contact: 'contact', 'contact us': 'contact', about: 'about', 'about us': 'about', pricing: 'pricing', prices: 'pricing', faq: 'faq', questions: 'faq',
    testimonials: 'reviews', reviews: 'reviews', team: 'team', menu: 'menu', services: 'services', blog: 'blog', events: 'events', schedule: 'schedule', hours: 'hours', 'opening hours': 'hours', location: 'location', map: 'location', products: 'products', rsvp: 'rsvp', members: 'members', work: 'work', portfolio: 'work', join: 'join', posts: 'posts' };
  var SEC_RE = '(' + Object.keys(SECTION_WORDS).sort(function (a, b) { return b.length - a.length; }).join('|') + ')';
  function cname(t) { COLOR_RE.lastIndex = 0; var m = COLOR_RE.exec(t); return m ? (m[1] ? m[1].toLowerCase() + ' ' : '') + (m[2] || m[3]).toLowerCase() : 'that colour'; }
  function tail(t, l, part) { var i = l.lastIndexOf(part); return i >= 0 ? t.slice(i, i + part.length) : part; }
  /** Applies a spoken change. Returns { ok, spec, said } (a new spec) or { ok:false, said } when it isn't understood. */
  C.applyEdit = function (spec0, text) {
    var spec = JSON.parse(JSON.stringify(spec0)), t = String(text || '').trim().replace(/[.!?]+$/, ''), l = t.toLowerCase(), m, th = spec.theme, said = null;
    var cols = colorsIn(t), col = cols[0];
    function heroes(fn) { (spec.pages || []).forEach(function (p) { p.sections.forEach(fn); }); }
    if ((m = l.match(/\b(?:rename (?:it|the (?:app|site|website))|call it|name it|change the name to|change (?:its|the) name to|retitle it|title it|change the (?:title|heading) to|set the (?:title|name) to|make the (?:title|name) say)\s+(?:to\s+)?["“]?(.+?)["”]?$/))) {
      var nn = title(tail(t, l, m[1]).replace(/^["“]|["”]$/g, '').trim()).slice(0, 40); spec.name = nn; spec.title = nn;
      heroes(function (s) { if (s.type === 'hero') s.title = nn; if (s.type === 'text' && /^About /.test(s.title)) s.title = 'About ' + nn; });
      said = 'Renamed it to ' + nn + '.';
    } else if ((m = l.match(/\b(?:change|set|make) the (?:tagline|subtitle|slogan|motto)(?: to| say)?\s+["“]?(.+?)["”]?$/))) {
      var tg = cap(tail(t, l, m[1])); spec.tagline = tg; heroes(function (s) { if (s.type === 'hero') s.text = tg; }); said = 'New tagline: “' + tg + '”.';
    } else if (/\b(dark mode|make it dark|dark theme|darker background|night mode|black background|dark look)\b/.test(l) && !/\b(no|not|turn off|remove)\b/.test(l)) { th.dark = true; th.bg = '#0f172a'; th.text = '#e5e7eb'; said = 'Switched to a dark look.'; }
    else if (/\b(light mode|light theme|make it light|white background|turn off dark|no dark|light look)\b/.test(l)) { th.dark = false; th.bg = '#ffffff'; th.text = '#1f2937'; said = 'Switched to a light look.'; }
    else if (col && /\b(header|top bar|navigation|nav|banner|hero)\b/.test(l)) { th.header = col; said = 'The header is now ' + cname(t) + '.'; }
    else if (col && /\bbackground\b/.test(l)) { th.bg = col; th.dark = lum(col) < 0.45; th.text = th.dark ? '#f3f4f6' : '#1f2937'; said = 'The background is now ' + cname(t) + '.'; }
    else if (col && /\b(button|buttons|links?|accent)\b/.test(l)) { th.accent = col; said = 'The buttons are now ' + cname(t) + '.'; }
    else if (col && /\b(text|writing|font colou?r|words)\b/.test(l)) { th.text = col; said = 'The text is now ' + cname(t) + '.'; }
    else if (col && /\bfooter\b/.test(l)) { th.footer = col; said = 'The footer is now ' + cname(t) + '.'; }
    else if (col && /\b(title|heading|headings)\b/.test(l)) { th.heading = col; said = 'The headings are now ' + cname(t) + '.'; }
    else if (col) { th.primary = col; th.header = col; th.accent = cols[1] || shade(col, 0.3); said = 'Changed the colours to ' + cname(t) + '.'; }
    else if (/\b(font|typeface|lettering)\b/.test(l) || (/\b(serif|monospace|handwritten|elegant|playful)\b/.test(l) && /\b(make|use|change|switch)\b/.test(l))) {
      th.font = /\b(sans)/.test(l) ? 'sans' : /\b(serif|elegant|classic|fancy|times)\b/.test(l) ? 'serif' : /\b(mono|monospace|code|typewriter)\b/.test(l) ? 'mono' : /\b(playful|fun|round|rounded|friendly|handwritten)\b/.test(l) ? 'rounded' : 'sans';
      said = 'Changed the font to ' + { serif: 'a classic serif', mono: 'a typewriter style', rounded: 'a rounded, friendly style', sans: 'a clean sans-serif' }[th.font] + '.';
    } else if (/\b(round(?:ed)?|curvy|soft) (?:corners|buttons|edges|cards)\b|\bmake (?:the )?(?:buttons|corners|cards|it) (?:more )?(?:round|rounded)\b/.test(l)) { th.radius = 22; said = 'Rounded the corners.'; }
    else if (/\b(square|sharp) (?:corners|buttons|edges|cards)\b|\bmake (?:the )?(?:buttons|corners|cards) (?:square|sharp)\b/.test(l)) { th.radius = 2; said = 'Squared the corners.'; }
    else if (/\b(bigger|larger|huge) (?:text|font|writing|letters)\b|\bmake (?:the )?(?:text|font|writing) (?:bigger|larger)\b/.test(l)) { th.scale = Math.min(1.5, Math.round(((th.scale || 1) + 0.15) * 100) / 100); said = 'Made the text bigger.'; }
    else if (/\b(smaller|tiny) (?:text|font|writing|letters)\b|\bmake (?:the )?(?:text|font|writing) smaller\b/.test(l)) { th.scale = Math.max(0.8, Math.round(((th.scale || 1) - 0.12) * 100) / 100); said = 'Made the text smaller.'; }
    else if (spec.kind === 'site' && (m = l.match(/\b(?:add|create|make)(?: a| an| another)? (?:new )?page (?:called|named|for|about) ["“]?(.+?)["”]?$/))) {
      var cid = slug(m[1]), ct = title(tail(t, l, m[1]));
      if (spec.pages.some(function (p) { return p.id === cid || p.id === SECTION_WORDS[m[1]]; })) said = 'There\'s already a page called ' + ct + '.';
      else { var pg = SECTION_WORDS[m[1]] ? C.page(SECTION_WORDS[m[1]], spec) : C.page(cid, spec); if (!SECTION_WORDS[m[1]]) pg.title = ct; spec.pages.push(pg); said = 'Added a page called ' + pg.title + '.'; }
    } else if (spec.kind === 'site' && (m = l.match(new RegExp('\\b(?:add|put|insert|include|create|make|give (?:it|me))(?: (?:a|an|the|some|my))? (?:new )?' + SEC_RE + '(?: (?:page|section|tab|area|part))?\\b')))) {
      var pid = SECTION_WORDS[m[1]];
      if (spec.pages.some(function (p) { return p.id === pid; })) said = 'It already has a ' + (PAGE_NAMES[pid] || pid) + ' page.';
      else { spec.pages.push(C.page(pid, spec)); said = 'Added a ' + (PAGE_NAMES[pid] || pid) + ' page.'; }
    } else if (spec.kind === 'site' && (m = l.match(new RegExp('\\b(?:remove|delete|drop|take out|get rid of|hide)(?: the| my)? ' + SEC_RE + '(?: (?:page|section|tab))?\\b')))) {
      var rid = SECTION_WORDS[m[1]], before = spec.pages.length;
      spec.pages = spec.pages.filter(function (p) { return p.id !== rid; }); said = spec.pages.length < before ? 'Removed the ' + (PAGE_NAMES[rid] || rid) + ' page.' : null;
      if (!said) return { ok: false, said: 'There\'s no ' + (PAGE_NAMES[rid] || rid) + ' page to remove.' };
    } else if ((m = l.match(/\b(?:phone|phone number|number) (?:is|to)\s+(\+?\d[\d\s().-]{6,}\d)/)) || (m = l.match(/\badd (?:my |the |a )?phone(?: number)?\s+(\+?\d[\d\s().-]{6,}\d)/))) { spec.contact.phone = m[1]; said = 'Added the phone number.'; }
    else if ((m = t.match(/[\w.+-]+@[\w-]+\.[\w.]+/))) { spec.contact.email = m[0]; said = 'Added the email address ' + m[0] + '.'; }
    else if ((m = l.match(/\baddress (?:is|to)\s+(.+)$/))) { spec.contact.address = cap(tail(t, l, m[1])); said = 'Added the address.'; }
    else if (spec.kind === 'app' && (m = l.match(/\badd (?:a |an |the )?(?:task|item|habit|question|category|option|note)s?(?: called| named| for| to)?\s+["“]?(.+?)["”]?$/))) {
      var what = cap(tail(t, l, m[1])), A = spec.app || (spec.app = {});
      if (A.items) A.items.push(what); else if (A.habits) A.habits.push(what); else if (A.categories) A.categories.push(what); else if (A.sections) A.sections.push(what); else A.items = [what];
      said = 'Added “' + what + '”.';
    } else if (spec.kind === 'app' && spec.template === 'timer' && (m = l.match(/(\d+)\s*(?:minute|min)/))) { spec.app.minutes = +m[1]; said = 'The timer now starts at ' + m[1] + ' minutes.'; }
    else if (spec.kind === 'app' && spec.template === 'dice' && (m = l.match(/(\d+)[- ]sided|\bd(\d+)\b/))) { spec.app.sides = +(m[1] || m[2]); said = 'It now rolls a ' + spec.app.sides + '-sided die.'; }
    if (!said) return { ok: false, said: 'I can change the colours, the font, the name or tagline, light or dark, rounded corners or text size' + (spec.kind === 'site' ? ', and add or remove pages like contact, gallery, menu, pricing, FAQ or reviews' : ', and add items') + '. What should I change?' };
    spec.edits = (spec.edits || []).concat([{ t: t, at: Date.now() }]).slice(-50);
    spec.rev = (spec.rev || 1) + 1;
    return { ok: true, spec: spec, said: said };
  };

  // ------------------------------------------------------------------ rendering: sites
  var FONTS = { sans: 'system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif', serif: 'Georgia,"Times New Roman",Times,serif', mono: 'ui-monospace,Menlo,Consolas,"Courier New",monospace', rounded: '"Trebuchet MS","Segoe UI Rounded","Comic Sans MS",system-ui,sans-serif' };
  function css(spec) {
    var t = spec.theme, hdr = t.header || t.primary, sc = t.scale || 1, card = t.dark ? 'rgba(255,255,255,.06)' : '#ffffff', line = t.dark ? 'rgba(255,255,255,.14)' : '#e5e7eb', soft = t.dark ? 'rgba(255,255,255,.05)' : shade(t.primary, 0.92);
    return '/* ' + spec.name + ' — made with Wonder Assistant */\n:root{--p:' + t.primary + ';--a:' + t.accent + ';--h:' + hdr + ';--hi:' + ink(hdr) + ';--ai:' + ink(t.accent) + ';--pi:' + ink(t.primary) + ';--bg:' + t.bg + ';--tx:' + t.text + ';--hd:' + (t.heading || t.text) + ';--card:' + card + ';--line:' + line + ';--soft:' + soft + ';--r:' + t.radius + 'px;--ft:' + (t.footer || (t.dark ? '#020617' : '#111827')) + '}\n' +
      '*{box-sizing:border-box}html{font-size:' + Math.round(16 * sc) + 'px}body{margin:0;font-family:' + FONTS[t.font || 'sans'] + ';background:var(--bg);color:var(--tx);line-height:1.6}\n' +
      'a{color:var(--a)}img{max-width:100%}h1,h2,h3{color:var(--hd);line-height:1.2}\n' +
      'header.top{background:var(--h);color:var(--hi);position:sticky;top:0;z-index:5;box-shadow:0 2px 12px rgba(0,0,0,.12)}\n' +
      '.bar{max-width:1040px;margin:auto;display:flex;align-items:center;justify-content:space-between;padding:12px 18px;position:relative}\n' +
      '.brand{font-weight:800;font-size:1.15rem;color:var(--hi);text-decoration:none;display:flex;gap:8px;align-items:center}\n' +
      'nav a{color:var(--hi);text-decoration:none;margin-left:16px;opacity:.88;font-weight:600}nav a.on{opacity:1;border-bottom:2px solid currentColor}\n' +
      '.menu-btn{display:none;background:none;border:0;color:var(--hi);font-size:1.6rem}\n' +
      '@media (max-width:700px){.menu-btn{display:block}nav{display:none;position:absolute;left:0;right:0;top:100%;background:var(--h);padding:6px 18px 14px}nav.open{display:block}nav a{display:block;margin:10px 0}}\n' +
      'main{max-width:1040px;margin:auto;padding:0 18px}section{padding:38px 0}\n' +
      '.hero{text-align:center;padding:64px 18px;background:linear-gradient(135deg,var(--p),var(--a));color:var(--pi);border-radius:0 0 var(--r) var(--r);margin:0 -18px}\n' +
      '.hero h1{font-size:2.3rem;margin:0 0 10px;color:inherit}.hero p{font-size:1.12rem;opacity:.95;margin:0 auto 22px;max-width:620px}\n' +
      '.btn{display:inline-block;background:var(--a);color:var(--ai);padding:12px 22px;border-radius:var(--r);text-decoration:none;font-weight:700;border:0;font-size:1rem;cursor:pointer}\n' +
      '.hero .btn{background:#fff;color:#111827}\n' +
      '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px}\n' +
      '.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px;box-shadow:0 1px 3px rgba(0,0,0,.05)}\n' +
      '.card h3{margin:0 0 6px}.price{font-weight:800;color:var(--a);font-size:1.1rem}\n' +
      '.ph{aspect-ratio:4/3;border-radius:var(--r);display:flex;align-items:flex-end;padding:12px;color:#fff;font-weight:700;cursor:zoom-in}\n' +
      '.cta{background:var(--soft);border-radius:var(--r);text-align:center;padding:34px 18px;margin:20px 0}\n' +
      'form{display:grid;gap:12px;max-width:520px}input,textarea,select{font:inherit;padding:12px;border-radius:calc(var(--r) / 2 + 4px);border:1px solid var(--line);background:var(--card);color:var(--tx)}\n' +
      '.ok{background:#dcfce7;color:#166534;padding:12px;border-radius:var(--r);display:none}.ok.show{display:block}\n' +
      'details{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;margin:10px 0}summary{font-weight:700;cursor:pointer}\n' +
      'blockquote{margin:0;font-size:1.08rem}footer{background:var(--ft);color:#e5e7eb;text-align:center;padding:24px 18px;margin-top:40px;font-size:.9rem}footer a{color:#e5e7eb}\n' +
      '.lb{position:fixed;inset:0;background:rgba(0,0,0,.8);display:none;align-items:center;justify-content:center;z-index:9}.lb.show{display:flex}.lb div{width:84vw;max-width:640px}\n' +
      '.contact-lines p{margin:4px 0}.muted{opacity:.72}\n';
  }
  function navHtml(spec, cur) {
    return '<header class="top"><div class="bar"><a class="brand" href="index.html"><span>' + spec.icon + '</span>' + esc(spec.name) + '</a>' +
      '<button class="menu-btn" aria-label="Menu" onclick="document.querySelector(\'nav\').classList.toggle(\'open\')">☰</button><nav>' +
      spec.pages.map(function (p) { return '<a href="' + (p.id === 'home' ? 'index.html' : p.id + '.html') + '"' + (p.id === cur ? ' class="on"' : '') + '>' + esc(p.title) + '</a>'; }).join('') + '</nav></div></header>';
  }
  function has(spec, id) { return spec.pages.some(function (p) { return p.id === id; }); }
  function linkFor(spec, word) { var w = /rsvp/i.test(word) ? 'rsvp' : /menu/i.test(word) ? 'menu' : /shop/i.test(word) ? 'products' : 'contact'; return has(spec, w) ? w + '.html' : has(spec, 'contact') ? 'contact.html' : has(spec, 'rsvp') ? 'rsvp.html' : 'index.html'; }
  function phColor(spec, i) { var c = [spec.theme.primary, spec.theme.accent, shade(spec.theme.primary, -0.25), shade(spec.theme.accent, -0.2)]; return 'background:linear-gradient(135deg,' + c[i % 4] + ',' + c[(i + 1) % 4] + ')'; }
  function sectionHtml(s, spec) {
    var it = s.items || [];
    switch (s.type) {
      case 'hero': return '<section class="hero"><h1>' + esc(s.title) + '</h1><p>' + esc(s.text) + '</p>' + (s.button ? '<a class="btn" href="' + linkFor(spec, s.button) + '">' + esc(s.button) + '</a>' : '') + '</section>';
      case 'features': case 'list': return '<section><h2>' + esc(s.title) + '</h2><div class="grid">' + it.map(function (x) { return '<div class="card"><h3>' + esc(x[0]) + '</h3><p>' + esc(x[1]) + '</p>' + (x[2] ? '<div class="price">' + esc(x[2]) + '</div>' : '') + '</div>'; }).join('') + '</div></section>';
      case 'pricing': return '<section><h2>' + esc(s.title) + '</h2><div class="grid">' + it.map(function (x) { return '<div class="card" style="text-align:center"><h3>' + esc(x[0]) + '</h3><div class="price" style="font-size:2rem">' + esc(x[2]) + '</div><p class="muted">' + esc(x[1]) + '</p><a class="btn" href="' + linkFor(spec, 'contact') + '">Choose</a></div>'; }).join('') + '</div></section>';
      case 'gallery': return '<section><h2>' + esc(s.title) + '</h2><div class="grid">' + it.map(function (x, i) { return '<div class="ph" style="' + phColor(spec, i) + '" data-lb>' + esc(x[0]) + '</div>'; }).join('') + '</div><p class="muted">Tip: replace these with your own photos.</p><div class="lb" onclick="this.classList.remove(\'show\')"><div></div></div></section>';
      case 'text': return '<section><h2>' + esc(s.title) + '</h2><p>' + esc(s.text) + '</p></section>';
      case 'cta': return '<section class="cta"><h2>' + esc(s.title) + '</h2><p>' + esc(s.text) + '</p><a class="btn" href="' + linkFor(spec, s.button || '') + '">' + esc(s.button || 'Contact') + '</a></section>';
      case 'contact': case 'rsvp': {
        var c = spec.contact || {}, lines = (c.phone ? '<p>📞 <a href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">' + esc(c.phone) + '</a></p>' : '') + (c.email ? '<p>✉️ <a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a></p>' : '') + (c.address ? '<p>📍 ' + esc(c.address) + '</p>' : '');
        return '<section><h2>' + esc(s.title) + '</h2><p>' + esc(s.text) + '</p>' + (lines ? '<div class="contact-lines">' + lines + '</div>' : '') +
          '<form data-form="' + s.type + '"' + (c.email ? ' data-mail="' + esc(c.email) + '"' : '') + '><input name="name" placeholder="Your name" required>' + (s.type === 'rsvp' ? '<select name="coming"><option>Yes, I\'ll be there</option><option>Sorry, can\'t make it</option></select><input name="guests" type="number" min="0" value="1" placeholder="Guests">' : '<input name="email" type="email" placeholder="Email" required>') +
          '<textarea name="message" rows="4" placeholder="' + (s.type === 'rsvp' ? 'A note (optional)' : 'Message') + '"></textarea><button class="btn" type="submit">' + (s.type === 'rsvp' ? 'Send RSVP' : 'Send') + '</button><div class="ok">Thanks! ' + (c.email ? 'Your email app will open to send it.' : 'Your message was saved on this device.') + '</div></form></section>';
      }
      case 'faq': return '<section><h2>' + esc(s.title) + '</h2>' + it.map(function (x) { return '<details><summary>' + esc(x[0]) + '</summary><p>' + esc(x[1]) + '</p></details>'; }).join('') + '</section>';
      case 'team': return '<section><h2>' + esc(s.title) + '</h2><div class="grid">' + it.map(function (x, i) { return '<div class="card" style="text-align:center"><div style="width:72px;height:72px;border-radius:50%;margin:0 auto 10px;' + phColor(spec, i) + '"></div><h3>' + esc(x[0]) + '</h3><p class="muted">' + esc(x[1]) + '</p></div>'; }).join('') + '</div></section>';
      case 'quotes': return '<section><h2>' + esc(s.title) + '</h2><div class="grid">' + it.map(function (x) { return '<div class="card"><blockquote>' + esc(x[0]) + '</blockquote><p class="muted">— ' + esc(x[1]) + '</p></div>'; }).join('') + '</div></section>';
      case 'hours': return '<section><h2>' + esc(s.title) + '</h2><div class="card">' + it.map(function (x) { return '<p><b>' + esc(x[0]) + '</b> · ' + esc(x[1]) + '</p>'; }).join('') + (spec.contact && spec.contact.address ? '<p>📍 ' + esc(spec.contact.address) + '</p>' : '') + '</div></section>';
    }
    return '';
  }
  var SITE_JS = '// Made with Wonder Assistant: forms and the photo viewer. No tracking, no outside scripts.\n' +
    'document.querySelectorAll("form[data-form]").forEach(function(f){f.addEventListener("submit",function(e){e.preventDefault();var d={};new FormData(f).forEach(function(v,k){d[k]=v});' +
    'try{var a=JSON.parse(localStorage.getItem("pp_msgs")||"[]");a.push({at:Date.now(),kind:f.dataset.form,data:d});localStorage.setItem("pp_msgs",JSON.stringify(a))}catch(x){}' +
    'f.querySelector(".ok").classList.add("show");var to=f.getAttribute("data-mail");if(to){location.href="mailto:"+to+"?subject="+encodeURIComponent((f.dataset.form==="rsvp"?"RSVP from ":"Message from ")+(d.name||""))+"&body="+encodeURIComponent(Object.keys(d).map(function(k){return k+": "+d[k]}).join("\\n"))}f.reset()})});\n' +
    'document.querySelectorAll("[data-lb]").forEach(function(p){p.addEventListener("click",function(){var lb=p.closest("section").querySelector(".lb");lb.firstChild.innerHTML="";var c=p.cloneNode(true);c.style.cursor="default";lb.firstChild.appendChild(c);lb.classList.add("show")})});\n' +
    'if("serviceWorker" in navigator&&location.protocol.indexOf("http")===0)navigator.serviceWorker.register("sw.js").catch(function(){});\n';
  function head(spec, ttl) {
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n<title>' + esc(ttl) + '</title>\n' +
      '<meta name="description" content="' + esc(spec.tagline) + '"><meta name="theme-color" content="' + (spec.theme.header || spec.theme.primary) + '">\n<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon.svg">\n<link rel="stylesheet" href="style.css"></head>\n<body>\n';
  }
  function pageHtml(spec, p) {
    return head(spec, p.id === 'home' ? spec.title : p.title + ' · ' + spec.name) + navHtml(spec, p.id) + '\n<main>\n' + p.sections.map(function (s) { return sectionHtml(s, spec); }).join('\n') +
      '\n</main>\n<footer>© ' + new Date(spec.created || Date.now()).getFullYear() + ' ' + esc(spec.name) + ' · Made with Wonder Assistant</footer>\n<script src="app.js"></script>\n</body></html>\n';
  }
  function iconSvg(spec) { return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="22" fill="' + spec.theme.primary + '"/><text x="48" y="63" font-size="46" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="' + ink(spec.theme.primary) + '">' + esc((spec.name || '?').trim().charAt(0).toUpperCase()) + '</text></svg>'; }
  function manifest(spec) { return JSON.stringify({ name: spec.name, short_name: spec.name.slice(0, 12), description: spec.tagline, start_url: 'index.html', display: 'standalone', background_color: spec.theme.bg, theme_color: spec.theme.header || spec.theme.primary, icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }] }, null, 2) + '\n'; }
  function sw(files, rev) { return '// Offline cache so it works as an installed web app (when served over https).\nvar C="pp-' + slug(String(rev || 1)) + '",F=' + JSON.stringify(files.filter(function (f) { return !/(sw\.js|README\.md)$/.test(f); })) + ';\nself.addEventListener("install",function(e){e.waitUntil(caches.open(C).then(function(c){return c.addAll(F)}))});\nself.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(x){return x!==C}).map(function(x){return caches.delete(x)}))}))});\nself.addEventListener("fetch",function(e){e.respondWith(caches.match(e.request).then(function(r){return r||fetch(e.request)}))});\n'; }
  function readme(spec) { return '# ' + spec.name + '\n\n' + (spec.kind === 'site' ? 'A website' : 'An app') + ' made with Wonder Assistant from: “' + spec.desc + '”.\n\nOpen index.html in any browser. To put it online, upload this folder to any static host (GitHub Pages, Netlify, Cloudflare Pages…). Served over https it can also be installed as a web app (it has a manifest and an offline cache).\n' + (spec.edits && spec.edits.length ? '\nChanges asked for:\n' + spec.edits.map(function (e) { return '- ' + e.t; }).join('\n') + '\n' : '') + '\nIt is a simple starter, not a finished professional product: check the wording and add your own photos and details.\n'; }

  // ------------------------------------------------------------------ rendering: apps (one page, saves on the device)
  function appCss(spec) {
    var t = spec.theme, hdr = t.header || t.primary, card = t.dark ? 'rgba(255,255,255,.07)' : '#fff', line = t.dark ? 'rgba(255,255,255,.15)' : '#e5e7eb';
    return '/* ' + spec.name + ' — made with Wonder Assistant */\n:root{--p:' + t.primary + ';--a:' + t.accent + ';--h:' + hdr + ';--hi:' + ink(hdr) + ';--ai:' + ink(t.accent) + ';--bg:' + t.bg + ';--tx:' + t.text + ';--card:' + card + ';--line:' + line + ';--r:' + t.radius + 'px}\n' +
      '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html{font-size:' + Math.round(17 * (t.scale || 1)) + 'px}body{margin:0;font-family:' + FONTS[t.font || 'sans'] + ';background:var(--bg);color:var(--tx);min-height:100vh}\n' +
      'header{background:var(--h);color:var(--hi);padding:18px 18px 16px;font-weight:800;font-size:1.3rem;display:flex;gap:10px;align-items:center;box-shadow:0 2px 10px rgba(0,0,0,.15)}header small{display:block;font-weight:500;font-size:.8rem;opacity:.85}\n' +
      'main{padding:16px;max-width:640px;margin:auto}.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:16px;margin-bottom:14px}\n' +
      '.row{display:flex;gap:10px;align-items:center}.row>*{flex:1}input,select,textarea{font:inherit;padding:12px;border-radius:calc(var(--r) / 2 + 4px);border:1px solid var(--line);background:var(--card);color:var(--tx);width:100%}\n' +
      'button{font:inherit;font-weight:700;border:0;border-radius:var(--r);padding:12px 16px;background:var(--a);color:var(--ai);cursor:pointer}button.ghost{background:transparent;color:var(--tx);border:1px solid var(--line)}button.big{font-size:1.4rem;padding:18px;width:100%}\n' +
      'ul{list-style:none;padding:0;margin:0}li{display:flex;align-items:center;gap:10px;padding:12px 4px;border-bottom:1px solid var(--line)}li span{flex:1}li.done span{text-decoration:line-through;opacity:.55}li button{padding:6px 10px;background:transparent;color:var(--tx);opacity:.6}\n' +
      '.big-num{font-size:3.4rem;font-weight:800;text-align:center;margin:10px 0;font-variant-numeric:tabular-nums}.muted{opacity:.7;font-size:.9rem}.center{text-align:center}\n' +
      '.chips{display:flex;flex-wrap:wrap;gap:8px}.chips button{flex:1;min-width:60px}.chips button.on{outline:3px solid var(--p)}\n' +
      '.grid4{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.tile{aspect-ratio:1;border-radius:var(--r);background:var(--p);color:#fff;font-size:1.8rem;display:flex;align-items:center;justify-content:center}\n' +
      '.foot{text-align:center;opacity:.55;font-size:.75rem;padding:20px}\n';
  }
  var APP_HELPERS = 'var K="ppapp_"+' + '"%SLUG%";function load(d){try{var v=JSON.parse(localStorage.getItem(K));return v==null?d:v}catch(e){return d}}function save(v){localStorage.setItem(K,JSON.stringify(v))}\nfunction $(s){return document.querySelector(s)}function h(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c]})}\n';
  function listApp(cfgKey, ph, cta) {
    return { html: '<div class="card"><form id="f" class="row"><input id="t" placeholder="' + ph + '" autocomplete="off"><button style="flex:0 0 auto">' + cta + '</button></form></div><div class="card"><ul id="l"></ul><p class="muted center" id="e">Nothing here yet.</p></div><div class="row"><button class="ghost" id="clr">Clear ticked</button></div>',
      js: 'var S=load({items:CFG.' + cfgKey + '.map(function(t){return{t:t,d:false}})});function draw(){$("#l").innerHTML=S.items.map(function(x,i){return"<li class=\\""+(x.d?"done":"")+"\\" data-i=\\""+i+"\\"><input type=checkbox style=\\"width:auto\\" "+(x.d?"checked":"")+"><span>"+h(x.t)+"</span><button data-x=\\""+i+"\\">✕</button></li>"}).join("");$("#e").style.display=S.items.length?"none":"block";save(S)}\n' +
        '$("#f").onsubmit=function(e){e.preventDefault();var v=$("#t").value.trim();if(v){S.items.push({t:v,d:false});$("#t").value="";draw()}};$("#l").onclick=function(e){var x=e.target.getAttribute("data-x");if(x!=null){S.items.splice(+x,1);return draw()}var li=e.target.closest("li");if(li){var it=S.items[+li.dataset.i];it.d=!it.d;draw()}};$("#clr").onclick=function(){S.items=S.items.filter(function(x){return!x.d});draw()};draw();\n' };
  }
  var APP_BODY = {
    todo: function () { return listApp('items', 'Add a task…', 'Add'); },
    shopping: function () { return listApp('items', 'Add an item…', 'Add'); },
    habit: function () { return { html: '<div class="card"><div class="muted" id="day"></div><ul id="l"></ul></div><div class="card center"><div class="big-num" id="n">0</div><div class="muted">done today · <span id="st">0</span>-day streak</div></div>',
      js: 'var today=new Date().toDateString(),S=load({day:today,done:{},streak:0,last:""});if(S.day!==today){var y=new Date(Date.now()-864e5).toDateString();S.streak=(S.last===y)?S.streak:0;S.day=today;S.done={}}\nfunction draw(){var n=0;$("#day").textContent=new Date().toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric"});$("#l").innerHTML=CFG.habits.map(function(x,i){if(S.done[i])n++;return"<li class=\\""+(S.done[i]?"done":"")+"\\" data-i=\\""+i+"\\"><input type=checkbox style=\\"width:auto\\" "+(S.done[i]?"checked":"")+"><span>"+h(x)+"</span></li>"}).join("");if(n===CFG.habits.length&&S.last!==today){S.streak++;S.last=today}$("#n").textContent=n+" / "+CFG.habits.length;$("#st").textContent=S.streak;save(S)}\n$("#l").onclick=function(e){var li=e.target.closest("li");if(li){S.done[li.dataset.i]=!S.done[li.dataset.i];draw()}};draw();\n' }; },
    notes: function () { return { html: '<div class="card"><textarea id="t" rows="4" placeholder="Write a note…"></textarea><div class="row" style="margin-top:10px"><button id="add">Save note</button></div></div><input id="q" placeholder="Search notes" style="margin-bottom:12px"><div id="l"></div>',
      js: 'var S=load({notes:[]});function draw(){var q=$("#q").value.toLowerCase();$("#l").innerHTML=S.notes.map(function(n,i){return n.t.toLowerCase().indexOf(q)<0?"":"<div class=\\"card\\"><div style=\\"white-space:pre-wrap\\">"+h(n.t)+"</div><div class=\\"row muted\\" style=\\"margin-top:8px\\"><span>"+new Date(n.at).toLocaleString()+"</span><button class=\\"ghost\\" style=\\"flex:0 0 auto\\" data-x=\\""+i+"\\">Delete</button></div></div>"}).join("")||"<p class=\\"muted center\\">No notes yet.</p>";save(S)}\n$("#add").onclick=function(){var v=$("#t").value.trim();if(v){S.notes.unshift({t:v,at:Date.now()});$("#t").value="";draw()}};$("#q").oninput=draw;$("#l").onclick=function(e){var x=e.target.getAttribute("data-x");if(x!=null&&confirm("Delete this note?")){S.notes.splice(+x,1);draw()}};draw();\n' }; },
    tip: function () { return { html: '<div class="card"><label class="muted">Bill</label><input id="b" type="number" inputmode="decimal" placeholder="0.00"><label class="muted" style="display:block;margin-top:12px">Tip</label><div class="chips" id="c"></div><label class="muted" style="display:block;margin-top:12px">People</label><div class="row"><button class="ghost" id="m">−</button><div class="big-num" id="p" style="font-size:2rem">1</div><button class="ghost" id="pl">+</button></div></div><div class="card center"><div class="muted">Each person pays</div><div class="big-num" id="r">0</div><div class="muted" id="d"></div></div>',
      js: 'var S=load({tip:CFG.tips[2]||15,p:1});function f(n){return CFG.currency+n.toFixed(2)}function draw(){$("#c").innerHTML=CFG.tips.map(function(t){return"<button class=\\""+(t===S.tip?"on":"")+"\\" data-t=\\""+t+"\\">"+t+"%</button>"}).join("");$("#p").textContent=S.p;var b=parseFloat($("#b").value)||0,tip=b*S.tip/100;$("#r").textContent=f((b+tip)/S.p);$("#d").textContent="Tip "+f(tip)+" · Total "+f(b+tip);save(S)}\n$("#c").onclick=function(e){var t=e.target.getAttribute("data-t");if(t){S.tip=+t;draw()}};$("#m").onclick=function(){S.p=Math.max(1,S.p-1);draw()};$("#pl").onclick=function(){S.p++;draw()};$("#b").oninput=draw;draw();\n' }; },
    expense: function () { return { html: '<div class="card"><div class="row"><input id="a" type="number" inputmode="decimal" placeholder="Amount"><select id="c"></select></div><div class="row" style="margin-top:10px"><input id="n" placeholder="What for? (optional)"><button id="add" style="flex:0 0 auto">Add</button></div></div><div class="card center"><div class="muted">This month</div><div class="big-num" id="tot">0</div><div id="by" class="muted"></div></div><div class="card"><ul id="l"></ul></div>',
      js: 'var S=load({x:[]});function f(n){return CFG.currency+n.toFixed(2)}$("#c").innerHTML=CFG.categories.map(function(c){return"<option>"+h(c)+"</option>"}).join("");function draw(){var m=new Date().toISOString().slice(0,7),t=0,by={};S.x.forEach(function(e){if(e.d.slice(0,7)===m){t+=e.a;by[e.c]=(by[e.c]||0)+e.a}});$("#tot").textContent=f(t);$("#by").textContent=Object.keys(by).map(function(k){return k+" "+f(by[k])}).join(" · ");$("#l").innerHTML=S.x.slice(0,50).map(function(e,i){return"<li><span>"+h(e.n||e.c)+" <span class=muted>"+e.d.slice(5,10)+"</span></span><b>"+f(e.a)+"</b><button data-x=\\""+i+"\\">✕</button></li>"}).join("");save(S)}\n$("#add").onclick=function(){var a=parseFloat($("#a").value);if(a>0){S.x.unshift({a:a,c:$("#c").value,n:$("#n").value.trim(),d:new Date().toISOString()});$("#a").value="";$("#n").value="";draw()}};$("#l").onclick=function(e){var x=e.target.getAttribute("data-x");if(x!=null){S.x.splice(+x,1);draw()}};draw();\n' }; },
    timer: function () { return { html: '<div class="card center"><div class="big-num" id="d" style="font-size:4.4rem">0:00</div><div class="row"><button class="ghost" id="m">−1 min</button><button class="ghost" id="p">+1 min</button></div><div class="row" style="margin-top:12px"><button class="big" id="go">Start</button></div><button class="ghost" id="rs" style="margin-top:10px;width:100%">Reset</button></div>',
      js: 'var base=CFG.minutes*60,left=base,run=null,end=0;function fmt(s){s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+":"+("0"+s%60).slice(-2)}function draw(){$("#d").textContent=fmt(left);$("#go").textContent=run?"Pause":(left<base?"Resume":"Start")}\nfunction tick(){left=(end-Date.now())/1000;if(left<=0){left=0;clearInterval(run);run=null;try{navigator.vibrate&&navigator.vibrate([400,200,400,200,400])}catch(e){}try{var a=new(window.AudioContext||window.webkitAudioContext)(),o=a.createOscillator();o.connect(a.destination);o.frequency.value=880;o.start();setTimeout(function(){o.stop()},900)}catch(e){}$("#d").textContent="Done!";$("#go").textContent="Start";left=base;return}draw()}\n$("#go").onclick=function(){if(run){clearInterval(run);run=null}else{end=Date.now()+left*1000;run=setInterval(tick,250)}draw()};$("#rs").onclick=function(){clearInterval(run);run=null;left=base;draw()};$("#p").onclick=function(){base+=60;if(!run)left=base;else end+=60000;draw()};$("#m").onclick=function(){if(base>60){base-=60;if(!run)left=base;else end-=60000}draw()};draw();\n' }; },
    counter: function () { return { html: '<div id="w"></div><button class="ghost" id="rs" style="width:100%">Reset all</button>',
      js: 'var S=load({n:CFG.names.map(function(){return 0})});function draw(){$("#w").innerHTML=CFG.names.map(function(nm,i){return"<div class=\\"card center\\"><div class=muted>"+h(nm)+"</div><div class=\\"big-num\\">"+S.n[i]+"</div><div class=row><button class=ghost data-i=\\""+i+"\\" data-d=\\"-1\\">−</button><button class=big data-i=\\""+i+"\\" data-d=\\"1\\">+</button></div></div>"}).join("");save(S)}\n$("#w").onclick=function(e){var i=e.target.getAttribute("data-i");if(i!=null){S.n[i]+=(+e.target.getAttribute("data-d"))*CFG.step;try{navigator.vibrate&&navigator.vibrate(15)}catch(x){}draw()}};$("#rs").onclick=function(){if(confirm("Reset to zero?")){S.n=S.n.map(function(){return 0});draw()}};draw();\n' }; },
    quiz: function () { return { html: '<div class="card"><div class="muted" id="pr"></div><h2 id="q" style="margin:8px 0 16px"></h2><div id="o" style="display:grid;gap:10px"></div></div><div class="card center" id="fin" style="display:none"><div class="big-num" id="sc"></div><p class="muted" id="best"></p><button class="big" id="again">Play again</button></div>',
      js: 'var Q=CFG.questions,i=0,s=0,lock=false,B=load({best:0});function show(){if(i>=Q.length){$("#fin").style.display="block";$("#q").parentNode.style.display="none";$("#sc").textContent=s+" / "+Q.length;if(s>B.best){B.best=s;save(B)}$("#best").textContent="Best: "+B.best+" / "+Q.length;return}lock=false;$("#pr").textContent="Question "+(i+1)+" of "+Q.length;$("#q").textContent=Q[i][0];$("#o").innerHTML=Q[i][1].map(function(a,k){return"<button class=ghost data-k=\\""+k+"\\">"+h(a)+"</button>"}).join("")}\n$("#o").onclick=function(e){var k=e.target.getAttribute("data-k");if(k==null||lock)return;lock=true;var ok=+k===Q[i][2];if(ok)s++;e.target.style.background=ok?"#16a34a":"#dc2626";e.target.style.color="#fff";if(!ok)$("#o").children[Q[i][2]].style.outline="3px solid #16a34a";setTimeout(function(){i++;show()},900)};$("#again").onclick=function(){i=0;s=0;$("#fin").style.display="none";$("#q").parentNode.style.display="block";show()};show();\n' }; },
    converter: function () { return { html: '<div class="card"><select id="u"></select><div class="row" style="margin-top:12px"><input id="a" type="number" inputmode="decimal" value="1"><button class="ghost" id="sw" style="flex:0 0 auto">⇄</button></div><div class="big-num" id="r" style="font-size:2.4rem"></div></div>',
      js: 'var P=CFG.pairs,S=load({u:0,rev:false});$("#u").innerHTML=P.map(function(p,i){return"<option value=\\""+i+"\\">"+p[0]+" → "+p[1]+"</option>"}).join("");$("#u").value=S.u;function conv(v,p,rev){if(p[2]==="c2f")return rev?(v-32)*5/9:v*9/5+32;return rev?v/p[2]:v*p[2]}function draw(){var p=P[S.u],v=parseFloat($("#a").value)||0,r=conv(v,p,S.rev);$("#r").textContent=(Math.round(r*1000)/1000)+" "+(S.rev?p[0]:p[1]);$("#u").options[S.u].textContent=S.rev?p[1]+" → "+p[0]:p[0]+" → "+p[1];save(S)}\n$("#u").onchange=function(){S.u=+this.value;S.rev=false;draw()};$("#a").oninput=draw;$("#sw").onclick=function(){S.rev=!S.rev;draw()};draw();\n' }; },
    dice: function () { return { html: '<div class="card center"><div class="big-num" id="r" style="font-size:5rem">🎲</div><button class="big" id="go">Roll</button><p class="muted" id="h"></p></div><div class="card"><div class="muted">Or pick from your own options (one per line):</div><textarea id="o" rows="3" placeholder="Pizza&#10;Tacos&#10;Sushi"></textarea><button id="pk" style="margin-top:10px;width:100%">Pick one</button></div>',
      js: 'var S=load({o:(CFG.options||[]).join("\\n"),h:[]});$("#o").value=S.o;function rnd(n){var a=new Uint32Array(1);crypto.getRandomValues(a);return a[0]%n}function hist(v){S.h.unshift(v);S.h=S.h.slice(0,8);$("#h").textContent="Last: "+S.h.join(", ");save(S)}\n$("#go").onclick=function(){var n=0,t=setInterval(function(){$("#r").textContent=1+rnd(CFG.sides);if(++n>8){clearInterval(t);var v=1+rnd(CFG.sides);$("#r").textContent=v;hist(v)}},60)};$("#pk").onclick=function(){var o=$("#o").value.split("\\n").map(function(s){return s.trim()}).filter(Boolean);S.o=$("#o").value;if(!o.length)return;var v=o[rnd(o.length)];$("#r").textContent=v;$("#r").style.fontSize=v.length>6?"2.4rem":"5rem";hist(v)};$("#go").textContent="Roll a d"+CFG.sides;\n' }; },
    game: function (spec) {
      if (spec.app.mode === 'memory') return { html: '<div class="card center"><div class="muted">Find the pairs · moves: <b id="mv">0</b> · best: <b id="bs">–</b></div></div><div class="grid4" id="g"></div><button class="big" id="ng" style="margin-top:14px">New game</button>',
        js: 'var E=["🍎","🚀","🐱","🎵","⚽","🌈","🍕","⭐"],B=load({best:0}),c,open,mv,got;function ng(){c=E.concat(E).sort(function(){return Math.random()-.5});open=[];mv=0;got=0;draw()}function draw(){$("#mv").textContent=mv;$("#bs").textContent=B.best||"–";$("#g").innerHTML=c.map(function(e,i){var sh=open.indexOf(i)>=0||e==null;return"<div class=tile data-i=\\""+i+"\\" style=\\"opacity:"+(c[i]===0?0.25:1)+"\\">"+(c[i]===0?"✓":(open.indexOf(i)>=0?e:"?"))+"</div>"}).join("")}\n$("#g").onclick=function(e){var t=e.target.closest(".tile");if(!t)return;var i=+t.dataset.i;if(c[i]===0||open.indexOf(i)>=0||open.length>=2)return;open.push(i);draw();if(open.length===2){mv++;setTimeout(function(){if(c[open[0]]===c[open[1]]){c[open[0]]=0;c[open[1]]=0;got++}open=[];if(got===8&&(!B.best||mv<B.best)){B.best=mv;save(B)}draw();if(got===8)$("#mv").textContent=mv+" 🎉"},650)}};$("#ng").onclick=ng;ng();\n' };
      if (spec.app.mode === 'guess') return { html: '<div class="card center"><p>I\'m thinking of a number from 1 to 100.</p><input id="g" type="number" inputmode="numeric" placeholder="Your guess"><button class="big" id="go" style="margin-top:10px">Guess</button><div class="big-num" id="r" style="font-size:1.6rem"></div><button class="ghost" id="ng">New number</button></div>',
        js: 'var n,t;function ng(){n=1+Math.floor(Math.random()*100);t=0;$("#r").textContent="";$("#g").value=""}$("#go").onclick=function(){var g=+$("#g").value;if(!g)return;t++;$("#r").textContent=g===n?"🎉 Got it in "+t+" tries!":g<n?"Higher ⬆️":"Lower ⬇️"};$("#ng").onclick=ng;ng();\n' };
      return { html: '<div class="card center"><div class="muted">Tap the target as fast as you can! Score: <b id="s">0</b> · Best: <b id="b">0</b> · <span id="tm">20</span>s</div></div><div class="card" id="ar" style="position:relative;height:55vh;overflow:hidden"><button id="tg" style="position:absolute;width:64px;height:64px;border-radius:50%;padding:0;font-size:1.6rem">🎯</button></div><button class="big" id="go">Start</button>',
        js: 'var B=load({best:0}),s=0,t=0,run=null;$("#b").textContent=B.best;function mv(){var a=$("#ar");$("#tg").style.left=Math.random()*(a.clientWidth-70)+"px";$("#tg").style.top=Math.random()*(a.clientHeight-70)+"px"}\n$("#tg").onclick=function(){if(!run)return;s++;$("#s").textContent=s;mv()};$("#go").onclick=function(){if(run)return;s=0;t=20;$("#s").textContent=0;mv();run=setInterval(function(){t--;$("#tm").textContent=t;if(t<=0){clearInterval(run);run=null;if(s>B.best){B.best=s;save(B);$("#b").textContent=s}$("#go").textContent="Play again ("+s+" points)"}},1000)};mv();\n' };
    },
    calculator: function () { return { html: '<div class="card"><div class="big-num" id="d" style="text-align:right;font-size:2.6rem;overflow:hidden">0</div><div class="grid4" id="k"></div></div>',
      js: 'var K=["C","(",")","÷","7","8","9","×","4","5","6","−","1","2","3","+","0",".","⌫","="],e="";$("#k").innerHTML=K.map(function(k){return"<button class=\\""+(/[0-9.]/.test(k)?"ghost":"")+"\\" data-k=\\""+k+"\\" style=\\"font-size:1.3rem;padding:16px 0\\">"+k+"</button>"}).join("");\nfunction calc(x){x=x.replace(/×/g,"*").replace(/÷/g,"/").replace(/−/g,"-");if(!/^[\\d+\\-*/().\\s]*$/.test(x))return"Error";try{var r=Function("return ("+x+")")();return isFinite(r)?String(Math.round(r*1e10)/1e10):"Error"}catch(z){return"Error"}}\n$("#k").onclick=function(ev){var k=ev.target.getAttribute("data-k");if(!k)return;if(k==="C")e="";else if(k==="⌫")e=e.slice(0,-1);else if(k==="="){e=calc(e);if(e==="Error"){$("#d").textContent=e;e="";return}}else e+=k;$("#d").textContent=e||"0"};\n' }; },
    simple: function (spec) { return { html: (spec.app.sections || ['Welcome']).map(function (s, i) { return '<div class="card"><h2 style="margin-top:0">' + esc(s) + '</h2><p>' + esc(i === 0 ? spec.tagline : i === 1 ? 'Ask Wonder Assistant to change anything: “make the header green”, “add a section called Tips”, “call it ' + spec.name + ' Pro”.' : spec.desc) + '</p></div>'; }).join(''), js: '' }; }
  };
  function appHtml(spec) {
    var b = (APP_BODY[spec.template] || APP_BODY.simple)(spec), cfg = JSON.stringify(spec.app || {}).replace(/</g, '\\u003c');
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<title>' + esc(spec.name) + '</title><meta name="theme-color" content="' + (spec.theme.header || spec.theme.primary) + '">\n<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon.svg"><link rel="stylesheet" href="style.css"></head>\n<body>\n<header><span>' + spec.icon + '</span><div>' + esc(spec.name) + '<small>' + esc(spec.tagline) + '</small></div></header>\n<main>\n' + b.html + '\n</main>\n<div class="foot">Made with Wonder Assistant · saved only on this device</div>\n' +
      '<script>var CFG=' + cfg + ';\n' + APP_HELPERS.replace('%SLUG%', pkgSlug(spec.name)) + b.js + 'if("serviceWorker" in navigator&&location.protocol.indexOf("http")===0)navigator.serviceWorker.register("sw.js").catch(function(){});\n</script>\n</body></html>\n';
  }

  // ------------------------------------------------------------------ files, checks, AI wording
  /** spec → { "index.html": "...", ... } (all text files; the icon PNG for the APK is drawn natively). */
  C.render = function (spec) {
    var f = {};
    if (spec.kind === 'site') {
      if (!spec.pages.length || spec.pages[0].id !== 'home') { spec.pages = spec.pages.filter(function (p) { return p.id !== 'home'; }); spec.pages.unshift(C.page('home', spec)); }
      spec.pages.forEach(function (p) { f[p.id === 'home' ? 'index.html' : p.id + '.html'] = pageHtml(spec, p); });
      f['style.css'] = css(spec); f['app.js'] = SITE_JS;
    } else { f['index.html'] = appHtml(spec); f['style.css'] = appCss(spec); }
    f['icon.svg'] = iconSvg(spec); f['manifest.webmanifest'] = manifest(spec); f['README.md'] = readme(spec);
    f['sw.js'] = sw(Object.keys(f).concat(['sw.js']), spec.rev);
    return f;
  };
  /** Broken internal links / missing files. [] = fine. */
  C.check = function (files) {
    var bad = [];
    Object.keys(files).forEach(function (n) {
      if (!/\.html$/.test(n)) return;
      var h = files[n], re = /\b(?:href|src)="([^"#?:]+)(?:[#?][^"]*)?"/g, m;
      while ((m = re.exec(h))) { var u = m[1]; if (!/^(mailto|tel|https?|data|javascript)/.test(u) && u && !files[u]) bad.push(n + ' → ' + u); }
      if (!/<\/html>\s*$/.test(h)) bad.push(n + ' is not complete');
      var o = (h.match(/<section\b/g) || []).length, c = (h.match(/<\/section>/g) || []).length; if (o !== c) bad.push(n + ' has unbalanced sections');
    });
    if (!files['index.html']) bad.push('no index.html');
    return bad;
  };
  /** Prompt for the on-device AI to write the wording (the layout always comes from the tested template). */
  C.copyPrompt = function (spec) {
    var site = spec.kind === 'site';
    return [{ role: 'system', content: 'You write short, friendly, specific copy for small websites and apps. Reply with JSON only, no markdown, no placeholders.' },
      { role: 'user', content: 'Write the wording for ' + (site ? 'a website' : 'a phone app') + ' called "' + spec.name + '". The owner described it as: "' + spec.desc + '".\n' +
        'Reply with a JSON object with these keys: "tagline" (one catchy sentence, at most 12 words)' + (site ? ', "about" (two or three sentences for the About page, written as the owner), "features" (an array of exactly three [title, sentence] pairs naming real strengths of this business)' : '') + '. Write real words about ' + spec.name + ', not instructions.' }];
  };
  var PLACEHOLDER = /^(?:\.\.\.|…|short title|title|one sentence|sentence|text|description|tagline|about|feature ?\d?|lorem ipsum.*|one catchy sentence.*|two or three sentences.*|\[.*\]|<.*>)$/i;
  function real(s) { return s && !PLACEHOLDER.test(s.trim()) && !/\b(?:at most \d+ words|one sentence|short title|placeholder)\b/i.test(s); }
  function clean(s, n) { if (Array.isArray(s)) s = s.filter(function (x) { return typeof x === 'string'; }).join(' '); return String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  /** Merges the AI's JSON into a copy of the spec. Returns null if the reply is unusable (the template wording then stays). */
  C.mergeCopy = function (spec0, reply) {
    var m = String(reply || '').match(/\{[\s\S]*\}/); if (!m) return null;
    var j; try { j = JSON.parse(m[0]); } catch (e) { try { j = JSON.parse(m[0].replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')); } catch (e2) { return null; } }
    if (!j || typeof j !== 'object') return null;
    var spec = JSON.parse(JSON.stringify(spec0)), used = 0, tg = clean(j.tagline, 120);
    if (!real(tg)) tg = '';
    if (tg.length > 6) { spec.tagline = tg; used++; }
    (spec.pages || []).forEach(function (p) { p.sections.forEach(function (s) {
      if (s.type === 'hero' && tg.length > 6) s.text = tg;
      if (s.type === 'text' && p.id === 'about' && clean(j.about, 600).length > 20 && real(clean(j.about, 600))) { s.text = clean(j.about, 600); used++; }
      if (s.type === 'features' && p.id === 'home' && spec.template !== 'event' && Array.isArray(j.features)) {
        var it = j.features.filter(function (x) { return Array.isArray(x) && real(clean(x[0], 40)) && real(clean(x[1], 200)); }).slice(0, 3).map(function (x) { return [clean(x[0], 40), clean(x[1], 200), '']; });
        if (it.length === 3) { s.items = it; used++; }
      }
    }); });
    if (!used) return null;
    spec.ai = true; spec.rev = (spec.rev || 1) + 1;
    return spec;
  };
  C.limitsLine = 'Wonder Assistant makes simple websites and apps from tested templates (with the on-device AI writing the words). They\'re great starters, not app-store-grade products: no logins, payments or servers, and data stays on the phone.';
  C.describe = function (spec) {
    return spec.kind === 'site' ? (spec.pages.length + ' page' + (spec.pages.length === 1 ? '' : 's') + ': ' + spec.pages.map(function (p) { return p.title; }).join(', ')) : ((APP_NAMES[spec.template] || 'simple') + ' app').replace(/^(\w)/, function (c) { return c.toLowerCase(); });
  };

  // ------------------------------------------------------------------ controller (bubble, notification, background engine and the full app)
  /* env: { N: native bridge (crSave/crList/crGet/crPreview/crExport/crShare/crDelete/crInstall/crState),
            say(text): speak + show, llm(msgs, maxTok, cb(textOrNull)): optional on-device AI, store: localStorage-like, now(): ms, ui(op, data): optional UI hook } */
  var CUR_KEY = 'pp_creator_cur', CUR_MS = 20 * 60 * 1000;
  function J(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function nowOf(env) { return env.now ? env.now() : Date.now(); }
  C.current = function (env) {
    var st = env.store, raw = st && st.getItem(CUR_KEY), c = J(raw, null);
    if (!c || !c.id || nowOf(env) - c.at > CUR_MS) return null;
    var spec = J(env.N.crGet(c.id), null); return spec && spec.id ? spec : null;
  };
  C.setCurrent = function (env, id) { if (env.store) { if (id) env.store.setItem(CUR_KEY, JSON.stringify({ id: id, at: nowOf(env) })); else env.store.removeItem(CUR_KEY); } };
  C.list = function (env) { return J(env.N && env.N.crList ? env.N.crList() : '[]', []); };
  function saveSpec(env, spec) {
    var files = C.render(spec), bad = C.check(files);
    if (bad.length) return { ok: false, error: 'check: ' + bad.join('; ') };
    var r = J(env.N.crSave(JSON.stringify(spec), JSON.stringify(files)), { ok: false });
    if (r.ok) C.setCurrent(env, spec.id);
    return r;
  }
  C.saveSpec = saveSpec;
  function kindWord(s) { return s.kind === 'site' ? 'website' : 'app'; }
  function polish(env, spec) {
    if (!env.llm) return false;
    var asked = env.llm(C.copyPrompt(spec), 260, function (txt) {
      var latest = J(env.N.crGet(spec.id), null); if (!latest || !latest.id || (latest.rev || 1) !== (spec.rev || 1)) return;   // edited meanwhile: keep the user's version
      var s2 = C.mergeCopy(latest, txt); if (!s2) return;
      var r = saveSpec(env, s2); if (r.ok && env.ui) env.ui('polished', s2);
    });
    return asked !== false;
  }
  /** Creates from a description. Returns the spoken reply. */
  C.create = function (env, kind, desc) {
    var spec = C.plan(desc, kind, { now: nowOf(env) });
    spec.id = slug(spec.name) + '-' + nowOf(env).toString(36);
    var r = saveSpec(env, spec);
    if (!r.ok) return 'Sorry, I couldn\'t make that (' + (r.error || 'storage error') + ').';
    var ai = polish(env, spec), msg;
    if (kind === 'site') {
      env.N.crPreview(spec.id);
      msg = 'Here\'s your website, ' + spec.name + ' — ' + C.describe(spec) + '.' + (ai ? ' The on-device AI is polishing the wording.' : '') + ' Say changes like “make the header blue” or “add a ' + (['gallery', 'pricing', 'faq', 'reviews', 'contact'].filter(function (p) { return !spec.pages.some(function (x) { return x.id === p; }); }).map(function (p) { return p === 'faq' ? 'FAQ' : p; })[0] || 'team') + ' page”, or “save it” to put it in Downloads.';
    } else {
      var ins = J(env.N.crInstall(spec.id), { ok: false });
      msg = ins.ok ? 'I built ' + spec.name + ' as a real Android app and opened the installer — tap Install, then find it on your home screen.' + (ai ? ' The on-device AI is polishing the wording.' : '') + ' You can say changes like “make it green”, then “install it” again.'
        : 'I made ' + spec.name + ' and opened a preview, but couldn\'t build the installable app (' + (ins.error || 'unknown error') + ').';
      if (!ins.ok) env.N.crPreview(spec.id);
    }
    if (env.ui) env.ui('created', spec);
    return msg;
  };
  C.edit = function (env, spec, change) {
    var r = C.applyEdit(spec, change);
    if (!r.ok) return r.said;
    var s = saveSpec(env, r.spec);
    if (!s.ok) return 'Sorry, that change broke something, so I kept the old version.';
    env.N.crPreview(r.spec.id);
    if (env.ui) env.ui('edited', r.spec);
    return r.said + (spec.installed ? ' Say “install it” to update the app on your phone.' : '');
  };
  /** Handles a command if it's about creating or managing apps/sites. Returns the reply text, or null if it's not for us. */
  C.run = function (text, env) {
    if (!env || !env.N || !env.N.crSave) return null;
    var cur = C.current(env), list = null;
    var d = C.detect(text, { current: cur, get list() { return list || (list = C.list(env)); } });
    if (!d) {
      // names an existing creation without "my"/"the": "open Sweet Rolls" → only if it's an exact name
      var m = String(text || '').trim().toLowerCase().match(/^(?:open|preview|show me) (.+)$/);
      if (m) { var hit = C.list(env).filter(function (c) { return String(c.name || '').toLowerCase() === m[1].replace(/[.!?]+$/, ''); })[0]; if (hit) d = { op: 'open', target: hit }; }
      if (!d) return null;
    }
    var t = d.target, id = t && t.id, sp;
    switch (d.op) {
      case 'create': return C.create(env, d.kind, d.desc);
      case 'list': {
        var L = C.list(env); if (env.ui) env.ui('list', L);
        if (!L.length) return 'You haven\'t made any apps or websites yet. Try “make a website for my bakery” or “make a tip calculator app”.';
        return 'You\'ve made ' + L.length + ': ' + L.slice(0, 6).map(function (c) { return c.name + ' (' + (c.kind === 'site' ? 'website' : 'app') + ')'; }).join(', ') + (L.length > 6 ? ' and more' : '') + '. Say “open” and a name.';
      }
      case 'open': C.setCurrent(env, id); env.N.crPreview(id); return 'Opening ' + t.name + '.';
      case 'focus': C.setCurrent(env, id); env.N.crPreview(id); return 'OK, working on ' + t.name + '. What should I change?';
      case 'share': C.setCurrent(env, id); return env.N.crShare(id) ? 'Sharing ' + t.name + '.' : 'I couldn\'t share it.';
      case 'save': {
        var x = J(env.N.crExport(id), { ok: false });
        return x.ok ? 'Saved ' + t.name + ' to ' + x.path + ' (and a zip next to it).' : 'I couldn\'t save it to Downloads (' + (x.error || 'error') + ').';
      }
      case 'install': {
        var y = J(env.N.crInstall(id), { ok: false });
        return y.ok ? 'Opening the installer for ' + t.name + ' — tap Install.' + (t.kind === 'site' ? ' Your website will work as an app on your home screen.' : '') : 'I couldn\'t build the app (' + (y.error || 'error') + ').';
      }
      case 'delete': { var ok = env.N.crDelete(id); if (ok && cur && cur.id === id) C.setCurrent(env, null); if (env.ui) env.ui('deleted', t); return ok ? 'Deleted ' + t.name + (t.installed ? '. The installed app stays on your phone until you uninstall it.' : '.') : 'I couldn\'t delete it.'; }
      case 'edit': sp = J(env.N.crGet(id), null); return sp ? C.edit(env, sp, d.change) : null;
    }
    return null;
  };

  root.PPCreator = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof window !== 'undefined' ? window : this);
