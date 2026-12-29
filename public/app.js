/* OZ-s Snapszer — böngészős kliens.
   Két mód: online (WebSocket, szerver a mérvadó) és gép elleni (helyi motor).
   Nincs regisztráció, nincs telepítés: a szobakód + egy böngészőben őrzött
   játékos-token azonosít (utóbbi csak az újracsatlakozáshoz kell). */
'use strict';
const E = window.SnapszerEngine;
const $ = (id) => document.getElementById(id);

/* ================= Kártya-rajzolás (SVG) ================= */

const SUIT_FILL = { piros: '#c0272d', tok: '#e07b1f', makk: '#8a5a24', zold: '#2e7d32' };
function suitGlyph(suit, x, y, s) {
  const g = {
    piros: '<path d="M50 86C24 62 12 48 12 32 12 19 22 10 34 10c7 0 13 3 16 9 3-6 9-9 16-9 12 0 22 9 22 22 0 16-12 30-38 54z"/>',
    tok: '<path d="M48 30c2-8 8-13 15-15-1 6-4 11-8 14z" fill="#5d7a2a"/><ellipse cx="50" cy="60" rx="31" ry="27"/><path d="M35 38c-4 14-4 30 0 44M65 38c4 14 4 30 0 44" stroke="rgba(0,0,0,.18)" stroke-width="4" fill="none"/>',
    makk: '<path d="M50 6l4 10h-8z" fill="#6d4520"/><path d="M20 40a30 17 0 0 1 60 0z" fill="#6d4520"/><path d="M27 42c0 22 10 38 23 45 13-7 23-23 23-45z" fill="#b5772e"/>',
    zold: '<path d="M50 4c24 16 34 38 28 60C72 86 54 96 38 90 20 83 12 62 20 38 27 18 36 10 50 4z"/><path d="M50 14C44 36 40 58 38 84" stroke="rgba(255,255,255,.35)" stroke-width="4" fill="none"/>'
  }[suit];
  return `<g transform="translate(${x} ${y}) scale(${s})" fill="${SUIT_FILL[suit]}">${g}</g>`;
}
function figureMark(card) {
  if (card.rank === 'kiraly')
    return '<path d="M28 34l8 10 14-16 14 16 8-10-4 20H32z" fill="#d8b45a" stroke="#8a6d1f" stroke-width="2"/>';
  if (card.rank === 'felso')
    return '<path d="M34 36l7 7 9-11 9 11 7-7-3 14H37z" fill="#c9ccd4" stroke="#7d818c" stroke-width="2"/>';
  if (card.rank === 'also')
    return '<path d="M32 40h36l-6-12H38z" fill="#7a4a21"/>';
  return '';
}
function cardSVG(card) {
  const R = E.RANK[card.rank];
  const col = SUIT_FILL[card.suit];
  return `<svg viewBox="0 0 100 144" role="img" aria-label="${E.SUIT_NAMES[card.suit]} ${R.name}">
    <rect x="2" y="2" width="96" height="140" rx="9" fill="#f7f2e3" stroke="#b9b09a" stroke-width="2"/>
    <text x="9" y="24" font-size="21" font-weight="700" fill="${col}">${R.short}</text>
    ${suitGlyph(card.suit, 5, 26, 0.24)}
    ${figureMark(card)}
    ${suitGlyph(card.suit, 22, 40, 0.56)}
    <text x="50" y="128" font-size="14.5" font-weight="600" text-anchor="middle" fill="#33302a">${R.name}</text>
    <text x="91" y="24" font-size="21" font-weight="700" fill="${col}" transform="rotate(180 91 70)" text-anchor="end">${R.short}</text>
  </svg>`;
}
function backSVG(small) {
  return `<svg viewBox="0 0 100 144" role="img" aria-label="Lap hátoldala">
    <rect x="2" y="2" width="96" height="140" rx="9" fill="#7d1f24" stroke="#e8dcc0" stroke-width="3"/>
    <defs><pattern id="p${small ? 's' : ''}" width="16" height="16" patternUnits="userSpaceOnUse">
      <path d="M8 2l6 6-6 6-6-6z" fill="none" stroke="#d8b45a" stroke-width="1.6"/></pattern></defs>
    <rect x="9" y="9" width="82" height="126" rx="6" fill="url(#p${small ? 's' : ''})"/>
    <text x="50" y="82" font-size="26" font-weight="700" text-anchor="middle" fill="#f3e5bb">66</text>
  </svg>`;
}
/* A lapok elsődlegesen a generált, klasszikus magyar kártya-képekkel
   (public/cards/<szín>-<rang>.png) jelennek meg; ha egy kép nem töltődik be,
   a fenti SVG-rajz szolgál tartaléknak. */
