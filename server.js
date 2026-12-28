'use strict';
/* Kis teknősök – online szerver. Külső csomag nem kell hozzá. */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const PAGE = path.join(__dirname, 'index.html');
const MAX_PLAYERS = 8, MAX_ROOMS = 200, MAX_MSG = 32 * 1024;
const rooms = new Map();

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') { res.end('ok'); return; }
  if (url !== '/' && url !== '/index.html') { res.statusCode = 404; res.end('404'); return; }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  fs.createReadStream(PAGE).on('error', () => { res.statusCode = 500; res.end(); }).pipe(res);
});

/* ---------- minimális WebSocket (RFC 6455) ---------- */
function frame(op, data) {
  const n = data.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | op, n]);
  else if (n < 65536) { head = Buffer.from([0x80 | op, 126, 0, 0]); head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, data]);
}
server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  if (req.url !== '/ws' || !key) { sock.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = { sock, room: null, player: null, alive: true, count: 0, since: Date.now() };
  c.send = o => { if (!sock.destroyed && sock.writableLength < 1e6) sock.write(frame(1, Buffer.from(JSON.stringify(o)))); };
  clients.add(c);
  let buf = Buffer.alloc(0), parts = [], size = 0;
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80;
      let len = buf[1] & 127, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { sock.destroy(); return; }
      if (!masked || len > MAX_MSG) { sock.destroy(); return; }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4), data = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(at + 4 + len);
      c.alive = true;
      if (op === 8) { sock.end(frame(8, Buffer.alloc(0))); return; }
      if (op === 9) { sock.write(frame(10, data)); continue; }
      if (op === 10) continue;
      parts.push(data); size += len;
      if (size > MAX_MSG) { sock.destroy(); return; }
      if (fin) {
        const text = Buffer.concat(parts).toString(); parts = []; size = 0;
        if (Date.now() - c.since > 1000) { c.since = Date.now(); c.count = 0; }
        if (++c.count > 80) continue; /* túl sok üzenet: eldobjuk */
        try { handle(c, JSON.parse(text)); } catch (e) { console.error('rossz üzenet:', e.message); }
      }
    }
  });
  sock.on('error', () => {});
  sock.on('close', () => { clients.delete(c); drop(c); });
});
const clients = new Set();
setInterval(() => {
  for (const c of clients) {
    if (!c.alive) { c.sock.destroy(); continue; }
    c.alive = false;
    if (!c.sock.destroyed) c.sock.write(frame(9, Buffer.alloc(0)));
  }
}, 15000);

