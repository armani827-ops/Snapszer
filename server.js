/* OZ-s Snapszer — szerver.
   Egyetlen Node-folyamat: statikus fájlok (public/) + WebSocket játék.
   Szabályérvényesítés szerveroldalon (a játékmotor a mérvadó), szobakódos
   csatlakozás, regisztráció nélkül. Újracsatlakozás játékos-tokennel.
   Indítás: npm install && npm start  (PORT környezeti változó, alap: 8080) */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Engine = require('./game/engine');
const ICON_FILES = require('./icons-data'); // base64-be ágyazott PNG ikonok (iOS-telepítéshez)

const PORT = process.env.PORT || 8080;
const PUBLIC = path.join(__dirname, 'public');
const ROOM_TTL_MS = 15 * 60 * 1000; // üres/kilépett szoba ennyi ideig él

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  if (urlPath === '/engine.js') { // a böngészős bot-mód a motor fájlját tölti be
    return sendFile(res, path.join(__dirname, 'game', 'engine.js'));
  }
  const iconName = urlPath.slice(1);
  if (Object.prototype.hasOwnProperty.call(ICON_FILES, iconName)) {
    // PNG ikonok az icons-data.js-ből (az iOS csak PNG ikont fogad el)
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
    return res.end(Buffer.from(ICON_FILES[iconName], 'base64'));
  }
  const file = path.join(PUBLIC, urlPath);
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  sendFile(res, file);
});
function sendFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Nincs ilyen fájl'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

/* ---------------- Szobák ---------------- */

const rooms = new Map(); // code -> room
function newCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
function newToken() { return crypto.randomBytes(12).toString('hex'); }

function makeRoom() {
  const code = newCode();
  const room = {
    code, match: null, started: false,
    seats: [null, null], // {token, ws}
    lastActive: Date.now(),
    handInProgress: false
  };
  rooms.set(code, room);
  return room;
}
function seatOf(room, token) {
  return room.seats.findIndex(s => s && s.token === token);
}
/* Játékosnév: a klienstől érkező, megtisztított megjelenítési név (max. 20
   karakter, vezérlőkarakterek nélkül). Nem azonosító — csak kijelzésre megy. */
function cleanName(n) {
  if (typeof n !== 'string') return '';
  return n.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20);
}
function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcastState(room) {
  room.seats.forEach((seat, i) => {
    if (seat && seat.ws) {
      send(seat.ws, {
        type: 'state',
        view: room.match ? Engine.viewFor(room.match, i) : null,
        started: room.started,
        yourName: seat.name || '',
        oppName: (room.seats[1 - i] && room.seats[1 - i].name) || '',
        oppConnected: !!(room.seats[1 - i] && room.seats[1 - i].ws)
      });
    }
  });
}
function startMatch(room) {
  room.match = Engine.createMatch();
  Engine.startHand(room.match);
  room.started = true;
  broadcastState(room);
}
setInterval(() => { // elhagyott szobák takarítása
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.lastActive > ROOM_TTL_MS && room.seats.every(s => !s || !s.ws)) rooms.delete(code);
  }
}, 60 * 1000);

/* ---------------- WebSocket ---------------- */

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  let room = null, seat = -1;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.type === 'create') {
      room = makeRoom();
      seat = 0;
      const token = newToken();
      room.seats[0] = { token, ws, name: cleanName(msg.name) };
      room.lastActive = Date.now();
      return send(ws, { type: 'created', code: room.code, token, seat: 0 });
    }

    if (msg.type === 'join') {
      const r = rooms.get(String(msg.code || '').toUpperCase());
      if (!r) return send(ws, { type: 'error', message: 'Nincs ilyen szoba. Ellenőrizd a kódot!' });
      // Újracsatlakozás tokennel
      if (msg.token) {
        const s = seatOf(r, msg.token);
        if (s !== -1) {
          room = r; seat = s;
          room.seats[s].ws = ws;
          const nm = cleanName(msg.name);
          if (nm) room.seats[s].name = nm;
          room.lastActive = Date.now();
          send(ws, { type: 'joined', code: room.code, token: msg.token, seat: s });
          return broadcastState(room);
        }
      }
      const free = r.seats.findIndex(s => s === null);
      if (free === -1) return send(ws, { type: 'error', message: 'A szoba már tele van.' });
      room = r; seat = free;
      const token = newToken();
      room.seats[free] = { token, ws, name: cleanName(msg.name) };
      room.lastActive = Date.now();
      send(ws, { type: 'joined', code: room.code, token, seat: free });
      if (room.seats.every(s => s)) {
        if (!room.started) startMatch(room); else broadcastState(room);
      }
      return;
    }

    if (!room) return send(ws, { type: 'error', message: 'Előbb hozz létre szobát vagy csatlakozz!' });
    room.lastActive = Date.now();

    if (msg.type === 'action') {
      if (!room.started || !room.match) return;
      const result = Engine.applyAction(room.match, seat, msg.action);
      if (!result.ok) return send(ws, { type: 'error', message: result.error });
      return broadcastState(room);
    }
    if (msg.type === 'nextHand') {
      const r = Engine.nextHand(room.match);
      if (!r.ok) return send(ws, { type: 'error', message: r.error });
      return broadcastState(room);
    }
    if (msg.type === 'newMatch') {
      if (room.match && !room.match.matchOver) return send(ws, { type: 'error', message: 'A meccs még tart.' });
      return startMatch(room);
    }
  });

  ws.on('close', () => {
    if (room && seat !== -1 && room.seats[seat] && room.seats[seat].ws === ws) {
      room.seats[seat].ws = null; // a hely és a token megmarad: vissza lehet csatlakozni
      room.lastActive = Date.now();
      broadcastState(room);
    }
  });
});

server.listen(PORT, () => {
  console.log('Snapszer szerver fut: http://localhost:' + PORT);
});
