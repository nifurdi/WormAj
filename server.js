/* GameNik – online poslužitelj (Node 18+, bez vanjskih paketa) */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Engine } = require('./public/engine.js');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const DATA = path.join(__dirname, 'data');
const HOF_FILE = path.join(DATA, 'hof.json');
const TICK = 1 / 30;
const MAX_CLIENTS = 80;
const BOTS_BASE = 16; // botovi popunjavaju svijet dok je malo ljudi

/* ---------- rekordi ---------- */
let hof = [];
try { hof = JSON.parse(fs.readFileSync(HOF_FILE, 'utf8')); } catch (e) { hof = []; }
function saveHof() {
  try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(HOF_FILE, JSON.stringify(hof)); } catch (e) { /* */ }
}
function hofAdd(e) {
  const i = hof.findIndex((x) => x.name === e.name);
  if (i >= 0) { if (hof[i].pct >= e.pct) return false; hof.splice(i, 1); }
  hof.push(e); hof.sort((a, b) => b.pct - a.pct);
  hof = hof.slice(0, 10);
  saveHof();
  return true;
}

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const cors = { 'Access-Control-Allow-Origin': '*' };
  if (url === '/api/hof') { res.writeHead(200, { 'Content-Type': 'application/json', ...cors }); return res.end(JSON.stringify(hof)); }
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json', ...cors }); return res.end(JSON.stringify({ ok: true, players: clients.size })); }
  let file = path.normalize(path.join(PUB, url === '/' ? 'index.html' : url));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

/* ---------- minimalni WebSocket (RFC 6455) ---------- */
function wsSend(sock, str) {
  if (sock.destroyed) return;
  const payload = Buffer.from(str);
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x81, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  sock.write(Buffer.concat([head, payload]));
}
function wsParse(c) {
  // vraća niz poruka (stringova); c.buf je međuspremnik
  const out = [];
  for (;;) {
    const b = c.buf;
    if (b.length < 2) break;
    const op = b[0] & 0x0f, masked = b[1] & 0x80;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) break; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) break; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > 1 << 16) { c.sock.destroy(); break; }
    const mOff = off; if (masked) off += 4;
    if (b.length < off + len) break;
    const data = Buffer.from(b.subarray(off, off + len));
    if (masked) for (let i = 0; i < len; i++) data[i] ^= b[mOff + (i & 3)];
    c.buf = b.subarray(off + len);
    if (op === 1) out.push(data.toString('utf8'));
    else if (op === 8) { try { c.sock.end(Buffer.from([0x88, 0])); } catch (e) { /* */ } break; }
    else if (op === 9) { const h = Buffer.from([0x8a, data.length]); c.sock.write(Buffer.concat([h, data])); }
  }
  return out;
}

/* ---------- igra ---------- */
const eng = new Engine({ bots: BOTS_BASE });
const clients = new Set();
let nextCid = 1;

server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || clients.size >= MAX_CLIENTS) { sock.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = { id: nextCid++, sock, buf: Buffer.alloc(0), snake: null, viewR: 900, last: Date.now(), cam: [0, 0], name: 'Igrač', tick: 0 };
  clients.add(c);
  wsSend(sock, JSON.stringify({ t: 'w', R: eng.R }));
  wsSend(sock, JSON.stringify({ t: 'hof', l: hof }));
  sock.on('data', (d) => {
    c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d;
    if (c.buf.length > 1 << 17) { sock.destroy(); return; }
    for (const msg of wsParse(c)) onMsg(c, msg);
  });
  const bye = () => {
    if (!clients.has(c)) return;
    clients.delete(c);
    if (c.snake && c.snake.alive) eng.kill(c.snake, null, 'left');
  };
  sock.on('close', bye); sock.on('error', bye); sock.on('end', bye);
});