/* ---------- szobák ---------- */
const clean = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Teknős';
const nums = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
const now = r => (Date.now() - r.born) / 1000;
function newCode() {
  let code;
  do code = String(crypto.randomInt(10000, 100000)); while (rooms.has(code));
  return code;
}
function broadcast(r, msg, except) { for (const p of r.players.values()) if (p.c && p.c !== except) p.c.send(msg); }
function pickHost(r) {
  const h = r.players.get(r.host);
  if (h && h.c && !h.away) return;
  const next = [...r.players.values()].find(p => p.c && !p.away) || [...r.players.values()].find(p => p.c);
  if (next) r.host = next.id;
}
function roster(r) {
  pickHost(r);
  broadcast(r, { type: 'roster', host: r.host, players: [...r.players.values()].map(p => ({ id: p.id, name: p.name, online: !!p.c, away: p.away })) });
}
const settings = r => ({ type: 'set', tod: r.tod, wx: r.wx, cur: r.cur });
function enter(c, r, name, token) {
  let p = [...r.players.values()].find(q => q.token === token);
  if (!p) {
    if (r.players.size >= MAX_PLAYERS) {
      const off = [...r.players.values()].find(q => !q.c);
      if (!off) return c.send({ type: 'err', msg: 'A szoba megtelt (legfeljebb ' + MAX_PLAYERS + ' játékos).' });
      r.players.delete(off.id);
    }
    let id = 0; while (r.players.has(id)) id++;
    p = { id, token };
    r.players.set(id, p);
  } else if (p.c && p.c !== c) { p.c.room = null; p.c.sock.destroy(); }
  clearTimeout(p.timer);
  Object.assign(p, { name: clean(name), c, away: false });
  c.room = r; c.player = p; r.empty = 0;
  c.send({ type: 'joined', id: p.id, code: r.code, t: now(r), found: r.found, world: r.world });
  c.send(settings(r));
  roster(r);
}
function drop(c) {
  const r = c.room, p = c.player;
  if (!r || p.c !== c) return;
  p.c = null;
  p.timer = setTimeout(() => { if (!p.c) { r.players.delete(p.id); roster(r); } }, 60000);
  if (![...r.players.values()].some(q => q.c)) r.empty = Date.now();
  roster(r);
}
function handle(c, m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'ping') return c.send({ type: 'pong', c: m.c, t: c.room ? now(c.room) : 0 });
  if (m.type === 'create' || m.type === 'join') {
    if (c.room) return;
    const token = String(m.token || crypto.randomUUID()).slice(0, 64);
    if (m.type === 'create') {
      if (rooms.size >= MAX_ROOMS) return c.send({ type: 'err', msg: 'Most nincs szabad szoba.' });
      const own = String(m.code || '').trim();
      if (own && !/^\d{5}$/.test(own)) return c.send({ type: 'err', msg: 'A kód pontosan 5 számjegy legyen.' });
      const old = rooms.get(own);
      if (old && [...old.players.values()].some(p => p.c)) return c.send({ type: 'err', msg: 'Ez a kód most foglalt. Válassz másikat, vagy nyomd a Csatlakozást!' });
      const r = { code: own || newCode(), born: Date.now(), players: new Map(), host: 0, found: [], tod: 12, wx: -1, cur: 0, next: 60, world: null, empty: 0 };
      rooms.set(r.code, r);
      return enter(c, r, m.name, token);
    }
    const r = rooms.get(String(m.code || '').toUpperCase().trim());
    if (!r) return c.send({ type: 'err', msg: 'Nincs ilyen szoba. Ellenőrizd a kódot!' });
    return enter(c, r, m.name, token);
  }
  const r = c.room, p = c.player;
  if (!r) return;
  if (m.type === 's' && nums(m.p, 9)) broadcast(r, { type: 's', id: p.id, p: m.p }, c);
  else if (m.type === 'world' && p.id === r.host && nums(m.shark, 8) && Array.isArray(m.sibs) && m.sibs.length <= 14 && m.sibs.every(a => nums(a, 9)) && Array.isArray(m.mer) && m.mer.length <= 8 && m.mer.every(a => nums(a, 5))) {
    r.world = { type: 'world', shark: m.shark, sibs: m.sibs, mer: m.mer };
    broadcast(r, r.world, c);
  } else if (m.type === 'set' && p.id === r.host) {
    if ([12, 17.6, 22].includes(m.tod)) r.tod = m.tod;
    if ([-1, 0, 1, 2].includes(m.wx) && m.wx !== r.wx) { r.wx = m.wx; r.cur = m.wx < 0 ? 0 : m.wx; r.next = now(r) + 60; }
    broadcast(r, settings(r));
  } else if (m.type === 'found' && ['Korallzátony', 'Halraj', 'Delfinek', 'Bálna', 'Sellők'].includes(m.n) && !r.found.includes(m.n)) {
    r.found.push(m.n);
    broadcast(r, { type: 'found', n: m.n, by: p.name }, c);
  } else if (m.type === 'eaten') broadcast(r, { type: 'eaten', id: p.id, name: p.name }, c);
  else if (m.type === 'away') { p.away = !!m.v; roster(r); }
}
/* közös időjárás és a régi üres szobák törlése */
setInterval(() => {
  for (const r of rooms.values()) {
    if (r.empty && Date.now() - r.empty > 600000) { rooms.delete(r.code); continue; }
    if (r.wx < 0 && now(r) > r.next) {
      r.cur = r.cur === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1;
      r.next = now(r) + 50 + Math.random() * 40;
      broadcast(r, settings(r));
    }
  }
}, 1000);
server.listen(PORT, () => console.log('Kis teknősök szerver: http://localhost:' + PORT));
