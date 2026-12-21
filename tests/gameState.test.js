// Rules tests: node tests/gameState.test.js
'use strict';
const assert = require('node:assert/strict');
require('../js/gameState.js');
require('../js/bot.js');
const { Game, CFG, RANKS, rankFor } = globalThis.TAN;

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// A started game with no random spawns, so each test places its own targets.
function quiet(seed) {
  const g = new Game({ seed: seed || 1 });
  g.start();
  g.spawnIn = g.balloonIn = 1e9;
  g.drainEvents();
  return g;
}
function run(g, ms, step) {
  for (let t = 0; t < ms; t += (step || 16)) g.update(step || 16);
}
function up(g, type, row, col) {
  const t = g.spawn(type, row, col);
  t.state = 'up'; t.age = 0; t.upMs = 1e9;
  return t;
}
const headOf = t => ({ x: t.x, y: CFG.plankTops[t.row] - 80 });
const types = g => g.drainEvents().map(e => e.type);

test('a round lasts 30 s and ends once', () => {
  const g = new Game({ seed: 7 });
  g.start();
  run(g, 29900);
  assert.equal(g.phase, 'playing');
  run(g, 300);
  assert.equal(g.phase, 'over');
  assert.equal(g.drainEvents().filter(e => e.type === 'end').length, 1);
});

test('same seed, same spawns', () => {
  const seq = seed => {
    const g = new Game({ seed });
    g.start();
    run(g, 10000);
    return g.drainEvents().filter(e => e.type === 'spawn').map(e => `${e.target.type}@${e.target.row}${e.target.col}`).join(',');
  };
  assert.equal(seq(42), seq(42));
  assert.notEqual(seq(42), seq(43));
});

test('spawns cover all four target types', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 8; seed++) {
    const g = new Game({ seed });
    g.start();
    run(g, 30000);
    g.drainEvents().filter(e => e.type === 'spawn').forEach(e => seen.add(e.target.type));
  }
  assert.deepEqual([...seen].sort(), ['armored', 'golden', 'hostage', 'normal']);
});

test('bat: lands after its flight and scores', () => {
  const g = quiet();
  const t = up(g, 'normal', 2, 1);
  g.fireBat(headOf(t));
  assert.equal(g.score, 0);
  run(g, 400);
  assert.equal(g.score, 100);
  assert.equal(g.combo, 1);
  assert.equal(t.state, 'hit');
});

test('bat: no cooldown, and a wider hit box than the AWP', () => {
  const g = quiet();
  const t = up(g, 'normal', 2, 0);
  const p = { x: t.x + CFG.head.halfW + 15, y: CFG.plankTops[2] - 80 };
  g.fireBat(p);
  g.fireBat({ x: 700, y: 300 });
  assert.equal(g.shots.bat, 2);
  run(g, 400);
  assert.equal(t.state, 'hit');
});

test('armoured: two bat hits, or one AWP shot', () => {
  const g = quiet();
  const t = up(g, 'armored', 2, 1);
  g.fireBat(headOf(t)); run(g, 400);
  assert.equal(t.state, 'up');
  assert.equal(t.armor, false);
  assert.ok(types(g).includes('armorBreak'));
  g.fireBat(headOf(t)); run(g, 400);
  assert.equal(t.state, 'hit');

  const g2 = quiet();
  const t2 = up(g2, 'armored', 2, 1);
  g2.fireAwp(headOf(t2));
  assert.equal(t2.state, 'hit');
});

test('hostage: -3 s and the combo resets', () => {
  const g = quiet();
  const a = up(g, 'normal', 2, 0);
  g.fireBat(headOf(a)); run(g, 400);
  assert.equal(g.combo, 1);
  const before = g.timeLeft;
  const h = up(g, 'hostage', 2, 2);
  g.fireAwp(headOf(h));
  assert.equal(g.combo, 0);
  assert.ok(Math.abs(before - g.timeLeft - 3000) < 1);
  assert.equal(g.hostagesHit, 1);
});

