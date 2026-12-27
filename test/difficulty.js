/* Snapszer — nehézségi szintek próbája.
   1) Elakadás-mentesség: minden szinttel végigmennek a meccsek a böngészős
      kliens bot-hurkának mintájával (emberi lépés után a bot addig lép,
      amíg nem ő következik — akkor is, ha ő vitte az ütést és újra kezd).
   2) Erősorrend-mérés: szintpáronként 240 meccs, felváltott ülésekkel.
      A magasabb szintnek egyértelműen többet kell nyernie.
   Futtatás: node test/difficulty.js */
'use strict';
const assert = require('assert');
const E = require('../game/engine');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('  ✓ ' + name);
}

// Determinisztikus RNG a reprodukálható méréshez.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function botStep(m, rng, levels) {
  const h = m.hand;
  const a = E.botAction(h, h.turn, rng, levels[h.turn]);
  assert(a, 'a bot mindig talál lépést (szint: ' + levels[h.turn] + ')');
  const r = E.applyAction(m, h.turn, a);
  assert(r.ok, 'a bot lépése szabályos: ' + JSON.stringify(a) + ' / ' + r.error);
}

/* ---------- 1) Kliens bot-hurok szimuláció, szintenként ---------- */
console.log('1) Bot-hurok elakadás-mentesség (ember: Haladó, gép: vizsgált szint)');
for (const level of ['kezdo', 'halado', 'profi']) {
  for (let s = 0; s < 30; s++) {
    const rng = mulberry32(9000 + s * 131);
    const levels = ['halado', level]; // 0. ülés: „ember", 1. ülés: gép
    const m = E.createMatch(rng);
    E.startHand(m, rng);
    let guard = 0;
    while (!m.matchOver) {
      assert(++guard < 100000, 'a meccs nem akadhat el');
      const h = m.hand;
      if (h.over) { E.nextHand(m, rng); continue; }
      if (h.turn === 0) {
        botStep(m, rng, levels); // emberi lépés
      } else {
        // A kliens scheduleBot hurka: a bot addig lép, amíg nem ő jön,
        // vagy a parti véget nem ér. Ha ő vitte az ütést, újra ő kezd.
        let botGuard = 0;
        while (!m.hand.over && m.hand.turn === 1) {
          assert(++botGuard < 200, 'a bot hurka nem pöröghet végtelenül');
          botStep(m, rng, levels);
        }
      }
    }
  }
  ok('30 meccs elakadás nélkül, gép-szint: ' + level, true);
}

/* ---------- 2) Erősorrend-mérés ---------- */
console.log('2) Erősorrend (240 meccs páronként, felváltott ülésekkel)');

function playMatch(levels, seed) {
  const rng = mulberry32(seed);
  const m = E.createMatch(rng);
  E.startHand(m, rng);
  let guard = 0;
  while (!m.matchOver) {
    assert(++guard < 100000, 'a meccs nem akadhat el');
    const h = m.hand;
    if (h.over) { E.nextHand(m, rng); continue; }
    botStep(m, rng, levels);
  }
  return m.matchWinner;
}

function pairing(lvlA, lvlB, matches, seedBase) {
  let winA = 0;
  for (let i = 0; i < matches; i++) {
    if (i % 2 === 0) { if (playMatch([lvlA, lvlB], seedBase + i) === 0) winA++; }
    else { if (playMatch([lvlB, lvlA], seedBase + i) === 1) winA++; }
  }
  return winA / matches;
}

const N = 240;
const pVsK = pairing('profi', 'kezdo', N, 100000);
const pVsH = pairing('profi', 'halado', N, 200000);
const hVsK = pairing('halado', 'kezdo', N, 300000);
console.log('    Profi  vs Kezdő : a Profi  nyer az esetek ' + (pVsK * 100).toFixed(1) + '%-ában');
console.log('    Profi  vs Haladó: a Profi  nyer az esetek ' + (pVsH * 100).toFixed(1) + '%-ában');
console.log('    Haladó vs Kezdő : a Haladó nyer az esetek ' + (hVsK * 100).toFixed(1) + '%-ában');
ok('Profi egyértelműen veri a Kezdőt (>60%)', pVsK > 0.60);
ok('Profi egyértelműen veri a Haladót (>55%)', pVsH > 0.55);
ok('Haladó egyértelműen veri a Kezdőt (>55%)', hVsK > 0.55);

console.log('\nÖsszesen ' + passed + ' ellenőrzés PASS.');