function cardEl(card, cls) {
  const d = document.createElement('div');
  d.className = 'card ' + (cls || '');
  const img = document.createElement('img');
  img.src = (window.CARDS_DATA && window.CARDS_DATA[card.id]) || ('cards/' + card.id + '.png');
  img.alt = E.SUIT_NAMES[card.suit] + ' ' + E.RANK[card.rank].name;
  img.draggable = false;
  img.addEventListener('error', () => { d.innerHTML = cardSVG(card); });
  d.appendChild(img);
  return d;
}
function backEl() {
  const d = document.createElement('div');
  d.className = 'card back';
  const img = document.createElement('img');
  img.src = (window.CARDS_DATA && window.CARDS_DATA.hatlap) || 'cards/hatlap.png';
  img.alt = 'Lap hátoldala';
  img.draggable = false;
  img.addEventListener('error', () => { d.innerHTML = backSVG(true); });
  d.appendChild(img);
  return d;
}

/* ================= Állapot ================= */

let mode = null;             // 'online' | 'bot'
let ws = null;
let session = null;          // {code, token, seat}
let view = null;             // Engine.viewFor(...) nézet
let oppConnected = true;
let armedMeld = null;
let botMatch = null;
let botBusy = false;
let botLevel = 'halado';     // 'kezdo' | 'halado' | 'profi' — a gép nehézségi szintje
const BOT_LEVEL_NAMES = { kezdo: 'Kezdő', halado: 'Haladó', profi: 'Profi' };
let reconnectTimer = null;   // ütemezett újracsatlakozási próba időzítője
let reconnectAttempts = 0;   // egymás utáni sikertelen újracsatlakozási próbák
let joinPending = false;     // elküldtünk egy join üzenetet, még nem jött rá válasz
let pendingJoinCode = null;  // melyik szobába szól a függő join
let leavingGame = false;     // a játékos szándékosan lép ki — ilyenkor nem csatlakozunk újra

let yourDisplayName = '';    // saját megjelenítési név (szerver visszaigazolja)
let oppDisplayName = '';     // ellenfél megjelenítési neve
function myName() { const el = $('player-name'); return el ? el.value.trim().slice(0, 20) : ''; }
try { $('player-name').value = localStorage.getItem('snapszer-name') || ''; } catch {}
$('player-name').addEventListener('input', () => { try { localStorage.setItem('snapszer-name', myName()); } catch {} });

const saved = (() => { try { return JSON.parse(localStorage.getItem('snapszer-session')); } catch { return null; } })();
if (saved && saved.code && saved.token) {
  $('reconnect-note').classList.remove('hidden');
  $('btn-resume').classList.remove('hidden');
  $('resume-code').textContent = saved.code;
}

function showScreen(name) {
  $('screen-home').classList.toggle('hidden', name !== 'home');
  $('screen-game').classList.toggle('hidden', name !== 'game');
}
function setStatus(t) { const s = $('status'); if (s) s.textContent = t || ''; }
/* Kapcsolati állapot: az asztal státuszsorába ÉS a várakozó nézetbe is kiírjuk,
   mert a hiba tipikusan akkor történik, amikor a várakozó nézet látszik
   (a játékos épp üzenetküldőben küldi a meghívólinket). */
function connStatus(t) {
  setStatus(t);
  const w = $('wait-status'); if (w) w.textContent = t || '';
}

/* ================= Megjelenítés ================= */