test('AWP: 0.7 s bolt cooldown', () => {
  const g = quiet();
  assert.equal(g.fireAwp({ x: 640, y: 300 }), true);
  assert.equal(g.fireAwp({ x: 640, y: 300 }), false);
  assert.ok(types(g).includes('dryFire'));
  run(g, 720);
  assert.equal(g.fireAwp({ x: 640, y: 300 }), true);
  assert.equal(g.shots.awp, 2);
});

test('AWP: x3 on the top shelf, x2 on the middle one', () => {
  const pts = row => { const g = quiet(); const t = up(g, 'normal', row, 0); g.fireAwp({ x: t.x, y: CFG.plankTops[row] - 20 }); return g.score; };
  assert.equal(pts(2), 100);
  assert.equal(pts(1), 200);
  assert.equal(pts(0), 300);
});

test('AWP: headshot bonus on the upper face', () => {
  const g = quiet();
  const t = up(g, 'normal', 2, 1);
  g.fireAwp({ x: t.x, y: CFG.plankTops[2] - 140 });
  assert.equal(g.headshots, 1);
  assert.equal(g.score, 150);
});

test('AWP: collateral through aligned targets', () => {
  const g = quiet();
  const top = up(g, 'normal', 0, 1);
  const mid = up(g, 'normal', 1, 1);
  g.fireAwp({ x: 640, y: 152 });
  assert.equal(top.state, 'hit');
  assert.equal(mid.state, 'hit');
  assert.equal(g.collaterals, 1);
  const hits = g.drainEvents().filter(e => e.type === 'hit');
  assert.equal(hits.length, 2);
  assert.ok(hits.some(h => h.collateral));
});

test('combo levels x2, x3, FEVER; a miss breaks it', () => {
  const g = quiet();
  const levels = [];
  for (let i = 0; i < 15; i++) {
    const t = up(g, 'normal', 2, i % 3);
    g.fireBat(headOf(t)); run(g, 400);
    g.drainEvents().filter(e => e.type === 'comboLevel').forEach(e => levels.push(e.level));
    g.targets = [];
  }
  assert.deepEqual(levels, [1, 2, 3]);
  assert.equal(g.fever, true);
  assert.equal(g.multiplier, 4);
  g.fireBat({ x: 700, y: 330 }); run(g, 400);
  assert.equal(g.combo, 0);
  assert.equal(g.maxCombo, 15);
  assert.ok(types(g).includes('comboBreak'));
});

test('points scale with the combo multiplier', () => {
  const g = quiet();
  for (let i = 0; i < 4; i++) { const t = up(g, 'normal', 2, i % 3); g.fireBat(headOf(t)); run(g, 400); g.targets = []; }
  const before = g.score;
  const t = up(g, 'normal', 2, 0);
  g.fireBat(headOf(t)); run(g, 400);
  assert.equal(g.score - before, 200);   // 5th hit: x2
});

test('balloon: AWP pops it for +3 s or slow motion', () => {
  const rewards = new Set();
  for (let seed = 1; seed < 20; seed++) {
    const g = quiet(seed);
    const b = g.spawnBalloon();
    b.y = 300;
    const t0 = g.timeLeft;
    g.fireAwp({ x: b.x, y: b.y });
    const ev = g.drainEvents().find(e => e.type === 'balloonPop');
    assert.ok(ev, 'popped');
    rewards.add(ev.reward);
    if (ev.reward === 'time') assert.ok(Math.abs(g.timeLeft - t0 - 3000) < 1);
    else assert.equal(g.slowmoLeft, CFG.slowmoMs);
  }
  assert.deepEqual([...rewards].sort(), ['slowmo', 'time']);
});

test('balloon: the bat does not pop it', () => {
  const g = quiet();
  const b = g.spawnBalloon();
  b.y = 300;
  g.fireBat({ x: b.x, y: b.y }); run(g, 400);
  assert.equal(g.balloonsPopped, 0);
});

