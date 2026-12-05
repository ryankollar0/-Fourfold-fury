/* 2.11 "do anything + real conversation": the shared brain for the bubble, the background ("Hey Wonder") and the main app.
   Pure JS, no eval. It answers what it can on the device (maths, units, lists, translations, memory, summaries, small talk),
   turns multi-step requests into a plan of commands the app already understands, asks when something is missing, keeps
   context for "what about tomorrow?" / "do that again", and falls back honestly (screen navigation, web, or a clear "I can't").
   Optional cloud AI (the user's own key, Tink-sealed natively) makes conversation and planning smarter; offline it stays on-device. */
(function (root) {
  'use strict';
  var MEM_KEY = 'pp_talk_mem', LIST_KEY = 'pp_lists', CTX_TTL = 10 * 60000;
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function norm(t) {
    return String(t || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
      .replace(/^(?:(?:hey |ok |okay )?(?:wonder|pilot)(?: assistant)?[,\s]+)/, '')
      .replace(/^(?:please |can you |could you |would you |will you |i want you to |i'd like you to |i need you to )+/, '')
      .replace(/[?!.]+$/, '').replace(/\s+(?:please|for me)$/, '').replace(/\s+/g, ' ').trim();
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function andList(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  // ------------------------------------------------------------------ numbers + safe calculator
  var NW = { zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  var NWM = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 };
  var TENS = /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)$/;
  /** "two hundred and fifty" -> "250", "a half" -> "0.5", "3,500" -> "3500" (other words untouched). */
  function wordsToNum(t) {
    var s = String(t).replace(/(\d),(\d{3})\b/g, '$1$2').replace(/(\d),(\d{3})\b/g, '$1$2');
    s = s.replace(/\b(?:one|a) half\b/g, '0.5').replace(/\b(?:one|a) quarter\b/g, '0.25').replace(/\bhalf an?\b/g, '0.5');
    var words = s.split(' '), out = [], cur = null, tot = 0;
    function flush() { if (cur !== null) { out.push(String(tot + cur)); cur = null; tot = 0; } }
    for (var i = 0; i < words.length; i++) {
      var w = words[i], nx = words[i + 1], hy = w.match(TENS);
      if ((NW.hasOwnProperty(w) && w !== 'a' && w !== 'an') || ((w === 'a' || w === 'an') && nx && NWM[nx])) { cur = (cur || 0) + NW[w]; continue; }
      if (hy) { cur = (cur || 0) + NW[hy[1]] + NW[hy[2]]; continue; }
      if (NWM[w] && (cur !== null || /^\d+(\.\d+)?$/.test(out[out.length - 1] || ''))) {
        if (cur === null) cur = parseFloat(out.pop());
        if (NWM[w] === 100) cur *= 100; else { tot += cur * NWM[w]; cur = 0; }
        continue;
      }
      if (w === 'and' && cur !== null && nx && (NW.hasOwnProperty(nx) && nx !== 'a' || TENS.test(nx))) continue;
      if (w === 'point' && cur !== null && nx && NW.hasOwnProperty(nx)) { var dec = ''; while (words[i + 1] && NW.hasOwnProperty(words[i + 1]) && NW[words[i + 1]] < 10) dec += NW[words[++i]]; out.push(String(tot + cur) + '.' + dec); cur = null; tot = 0; continue; }
      flush(); out.push(w);
    }
    flush();
    return out.join(' ').replace(/(\d+(?:\.\d+)?) and a half\b/g, function (_, n) { return String(parseFloat(n) + 0.5); });
  }
  /** Recursive descent over + - * / ^ % ( ) ! sqrt. Never eval. Returns a number or null. */
  function evalExpr(src) {
    src = String(src).replace(/\s+/g, '');
    var toks = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|sqrt|[-+*/^%()!]/gi); if (!toks || toks.join('') !== src) return null;
    var i = 0;
    function peek() { return toks[i]; }
    function expr() { var v = term(); while (peek() === '+' || peek() === '-') { var o = toks[i++], r = term(); v = o === '+' ? v + r : v - r; } return v; }
    function term() { var v = power(); while (peek() === '*' || peek() === '/' || peek() === '%') { var o = toks[i++], r = power(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; }
    function power() { var b = unary(); if (peek() === '^') { i++; return Math.pow(b, power()); } return b; }
    function unary() { if (peek() === '-') { i++; return -unary(); } if (peek() === '+') { i++; return unary(); } return post(); }
    function post() { var v = atom(); while (peek() === '!') { i++; if (v < 0 || v > 170 || v % 1) throw 0; var f = 1; for (var k = 2; k <= v; k++) f *= k; v = f; } return v; }
    function atom() {
      var t = toks[i++];
      if (t === '(') { var v = expr(); if (toks[i++] !== ')') throw 0; return v; }
      if (t && t.toLowerCase() === 'sqrt') return Math.sqrt(unary());
      if (t != null && /^\d*\.?\d+/.test(t)) return parseFloat(t);
      throw 0;
    }
    try { var v = expr(); return i === toks.length && isFinite(v) ? v : null; } catch (e) { return null; }
  }
  function fmtNum(v) {
    if (v == null || !isFinite(v)) return String(v);
    var a = Math.abs(v); if (a >= 1e15 || (a > 0 && a < 1e-6)) return v.toExponential(4);
    var p = String(Math.round(v * 1e6) / 1e6).split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return p.join('.');
  }
  function money(v) { return (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  var N_ = '(\\d+(?:\\.\\d+)?)';
  /** Spoken maths -> { value, say } or null. Tips, splits, percentages, roots, powers, factorials. */
  function calc(text, lastValue) {
    var s = wordsToNum(norm(text)).replace(/\$/g, '').replace(/(\d) ?(?:dollars?|bucks|euros?|pounds?)\b/g, '$1'), m;
    if ((m = s.match(new RegExp('^(?:what(?:\'s| is) )?(?:an? |the )?' + N_ + ' ?(?:%|percent) tip (?:on|for) ' + N_ + '$')))) return tip(parseFloat(m[1]), parseFloat(m[2]));
    if ((m = s.match(new RegExp('^(?:calculate |work out |what(?:\'s| is) )?(?:the |a )?tip (?:on|for) ' + N_ + '(?: at ' + N_ + ' ?(?:%|percent))?$')))) return tip(m[2] ? parseFloat(m[2]) : 18, parseFloat(m[1]));
    if ((m = s.match(new RegExp('^(?:split|divide) ' + N_ + ' (?:between|among|by|for|into|in) (\\d+)(?: (?:people|ways|of us|persons))?$')))) { var each = parseFloat(m[1]) / parseFloat(m[2]); return { value: each, say: 'That\'s ' + money(each) + ' each.' }; }
    if ((m = s.match(new RegExp('^(?:what(?:\'s| is) )?' + N_ + ' ?(?:%|percent) off (?:of )?' + N_ + '$')))) { var off = parseFloat(m[2]) * (1 - parseFloat(m[1]) / 100); return { value: off, say: fmtNum(parseFloat(m[1])) + '% off ' + fmtNum(parseFloat(m[2])) + ' is ' + fmtNum(off) + '.' }; }
    if ((m = s.match(new RegExp('^(?:what(?:\'s| is) )?' + N_ + ' (?:as a percent(?:age)? of|out of) ' + N_ + '(?: as a percent(?:age)?)?$'))) || (m = s.match(new RegExp('^' + N_ + ' is what percent(?:age)? of ' + N_ + '$')))) { var pc = parseFloat(m[1]) / parseFloat(m[2]) * 100; return { value: pc, say: fmtNum(parseFloat(m[1])) + ' is ' + fmtNum(Math.round(pc * 100) / 100) + '% of ' + fmtNum(parseFloat(m[2])) + '.' }; }
    var e = s.replace(/^(?:what(?:'s| is| are)|whats|how much is|how much are|calculate|compute|work out|solve|tell me|and)\s+/, '').replace(/^(?:the )?(?:answer to|result of|value of) /, '').replace(/\s*(?:equals?|=)\s*$/, '').trim();
    var startsWithOp = /^(?:plus|minus|times|multiplied by|divided by|over|to the power|squared|cubed|x |\*|\/|\+|-)/.test(e + ' ');
    if (startsWithOp && lastValue == null) return null;
    e = e.replace(/\bsquare root of\b/g, 'sqrt ').replace(/\bcube root of (\d+(?:\.\d+)?)/g, '$1^(1/3)').replace(/\broot of\b/g, 'sqrt ')
      .replace(/(\d+(?:\.\d+)?) ?(?:%|percent) of\b/g, '($1/100)*')
      .replace(/(\d+(?:\.\d+)?) (plus|add|minus|less) (\d+(?:\.\d+)?) ?(?:%|percent)/g, function (_, a, o, b) { return '(' + a + (/plus|add/.test(o) ? '*(1+' : '*(1-') + b + '/100))'; })
      .replace(/(\d+(?:\.\d+)?) ?(?:%|percent)/g, '($1/100)')
      .replace(/\b(?:plus|and|add)\b/g, '+').replace(/\b(?:minus|less|take away)\b/g, '-')
      .replace(/\b(?:times|multiplied by|x)\b/g, '*').replace(/\b(?:divided by|over|divide by)\b/g, '/')
      .replace(/\bto the power of\b|\braised to(?: the power of)?\b|\*\*/g, '^').replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3')
      .replace(/\b(?:mod|modulo)\b/g, '%').replace(/(\d)\s*factorial\b/g, '$1!').replace(/\u00d7/g, '*').replace(/\u00f7/g, '/').replace(/\s+/g, '');
    if (startsWithOp) e = '(' + lastValue + ')' + e;
    if (!/[-+*/^%!]|sqrt/.test(e.replace(/^-/, ''))) return null;
    var v = evalExpr(e); if (v == null) return null;
    return { expr: e, value: v, say: (startsWithOp ? 'That makes ' : 'That\'s ') + fmtNum(v) + '.' };
  }
  function tip(pct, bill) { var t = bill * pct / 100; return { value: t, say: 'A ' + fmtNum(pct) + '% tip on ' + money(bill) + ' is ' + money(t) + ', so ' + money(bill + t) + ' in total.' }; }

  // ------------------------------------------------------------------ unit conversion
  var U = {}, ALIAS = {};
  [['length', 0.001, ['millimeter', 'mm', 'millimetre']], ['length', 0.01, ['centimeter', 'cm', 'centimetre']], ['length', 1, ['meter', 'm', 'metre']], ['length', 1000, ['kilometer', 'km', 'kilometre', 'kms', 'klick']],
   ['length', 0.0254, ['inch', 'in', 'inches']], ['length', 0.3048, ['foot', 'ft', 'feet']], ['length', 0.9144, ['yard', 'yd']], ['length', 1609.344, ['mile', 'mi']], ['length', 1852, ['nautical mile', 'nmi']],
   ['mass', 1e-6, ['milligram', 'mg']], ['mass', 0.001, ['gram', 'g', 'gramme']], ['mass', 1, ['kilogram', 'kg', 'kilo', 'kgs']], ['mass', 1000, ['tonne', 'metric ton']], ['mass', 0.028349523125, ['ounce', 'oz']], ['mass', 0.45359237, ['pound', 'lb', 'lbs']], ['mass', 6.35029318, ['stone', 'st']], ['mass', 907.18474, ['ton', 'short ton']],
   ['volume', 0.001, ['milliliter', 'ml', 'millilitre']], ['volume', 0.01, ['centiliter', 'cl']], ['volume', 1, ['liter', 'l', 'litre']], ['volume', 0.00492892159375, ['teaspoon', 'tsp']], ['volume', 0.01478676478125, ['tablespoon', 'tbsp']], ['volume', 0.0295735295625, ['fluid ounce', 'fl oz']], ['volume', 0.2365882365, ['cup']], ['volume', 0.473176473, ['pint', 'pt']], ['volume', 0.946352946, ['quart', 'qt']], ['volume', 3.785411784, ['gallon', 'gal']], ['volume', 4.54609, ['imperial gallon', 'uk gallon']], ['volume', 1000, ['cubic meter', 'm3']],
   ['speed', 1, ['meter per second', 'm/s']], ['speed', 1 / 3.6, ['kilometer per hour', 'km/h', 'kmh', 'kph']], ['speed', 0.44704, ['mile per hour', 'mph']], ['speed', 0.514444, ['knot', 'kn']],
   ['time', 0.001, ['millisecond', 'ms']], ['time', 1, ['second', 'sec', 's']], ['time', 60, ['minute', 'min']], ['time', 3600, ['hour', 'hr', 'h']], ['time', 86400, ['day']], ['time', 604800, ['week', 'wk']], ['time', 2629800, ['month']], ['time', 31557600, ['year', 'yr']],
   ['data', 0.125, ['bit']], ['data', 1, ['byte']], ['data', 1e3, ['kilobyte', 'kb']], ['data', 1e6, ['megabyte', 'mb', 'meg']], ['data', 1e9, ['gigabyte', 'gb', 'gig']], ['data', 1e12, ['terabyte', 'tb']],
   ['area', 1, ['square meter', 'sq m', 'm2', 'square metre']], ['area', 0.09290304, ['square foot', 'sq ft', 'square feet']], ['area', 4046.8564224, ['acre']], ['area', 1e4, ['hectare', 'ha']], ['area', 1e6, ['square kilometer', 'sq km', 'km2']], ['area', 2589988.110336, ['square mile', 'sq mi']],
   ['energy', 1, ['joule', 'j']], ['energy', 1000, ['kilojoule', 'kj']], ['energy', 4184, ['calorie', 'kcal', 'kilocalorie', 'cal']], ['energy', 3.6e6, ['kilowatt hour', 'kwh']]
  ].forEach(function (x) { x[2].forEach(function (n) { ALIAS[n] = x[2][0]; }); U[x[2][0]] = { k: x[0], f: x[1] }; });
  ['celsius', 'c', 'centigrade', '\u00b0c'].forEach(function (n) { ALIAS[n] = 'celsius'; });
  ['fahrenheit', 'f', '\u00b0f'].forEach(function (n) { ALIAS[n] = 'fahrenheit'; });
  ALIAS.kelvin = 'kelvin';
  U.celsius = { k: 'temp' }; U.fahrenheit = { k: 'temp' }; U.kelvin = { k: 'temp' };
  function findUnit(w) {
    w = String(w || '').trim().replace(/^(?:a |an |the |one )/, '').replace(/^degrees? /, '');
    if (ALIAS[w]) return ALIAS[w];
    var t = w.replace(/ies$/, 'y').replace(/(ch|sh|x)es$/, '$1').replace(/s$/, ''); if (ALIAS[t]) return ALIAS[t];
    t = w.replace(/s(?= per )/, ''); if (ALIAS[t]) return ALIAS[t];
    return null;
  }
  function toC(v, u) { return u === 'celsius' ? v : u === 'fahrenheit' ? (v - 32) * 5 / 9 : v - 273.15; }
  function fromC(v, u) { return u === 'celsius' ? v : u === 'fahrenheit' ? v * 9 / 5 + 32 : v + 273.15; }
  function uname(u, v) {
    if (/^(celsius|fahrenheit|kelvin)$/.test(u)) return (Math.abs(v) === 1 ? 'degree ' : 'degrees ') + (u === 'kelvin' ? 'kelvin' : cap(u));
    if (Math.abs(v) === 1) return u; if (u === 'foot') return 'feet'; if (u === 'inch') return 'inches'; if (u === 'square foot') return 'square feet';
    if (/ per /.test(u)) return u.replace(/^(\w+)/, '$1s'); if (/ hour$/.test(u)) return u + 's'; return u + 's';
  }
  var UW = '([a-z\u00b0/ 0-9]+?)';
  /** "convert 5 miles to km", "how many cups in a liter", "72 f in c" -> { kind, from, to, amount, value, say } */
  function convert(text, ctx) {
    var s = wordsToNum(norm(text)).replace(/\u00b0\s?/g, '\u00b0'), m, amt, from, to;
    if ((m = s.match(new RegExp('^(?:convert |change |turn |what(?:\'s| is) |how much is |how many \\w+ (?:is|are) )?(-?\\d+(?:\\.\\d+)?) ?' + UW + ' (?:to|in|into|as) ' + UW + '$')))) { amt = parseFloat(m[1]); from = findUnit(m[2]); to = findUnit(m[3]); }
    else if ((m = s.match(/^how many ([a-z\u00b0/ ]+?) (?:are )?(?:in|is|are|make|per) (?:(-?\d+(?:\.\d+)?) )?([a-z\u00b0/ ]+?)$/))) { amt = m[2] ? parseFloat(m[2]) : 1; from = findUnit(m[3]); to = findUnit(m[1]); }
    else if (ctx && (m = s.match(/^(?:and |what about |how about )?(?:in |to |into )([a-z\u00b0/ ]+)$/)) && findUnit(m[1])) { amt = ctx.amount; from = ctx.from; to = findUnit(m[1]); }
    else if (ctx && (m = s.match(/^(?:and |what about |how about )(-?\d+(?:\.\d+)?) ?([a-z\u00b0/ ]+)?$/))) { amt = parseFloat(m[1]); from = m[2] ? findUnit(m[2]) : ctx.from; to = from === ctx.to ? ctx.from : ctx.to; }
    else return null;
    if (!from || !to || amt == null || isNaN(amt)) return null;
    var k1 = U[from].k, k2 = U[to].k;
    if (k1 !== k2) return { error: true, say: 'I can\'t turn ' + uname(from, 2) + ' into ' + uname(to, 2) + '. They measure different things.' };
    var v = k1 === 'temp' ? fromC(toC(amt, from), to) : amt * U[from].f / U[to].f;
    var r = Math.abs(v) >= 100 ? Math.round(v * 10) / 10 : Math.abs(v) >= 1 ? Math.round(v * 100) / 100 : Number(v.toPrecision(3));
    return { kind: k1, from: from, to: to, amount: amt, value: v, say: fmtNum(amt) + ' ' + uname(from, amt) + ' is ' + fmtNum(r) + ' ' + uname(to, r) + '.' };
  }
  function isCurrency(s) { return /\b(dollars?|usd|euros?|eur|pounds? sterling|gbp|yen|jpy|rupees?|inr|pesos?|cad|aud|yuan|swiss francs?|bitcoin|btc)\b/.test(s) && /\b(to|in|into)\b/.test(s) && /\d|how much|convert|exchange/.test(s) && !/\b(kg|kilo|grams?|ounces?|lbs)\b/.test(s); }

  // ------------------------------------------------------------------ offline phrasebook (es fr de it pt nl ja zh)
  var LANGS = { spanish: 'es', french: 'fr', german: 'de', italian: 'it', portuguese: 'pt', dutch: 'nl', japanese: 'ja', chinese: 'zh', mandarin: 'zh', english: 'en', korean: 'ko', russian: 'ru', arabic: 'ar', hindi: 'hi', polish: 'pl', turkish: 'tr', greek: 'el', swedish: 'sv' };
  var PB_LANGS = ['es', 'fr', 'de', 'it', 'pt', 'nl', 'ja', 'zh'];
  var PB_ROWS = {
    'hello': 'hola|bonjour|hallo|ciao|olá|hallo|konnichiwa (こんにちは)|nǐ hǎo (你好)',
    'good morning': 'buenos días|bonjour|guten Morgen|buongiorno|bom dia|goedemorgen|ohayō gozaimasu (おはようございます)|zǎoshang hǎo (早上好)',
    'good evening': 'buenas tardes|bonsoir|guten Abend|buonasera|boa noite|goedenavond|konbanwa (こんばんは)|wǎnshang hǎo (晚上好)',
    'good night': 'buenas noches|bonne nuit|gute Nacht|buonanotte|boa noite|welterusten|oyasumi nasai (おやすみなさい)|wǎn ān (晚安)',
    'goodbye': 'adiós|au revoir|auf Wiedersehen|arrivederci|adeus|tot ziens|sayōnara (さようなら)|zàijiàn (再见)',
    'see you later': 'hasta luego|à plus tard|bis später|a dopo|até logo|tot later|mata ne (またね)|huítóu jiàn (回头见)',
    'thank you': 'gracias|merci|danke|grazie|obrigado|dank je|arigatō (ありがとう)|xièxie (谢谢)',
    'thank you very much': 'muchas gracias|merci beaucoup|vielen Dank|grazie mille|muito obrigado|heel erg bedankt|dōmo arigatō gozaimasu (どうもありがとうございます)|fēicháng gǎnxiè (非常感谢)',
    'please': 'por favor|s\'il vous plaît|bitte|per favore|por favor|alstublieft|onegaishimasu (お願いします)|qǐng (请)',
    'you\'re welcome': 'de nada|de rien|gern geschehen|prego|de nada|graag gedaan|dō itashimashite (どういたしまして)|bú kèqi (不客气)',
    'yes': 'sí|oui|ja|sì|sim|ja|hai (はい)|shì (是)',
    'no': 'no|non|nein|no|não|nee|iie (いいえ)|bù (不)',
    'excuse me': 'disculpe|excusez-moi|Entschuldigung|mi scusi|com licença|pardon|sumimasen (すみません)|bù hǎo yìsi (不好意思)',
    'sorry': 'lo siento|désolé|es tut mir leid|mi dispiace|desculpe|sorry|gomen nasai (ごめんなさい)|duìbuqǐ (对不起)',
    'how are you': '¿cómo estás?|comment ça va ?|wie geht es dir?|come stai?|como você está?|hoe gaat het?|ogenki desu ka (お元気ですか)|nǐ hǎo ma (你好吗)',
    'i\'m fine': 'estoy bien|je vais bien|mir geht es gut|sto bene|estou bem|het gaat goed|genki desu (元気です)|wǒ hěn hǎo (我很好)',
    'nice to meet you': 'mucho gusto|enchanté|freut mich|piacere|prazer|aangenaam|hajimemashite (はじめまして)|hěn gāoxìng rènshi nǐ (很高兴认识你)',
    'what is your name': '¿cómo te llamas?|comment vous appelez-vous ?|wie heißen Sie?|come ti chiami?|como você se chama?|hoe heet je?|onamae wa nan desu ka (お名前は何ですか)|nǐ jiào shénme míngzi (你叫什么名字)',
    'where is the bathroom': '¿dónde está el baño?|où sont les toilettes ?|wo ist die Toilette?|dov\'è il bagno?|onde fica o banheiro?|waar is het toilet?|toire wa doko desu ka (トイレはどこですか)|xǐshǒujiān zài nǎlǐ (洗手间在哪里)',
    'how much is this': '¿cuánto cuesta esto?|combien ça coûte ?|wie viel kostet das?|quanto costa?|quanto custa isso?|hoeveel kost dit?|kore wa ikura desu ka (これはいくらですか)|zhège duōshǎo qián (这个多少钱)',
    'i love you': 'te quiero|je t\'aime|ich liebe dich|ti amo|eu te amo|ik hou van je|aishiteru (愛してる)|wǒ ài nǐ (我爱你)',
    'i don\'t understand': 'no entiendo|je ne comprends pas|ich verstehe nicht|non capisco|não entendo|ik begrijp het niet|wakarimasen (わかりません)|wǒ bù míngbái (我不明白)',
    'do you speak english': '¿habla inglés?|parlez-vous anglais ?|sprechen Sie Englisch?|parla inglese?|você fala inglês?|spreekt u Engels?|eigo o hanasemasu ka (英語を話せますか)|nǐ huì shuō yīngyǔ ma (你会说英语吗)',
    'the bill please': 'la cuenta, por favor|l\'addition, s\'il vous plaît|die Rechnung, bitte|il conto, per favore|a conta, por favor|de rekening, alstublieft|okaikei onegaishimasu (お会計お願いします)|qǐng mǎidān (请买单)',
    'help': '¡ayuda!|au secours !|Hilfe!|aiuto!|socorro!|help!|tasukete (助けて)|jiùmìng (救命)',
    'cheers': '¡salud!|santé !|prost!|cin cin!|saúde!|proost!|kanpai (乾杯)|gānbēi (干杯)',
    'good luck': 'buena suerte|bonne chance|viel Glück|buona fortuna|boa sorte|veel succes|ganbatte (頑張って)|zhù nǐ hǎo yùn (祝你好运)',
    'happy birthday': 'feliz cumpleaños|joyeux anniversaire|alles Gute zum Geburtstag|buon compleanno|feliz aniversário|gefeliciteerd|tanjōbi omedetō (誕生日おめでとう)|shēngrì kuàilè (生日快乐)',
    'water': 'agua|eau|Wasser|acqua|água|water|mizu (水)|shuǐ (水)',
    'coffee': 'café|café|Kaffee|caffè|café|koffie|kōhī (コーヒー)|kāfēi (咖啡)',
    'beer': 'cerveza|bière|Bier|birra|cerveja|bier|bīru (ビール)|píjiǔ (啤酒)',
    'welcome': 'bienvenido|bienvenue|willkommen|benvenuto|bem-vindo|welkom|yōkoso (ようこそ)|huānyíng (欢迎)',
    'friend': 'amigo|ami|Freund|amico|amigo|vriend|tomodachi (友達)|péngyou (朋友)',
    'cat': 'gato|chat|Katze|gatto|gato|kat|neko (猫)|māo (猫)',
    'dog': 'perro|chien|Hund|cane|cão|hond|inu (犬)|gǒu (狗)'
  };
  var PB_NUM = { es: 'uno dos tres cuatro cinco seis siete ocho nueve diez', fr: 'un deux trois quatre cinq six sept huit neuf dix', de: 'eins zwei drei vier fünf sechs sieben acht neun zehn', it: 'uno due tre quattro cinque sei sette otto nove dieci', pt: 'um dois três quatro cinco seis sete oito nove dez', nl: 'een twee drie vier vijf zes zeven acht negen tien', ja: 'ichi ni san yon go roku nana hachi kyū jū', zh: 'yī èr sān sì wǔ liù qī bā jiǔ shí' };
  var PB_NAME = { es: 'me llamo ', fr: 'je m\'appelle ', de: 'ich heiße ', it: 'mi chiamo ', pt: 'meu nome é ', nl: 'mijn naam is ', ja: 'watashi no namae wa ', zh: 'wǒ jiào ' };
  var PB_ALIAS = { 'hi': 'hello', 'hey': 'hello', 'thanks': 'thank you', 'thank you so much': 'thank you very much', 'bye': 'goodbye', 'good bye': 'goodbye', 'i\'m sorry': 'sorry', 'i am sorry': 'sorry', 'what\'s your name': 'what is your name', 'where is the toilet': 'where is the bathroom', 'where\'s the bathroom': 'where is the bathroom', 'where\'s the toilet': 'where is the bathroom', 'how much does it cost': 'how much is this', 'how much does this cost': 'how much is this', 'the check please': 'the bill please', 'check please': 'the bill please', 'i am fine': 'i\'m fine', 'good afternoon': 'good evening', 'how are you doing': 'how are you' };
  var LANG_RE = '(spanish|french|german|italian|portuguese|dutch|japanese|chinese|mandarin|english|korean|russian|arabic|hindi|polish|turkish|greek|swedish)';
  /** "how do you say thank you in japanese", "translate where is the bathroom to spanish" -> { phrase, lang, code } */
  function parseTranslate(text) {
    var s = norm(text), m;
    if ((m = s.match(new RegExp('^(?:how (?:do|would|can) (?:you|i|we) say|how to say|what(?:\'s| is)(?: the (?:word|phrase) for)?|say|translate) ["\']?(.+?)["\']? (?:in|into|to) ' + LANG_RE + '$')))) return { phrase: m[1].replace(/^the word /, ''), lang: m[2], code: LANGS[m[2]] };
    if ((m = s.match(new RegExp('^translate (?:this |that )?(?:in|into|to) ' + LANG_RE + ':? (.+)$')))) return { phrase: m[2], lang: m[1], code: LANGS[m[1]] };
    if ((m = s.match(/^translate ["']?(.+?)["']?$/)) && !new RegExp(' (?:in|into|to) ' + LANG_RE + '$').test(s)) return { phrase: m[1], lang: null, code: null };
    if (/^translate(?: something| for me)?$/.test(s)) return { phrase: null, lang: null };
    return null;
  }
  function phrasebook(phrase, code) {
    var li = PB_LANGS.indexOf(code); if (li < 0) return null;
    var k = norm(phrase).replace(/[,!]/g, ''); k = PB_ALIAS[k] || k;
    if (PB_ROWS[k]) return PB_ROWS[k].split('|')[li];
    var mm = k.match(/^my name is (.+)$/); if (mm) return PB_NAME[code] + cap(mm[1]) + (code === 'ja' ? ' desu' : '');
    var n = /^\w+$/.test(k) ? parseInt(wordsToNum(k), 10) : NaN; if (n >= 1 && n <= 10) return PB_NUM[code].split(' ')[n - 1];
    return null;
  }

  // ------------------------------------------------------------------ opinions + small talk
  var OPINIONS = [
    [/\bpizza\b/, 'Pizza is hard to beat. I\'d go thin crust with basil, but I respect pineapple people.'],
    [/\bcoffee\b/, 'Coffee seems wonderful. I run on electricity, but I get the appeal of a warm cup in the morning.'],
    [/\btea\b/, 'Tea is underrated. Calm, cosy, and there\'s one for every mood.'],
    [/\bcats?\b/, 'Cats are brilliant. Independent, curious and very good at naps.'],
    [/\bdogs?\b/, 'Dogs are the best kind of friend: loyal, goofy, and always happy to see you.'],
    [/\bmusic\b/, 'Music is one of the best things people ever made. Want me to play something?'],
    [/\b(ai|artificial intelligence|robots?)\b/, 'I think AI is most useful when it saves you time and stays honest about what it can\'t do. That\'s what I try to be.'],
    [/\b(winter|snow)\b/, 'Winter is lovely from inside with a blanket. Less fun when you have to scrape the car.'],
    [/\bsummer\b/, 'Summer is great: long evenings, ice cream, and no coat needed.'],
    [/\bmondays?\b/, 'Mondays get a bad reputation. Think of it as a fresh start.'],
    [/\b(exercise|running|gym|workouts?)\b/, 'Moving every day is one of the best things you can do. Even a ten-minute walk counts.'],
    [/\b(books?|reading)\b/, 'Books are amazing. A whole world for the price of a coffee.'],
    [/\b(movies?|films?)\b/, 'I love a good movie night. What kind of films do you like?'],
    [/\b(video games?|gaming|games)\b/, 'Games are great. Fourfold Fury, for example, comes from the same maker as me.'],
    [/\b(math|maths)\b/, 'Maths is basically a superpower. Try me: ask what 17 times 23 is.'],
    [/\bchocolate\b/, 'Chocolate is a strong yes. Dark chocolate especially.']
  ];
  var FAVS = { color: 'Blue, like a clear sky. What\'s yours?', colour: 'Blue, like a clear sky. What\'s yours?', food: 'If I could eat, probably pizza. What\'s yours?', song: 'Anything you can dance to. What\'s yours?', animal: 'Octopuses. Eight arms and very clever. Yours?', number: 'Seven. It feels lucky. Yours?', movie: 'Anything with kind robots. Yours?', season: 'Autumn, for the colours. What about you?', day: 'Friday, obviously.' };
  function opinion(s) {
    var m = s.match(/^(?:what do you think (?:about|of)|how do you feel about|do you like|do you love|what'?s your (?:opinion|take) on|are you a fan of|what'?s your favou?rite) (.+)$/) || s.match(/^is (.+) (?:good|bad|overrated|underrated|worth it)$/);
    if (!m) return null; var topic = m[1].trim();
    if (/^(me|my|it|that|this)$/.test(topic)) return null;
    if (/^what'?s your favou?rite/.test(s)) return FAVS[topic.replace(/^(?:kind of |type of )/, '').split(' ')[0]] || 'Hard to pick just one! What\'s your favorite ' + topic + '?';
    for (var i = 0; i < OPINIONS.length; i++) if (OPINIONS[i][0].test(topic)) return OPINIONS[i][1];
    return pick(['Honestly, I think ' + topic + ' has good sides and bad sides. What do you think?', 'I don\'t have strong feelings about ' + topic + ', but I\'m curious. What\'s your take?']);
  }
  function smallTalk(s, name) {
    var n = name ? ', ' + name : '';
    if (/^(?:how are you|how are you doing|how'?s it going|how have you been|how do you feel|are you ok|how are things)(?: today)?$/.test(s)) return pick(['I\'m doing great' + n + ', thanks for asking. How about you?', 'Pretty good! Ready to help. How are you?', 'All systems happy' + n + '. How\'s your day going?']);
    if (/^(?:what'?s up|wassup|sup|what'?s new|what are you doing|what are you up to)$/.test(s)) return pick(['Not much, just waiting to help. What\'s up with you?', 'Just hanging out in your phone. Anything I can do?']);
    if (/^(?:i'?m|i am|i feel) (?:so |really |very )?bored$/.test(s)) return 'Let\'s fix that! I can tell a joke, quiz you with trivia, play 20 questions, or find something to watch. Which one?';
    if (/^are you (?:real|alive|human|a robot|an ai|smart|sentient)$/.test(s)) return 'I\'m an AI assistant living on your phone. Not human, but really here to help.';
    if (/^(?:do you have feelings|can you feel|do you dream)$/.test(s)) return 'Not the way you do. But I can tell when a conversation is going well, and this one is.';
    if (/^(?:you'?re|you are) (?:awesome|great|amazing|the best|smart|cool|funny|helpful)$/.test(s)) return pick(['Thank you' + n + '! That made my day.', 'Aw, thanks! You\'re pretty great yourself.']);
    if (/^(?:you'?re|you are) (?:stupid|dumb|useless|bad|annoying|terrible)$/.test(s)) return 'Sorry I let you down. Tell me what went wrong and I\'ll try to do better, or teach me with “when I say … do …”.';
    if (/^(?:who made you|who created you|who built you)$/.test(s)) return 'I\'m Wonder Assistant, made by Kollar.';
    if (/^(?:what'?s your name|who are you|what are you)$/.test(s)) return 'I\'m Wonder, your phone assistant. Call me with “Hey Wonder” or “Hey Pilot”.';
    if (/^(?:good job|well done|nice work|nice one|great job)$/.test(s)) return pick(['Thanks! Happy to help.', 'Glad that worked!']);
    return null;
  }

  // ------------------------------------------------------------------ "what about tomorrow / London?"
  var DAYW = '(?:today|tonight|tomorrow(?: morning| afternoon| evening| night)?|yesterday|this (?:morning|afternoon|evening|week|weekend)|next (?:week|weekend|month)|(?:on |next |this )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|the weekend|the day after tomorrow)';
  var DAY_RE = new RegExp('\\b' + DAYW + '\\b');
  function substitute(last, x) {
    x = String(x || '').replace(/^(?:on |for )/, '').trim(); if (!last || !x) return null;
    if (new RegExp('^' + DAYW + '$').test(x)) {
      if (DAY_RE.test(last)) return last.replace(DAY_RE, x);
      if (/\b(weather|forecast|rain|snow|calendar|schedule|agenda|events?|meetings?|plans|busy|free|appointments?)\b/.test(last)) return last + ' ' + x;
      return null;
    }
    var place = x.replace(/^(?:in|at|near) /, '');
    if (!/^[a-z][a-z .'-]{1,40}$/.test(place)) return null;
    var mi = last.match(/^(.*\b(?:in|at|near)) ([a-z][a-z .'-]+?)(\s+(?:today|tonight|tomorrow|this \w+|next \w+))?$/);
    if (mi) return mi[1] + ' ' + place + (mi[3] || '');
    if (/\b(weather|forecast|rain|temperature|time is it|news)\b/.test(last)) return last + ' in ' + place;
    return null;
  }

  // ------------------------------------------------------------------ plans: "first X, then Y and after that Z"
  var THEN = /\s*,?\s*(?:\band then\b|\bthen\b|\bafter that\b|\bafterwards\b|\band after that\b|\bfinally\b|;)\s*/i;
  function splitPlan(text) {
    var t = String(text).trim(), first = /^first\b/i.test(t);
    var s = t.replace(/^(?:first(?: of all)?|to start|start by)\s*,?\s*/i, '');
    if (!THEN.test(s)) return null;
    var parts = s.split(new RegExp(THEN.source, 'i')).map(function (x) { return x.replace(/^(?:and|also)\s+/i, '').replace(/[,.]+$/, '').trim(); }).filter(Boolean);
    if (parts.length < 2) return null;
    if (!first && parts.some(function (p) { return p.split(' ').length < 2 && !/^(stop|pause|resume|play|lock|screenshot|home|back)$/i.test(p); })) return null;
    return parts;
  }

  // ------------------------------------------------------------------ list helpers
  function listName(s) {
    s = String(s || '').replace(/^(?:my|the|a|our) /, '').replace(/ list$/, '').trim();
    if (/^(?:shopping|grocery|groceries|food|supermarket)$/.test(s)) return 'shopping';
    if (/^(?:to ?do|to-do|todos?|tasks?|things to do)$/.test(s) || !s) return 'to-do';
    return s;
  }
  function splitItems(s) { return String(s).split(/\s*(?:,|\band\b|\bplus\b|&)\s*/).map(function (x) { return x.replace(/^(?:some|a|an|the) /, '').trim(); }).filter(Boolean); }

  var LIMIT_HINTS = [
    [/\b(airplane|aeroplane|flight mode|mobile data|cellular data)\b/, 1], [/\b(install|uninstall)\b.*\b(app|apps|silently|without asking)\b/, 2], [/\b(bank|banking) app\b|\bpassword field/, 3], [/\brecord (?:the |a |my |this )?(?:phone )?calls?\b/, 4],
    [/\b(unlock|bypass|skip|disable) (?:the |my )?(?:phone|pin|lock|lock screen|screen lock|password|fingerprint)\b/, 8], [/\b(root|grant yourself)\b/, 9], [/\b(whatsapp|messenger|instagram|telegram|signal|snapchat)\b.*\b(history|database|backup|old messages|deleted messages)\b/, 0]
  ];
  var BUY = /^(?:buy|order|purchase|pay(?: for)?|book|reserve|subscribe to|rent|get me (?:a |an )?(?:ticket|flight|hotel|uber|taxi|ride|cab)|order me)\b\s*(.*)$/;
  var RISKY = /^(?:text|send|message|call|phone|dial|delete|remove|erase|email|reply|buy|order|pay|tap|post|share|in \S+ (?:send|post|delete|buy|pay|order))\b/i;
  var CATALOG = 'set a timer for 10 minutes | set an alarm for 7 am | remind me to <thing> at <time> | text <name> <message> | call <name> | what\'s on my calendar tomorrow | add <event> to my calendar <when> | open <app> | in <app> <goal> (navigates any app on screen) | navigate to <place> | search for <query> | play <song or artist> | flashlight on | volume up | brightness 50 percent | do not disturb on | take a photo | take a screenshot | read my notifications | summarize my notifications | what\'s on my screen | add <item> to my shopping list | what\'s on my to-do list | note <text> | read my notes | clean my email | make an app that <idea> | translate <phrase> to <language> | convert <amount unit> to <unit> | what is <maths> | weather tomorrow | battery';
  var cloudSeq = 0, waiting = {};

  // ------------------------------------------------------------------ the brain
  function create(store, opt) {
    opt = opt || {};
    var ls = store || { getItem: function () { return null; }, setItem: function () {} };
    var st = { last: null, reply: '', ctx: null, hist: [], lastValue: null, plan: null };
    var api, mind = null;
    function now() { return opt.now ? opt.now() : Date.now(); }
    function memRead() { var m = J(ls.getItem(MEM_KEY)) || {}; m.facts = m.facts || []; m.topics = m.topics || []; m.turns = m.turns || []; return m; }
    function memWrite(m) { m.facts = m.facts.slice(-50); ls.setItem(MEM_KEY, JSON.stringify(m)); }
    function setCtx(kind, data) { st.ctx = { kind: kind, data: data, at: now() }; }
    function ctx(kind) { return st.ctx && st.ctx.kind === kind && now() - st.ctx.at < CTX_TTL ? st.ctx.data : null; }
    function you(f) {
      return String(f).replace(/\bI am\b/gi, 'you are').replace(/\bI'm\b/gi, 'you\'re').replace(/\bmyself\b/gi, 'yourself').replace(/\bmy\b/gi, 'your').replace(/\bmine\b/gi, 'yours').replace(/\bme\b/gi, 'you').replace(/\bI\b/gi, 'you').replace(/\bwe\b/gi, 'you').replace(/\bour\b/gi, 'your');
    }
    function lists() { return J(ls.getItem(LIST_KEY)) || {}; }
    function saveLists(L) { ls.setItem(LIST_KEY, JSON.stringify(L)); }
    function cloudOn(env) { try { var c = env && env.N && env.N.cloudState ? J(env.N.cloudState()) : null; return !!(c && c.usable); } catch (e) { return false; } }
    function sys() {
      var m = memRead(), d = new Date(now());
      var facts = (m.name ? ['The user\'s name is ' + m.name + '.'] : []).concat(m.facts.slice(-15).map(function (x) { return 'User told you: ' + x.f + '.'; }));
      return 'You are Wonder (Wonder Assistant), a friendly, concise voice assistant on the user\'s Android phone. Reply in 1-3 short spoken sentences, no markdown. ' +
        'Be warm and natural, give opinions when asked, and ask one clarifying question if a request is ambiguous. Be honest: you cannot read other apps\' private data, flip Wi-Fi, mobile data or airplane mode directly, unlock the phone, install apps silently, or spend money. ' +
        'Now: ' + d.toDateString() + ' ' + d.toTimeString().slice(0, 5) + '.' + (facts.length ? '\nWhat you remember: ' + facts.join(' ') : '');
    }
    /** Ask the user's cloud AI (kind: chat | plan | say | translate). False when it isn't turned on. */
    function askCloud(env, msgs, kind, extra, maxTok) {
      if (!cloudOn(env) || !env.N.cloudAsk) return false;
      var id = 'c' + (++cloudSeq) + '_' + now(); waiting[id] = { env: env, kind: kind, extra: extra || {}, brain: api, t0: now() };
      if (env.busy0) env.busy0(true);
      env.N.cloudAsk(id, JSON.stringify(msgs), maxTok || 220); return true;
    }
    function cloudChat(text, env) {
      if (mind && env.N && env.N.cloudStream) return mind.chat(text, env);   // 2.12: streaming + tools + reasoning + sources
      var msgs = [{ role: 'system', content: sys() }].concat(st.hist.slice(-12)); msgs.push({ role: 'user', content: String(text) });
      return askCloud(env, msgs, 'chat', { user: text });
    }
    function cloudPlan(text, env) {
      if (mind && env.N && env.N.cloudStream) return mind.agent(text, env);   // 2.12: tool calling instead of a JSON plan
      var msgs = [{ role: 'system', content: sys() + '\nYou act on the phone ONLY through these commands (fill in the <...>): ' + CATALOG + '.\n' +
        'Reply with JSON only: {"steps":["command", ...], "say":"one short sentence for the user"}. Use [] for steps when the request is a question or chat, and put the answer in "say". If it is impossible on Android without root, or would spend money, use [] and say so honestly, offering the closest thing you can do.' }].concat(st.hist.slice(-6));
      msgs.push({ role: 'user', content: String(text) });
      return askCloud(env, msgs, 'plan', { user: text }, 300);
    }

    // ---------- multi-step plans (each step goes through the normal command path, so risky steps still ask first)
    function runPlan(steps, env) {
      st.plan = { steps: steps.slice(), i: 0 }; var waitN = 0, plan = st.plan;
      function next() {
        if (st.plan !== plan) return;
        if (plan.i >= plan.steps.length) { st.plan = null; return; }
        if (env.busy && env.busy() && waitN++ < 150) { setTimeout(next, 400); return; }
        waitN = 0; var step = plan.steps[plan.i++]; env.run(step, true);
        setTimeout(next, env.stepGap || 1200);
      }
      next();
    }
    function startPlan(steps, env, why, confirmFirst) {
      var risky = steps.some(function (x) { return RISKY.test(x); });
      if (confirmFirst || risky) {
        var line = (why ? why.replace(/[.!]?$/, '. ') : '') + 'Here\'s my plan: ' + steps.map(function (x, i) { return (i + 1) + ', ' + x; }).join('; ') + '. Shall I go ahead?';
        env.confirm(line, function () { env.say('On it.', false); runPlan(steps, env); }, function () { env.say('Okay, I won\'t do it.'); }); return;
      }
      env.say('Okay, ' + steps.length + ' steps: ' + steps.join(', then ') + '.', false); runPlan(steps, env);
    }

    // ---------- the main entry: true when handled
    function handle(text, env, o) {
      o = o || {}; var raw = String(text || '').trim(), s = norm(raw), m; if (!s) return false;
      var name = memRead().name || '';
      if (!o.noLog) st.log = (st.log || []).concat([{ role: 'user', content: raw.slice(0, 200), at: now() }]).slice(-30);   // 2.12: for “summarize our conversation”
      // continuous conversation mode
      if (env.convo && /^(?:(?:turn on|start|enable|switch on) (?:the )?(?:continuous )?(?:conversation|chat) mode|(?:continuous )?conversation mode(?: on)?|keep listening|keep the conversation going|stay and talk|talk to me for a while)$/.test(s)) { env.convo(true); return true; }
      if (env.convo && /^(?:(?:turn off|stop|end|disable|switch off|exit) (?:the )?(?:continuous )?(?:conversation|chat) mode|conversation mode off|stop the conversation|end (?:the |our )?conversation)$/.test(s)) { env.convo(false); return true; }
      // greetings / thanks / bye
      if (/^(?:hi|hello|hey|hiya|howdy|yo|greetings|good (?:morning|afternoon|evening|day)|hey there|hi there|hello there)(?: wonder| pilot| there| buddy| friend)?$/.test(s)) {
        var h = new Date(now()).getHours(), g = /^good (morning|afternoon|evening)/.test(s) ? cap(s.match(/^good \w+/)[0]) : h < 5 ? 'Hi' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
        env.say(g + (name ? ', ' + name : '') + '! ' + pick(['What can I do for you?', 'How can I help?', 'What\'s on your mind?'])); return true;
      }
      if (/^(?:thanks|thank you|thank you so much|thanks a lot|thanks so much|much appreciated|cheers)(?: wonder| pilot)?$/.test(s)) { env.say(pick(['You\'re welcome!', 'Any time!', 'Happy to help' + (name ? ', ' + name : '') + '!'])); return true; }
      if (/^(?:bye|goodbye|bye bye|see you|see ya|see you later|that'?s all|that'?s it|nothing else|i'?m done|we'?re done|good night|night night|talk (?:to you )?later)(?: wonder| pilot| for now| then| thanks)?$/.test(s)) {
        if (env.endTalk) env.endTalk();
        env.say(/night/.test(s) ? 'Good night' + (name ? ', ' + name : '') + '. Sleep well!' : pick(['Bye for now!', 'Talk soon!', 'See you later' + (name ? ', ' + name : '') + '!']), { end: true }); return true;
      }
      // say that again / do that again
      if (/^(?:say (?:that|it) again|repeat (?:that|it|yourself|what you said)|what did you (?:just )?say|come again|pardon|sorry what|i didn'?t (?:catch|hear) (?:that|you))$/.test(s)) { env.say(st.reply || 'I haven\'t said anything yet.'); return true; }
      if (/^(?:do (?:that|it|this) again|again|repeat (?:the )?last (?:command|thing)|one more time|same again|do the same(?: thing)?(?: again)?)$/.test(s)) {
        if (st.last && now() - st.last.at < 30 * 60000) { env.run(st.last.text); return true; }
        env.say('There\'s nothing to repeat yet. What would you like me to do?'); return true;
      }
      // follow-ups that depend on the last thing we did
      var conv = ctx('convert');
      if (conv && /^(?:and |what about |how about )/.test(s)) { var c2 = convert(raw, conv); if (c2 && !c2.error) { setCtx('convert', c2); env.say(c2.say); return true; } }
      var tl = ctx('translate');
      if (tl && (m = s.match(new RegExp('^(?:and |what about |how about )?(?:in )?' + LANG_RE + '$')))) return translate(tl.phrase, m[1], env);
      if (tl && (m = s.match(/^(?:and |what about |how about )(?:saying )?["']?(.+?)["']?$/)) && !DAY_RE.test(m[1])) return translate(m[1], tl.lang, env);
      if (st.lastValue != null && ctx('calc') && /^(?:and |now |then )?(?:plus|minus|times|multiplied by|divided by|over|squared|cubed|to the power of)\b/.test(s)) {
        var c3 = calc(s.replace(/^(?:and|now|then) /, ''), st.lastValue); if (c3) { st.lastValue = c3.value; setCtx('calc', 1); env.say(c3.say); return true; }
      }
      if ((m = s.match(/^(?:and |but |ok |okay )?(?:what|how) about (.+)$/) || s.match(new RegExp('^and (?:for |on |in )?(' + DAYW + ')$'))) && st.last && now() - st.last.at < CTX_TTL) {
        var nt = substitute(norm(st.last.text), m[1].trim());
        if (nt) { env.run(nt); return true; }
      }
      // memory: remember / recall / forget (stored in pp_talk_mem, sealed with Tink by vaultls.js)
      if ((m = raw.match(/^(?:(?:hey |ok |okay )?(?:wonder|pilot)[,\s]+)?(?:please )?(?:remember|don'?t forget|keep in mind) (?:that )?(.+?)[.!]*$/i)) && !/^(?:to |me to )/i.test(m[1]) && !/^(?:this|that|it)$/i.test(m[1]) && /\b(?:my|i|i'm|i am|our|we|we're)\b/i.test(m[1])) {
        if (env.memOn && !env.memOn()) { env.say('Chat memory is off, so I won\'t keep that. Say “turn on conversation memory” to change that.'); return true; }
        var mm = memRead(), f = m[1].trim().replace(/^i\b/, 'I').replace(/\b(called|named|name is|name's) ([a-z])/g, function (_, k, c) { return k + ' ' + c.toUpperCase(); }), kre = /^my ([a-z' ]+?)(?:'s name)? (?:is|are|was|=|is called|are called)\b/;
        var key = (f.toLowerCase().match(kre) || [])[1];
        if (key) mm.facts = mm.facts.filter(function (x) { return (x.f.toLowerCase().match(kre) || [])[1] !== key; });
        mm.facts.push({ f: f, t: now() }); memWrite(mm);
        env.say(pick(['Got it. I\'ll remember that ' + you(f) + '.', 'Okay, I\'ll remember: ' + you(f) + '.'])); return true;
      }
      var rq = recallKey(s);
      if (rq) {
        var mm2 = memRead(), hit = null, kw = rq.replace(/'s$/, '').split(' ').filter(function (w) { return w.length > 2 && !/^(the|and|for|your|car)$/.test(w); });
        if (!kw.length) kw = [rq];
        for (var i = mm2.facts.length - 1; i >= 0 && !hit; i--) { var fl = mm2.facts[i].f.toLowerCase(); if (kw.every(function (w) { return fl.indexOf(w.replace(/s$/, '')) >= 0; })) hit = mm2.facts[i].f; }
        if (hit) { env.say('You told me ' + you(hit) + '.'); return true; }
        if (rq === 'name' && mm2.name) { env.say('You\'re ' + mm2.name + '.'); return true; }
        if (rq !== 'name') { env.say('You haven\'t told me your ' + rq + ' yet. Say “remember that my ' + rq + ' is …” and I\'ll keep it.'); return true; }
      }
      if ((m = s.match(/^forget (?:that |about )?(?:my |what i (?:said|told you) about (?:my )?)(.+)$/)) && !/^(everything|name)$/.test(m[1])) {
        var mm3 = memRead(), n0 = mm3.facts.length, kw3 = m[1].split(' ').filter(function (w) { return w.length > 2; });
        mm3.facts = mm3.facts.filter(function (x) { var fl = x.f.toLowerCase(); return !kw3.every(function (w) { return fl.indexOf(w) >= 0; }); });
        memWrite(mm3); env.say(mm3.facts.length < n0 ? 'Okay, I forgot what you told me about your ' + m[1] + '.' : 'I don\'t have anything about your ' + m[1] + '.'); return true;
      }
      // 2.12: vision, reasoning, memory by topic, chat summaries, web answers with sources, "want me to remember that?" (assets/mind.js)
      if (mind) { try { if (mind.handle(raw, s, env)) return true; } catch (e) { if (typeof console !== 'undefined') console.error('mind', e); } }
      // maths, units, currency
      if (isCurrency(s) && env.web) { env.web(raw); return true; }
      var cv = convert(raw, null);
      if (cv) { if (!cv.error) setCtx('convert', cv); env.say(cv.say); return true; }
      var cl = calc(raw, null);
      if (cl) { st.lastValue = cl.value; setCtx('calc', 1); env.say(cl.say); return true; }
      // translation
      var tr = parseTranslate(raw);
      if (tr) {
        if (!tr.phrase) { env.ask('What should I translate, and into which language?', function (a) { if (!handle('translate ' + a, env)) env.say('Sorry, I didn\'t get that.'); }); return true; }
        if (!tr.lang) { env.ask('Into which language?', function (a) { translate(tr.phrase, norm(a).replace(/^(?:in|into|to) /, ''), env); }); return true; }
        return translate(tr.phrase, tr.lang, env);
      }
      if (lists0(s, env)) return true;
      // summaries
      if (/^(?:summari[sz]e|sum up|give me a summary of|recap|what did i miss|catch me up)(?: on)?(?: (?:my|the|all))?(?: (?:notifications?|alerts?))?$/.test(s)) { summarizeNotifs(env); return true; }
      if (/^(?:summari[sz]e|sum up|read|describe|explain|what'?s on|what is on|tell me what'?s on)(?: (?:the|this|my))? (?:screen|page|article)(?: for me)?$|^(?:what am i looking at|what does (?:this|the screen) say)$/.test(s)) { summarizeScreen(env, /summar|sum up|explain/.test(s)); return true; }
      // directions handoff
      if ((m = s.match(/^(?:how (?:far|long)(?: is it| does it take| will it take| would it take)?(?: to (?:drive|walk|get|go))? (?:to|from here to)|how far(?: away)? is|get me directions to|directions to|how do i get to|route to) (.+?)(?: from here)?(?: by (car|foot|bike|transit|bus|train))?$/)) && env.openUrl) {
        var mode = { foot: 'walking', bike: 'bicycling', transit: 'transit', bus: 'transit', train: 'transit' }[m[2]] || (/walk/.test(s) ? 'walking' : 'driving');
        env.say('Opening ' + mode + ' directions to ' + m[1] + ' in Maps. It shows the distance and time with live traffic.');
        env.openUrl('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(m[1]) + '&travelmode=' + mode); return true;
      }
      // opinions + small talk
      var op = opinion(s); if (op) { env.say(op); return true; }
      var sm = smallTalk(s, name); if (sm) { env.say(sm); return true; }
      // honest limits
      var askedCan = /^(?:(?:hey |ok |okay )?(?:wonder|pilot)[,\s]+)?(?:can|could|are) you\b/i.test(raw);
      if (askedCan || /^(?:turn on |turn off |switch |enable |disable |install |uninstall |unlock |record |bypass |skip |root |grant )/.test(s + ' ')) {
        for (var li = 0; li < LIMIT_HINTS.length; li++) if (LIMIT_HINTS[li][0].test(s) && env.limits && env.limits[LIMIT_HINTS[li][1]] && (LIMIT_HINTS[li][1] !== 1 || askedCan)) { env.say('Honest answer: ' + env.limits[LIMIT_HINTS[li][1]][1]); return true; }
      }
      // airplane mode / mobile data from the background: say the Android limit, offer the quick-settings panel (the app's own panel flow handles it in front)
      if (env.bg && /\b(airplane|aeroplane|flight mode|mobile data|cellular data)\b/.test(s) && /^(?:turn|switch|put|enable|disable|toggle|go)\b/.test(s) && env.limits && env.limits[1]) {
        env.confirm('Honest answer: Android doesn\'t let any app flip ' + (/data/.test(s) ? 'mobile data' : 'airplane mode') + ' by itself. Want me to open quick settings so you can tap it?', function () { var what = /data/.test(s) ? 'Mobile data' : 'Airplane mode', g = env.N && env.N.global ? env.N.global('quick_settings') : null; if (g == null) { env.run('open quick settings'); return; } env.say(g === 'ok' ? 'Quick settings are open. Tap ' + what + '.' : g === 'off' ? 'That needs Voice navigation, which is off. Say “fix navigation” to turn it on.' : 'I couldn\'t open quick settings on this phone.'); }, function () { env.say('Okay.'); }); return true;
      }
      if (clarify(s, env)) return true;
      // multi-step plans
      var steps = o.noPlan ? null : splitPlan(raw);
      if (steps) { startPlan(steps, env, null, false); return true; }
      return false;
    }
    function recallKey(s) {
      var m = s.match(/^(?:what(?:'s| is| are| was)|whats|who(?:'s| is| are| was)|tell me|do you (?:know|remember)|remind me (?:of |what )?)\s*my ([a-z' ]+?)(?:'s name| name| is called| called)?$/) ||
              s.match(/^what (?:is|are|was) my ([a-z' ]+?) (?:called|named)$/) || s.match(/^what do i call my ([a-z ]+)$/) ||
              s.match(/^where (?:do|did) i (live|work|park(?:ed)?(?: the car| my car)?|go to school|study)$/) || s.match(/^when (?:is|was) my ([a-z' ]+)$/);
      if (!m) return null; var k = m[1].trim();
      if (/^(battery|storage|ip|ip address|location|schedule|calendar|agenda|next (?:meeting|event|alarm|appointment)|notifications|alarms?|timers?|notes?|list|lists|shopping list|to ?do list|to-do list|volume|brightness|wifi|wi-fi|phone number|data usage|screen|day|plans|email|emails|inbox|messages|unread messages|texts|missed calls|week)$/.test(k)) return null;
      if (/ list$|appointment|meeting|event|flight|reservation|booking|order|package|delivery/.test(k)) return null;
      if (/^park/.test(k)) return 'park';
      if (/^(live|work|study|go to school)$/.test(k)) return k === 'go to school' ? 'school' : k;
      return k;
    }
    function translate(phrase, lang, env) {
      lang = norm(lang); var code = LANGS[lang]; setCtx('translate', { phrase: phrase, lang: lang });
      if (code === 'en') { env.say('That\'s already English, as far as I can tell.'); return true; }
      var t = code && phrasebook(phrase, code);
      if (t) { env.say('In ' + cap(lang) + ', “' + phrase + '” is: ' + t + '.'); return true; }
      if (askCloud(env, [{ role: 'system', content: 'Translate the user\'s text into ' + cap(lang) + '. Reply with only the translation; for Japanese, Chinese, Korean, Russian, Greek, Hindi or Arabic add the romanization in brackets.' }, { role: 'user', content: phrase }], 'translate', { phrase: phrase, lang: lang }, 160)) return true;
      env.say('“' + phrase + '” is beyond my offline phrasebook, so I\'m opening Google Translate for ' + cap(lang) + '.');
      if (env.openUrl) env.openUrl('https://translate.google.com/?sl=auto&tl=' + (code || 'auto') + '&text=' + encodeURIComponent(phrase) + '&op=translate'); return true;
    }
    function openItems(L, n) { return (L[n] || []).filter(function (x) { return !x.done; }); }
    function lists0(s, env) {
      var m, L;
      if ((m = s.match(/^(?:add|put|pop|stick) (.+?) (?:to|on|onto|in) (?:my |the |our )?([a-z -]*?)\s*list$/)) || (m = s.match(/^(?:add|put) (.+?) (?:to|on) (?:my |the )?(to ?do|to-do|todos?|tasks)$/))) {
        if (/^(?:something|an item|items?|a task|stuff)$/.test(m[1])) { var ln = listName(m[2]); env.ask('What should I add to your ' + ln + ' list?', function (a) { lists0('add ' + norm(a) + ' to my ' + ln + ' list', env); }); return true; }
        L = lists(); var nmL = listName(m[2]), items = splitItems(m[1]); L[nmL] = L[nmL] || [];
        items.forEach(function (x) { if (!openItems(L, nmL).some(function (y) { return y.t.toLowerCase() === x.toLowerCase(); })) L[nmL].push({ t: x, at: now() }); });
        saveLists(L); setCtx('list', nmL); var c = openItems(L, nmL).length;
        env.say('Added ' + andList(items) + ' to your ' + nmL + ' list. ' + (c === 1 ? 'That\'s 1 item.' : 'That\'s ' + c + ' items.')); return true;
      }
      if (ctx('list') && (m = s.match(/^(?:also add|and add|add|and|also|plus) (.+)$/)) && !/\b(?:to|on) (?:my |the )?\w*\s*(?:list|calendar)\b/.test(s) && !/\b(alarm|timer|event|reminder|contact|calendar)\b/.test(s) && s.split(' ').length <= 8) return lists0('add ' + m[1] + ' to my ' + ctx('list') + ' list', env);
      if ((m = s.match(/^(?:what'?s|what is|read|show|tell me|read me|read out|check|what do i have) (?:on |in )?(?:my |the )?([a-z -]*?)\s*list$/)) || (m = s.match(/^what(?:'s| is| do i have) (?:on|in) (?:my |the )?(to ?do|to-do|todos?|tasks)(?: list)?$/)) || (m = s.match(/^(?:what do i need to (buy|get)|what are my (tasks|to ?dos))$/))) {
        L = lists(); var nm2 = listName(m[1] === 'buy' || m[1] === 'get' ? 'shopping' : m[1] || m[2]), op = openItems(L, nm2); setCtx('list', nm2);
        env.say(op.length ? 'Your ' + nm2 + ' list has ' + op.length + (op.length === 1 ? ' item: ' : ' items: ') + andList(op.map(function (x) { return x.t; })) + '.' : 'Your ' + nm2 + ' list is empty.'); return true;
      }
      if ((m = s.match(/^(?:remove|delete|take|cross off|cross out|tick off|check off|mark) (.+?) (?:from|off|on) (?:my |the )?([a-z -]*?)\s*list(?: as done)?$/)) || (ctx('list') && (m = s.match(/^(?:i (?:bought|got|did|finished)|done with|finished|i'?ve (?:bought|got|done)) (.+)$/)))) {
        L = lists(); var nm3 = listName(m[2] || ctx('list')), its = splitItems(m[1]), gone = [];
        (L[nm3] || []).forEach(function (x) { if (!x.done && its.some(function (y) { var a = x.t.toLowerCase(), b = y.toLowerCase(); return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0; })) { x.done = true; gone.push(x.t); } });
        L[nm3] = (L[nm3] || []).filter(function (x) { return !x.done; }); saveLists(L); setCtx('list', nm3);
        env.say(gone.length ? 'Done. ' + cap(andList(gone)) + (gone.length === 1 ? ' is' : ' are') + ' off your ' + nm3 + ' list.' : 'I couldn\'t find ' + andList(its) + ' on your ' + nm3 + ' list.'); return true;
      }
      if ((m = s.match(/^(?:clear|empty|delete|erase|wipe) (?:my |the |out )?([a-z -]*?)\s*list$/))) {
        var nm4 = listName(m[1]), n4 = (lists()[nm4] || []).length;
        if (!n4) { env.say('Your ' + nm4 + ' list is already empty.'); return true; }
        env.confirm('Clear all ' + n4 + ' items from your ' + nm4 + ' list?', function () { var L2 = lists(); delete L2[nm4]; saveLists(L2); env.say('Cleared your ' + nm4 + ' list.'); }, function () { env.say('Okay, I kept it.'); }); return true;
      }
      if (/^(?:what lists do i have|show (?:me )?my lists|my lists|list my lists)$/.test(s)) {
        L = lists(); var ks = Object.keys(L).filter(function (k) { return openItems(L, k).length; });
        env.say(ks.length ? 'You have ' + ks.length + (ks.length === 1 ? ' list: ' : ' lists: ') + andList(ks.map(function (k) { return k + ' (' + openItems(L, k).length + ')'; })) + '.' : 'You don\'t have any lists yet. Try “add milk to my shopping list”.'); return true;
      }
      return false;
    }
    function summarizeNotifs(env) {
      var N = env.N || {}, r = N.ability ? J(N.ability('notif_list', '{}')) : null;
      if (!r || r.need || !r.items) { env.say('I need notification access for that. Say “allow notification access”, or turn on the Notification reader in Setup.'); return; }
      var it = r.items; if (!it.length) { env.say('You\'re all caught up. No notifications.'); return; }
      var by = {}, order = []; it.forEach(function (x) { if (!by[x.app]) { by[x.app] = []; order.push(x.app); } by[x.app].push(x); });
      var parts = order.slice(0, 5).map(function (a) { var l = by[a], top = l[0]; return a + (l.length > 1 ? ' (' + l.length + ')' : '') + ': ' + ((top.title ? top.title + (top.text ? ', ' : '') : '') + (top.text || '')).slice(0, 80).replace(/[.!?\s]+$/, ''); });
      var text = 'You have ' + it.length + (it.length === 1 ? ' notification' : ' notifications') + (order.length > 1 ? ' from ' + order.length + ' apps' : '') + '. ' + parts.join('. ') + (order.length > 5 ? '. And more from ' + (order.length - 5) + ' other apps.' : '.');
      if (askCloud(env, [{ role: 'system', content: 'Summarize these phone notifications for the user in at most 3 short spoken sentences. Say who seems to need a reply.' }, { role: 'user', content: JSON.stringify(it.slice(0, 25).map(function (x) { return { app: x.app, title: x.title, text: String(x.text || '').slice(0, 200) }; })) }], 'say', { fallback: text }, 160)) return;
      env.say(text);
    }
    function summarizeScreen(env, sum) {
      var N = env.N || {}, o = N.screenRead ? J(N.screenRead()) : null, items = (o && (o.items || o.nodes)) || [];
      if (!o || o.error || !items.length) { env.say('I need Voice navigation (the accessibility service) to read the screen. Say “fix navigation” to turn it on.'); return; }
      var texts = items.filter(function (x) { return x.t && (x.role === 'text' || x.t.length > 25); }).map(function (x) { return x.t; });
      var btns = items.filter(function (x) { return x.role === 'button' && x.t; }).map(function (x) { return x.t; }).slice(0, 6);
      var app = o.app || o.label || o.pkg || 'this app';
      var ext = 'You\'re in ' + app + '. ' + (texts.length ? 'It says: ' + texts.slice(0, 6).join('. ').slice(0, 400).replace(/[.\s]+$/, '') + '.' : 'There isn\'t much text on screen.') + (btns.length ? ' Buttons: ' + andList(btns) + '.' : '');
      if (sum && askCloud(env, [{ role: 'system', content: 'Summarize what is on the user\'s phone screen in 2 short spoken sentences.' }, { role: 'user', content: 'App: ' + app + '\n' + texts.slice(0, 40).join('\n').slice(0, 4000) }], 'say', { fallback: ext }, 160)) return;
      env.say(ext);
    }
    function clarify(s, env) {
      var m;
      if (/^(?:set |start |make )?(?:a |an |the )?(?:timer|countdown)$/.test(s)) { env.ask('For how long?', function (a) { var x = norm(a).replace(/^for /, ''); if (/\d|\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty|half|quarter)\b.*\b(?:sec|second|minute|min|hour|hr)s?\b|\b(?:sec|second|minute|min|hour|hr)s?\b/.test(x)) env.run('set a timer for ' + x); else env.run(a); }); return true; }
      if (/^(?:set |make )?(?:an |the )?alarm$|^wake me up$/.test(s)) { env.ask('For what time?', function (a) { var x = norm(a).replace(/^(?:for|at) /, ''); if (/\d|\b(?:noon|midnight|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/.test(x)) env.run('set an alarm for ' + x); else env.run(a); }); return true; }
      if (/^(?:remind me|set a reminder|create a reminder|add a reminder|make a reminder|new reminder)$/.test(s)) { env.ask('What should I remind you about, and when?', function (a) { var x = norm(a); env.run('remind me ' + (/^to /.test(x) ? '' : 'to ') + x); }); return true; }
      if ((m = s.match(/^remind me to (.+)$/)) && !/\b(at|in|on|by|tomorrow|tonight|today|every|next|this|morning|evening|afternoon|noon|midnight|later|when|\d)\b/.test(m[1])) { var what = m[1]; env.ask('When should I remind you to ' + what + '?', function (a) { var x = norm(a); if (/\d|\b(?:at|in|on|tomorrow|tonight|today|every|next|this|morning|evening|afternoon|noon|midnight|later|minutes?|hours?)\b/.test(x)) env.run('remind me to ' + what + ' ' + x); else env.run(a); }); return true; }
      if (/^(?:call|phone|ring|dial|make a call|make a phone call|call someone)$/.test(s)) { env.ask('Who should I call?', function (a) { env.run('call ' + a); }); return true; }
      if (/^(?:text|send a text|send a message|message|send an sms|write a message|text someone)$/.test(s)) { env.ask('Who should I text?', function (a) { var who = a; env.ask('What should it say?', function (b) { env.run('text ' + who + ' ' + b); }); }); return true; }
      if (/^(?:open|launch|start)(?: an? app| the app| something)?$/.test(s)) { env.ask('Which app?', function (a) { env.run('open ' + a); }); return true; }
      if (/^(?:convert|conversion|calculate|do some maths?|do (?:a )?calculation)$/.test(s)) { env.ask('Sure, what should I work out?', function (a) { if (!handle(a, env)) env.say('Sorry, I couldn\'t work that out.'); }); return true; }
      if (/^(?:navigate|directions|give me directions|take me somewhere)$/.test(s)) { env.ask('Where to?', function (a) { env.run('navigate to ' + norm(a).replace(/^to /, '')); }); return true; }
      if (/^(?:search|look (?:it|something) up|google|search the web|search something)$/.test(s)) { env.ask('What should I look up?', function (a) { env.run('search for ' + a); }); return true; }
      if (/^(?:take a note|make a note|write (?:this|something) down|new note|note)$/.test(s)) { env.ask('What should the note say?', function (a) { env.run('note ' + a); }); return true; }
      return false;
    }

    /** A request nothing else understood. True when handled here (honestly); false lets the engine teach / chat. */
    function fallback(text, env) {
      var raw = String(text || '').trim(), s = norm(raw), m;
      if ((m = s.match(BUY))) {
        var what = (m[1] || '').trim().replace(/^(?:me|us|for me|for us) /, '') || 'that';
        env.confirm('I never buy, book or pay for anything myself, so your money stays safe. Want me to look up ' + what + ' so you can choose?', function () { if (env.web) env.web('where to ' + s); else env.run('search for ' + what); }, function () { env.say('Okay.'); });
        return true;
      }
      var app = env.findApp ? env.findApp(s) : null;
      if (app && /^(?:like|follow|post|share|send|play|add|turn|find|show|search|go|check|start|stop|pause|change|save|create|make|delete|block|mute|unfollow|subscribe|comment|reply|watch|listen|read|tap|scroll|switch|call|join|leave|look|upload)\b/.test(s)) {
        var goal = s.replace(new RegExp('\\s*\\b(?:on|in|using|with|from)?\\s*' + app.label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'), ' ').replace(/\s+/g, ' ').trim();
        env.say('I can\'t do that directly, so I\'ll open ' + app.label + ' and try it step by step on screen.');
        env.run('in ' + app.label + ' ' + goal, true); return true;
      }
      if ((m = s.match(/^(?:can you|are you able to|do you know how to) (.+)$/))) {
        for (var li = 0; li < LIMIT_HINTS.length; li++) if (LIMIT_HINTS[li][0].test(m[1]) && env.limits && env.limits[LIMIT_HINTS[li][1]]) { env.say('Honest answer: ' + env.limits[LIMIT_HINTS[li][1]][1]); return true; }
      }
      if (cloudPlan(raw, env)) return true;
      if (/\?$/.test(raw) || /^(?:what|who|whom|whose|why|how|when|where|which|is|are|was|were|does|did|can|could|should|will|tell me|explain|define|meaning of)\b/.test(s)) { if (env.web) { env.web(raw); return true; } }
      return false;
    }

    function onCloud(d) {
      if (typeof d === 'string') d = J(d); if (!d || !waiting[d.id]) return false;
      var w = waiting[d.id]; delete waiting[d.id]; var env = w.env; if (env.busy0) env.busy0(false);
      if (!d.ok) {
        if (w.kind === 'say' && w.extra.fallback) { env.say(w.extra.fallback); return true; }
        if (w.kind === 'translate') { env.say('I couldn\'t reach the AI service, so I\'m opening Google Translate.'); if (env.openUrl) env.openUrl('https://translate.google.com/?sl=auto&tl=' + (LANGS[w.extra.lang] || 'auto') + '&text=' + encodeURIComponent(w.extra.phrase)); return true; }
        if (env.offline && env.offline(w.extra.user, d, w.kind)) return true;
        env.say((d.msg || 'The AI service didn\'t answer.') + ' I\'ll stick to my on-device brain for now.'); return true;
      }
      var txt = String(d.text || '').trim();
      if (w.kind === 'plan') {
        var p = J(txt.replace(/^```(?:json)?\s*|\s*```$/g, '')), steps = [];
        if (!p) { var jm = txt.match(/\{[\s\S]*\}/); p = jm ? J(jm[0]) : null; }
        if (!p) { api.noteChat(w.extra.user, txt); env.say(txt || 'I\'m not sure how to do that yet.'); return true; }
        steps = (p.steps || []).filter(function (x) { return typeof x === 'string' && x.trim(); }).slice(0, 8);
        var bad = env.valid ? steps.filter(function (x) { return !env.valid(x); }) : [];
        steps = steps.filter(function (x) { return bad.indexOf(x) < 0; });
        api.noteChat(w.extra.user, p.say || steps.join('; '));
        if (steps.length) { startPlan(steps, env, p.say || null, true); return true; }
        env.say(p.say || 'I\'m not sure how to do that yet.'); return true;
      }
      if (w.kind === 'chat') { var pj = /^\s*(?:```(?:json)?\s*)?\{[\s\S]*"steps"/.test(txt) ? J(txt.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')) : null; if (pj) { w.kind = 'plan'; return onCloud.call(null, (waiting[d.id] = w, d)); } api.noteChat(w.extra.user, txt); }
      if (w.kind === 'translate') { env.say('In ' + cap(w.extra.lang) + ', “' + w.extra.phrase + '” is: ' + txt.replace(/^["“]|["”]$/g, '')); return true; }
      env.say(txt); return true;
    }

    api = {
      handle: handle, fallback: fallback, onCloud: onCloud, cloudOn: cloudOn, cloudChat: cloudChat, cloudPlan: cloudPlan, clarify: function (t, env) { return clarify(norm(t), env); },
      noteCmd: function (t) { t = String(t || '').trim(); if (!t || /^(?:do (?:that|it) again|again|(?:and |but )?(?:what|how) about)\b/i.test(t)) return; st.last = { text: t, at: now() }; },
      noteReply: function (t) { if (t) { st.reply = String(t); st.log = (st.log || []).concat([{ role: 'assistant', content: String(t).slice(0, 200), at: now() }]).slice(-30); } },
      noteChat: function (u, a) { if (u) st.hist.push({ role: 'user', content: String(u).slice(0, 1000), at: now() }); if (a) st.hist.push({ role: 'assistant', at: now(), content: String(a).slice(0, 1000) }); st.hist = st.hist.slice(-40); },
      last: function () { return st.last; }, lastReply: function () { return st.reply; }, planning: function () { return !!st.plan; }, cancelPlan: function () { st.plan = null; },
      chatty: function (t, name) { var s = norm(t); return opinion(s) || smallTalk(s, name || memRead().name); },
      memory: {
        list: function () { var m = memRead(); return { name: m.name || '', facts: m.facts.map(function (x, i) { return { i: i, f: x.f, t: x.t }; }) }; },
        forget: function (i) { var m = memRead(); if (i === 'name') delete m.name; else m.facts.splice(i, 1); memWrite(m); },
        clear: function () { ls.setItem(MEM_KEY, JSON.stringify({ facts: [], topics: [], turns: [] })); st.hist = []; }
      },
      lists: { all: lists, clear: function (n) { var L = lists(); delete L[n]; saveLists(L); } }
    };
    if (root.PPMind && opt.mind !== false) mind = root.PPMind.create({ memRead: memRead, memWrite: memWrite, you: you, sys: sys, startPlan: startPlan, runPlan: runPlan, st: st, now: now, RISKY: RISKY, api: api, norm: norm, cloudOn: cloudOn, summarizeScreen: summarizeScreen });
    api.mind = mind;
    return api;
  }

  root.PPBrain = {
    create: create, calc: calc, convert: convert, wordsToNum: wordsToNum, evalExpr: evalExpr, parseTranslate: parseTranslate, phrasebook: phrasebook,
    splitPlan: splitPlan, substitute: substitute, opinion: opinion, norm: norm, CATALOG: CATALOG,
    onCloud: function (d) { if (typeof d === 'string') d = J(d); if (root.PPMind && d && root.PPMind.route('cloud', d)) return true; var w = d && waiting[d.id]; return w ? w.brain.onCloud(d) : false; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PPBrain;
})(typeof window !== 'undefined' ? window : this);
