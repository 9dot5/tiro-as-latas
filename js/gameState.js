// gameState: the rules of Tiro às Latas. Deterministic for a given seed and sequence of update(dt) calls.
// No DOM here: it only changes numbers and pushes events that the renderer and the audio read.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};

  const CFG = {
    roundMs: 30000,
    columns: [386, 640, 894],
    plankTops: [232, 404, 576],          // row 0 is the top shelf
    booth: { left: 240, right: 1040, top: 60, bottom: 592 },
    grip: { x: 790, y: 620 },
    head: { halfW: 60, top: 158, bottom: 4 },   // hit box around (x, plank)
    batPad: { x: 24, y: 20 },             // the bat forgives more
    awpCooldownMs: 700,
    riseMs: 150,
    fallMs: 150,
    hitMs: 480,
    overtimeMs: 10000,
    hostagePenaltyMs: 3000,
    balloonTimeMs: 3000,
    slowmoMs: 4000,
    slowmoScale: 0.5,
    goldenTimeMs: 2000,
    doubleMs: 5000,
    comboSteps: [5, 10, 15],              // x2, x3, FEVER (x4)
    basePoints: { normal: 100, armored: 150, golden: 250 },
    armorBreakPoints: 25,
    headshotBonus: 50,
    collateralBonus: 200,
    awpRowMult: [3, 2, 1],
    hitstopMs: { bat: 50, awp: 90 },
  };

  // CS-style ranks, lowest first; min = score needed. Calibrated with simulated players (tests/calibrate.js):
  // a casual bat-only player lands around Silver Elite, a steady one around Master Guardian I.
  const RANKS = [
    ['Silver I', 0], ['Silver II', 800], ['Silver III', 1600], ['Silver IV', 2400], ['Silver Elite', 3200],
    ['Silver Elite Master', 4000], ['Gold Nova I', 5200], ['Gold Nova II', 6800], ['Gold Nova III', 8600],
    ['Gold Nova Master', 11000], ['Master Guardian I', 13500], ['Master Guardian II', 16500],
    ['Master Guardian Elite', 20000], ['Distinguished Master Guardian', 24000], ['Legendary Eagle', 28500],
    ['Legendary Eagle Master', 33000], ['Supreme Master First Class', 39000], ['Global Elite', 48000],
  ].map(([name, min], index) => ({ name, min, index }));

  function rankFor(score) {
    let r = RANKS[0];
    for (const rank of RANKS) if (score >= rank.min) r = rank;
    return r;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Where the AWP barrel ends when aiming at p (same geometry the renderer draws).
  function aimAngle(p) {
    return clamp(Math.atan2(p.x - CFG.grip.x, CFG.grip.y - p.y) * 180 / Math.PI, -75, 75);
  }
  function along(deg, len) {
    const r = deg * Math.PI / 180;
    return { x: CFG.grip.x + len * Math.sin(r), y: CFG.grip.y - len * Math.cos(r) };
  }
  const muzzleFor = p => along(aimAngle(p), 151);
  const batStartFor = p => along(aimAngle(p), 61);

  function boxOf(t, pad) {
    const y = CFG.plankTops[t.row];
    const px = pad ? pad.x : 0, py = pad ? pad.y : 0;
    return {
      x0: t.x - CFG.head.halfW - px, x1: t.x + CFG.head.halfW + px,
      y0: y - CFG.head.top - py, y1: y + CFG.head.bottom + py,
    };
  }
  const inBox = (b, p) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;

  // Does the segment a->b cross box? (slab method)
  function segmentHitsBox(a, b, box) {
    let t0 = 0, t1 = 1;
    const d = { x: b.x - a.x, y: b.y - a.y };
    for (const [p, dp, lo, hi] of [[a.x, d.x, box.x0, box.x1], [a.y, d.y, box.y0, box.y1]]) {
      if (Math.abs(dp) < 1e-9) {
        if (p < lo || p > hi) return false;
      } else {
        let u0 = (lo - p) / dp, u1 = (hi - p) / dp;
        if (u0 > u1) [u0, u1] = [u1, u0];
        t0 = Math.max(t0, u0);
        t1 = Math.min(t1, u1);
        if (t0 > t1) return false;
      }
    }
    return true;
  }

  class Game {
    constructor(opts) {
      this.cfg = CFG;
      this.events = [];
      this.phase = 'idle';
      this.setSeed(opts && opts.seed);
      this.reset();
    }

    setSeed(seed) {
      this.seed = seed == null ? (Math.random() * 4294967296) >>> 0 : seed >>> 0;
      this.rng = mulberry32(this.seed);
    }

    reset() {
      this.score = 0;
      this.combo = 0;
      this.maxCombo = 0;
      this.comboLevel = 0;
      this.timeLeft = CFG.roundMs;
      this.elapsed = 0;
      this.shots = { bat: 0, awp: 0 };
      this.hitShots = { bat: 0, awp: 0 };
      this.kills = { bat: 0, awp: 0 };
      this.headshots = 0;
      this.collaterals = 0;
      this.hostagesHit = 0;
      this.balloonsPopped = 0;
      this.goldenHits = 0;
      this.targets = [];
      this.balloons = [];
      this.projectiles = [];
      this.nextId = 1;
      this.spawnIn = 350;
      this.balloonIn = 4500;
      this.goldenIn = 5000;
      this.slowmoLeft = 0;
      this.doubleLeft = 0;
      this.hitstopLeft = 0;
      this.awpReadyIn = 0;
      this.lastCell = null;
      this.lastSecond = Math.ceil(this.timeLeft / 1000);
      this.overtime = false;
    }

    start() {
      if (this.phase === 'playing') return false;
      this.reset();
      this.phase = 'playing';
      this.emit('start', {});
      return true;
    }

    emit(type, data) { this.events.push(Object.assign({ type }, data)); }
    drainEvents() { const e = this.events; this.events = []; return e; }

    get multiplier() { return [1, 2, 3, 4][this.comboLevel]; }
    get fever() { return this.comboLevel === 3; }
    get timeScale() { return this.slowmoLeft > 0 ? CFG.slowmoScale : 1; }
    get progress() { return clamp(this.elapsed / CFG.roundMs, 0, 1); }
    get awpCooldown() { return this.awpReadyIn / CFG.awpCooldownMs; }

    // ---- time ----
    update(dtReal) {
      const dt0 = clamp(dtReal, 0, 100);
      if (this.awpReadyIn > 0) this.awpReadyIn = Math.max(0, this.awpReadyIn - dt0);
      if (this.slowmoLeft > 0) {
        this.slowmoLeft = Math.max(0, this.slowmoLeft - dt0);
        if (!this.slowmoLeft) this.emit('slowmoEnd', {});
      }
      if (this.doubleLeft > 0) {
        this.doubleLeft = Math.max(0, this.doubleLeft - dt0);
        if (!this.doubleLeft) this.emit('doubleEnd', {});
      }
      let dt = dt0;
      if (this.hitstopLeft > 0) {
        const used = Math.min(dt, this.hitstopLeft);
        this.hitstopLeft -= used;
        dt -= used;
      }
      if (dt <= 0) return;
      const w = dt * this.timeScale;     // world time

      this.updateProjectiles(w);
      if (this.phase === 'over') this.updateTargets(w);   // let the last heads drop
      if (this.phase !== 'playing') return;

      this.elapsed += w;
      this.timeLeft -= w;
      this.updateTargets(w);
      this.updateBalloons(w);
      this.updateSpawns(w);
      this.updateClock();
    }

    updateClock() {
      if (!this.overtime && this.timeLeft <= CFG.overtimeMs && this.timeLeft > 0) {
        this.overtime = true;
        this.emit('overtime', {});
      }
      const sec = Math.max(0, Math.ceil(this.timeLeft / 1000));
      if (sec !== this.lastSecond) {
        this.lastSecond = sec;
        this.emit('tick', { seconds: sec });
      }
      if (this.timeLeft <= 0) this.end();
    }

    end() {
      this.timeLeft = 0;
      this.phase = 'over';
      for (const t of this.targets) if (t.state === 'rising' || t.state === 'up') { t.state = 'falling'; t.age = 0; }
      this.balloons = [];
      this.emit('end', { summary: this.summary() });
    }

    addTime(ms) {
      this.timeLeft = Math.max(0, this.timeLeft + ms);
      if (this.timeLeft > CFG.overtimeMs) this.overtime = false;
    }

    // ---- targets ----
    updateTargets(w) {
      for (const t of this.targets) {
        t.age += w;
        if (t.state === 'rising' && t.age >= CFG.riseMs) { t.state = 'up'; t.age = 0; }
        else if (t.state === 'up') {
          if (t.type === 'golden') {
            t.x += t.vx * w / 1000;
            if (t.x < 150 || t.x > 1130) { t.state = 'gone'; this.emit('escape', { id: t.id }); }
          } else if (t.age >= t.upMs) {
            t.state = 'falling'; t.age = 0;
            this.emit('escape', { id: t.id });
          }
        } else if (t.state === 'falling' && t.age >= CFG.fallMs) t.state = 'gone';
        else if (t.state === 'hit' && t.age >= CFG.hitMs) t.state = 'gone';
      }
      this.targets = this.targets.filter(t => t.state !== 'gone');
    }

    maxActive() { return 2 + Math.min(2, Math.floor(this.progress * 3)); }

    updateSpawns(w) {
      this.spawnIn -= w;
      this.goldenIn -= w;
      if (this.spawnIn <= 0) {
        this.trySpawn();
        this.spawnIn = lerp(820, 430, this.progress) * (0.75 + 0.5 * this.rng());
      }
      this.balloonIn -= w;
      if (this.balloonIn <= 0) {
        this.spawnBalloon();
        this.balloonIn = lerp(7000, 5000, this.progress) * (0.8 + 0.4 * this.rng());
      }
    }

    pickType() {
      if (this.goldenIn <= 0 && !this.targets.some(t => t.type === 'golden') && this.rng() < 0.35) return 'golden';
      const r = this.rng();
      if (this.elapsed > 2000 && r < 0.15) return 'hostage';
      if (r < 0.37) return 'armored';
      return 'normal';
    }

    trySpawn() {
      const active = this.targets.filter(t => t.state === 'rising' || t.state === 'up').length;
      if (active >= this.maxActive()) return null;
      const type = this.pickType();
      const busyRows = new Set(this.targets.filter(t => t.type === 'golden').map(t => t.row));
      if (type === 'golden') {
        const rows = [0, 1, 2].filter(r => !this.targets.some(t => t.row === r));
        if (!rows.length) return null;
        const row = rows[Math.floor(this.rng() * rows.length)];
        const dir = this.rng() < 0.5 ? 1 : -1;
        this.goldenIn = 6000;
        return this.spawn('golden', row, null, { x: dir > 0 ? 170 : 1110, vx: dir * lerp(300, 420, this.progress) });
      }
      const free = [];
      for (let r = 0; r < 3; r++) {
        if (busyRows.has(r)) continue;
        for (let c = 0; c < 3; c++) {
          const key = r * 3 + c;
          if (key === this.lastCell) continue;
          if (this.targets.some(t => t.row === r && t.col === c)) continue;
          free.push([r, c]);
        }
      }
      if (!free.length) return null;
      const [row, col] = free[Math.floor(this.rng() * free.length)];
      return this.spawn(type, row, col);
    }

    // Also used by tests and the debug hook to place a target exactly.
    spawn(type, row, col, extra) {
      const t = Object.assign({
        id: this.nextId++, type, row, col,
        x: col == null ? 640 : CFG.columns[col],
        vx: 0, state: 'rising', age: 0,
        upMs: lerp(1500, 850, this.progress) * (0.85 + 0.3 * this.rng()) + (type === 'armored' ? 450 : 0),
        armor: type === 'armored',
      }, extra || {});
      if (col != null) this.lastCell = row * 3 + col;
      this.targets.push(t);
      this.emit('spawn', { target: t });
      return t;
    }

    hittable(t) {
      if (t.state === 'up') return t.type !== 'golden' || (t.x > 250 && t.x < 1030);
      return t.state === 'rising' && t.age >= CFG.riseMs * 0.5;
    }

    // ---- balloons ----
    spawnBalloon() {
      const b = {
        id: this.nextId++, baseX: lerp(300, 980, this.rng()), x: 0, y: 760,
        vy: -(115 + 45 * this.rng()), age: 0, phase: this.rng() * 6.28, color: Math.floor(this.rng() * 4),
      };
      b.x = b.baseX;
      this.balloons.push(b);
      this.emit('balloonSpawn', { balloon: b });
      return b;
    }

    updateBalloons(w) {
      for (const b of this.balloons) {
        b.age += w;
        b.y += b.vy * w / 1000;
        b.x = b.baseX + Math.sin(b.age / 420 + b.phase) * 12;
      }
      const gone = this.balloons.filter(b => b.y < -70);
      gone.forEach(b => this.emit('balloonEscape', { id: b.id }));
      this.balloons = this.balloons.filter(b => b.y >= -70);
    }

    balloonAt(p) {
      return this.balloons.find(b => ((p.x - b.x) / 30) ** 2 + ((p.y - b.y) / 36) ** 2 <= 1) || null;
    }

    popBalloon(b) {
      this.balloons = this.balloons.filter(x => x !== b);
      this.balloonsPopped++;
      let reward;
      if (this.slowmoLeft > 0 || this.rng() < 0.5) {
        reward = 'time';
        this.addTime(CFG.balloonTimeMs);
      } else {
        reward = 'slowmo';
        this.slowmoLeft = CFG.slowmoMs;
      }
      this.emit('balloonPop', { id: b.id, x: b.x, y: b.y, reward });
    }

    // ---- combo ----
    setCombo(n) {
      this.combo = n;
      this.maxCombo = Math.max(this.maxCombo, n);
      const s = CFG.comboSteps;
      const level = n >= s[2] ? 3 : n >= s[1] ? 2 : n >= s[0] ? 1 : 0;
      if (level !== this.comboLevel) {
        const up = level > this.comboLevel;
        this.comboLevel = level;
        this.emit('comboLevel', { level, up });
      }
    }

    breakCombo(reason) {
      if (this.combo > 0) this.emit('comboBreak', { combo: this.combo, reason });
      this.setCombo(0);
    }

    // ---- firing ----
    fireBat(p) {
      const live = this.phase === 'playing';
      if (live) this.shots.bat++;
      const from = batStartFor(p);
      const duration = clamp(Math.hypot(p.x - from.x, p.y - from.y) * 0.4, 180, 320);
      const proj = { id: this.nextId++, x: p.x, y: p.y, left: duration, live };
      this.projectiles.push(proj);
      this.emit('throw', { id: proj.id, x: p.x, y: p.y, from, duration, angle: aimAngle(p) });
      return proj;
    }

    updateProjectiles(w) {
      for (const pr of this.projectiles) {
        pr.left -= w;
        if (pr.left <= 0) this.resolveBat(pr);
      }
      this.projectiles = this.projectiles.filter(pr => pr.left > 0);
    }

    resolveBat(pr) {
      const p = { x: pr.x, y: pr.y };
      const live = pr.live && this.phase === 'playing';
      let best = null, bestD = Infinity;
      if (live) {
        for (const t of this.targets) {
          if (!this.hittable(t) || !inBox(boxOf(t, CFG.batPad), p)) continue;
          const d = Math.abs(t.x - p.x);
          if (d < bestD) { best = t; bestD = d; }
        }
      }
      this.emit('batLand', { id: pr.id, x: p.x, y: p.y, hit: !!best });
      if (!best) {
        this.emit('miss', { x: p.x, y: p.y, weapon: 'bat' });
        if (live) this.breakCombo('miss');
        return;
      }
      this.hitShots.bat++;
      if (best.type === 'hostage') return this.hitHostage(best, p);
      if (best.armor) {
        best.armor = false;
        best.upMs = Math.max(best.upMs, best.age + 600);
        this.setCombo(this.combo + 1);
        const points = CFG.armorBreakPoints * this.multiplier;
        this.score += points;
        this.emit('armorBreak', { id: best.id, x: best.x, y: CFG.plankTops[best.row], points });
        return;
      }
      this.kill(best, 'bat', p, {});
    }

    fireAwp(p) {
      if (this.awpReadyIn > 0) {
        this.emit('dryFire', {});
        return false;
      }
      this.awpReadyIn = CFG.awpCooldownMs;
      const live = this.phase === 'playing';
      const muzzle = muzzleFor(p);
      const balloon = live ? this.balloonAt(p) : null;
      let primary = null, bestD = Infinity;
      const crossed = [];
      if (live) {
        for (const t of this.targets) {
          if (!this.hittable(t)) continue;
          const box = boxOf(t);
          if (inBox(box, p)) {
            const d = Math.abs(t.x - p.x);
            if (d < bestD) { primary = t; bestD = d; }
          } else if (!inBox(box, muzzle) && segmentHitsBox(muzzle, p, box)) crossed.push(t);
        }
      }
      if (live) this.shots.awp++;
      this.emit('awpShot', { x: p.x, y: p.y, muzzle, angle: aimAngle(p), hit: !!(primary || balloon) });
      if (balloon) this.popBalloon(balloon);
      if (!primary) {
        if (balloon) { this.hitShots.awp++; return true; }
        this.emit('miss', { x: p.x, y: p.y, weapon: 'awp' });
        if (live) this.breakCombo('miss');
        return true;
      }
      this.hitShots.awp++;
      const victims = [primary, ...crossed];
      const collateral = victims.length > 1;
      if (collateral) this.collaterals++;
      const top = CFG.plankTops[primary.row] - CFG.head.top;
      const headshot = p.y <= top + CFG.head.top * 0.45 && Math.abs(p.x - primary.x) <= 38;
      victims.forEach((t, i) => {
        if (t.type === 'hostage') this.hitHostage(t, i === 0 ? p : { x: t.x, y: CFG.plankTops[t.row] - 80 });
        else this.kill(t, 'awp', i === 0 ? p : { x: t.x, y: CFG.plankTops[t.row] - 80 },
          { headshot: i === 0 && headshot, collateral: i > 0, pierced: t.armor });
      });
      return true;
    }

    kill(t, weapon, p, flags) {
      t.state = 'hit';
      t.age = 0;
      t.armor = false;
      this.setCombo(this.combo + 1);
      this.kills[weapon]++;
      let base = CFG.basePoints[t.type] || CFG.basePoints.normal;
      if (flags.headshot) { base += CFG.headshotBonus; this.headshots++; }
      let points = base * (weapon === 'awp' ? CFG.awpRowMult[t.row] : 1) * this.multiplier * (this.doubleLeft > 0 ? 2 : 1);
      if (flags.collateral) points += CFG.collateralBonus;
      points = Math.round(points);
      this.score += points;
      this.hitstopLeft = Math.max(this.hitstopLeft, CFG.hitstopMs[weapon]);
      let reward = null;
      if (t.type === 'golden') {
        this.goldenHits++;
        if (this.rng() < 0.5) { reward = 'time'; this.addTime(CFG.goldenTimeMs); }
        else { reward = 'double'; this.doubleLeft = CFG.doubleMs; }
      }
      this.emit('hit', {
        id: t.id, targetType: t.type, row: t.row, x: p.x, y: p.y, tx: t.x, weapon, points,
        combo: this.combo, multiplier: this.multiplier, headshot: !!flags.headshot,
        collateral: !!flags.collateral, pierced: !!flags.pierced, reward,
      });
    }

    hitHostage(t, p) {
      t.state = 'hit';
      t.age = 0;
      this.hostagesHit++;
      this.addTime(-CFG.hostagePenaltyMs);
      this.breakCombo('hostage');
      this.emit('hostage', { id: t.id, x: p.x, y: p.y, tx: t.x, row: t.row });
    }

    summary() {
      const shots = this.shots.bat + this.shots.awp;
      const hits = this.hitShots.bat + this.hitShots.awp;
      const favorite = this.shots.awp > this.shots.bat ? 'AWP'
        : this.shots.bat > this.shots.awp ? 'BAT'
          : this.kills.awp > this.kills.bat ? 'AWP' : 'BAT';
      return {
        score: this.score,
        rank: rankFor(this.score),
        accuracy: shots ? hits / shots : 0,
        shots, hits,
        maxCombo: this.maxCombo,
        favoriteWeapon: favorite,
        kills: this.kills.bat + this.kills.awp,
        headshots: this.headshots,
        collaterals: this.collaterals,
        hostagesHit: this.hostagesHit,
        balloonsPopped: this.balloonsPopped,
        goldenHits: this.goldenHits,
        seed: this.seed,
      };
    }
  }

  Object.assign(TAN, { CFG, RANKS, rankFor, mulberry32, Game, muzzleFor, batStartFor, aimAngle, boxOf, inBox, segmentHitsBox });
})(typeof window !== 'undefined' ? window : globalThis);
