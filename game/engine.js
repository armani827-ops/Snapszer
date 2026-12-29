/* OZ-s Snapszer (66) — megosztott játékmotor.
   Ugyanezt a fájlt használja a Node-szerver (mérvadó szabályérvényesítés)
   és a böngészős kliens (gép elleni mód). UMD: Node-ban module.exports,
   böngészőben window.SnapszerEngine. */
(function (global) {
  'use strict';

  var SUITS = ['piros', 'tok', 'makk', 'zold'];
  var SUIT_NAMES = { piros: 'Piros', tok: 'Tök', makk: 'Makk', zold: 'Zöld' };
  // rank: pontérték és erősségi sorrend (ász > tízes > király > felső > alsó)
  var RANKS = [
    { id: 'asz',    name: 'Ász',    short: 'Á',  points: 11, strength: 5 },
    { id: 'tizes',  name: 'Tízes',  short: '10', points: 10, strength: 4 },
    { id: 'kiraly', name: 'Király', short: 'K',  points: 4,  strength: 3 },
    { id: 'felso',  name: 'Felső',  short: 'F',  points: 3,  strength: 2 },
    { id: 'also',   name: 'Alsó',   short: 'A',  points: 2,  strength: 1 }
  ];
  var RANK = {};
  RANKS.forEach(function (r) { RANK[r.id] = r; });
  var MATCH_TARGET = 7; // meccs: 7 győzelmi pontig (Bummerl)

  function makeDeck() {
    var deck = [];
    SUITS.forEach(function (s) {
      RANKS.forEach(function (r) {
        deck.push({ suit: s, rank: r.id, id: s + '-' + r.id });
      });
    });
    return deck;
  }
  function cardPoints(c) { return RANK[c.rank].points; }
  function cardStrength(c) { return RANK[c.rank].strength; }
  function shuffle(a, rng) {
    rng = rng || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------------- Meccs / parti állapot ---------------- */

  function createMatch(rng) {
    return {
      matchScore: [0, 0],
      matchOver: false,
      matchWinner: null,
      handNumber: 0,
      dealer: Math.floor((rng || Math.random)() * 2),
      hand: null,
      rngSeedNote: 'a keverés a szerveren történik'
    };
  }

  function startHand(match, rng) {
    rng = rng || Math.random;
    var deck = shuffle(makeDeck(), rng);
    var dealer = match.dealer;
    var leader = 1 - dealer; // az osztó ellenfele (előkéz) kezd
    var hands = [[], []];
    // 6-6 lap: 3+3 körökben osztva, a sorrend a logika szempontjából közömbös
    for (var i = 0; i < 6; i++) { hands[leader].push(deck.pop()); hands[dealer].push(deck.pop()); }
    var trumpCard = deck.pop(); // a talon alja: adu-jelző lap
    var hand = {
      hands: hands,
      stock: deck,               // a talon többi lapja (a tömb vége a talon teteje)
      trumpCard: trumpCard,
      trump: trumpCard.suit,
      turn: leader,
      leader: leader,
      dealer: dealer,
      trick: [],                 // [{player, card}]
      playedCards: [],           // a parti során már kijátszott lapok (nyilvános infó — a profi bot lapszámlálásához)
      points: [0, 0],            // ütésekből + bemondásokból gyűjtött pontok
      tricksWon: [0, 0],
      melds: [[], []],           // bemondott házasságok színei játékosonként
      closedBy: null,            // ki zárta le a talont (null = nem zárták le)
      lastTrick: null,           // az utoljára elvitt ütés {cards, winner} — kijelzéshez
      trickHistory: [],          // az összes elvitt ütés időrendben: {cards:[a,b], winner, points} — az „Ütések" nézethez (nyilvános infó)
      snapszerBy: null,          // ki mondott snapszert
      lastTrickWinner: null,
      over: false,
      result: null,              // {winner, gamePoints, reason}
      log: []
    };
    hand.log.push('Új parti: adu a ' + SUIT_NAMES[hand.trump] + '.');
    match.hand = hand;
    match.handNumber += 1;
    return hand;
  }

  function stockCount(hand) {
    return hand.stock.length + (hand.trumpCard ? 1 : 0);
  }
  function isClosedPhase(hand) {
    return hand.closedBy !== null || stockCount(hand) === 0;
  }

  /* ---------------- Legális lépések ---------------- */

  function hasCard(hand, player, suit, rank) {
    return hand.hands[player].some(function (c) { return c.suit === suit && c.rank === rank; });
  }
  function marriageSuits(hand, player) {
    var out = [];
    SUITS.forEach(function (s) {
      if (hasCard(hand, player, s, 'kiraly') && hasCard(hand, player, s, 'felso') &&
          hand.melds[player].indexOf(s) === -1) out.push(s);
    });
    return out;
  }

  function legalCards(hand, player) {
    var mine = hand.hands[player].slice();
    if (hand.trick.length === 0) return mine; // kezdőként bármi
    if (!isClosedPhase(hand)) return mine;    // nyitott talonnál szabad dobás
    var led = hand.trick[0].card;
    var follow = mine.filter(function (c) { return c.suit === led.suit; });
    if (follow.length) {
      var beating = follow.filter(function (c) { return cardStrength(c) > cardStrength(led); });
      return beating.length ? beating : follow; // színre szín + felülütési kényszer
    }
    var trumps = mine.filter(function (c) { return c.suit === hand.trump; });
    if (trumps.length) return trumps;          // szín hiányában adu kényszer
    return mine;
  }

  function legalActions(hand, player) {
    var none = { cards: [], melds: [], canExchange: false, canClose: false, canAnnounceSnapszer: false };
    if (!hand || hand.over || hand.turn !== player) return none;
    var leading = hand.trick.length === 0;
    return {
      cards: legalCards(hand, player),
      melds: leading ? marriageSuits(hand, player) : [],
      canExchange: leading && hand.trumpCard !== null && hand.closedBy === null &&
                   hasCard(hand, player, hand.trump, 'also'),
      canClose: leading && hand.closedBy === null && hand.stock.length > 0,
      canAnnounceSnapszer: leading && hand.tricksWon[0] + hand.tricksWon[1] === 0 &&
                           hand.points[0] === 0 && hand.points[1] === 0 && hand.snapszerBy === null
    };
  }

  /* ---------------- Lépés alkalmazása ---------------- */

  function fail(msg) { return { ok: false, error: msg }; }

  function applyAction(match, player, action) {
    var hand = match.hand;
    if (!hand || hand.over) return fail('Nincs futó parti.');
    if (hand.turn !== player) return fail('Nem te következel.');
    if (!action || !action.type) return fail('Hiányzó lépés.');
    var legal = legalActions(hand, player);
    var events = [];

    if (action.type === 'exchange') {
      if (!legal.canExchange) return fail('Az adu-alsó most nem cserélhető.');
      var idx = hand.hands[player].findIndex(function (c) { return c.suit === hand.trump && c.rank === 'also'; });
      var old = hand.trumpCard;
      hand.trumpCard = hand.hands[player][idx];
      hand.hands[player][idx] = old;
      events.push({ t: 'exchange', player: player });
      hand.log.push('Adu-alsó csere (' + SUIT_NAMES[hand.trump] + ').');
      return { ok: true, events: events };
    }

    if (action.type === 'close') {
      if (!legal.canClose) return fail('A talon most nem zárható le.');
      hand.closedBy = player;
      events.push({ t: 'close', player: player });
      hand.log.push('A talont lezárták — innentől színre szín és felülütési kényszer.');
      return { ok: true, events: events };
    }

    if (action.type === 'announceSnapszer') {
      if (!legal.canAnnounceSnapszer) return fail('Snapszer most nem mondható.');
      hand.snapszerBy = player;
      events.push({ t: 'snapszer', player: player });
      hand.log.push('SNAPSZER bemondás! Vállalás: 66 pont, az ellenfél ütése nélkül.');
      return { ok: true, events: events };
    }

    if (action.type !== 'play') return fail('Ismeretlen lépés.');
    var card = null;
    for (var i = 0; i < legal.cards.length; i++) if (legal.cards[i].id === action.card) card = legal.cards[i];
    if (!card) return fail('Ez a lap most nem játszható ki.');

    // Házasság-bemondás a kijátszással együtt (csak a pár egyik lapjával)
    var meldValue = 0;
    if (action.meld) {
      if (legal.melds.indexOf(action.meld) === -1) return fail('Ez a házasság nem mondható be.');
      if (card.suit !== action.meld || (card.rank !== 'kiraly' && card.rank !== 'felso'))
        return fail('A házasságot a király vagy a felső kijátszásával kell bemondani.');
      meldValue = action.meld === hand.trump ? 40 : 20;
      hand.melds[player].push(action.meld);
      hand.points[player] += meldValue;
      events.push({ t: 'meld', player: player, suit: action.meld, value: meldValue });
      hand.log.push('Házasság: ' + SUIT_NAMES[action.meld] + ' (+' + meldValue + ' pont).');
      if (hand.points[player] >= 66) { // bemondással is ki lehet menni
        finishHand(match, player, 'A bemondással elérte a 66 pontot.');
        events.push({ t: 'handOver' });
        return { ok: true, events: events };
      }
    }

    // Lap eltávolítása és az ütésbe tétele
    hand.hands[player] = hand.hands[player].filter(function (c) { return c.id !== card.id; });
    (hand.playedCards || (hand.playedCards = [])).push(card);
    if (hand.trick.length === 0) hand.lastTrick = null;
    hand.trick.push({ player: player, card: card });
    events.push({ t: 'play', player: player, card: card });

    if (hand.trick.length === 1) {
      hand.turn = 1 - player;
      return { ok: true, events: events };
    }

    // Ütés kiértékelése
    var a = hand.trick[0], b = hand.trick[1];
    var winner = trickWinner(hand, a, b);
    var loser = 1 - winner;
    var pts = cardPoints(a.card) + cardPoints(b.card);
    hand.tricksWon[winner] += 1;
    hand.lastTrickWinner = winner;
    var isLastTrick = hand.hands[0].length === 0 && hand.hands[1].length === 0 &&
                      (stockCount(hand) === 0 || hand.closedBy !== null);
    if (isLastTrick) { pts += 10; events.push({ t: 'lastTrickBonus', player: winner }); }
    hand.points[winner] += pts;
    events.push({ t: 'trick', winner: winner, points: pts, cards: [a.card, b.card] });
    hand.lastTrick = { cards: [a.card, b.card], winner: winner };
    hand.trickHistory.push({ cards: [a.card, b.card], winner: winner, points: pts });
    hand.trick = [];

    // Parti vége?
    if (hand.points[winner] >= 66) {
      finishHand(match, winner, 'Elérte a 66 pontot.');
      events.push({ t: 'handOver' });
      return { ok: true, events: events };
    }
    if (isLastTrick) {
      // Senki nem érte el a 66-ot: az utolsó ütés nyertese viszi a partit.
      finishHand(match, winner, 'Senki nem érte el a 66-ot — az utolsó ütés nyertese nyert.');
      events.push({ t: 'handOver' });
      return { ok: true, events: events };
    }

    // Húzás a talonból: előbb a nyertes, utána a vesztes
    drawCard(hand, winner);
    drawCard(hand, loser);
    hand.turn = winner;
    return { ok: true, events: events };
  }

  function drawCard(hand, player) {
    if (hand.closedBy !== null) return;
    if (hand.stock.length) { hand.hands[player].push(hand.stock.pop()); return; }
    if (hand.trumpCard) { hand.hands[player].push(hand.trumpCard); hand.trumpCard = null; }
  }

  function trickWinner(hand, a, b) {
    var ledSuit = a.card.suit;
    var aTrump = a.card.suit === hand.trump, bTrump = b.card.suit === hand.trump;
    if (aTrump && !bTrump) return a.player;
    if (bTrump && !aTrump) return b.player;
    if (b.card.suit === ledSuit && cardStrength(b.card) > cardStrength(a.card)) return b.player;
    return a.player;
  }

  /* ---------------- Parti lezárása, pontozás ---------------- */

  function finishHand(match, winner, reason) {
    var hand = match.hand;
    var loser = 1 - winner;
    var gamePoints, note = reason;

    if (hand.snapszerBy !== null) {
      var s = hand.snapszerBy;
      var success = (winner === s) && hand.points[s] >= 66 && hand.tricksWon[1 - s] === 0;
      if (success) { gamePoints = 3; winner = s; note = 'A snapszer-bemondás sikerült: 66 pont, az ellenfél ütése nélkül.'; }
      else { winner = 1 - s; gamePoints = 3; note = 'A snapszer-bemondás nem sikerült — az ellenfél kapja a 3 pontot.'; }
      loser = 1 - winner;
    } else if (hand.closedBy !== null && winner !== hand.closedBy) {
      // A lezáró nem érte el a célját: az ellenfél legalább 2 pontot kap.
      gamePoints = hand.points[hand.closedBy] < 33 || hand.tricksWon[hand.closedBy] === 0 ? 3 : 2;
      if (hand.tricksWon[hand.closedBy] === 0) gamePoints = 3;
      note = 'A talonlezárás nem jött be — ' + reason;
    } else {
      if (hand.tricksWon[loser] === 0) gamePoints = 3;        // ellenfél ütés nélkül (schwarz)
      else if (hand.points[loser] < 33) gamePoints = 2;       // ellenfél 33 alatt (schneider)
      else gamePoints = 1;
    }

    hand.over = true;
    hand.result = {
      winner: winner, loser: loser, gamePoints: gamePoints,
      points: hand.points.slice(), tricksWon: hand.tricksWon.slice(), note: note
    };
    match.matchScore[winner] += gamePoints;
    hand.log.push('Parti vége: ' + note + ' Győzelmi pont: ' + gamePoints + '.');
    if (match.matchScore[winner] >= MATCH_TARGET) {
      match.matchOver = true;
      match.matchWinner = winner;
      hand.log.push('A meccs véget ért.');
    }
    match.dealer = 1 - match.dealer; // következő partiban a másik oszt
  }

  function nextHand(match, rng) {
    if (match.matchOver) return fail('A meccs már véget ért.');
    if (match.hand && !match.hand.over) return fail('A parti még tart.');
    startHand(match, rng);
    return { ok: true };
  }

  /* ---------------- Nézet egy játékos számára ---------------- */
  // A szerver ezt küldi ki: a saját lapok látszanak, az ellenfélé csak darabszám.
  function viewFor(match, player) {
    var hand = match.hand;
    var v = {
      you: player,
      matchScore: match.matchScore.slice(),
      matchOver: match.matchOver,
      matchWinner: match.matchWinner,
      matchTarget: MATCH_TARGET,
      handNumber: match.handNumber,
      hand: null,
      legal: null
    };
    if (hand) {
      v.hand = {
        yourCards: hand.hands[player].slice(),
        oppCardCount: hand.hands[1 - player].length,
        trump: hand.trump,
        trumpCard: hand.trumpCard,
        stockCount: stockCount(hand),
        closedPhase: isClosedPhase(hand),
        closedBy: hand.closedBy,
        snapszerBy: hand.snapszerBy,
        trick: hand.trick.slice(),
        lastTrick: hand.lastTrick,
        turn: hand.turn,
        yourPoints: hand.points[player],
        oppPoints: hand.points[1 - player],
        yourTricks: hand.tricksWon[player],
        oppTricks: hand.tricksWon[1 - player],
        yourWonTricks: hand.trickHistory.filter(function (t) { return t.winner === player; }),
        oppWonTricks: hand.trickHistory.filter(function (t) { return t.winner !== player; }),
        yourMelds: hand.melds[player].slice(),
        oppMelds: hand.melds[1 - player].slice(),
        over: hand.over,
        result: hand.result,
        log: hand.log.slice(-14)
      };
      v.legal = legalActions(hand, player);
    }
    return v;
  }

  /* ---------------- Bot nehézségi szintekkel (gyakorláshoz) ----------------
     botAction(hand, player, rng, level), level: 'kezdo' | 'halado' | 'profi'.
     Alapértelmezett a 'halado' — ez pontosan a korábbi fix heurisztika.
     - kezdo:  ugyanaz a heurisztika, de gyakori, élethű hibákkal (véletlen lap,
               kihagyott csere/házasság, rosszkor lezárás).
     - halado: a korábbi heurisztika változatlanul.
     - profi:  lapszámláláson alapuló stratégia (lásd botProfi). Csak nyilvános
               információt használ: saját kéz, már kijátszott lapok, bemondások,
               az adu-jelző lap — az ellenfél rejtett lapjait sosem olvassa. */

  var BOT_CFG = {
    kezdo:  { exchangeProb: 0.2,  closeProb: 0.02, closeMinPoints: 0,  meldProb: 0.3,  blunderProb: 0.35 },
    halado: { exchangeProb: 0.9,  closeProb: 0.10, closeMinPoints: 50, meldProb: 0.85, blunderProb: 0 }
  };

  function botAction(hand, player, rng, level) {
    rng = rng || Math.random;
    level = level || 'halado';
    if (level === 'profi') return botProfi(hand, player, rng);
    var cfg = BOT_CFG[level] || BOT_CFG.halado;
    var act = botHeuristic(hand, player, rng, cfg);
    // Kezdő hiba: a kijátszandó lapot időnként véletlen legális lapra cseréli
    // (ilyenkor a házasság-bemondás is elmarad — elfelejti).
    if (act && act.type === 'play' && cfg.blunderProb > 0 && rng() < cfg.blunderProb) {
      var legal = legalActions(hand, player);
      if (legal.cards.length) {
        var c = legal.cards[Math.floor(rng() * legal.cards.length)];
        return { type: 'play', card: c.id };
      }
    }
    return act;
  }

  function botHeuristic(hand, player, rng, cfg) {
    var legal = legalActions(hand, player);
    if (!legal.cards.length) return null;
    var mine = hand.hands[player];

    if (legal.canExchange && rng() < cfg.exchangeProb) return { type: 'exchange' };
    if (legal.canClose && hand.points[player] >= cfg.closeMinPoints && rng() < cfg.closeProb) return { type: 'close' };

    var leading = hand.trick.length === 0;
    // Házasság: ha kezd és van párja, a királyt játssza ki bemondással (ha nem adu-ász szintű veszély)
    if (leading && legal.melds.length) {
      var suit = legal.melds[0];
      var k = mine.filter(function (c) { return c.suit === suit && c.rank === 'kiraly'; })[0];
      if (k && rng() < cfg.meldProb) return { type: 'play', card: k.id, meld: suit };
    }

    var choices = legal.cards.slice();
    function cheapest(cs) { return cs.slice().sort(function (x, y) { return cardPoints(x) - cardPoints(y) || cardStrength(x) - cardStrength(y); })[0]; }
    function priciest(cs) { return cs.slice().sort(function (x, y) { return cardPoints(y) - cardPoints(x); })[0]; }

    if (leading) {
      // Kezdés: lehetőleg nem aduból, a legkisebb pontértékű „olcsó" lappal
      var nonTrump = choices.filter(function (c) { return c.suit !== hand.trump; });
      var pool = nonTrump.length ? nonTrump : choices;
      var low = pool.filter(function (c) { return c.rank === 'also' || c.rank === 'felso'; });
      var c = (low.length ? low : pool)[Math.floor(rng() * (low.length ? low.length : pool.length))];
      return { type: 'play', card: c.id };
    }

    // Válaszadás
    var led = hand.trick[0].card;
    var trickPts = cardPoints(led);
    var winners = choices.filter(function (c) {
      return trickWinner(hand, hand.trick[0], { player: player, card: c }) === player;
    });
    if (isClosedPhase(hand)) {
      // Kényszerhelyzet: ha tud nyerni olcsón, nyerjen; ha nem, a legolcsóbbat dobja
      if (winners.length) return { type: 'play', card: cheapest(winners).id };
      return { type: 'play', card: cheapest(choices).id };
    }
    // Nyitott fázis: értékes ütést érdemes elvinni, olcsó nyerővel
    if (winners.length && trickPts >= 10) {
      var cheapWin = winners.filter(function (c) { return c.suit !== hand.trump && cardPoints(c) <= 4; });
      if (cheapWin.length) return { type: 'play', card: cheapest(cheapWin).id };
      if (trickPts === 11 && rng() < 0.5) return { type: 'play', card: cheapest(winners).id };
    }
    // Különben a legolcsóbb, nem adu lapot dobja
    var dump = choices.filter(function (c) { return c.suit !== hand.trump; });
    var d = cheapest(dump.length ? dump : choices);
    return { type: 'play', card: (d || priciest(choices)).id };
  }

  /* ---------------- Profi bot: lapszámláló stratégia ----------------
     Csak azt „tudja", amit egy figyelmes ember is tudhat: a saját lapjait,
     a már kijátszott lapokat (hand.playedCards), a bemondott házasságokat
     és a talon adu-jelző lapját. Az ellenfél kezét közvetlenül sosem nézi —
     a még ismeretlen lapok halmazát a fenti nyilvános tényekből számolja. */

  function botSeenSet(hand, player) {
    var seen = {};
    hand.hands[player].forEach(function (c) { seen[c.id] = true; });
    (hand.playedCards || []).forEach(function (c) { seen[c.id] = true; });
    if (hand.trumpCard) seen[hand.trumpCard.id] = true;
    return seen;
  }
  // Igaz, ha a lap a színéből már a legerősebb „élő" lap: minden erősebb lap
  // már kijátszott vagy a botnál (illetve az adu-jelző) van — biztos ütés.
  function botIsBoss(seen, card) {
    for (var i = 0; i < RANKS.length; i++) {
      var r = RANKS[i];
      if (r.strength > RANK[card.rank].strength && !seen[card.suit + '-' + r.id]) return false;
    }
    return true;
  }

  function botProfi(hand, player, rng) {
    var legal = legalActions(hand, player);
    if (!legal.cards.length) return null;
    var mine = hand.hands[player];
    var opp = 1 - player;
    var seen = botSeenSet(hand, player);
    var unseen = makeDeck().filter(function (c) { return !seen[c.id]; }); // ellenfél keze + talon
    var closed = isClosedPhase(hand);
    var leading = hand.trick.length === 0;

    function byPointsAsc(a, b) { return cardPoints(a) - cardPoints(b) || cardStrength(a) - cardStrength(b); }
    function byPointsDesc(a, b) { return cardPoints(b) - cardPoints(a) || cardStrength(b) - cardStrength(a); }
    function cheapest(cs) { return cs.slice().sort(byPointsAsc)[0]; }
    function priciest(cs) { return cs.slice().sort(byPointsDesc)[0]; }
    function isBoss(c) { return botIsBoss(seen, c); }
    // Eldobás: legolcsóbb nem-főnök nem-adu → nem-főnök adu → legolcsóbb főnök.
    // A főnök lapokat (biztos jövőbeli ütéseket) nem pazarolja el vesztes ütésre.
    function bestDiscard(cs) {
      var a = cs.filter(function (c) { return c.suit !== hand.trump && !isBoss(c); });
      if (a.length) return cheapest(a);
      var b = cs.filter(function (c) { return !isBoss(c); });
      if (b.length) return cheapest(b);
      return cheapest(cs);
    }
    function play(c) { return { type: 'play', card: c.id }; }

    var choices = legal.cards.slice();

    if (leading) {
      // Adu-alsó csere: mindig előnyös (a leggyengébb adut erősebb lapra cseréljük).
      if (legal.canExchange) return { type: 'exchange' };

      // Házasság: mindig bemondjuk, a királlyal. Ha több is van, az adu-házasság
      // a legértékesebb (40 pont), azzal kezdünk.
      if (legal.melds.length) {
        var suit = legal.melds.indexOf(hand.trump) !== -1 ? hand.trump : legal.melds[0];
        var k = mine.filter(function (c) { return c.suit === suit && c.rank === 'kiraly'; })[0];
        if (k) return { type: 'play', card: k.id, meld: suit };
      }

      // Lezárás: csak akkor, ha a számolt lapok alapján a 66 reálisan megvan:
      // saját pont + főnök lapok biztos pontjai + ütésenként várható rátett pont,
      // és az ellenfél sem áll közel a célhoz, és van elég adu a kézben.
      if (legal.canClose) {
        var bossPts = 0, bossCount = 0;
        mine.forEach(function (c) { if (isBoss(c)) { bossPts += cardPoints(c); bossCount++; } });
        var trumpCount = mine.filter(function (c) { return c.suit === hand.trump; }).length;
        var estimate = hand.points[player] + bossPts + bossCount * 4;
        if (legal.melds.length) estimate += legal.melds.indexOf(hand.trump) !== -1 ? 40 : 20;
        if (estimate >= 68 && hand.points[opp] <= 44 && trumpCount >= 2 && rng() < 0.25) return { type: 'close' };
      }

      var bosses = choices.filter(isBoss);
      if (closed) {
        // Zárt fázisban az ellenfélnek színre színt és felülütést kötelező tennie:
        // a legértékesebb főnökkel kezdve behúzzuk a rátett pontjait is.
        if (bosses.length) return play(priciest(bosses));
        // Adu-túlsúly: ha nálam több adu van, mint amennyi még kint lehet összesen,
        // adukezdéssel kifárasztom az ellenfél aduját.
        var unseenTrumps = unseen.filter(function (c) { return c.suit === hand.trump; }).length;
        var myTrumps = choices.filter(function (c) { return c.suit === hand.trump; });
        if (myTrumps.length && myTrumps.length > unseenTrumps) return play(cheapest(myTrumps));
        return play(bestDiscard(choices));
      }
      // Nyitott fázis: olcsó, értéktelen lappal kezdünk — kivéve a végjátékban /
      // pontközelben, ahol a nem-adu főnök biztos pontbehúzása többet ér.
      var nonTrumpBosses = bosses.filter(function (c) { return c.suit !== hand.trump; });
      if (nonTrumpBosses.length && (hand.points[player] >= 45 || stockCount(hand) <= 2)) {
        return play(priciest(nonTrumpBosses));
      }
      var pool = choices.filter(function (c) { return c.suit !== hand.trump && !isBoss(c); });
      if (!pool.length) pool = choices.filter(function (c) { return !isBoss(c); });
      if (!pool.length) pool = choices;
      return play(cheapest(pool));
    }

    // ---- Válaszadás ----
    var led = hand.trick[0].card;
    var winners = choices.filter(function (c) {
      return trickWinner(hand, hand.trick[0], { player: player, card: c }) === player;
    });
    if (closed) {
      // Kényszerhelyzet: a legolcsóbb nyerővel viszünk, különben okos eldobás.
      if (winners.length) return play(cheapest(winners));
      return play(bestDiscard(choices));
    }
    // Nyitott fázis
    var nonTrumpWinners = winners.filter(function (c) { return c.suit !== hand.trump; });
    if (nonTrumpWinners.length) {
      var w = cheapest(nonTrumpWinners);
      // Csapda-megtartás: ha az egyetlen nyerő egy főnök tízes/ász és az ütés
      // szinte értéktelen, korai játékban inkább megtartjuk későbbre.
      var keepTrap = nonTrumpWinners.length === 1 && isBoss(w) && cardPoints(w) >= 10 &&
                     cardPoints(led) <= 3 && stockCount(hand) > 2;
      if (!keepTrap) return play(w);
    }
    var trumpWinners = winners.filter(function (c) { return c.suit === hand.trump; });
    if (trumpWinners.length) {
      // Aduval csak értékes ütést viszünk, vagy ha az ellenfél közel a 66-hoz.
      if (cardPoints(led) >= 10 || hand.points[opp] >= 52) return play(cheapest(trumpWinners));
    }
    return play(bestDiscard(choices));
  }

  var api = {
    SUITS: SUITS, SUIT_NAMES: SUIT_NAMES, RANKS: RANKS, RANK: RANK,
    MATCH_TARGET: MATCH_TARGET,
    createMatch: createMatch, startHand: startHand, nextHand: nextHand,
    legalActions: legalActions, legalCards: legalCards, applyAction: applyAction,
    viewFor: viewFor, botAction: botAction, stockCount: stockCount,
    isClosedPhase: isClosedPhase, cardPoints: cardPoints
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SnapszerEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
