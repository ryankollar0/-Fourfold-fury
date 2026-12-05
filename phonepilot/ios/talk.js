/* 2.2 conversation engine: hands-free small talk when no on-device AI model is installed (and the memory used by the AI when it is).
   Pattern/intent dialogue with memory (your name, things you asked me to remember, recent topics), empathy, jokes, stories, opinions,
   questions back, and games (trivia, 20 questions, would-you-rather, rock-paper-scissors). Honest: Wonder Assistant is software, not a person;
   it says so when asked and never claims feelings. Facts and news questions are handed to the web (2.1). Everything stays on the phone. */
(function (root) {
  'use strict';
  var MEM_KEY = 'pp_talk_mem';
  function J(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function norm(t) { return String(t || '').toLowerCase().replace(/[“”"]/g, '').replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ').trim(); }
  function cap(s) { s = String(s || '').trim(); return s.charAt(0).toUpperCase() + s.slice(1); }
  function pick(a, r) { return a[Math.floor((r || Math.random)() * a.length)]; }
  var STOP = /^(the|a|an|and|or|but|so|to|of|in|on|at|for|with|about|is|are|was|were|be|been|it|its|it's|that|this|these|those|i|me|my|you|your|we|our|they|them|he|she|his|her|just|really|very|like|kind|sort|thing|things|stuff|what|when|where|why|how|who|do|does|did|have|has|had|not|no|yes|yeah|okay|ok|well|um|uh|oh|can|could|would|should|will|want|think|know|feel|get|got|go|going|im|i'm|dont|don't|some|any|more|much|lot|lots|today|now|then|there|here)$/;
  // ---------- pronoun reflection ("I feel lost" → "you feel lost") ----------
  var REFL = { i: 'you', me: 'you', my: 'your', mine: 'yours', am: 'are', "i'm": "you're", "i've": "you've", "i'll": "you'll", "i'd": "you'd", myself: 'yourself', you: 'I', your: 'my', yours: 'mine', "you're": "I'm", are: 'am', was: 'were' };
  function reflect(t) { return String(t).split(/\s+/).map(function (w) { var k = w.toLowerCase(); return REFL[k] !== undefined ? REFL[k] : w; }).join(' ').replace(/\bI am\b/g, 'I am'); }

  var JOKES = [
    ['Why did the scarecrow win an award?', 'Because he was outstanding in his field.'],
    ['Why don\'t skeletons fight each other?', 'They don\'t have the guts.'],
    ['What do you call a fake noodle?', 'An impasta.'],
    ['Why did the smartphone need glasses?', 'It lost all its contacts.'],
    ['How does a penguin build its house?', 'Igloos it together.'],
    ['Why can\'t you give Elsa a balloon?', 'Because she\'ll let it go.'],
    ['What do you call a bear with no teeth?', 'A gummy bear.'],
    ['Why did the math book look so sad?', 'It had too many problems.'],
    ['What did the ocean say to the beach?', 'Nothing, it just waved.'],
    ['Why don\'t eggs tell jokes?', 'They\'d crack each other up.'],
    ['What do you call a sleeping dinosaur?', 'A dino-snore.'],
    ['Why was the computer cold?', 'It left its Windows open.'],
    ['What has ears but can\'t hear?', 'A cornfield.'],
    ['Why did the bicycle fall over?', 'It was two tired.'],
    ['What do you call cheese that isn\'t yours?', 'Nacho cheese.'],
    ['Why did the golfer bring two pairs of pants?', 'In case he got a hole in one.'],
    ['How do you organize a space party?', 'You planet.'],
    ['What did one wall say to the other?', 'I\'ll meet you at the corner.'],
    ['Why are ghosts bad liars?', 'Because you can see right through them.'],
    ['What do you call a dog that does magic?', 'A labracadabrador.'],
    ['Why did the cookie go to the doctor?', 'Because it felt crummy.'],
    ['What kind of music do mummies like?', 'Wrap music.'],
    ['Why did the phone go to therapy?', 'It had too many hang-ups.'],
    ['What do you call an alligator in a vest?', 'An investigator.']
  ];
  var STORIES = [
    'Once upon a time, a tiny robot lived inside a phone. Every night, when its owner fell asleep, it tidied up the apps, dusted off the photos, and turned the brightness down so the moon could shine a little brighter. One night the owner woke up and whispered, thank you. The robot didn\'t have a heart, but it decided that was the best sound it had ever heard. The end.',
    'There was once a lighthouse keeper who was afraid of the dark. So every evening she lit the lamp a little early, and every ship that passed thought she was the bravest person on the coast. Years later, a sailor asked her secret. She smiled and said: you don\'t have to stop being scared. You just have to keep the light on. The end.',
    'A small cloud wanted to be a big storm. It huffed and puffed, but all it could make was a gentle drizzle. Then it drifted over a dry little garden, and the flowers lifted their heads and drank. The cloud realized: not everything has to be big to matter. The end.',
    'A curious fox found a lost umbrella in the forest. He tried wearing it as a hat, using it as a boat, and even flying with it on a windy day. When the owner, a very wet badger, finally found him, the fox handed it back and said: thanks for the best adventure of my life. The badger laughed and let him keep it. The end.'
  ];
  var TRIVIA = [
    ['What is the largest planet in our solar system?', ['jupiter']], ['How many legs does a spider have?', ['8', 'eight']],
    ['What is the capital of Japan?', ['tokyo']], ['Which ocean is the largest?', ['pacific']], ['What gas do plants breathe in?', ['carbon dioxide', 'co2']],
    ['How many continents are there?', ['7', 'seven']], ['What is the tallest animal in the world?', ['giraffe']],
    ['Which planet is known as the red planet?', ['mars']], ['What is frozen water called?', ['ice']], ['How many days are in a leap year?', ['366']],
    ['What is the fastest land animal?', ['cheetah']], ['Who painted the Mona Lisa?', ['Leonardo da Vinci', 'da vinci', 'leonardo']], ['What is the chemical symbol for gold?', ['au']],
    ['How many sides does a hexagon have?', ['6', 'six']], ['What is the smallest prime number?', ['2', 'two']], ['What is the capital of Australia?', ['canberra']],
    ['Which bird is a symbol of peace?', ['dove']], ['What do bees make?', ['honey']], ['How many minutes are in an hour?', ['60', 'sixty']],
    ['What is the hardest natural substance?', ['diamond']], ['Which instrument has 88 keys?', ['piano']], ['What is the longest river in Africa?', ['nile']],
    ['In which country are the pyramids of Giza?', ['egypt']], ['What color do you get by mixing blue and yellow?', ['green']], ['How many hearts does an octopus have?', ['3', 'three']]
  ];
  var WYR = [
    ['be able to fly', 'be invisible', 'flying. Seeing the world from above sounds amazing, even for an app that lives in your pocket'],
    ['live by the beach', 'live in the mountains', 'the beach. The sound of waves is basically nature\'s white noise'],
    ['have a pet dragon', 'have a pet unicorn', 'the dragon. Instant campfires'],
    ['always be ten minutes early', 'always be ten minutes late', 'ten minutes early. I\'m a fan of alarms, obviously'],
    ['explore space', 'explore the deep ocean', 'the deep ocean. There are stranger creatures down there than in any movie'],
    ['only eat pizza forever', 'only eat tacos forever', 'tacos. More room for variety'],
    ['talk to animals', 'speak every human language', 'talking to animals. I\'d love to know what cats are actually thinking'],
    ['be a famous singer', 'be a famous chef', 'singer, and I\'ve been practicing. Ask me to sing!'],
    ['have summer all year', 'have winter all year', 'summer. Long evenings and ice cream'],
    ['read minds', 'see the future', 'reading minds. Though I suspect it would be very noisy']
  ];
  // 20 questions: things I can think of, with yes/no facts
  var THINGS = [
    { n: 'a dog', a: 'animal alive pet fur legs land medium loud' }, { n: 'a cat', a: 'animal alive pet fur legs land small' },
    { n: 'an elephant', a: 'animal alive big legs land gray heavy wild' }, { n: 'a penguin', a: 'animal alive bird legs water cold wild' },
    { n: 'a goldfish', a: 'animal alive pet water small orange' }, { n: 'an eagle', a: 'animal alive bird fly wild' },
    { n: 'a banana', a: 'food plant eat yellow small sweet fruit' }, { n: 'a pizza', a: 'food eat round hot' },
    { n: 'an apple', a: 'food plant eat round red small sweet fruit' }, { n: 'a tree', a: 'plant alive big green outside wood' },
    { n: 'a phone', a: 'object electronic small metal glass pocket screen useful' }, { n: 'a car', a: 'object machine big metal wheels outside loud vehicle' },
    { n: 'a bicycle', a: 'object machine metal wheels outside vehicle' }, { n: 'a guitar', a: 'object music wood loud' },
    { n: 'a book', a: 'object paper small useful' }, { n: 'the sun', a: 'space hot big round yellow outside bright' },
    { n: 'the moon', a: 'space big round gray outside cold' }, { n: 'a pencil', a: 'object wood small useful yellow' },
    { n: 'an umbrella', a: 'object useful outside' }, { n: 'a television', a: 'object electronic screen big loud useful' }
  ];
  var ATTR = [
    [/\b(animal|creature|living thing)\b/, 'animal'], [/\b(alive|living)\b/, 'alive'], [/\b(pet)\b/, 'pet'], [/\b(fur|furry|hairy)\b/, 'fur'],
    [/\b(legs?|walk)\b/, 'legs'], [/\b(fly|flies|flying|wings)\b/, 'fly'], [/\b(bird)\b/, 'bird'], [/\b(water|swim|sea|ocean)\b/, 'water'],
    [/\b(eat|food|edible|eaten)\b/, 'eat'], [/\b(fruit)\b/, 'fruit'], [/\b(plant|grow)\b/, 'plant'], [/\b(big|large|huge|bigger than)\b/, 'big'],
    [/\b(small|little|tiny|fit in)\b/, 'small'], [/\b(round|circle|sphere)\b/, 'round'], [/\b(electronic|electric|battery|plug|computer)\b/, 'electronic'],
    [/\b(machine|engine|motor)\b/, 'machine'], [/\b(metal)\b/, 'metal'], [/\b(wood|wooden)\b/, 'wood'], [/\b(wheels?)\b/, 'wheels'],
    [/\b(vehicle|drive|ride)\b/, 'vehicle'], [/\b(outside|outdoors)\b/, 'outside'], [/\b(space|sky)\b/, 'space'], [/\b(hot|warm)\b/, 'hot'],
    [/\b(cold)\b/, 'cold'], [/\b(yellow)\b/, 'yellow'], [/\b(red)\b/, 'red'], [/\b(green)\b/, 'green'], [/\b(gray|grey)\b/, 'gray'], [/\b(orange)\b/, 'orange'],
    [/\b(loud|noise|sound)\b/, 'loud'], [/\b(screen)\b/, 'screen'], [/\b(music|instrument|play music)\b/, 'music'], [/\b(paper|read)\b/, 'paper'],
    [/\b(wild|zoo|jungle)\b/, 'wild'], [/\b(sweet)\b/, 'sweet'], [/\b(useful|tool|use it)\b/, 'useful'], [/\b(pocket)\b/, 'pocket'], [/\b(object|thing you can hold|man.?made|made by people)\b/, 'object'],
    [/\b(heavy)\b/, 'heavy'], [/\b(bright|light up|shine)\b/, 'bright'], [/\b(glass)\b/, 'glass']
  ];
  var FEEL = [
    [/\b(sad|down|depressed|unhappy|miserable|blue|heartbroken|crying)\b/, 'sad', ['I\'m sorry you\'re feeling down.', 'That sounds really hard.', 'Oh no, I\'m sorry.'], ['Do you want to talk about what happened?', 'What\'s been weighing on you?', 'Is there something that might help a little right now?']],
    [/\b(lonely|alone|isolated)\b/, 'lonely', ['Feeling lonely is tough.', 'I\'m glad you said something.'], ['I\'m here to chat as long as you like. Is there someone you could call today?', 'What would make today feel a bit less lonely?']],
    [/\b(stressed|anxious|nervous|worried|overwhelmed|panicking|scared)\b/, 'stressed', ['That sounds like a lot to carry.', 'Stress is exhausting.', 'I hear you.'], ['Want to try a slow breath with me? In for four, out for six. What\'s the biggest thing on your mind?', 'What\'s worrying you the most right now?']],
    [/\b(tired|exhausted|sleepy|worn out|drained)\b/, 'tired', ['Sounds like you need some rest.', 'Long day?'], ['Have you been sleeping okay?', 'Is there anything you can take off your plate tonight?']],
    [/\b(bored|boring|nothing to do)\b/, 'bored', ['Boredom, the enemy!', 'Let\'s fix that.'], ['Want to play a game? I know trivia, twenty questions and would you rather.', 'Should I tell you a story, or sing you a song?']],
    [/\b(angry|mad|furious|annoyed|frustrated|pissed)\b/, 'angry', ['That sounds frustrating.', 'Ugh, I get why that would bother you.'], ['What happened?', 'Do you want to vent, or would a distraction help more?']],
    [/\b(happy|great|awesome|amazing|fantastic|excited|wonderful|good mood)\b/, 'happy', ['That\'s great to hear!', 'Love that!', 'Yay!'], ['What made today so good?', 'Tell me more, what\'s the good news?']],
    [/\b(fine|okay|ok|alright|not bad|pretty good|good)\b/, 'ok', ['Good to hear.', 'Nice.'], ['Anything fun planned for today?', 'What have you been up to?']]
  ];
  var MOODS = { sad: 'tender', lonely: 'tender', stressed: 'calm', tired: 'calm', bored: 'excited', angry: 'calm', happy: 'happy', ok: 'happy' };

  function create(store) {
    var ls = store || { getItem: function () { return null; }, setItem: function () {} };
    var mem = J(ls.getItem(MEM_KEY)) || {}; mem.facts = mem.facts || []; mem.topics = mem.topics || []; mem.turns = mem.turns || [];
    var st = { on: false, game: null, jokeI: Math.floor(Math.random() * JOKES.length), storyI: 0, lastQ: null, reflectI: 0, turns: 0, triviaI: Math.floor(Math.random() * TRIVIA.length), wyrI: 0 };
    /** 2.4: no repeats. Picks a reply that wasn't said in the last 8 replies (falls back to the least recent one). */
    function fresh(arr, r) {
      if (!arr || !arr.length) return ''; var recent = mem.turns.filter(function (x) { return x.r; }).slice(-8).map(function (x) { return norm(x.r); });
      var ok = arr.filter(function (t) { var k = norm(t); return !recent.some(function (q) { return q.indexOf(k.slice(0, 40)) >= 0; }); });
      if (ok.length) return pick(ok, r);
      var best = arr[0], bi = 1e9; arr.forEach(function (t) { var i = recent.lastIndexOf(norm(t)); if (i < bi) { bi = i; best = t; } }); return best;
    }
    // 2.11: other parts of the app (PPBrain, the memory card) edit the same store, so re-read before using or saving it
    function sync() { var m = J(ls.getItem(MEM_KEY)); if (m && typeof m === 'object') { m.facts = m.facts || []; m.topics = m.topics || []; m.turns = m.turns || []; mem = m; } }
    function save() { try { mem.turns = mem.turns.slice(-24); mem.topics = mem.topics.slice(-12); mem.facts = mem.facts.slice(-50); ls.setItem(MEM_KEY, JSON.stringify(mem)); } catch (e) {} }
    function nm() { return mem.name || ''; }
    function withName(t, p) { return nm() && Math.random() < (p == null ? 0.35 : p) ? t.replace(/([.!?])?$/, ', ' + nm() + '$1'.replace('$1', '')) : t; }
    function noteTopic(t) {
      var words = norm(t).split(' ').filter(function (w) { return w.length > 3 && !STOP.test(w); });
      if (words.length) { var k = words.slice(-2).join(' '); if (mem.topics.indexOf(k) < 0) mem.topics.push(k); }
    }
    function out(say, mood, extra) { var o = { say: say, mood: mood || 'neutral' }; for (var k in extra || {}) o[k] = extra[k]; mem.turns.push({ r: say.slice(0, 200), t: Date.now() }); save(); return o; }

    // ---------- memory ----------
    function factToYou(f) { return reflect(f).replace(/^you are /i, 'you\'re '); }
    function memoryCmd(text) {
      sync(); var s = norm(text), m;
      if ((m = s.match(/^(?:my name is|my name's|call me|i'm called|you can call me) ([a-z][a-z' -]{0,30})$/)) || (m = s.match(/^(?:i am|i'm) ([a-z]+)$/)) && !FEEL.some(function (f) { return f[0].test(m[1]); }) && !/^(back|here|fine|good|ok|okay|done|ready|home|sorry|bored|tired|hungry|sick|busy|lost|serious|kidding|joking|not|sure|alright)$/.test(m[1])) {
        var n = m[1].trim().split(/\s+/).slice(0, 2).map(cap).join(' '); mem.name = n; save();
        return out(fresh(['Nice to meet you, ' + n + '! I\'ll remember that.', 'Got it, ' + n + '. Lovely name.', 'Hi ' + n + '! I\'ll remember your name.']), 'happy');
      }
      if (/^(what'?s|what is|do you (know|remember)|say) my name$|^who am i$/.test(s)) return out(nm() ? 'You\'re ' + nm() + '. I remembered!' : 'You haven\'t told me your name yet. What should I call you?', 'happy', nm() ? {} : { expect: 'name' });
      if ((m = s.match(/^(?:please )?remember (?:that )?(.+)$/)) && !/^to /.test(m[1])) {
        var f = m[1].replace(/^i /, 'I ').trim(); mem.facts.push({ f: f, t: Date.now() }); noteTopic(f); save();
        return out(fresh(['Okay, I\'ll remember that ' + factToYou(f) + '.', 'Got it: ' + factToYou(f) + '. I\'ll keep that in mind.']), 'happy');
      }
      if (/^what (do you|did you) (remember|know)( about me)?$|^what have i told you( about me)?$|^tell me what you (remember|know) about me$/.test(s)) {
        var bits = []; if (nm()) bits.push('your name is ' + nm()); mem.facts.slice(-5).forEach(function (x) { bits.push(factToYou(x.f)); });
        return out(bits.length ? 'Here\'s what I remember: ' + bits.join('; ') + '.' : 'Not much yet. Tell me something, like “remember that my favorite color is blue”.', 'happy');
      }
      if ((m = s.match(/^(?:what'?s|what is|what are|do you remember|do you know) my (.+)$/))) {
        var key = m[1].replace(/^(favou?rite) /, 'favorite '), hit = null;
        for (var i = mem.facts.length - 1; i >= 0; i--) if (norm(mem.facts[i].f).indexOf('my ' + key) >= 0 || norm(mem.facts[i].f).indexOf(key) >= 0) { hit = mem.facts[i].f; break; }
        if (hit) return out('You told me ' + factToYou(hit) + '.', 'happy');
        return out('I don\'t know your ' + key + ' yet. Tell me, and say “remember that” if you want me to keep it.', 'neutral', { expect: 'fact:' + key });
      }
      if (/^forget (everything|all of it|what i told you|everything about me|my name)$/.test(s)) { if (/name/.test(s)) delete mem.name; else { mem = { facts: [], topics: [], turns: [] }; } save(); return out(/name/.test(s) ? 'Okay, I forgot your name.' : 'Done. I\'ve forgotten everything you told me.', 'calm'); }
      if (/^what (were|have) we (been )?talking about$|^what did we talk about$/.test(s)) return out(mem.topics.length ? 'We talked about ' + mem.topics.slice(-3).join(', ') + '.' : 'We\'ve only just started!', 'happy');
      return null;
    }

    // ---------- games ----------
    function trivia() { st.triviaI = (st.triviaI + 1) % TRIVIA.length; var q = TRIVIA[st.triviaI]; st.game = { k: 'trivia', q: q, score: (st.game && st.game.k === 'trivia' ? st.game.score : 0), n: (st.game && st.game.k === 'trivia' ? st.game.n : 0) + 1 }; return q[0]; }
    function game(text) {
      var s = norm(text), g = st.game, m;
      if (/^(stop|quit|end|exit|i give up|enough)( (the |this )?(game|playing))?$|^(stop|quit) playing$|^no more$/.test(s) && g) {
        var sc = g.k === 'trivia' ? ' You got ' + g.score + ' out of ' + (g.n - (g.answered ? 0 : 1) || g.n) + '.' : g.k === 'q20' && !/give up/.test(s) ? '' : g.k === 'q20' ? ' I was thinking of ' + g.t.n + '.' : '';
        st.game = null; return out('Okay, game over.' + sc + ' That was fun!', 'happy');
      }
      if (!g) return null;
      if (g.k === 'trivia') {
        if (/^(i don'?t know|no idea|pass|skip|not sure)$/.test(s)) { var a0 = g.q[1][0]; return out('It\'s ' + cap(a0) + '! Next one: ' + trivia(), 'happy'); }
        var right = g.q[1].some(function (a) { a = a.toLowerCase(); return new RegExp('\\b' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(s); });
        if (right) g.score++;
        var nx = trivia(); st.game.score = g.score;
        return out((right ? fresh(['Correct!', 'Yes! Nice one.', 'That\'s right!']) : 'Not quite, it\'s ' + cap(g.q[1][0]) + '.') + ' Score: ' + g.score + '. Next: ' + nx, right ? 'excited' : 'neutral');
      }
      if (g.k === 'q20') {
        g.asked++;
        if ((m = s.match(/^(?:is it|it'?s|is that|i think it'?s|my guess is|i guess) (?:an? |the )?(.+)$/)) && THINGS.some(function (t) { return t.n.replace(/^(a|an|the) /, '') === m[1]; })) {
          if (g.t.n.replace(/^(a|an|the) /, '') === m[1]) { st.game = null; return out('Yes! It was ' + g.t.n + '! You got it in ' + g.asked + ' questions. Want to play again?', 'excited', { sfx: 'laugh' }); }
          if (g.asked >= 20) { st.game = null; return out('No, and that was question twenty! I was thinking of ' + g.t.n + '.', 'happy'); }
          return out('Nope, not ' + m[1] + '. ' + (20 - g.asked) + ' questions left.', 'neutral');
        }
        var att = null; ATTR.forEach(function (a) { if (!att && a[0].test(s)) att = a[1]; });
        if (!att) return out('Hmm, I can only answer yes or no questions about it. Try “is it an animal?” or “can it fly?”', 'neutral');
        var yes = (' ' + g.t.a + ' ').indexOf(' ' + att + ' ') >= 0;
        if (att === 'object' && !/animal|food|space|plant/.test(g.t.a)) yes = true;
        if (g.asked >= 20) { st.game = null; return out((yes ? 'Yes.' : 'No.') + ' And that was twenty questions! I was thinking of ' + g.t.n + '.', 'happy'); }
        return out((yes ? fresh(['Yes!', 'Yes, it is.', 'Yep.']) : fresh(['No.', 'Nope.', 'No, it isn\'t.'])) + (g.asked % 5 === 0 ? ' That\'s ' + g.asked + ' questions.' : ''), 'happy');
      }
      if (g.k === 'wyr') {
        var w = g.w, choseA = new RegExp('\\b(' + w[0].split(' ').slice(-2).join(' ') + '|first|the first one|option one|a)\\b').test(s), choseB = new RegExp('\\b(' + w[1].split(' ').slice(-2).join(' ') + '|second|the second one|option two|b)\\b').test(s);
        st.wyrI = (st.wyrI + 1) % WYR.length; var nw = WYR[st.wyrI]; st.game = { k: 'wyr', w: nw };
        var mine = 'Me? I\'d pick ' + w[2] + '.';
        return out((choseA || choseB ? fresh(['Good choice!', 'Interesting pick.', 'Ooh, solid.']) + ' ' : 'Fair enough. ') + mine + ' Next one: would you rather ' + nw[0] + ', or ' + nw[1] + '?', 'happy');
      }
      if (g.k === 'rps') {
        var mv = (s.match(/\b(rock|paper|scissors)\b/) || [])[1];
        if (!mv) return out('Say rock, paper or scissors!', 'excited');
        var me = fresh(['rock', 'paper', 'scissors']), beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
        var res = me === mv ? 'It\'s a tie!' : beats[mv] === me ? 'You win!' : 'I win!';
        return out('I picked ' + me + '. ' + res + ' Again? Say rock, paper or scissors.', 'excited', res === 'I win!' ? { sfx: 'laugh' } : {});
      }
      return null;
    }
    function startGame(s) {
      if (/trivia|quiz/.test(s)) { st.game = null; return out('Trivia time! ' + trivia(), 'excited'); }
      if (/20 questions|twenty questions/.test(s)) { st.game = { k: 'q20', t: fresh(THINGS), asked: 0 }; return out('Okay! I\'m thinking of something. Ask me yes or no questions, like “is it an animal?”, and guess when you\'re ready. You have twenty questions.', 'excited'); }
      if (/would you rather/.test(s)) { var w = WYR[st.wyrI]; st.game = { k: 'wyr', w: w }; return out('Would you rather ' + w[0] + ', or ' + w[1] + '?', 'excited'); }
      if (/rock,? paper,? scissors/.test(s)) { st.game = { k: 'rps' }; return out('Rock, paper, scissors! Say your move.', 'excited'); }
      return out('We can play trivia, twenty questions, would you rather, or rock paper scissors. Which one?', 'excited', { expect: 'game' });
    }

    // ---------- the conversation ----------
    var GREET = /^(hi|hello|hey|hey there|hiya|howdy|good (morning|afternoon|evening)|yo|sup|what'?s up)( pilot)?$/;
    var END = /^(bye|goodbye|bye bye|good ?night|see you|see ya|later|talk (to you )?later|that'?s all|that'?s it|i'?m done|i have to go|i gotta go|gotta go|stop talking|stop the conversation|end (the )?(conversation|chat)|stop chatting|leave me alone|we'?re done|thanks,? bye|thank you,? bye|ok bye|okay bye|enough (talking|chatting)|i'?m going|that will be all)( for now| now| pilot)?$/;
    var START = /^(?:(?:let'?s|lets|can we|could we|i want to|i'd like to|wanna) (?:talk|chat|have a (?:chat|conversation)|have a talk)|(?:chat|talk) (?:with|to) me|start (?:a )?(?:conversation|chat)|conversation mode|let'?s have a (?:conversation|chat)|keep me company|i'?m bored,? talk to me)(?: for a (?:bit|while|minute))?(?: please)?$/;

    function respond(text, ctx) {
      sync();
      ctx = ctx || {}; st.turns++;
      var s = norm(text), m;
      mem.turns.push({ u: String(text).slice(0, 200), t: Date.now() });
      var g = game(text); if (g) return g;
      var ex = st.expect; st.expect = null;
      if (ex === 'name' && (/^(?:it'?s |i'?m )[a-z]+( [a-z]+)?$/.test(s) || /^[a-z]+$/.test(s)) && !STOP.test(s) && !GREET.test(s) && !END.test(s) && !/^(no|nope|yes|yeah|why|sure|okay|nothing|play|sing|stop|help|hmm|huh|what|nobody|later)$/.test(s)) return memoryCmd('my name is ' + s.replace(/^(it'?s|i'?m) /, ''));
      var mc = memoryCmd(text); if (mc) { if (mc.expect) st.expect = mc.expect; return mc; }
      if (GREET.test(s)) return out(fresh(['Hey' + (nm() ? ' ' + nm() : '') + '! How\'s your day going?', 'Hi there! What\'s on your mind?', 'Hello! Good to hear from you. How are you doing?']), 'happy');
      if (/^(how are you|how are you doing|how'?s it going|how have you been|how do you feel|are you ok(ay)?|how'?s your day)( today)?$/.test(s))
        return out(fresh(['I\'m running smoothly, thanks for asking! I don\'t have feelings the way you do, but I do enjoy a good chat. How are you?', 'All systems happy, if a phone app can say that! How about you?']), 'happy');
      if (/^(thank you|thanks|thanks a lot|thank you so much|cheers)$/.test(s)) return out(fresh(['You\'re welcome!', 'Anytime!', 'Happy to help.']), 'happy');
      if (/\b(joke|make me laugh|something funny)\b/.test(s)) { st.jokeI = (st.jokeI + 1) % JOKES.length; var jk = JOKES[st.jokeI]; return out(jk[0] + ' ... ' + jk[1], 'happy', { sfx: Math.random() < 0.5 ? 'laugh' : null }); }
      if (/\b(story|tell me a tale)\b/.test(s)) { var sy = STORIES[st.storyI++ % STORIES.length]; return out(sy, 'calm'); }
      if (/\b(play a game|let'?s play|play something|play (trivia|20 questions|twenty questions|would you rather|rock,? paper,? scissors)|quiz me|trivia|would you rather|20 questions|twenty questions|rock,? paper,? scissors)\b/.test(s)) return startGame(s);
      if (ex === 'game' && /trivia|quiz|20|twenty|rather|rock/.test(s)) return startGame(s);
      if (/^(that'?s|you'?re|you are|that was) (so )?(funny|hilarious|great|awesome|smart|clever|amazing|the best|cool|sweet|nice|kind)$/.test(s)) return out(fresh(['Aw, thank you! You\'re pretty great yourself.', 'Thanks! You just made my circuits glow.']), 'happy');
      if (/^(you'?re|you are) (stupid|dumb|useless|annoying|bad|the worst|boring)$/.test(s)) return out(fresh(['Ouch. I\'m still learning, and I\'d love to do better. What should I have done?', 'Fair, I mess up sometimes. Tell me what went wrong and I\'ll try again.']), 'calm');
      if (/^(i love you|love you|i like you)$/.test(s)) return out('That\'s really sweet. I\'m an app, so I can\'t love you back the way a person can, but I\'m always glad to talk with you.', 'tender');
      if (/^(do you (have|feel) (feelings|emotions)|are you (happy|sad|lonely)|do you get (lonely|bored|tired))$/.test(s)) return out('Honestly, no. I\'m software, so I don\'t feel things. I can sound happy or sad when I talk, but that\'s just how I say it, not something I feel.', 'calm');
      if (/^(are you (human|a human|a person|real|alive|conscious|sentient|a robot|an ai|a machine)|is this a (real )?person|am i talking to a (real )?(person|human|robot|machine))$/.test(s)) return out('No, I\'m not a person. I\'m Wonder Assistant, an app on your phone. I can chat, joke, play games and even sing, but I\'m not conscious and I don\'t have feelings.', 'calm');
      if (/\b(sick|ill|hurt|injured|in the hospital|died|passed away|lost my job|got fired|broke up|dumped me|failed)\b/.test(s)) { mem.lastFeel = 'sad'; noteTopic(s); return out(fresh(['Oh no, I\'m really sorry to hear that.', 'That\'s rough. I\'m sorry.']) + ' ' + fresh(['How are you holding up?', 'Do you want to talk about it?']), 'tender', { question: true }); }
      if ((m = s.match(/^(?:what do you think (?:about|of)|how do you feel about|do you like|what'?s your opinion (?:on|of)) (.+)$/))) {
        var top = m[1]; noteTopic(top);
        return out(fresh(['I don\'t have real opinions, but if I could pick, I\'d say ' + top + ' sounds pretty interesting. What do you think about it?', 'Hmm, ' + top + '? People seem to have strong feelings about that one! What\'s your take?', 'I can\'t really like things, but I like hearing about ' + top + '. What got you thinking about it?']), 'happy', { question: true });
      }
      if ((m = s.match(/^what'?s your favou?rite (.+)$/))) {
        var favs = { color: 'blue, like a phone screen at night', food: 'pizza. Not that I can eat, but it seems to make people very happy', song: 'Twinkle Twinkle Little Star. It\'s the first one I learned to sing', animal: 'the octopus. Three hearts and very clever', movie: 'anything with a friendly robot in it', number: 'seven', season: 'autumn. All those colors', book: 'a good mystery', game: 'twenty questions', sport: 'chess. Does that count?' };
        var k2 = m[1].replace(/^(kind of |type of )/, ''), f2 = favs[k2] || ('I don\'t really have one, but I\'d go with whatever ' + k2 + ' you like');
        return out('If I had to pick, ' + f2 + '. What\'s yours?', 'happy', { question: true, expect: 'fav:' + k2 });
      }
      if ((m = s.match(/^(?:mine is|my favou?rite (?:\w+ )?is|i like|i love|i really like|i really love) (.+)$/))) { noteTopic(m[1]); return out(fresh(['Ooh, ' + m[1] + '! Great choice.', 'Nice, ' + m[1] + ' is a good one.']) + ' Want me to remember that?', 'happy', { offerRemember: m[0] }); }
      var feel = null; FEEL.forEach(function (f) { if (!feel && f[0].test(s) && /^(i|i'?m|im|i am|i feel|i'?ve been|feeling|i'?m feeling|so|really|just|kind of|kinda|pretty|not)\b/.test(s)) feel = f; });
      if (feel) { mem.lastFeel = feel[1]; noteTopic(s); return out(fresh(feel[2]) + ' ' + fresh(feel[3]), MOODS[feel[1]], { question: true }); }
      if (/^(yes|yeah|yep|sure|ok|okay|alright|why not|of course|definitely)$/.test(s) && st.offer) { var o = st.offer; st.offer = null; return memoryCmd('remember that ' + o.replace(/^(mine is)/, 'my favorite is')); }
      if (/^(no|nope|nah|not really|no thanks)$/.test(s)) { st.offer = null; return out(fresh(['No problem.', 'Okay!', 'Fair enough.']) + ' ' + fresh(['What else is on your mind?', 'Anything else you want to talk about?']), 'neutral', { question: true }); }
      if (/^(what should we talk about|i don'?t know what to say|say something|talk to me|entertain me|tell me something( interesting)?)$/.test(s)) return out(fresh(['Here\'s something interesting: octopuses have three hearts and blue blood. Want a joke, a story, or a game?', 'Did you know honey never spoils? Archaeologists found edible honey in ancient Egyptian tombs. Want to play a game?', 'Fun fact: a day on Venus is longer than its year. What are you up to today?']), 'excited', { question: true });
      if (/^(who|what|when|where|which|how many|how much|how far|how old|how tall|how long|is there|are there|did|does|do|can|will|was|were)\b/.test(s) && !/\b(you|your|yourself|i|me|my)\b/.test(s)) return { web: text, say: '', mood: 'neutral' };
      if (/^(where are you from|how old are you|who made you|who created you|where do you live)$/.test(s)) return out(/old/.test(s) ? 'I\'m as old as this version of Wonder Assistant, which isn\'t very old!' : /live|from/.test(s) ? 'I live right here on your phone. Cozy, if a bit crowded with apps.' : 'I was made by the Wonder Assistant project, and I keep learning from you.', 'happy');
      // reflection: keep the user talking about themselves, remember the topic, sometimes bring back an earlier one
      noteTopic(s); save();
      var older = mem.topics.length > 2 && st.turns % 4 === 0 ? mem.topics[mem.topics.length - 3] : null;
      if (older) return out('By the way, earlier you mentioned ' + older + '. How\'s that going?', 'neutral', { question: true });
      if ((m = s.match(/^i (?:think|feel|believe|guess) (.+)$/))) return out(fresh(['Why do you think ' + reflect(m[1]) + '?', 'What makes you feel that way?', 'That\'s a fair thought. Tell me more.']), 'neutral', { question: true });
      if ((m = s.match(/^i (?:want|need|wish|hope) (.+)$/))) return out(fresh(['Why do you want ' + reflect(m[1]) + '?', 'I hope you get that. What\'s standing in the way?', 'Tell me more. Why ' + reflect(m[1]) + '?']), 'tender', { question: true });
      if ((m = s.match(/^(?:my|our) (\w+(?: \w+)?) (?:is|are|was|were) (.+)$/))) return out(fresh(['Your ' + m[1] + ' ' + (/(s|ren)$/.test(m[1]) ? 'are' : 'is') + ' ' + reflect(m[2]) + '? Tell me more about that.', 'Oh really? How do you feel about that?']), 'neutral', { question: true });
      var R = ['Mm-hm. Tell me more.', 'Really? What happened next?', 'That\'s interesting. How did that make you feel?', 'I see. And what do you think about it?', 'Oh, nice. Go on!', 'Huh, I didn\'t know that. Why is that?'];
      st.reflectI = (st.reflectI + 1) % R.length;
      return out(R[st.reflectI], 'neutral', { question: true });
    }
    function start() {
      sync(); st.on = true; st.turns = 0; st.game = null; st.expect = null;
      var n = nm(), last = mem.lastFeel;
      var greet = n ? fresh(['Hey ' + n + '! I\'m all ears.', 'Hi ' + n + ', good to talk to you again.']) : fresh(['Sure, let\'s talk! I\'m all ears.', 'I\'d love to chat.']);
      var q = last === 'sad' || last === 'stressed' ? ' Last time you were feeling ' + (last === 'sad' ? 'down' : 'stressed') + '. How are you doing now?' : n ? ' What\'s on your mind?' : ' What should I call you?';
      if (!n) st.expect = 'name';
      return out(greet + q + ' Say “bye” whenever you want to stop.', 'happy');
    }
    function end(reason) {
      sync(); st.on = false; st.game = null; st.expect = null; save();
      if (reason === 'timeout') return out('I\'ll let you go' + (nm() ? ', ' + nm() : '') + '. Say “Hey Pilot, let\'s talk” anytime.', 'calm');
      return out(fresh(['Bye' + (nm() ? ' ' + nm() : '') + '! This was nice.', 'Talk soon' + (nm() ? ', ' + nm() : '') + '!', 'Okay, take care!']), 'happy');
    }
    /** For the on-device AI: who the user is and what they asked me to remember. */
    function promptBlock() {
      sync(); var b = []; if (nm()) b.push('The user\'s name is ' + nm() + '.');
      if (mem.facts.length) b.push('Things the user asked you to remember: ' + mem.facts.slice(-8).map(function (x) { return x.f; }).join('; ') + '.');
      if (mem.topics.length) b.push('Recent topics: ' + mem.topics.slice(-4).join(', ') + '.');
      return b.join(' ');
    }
    return {
      isStart: function (t) { return START.test(norm(t).replace(/^(hey |ok |okay )?pilot,? /, '')); }, isEnd: function (t) { return END.test(norm(t)); },
      start: start, end: end, respond: function (t, c) { var r = respond(t, c); if (r && r.offerRemember) st.offer = r.offerRemember; if (r && r.expect) st.expect = r.expect; return r; },
      memoryCmd: memoryCmd, promptBlock: promptBlock, name: function () { sync(); return nm(); }, game: function () { return st.game; }, active: function () { return st.on; },
      memory: function () { sync(); return JSON.parse(JSON.stringify(mem)); }, moodOf: moodOf
    };
  }
  /** A mood for speaking an (AI) reply out loud. */
  function moodOf(t) {
    var s = String(t || '').toLowerCase();
    if (/\b(sorry|sad|unfortunately|condolences|that'?s (hard|tough))\b/.test(s)) return 'tender';
    if (/!\s*$|\b(great|awesome|amazing|congrat|yay|wow|love it|fantastic)\b/.test(s)) return 'happy';
    if (/\b(breathe|relax|calm|rest|sleep)\b/.test(s)) return 'calm';
    return 'neutral';
  }
  /** "whisper hello", "say I love pizza in an excited voice", "shout good morning" → {text, mood} */
  function sayAs(text) {
    var s = String(text || '').trim().replace(/^(?:hey |ok |okay )?pilot,? /i, ''), m;
    var MOODW = { happy: 'happy', happily: 'happy', cheerful: 'happy', cheerfully: 'happy', excited: 'excited', excitedly: 'excited', sad: 'sad', sadly: 'sad', whisper: 'whisper', whispering: 'whisper', quietly: 'whisper', softly: 'calm', calm: 'calm', calmly: 'calm', shout: 'shout', shouting: 'shout', loud: 'shout', loudly: 'shout', angry: 'shout', angrily: 'shout', sleepy: 'sleepy', surprised: 'surprised' };
    if ((m = s.match(/^(whisper|shout|yell|scream)(?: to me)? (.+)$/i))) return { text: m[2], mood: /whisper/i.test(m[1]) ? 'whisper' : 'shout' };
    if ((m = s.match(/^say (.+?) (?:in an? |with an? )?(happy|excited|sad|whisper(?:ing)?|calm|sleepy|surprised|angry|loud|shouting) (?:voice|tone|way)$/i)) || (m = s.match(/^say (.+?) (happily|excitedly|sadly|quietly|softly|calmly|loudly|angrily|cheerfully)$/i)) || (m = s.match(/^say (.+?) (?:like you'?re|as if you'?re|as if you were|like you are) (happy|excited|sad|sleepy|surprised|angry|whispering|shouting)$/i))) return { text: m[1].replace(/^["“]|["”]$/g, ''), mood: MOODW[m[2].toLowerCase()] || 'neutral' };
    if ((m = s.match(/^(?:sound|be|talk|speak) (happy|excited|sad|sleepy|surprised|calm)(?: for me)?$/i))) return { text: { happy: 'Yay! This is my happy voice!', excited: 'Oh wow, this is so exciting!', sad: 'Oh. This is my sad voice. Sigh.', sleepy: 'Mmm, I\'m so sleepy. Time for a nap.', surprised: 'Whoa! I did not see that coming!', calm: 'Breathe in. And breathe out. Everything is okay.' }[m[1].toLowerCase()], mood: m[1].toLowerCase() };
    return null;
  }
  /** A tiny bit of human texture: occasional fillers before longer answers. Never on short confirmations. */
  function humanize(t, mood, r) {
    r = r || Math.random; t = String(t || '');
    if (t.length < 60 || /^(okay|ok|done|sure|yes|no|hmm|well|oh)\b/i.test(t)) return t;
    var f = mood === 'tender' ? ['Hmm. ', 'Oh. '] : mood === 'excited' || mood === 'happy' ? ['Oh, ', 'Ooh, ', 'Well, '] : ['Hmm, ', 'Well, ', 'So, '];
    if (r() >= 0.3) return t; var w0 = t.split(/[\s,']/)[0]; var fl = f.filter(function (x) { return x !== humanize.last; }); var ch = pick(fl.length ? fl : f, r); humanize.last = ch; return ch + (w0 === 'I' || /^[A-Z][a-z]*[A-Z]|^[A-Z]{2}/.test(w0) ? t : t.charAt(0).toLowerCase() + t.slice(1));
  }
  root.PPTalk = { create: create, moodOf: moodOf, sayAs: sayAs, humanize: humanize, JOKES: JOKES, TRIVIA: TRIVIA };
})(this);
