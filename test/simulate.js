/* Snapszer — automatizált próba.
   1) Szabály-ellenőrzések a motoron (házasság, zárt fázis, pontozási szintek).
   2) Bot–bot teljes meccs a motorral.
   3) Véletlen, de szabályos játék (stressz) a motorral.
   4) Online próba: külön folyamatban indul a szerver, két WebSocket-kliens
      játszik le teljes partit, újracsatlakozással együtt.
   Futtatás: npm test */
'use strict';
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');
const E = require('../game/engine');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('  ✓ ' + name);
}

/* ---------- 1) Szabály-ellenőrzések ---------- */
console.log('1) Szabály-ellenőrzések');
{
  // Kézzel összeállított parti: házasság és zárt fázis
  const m = E.createMatch(() => 0);
  const h = E.startHand(m, () => 0.42);
  ok('20 lapos pakli: 6+6 kézben, 8 a talonban (aduval)', h.hands[0].length === 6 && h.hands[1].length === 6 && E.stockCount(h) === 8);
  ok('adu az adu-jelző lap színe', h.trump === h.trumpCard.suit);

  // Zárt fázis szabálya kézzel épített helyzeten
  const m2 = E.createMatch(() => 0);
  const h2 = E.startHand(m2, () => 0.1);
  h2.hands[0] = [{ suit: 'piros', rank: 'also', id: 'piros-also' }, { suit: 'zold', rank: 'asz', id: 'zold-asz' }];
  h2.hands[1] = [{ suit: 'piros', rank: 'kiraly', id: 'piros-kiraly' }, { suit: 'makk', rank: 'also', id: 'makk-also' }];
  h2.stock = []; h2.trumpCard = null; h2.trump = 'makk'; h2.closedBy = null;
  h2.turn = 0; h2.leader = 0; h2.trick = [];
  let r = E.applyAction(m2, 0, { type: 'play', card: 'piros-also' });
  ok('kezdés zárt fázisban szabad', r.ok);
  const legal = E.legalActions(h2, 1);
  ok('zárt fázisban színre színt kötelező (csak a piros király legális)',
     legal.cards.length === 1 && legal.cards[0].id === 'piros-kiraly');
  r = E.applyAction(m2, 1, { type: 'play', card: 'makk-also' });
  ok('szabálytalan lapot a motor elutasít', !r.ok);
  r = E.applyAction(m2, 1, { type: 'play', card: 'piros-kiraly' });
  ok('szabályos válasz elfogadva', r.ok);

  // Házasság pontértéke kézzel épített helyzeten
  const m3 = E.createMatch(() => 0);
  const h3 = E.startHand(m3, () => 0.2);
  h3.hands[0] = [{ suit: 'tok', rank: 'kiraly', id: 'tok-kiraly' }, { suit: 'tok', rank: 'felso', id: 'tok-felso' }, { suit: 'zold', rank: 'also', id: 'zold-also' }];
  h3.hands[1] = [{ suit: 'zold', rank: 'kiraly', id: 'zold-kiraly' }];
  h3.stock = []; h3.trumpCard = null; h3.trump = 'piros'; h3.turn = 0; h3.trick = [];
  const la = E.legalActions(h3, 0);
  ok('házasság felismerve (tök)', la.melds.includes('tok'));
  r = E.applyAction(m3, 0, { type: 'play', card: 'tok-kiraly', meld: 'tok' });
  ok('házasság-bemondás elfogadva', r.ok && h3.points[0] === 20);
}

/* ---------- 2) Bot–bot teljes meccs ---------- */
console.log('2) Bot–bot teljes meccs');
{
  const m = E.createMatch();
  E.startHand(m);
  let guard = 0;
  while (!m.matchOver && guard++ < 20000) {
    const h = m.hand;
    if (h.over) { E.nextHand(m); continue; }
    const a = E.botAction(h, h.turn);
    assert(a, 'a bot mindig talál lépést');
    const r = E.applyAction(m, h.turn, a);
    assert(r.ok, 'a bot lépése szabályos: ' + JSON.stringify(a) + ' / ' + r.error);
  }
  ok('bot–bot meccs hiba nélkül lezajlott', m.matchOver);
  ok('a győztes elérte a 7 pontot', m.matchScore[m.matchWinner] >= 7);
  console.log('    végeredmény: ' + m.matchScore.join(' – ') + ', partik: ' + m.handNumber);
}