function render() {
  if (!view) return;
  const h = view.hand;
  $('score-you').textContent = view.matchScore[view.you];
  $('score-opp').textContent = view.matchScore[1 - view.you];
  if (!h) return;
  $('table').classList.remove('hidden');

  // Ellenfél lapjai (hátlap)
  const oc = $('opp-cards'); oc.innerHTML = '';
  for (let i = 0; i < h.oppCardCount; i++) oc.appendChild(backEl());
  $('opp-info').textContent =
    `${h.oppPoints} pont · ${h.oppTricks} ütés` + (h.oppMelds.length ? ` · házasság: ${h.oppMelds.map(s => E.SUIT_NAMES[s]).join(', ')}` : '');
  $('my-info').textContent = h.yourMelds.length ? `· házasságod: ${h.yourMelds.map(s => E.SUIT_NAMES[s]).join(', ')}` : '';

  // Talon és adu
  const t = $('talon'); t.innerHTML = '';
  if (h.trumpCard) t.appendChild(cardEl(h.trumpCard));
  else if (h.stockCount > 0) t.appendChild(backEl());
  $('talon-label').innerHTML =
    `Adu: <strong>${E.SUIT_NAMES[h.trump]}</strong><br>` +
    (h.closedBy !== null ? 'Talon lezárva' : h.stockCount > 0 ? `Talon: ${h.stockCount} lap` : 'Talon elfogyott');

  // Ütés
  const tr = $('trick'); tr.innerHTML = '';
  if (h.trick.length) {
    h.trick.forEach(p => tr.appendChild(cardEl(p.card)));
  } else if (h.lastTrick) {
    h.lastTrick.cards.forEach(c => tr.appendChild(cardEl(c)));
    const n = document.createElement('div');
    n.className = 'trick-note';
    n.textContent = h.lastTrick.winner === view.you ? '← Az ütést te vitted' : 'Az ütést az ellenfél vitte →';
    tr.appendChild(n);
  }

  const yn = yourDisplayName || myName() || 'Te';
  $('you-name').textContent = yn;
  $('pts-you-name').textContent = yn;
  const on = oppDisplayName || 'Ellenfél';
  $('pts-opp-name').textContent = on;
  if (mode === 'online') { $('opp-name').textContent = on; $('opp-label').textContent = on; }

  $('pts-you').textContent = h.yourPoints;
  $('pts-opp').textContent = h.oppPoints;
  $('tricks-line').textContent = `Ütések: ${h.yourTricks} – ${h.oppTricks} · ${view.handNumber}. parti`;

  // Saját lapok
  const mc = $('my-cards'); mc.innerHTML = '';
  const legalIds = new Set((view.legal ? view.legal.cards : []).map(c => c.id));
  const myTurn = !h.over && h.turn === view.you;
  h.yourCards.forEach(c => {
    const el = cardEl(c, myTurn && legalIds.has(c.id) ? 'legal' : '');
    el.addEventListener('click', () => onCardTap(c));
    mc.appendChild(el);
  });

  // Állapot-sor
  if (mode === 'online' && !oppConnected) setStatus('Az ellenfél kapcsolata megszakadt — újracsatlakozásra várunk. A szoba és az állás megmarad.');
  else if (h.over) setStatus('');
  else setStatus(myTurn ? 'Te következel!' : (mode === 'bot' ? 'A gép lép…' : 'Az ellenfél lép…'));

  renderActions();
  renderBanner();

  const log = $('log'); log.innerHTML = '';
  h.log.forEach(line => { const li = document.createElement('li'); li.textContent = line; log.appendChild(li); });

  renderTricks(h);
}

/* „Ütések" nézet a napló fölött: az elvitt lap-párok játékosonként, hogy
   visszanézhető legyen, ki mit vitt — és mi lehet még kint. */
function trickRow(t) {
  const row = document.createElement('div');
  row.className = 'trick-row';
  t.cards.forEach(c => row.appendChild(cardEl(c, 'mini')));
  const p = document.createElement('span');
  p.className = 'trick-pts';
  p.textContent = t.points + ' pont';
  row.appendChild(p);
  return row;
}
function renderTricks(h) {
  const box = $('tricks-list'); if (!box) return;
  box.innerHTML = '';
  const section = (title, list) => {
    const head = document.createElement('div');
    head.className = 'tricks-head';
    head.textContent = `${title} (${list.length})`;
    box.appendChild(head);
    if (!list.length) {
      const n = document.createElement('div');
      n.className = 'tricks-none';
      n.textContent = 'Még nincs elvitt ütés.';
      box.appendChild(n);
    }
    list.forEach(t => box.appendChild(trickRow(t)));
  };
  section((yourDisplayName || myName() || 'Te') + ' vitte', h.yourWonTricks || []);
  section((oppDisplayName || 'Ellenfél') + ' vitte', h.oppWonTricks || []);
}