test('slow motion halves world time for 4 s', () => {
  const g = quiet();
  g.slowmoLeft = CFG.slowmoMs;
  const t0 = g.timeLeft;
  run(g, 1000, 10);
  assert.ok(Math.abs(t0 - g.timeLeft - 500) < 1);
});

test('golden: slides along its shelf and gives a reward', () => {
  const g = quiet(3);
  const t = g.spawn('golden', 1, null, { x: 300, vx: 350 });
  t.state = 'up';
  const x0 = t.x;
  run(g, 100, 10);
  assert.ok(t.x > x0 + 30);
  const t0 = g.timeLeft;
  g.fireAwp({ x: t.x, y: CFG.plankTops[1] - 60 });
  const hit = g.drainEvents().find(e => e.type === 'hit');
  assert.equal(hit.targetType, 'golden');
  assert.ok(hit.reward === 'time' ? g.timeLeft > t0 : g.doubleLeft > 0);
});

test('hit-stop freezes the world briefly', () => {
  const g = quiet();
  const t = up(g, 'normal', 2, 1);
  g.fireAwp(headOf(t));
  const t0 = g.timeLeft;
  g.update(50);
  assert.equal(g.timeLeft, t0);
  g.update(100);
  assert.ok(g.timeLeft < t0);
});

test('summary: accuracy, favourite weapon, rank', () => {
  const g = quiet();
  const t = up(g, 'normal', 0, 0);
  g.fireAwp(headOf(t));
  run(g, 800);
  g.fireAwp({ x: 700, y: 330 });
  const s = g.summary();
  assert.equal(s.shots, 2);
  assert.equal(s.hits, 1);
  assert.equal(s.accuracy, 0.5);
  assert.equal(s.favoriteWeapon, 'AWP');
  assert.equal(s.rank.name, 'Silver I');
});

test('ranks go up with the score', () => {
  assert.equal(RANKS.length, 18);
  for (let i = 1; i < RANKS.length; i++) assert.ok(RANKS[i].min > RANKS[i - 1].min);
  assert.equal(rankFor(0).name, 'Silver I');
  assert.equal(rankFor(1e9).name, 'Global Elite');
});

test('the bot avoids hostages, even on the AWP line', () => {
  const g = quiet();
  const h = up(g, 'hostage', 1, 1);                 // middle shelf, centre column
  const t = up(g, 'normal', 0, 1);                   // straight above it: the AWP line crosses the hostage
  g.awpReadyIn = 0;
  const p = globalThis.TAN.bot.plan(g, new Map());
  assert.equal(p.ref, t);
  assert.equal(p.weapon, 'bat');                     // not the AWP through the hostage
  assert.ok(!globalThis.TAN.bot.hitsHostage(g, globalThis.TAN.bot.aimFor(g, p), p.weapon));
  void h;
});

test('the bot plays a whole round without hitting a hostage', () => {
  for (const seed of [1, 2, 3]) {
    const g = new Game({ seed });
    g.start();
    const busy = new Map();
    let now = 0, next = 0;
    while (g.phase === 'playing' && now < 60000) {
      g.update(16); now += 16;
      for (const [t, until] of busy) if (now > until) busy.delete(t);
      if (now < next) continue;
      const p = globalThis.TAN.bot.plan(g, busy);
      if (!p) continue;
      const at = globalThis.TAN.bot.aimFor(g, p);
      if (p.weapon === 'awp') g.fireAwp(at); else { g.fireBat(at); if (p.kind === 'target') busy.set(p.ref, now + 450); }
      next = now + 280;                                  // about a human's pace
    }
    const s = g.summary();
    assert.equal(s.hostagesHit, 0, `seed ${seed}`);
    assert.ok(s.score > 5000, `seed ${seed}: score ${s.score}`);
  }
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