function cleanName(n) {
  return String(n || '').replace(/[<>&"'`\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Igrač';
}
function onMsg(c, raw) {
  let m; try { m = JSON.parse(raw); } catch (e) { return; }
  c.last = Date.now();
  if (m.t === 'j') {
    if (c.snake && c.snake.alive) return;
    c.name = cleanName(m.n);
    const hue = Number.isFinite(m.h) ? Math.abs(Math.floor(m.h)) % 360 : undefined;
    c.snake = eng.addSnake(c.name, false, hue);
    c.snake.cid = c.id;
    wsSend(c.sock, JSON.stringify({ t: 'id', id: c.snake.id }));
  } else if (m.t === 'i') {
    if (c.snake && c.snake.alive) eng.setInput(c.snake.id, +m.a, !!m.b);
    if (Number.isFinite(m.v)) c.viewR = Math.max(300, Math.min(2200, m.v));
  }
}

function snapshot(c, withFood) {
  const s = c.snake && c.snake.alive ? c.snake : null;
  if (s) c.cam = [s.segs[0].x, s.segs[0].y];
  const [cx, cy] = c.cam, vr = c.viewR + 60;
  const x0 = cx - vr, x1 = cx + vr, y0 = cy - vr, y1 = cy + vr;
  const sn = [];
  for (const o of eng.snakes.values()) {
    if (!o.alive) continue;
    const b = o.bbox;
    if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
    const pts = [], segs = o.segs;
    for (let i = 0; i < segs.length; i += 2) pts.push(Math.round(segs[i].x), Math.round(segs[i].y));
    if ((segs.length - 1) % 2) { const t = segs[segs.length - 1]; pts.push(Math.round(t.x), Math.round(t.y)); }
    sn.push([o.id, o.name, o.hue, Math.round(o.r * 10), o.boost ? 1 : 0, Math.round(o.angle * 100), pts]);
  }
  const msg = { t: 's', st: Math.round(eng.time * 1000), sn, cam: [Math.round(cx), Math.round(cy)],
    me: s ? [Math.round(s.segs[0].x), Math.round(s.segs[0].y), Math.round(s.r * 10), Math.floor(s.mass), s.kills] : null };
  if (withFood) {
    const f = [];
    for (const p of eng.food) {
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      f.push(Math.round(p.x), Math.round(p.y), Math.round(p.r * 10), p.hue);
    }
    msg.f = f;
  }
  return JSON.stringify(msg);
}

let tickN = 0;
// stalni ritam: simulacija prati stvarno vrijeme (bez usporavanja pa ubrzavanja)
let lastT = process.hrtime.bigint(), accMs = 0;
function loop() {
  const now = process.hrtime.bigint();
  accMs += Number(now - lastT) / 1e6; lastT = now;
  if (accMs > 200) accMs = 200;
  let steps = 0;
  while (accMs >= TICK * 1000 && steps < 4) { accMs -= TICK * 1000; steps++; tick(accMs < TICK * 1000 || steps === 4); }
}
function tick(send) {
  tickN++;
  let humans = 0;
  for (const c of clients) if (c.snake && c.snake.alive) humans++;
  eng.botTarget = Math.max(6, BOTS_BASE - humans);
  const events = eng.step(TICK);
  let hofChanged = false;
  for (const ev of events) {
    if (ev.t === 'kill') {
      for (const c of clients) if (c.snake && c.snake.id === ev.id) wsSend(c.sock, JSON.stringify({ t: 'kill', v: ev.victim, m: ev.vmass }));
    } else if (ev.t === 'death' && !ev.bot) {
      for (const c of clients) {
        if (c.snake && c.snake.id === ev.id) {
          c.cam = [ev.x, ev.y];
          if (ev.reason !== 'left') wsSend(c.sock, JSON.stringify({ ...ev, t: 'dead', peakPct: +ev.peakPct.toFixed(2) }));
          c.snake = null;
        }
      }
      if (ev.peakPct > 0.5) {
        const e = { name: ev.name, pct: +ev.peakPct.toFixed(2), mass: ev.peakMass, kills: ev.kills, d: Date.now() };
        const prev = JSON.stringify(hof);
        hofAdd(e);
        if (JSON.stringify(hof) !== prev) hofChanged = true;
      }
    }
  }
  if (hofChanged) { const m = JSON.stringify({ t: 'hof', l: hof }); for (const c of clients) wsSend(c.sock, m); }

  // snimke stanja: 30 Hz, hrana 5 Hz
  if (send) {
    const withFood = tickN % 6 === 0;
    for (const c of clients) {
      if (c.sock.writableLength > 512 * 1024) continue; // spori klijent – preskoči
      wsSend(c.sock, snapshot(c, withFood));
    }
  }
  // rang lista: 2 Hz
  if (tickN % 15 === 0) {
    const lb = eng.leaderboard();
    const top = lb.list.slice(0, 10);
    const l = top.map((s) => [s.id, s.name, +s.pct.toFixed(2)]);
    const d = top.map((s) => { const g = eng.snakes.get(s.id).segs[0]; return [Math.round(g.x), Math.round(g.y)]; });
    const rankById = new Map(lb.list.map((s) => [s.id, s]));
    for (const c of clients) {
      const me = c.snake ? rankById.get(c.snake.id) : null;
      wsSend(c.sock, JSON.stringify({ t: 'lb', l, d, n: lb.count, h: humans, mr: me ? me.rank : 0, mp: me ? +me.pct.toFixed(2) : 0 }));
    }
  }
  // izbaci neaktivne
  if (tickN % 150 === 0) {
    const now = Date.now();
    for (const c of clients) if (now - c.last > 30000) c.sock.destroy();
  }
}
setInterval(loop, 5);

server.listen(PORT, () => console.log(`GameNik server sluša na http://localhost:${PORT}`));