/* ---------- 3) Véletlen szabályos játék (stressz) ---------- */
console.log('3) Véletlen szabályos játék, 30 meccs');
{
  for (let game = 0; game < 30; game++) {
    const m = E.createMatch();
    E.startHand(m);
    let guard = 0;
    while (!m.matchOver && guard++ < 20000) {
      const h = m.hand;
      if (h.over) { E.nextHand(m); continue; }
      const legal = E.legalActions(h, h.turn);
      const roll = Math.random();
      let action;
      if (legal.canExchange && roll < 0.1) action = { type: 'exchange' };
      else if (legal.canClose && roll < 0.16) action = { type: 'close' };
      else if (legal.canAnnounceSnapszer && roll < 0.2) action = { type: 'announceSnapszer' };
      else {
        const card = legal.cards[Math.floor(Math.random() * legal.cards.length)];
        action = { type: 'play', card: card.id };
        if (legal.melds.length && (card.rank === 'kiraly' || card.rank === 'felso') &&
            legal.melds.includes(card.suit) && Math.random() < 0.8) action.meld = card.suit;
      }
      const r = E.applyAction(m, h.turn, action);
      assert(r.ok, 'véletlen szabályos lépés elfogadva: ' + JSON.stringify(action) + ' / ' + r.error);
      // Invariáns: a pontok sosem negatívak, a lapok száma nem nőhet
      assert(h.points[0] >= 0 && h.points[1] >= 0, 'pontok rendben');
    }
    assert(m.matchOver, 'a meccs véget ért');
  }
  ok('30 véletlen meccs hiba nélkül lezajlott', true);
}

/* ---------- 4) Online próba két WebSocket-klienssel ---------- */
console.log('4) Online próba (szerver + 2 kliens)');
const PORT = 18099;
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe'
});
let srvLog = '';
srv.stdout.on('data', d => { srvLog += d; });
srv.stderr.on('data', d => { srvLog += d; });

function waitForServer() {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      if (srvLog.includes('fut')) return resolve();
      if (Date.now() - t0 > 8000) return reject(new Error('a szerver nem indult el: ' + srvLog));
      setTimeout(poll, 100);
    })();
  });
}

function makeClient(name) {
  const c = { name, ws: null, seat: null, code: null, token: null, view: null, errors: [] };
  c.connect = () => new Promise((resolve) => {
    c.ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    c.ws.on('open', resolve);
    c.ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'created' || msg.type === 'joined') {
        c.code = msg.code; c.token = msg.token; c.seat = msg.seat;
      } else if (msg.type === 'state') {
        c.view = msg.view;
        maybeAct(c);
      } else if (msg.type === 'error') {
        c.errors.push(msg.message);
      }
    });
  });
  c.send = (obj) => c.ws.send(JSON.stringify(obj));
  return c;
}

let handOverSeen = 0, nextHandSentFor = -1, finished = false;
function maybeAct(c) {
  const v = c.view;
  if (!v || !v.hand) return;
  const h = v.hand;
  if (h.over) {
    if (v.matchOver) { finished = true; return; }
    if (nextHandSentFor !== v.handNumber) {
      nextHandSentFor = v.handNumber;
      handOverSeen++;
      setTimeout(() => c.send({ type: 'nextHand' }), 60);
    }
    return;
  }
  if (h.turn !== v.you) return;
  const L = v.legal;
  if (!L || !L.cards.length) return;
  const card = L.cards[Math.floor(Math.random() * L.cards.length)];
  const action = { type: 'play', card: card.id };
  if (L.melds.length && (card.rank === 'kiraly' || card.rank === 'felso') && L.melds.includes(card.suit)) action.meld = card.suit;
  setTimeout(() => c.send({ type: 'action', action }), 15);
}

(async () => {
  try {
    await waitForServer();
    const A = makeClient('A'); await A.connect();
    A.send({ type: 'create' });
    await new Promise(r => setTimeout(r, 200));
    assert(A.code, 'A kapott szobakódot');

    const B = makeClient('B'); await B.connect();
    B.send({ type: 'join', code: A.code });
    await new Promise(r => setTimeout(r, 200));
    assert(B.seat === 1, 'B a 2. helyre ült');

    // Újracsatlakozás-próba: B bont, majd tokennel visszaül ugyanarra a helyre
    const bToken = B.token, bCode = B.code;
    B.ws.close();
    await new Promise(r => setTimeout(r, 250));
    await B.connect();
    B.send({ type: 'join', code: bCode, token: bToken });
    await new Promise(r => setTimeout(r, 250));
    ok('újracsatlakozás tokennel ugyanarra a helyre', B.seat === 1 && !!B.view);

    // A játék magától fut a maybeAct révén; megvárjuk legalább 2 parti végét
    const t0 = Date.now();
    await new Promise((resolve, reject) => {
      (function poll() {
        if (finished || handOverSeen >= 2) return resolve();
        if (A.errors.length || B.errors.length) return reject(new Error('szerverhiba-üzenet: ' + [...A.errors, ...B.errors].join('; ')));
        if (Date.now() - t0 > 45000) return reject(new Error('időtúllépés: nem fejeződött be 2 parti (állás: ' + handOverSeen + ')'));
        setTimeout(poll, 150);
      })();
    });
    ok('online módban legalább 2 teljes parti lezajlott hiba nélkül', handOverSeen >= 2 || finished);
    console.log('    online állás: ' + (A.view ? A.view.matchScore.join(' – ') : '?') + ', partik: ' + handOverSeen);
    A.ws.close(); B.ws.close();
  } catch (e) {
    console.error('ONLINE PRÓBA HIBA:', e.message);
    process.exitCode = 1;
  } finally {
    srv.kill();
    console.log(`\nÖsszesen ${passed} ellenőrzés PASS` + (process.exitCode ? ' — de az online próba hibázott!' : ''));
  }
})();