function renderActions() {
  const box = $('actions'); box.innerHTML = '';
  const h = view.hand; if (!h || h.over) return;
  const L = view.legal; if (!L) return;
  const myTurn = h.turn === view.you;
  if (!myTurn) { armedMeld = null; return; }

  L.melds.forEach(suit => {
    const b = document.createElement('button');
    b.className = 'btn small' + (armedMeld === suit ? ' armed' : '');
    b.textContent = `💍 Házasság: ${E.SUIT_NAMES[suit]} (${suit === h.trump ? 40 : 20})`;
    b.addEventListener('click', () => { armedMeld = armedMeld === suit ? null : suit; renderActions(); });
    box.appendChild(b);
  });
  if (L.canExchange) {
    const b = document.createElement('button');
    b.className = 'btn small'; b.textContent = '🔄 Adu-alsó csere';
    b.addEventListener('click', () => doAction({ type: 'exchange' }));
    box.appendChild(b);
  }
  if (L.canClose) {
    const b = document.createElement('button');
    b.className = 'btn small'; b.textContent = '🔒 Talon lezárása';
    b.addEventListener('click', () => { if (confirm('Lezárod a talont? Innentől nincs húzás, és színre szín + felülütési kényszer lesz.')) doAction({ type: 'close' }); });
    box.appendChild(b);
  }
  if (L.canAnnounceSnapszer) {
    const b = document.createElement('button');
    b.className = 'btn small'; b.textContent = '⚡ Snapszer bemondása';
    b.addEventListener('click', () => { if (confirm('Snapszert mondasz? Vállalod: 66 pont úgy, hogy az ellenfél egyetlen ütést sem visz. Siker: 3 pont neked, bukás: 3 pont az ellenfélnek.')) doAction({ type: 'announceSnapszer' }); });
    box.appendChild(b);
  }
}

function renderBanner() {
  const bn = $('banner'); const h = view.hand;
  if (!h || !h.over) { bn.classList.add('hidden'); bn.innerHTML = ''; return; }
  const r = h.result;
  const youWon = r.winner === view.you;
  let html = `<strong>${youWon ? '🎉 Tiéd a parti!' : 'Az ellenfélé a parti.'}</strong><br>${r.note}<br>` +
    `Végeredmény: ${r.points[view.you]} – ${r.points[1 - view.you]} pont · győzelmi pont: ${r.gamePoints}`;
  if (view.matchOver) {
    html += `<br><strong>${view.matchWinner === view.you ? '🏆 A MECCSET TE NYERTED!' : 'A meccset az ellenfél nyerte.'}</strong>` +
      `<br><button class="btn primary" id="btn-newmatch">Új meccs</button>`;
  } else {
    html += `<br><button class="btn primary" id="btn-nexthand">Következő parti</button>`;
  }
  bn.innerHTML = html;
  bn.classList.remove('hidden');
  const nh = $('btn-nexthand'); if (nh) nh.addEventListener('click', doNextHand);
  const nm = $('btn-newmatch'); if (nm) nm.addEventListener('click', doNewMatch);
}

/* ================= Lépések ================= */

function onCardTap(card) {
  const h = view && view.hand; if (!h || h.over || h.turn !== view.you) return;
  const legal = (view.legal.cards || []).some(c => c.id === card.id);
  if (!legal) return;
  const action = { type: 'play', card: card.id };
  if (armedMeld && card.suit === armedMeld && (card.rank === 'kiraly' || card.rank === 'felso')) action.meld = armedMeld;
  armedMeld = null;
  doAction(action);
}

function doAction(action) {
  if (mode === 'online') {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'action', action }));
  } else if (mode === 'bot') {
    const r = E.applyAction(botMatch, 0, action);
    if (!r.ok) { setStatus(r.error); return; }
    view = E.viewFor(botMatch, 0);
    render();
    scheduleBot();
  }
}
function doNextHand() {
  if (mode === 'online') ws.send(JSON.stringify({ type: 'nextHand' }));
  else { const r = E.nextHand(botMatch); if (r.ok) { view = E.viewFor(botMatch, 0); render(); scheduleBot(); } }
}
function doNewMatch() {
  if (mode === 'online') ws.send(JSON.stringify({ type: 'newMatch' }));
  else { botMatch = E.createMatch(); E.startHand(botMatch); view = E.viewFor(botMatch, 0); render(); scheduleBot(); }
}

/* ================= Bot ================= */

