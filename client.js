/* WormAj – klijent: crtanje, upravljanje, offline i online način */
(() => {
  'use strict';
  const E = window.GameEngine;
  const $ = (id) => document.getElementById(id);
  const cvs = $('c'), ctx = cvs.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  function resize() {
    const touchDev = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    DPR = Math.min(touchDev ? 1.5 : 2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cvs.width = Math.floor(W * DPR); cvs.height = Math.floor(H * DPR);
  }
  window.addEventListener('resize', resize); resize();

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nema pohrane */ } },
  };

  /* ---------- zvuk ---------- */
  let actx = null, muted = store.get('gn_muted', false);
  function beep(freq, dur, type, vol, slide) {
    if (muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
      g.gain.setValueAtTime(vol || 0.05, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* bez zvuka */ }
  }
  let lastEat = 0, eatPitch = 0;
  const sEat = () => {
    const n = performance.now();
    if (n - lastEat < 75) return;
    eatPitch = n - lastEat < 450 ? Math.min(eatPitch + 1, 16) : 0;
    lastEat = n; beep(480 + eatPitch * 38, 0.06, 'sine', 0.03);
  };
  const sKill = () => { beep(300, 0.25, 'square', 0.045, 600); setTimeout(() => beep(720, 0.32, 'triangle', 0.05, 500), 90); };
  const sDie = () => beep(420, 0.7, 'sawtooth', 0.045, -350);
  const sMile = () => { beep(660, 0.12, 'triangle', 0.05); setTimeout(() => beep(990, 0.18, 'triangle', 0.05), 110); };
  $('muteBtn').textContent = muted ? '🔇' : '🔊';
  $('muteBtn').addEventListener('click', () => { muted = !muted; store.set('gn_muted', muted); $('muteBtn').textContent = muted ? '🔇' : '🔊'; });

  /* ---------- unos ---------- */
  const inp = { angle: 0, mx: W / 2 + 100, my: H / 2, mouseB: false, keyB: false, touchB: false, get boost() { return this.mouseB || this.keyB || this.touchB; } };
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  if (isTouch) document.body.classList.add('touch');
  window.addEventListener('mousemove', (e) => { inp.mx = e.clientX; inp.my = e.clientY; inp.touchAngle = null; });
  cvs.addEventListener('mousedown', (e) => { if (e.button === 0) inp.mouseB = true; });
  window.addEventListener('mouseup', () => { inp.mouseB = false; });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') { if (game.mode === 'play') { inp.keyB = true; e.preventDefault(); } }
    if (e.code === 'Enter') {
      if (game.mode === 'dead') { e.preventDefault(); game.again(); }
      else if (game.mode === 'menu' && document.activeElement === $('name')) { e.preventDefault(); game.startOffline(); }
    }
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') inp.keyB = false; });
  // virtualni joystick: prst se povlači od mjesta gdje je dotaknuo ekran, smjer se mijenja odmah
  let steerTouch = null;
  const joy = { on: false, ax: 0, ay: 0, x: 0, y: 0 };
  inp.touchAngle = null;
  const JOY_R = 45;
  function joyMove(x, y) {
    joy.x = x; joy.y = y;
    let dx = x - joy.ax, dy = y - joy.ay;
    const d = Math.hypot(dx, dy);
    if (d > 3) inp.touchAngle = Math.atan2(dy, dx);
    if (d > JOY_R) { joy.ax = x - (dx / d) * JOY_R; joy.ay = y - (dy / d) * JOY_R; }
  }
  cvs.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (steerTouch === null) {
        steerTouch = t.identifier; joy.on = true; joy.ax = t.clientX; joy.ay = t.clientY; joy.x = t.clientX; joy.y = t.clientY;
      } else inp.touchB = true; // drugi prst = turbo
    }
    e.preventDefault();
  }, { passive: false });
  cvs.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) if (t.identifier === steerTouch) joyMove(t.clientX, t.clientY);
    e.preventDefault();
    sendNow();
  }, { passive: false });
  const endTouch = (e) => {
    for (const t of e.changedTouches) { if (t.identifier === steerTouch) { steerTouch = null; joy.on = false; } else inp.touchB = false; }
  };
  cvs.addEventListener('touchend', endTouch); cvs.addEventListener('touchcancel', endTouch);
  function currentAngle() {
    if (isTouch && inp.touchAngle !== null) return inp.touchAngle;
    return Math.atan2(inp.my - H / 2, inp.mx - W / 2);
  }
  function sendNow() { inp.angle = currentAngle(); if (game.src && game.src.kind === 'online') game.src.update(); }
  const bb = $('boostBtn');
  bb.addEventListener('touchstart', (e) => { inp.touchB = true; e.preventDefault(); e.stopPropagation(); }, { passive: false });
  bb.addEventListener('touchend', (e) => { inp.touchB = false; e.preventDefault(); });

  /* ---------- offline izvor ---------- */
  class Offline {
    constructor() {
      this.kind = 'offline';
      this.eng = new E.Engine({ bots: 16 });
      this.acc = 0; this.me = null; this.lbT = 0; this.lb = null;
      for (let i = 0; i < 240; i++) this.eng.step(1 / 60); // zagrij svijet
    }
    join(name, hue) { this.me = this.eng.addSnake(name, false, hue); }
    update(dt) {
      let rest = Math.min(dt, 0.05);
      while (rest > 1e-4) {
        const st = Math.min(rest, 1 / 50);
        rest -= st;
        if (this.me && this.me.alive) this.eng.setInput(this.me.id, inp.angle, inp.boost);
        const ev = this.eng.step(st);
        for (const x of ev) {
          if (!this.me) break;
          if (x.t === 'kill' && x.id === this.me.id) game.onKill(x.victim, x.vmass);
          if (x.t === 'death' && x.id === this.me.id) { this.me = null; game.onDeath(x); }
        }
      }
      this.lbT -= dt;
      if (this.lbT <= 0) {
        this.lbT = 0.3;
        const lb = this.eng.leaderboard();
        const myId = this.me ? this.me.id : -1;
        const mine = lb.list.find((s) => s.id === myId);
        this.lb = {
          list: lb.list.slice(0, 10).map((s) => ({ name: s.name, pct: s.pct, me: s.id === myId })),
          count: lb.count, myRank: mine ? mine.rank : 0, myPct: mine ? mine.pct : 0,
          dots: lb.list.slice(0, 10).map((s) => { const g = this.eng.snakes.get(s.id).segs[0]; return [g.x, g.y]; }),
        };
      }
    }
    view() {
      const snakes = [];
      for (const s of this.eng.snakes.values()) {
        if (!s.alive) continue;
        snakes.push({ id: s.id, name: s.name, hue: s.hue, r: s.r, boost: s.boost, angle: s.angle, pts: s.segs, mass: s.mass });
      }
      let me = null;
      if (this.me && this.me.alive) {
        const s = this.me;
        me = { id: s.id, x: s.segs[0].x, y: s.segs[0].y, r: s.r, mass: s.mass, kills: s.kills };
      }
      return { me, snakes, food: this.eng.food, R: this.eng.R, lb: this.lb };
    }
    leader() {
      let b = null;
      for (const s of this.eng.snakes.values()) if (s.alive && (!b || s.mass > b.mass)) b = s;
      return b ? { x: b.segs[0].x, y: b.segs[0].y } : { x: 0, y: 0 };
    }
    close() {}
  }

  /* ---------- online izvor ---------- */
  class Online {
    constructor(url) {
      this.kind = 'online';
      this.buf = []; this.food = []; this.lb = null; this.meId = null; this.R = 2600;
      this.lastSend = 0; this.lastA = 0; this.lastB = false; this.closed = false; this.ready = false;
      this.off = null;      // razlika lokalnog i serverskog sata (ms)
      this.delay = 70;      // ostale gliste crtamo 70 ms u prošlosti – što bliže stvarnom stanju na serveru
      this.local = null;    // lokalna simulacija vlastite gliste
      this.lastView = performance.now();
      this.ws = url === 'p2p' ? new window.P2PSocket() : new WebSocket(url);
      this.ws.onmessage = (ev) => this.onMsg(ev.data);
      this.ws.onclose = () => { if (!this.closed) game.onDisconnect(this.ready); this.closed = true; };
      this.ws.onerror = () => {};
      this.ping = setInterval(() => this.send({ t: 'p' }), 5000);
    }
    send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
    join(name, hue) { this.local = null; this.send({ t: 'j', n: name, h: hue }); }
    onMsg(data) {
      let m; try { m = JSON.parse(data); } catch (e) { return; }
      if (m.t === 'w') { this.R = m.R; this.ready = true; game.onConnected(); }
      else if (m.t === 'id') { this.meId = m.id; this.local = null; }
      else if (m.t === 's') {
        const now = performance.now();
        const o = now - m.st;
        // procjena sata: brži paket odmah snizi, inače polagano prati
        if (this.off === null || o < this.off) this.off = o; else this.off += (o - this.off) * 0.02;
        const sn = new Map();
        for (const a of m.sn) {
          const fl = a[6], pts = [];
          for (let i = 0; i < fl.length; i += 2) pts.push({ x: fl[i], y: fl[i + 1] });
          sn.set(a[0], { id: a[0], name: a[1], hue: a[2], r: a[3] / 10, boost: !!a[4], angle: a[5] / 100, pts });
        }
        if (m.f) {
          const f = [], fl = m.f;
          for (let i = 0; i < fl.length; i += 4) f.push({ x: fl[i], y: fl[i + 1], r: fl[i + 2] / 10, hue: fl[i + 3] });
          this.food = f;
        }
        this.buf.push({ st: m.st, rx: now, me: m.me, cam: m.cam, sn });
        if (this.buf.length > 20) this.buf.shift();
      } else if (m.t === 'lb') {
        this.lb = {
          list: m.l.map((x) => ({ name: x[1], pct: x[2], me: x[0] === this.meId })),
          count: m.n, myRank: m.mr, myPct: m.mp, dots: m.d, humans: m.h,
        };
      } else if (m.t === 'kill') game.onKill(m.v, m.m);
      else if (m.t === 'dead') { this.meId = null; this.local = null; game.onDeath(m); }
      else if (m.t === 'hof') game.setOnlineHof(m.l);
    }
    update(dt) {
      if (dt != null) this.frameDt = Math.min(0.05, dt);
      const n = performance.now();
      const viewR = Math.ceil(Math.hypot(W, H) / 2 / cam.scale) + 80;
      if (n - this.lastSend > 15 && (Math.abs(E_angDiff(this.lastA, inp.angle)) > 0.005 || this.lastB !== inp.boost || n - this.lastSend > 250)) {
        this.send({ t: 'i', a: +inp.angle.toFixed(3), b: inp.boost ? 1 : 0, v: viewR });
        this.lastA = inp.angle; this.lastB = inp.boost; this.lastSend = n;
      }
    }
    // vlastita glista: lokalno se kreće svaki okvir (100% glatko), server je samo lagano ispravlja
    stepLocal(mine, me, last, now, dt) {
      const C = E.CFG;
      const age = Math.min(0.15, Math.max(0, (now - this.off - last.st) / 1000));
      const sSp = mine.boost ? C.BOOST_SPEED : C.SPEED;
      const ex = mine.pts[0].x + Math.cos(mine.angle) * sSp * age;
      const ey = mine.pts[0].y + Math.sin(mine.angle) * sSp * age;
      let L = this.local;
      if (!L || Math.hypot(L.x - ex, L.y - ey) > 260) {
        const path = mine.pts.slice().reverse().map((p) => ({ x: p.x, y: p.y }));
        L = this.local = { x: ex, y: ey, angle: mine.angle, path };
        path.push({ x: ex, y: ey });
      }
      const maxT = (C.TURN / (1 + (mine.r - 9) / 55)) * dt;
      L.angle += Math.max(-maxT, Math.min(maxT, E_angDiff(L.angle, inp.angle)));
      const sp = (inp.boost && me[3] > C.MIN_BOOST_MASS ? C.BOOST_SPEED : C.SPEED) * dt;
      L.x += Math.cos(L.angle) * sp; L.y += Math.sin(L.angle) * sp;
      // nježna korekcija: bočno do 40 px/s, uzduž do 8 px/s – brzina ostaje ujednačena
      const cx = Math.cos(L.angle), cy = Math.sin(L.angle);
      const exx = ex - L.x, eyy = ey - L.y;
      const along = exx * cx + eyy * cy, perp = -exx * cy + eyy * cx;
      const ca = Math.max(-8, Math.min(8, along * 0.6)) * dt, cp = Math.max(-40, Math.min(40, perp * 2)) * dt;
      L.x += cx * ca - cy * cp; L.y += cy * ca + cx * cp;
      L.path.push({ x: L.x, y: L.y });
      // duljina tijela prema serveru
      let blen = 0;
      for (let i = 1; i < mine.pts.length; i++) blen += Math.hypot(mine.pts[i].x - mine.pts[i - 1].x, mine.pts[i].y - mine.pts[i - 1].y);
      let acc = 0, cut = 0;
      for (let i = L.path.length - 1; i > 0; i--) {
        acc += Math.hypot(L.path[i].x - L.path[i - 1].x, L.path[i].y - L.path[i - 1].y);
        if (acc > blen + 10) { cut = i - 1; break; }
      }
      if (cut > 0) L.path.splice(0, cut);
      const pts = new Array(L.path.length);
      for (let i = 0; i < L.path.length; i++) pts[i] = L.path[L.path.length - 1 - i];
      return pts;
    }
    view() {
      const b = this.buf;
      if (!b.length) return null;
      const now = performance.now();
      const dt = this.frameDt || 1 / 60;
      this.frameDt = 0;
      const rt = now - this.off - (this.ws.remote ? 180 : this.delay); // preko posrednika snimke stižu rjeđe // vrijeme na serveru koje crtamo
      let A = b[0], B = b[0];
      for (let i = 0; i < b.length; i++) if (b[i].st <= rt) { A = b[i]; B = b[i + 1] || b[i]; }
      const al = B === A ? 1 : Math.max(0, Math.min(1, (rt - A.st) / (B.st - A.st)));
      const Lp = (a, c) => a + (c - a) * al;
      const snakes = [];
      for (const sb of B.sn.values()) {
        if (sb.id === this.meId) continue;
        const sa = A.sn.get(sb.id);
        if (!sa || sa === sb) { snakes.push(sb); continue; }
        const n = Math.min(sa.pts.length, sb.pts.length), pts = new Array(sb.pts.length);
        for (let i = 0; i < sb.pts.length; i++) {
          pts[i] = i < n ? { x: Lp(sa.pts[i].x, sb.pts[i].x), y: Lp(sa.pts[i].y, sb.pts[i].y) } : sb.pts[i];
        }
        snakes.push({ id: sb.id, name: sb.name, hue: sb.hue, r: Lp(sa.r, sb.r), boost: sb.boost, angle: sb.angle, pts });
      }
      const last = b[b.length - 1];
      const mine = this.meId != null ? last.sn.get(this.meId) : null;
      if (mine && last.me && mine.pts.length) {
        const pts = this.stepLocal(mine, last.me, last, now, dt);
        const L = this.local;
        snakes.push({ id: mine.id, name: mine.name, hue: mine.hue, r: mine.r, boost: inp.boost && last.me[3] > E.CFG.MIN_BOOST_MASS, angle: L.angle, pts });
        return { me: { id: this.meId, x: L.x, y: L.y, r: mine.r, mass: last.me[3], kills: last.me[4] }, snakes, food: this.food, R: this.R, lb: this.lb, cam: last.cam };
      }
      return { me: null, snakes, food: this.food, R: this.R, lb: this.lb, cam: B.cam };
    }
    close() { this.closed = true; clearInterval(this.ping); try { this.ws.close(); } catch (e) { /* */ } }
  }
  function E_angDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }

  /* ---------- kamera i crtanje ---------- */
  const cam = { x: 0, y: 0, scale: 1 };
  let tileCanvas = null;
  function makeTile() {
    const t = document.createElement('canvas'); t.width = 84; t.height = 146;
    const c = t.getContext('2d');
    c.strokeStyle = 'rgba(90,130,220,0.10)'; c.lineWidth = 2;
    const a = 42 / Math.sqrt(3) * 1.0; // heksagoni
    const hex = (cx, cy) => {
      c.beginPath();
      for (let k = 0; k < 6; k++) { const an = Math.PI / 6 + k * Math.PI / 3; c.lineTo(cx + Math.cos(an) * a * 1.0, cy + Math.sin(an) * a * 1.0); }
      c.closePath(); c.stroke();
    };
    hex(0, 0); hex(84, 0); hex(42, 73); hex(0, 146); hex(84, 146);
    c.fillStyle = 'rgba(120,170,255,0.06)';
    c.beginPath(); c.arc(42, 73, 3, 0, 7); c.fill();
    return t;
  }
  let pattern = null;

  function drawSnake(s, isMe, t, vx0, vy0, vx1, vy1) {
    const P = s.pts; if (!P || !P.length) return;
    const r = s.r;
    // obrezivanje izvan pogleda
    let inView = false;
    for (let i = 0; i < P.length; i += 4) { const p = P[i]; if (p.x > vx0 - r && p.x < vx1 + r && p.y > vy0 - r && p.y < vy1 + r) { inView = true; break; } }
    if (!inView) { const p = P[P.length - 1]; if (!(p.x > vx0 - r && p.x < vx1 + r && p.y > vy0 - r && p.y < vy1 + r)) return; }
    // ravnomjerno uzorkovanje tijela
    const step = Math.max(2.5, r * 0.42);
    const out = [P[0].x, P[0].y];
    let rem = step;
    for (let i = 1; i < P.length; i++) {
      let ax = P[i - 1].x, ay = P[i - 1].y; const bx = P[i].x, by = P[i].y;
      let L = Math.hypot(bx - ax, by - ay);
      while (L >= rem) { const k = rem / L; ax += (bx - ax) * k; ay += (by - ay) * k; L -= rem; out.push(ax, ay); rem = step; }
      rem -= L;
    }
    const n = out.length / 2;
    const h = s.hue;
    if (s.boost) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `hsla(${h},100%,60%,0.10)`;
      ctx.beginPath();
      for (let i = 0; i < n; i += 2) { ctx.moveTo(out[i * 2] + r * 1.7, out[i * 2 + 1]); ctx.arc(out[i * 2], out[i * 2 + 1], r * 1.7, 0, 6.283); }
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    // sjena
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    for (let i = n - 1; i >= 0; i -= 2) { const x = out[i * 2] + r * 0.18, y = out[i * 2 + 1] + r * 0.3; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.283); }
    ctx.fill();
    const c1 = `hsl(${h},85%,56%)`, c2 = `hsl(${h},80%,42%)`, c3 = `hsla(${h},100%,82%,0.55)`;
    for (let i = n - 1; i >= 0; i--) {
      const x = out[i * 2], y = out[i * 2 + 1];
      if (x < vx0 - r || x > vx1 + r || y < vy0 - r || y > vy1 + r) continue;
      ctx.fillStyle = ((i + Math.floor(t * (s.boost ? 14 : 4))) % 6) < 3 ? c1 : c2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
      if (i % 2 === 0) { ctx.fillStyle = c3; ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.3, r * 0.38, 0, 6.283); ctx.fill(); }
    }
    // oči
    const hx = out[0], hy = out[1];
    const a = isMe ? inp.angle : s.angle;
    const ca = Math.cos(s.angle), sa = Math.sin(s.angle);
    for (const side of [-1, 1]) {
      const ex = hx + ca * r * 0.32 - sa * r * 0.48 * side, ey = hy + sa * r * 0.32 + ca * r * 0.48 * side;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex, ey, r * 0.36, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#0b0f1a'; ctx.beginPath(); ctx.arc(ex + Math.cos(a) * r * 0.14, ey + Math.sin(a) * r * 0.14, r * 0.19, 0, 6.283); ctx.fill();
    }
    // ime
    if (!isMe || game.mode !== 'play') {
      ctx.fillStyle = 'rgba(230,240,255,0.85)';
      ctx.font = `600 ${Math.round(13 / cam.scale)}px system-ui,sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(s.name, hx, hy + r + 16 / cam.scale);
    }
  }

  function render(view, dt, t) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#070b14'; ctx.fillRect(0, 0, W, H);
    if (!view) return;
    // kamera
    let tx, ty, r = 10;
    if (view.me) { tx = view.me.x; ty = view.me.y; r = view.me.r; }
    else if (view.cam) { tx = view.cam[0]; ty = view.cam[1]; }
    else if (game.deathAt) { tx = game.deathAt.x; ty = game.deathAt.y; }
    else { const l = game.src.leader ? game.src.leader() : { x: 0, y: 0 }; tx = l.x; ty = l.y; r = 16; }
    const k = view.me ? 1 : Math.min(1, dt * 3);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    const z = Math.max(0.5, Math.min(1.12, 1.12 - (r - 9) * 0.013));
    const targetScale = Math.max(0.45, Math.min(1.5, Math.hypot(W, H) / 1700)) * z;
    cam.scale += (targetScale - cam.scale) * Math.min(1, dt * 2.5);
    const S = cam.scale;
    const vx0 = cam.x - W / 2 / S, vx1 = cam.x + W / 2 / S, vy0 = cam.y - H / 2 / S, vy1 = cam.y + H / 2 / S;

    ctx.setTransform(DPR * S, 0, 0, DPR * S, DPR * (W / 2 - cam.x * S), DPR * (H / 2 - cam.y * S));
    // pozadina
    if (!pattern) { tileCanvas = makeTile(); pattern = ctx.createPattern(tileCanvas, 'repeat'); }
    ctx.fillStyle = pattern; ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    // rub svijeta
    const R = view.R;
    ctx.fillStyle = 'rgba(255,30,70,0.13)';
    ctx.beginPath(); ctx.rect(vx0, vy0, vx1 - vx0, vy1 - vy0); ctx.arc(0, 0, R, 0, 6.283, true); ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,60,90,0.8)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,60,90,0.2)'; ctx.lineWidth = 22;
    ctx.beginPath(); ctx.arc(0, 0, R + 4, 0, 6.283); ctx.stroke();

    // hrana
    const heads = [];
    for (const s of view.snakes) if (s.pts.length) heads.push(s.pts[0].x, s.pts[0].y, s.r);
    ctx.globalCompositeOperation = 'lighter';
    const F = view.food;
    for (let i = 0; i < F.length; i++) {
      const f = F[i];
      if (f.x < vx0 - 30 || f.x > vx1 + 30 || f.y < vy0 - 30 || f.y > vy1 + 30) continue;
      if (game.src.kind === 'online') { // sakrij pojedeno prije nego server javi
        let eaten = false;
        for (let j = 0; j < heads.length; j += 3) { const dx = heads[j] - f.x, dy = heads[j + 1] - f.y; const rr = heads[j + 2] + f.r; if (dx * dx + dy * dy < rr * rr) { eaten = true; break; } }
        if (eaten) continue;
      }
      const pul = 1 + 0.18 * Math.sin(t * 4 + f.x * 0.05 + f.y * 0.03);
      ctx.fillStyle = `hsla(${f.hue},100%,60%,0.22)`;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 2.3 * pul, 0, 6.283); ctx.fill();
      ctx.fillStyle = `hsl(${f.hue},100%,66%)`;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * pul * 0.9, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // zmije (ja zadnji, na vrhu)
    const meId = view.me ? view.me.id : -1;
    let mine = null;
    for (const s of view.snakes) { if (s.id === meId) mine = s; else drawSnake(s, false, t, vx0, vy0, vx1, vy1); }
    if (mine) drawSnake(mine, true, t, vx0, vy0, vx1, vy1);

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // vinjeta pri turbu
    if (view.me && inp.boost) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(255,60,120,0.16)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (game.flash > 0) {
      ctx.fillStyle = `rgba(255,215,106,${game.flash * 0.25})`; ctx.fillRect(0, 0, W, H);
      game.flash = Math.max(0, game.flash - dt * 2.5);
    }
    if (game.mode === 'play' || game.mode === 'dead') drawMinimap(view);
    if (joy.on && game.mode === 'play') {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(joy.ax, joy.ay, JOY_R, 0, 6.283); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath(); ctx.arc(joy.x, joy.y, 22, 0, 6.283); ctx.fill();
    }
  }

  function drawMinimap(view) {
    const mr = isTouch ? 46 : 58;
    const mx = W - mr - 14, my = H - mr - 14;
    ctx.fillStyle = 'rgba(10,16,30,0.6)'; ctx.strokeStyle = 'rgba(255,80,110,0.5)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, 6.283); ctx.fill(); ctx.stroke();
    const k = mr / view.R;
    if (view.lb && view.lb.dots) {
      ctx.fillStyle = 'rgba(255,215,106,0.85)';
      for (const d of view.lb.dots) { ctx.beginPath(); ctx.arc(mx + d[0] * k, my + d[1] * k, 2.2, 0, 6.283); ctx.fill(); }
    }
    const p = view.me || cam;
    ctx.fillStyle = '#5dffb0';
    ctx.beginPath(); ctx.arc(mx + p.x * k, my + p.y * k, 3.5, 0, 6.283); ctx.fill();
  }

  /* ---------- HUD ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let hudT = 0;
  function updateHud(view, dt) {
    hudT -= dt; if (hudT > 0) return; hudT = 0.25;
    if (!view || !view.lb) return;
    const lb = view.lb;
    $('lbList').innerHTML = lb.list.map((s, i) =>
      `<li class="${s.me ? 'me' : ''}"><span>${i + 1}.</span><span class="n">${esc(s.name)}</span><span class="p">${s.pct.toFixed(1)}%</span></li>`).join('');
    $('lbCount').textContent = (game.src.kind === 'online' && lb.humans != null ? `👤${lb.humans} · ` : '') + lb.count + ' živih';
    const mineEl = $('lbMine');
    if (view.me && lb.myRank > 10) { mineEl.style.display = ''; mineEl.textContent = `${lb.myRank}. Ti – ${lb.myPct.toFixed(2)}%`; }
    else mineEl.style.display = 'none';
    if (view.me) {
      $('stats').innerHTML = `Volumen <b>${Math.floor(view.me.mass)}</b><br>Rang <b>#${lb.myRank || '-'}</b> / ${lb.count} · Udio <b>${(lb.myPct || 0).toFixed(1)}%</b><br>Pobjede <b>${view.me.kills}</b>`;
      game.checkMilestones(view.me, lb);
    }
  }
  let toastTimer = null;
  function toast(html, ms) {
    const el = $('toast'); el.innerHTML = html; el.style.opacity = 1;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.style.opacity = 0; }, ms || 1800);
  }

  /* ---------- rekordi (Hall of Fame) ---------- */
  function hofAdd(list, e) {
    const i = list.findIndex((x) => x.name === e.name);
    if (i >= 0) { if (list[i].pct >= e.pct) return list; list.splice(i, 1); }
    list.push(e); list.sort((a, b) => b.pct - a.pct);
    return list.slice(0, 10);
  }
  let hofTab = 'off', onlineHof = [];
  function renderHof() {
    const list = hofTab === 'off' ? store.get('gn_hof_off', []) : onlineHof;
    $('hofList').innerHTML = list.length ? list.map((e, i) =>
      `<li><span>${i + 1}.</span><span class="n">${esc(e.name)}</span><span class="m">${Math.round(e.mass)} vol</span><span class="p">${e.pct.toFixed(1)}%</span></li>`).join('')
      : `<li class="empty">${hofTab === 'off' ? 'Još nema rekorda – budi prvi!' : 'Odigraj online da vidiš rekorde.'}</li>`;
    $('tabOff').classList.toggle('act', hofTab === 'off'); $('tabOn').classList.toggle('act', hofTab === 'on');
  }
  $('tabOff').onclick = () => { hofTab = 'off'; renderHof(); };
  $('tabOn').onclick = () => { hofTab = 'on'; renderHof(); fetchOnlineHof(); };

  /* ---------- poslužitelj ---------- */
  const sameOriginServer = /^https?:$/.test(location.protocol);
  let serverOk = false;
  const PLAY_URL = 'https://nifurdi.github.io/WormAj/';   // javna online igra (GitHub Pages)
  const PUBLIC_WS = 'p2p';                                  // bez poslužitelja: igrači preko javnog posrednika
  // ako okruženje (npr. Claude kartica) zabrani spajanje, odmah ponudi otvaranje u pregledniku
  document.addEventListener('securitypolicyviolation', (e) => {
    if (/connect-src|default-src/.test(e.violatedDirective || e.effectiveDirective || '') && game.pendingOnline) {
      if (game.online) game.online.close();
      game.onDisconnect(false);
    }
  });
  function defaultWs() { return serverOk ? (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host : PUBLIC_WS; }
  function httpFromWs(u) { return u.replace(/^ws/, 'http'); }
  function fetchOnlineHof() {
    const srv = $('srv').value.trim() || defaultWs();
    if (!srv || srv === 'p2p') return;
    fetch(httpFromWs(srv) + '/api/hof').then((r) => r.json()).then((l) => { onlineHof = l; if (hofTab === 'on') renderHof(); }).catch(() => {});
  }
  $('srv').value = store.get('gn_srv', '');
  if (sameOriginServer) {
    fetch('/api/hof').then((r) => { if (!r.ok) throw 0; return r.json(); }).then((l) => { serverOk = true; onlineHof = l; renderHof(); }).catch(() => {});
  }

  /* ---------- igra ---------- */
  const game = {
    mode: 'menu', src: null, backdrop: null, deathAt: null, flash: 0,
    name: store.get('gn_name', ''), hue: Math.floor(Math.random() * 360),
    streak: 0, lastKillT: 0, prevMass: 0, mile: null,

    init() {
      this.backdrop = new Offline();
      this.src = this.backdrop;
      $('name').value = this.name;
      renderHof();
      $('playOff').onclick = () => this.startOffline();
      $('playOn').onclick = () => this.startOnline();
      $('again').onclick = () => this.again();
      $('toMenu').onclick = () => this.toMenu();
    },
    readName() {
      const n = ($('name').value || '').trim().slice(0, 16) || 'Igrač' + Math.floor(Math.random() * 900 + 100);
      this.name = n; store.set('gn_name', n); return n;
    },
    resetLife() {
      this.deathAt = null; this.streak = 0; this.prevMass = 0;
      this.mile = { top1: false, mass: 0 };
      $('stats').innerHTML = '';
    },
    startOffline() {
      this.readName();
      if (this.src !== this.backdrop) { this.src.close(); this.src = this.backdrop; }
      this.resetLife();
      this.src.join(this.name, this.hue);
      this.show('play');
    },
    startOnline() {
      this.readName();
      let url = $('srv').value.trim();
      if (!url) {
        url = defaultWs();
      }
      if (url !== 'p2p' && !/^wss?:\/\//.test(url)) url = url.replace(/^https?:\/\//, (m) => (m === 'https://' ? 'wss://' : 'ws://'));
      if (url !== 'p2p' && !/^wss?:\/\//.test(url)) url = 'wss://' + url;
      if ($('srv').value.trim()) store.set('gn_srv', $('srv').value.trim());
      $('conn').innerHTML = 'Spajanje…<br><small style="color:#8ea2c8">Tražim ostale igrače…</small>'; $('conn').classList.remove('hidden');
      try { this.online = new Online(url); } catch (e) { this.onDisconnect(false); return; }
      clearTimeout(this.connTimer);
      this.connTimer = setTimeout(() => { if (this.pendingOnline) { this.online.close(); this.onDisconnect(false); } }, 60000);
      this.pendingOnline = true;
    },
    onConnected() {
      if (!this.pendingOnline) return;
      this.pendingOnline = false;
      $('conn').classList.add('hidden');
      this.src = this.online;
      this.resetLife();
      this.src.join(this.name, this.hue);
      this.show('play');
    },
    onDisconnect(wasReady) {
      $('conn').classList.add('hidden');
      this.pendingOnline = false;
      if (this.src && this.src.kind === 'online') { this.src.close(); this.src = this.backdrop; }
      this.show('menu');
      if (!wasReady && !serverOk) {
        // npr. unutar Claude kartice spajanje nije dopušteno – ponudi otvaranje u pregledniku
        $('conn').innerHTML = '<div style="text-align:center;max-width:280px"><b>Online se igra u pregledniku</b><br>'
          + '<small style="color:#8ea2c8">Ovdje spajanje na server nije dopušteno.</small><br><br>'
          + '<a href="' + PLAY_URL + '" target="_blank" rel="noopener" style="display:block;padding:13px;border-radius:12px;background:linear-gradient(135deg,#59c3ff,#7d8bff);color:#06101c;font-weight:800;text-decoration:none">🌐 Otvori online igru</a>'
          + '<div style="margin-top:8px;font-size:12px;color:#8ea2c8;user-select:text">' + PLAY_URL.replace('https://', '') + '</div>'
          + '<button id="connX" style="margin-top:10px;background:none;border:0;color:#cfe0ff;font-size:14px;padding:8px;cursor:pointer">Zatvori</button></div>';
        $('conn').classList.remove('hidden');
        $('connX').onclick = () => $('conn').classList.add('hidden');
        return;
      }
      toast(wasReady ? 'Veza s poslužiteljem prekinuta' : 'Ne mogu se spojiti na poslužitelj', 2600);
    },
    again() {
      this.resetLife();
      this.src.join(this.name, this.hue);
      this.show('play');
    },
    toMenu() {
      if (this.src.kind === 'online') { this.src.close(); this.src = this.backdrop; }
      this.deathAt = null;
      renderHof(); fetchOnlineHof();
      this.show('menu');
    },
    show(mode) {
      this.mode = mode;
      $('menu').classList.toggle('hidden', mode !== 'menu');
      $('dead').classList.toggle('hidden', mode !== 'dead');
      $('hud').classList.toggle('hidden', mode === 'menu');
    },
    onKill(victim, vmass) {
      const now = performance.now();
      this.streak = now - this.lastKillT < 6000 ? this.streak + 1 : 1;
      this.lastKillT = now;
      const words = ['', '', 'DVOSTRUKO!', 'TROSTRUKO!', 'NEZAUSTAVLJIV!', 'LEGENDA!'];
      const big = this.streak >= 2 ? `<span style="color:#ff6b9a">${words[Math.min(5, this.streak)]}</span><br>` : '';
      toast(`${big}🏆 ${esc(victim)} se zabio u tebe!<small>+${vmass || ''} volumena za pokupiti</small>`, 2200);
      this.flash = 1; sKill();
      if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) { /* */ }
    },
    onDeath(d) {
      sDie();
      if (navigator.vibrate) try { navigator.vibrate([80, 40, 120]); } catch (e) { /* */ }
      this.deathAt = { x: d.x, y: d.y };
      const why = d.reason === 'wall' ? 'Udario si u rub svijeta.'
        : d.reason === 'head' ? `Zaletio si se glavom u glavu igrača ${d.killer}.`
          : `Zabio si se glavom u tijelo igrača ${d.killer}.`;
      $('deadTitle').textContent = d.reason === 'wall' ? 'Bum!' : 'Pojeden si!';
      $('deadWhy').textContent = why;
      $('dMass').textContent = Math.round(d.peakMass);
      $('dPct').textContent = (d.peakPct || 0).toFixed(1) + '%';
      $('dKills').textContent = d.kills;
      const best = store.get('gn_best', 0);
      const rec = d.peakMass > best;
      if (rec) store.set('gn_best', Math.round(d.peakMass));
      $('dRec').classList.toggle('hidden', !rec);
      if (this.src.kind === 'offline') {
        store.set('gn_hof_off', hofAdd(store.get('gn_hof_off', []), { name: this.name, pct: d.peakPct || 0, mass: d.peakMass, kills: d.kills }));
      }
      setTimeout(() => { if (this.mode === 'play') this.show('dead'); }, 1100);
    },
    setOnlineHof(l) { onlineHof = l; if (this.mode === 'menu' && hofTab === 'on') renderHof(); },
    checkMilestones(me, lb) {
      if (!this.mile) return;
      if (lb.myRank === 1 && !this.mile.top1 && lb.count > 3) { this.mile.top1 = true; toast('👑 Ti si #1 na mapi!', 2200); sMile(); }
      const steps = [100, 250, 500, 1000, 2000, 4000];
      for (const s of steps) if (me.mass >= s && this.mile.mass < s) { this.mile.mass = s; toast(`✨ ${s} volumena!`, 1500); sMile(); }
    },
  };

  /* ---------- glavna petlja ---------- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    inp.angle = currentAngle();
    // pozadinski offline svijet uvijek živi u izborniku
    if (game.src !== game.backdrop && game.mode === 'menu') game.backdrop.update(dt);
    game.src.update(dt);
    const view = game.src.view();
    if (view && view.me) {
      if (view.me.mass > game.prevMass + 0.4 && game.prevMass > 0) sEat();
      game.prevMass = view.me.mass;
    }
    if (window.__gnDbg && view && view.me) window.__gnDbg.push([now, view.me.x, view.me.y]);
    render(view, dt, now / 1000);
    if (game.mode !== 'menu') updateHud(view, dt);
    requestAnimationFrame(frame);
  }
  game.init();
  window.WormAjGame = game; // za testove
  requestAnimationFrame(frame);
})();
