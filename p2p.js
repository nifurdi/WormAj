/* WormAj – online bez vlastitog poslužitelja.
   Igrači se nalaze preko besplatnog javnog MQTT posrednika. Prvi igrač u svijetu postaje "domaćin":
   njegov preglednik vrti simulaciju (ista kao server.js) i šalje ostalima snimke stanja.
   P2PSocket se ponaša kao WebSocket, pa ostatak igre ne zna razliku. */
(function () {
  'use strict';
  const qs = new URLSearchParams(location.search).get('mq');
  const BROKERS = qs ? [qs] : ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
  const P = 'wormaj1/';
  const TE = new TextEncoder(), TD = new TextDecoder();

  /* ---------- minimalni MQTT 3.1.1 klijent preko WebSocketa ---------- */
  const str = (s) => { const b = TE.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  const rl = (n) => { const o = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; o.push(d); } while (n > 0); return o; };
  const cat = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  const pkt = (h, body) => { const b = body instanceof Uint8Array ? body : Uint8Array.from(body); const r = rl(b.length); const o = new Uint8Array(1 + r.length + b.length); o[0] = h; o.set(r, 1); o.set(b, 1 + r.length); return o; };
  function conn1(url, cid, wt, wp, wr) {
    return new Promise((res, rej) => {
      let ws; try { ws = new WebSocket(url, 'mqtt'); } catch (e) { rej(e); return; }
      ws.binaryType = 'arraybuffer';
      let buf = new Uint8Array(0), ok = false, onPub = null, onClose = null, ping = null;
      const t = setTimeout(() => { if (!ok) { try { ws.close(); } catch (e) { /* */ } rej(new Error('timeout')); } }, 8000);
      const tx = (b) => { if (ws.readyState === 1) ws.send(b); };
      ws.onopen = () => tx(pkt(0x10, [...str('MQTT'), 4, 0x02 | 0x04 | (wr ? 0x20 : 0), 0, 45, ...str(cid), ...str(wt), ...str(wp)]));
      ws.onmessage = (ev) => {
        buf = cat(buf, new Uint8Array(ev.data));
        for (;;) {
          if (buf.length < 2) return;
          let m = 1, n = 0, i = 1, d;
          do { if (i >= buf.length) return; d = buf[i++]; n += (d & 127) * m; m *= 128; } while (d & 128);
          if (buf.length < i + n) return;
          const h = buf[0], b = buf.subarray(i, i + n); buf = buf.slice(i + n);
          const ty = h >> 4;
          if (ty === 2) {
            if (b[1] !== 0) { rej(new Error('connack')); try { ws.close(); } catch (e) { /* */ } return; }
            ok = true; clearTimeout(t); ping = setInterval(() => tx(Uint8Array.from([0xC0, 0])), 20000);
            res({
              sub: (f) => tx(pkt(0x82, [0, 1, ...str(f), 0])),
              pub: (tp, p, ret) => tx(pkt(0x30 | (ret ? 1 : 0), cat(Uint8Array.from(str(tp)), TE.encode(p)))),
              onPub: (f) => { onPub = f; }, onClose: (f) => { onClose = f; },
              bye: () => { clearInterval(ping); tx(Uint8Array.from([0xE0, 0])); setTimeout(() => { try { ws.close(); } catch (e) { /* */ } }, 300); },
            });
          } else if (ty === 3) {
            const L = (b[0] << 8) | b[1]; const tp = TD.decode(b.subarray(2, 2 + L)); let o = 2 + L;
            if ((h >> 1) & 3) o += 2;
            if (onPub) onPub(tp, TD.decode(b.subarray(o)));
          }
        }
      };
      ws.onerror = () => {};
      ws.onclose = () => { clearInterval(ping); clearTimeout(t); if (!ok) rej(new Error('closed')); else if (onClose) onClose(); };
    });
  }
  let goodBroker = null;
  async function conn(cid, wt, wp, wr) {
    const list = goodBroker ? [goodBroker, ...BROKERS.filter((b) => b !== goodBroker)] : BROKERS;
    for (const u of list) { try { const c = await conn1(u, cid, wt, wp, wr); goodBroker = u; return c; } catch (e) { /* sljedeći */ } }
    throw new Error('nema posrednika');
  }

  /* ---------- domaćin: ista logika kao server.js ---------- */
  const TICK = 1 / 30, BOTS_BASE = 16;
  function cleanName(n) { return String(n || '').replace(/[<>&"'`\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Igrač'; }
  class HostCore {
    constructor(hof, saveHof) {
      this.eng = new window.GameEngine.Engine({ bots: BOTS_BASE });
      for (let i = 0; i < 240; i++) this.eng.step(1 / 60);
      this.clients = new Map(); this.hof = hof || []; this.saveHof = saveHof; this.tickN = 0;
      this.lastT = performance.now(); this.acc = 0;
      this.timer = setInterval(() => this.loop(), 8);
    }
    stop() { clearInterval(this.timer); }
    add(id, send, remote) {
      if (this.clients.has(id)) return;
      const c = { id, send, remote, snake: null, viewR: 900, last: Date.now(), cam: [0, 0], name: 'Igrač' };
      this.clients.set(id, c);
      send(JSON.stringify({ t: 'w', R: this.eng.R }));
      send(JSON.stringify({ t: 'hof', l: this.hof }));
    }
    remove(id) { const c = this.clients.get(id); if (!c) return; this.clients.delete(id); if (c.snake && c.snake.alive) this.eng.kill(c.snake, null, 'left'); }
    msg(id, raw) {
      const c = this.clients.get(id); if (!c) return;
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      c.last = Date.now();
      if (m.t === 'j') {
        if (c.snake && c.snake.alive) return;
        c.name = cleanName(m.n);
        const hue = Number.isFinite(m.h) ? Math.abs(Math.floor(m.h)) % 360 : undefined;
        c.snake = this.eng.addSnake(c.name, false, hue);
        c.send(JSON.stringify({ t: 'id', id: c.snake.id }));
      } else if (m.t === 'i') {
        if (c.snake && c.snake.alive) this.eng.setInput(c.snake.id, +m.a, !!m.b);
        if (Number.isFinite(m.v)) c.viewR = Math.max(300, Math.min(2200, m.v));
      }
    }
    hofAdd(e) {
      const h = this.hof, i = h.findIndex((x) => x.name === e.name);
      if (i >= 0) { if (h[i].pct >= e.pct) return false; h.splice(i, 1); }
      h.push(e); h.sort((a, b) => b.pct - a.pct); this.hof = h.slice(0, 10); return true;
    }
    snapshot(c, withFood) {
      const eng = this.eng, s = c.snake && c.snake.alive ? c.snake : null;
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
        for (const p of eng.food) { if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue; f.push(Math.round(p.x), Math.round(p.y), Math.round(p.r * 10), p.hue); }
        msg.f = f;
      }
      return JSON.stringify(msg);
    }
    loop() {
      const now = performance.now();
      this.acc += now - this.lastT; this.lastT = now;
      if (this.acc > 200) this.acc = 200;
      let steps = 0;
      while (this.acc >= TICK * 1000 && steps < 4) { this.acc -= TICK * 1000; steps++; this.tick(this.acc < TICK * 1000 || steps === 4); }
    }
    tick(send) {
      const eng = this.eng; this.tickN++;
      let humans = 0;
      for (const c of this.clients.values()) if (c.snake && c.snake.alive) humans++;
      eng.botTarget = Math.max(6, BOTS_BASE - humans);
      const events = eng.step(TICK);
      let hofChanged = false;
      for (const ev of events) {
        if (ev.t === 'kill') {
          for (const c of this.clients.values()) if (c.snake && c.snake.id === ev.id) c.send(JSON.stringify({ t: 'kill', v: ev.victim, m: ev.vmass }));
        } else if (ev.t === 'death' && !ev.bot) {
          for (const c of this.clients.values()) {
            if (c.snake && c.snake.id === ev.id) {
              c.cam = [ev.x, ev.y];
              if (ev.reason !== 'left') c.send(JSON.stringify({ ...ev, t: 'dead', peakPct: +ev.peakPct.toFixed(2) }));
              c.snake = null;
            }
          }
          if (ev.peakPct > 0.5 && this.hofAdd({ name: ev.name, pct: +ev.peakPct.toFixed(2), mass: ev.peakMass, kills: ev.kills, d: Date.now() })) hofChanged = true;
        }
      }
      if (hofChanged) { const m = JSON.stringify({ t: 'hof', l: this.hof }); for (const c of this.clients.values()) c.send(m); this.saveHof(this.hof); }
      // snimke: domaćinu 30 Hz, ostalima 15 Hz (štedi posrednika); hrana 5 Hz
      if (send) {
        const withFood = this.tickN % 6 === 0;
        for (const c of this.clients.values()) if (!c.remote || this.tickN % 2 === 0 || withFood) c.send(this.snapshot(c, withFood));
      }
      if (this.tickN % 15 === 0) {
        const lb = eng.leaderboard();
        const top = lb.list.slice(0, 10);
        const l = top.map((s) => [s.id, s.name, +s.pct.toFixed(2)]);
        const d = top.map((s) => { const g = eng.snakes.get(s.id).segs[0]; return [Math.round(g.x), Math.round(g.y)]; });
        const rankById = new Map(lb.list.map((s) => [s.id, s]));
        for (const c of this.clients.values()) {
          const me = c.snake ? rankById.get(c.snake.id) : null;
          c.send(JSON.stringify({ t: 'lb', l, d, n: lb.count, h: humans, mr: me ? me.rank : 0, mp: me ? +me.pct.toFixed(2) : 0 }));
        }
      }
      if (this.tickN % 150 === 0) {
        const now = Date.now();
        for (const c of [...this.clients.values()]) if (c.remote && now - c.last > 30000) { c.send(JSON.stringify({ t: '_bye' })); this.remove(c.id); }
      }
    }
  }

  /* ---------- P2PSocket: izgleda kao WebSocket ---------- */
  class P2PSocket {
    constructor() {
      this.readyState = 0; this.remote = false; this.onopen = null; this.onmessage = null; this.onclose = null; this.onerror = null;
      this.id = 'w' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
      this._start().catch(() => this._closed());
    }
    _deliver(s) { if (this.readyState === 1 && this.onmessage) { try { this.onmessage({ data: s }); } catch (e) { console.error(e); } } }
    _open() { if (this.readyState !== 0) return; this.readyState = 1; if (this.onopen) this.onopen({}); }
    _closed() {
      if (this.readyState === 3) return; this.readyState = 3;
      clearInterval(this.hb); clearInterval(this.watch); clearTimeout(this.helloT);
      if (this.core) { const m = JSON.stringify({ t: '_bye' }); for (const c of this.core.clients.values()) if (c.remote) c.send(m); this.core.stop(); this.core = null; }
      if (this.hmq) { try { this.hmq.pub(P + 'host', '', true); } catch (e) { /* */ } this.hmq.bye(); this.hmq = null; }
      if (this.mq) { this.mq.bye(); this.mq = null; }
      document.removeEventListener('visibilitychange', this._vis);
      if (this.onclose) this.onclose({});
    }
    close() { this._closed(); }
    send(s) {
      if (this.readyState !== 1) return;
      if (this.core) this.core.msg(this.id, s);
      else if (this.mq && this.host) this.mq.pub(P + 'h/' + this.host, JSON.stringify({ f: this.id, m: s }), false);
    }
    async _start() {
      this.hof = null;
      const mq = this.mq = await conn(this.id, P + 'bye', this.id, false);
      if (this.readyState === 3) { mq.bye(); return; }
      let ann = null;
      mq.onPub((tp, txt) => this._onPub(tp, txt, (a) => { ann = a; }));
      mq.onClose(() => this._closed());
      mq.sub(P + 'host'); mq.sub(P + 'c/' + this.id); mq.sub(P + 'hof');
      await new Promise((r) => setTimeout(r, 1300));
      if (this.readyState === 3) return;
      if (ann && ann.id) this._tryJoin(ann.id); else this._becomeHost();
    }
    _onPub(tp, txt, setAnn) {
      if (tp === P + 'hof') { try { const l = JSON.parse(txt); if (Array.isArray(l)) this.hof = l; } catch (e) { /* */ } return; }
      if (tp === P + 'host') {
        let a = null; try { a = txt ? JSON.parse(txt) : null; } catch (e) { /* */ }
        if (!this.role) { setAnn(a); return; }
        if (this.role === 'host') { if (a && a.id && a.id !== this.id && a.id < this.id) this._closed(); return; } // dva domaćina: ostaje stariji (manji id)
        if (!a || a.id !== this.host) { if (this.readyState === 1 || this.role === 'client') this._closed(); return; }
        this.lastHB = Date.now(); return;
      }
      if (tp === P + 'c/' + this.id) {
        if (txt === '{"t":"_bye"}') { this._closed(); return; }
        if (this.readyState === 0 && this.role === 'client') { clearTimeout(this.helloT); this._open(); }
        this._deliver(txt); return;
      }
      if (this.core) {
        if (tp === P + 'bye') { this.core.remove(txt); return; }
        if (tp === P + 'h/' + this.id) {
          let m; try { m = JSON.parse(txt); } catch (e) { return; }
          if (!m || typeof m.f !== 'string') return;
          const f = m.f;
          if (m.hello) this.core.add(f, (s) => this.hmq && this.hmq.pub(P + 'c/' + f, s, false), true);
          else if (typeof m.m === 'string') { if (!this.core.clients.has(f)) this.core.add(f, (s) => this.hmq && this.hmq.pub(P + 'c/' + f, s, false), true); this.core.msg(f, m.m); }
        }
      }
    }
    _tryJoin(hostId) {
      this.role = 'client'; this.host = hostId; this.remote = true; this.lastHB = Date.now();
      this.mq.pub(P + 'h/' + hostId, JSON.stringify({ f: this.id, hello: 1 }), false);
      // ako domaćin ne odgovori (npr. ostala stara obavijest), postani domaćin
      this.helloT = setTimeout(() => { if (this.readyState === 0) { clearInterval(this.watch); this.role = null; this.host = null; this.remote = false; this._becomeHost(); } }, 4500);
      this.watch = setInterval(() => { if (Date.now() - this.lastHB > 12000) this._closed(); }, 2000);
    }
    async _becomeHost() {
      this.role = 'host';
      try { this.hmq = await conn(this.id + 'h', P + 'host', '', true); } catch (e) { this._closed(); return; }
      if (this.readyState === 3) { this.hmq.bye(); this.hmq = null; return; }
      const ann = () => this.hmq && this.hmq.pub(P + 'host', JSON.stringify({ id: this.id }), true);
      ann(); this.hb = setInterval(ann, 3000);
      this.mq.sub(P + 'h/' + this.id); this.mq.sub(P + 'bye');
      this.core = new HostCore(this.hof, (l) => this.hmq && this.hmq.pub(P + 'hof', JSON.stringify(l), true));
      // skriven domaćin (zaključan mobitel) bi zamrznuo svijet – predaj ga drugima
      this._vis = () => { if (document.hidden) this._closed(); };
      document.addEventListener('visibilitychange', this._vis);
      this._open();
      this.core.add(this.id, (s) => this._deliver(s), false);
    }
  }
  window.P2PSocket = P2PSocket;
})();