function scheduleBot() {
  if (mode !== 'bot' || botBusy) return;
  const h = botMatch.hand;
  if (!h || h.over || h.turn !== 1) return;
  botBusy = true;
  setTimeout(function step() {
    const cur = botMatch.hand;
    if (!cur || cur.over || cur.turn !== 1) { botBusy = false; view = E.viewFor(botMatch, 0); render(); return; }
    const a = E.botAction(cur, 1, null, botLevel);
    if (!a) { botBusy = false; return; }
    E.applyAction(botMatch, 1, a);
    view = E.viewFor(botMatch, 0);
    render();
    if (a.type === 'play') {
      const after = botMatch.hand;
      if (after && !after.over && after.turn === 1) { setTimeout(step, 650); return; } // a bot vitte az ütést — ő kezd újra
      botBusy = false; return;
    }
    setTimeout(step, 500); // csere/lezárás után a bot még kijátszik egy lapot
  }, 750);
}

/* ================= Online ================= */

const RECONNECT_DELAYS = [2000, 4000, 8000, 15000, 30000]; // növekvő késleltetés (ms)
const RECONNECT_MAX = 20; // ennyi sikertelen próba után áll le az automatikus újracsatlakozás

function connect(onOpen) {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  ws = new WebSocket(proto + location.host);
  ws.addEventListener('open', onOpen);
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'created' || msg.type === 'joined') {
      joinPending = false;
      stopReconnect();
      session = { code: msg.code, token: msg.token, seat: msg.seat };
      localStorage.setItem('snapszer-session', JSON.stringify(session));
      enterOnlineGame();
    } else if (msg.type === 'state') {
      joinPending = false;
      reconnectAttempts = 0;
      view = msg.view;
      yourDisplayName = msg.yourName || '';
      oppDisplayName = msg.oppName || '';
      oppConnected = msg.oppConnected;
      if (msg.started) { $('wait-box').classList.add('hidden'); $('table').classList.remove('hidden'); }
      render();
    } else if (msg.type === 'error') {
      // Ha a SAJÁT szobánkba próbáltunk visszacsatlakozni, és a szerver szerint
      // ilyen szoba már nincs, akkor a szoba végleg megszűnt — nincs mit várni.
      const roomGone = joinPending && session && pendingJoinCode === session.code &&
        msg.message.indexOf('Nincs ilyen szoba') !== -1;
      joinPending = false;
      if (roomGone) { onRoomGone(); return; }
      $('home-status').textContent = msg.message;
      setStatus(msg.message);
    }
  });
  ws.addEventListener('close', () => {
    if (mode !== 'online' || leavingGame) return;
    if (session) scheduleReconnect();
    else setStatus('A kapcsolat megszakadt. Próbáld újra!');
  });
}

/* Automatikus újracsatlakozás: a telefon a háttérbe tett fül kapcsolatát
   leállíthatja (pl. amíg a játékos üzenetküldőben elküldi a meghívólinket).
   Ilyenkor a mentett ülés (kód + token) alapján magunktól visszacsatlakozunk,
   a szerver ugyanarra a helyre ültet vissza, és az állás folytatódik. */
function stopReconnect() {
  reconnectAttempts = 0;
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
}
function scheduleReconnect() {
  if (reconnectTimer || mode !== 'online' || leavingGame || !session) return;
  if (reconnectAttempts >= RECONNECT_MAX) {
    connStatus('Nem sikerült újracsatlakozni. A helyed a szobában megmarad — ha visszatérsz az oldalra, újra próbáljuk, a kezdőképernyőn pedig a Folytatás gombbal is visszajöhetsz.');
    return;
  }
  const delay = RECONNECT_DELAYS[Math.min(reconnectAttempts, RECONNECT_DELAYS.length - 1)];
  reconnectAttempts++;
  connStatus('A kapcsolat megszakadt — automatikusan újracsatlakozunk… A helyed és az állás megmarad.');
  reconnectTimer = setTimeout(() => { reconnectTimer = null; tryReconnect(); }, delay);
}
function tryReconnect() {
  if (mode !== 'online' || leavingGame || !session) return;
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return; // már kapcsolódik vagy él
  joinPending = true;
  pendingJoinCode = session.code;
  connect(() => ws.send(JSON.stringify({ type: 'join', code: session.code, token: session.token, name: myName() })));
}
/* A szoba végleg megszűnt (a szerver már nem ismeri): a mentett ülést töröljük,
   és érthetően szólunk a játékosnak. */
function onRoomGone() {
  stopReconnect();
  localStorage.removeItem('snapszer-session');
  session = null;
  view = null;
  mode = null;
  showScreen('home');
  $('room-badge').classList.add('hidden');
  $('btn-resume').classList.add('hidden');
  $('reconnect-note').classList.add('hidden');
  $('home-status').textContent = 'A szoba, amelybe vissza szerettél volna csatlakozni, már megszűnt (túl régóta állt üresen, vagy a szerver újraindult). Hozz létre új szobát!';
}
/* Visszatérés a fülre: ha a kapcsolat közben elhalt, azonnal újracsatlakozunk,
   nem várjuk ki a háttralévő késleltetést. */
