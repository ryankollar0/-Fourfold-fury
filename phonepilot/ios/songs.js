/* 2.2 songs: what to sing, hum or whistle. Scores are sent to Sing.java, which sings every syllable in the user's own voice on its note
   (notes are MIDI numbers around middle C; Java moves the key to suit the voice). Built-in songs are public domain (Happy Birthday,
   Twinkle Twinkle Little Star, Row Row Row Your Boat, Mary Had a Little Lamb); the lullaby and "a song about X" are written here.
   Each note: [syllable as spoken (respelled so the voice says it right), midi or -1 for a rest, beats]. "~" holds the previous vowel on a new note. */
(function (root) {
  'use strict';
  var S = {};
  var C = 48, F = 53, G = 55, A = 57, D = 50, E = 52;   // chord roots
  function sc(title, bpm, notes, chords, o) { o = o || {}; return { title: title, bpm: bpm, notes: notes, chords: chords, backing: o.backing !== false, beat: o.beat !== false, musicBox: !!o.musicBox, beatsPerBar: o.bpb || 4, lyrics: o.lyrics || '' }; }
  function line(syls, midis, beats) { return syls.map(function (s, i) { return [s, midis[i], beats[i]]; }); }
  function cat() { return [].concat.apply([], arguments); }
  /** Rough syllables of a name for singing ("Samantha" → Sa·man·tha); good enough for 1–4 syllable names. */
  function nameSyl(n) {
    var w = String(n || '').trim().split(/\s+/)[0] || 'friend';
    var parts = w.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]*$|[^aeiouy](?=[^aeiouy]))?/gi) || [w];
    if (parts.length > 1 && /^[^aeiouy]+$/i.test(parts[parts.length - 1])) { parts[parts.length - 2] += parts.pop(); }
    if (parts.join('').length < w.length) parts[parts.length - 1] += w.slice(parts.join('').length);
    return parts.slice(0, 4);
  }
  S.nameSyl = nameSyl;

  S.happyBirthday = function (name) {
    var nm = name ? nameSyl(name) : ['friend'], who = name ? String(name).trim().split(/\s+/)[0] : '';
    var b6 = [0.75, 0.25, 1, 1, 1, 2];
    var l1 = line(['hap', 'pee', 'birth', 'day', 'to', 'you'], [67, 67, 69, 67, 72, 71], b6);
    var l2 = line(['hap', 'pee', 'birth', 'day', 'to', 'you'], [67, 67, 69, 67, 74, 72], b6);
    var l3 = line(['hap', 'pee', 'birth', 'day', 'dear'], [67, 67, 79, 76, 72], [0.75, 0.25, 1, 1, 1]);
    var n3 = nm.length === 1 ? [[nm[0], 71, 1], ['~', 69, 2]] : nm.length === 2 ? [[nm[0], 71, 1], [nm[1], 69, 2]] : nm.map(function (s, i) { return [s, i === nm.length - 1 ? 69 : 71, i === nm.length - 1 ? 2 : 1 / (nm.length - 1)]; });
    var l4 = line(['hap', 'pee', 'birth', 'day', 'to', 'you'], [77, 77, 76, 72, 74, 72], [0.75, 0.25, 1, 1, 1, 3]);
    return sc('Happy Birthday' + (who ? ' to ' + who : ''), 104, cat(l1, l2, l3, n3, l4),
      [[C, false, 3], [G, false, 3], [G, false, 3], [C, false, 3], [C, false, 3], [F, false, 4], [C, false, 3], [G, false, 1.5], [C, false, 2.5]],
      { bpb: 3, lyrics: 'Happy birthday to you, happy birthday to you, happy birthday dear ' + (who || 'friend') + ', happy birthday to you!' });
  };
  S.twinkle = function (o) {
    o = o || {};
    var a = function (s) { return line(s, [60, 60, 67, 67, 69, 69, 67], [1, 1, 1, 1, 1, 1, 2]); };
    var b = function (s) { return line(s, [65, 65, 64, 64, 62, 62, 60], [1, 1, 1, 1, 1, 1, 2]); };
    var c = function (s) { return line(s, [67, 67, 65, 65, 64, 64, 62], [1, 1, 1, 1, 1, 1, 2]); };
    var tw = ['twin', 'kul', 'twin', 'kul', 'lit', 'tul', 'star'], how = ['how', 'I', 'won', 'der', 'what', 'you', 'are'];
    var notes = cat(a(tw), b(how), c(['up', 'a', 'bove', 'the', 'world', 'so', 'high']), c(['like', 'a', 'dye', 'mund', 'in', 'the', 'sky']), a(tw), b(how));
    var ch = [[C, 0, 4], [F, 0, 2], [C, 0, 2], [F, 0, 2], [C, 0, 2], [G, 0, 2], [C, 0, 2], [C, 0, 2], [F, 0, 2], [C, 0, 2], [G, 0, 2], [C, 0, 2], [F, 0, 2], [C, 0, 2], [G, 0, 2], [C, 0, 4], [F, 0, 2], [C, 0, 2], [F, 0, 2], [C, 0, 2], [G, 0, 2], [C, 0, 2]];
    return sc('Twinkle, Twinkle, Little Star', o.slow ? 76 : 100, notes, ch.map(function (x) { return [x[0], !!x[1], x[2]]; }), { musicBox: !!o.slow, beat: !o.slow, lyrics: 'Twinkle, twinkle, little star, how I wonder what you are. Up above the world so high, like a diamond in the sky. Twinkle, twinkle, little star, how I wonder what you are.' });
  };
  S.rowBoat = function () {
    var t = 1 / 3;
    var notes = cat(line(['row', 'row', 'row', 'your', 'boat'], [60, 60, 60, 62, 64], [1, 1, 0.75, 0.25, 1]),
      line(['jent', 'lee', 'down', 'the', 'streem'], [64, 62, 64, 65, 67], [0.75, 0.25, 0.75, 0.25, 2]),
      line(['mer', 'ree', 'lee', 'mer', 'ree', 'lee', 'mer', 'ree', 'lee', 'mer', 'ree', 'lee'], [72, 72, 72, 67, 67, 67, 64, 64, 64, 60, 60, 60], [t, t, t, t, t, t, t, t, t, t, t, t]),
      line(['life', 'is', 'but', 'a', 'dream'], [67, 65, 64, 62, 60], [0.75, 0.25, 0.75, 0.25, 2]));
    return sc('Row, Row, Row Your Boat', 96, notes, [[C, false, 4], [C, false, 4], [C, false, 2], [C, false, 2], [G, false, 2], [C, false, 2]], { lyrics: 'Row, row, row your boat, gently down the stream. Merrily, merrily, merrily, merrily, life is but a dream.' });
  };
  S.mary = function () {
    var notes = cat(line(['may', 'ree', 'had', 'a', 'lit', 'tul', 'lamb'], [64, 62, 60, 62, 64, 64, 64], [1, 1, 1, 1, 1, 1, 2]),
      line(['lit', 'tul', 'lamb'], [62, 62, 62], [1, 1, 2]), line(['lit', 'tul', 'lamb'], [64, 67, 67], [1, 1, 2]),
      line(['may', 'ree', 'had', 'a', 'lit', 'tul', 'lamb', 'its'], [64, 62, 60, 62, 64, 64, 64, 64], [1, 1, 1, 1, 1, 1, 1, 1]),
      line(['fleece', 'was', 'white', 'as', 'snow'], [62, 62, 64, 62, 60], [1, 1, 1, 1, 4]));
    return sc('Mary Had a Little Lamb', 108, notes, [[C, false, 4], [C, false, 4], [G, false, 4], [C, false, 4], [C, false, 4], [C, false, 4], [G, false, 4], [C, false, 4]], { lyrics: 'Mary had a little lamb, little lamb, little lamb, Mary had a little lamb, its fleece was white as snow.' });
  };
  /** An original lullaby (written for Wonder Assistant). Music box, no drums. */
  S.lullaby = function (name) {
    var who = name ? String(name).trim().split(/\s+/)[0] : '';
    var n = who ? nameSyl(who) : ['lit', 'tul', 'one'];
    var notes = cat(line(['close', 'your', 'eyes'], [64, 62, 60], [1, 1, 2]), line(['the', 'moon', 'is', 'high'], [62, 64, 67, 64], [1, 1, 1, 1]),
      line(['the', 'stars', 'are', 'hum', 'ming'], [65, 64, 62, 60, 62], [1, 1, 1, 1, 0.5]), [['~', 60, 1.5]], [['', -1, 1]],
      line(['sleep', 'now'], [64, 62], [1, 1]), n.map(function (s, i) { return [s, [60, 62, 64, 62][i] || 60, n.length > 2 ? 2 / n.length : 1]; }), line(['the', 'night'], [64, 67], [1, 1]),
      line(['will', 'hold', 'you', 'safe', 'and', 'warm'], [65, 64, 62, 64, 62, 60], [1, 1, 1, 1, 1, 3]));
    return sc('A lullaby' + (who ? ' for ' + who : ''), 70, notes, [[C, false, 4], [G, false, 4], [F, false, 4], [C, false, 4], [A, true, 4], [F, false, 4], [G, false, 3], [C, false, 2]],
      { musicBox: true, beat: false, lyrics: 'Close your eyes, the moon is high, the stars are humming. Sleep now, ' + (who || 'little one') + ', the night will hold you safe and warm.' });
  };

  // ---------- a song about anything (original lyrics on a generated melody) ----------
  function rng(seed) { var s = 0; for (var i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  var TEMPLATES = [
    ['Oh {X}, you light up my day', 'You chase all the gray clouds away', 'Whenever I think about {X}', 'I sing it out loud, I sing it today'],
    ['I woke up this morning and thought of {X}', 'The sun came up singing a song about {X}', 'Hey hey, {X}, you make me feel fine', 'So here is a little song, and this one is mine'],
    ['There is nothing quite like {X}', 'Nothing in the whole wide world', 'So I will sing about {X}', 'Till the night is gone and the day unfurled'],
    ['La la la, a song for {X}', 'Simple and sweet and true', 'Of all of the things I could sing about', 'I picked {X}, just for you']
  ];
  function syllables(word) {
    var w = word.toLowerCase().replace(/[^a-z']/g, ''); if (!w) return 1;
    var m = w.replace(/e$/, '').match(/[aeiouy]+/g); return Math.max(1, m ? m.length : 1);
  }
  S.about = function (topic, lines) {
    var X = String(topic || 'you').replace(/^(the|a|an|my) /i, function (a) { return a; }).trim();
    var r = rng(X.toLowerCase());
    var L = lines && lines.length >= 2 ? lines.slice(0, 4) : TEMPLATES[Math.floor(r() * TEMPLATES.length)].map(function (l) { return l.replace(/\{X\}/g, X); });
    var prog = [[C, false], [G, false], [A, true], [F, false]];
    var tones = { 48: [60, 64, 67, 72], 55: [62, 67, 71, 74], 57: [60, 64, 69, 72], 53: [60, 65, 69, 72] };
    var scale = [60, 62, 64, 67, 69, 72, 74];
    var notes = [], chords = [];
    L.forEach(function (ln, li) {
      var words = ln.split(/\s+/).filter(Boolean), beats = 0, ch = prog[li % 4], ct = tones[ch[0]];
      var last = li === L.length - 1 ? 60 : ct[Math.floor(r() * 3)], cur = ct[Math.floor(r() * ct.length)];
      words.forEach(function (w, wi) {
        var n = syllables(w), b = wi === words.length - 1 ? 2 : (n >= 3 ? 1.5 : r() < 0.25 ? 0.5 : 1);
        if (wi === words.length - 1) cur = last;
        else { var k = scale.indexOf(cur); if (k < 0) k = 2; k = Math.max(0, Math.min(scale.length - 1, k + (r() < 0.5 ? -1 : 1) * (r() < 0.7 ? 1 : 2))); cur = scale[k]; }
        notes.push([w.replace(/[^A-Za-z']/g, '') || 'la', cur, b]); beats += b;
      });
      var pad = Math.ceil(beats / 4) * 4 - beats; if (pad > 0) notes.push(['', -1, pad]);
      chords.push([ch[0], ch[1], beats + pad]);
    });
    return sc('A song about ' + X, 96 + Math.floor(r() * 16), notes, chords, { lyrics: L.join(' / ') });
  };

  var BUILTIN = { twinkle: S.twinkle, row: S.rowBoat, mary: S.mary };
  function named(s) {
    if (/twinkle|little star/.test(s)) return 'twinkle';
    if (/row,? row|row your boat/.test(s)) return 'row';
    if (/mary|little lamb/.test(s)) return 'mary';
    return null;
  }
  /** What the user asked to hear: {kind: sing|hum|whistle|laugh, score, say (intro), name?} or null. */
  S.detect = function (text) {
    var s = String(text || '').toLowerCase().replace(/[“”"!?.]+/g, '').replace(/^(?:hey |ok |okay )?pilot,? /, '').replace(/^(?:can|could|would|will) you (?:please )?|^please /, '').replace(/ please$/, '').trim();
    var m;
    if (/^(laugh|give me a laugh|do a laugh|let me hear you laugh|laugh for me|show me your laugh|ha ?ha( ha)*)$/.test(s)) return { kind: 'laugh', score: { notes: [['ha', 60, 1], ['ha', 60, 1], ['ha', 60, 1], ['ha', 60, 1], ['ha', 60, 1]] }, say: '' };
    if ((m = s.match(/^(hum|whistle)(?: (?:me |us )?(?:a (?:little )?(?:song|tune|melody)|something|a bit|for me|(.+?)))?$/))) {
      var k = m[1], nm = m[2] && named(m[2]);
      var song = nm ? BUILTIN[nm]() : /birthday/.test(m[2] || '') ? S.happyBirthday() : S.twinkle();
      song.backing = k === 'hum' ? false : song.backing;
      return { kind: k, score: song, say: k === 'hum' ? 'Mm, here goes.' : 'Okay, here\'s a little tune.' };
    }
    if (!/^(?:sing|sing me|sing us|sing to me|sing something|sing a song|can you sing)/.test(s)) return null;
    if ((m = s.match(/^sing (?:me |us )?(?:the )?happy birthday(?: song)?(?: to (.+?))?(?: (?:for me|now))?$/)) || (m = s.match(/^sing (?:a )?birthday song(?: (?:to|for) (.+))?$/))) {
      var who = m[1] && !/^(me|myself|us)$/.test(m[1]) ? m[1].replace(/\b[a-z]/g, function (x) { return x.toUpperCase(); }) : null;
      return { kind: 'sing', score: S.happyBirthday(who && who !== 'You' ? who : null), say: '', name: who, selfName: m[1] === 'me' };
    }
    if (/lullaby|sleep song|bedtime song|song to (?:help me )?sleep|put me to sleep/.test(s)) { var lw = (s.match(/lullaby (?:for|to) (.+)$/) || [])[1]; return { kind: 'sing', score: S.lullaby(lw ? lw.replace(/\b[a-z]/g, function (x) { return x.toUpperCase(); }) : ''), say: '', soft: true }; }
    var nm2 = named(s); if (nm2) return { kind: 'sing', score: BUILTIN[nm2](), say: '' };
    if ((m = s.match(/^sing (?:me |us )?(?:a |another )?(?:little |short |happy |sad |funny )?song (?:about|for|of|on) (.+)$/)) || (m = s.match(/^sing about (.+)$/))) return { kind: 'sing', score: S.about(m[1]), say: '', topic: m[1] };
    if (/^(?:sing|sing me|sing us|sing to me|sing something|sing a song|sing me a song|sing us a song|sing anything|sing for me|can you sing|sing a little|sing me something)( for me| now| again)?$/.test(s)) {
      var pick = ['twinkle', 'row', 'mary', 'about'][Math.floor(Math.random() * 4)];
      return { kind: 'sing', score: pick === 'about' ? S.about('singing with you') : BUILTIN[pick](), say: '' };
    }
    return null;
  };
  root.PPSongs = S;
})(this);
