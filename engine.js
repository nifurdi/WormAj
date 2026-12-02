/* GameNik – zajednički game engine (koristi ga i preglednik i Node server) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CFG = {
    WORLD_R: 2600,
    FOOD_TARGET: 1300,
    FOOD_MAX: 3800,
    START_MASS: 12,
    SPEED: 175,
    BOOST_SPEED: 360,
    BOOST_COST: 9,
    MIN_BOOST_MASS: 16,
    TURN: 10.5,
    CELL: 80,
    DROP_TTL: 50,
    MAX_SEGS: 420,
  };

  const BOT_NAMES = [
    'Glista', 'Mrvica', 'Zmajko', 'Brzi', 'Pužić', 'Ljigavac', 'Kobra', 'Neonka', 'Žderač', 'Vrtlog',
    'Kajmak', 'Šiljo', 'Kapetan', 'Bjelica', 'Lizalica', 'Grom', 'Mungos', 'Ćevap', 'Piksel', 'Luda',
    'Repić', 'Turbo', 'Gutljaj', 'Klupko', 'Pegica', 'Nemirko', 'Komet', 'Bubica', 'Fantom', 'Žgoljo',
  ];

  const TAU = Math.PI * 2;
  const angDiff = (a, b) => {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  };
  const radiusOf = (m) => Math.min(44, 7 + Math.sqrt(m) * 0.9);
  const lengthOf = (m) => 40 + 14 * Math.pow(m, 0.65);
  const spacingOf = (r) => Math.max(4, r * 0.5);
  const segCountOf = (m) => {
    const r = radiusOf(m);
    return Math.max(4, Math.min(CFG.MAX_SEGS, Math.round(lengthOf(m) / spacingOf(r))));
  };
  const foodR = (v) => Math.min(16, 3.5 + v * 1.3);
  const gkey = (cx, cy) => ((cx + 1024) << 11) | (cy + 1024);

  class Engine {
    constructor(opts) {
      opts = opts || {};
      this.R = CFG.WORLD_R;
      this.snakes = new Map();
      this.food = [];
      this.nextId = 1;
      this.time = 0;
      this.botTarget = opts.bots != null ? opts.bots : 15;
      this.botTimer = 0;
      this.grid = new Map();
      this.fgrid = new Map();
      this.events = [];
      this.pctTimer = 0;
      this.totalMass = 1;
      for (let i = 0; i < CFG.FOOD_TARGET; i++) this.spawnFood();
      // ispuni botove odmah
      for (let i = 0; i < this.botTarget; i++) this.addBot();
      this.buildGrid();
    }

    randPoint(frac) {
      const a = Math.random() * TAU;
      const d = Math.sqrt(Math.random()) * this.R * frac;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d };
    }

    spawnFood(x, y, v, ttl, hue) {
      if (x == null) {
        const p = this.randPoint(0.97);
        x = p.x; y = p.y;
      }
      if (v == null) v = Math.random() < 0.08 ? 3 + Math.random() * 2 : 0.8 + Math.random() * 1.4;
      this.food.push({
        x, y, v, r: foodR(v),
        hue: hue != null ? hue : Math.floor(Math.random() * 360),
        ttl: ttl || 0,
      });
    }

    addBot() {
      const used = new Set([...this.snakes.values()].map((x) => x.name));
      const free = BOT_NAMES.filter((n) => !used.has(n));
      const pool = free.length ? free : BOT_NAMES;
      const name = pool[Math.floor(Math.random() * pool.length)];
      const s = this.addSnake(name, true);
      // botovi startaju različite veličine da svijet bude živ
      s.mass = CFG.START_MASS + Math.random() * Math.random() * 160;
      return s;
    }

    addSnake(name, bot, hue) {
      const id = this.nextId++;
      const p = this.safeSpawn();
      const angle = Math.atan2(-p.y, -p.x) + (Math.random() - 0.5) * 1.5;
      const s = {
        id, name: String(name || 'Igrač').slice(0, 16), bot: !!bot,
        hue: hue != null ? hue : Math.floor(Math.random() * 360),
        alive: true, mass: CFG.START_MASS, r: radiusOf(CFG.START_MASS),
        angle, target: angle, boost: false, wantBoost: false,
        segs: [], path: [], kills: 0, dropAcc: 0,
        peakPct: 0, peakMass: CFG.START_MASS, born: this.time,
        bbox: [0, 0, 0, 0],
        ai: bot ? {
          t: 0, skill: 0.45 + Math.random() * 0.55, aggr: Math.random(),
          wander: Math.random() * TAU,
        } : null,
      };
      const L = lengthOf(s.mass) + 20;
      for (let d = L; d >= 0; d -= 4) {
        s.path.push({ x: p.x - Math.cos(angle) * d, y: p.y - Math.sin(angle) * d });
      }
      this.rebuildSegs(s);
      this.snakes.set(id, s);
      return s;
    }

    safeSpawn() {
      let best = null, bestD = -1;
      for (let k = 0; k < 25; k++) {
        const p = this.randPoint(0.72);
        let minD = 1e9;
        for (const s of this.snakes.values()) {
          if (!s.alive) continue;
          for (let i = 0; i < s.segs.length; i += 3) {
            const g = s.segs[i];
            const d = (g.x - p.x) ** 2 + (g.y - p.y) ** 2;
            if (d < minD) minD = d;
          }
        }
        if (minD > 400 * 400) return p;
        if (minD > bestD) { bestD = minD; best = p; }
      }
      return best || { x: 0, y: 0 };
    }

    setInput(id, angle, boost) {
      const s = this.snakes.get(id);
      if (!s || !s.alive) return;
      if (typeof angle === 'number' && isFinite(angle)) s.target = angle;
      s.wantBoost = !!boost;
    }

    removeSnake(id) { this.snakes.delete(id); }

    rebuildSegs(s) {
      const p = s.path, segs = s.segs;
      const n = segCountOf(s.mass), spc = spacingOf(s.r);
      let cnt = 0;
      const put = (x, y) => {
        if (segs[cnt]) { segs[cnt].x = x; segs[cnt].y = y; } else segs[cnt] = { x, y };
        cnt++;
      };
      const h = p[p.length - 1];
      put(h.x, h.y);
      let remain = spc, cut = 0;
      for (let i = p.length - 1; i > 0; i--) {
        let ax = p[i].x, ay = p[i].y;
        const bx = p[i - 1].x, by = p[i - 1].y;
        let L = Math.hypot(bx - ax, by - ay);
        let done = false;
        while (L >= remain) {
          const k = remain / L;
          ax += (bx - ax) * k; ay += (by - ay) * k; L -= remain;
          put(ax, ay);
          remain = spc;
          if (cnt >= n) { done = true; break; }
        }
        if (done) { cut = i - 1; break; }
        remain -= L;
      }
      if (cut > 2) p.splice(0, cut - 2);
      while (cnt < n) { const t = segs[cnt - 1]; put(t.x, t.y); }
      segs.length = cnt;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i < cnt; i++) {
        const g = segs[i];
        if (g.x < x0) x0 = g.x; if (g.x > x1) x1 = g.x;
        if (g.y < y0) y0 = g.y; if (g.y > y1) y1 = g.y;
      }
      const r = s.r;
      s.bbox[0] = x0 - r; s.bbox[1] = y0 - r; s.bbox[2] = x1 + r; s.bbox[3] = y1 + r;
    }

    move(s, dt) {
      s.r = radiusOf(s.mass);
      const maxTurn = (CFG.TURN / (1 + (s.r - 9) / 55)) * dt;
      const d = angDiff(s.angle, s.target);
      s.angle += Math.max(-maxTurn, Math.min(maxTurn, d));
      s.boost = s.wantBoost && s.mass > CFG.MIN_BOOST_MASS;
      const sp = (s.boost ? CFG.BOOST_SPEED : CFG.SPEED) * dt;
      const h = s.path[s.path.length - 1];
      s.path.push({ x: h.x + Math.cos(s.angle) * sp, y: h.y + Math.sin(s.angle) * sp });
      if (s.boost) {
        const cost = CFG.BOOST_COST * dt * (1 + s.mass / 900);
        s.mass -= cost;
        s.dropAcc += cost * 0.75;
        if (s.dropAcc >= 1.2) {
          const t = s.segs[s.segs.length - 1];
          this.spawnFood(t.x + (Math.random() - 0.5) * 8, t.y + (Math.random() - 0.5) * 8, s.dropAcc, CFG.DROP_TTL, s.hue);
          s.dropAcc = 0;
        }
      }
      this.rebuildSegs(s);
    }

    buildGrid() {
      const grid = this.grid;
      for (const c of grid.values()) c.length = 0;
      if (grid.size > 6000) grid.clear();
      const C = CFG.CELL;
      for (const s of this.snakes.values()) {
        if (!s.alive) continue;
        const segs = s.segs;
        for (let i = 0; i < segs.length; i++) {
          const k = gkey(Math.floor(segs[i].x / C), Math.floor(segs[i].y / C));
          let c = grid.get(k);
          if (!c) { c = []; grid.set(k, c); }
          c.push(s, i);
        }
      }
    }

    buildFoodGrid() {
      const grid = this.fgrid;
      for (const c of grid.values()) c.length = 0;
      if (grid.size > 6000) grid.clear();
      const C = CFG.CELL;
      const f = this.food;
      for (let i = 0; i < f.length; i++) {
        const k = gkey(Math.floor(f[i].x / C), Math.floor(f[i].y / C));
        let c = grid.get(k);
        if (!c) { c = []; grid.set(k, c); }
        c.push(i);
      }
    }

    // vraća prvi sudar (zmija, indeks) unutar radijusa oko točke, ignorira 'self'
    hitAt(x, y, rad, self, selfSkip, bodyK) {
      if (bodyK == null) bodyK = 1;
      const C = CFG.CELL;
      const reach = rad + 46;
      const cx0 = Math.floor((x - reach) / C), cx1 = Math.floor((x + reach) / C);
      const cy0 = Math.floor((y - reach) / C), cy1 = Math.floor((y + reach) / C);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const c = this.grid.get(gkey(cx, cy));
          if (!c) continue;
          for (let j = 0; j < c.length; j += 2) {
            const o = c[j], i = c[j + 1];
            if (!o.alive) continue;
            if (o === self && (selfSkip == null || i < selfSkip)) continue;
            const g = o.segs[i];
            if (!g) continue;
            const rr = rad + o.r * bodyK;
            const dx = g.x - x, dy = g.y - y;
            if (dx * dx + dy * dy < rr * rr) return { o, i };
          }
        }
      }
      return null;
    }

    kill(s, killer, reason) {
      if (!s.alive) return;
      s.alive = false;
      const total = s.mass * 0.85 + 3;
      const segs = s.segs;
      const count = Math.max(4, Math.min(segs.length * 2, Math.ceil(total / 2.2)));
      const per = total / count;
      for (let k = 0; k < count; k++) {
        const g = segs[Math.floor((k / count) * segs.length)];
        const j = s.r * 0.9;
        this.spawnFood(g.x + (Math.random() - 0.5) * j * 2, g.y + (Math.random() - 0.5) * j * 2,
          per * (0.7 + Math.random() * 0.6), CFG.DROP_TTL * 1.5, (s.hue + (Math.random() - 0.5) * 40 + 360) % 360);
      }
      if (killer) {
        killer.kills++;
        this.events.push({ t: 'kill', id: killer.id, victim: s.name, vmass: Math.round(s.mass) });
      }
      this.events.push({
        t: 'death', id: s.id, bot: s.bot, name: s.name,
        killer: killer ? killer.name : null, reason: reason || (killer ? 'body' : 'wall'),
        mass: Math.round(s.mass), peakMass: Math.round(s.peakMass), peakPct: s.peakPct,
        kills: s.kills, x: s.segs[0].x, y: s.segs[0].y,
        life: this.time - s.born,
      });
    }

    collisions() {
      // Pravedna pravila (jednaka za ljude i botove):
      //  - smrt samo kad se glava stvarno preklopi s tuđim tijelom (vidljiv dodir, ~20 % preklapanja)
      //  - tko se glavom zabije u tuđe tijelo – gine on, nikad onaj u koga je udario
      //  - glava u glavu: gine onaj tko se zaletio; ako su išli ravno jedan u drugog – oba
      const dead = new Map();
      const mark = (v, k, why) => { if (!dead.has(v)) dead.set(v, [k, why]); };
      const R = this.R;
      for (const s of this.snakes.values()) {
        if (!s.alive) continue;
        const h = s.segs[0];
        if (h.x * h.x + h.y * h.y > (R - s.r * 0.5) ** 2) { mark(s, null, 'wall'); continue; }
        const hit = this.hitAt(h.x, h.y, s.r * 0.8, s, null, 0.8);
        if (!hit) continue;
        const o = hit.o;
        if (hit.i <= 3) {
          const oh = o.segs[0];
          const dA = Math.cos(angDiff(s.angle, Math.atan2(oh.y - h.y, oh.x - h.x)));
          const dB = Math.cos(angDiff(o.angle, Math.atan2(h.y - oh.y, h.x - oh.x)));
          if (dA > dB + 0.3) mark(s, o, 'head');
          else if (dB > dA + 0.3) mark(o, s, 'head');
          else { mark(s, o, 'head'); mark(o, s, 'head'); }
        } else {
          mark(s, o, 'body');
        }
      }
      for (const [s, [k, why]] of dead) this.kill(s, k, why);
    }

    eat() {
      this.buildFoodGrid();
      const f = this.food, C = CFG.CELL;
      let eaten = 0;
      for (const s of this.snakes.values()) {
        if (!s.alive) continue;
        const h = s.segs[0];
        const reach = s.r + 50;
        const cx0 = Math.floor((h.x - reach) / C), cx1 = Math.floor((h.x + reach) / C);
        const cy0 = Math.floor((h.y - reach) / C), cy1 = Math.floor((h.y + reach) / C);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cy = cy0; cy <= cy1; cy++) {
            const c = this.fgrid.get(gkey(cx, cy));
            if (!c) continue;
            for (const idx of c) {
              const p = f[idx];
              if (p.v < 0) continue;
              const dx = h.x - p.x, dy = h.y - p.y;
              const d = Math.hypot(dx, dy);
              if (d < s.r + p.r + 3) {
                s.mass += p.v; p.v = -1; eaten++;
                if (!s.bot) s.ate = (s.ate || 0) + 1;
              } else if (d < s.r + 45) {
                const k = Math.min(1, 7 / d);
                p.x += dx * k; p.y += dy * k;
              }
            }
          }
        }
      }
      if (eaten) this.food = f.filter((p) => p.v >= 0);
    }

    think(s, dt) {
      const ai = s.ai;
      ai.t -= dt;
      if (ai.t > 0) return;
      const dtk = 0.05 + (1 - ai.skill) * 0.12 + Math.random() * 0.04;
      ai.t = dtk;
      const h = s.segs[0], r = s.r;
      ai.escape = (ai.escape || 0) - dtk;
      ai.chk = (ai.chk || 0) - dtk;
      if (ai.chk <= 0) {
        if (ai.px != null && Math.hypot(h.x - ai.px, h.y - ai.py) < 220 && ai.escape <= 0) {
          ai.escape = 1.6;
          const toC = Math.atan2(-h.y, -h.x);
          ai.escapeA = Math.hypot(h.x, h.y) > this.R * 0.5 ? toC + (Math.random() - 0.5) : Math.random() * TAU;
        }
        ai.px = h.x; ai.py = h.y; ai.chk = 2.5;
      }
      let goal = null, boost = false;

      // lov: presijeci put manjoj zmiji
      if (ai.aggr > 0.35 && s.mass > 25 && !(ai.escape > 0)) {
        let best = null, bd = 420 * 420;
        for (const o of this.snakes.values()) {
          if (o === s || !o.alive || o.mass > s.mass * 1.4) continue;
          const g = o.segs[0];
          const d = (g.x - h.x) ** 2 + (g.y - h.y) ** 2;
          if (d < bd) { bd = d; best = o; }
        }
        if (best) {
          const g = best.segs[0];
          const lead = 60 + best.r * 6;
          const px = g.x + Math.cos(best.angle) * lead, py = g.y + Math.sin(best.angle) * lead;
          goal = Math.atan2(py - h.y, px - h.x);
          boost = s.mass > 40 && bd < 260 * 260 && Math.random() < ai.aggr;
        }
      }
      // hrana
      const turnR = CFG.SPEED / (CFG.TURN / (1 + (r - 9) / 55));
      if (goal === null && ai.escape > 0) { goal = ai.escapeA; }
      if (goal === null) {
        let best = null, bs = 0;
        const f = this.food;
        for (let i = 0; i < f.length; i++) {
          const p = f[i];
          const dx = p.x - h.x, dy = p.y - h.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 520 * 520) continue;
          const d = Math.sqrt(d2);
          const off = Math.abs(angDiff(s.angle, Math.atan2(dy, dx)));
          if (d < turnR * 2.2 && Math.sin(off) * d < turnR * 1.1 && off > 0.35) continue;
          const facing = Math.cos(off);
          const sc = (p.v / (d + 40)) * (0.55 + 0.45 * facing);
          if (sc > bs) { bs = sc; best = p; }
        }
        if (best) goal = Math.atan2(best.y - h.y, best.x - h.x);
      }
      if (goal === null) {
        ai.wander += (Math.random() - 0.5) * 0.6;
        const toC = Math.atan2(-h.y, -h.x);
        goal = Math.hypot(h.x, h.y) > this.R * 0.6 ? toC : ai.wander;
      }
      // izbjegavanje
      const look = (r * 3 + 60 + (s.boost ? 90 : 0)) * (0.6 + ai.skill * 0.6);
      if (!this.safeDir(s, goal, look)) {
        const offs = [0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2, 2.9];
        let chosen = null, bestDiff = 1e9;
        for (const off of offs) {
          const a = s.angle + off;
          if (this.safeDir(s, a, look)) {
            const dd = Math.abs(angDiff(a, goal));
            if (dd < bestDiff) { bestDiff = dd; chosen = a; }
          }
        }
        goal = chosen !== null ? chosen : s.angle + Math.PI * 0.9;
        boost = false;
      }
      s.target = goal;
      s.wantBoost = boost;
    }

    safeDir(s, a, look) {
      const h = s.segs[0];
      const ca = Math.cos(a), sa = Math.sin(a);
      const lim = (this.R - s.r * 2 - 30) ** 2;
      for (const f of [0.35, 0.7, 1]) {
        const x = h.x + ca * look * f, y = h.y + sa * look * f;
        if (x * x + y * y > lim) return false;
        if (this.hitAt(x, y, s.r + 14, s, null)) return false;
      }
      return true;
    }

    step(dt) {
      this.time += dt;
      this.events = [];
      // botovi
      let bots = 0;
      for (const s of this.snakes.values()) if (s.bot && s.alive) bots++;
      this.botTimer -= dt;
      if (bots < this.botTarget && this.botTimer <= 0) { this.addBot(); this.botTimer = 0.5; }

      for (const s of this.snakes.values()) if (s.alive && s.bot) this.think(s, dt);
      for (const s of this.snakes.values()) if (s.alive) this.move(s, dt);
      this.buildGrid();
      this.collisions();
      this.eat();

      // hrana: istek i dopuna
      let natural = 0, expired = false;
      for (const p of this.food) {
        if (p.ttl > 0) { p.ttl -= dt; if (p.ttl <= 0) { p.v = -1; expired = true; } } else natural++;
      }
      if (expired) this.food = this.food.filter((p) => p.v >= 0);
      if (this.food.length > CFG.FOOD_MAX) this.food.splice(0, this.food.length - CFG.FOOD_MAX);
      for (let k = 0; k < 12 && natural < CFG.FOOD_TARGET; k++, natural++) this.spawnFood();

      for (const [id, s] of this.snakes) if (!s.alive) this.snakes.delete(id);

      // postoci
      this.pctTimer -= dt;
      if (this.pctTimer <= 0) {
        this.pctTimer = 0.25;
        let total = 0;
        for (const s of this.snakes.values()) total += s.mass;
        this.totalMass = Math.max(1, total);
        for (const s of this.snakes.values()) {
          const pct = (s.mass / this.totalMass) * 100;
          if (pct > s.peakPct) s.peakPct = pct;
          if (s.mass > s.peakMass) s.peakMass = s.mass;
        }
      }
      return this.events;
    }

    leaderboard() {
      const arr = [...this.snakes.values()].filter((s) => s.alive).sort((a, b) => b.mass - a.mass);
      let total = 0;
      for (const s of arr) total += s.mass;
      total = Math.max(1, total);
      return {
        total, count: arr.length,
        list: arr.map((s, i) => ({ id: s.id, name: s.name, bot: s.bot, rank: i + 1, pct: (s.mass / total) * 100, mass: s.mass })),
      };
    }
  }

  return { Engine, CFG, radiusOf, BOT_NAMES };
});