function retryOnReturn() {
  if (mode !== 'online' || leavingGame || !session) return;
  if (ws && ws.readyState <= 1) return; // él vagy épp kapcsolódik
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  reconnectAttempts = 0;
  connStatus('Újracsatlakozás…');
  tryReconnect();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') retryOnReturn();
});
window.addEventListener('online', retryOnReturn);

function enterOnlineGame() {
  showScreen('game');
  $('room-badge').classList.remove('hidden');
  $('room-code').textContent = session.code;
  if (session.seat === 0 && !view) {
    $('wait-box').classList.remove('hidden');
    $('wait-code').textContent = session.code;
    $('share-link').value = location.origin + location.pathname + '?room=' + session.code;
  }
}

$('btn-online').addEventListener('click', () => {
  $('bot-box').classList.add('hidden');
  $('online-box').classList.toggle('hidden');
});
$('btn-create').addEventListener('click', () => { mode = 'online'; connect(() => ws.send(JSON.stringify({ type: 'create', name: myName() }))); });
$('btn-join').addEventListener('click', () => {
  const code = $('join-code').value.trim().toUpperCase();
  if (code.length !== 4) { $('home-status').textContent = 'A szobakód 4 karakter.'; return; }
  mode = 'online';
  leavingGame = false;
  const token = saved && saved.code === code ? saved.token : null;
  joinPending = true;
  pendingJoinCode = code;
  connect(() => ws.send(JSON.stringify({ type: 'join', code, token, name: myName() })));
});
$('btn-resume').addEventListener('click', () => {
  if (!saved || !saved.code || !saved.token) return;
  mode = 'online';
  leavingGame = false;
  session = { code: saved.code, token: saved.token, seat: saved.seat };
  reconnectAttempts = 0;
  joinPending = true;
  pendingJoinCode = session.code;
  $('home-status').textContent = '';
  connStatus('Visszacsatlakozás a szobádba…');
  connect(() => ws.send(JSON.stringify({ type: 'join', code: session.code, token: session.token, name: myName() })));
});
$('btn-copy').addEventListener('click', () => {
  const inp = $('share-link'); inp.select();
  if (navigator.clipboard) navigator.clipboard.writeText(inp.value);
  else document.execCommand('copy');
  $('btn-copy').textContent = 'Másolva ✓';
  setTimeout(() => $('btn-copy').textContent = 'Másolás', 1500);
});
$('btn-bot').addEventListener('click', () => {
  $('online-box').classList.add('hidden');
  $('bot-box').classList.toggle('hidden');
});
$('btn-bot-cancel').addEventListener('click', () => $('bot-box').classList.add('hidden'));
document.querySelectorAll('#bot-box [data-level]').forEach(btn => {
  btn.addEventListener('click', () => startBot(btn.dataset.level));
});
function startBot(level) {
  botLevel = BOT_LEVEL_NAMES[level] ? level : 'halado';
  mode = 'bot';
  yourDisplayName = myName();
  oppDisplayName = `Gép · ${BOT_LEVEL_NAMES[botLevel]}`;
  botMatch = E.createMatch();
  E.startHand(botMatch);
  view = E.viewFor(botMatch, 0);
  showScreen('game');
  $('room-badge').classList.add('hidden');
  $('wait-box').classList.add('hidden');
  $('opp-name').textContent = `Gép · ${BOT_LEVEL_NAMES[botLevel]}`;
  $('opp-label').textContent = `Gép · ${BOT_LEVEL_NAMES[botLevel]}`;
  render();
  scheduleBot();
}
$('btn-leave').addEventListener('click', () => {
  leavingGame = true; // szándékos kilépés: ne induljon újracsatlakozás
  stopReconnect();
  if (ws) { try { ws.close(); } catch {} ws = null; }
  location.href = location.pathname; // tiszta újratöltés a kezdőképernyőre (a token megmarad)
});

// Meghívólink: ?room=KÓD — a kódot előre kitöltjük, egy koppintás a csatlakozás.
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) {
  $('online-box').classList.remove('hidden');
  $('join-code').value = urlRoom.toUpperCase();
  $('home-status').textContent = 'Meghívót kaptál! Koppints a „Csatlakozás" gombra, és már játszhattok is.';
}
