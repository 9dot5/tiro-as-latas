// Simulated players, to calibrate the ranks: node tests/calibrate.js
require('../js/gameState.js');
const { Game, CFG, rankFor } = globalThis.TAN;
function play(seed, prof) {
  const g = new Game({ seed }); g.start();
  let rng = TAN.mulberry32(seed * 7 + 1), next = prof.react;
  while (g.phase === 'playing') {
    g.update(16); g.drainEvents(); next -= 16;
    if (next > 0) continue;
    next = prof.react * (0.7 + 0.6 * rng());
    if (prof.balloons && g.awpReadyIn === 0) {
      const b = g.balloons.find(b => b.y > 80 && b.y < 600);
      if (b && rng() < 0.7) { g.fireAwp({ x: b.x, y: b.y }); continue; }
    }
    let cands = g.targets.filter(t => g.hittable(t) && (t.type !== 'hostage' || rng() < prof.hostageErr));
    if (!cands.length) continue;
    const t = cands[Math.floor(rng() * cands.length)];
    const miss = rng() > prof.acc;
    const p = { x: t.x + (miss ? 90 : (rng() - 0.5) * 50), y: CFG.plankTops[t.row] - (prof.head && rng() < 0.6 ? 130 : 70) };
    const useAwp = prof.awp && g.awpReadyIn === 0 && (t.row < 2 || t.armor) ;
    if (useAwp) g.fireAwp(p); else g.fireBat(p);
  }
  return g.summary();
}
const profs = {
  casual: { react: 600, acc: 0.7, hostageErr: 0.25, awp: false },
  decent: { react: 430, acc: 0.82, hostageErr: 0.12, awp: true },
  good:   { react: 330, acc: 0.9, hostageErr: 0.06, awp: true, head: true, balloons: true },
  pro:    { react: 260, acc: 0.95, hostageErr: 0.02, awp: true, head: true, balloons: true },
};
for (const [n, p] of Object.entries(profs)) {
  const s = []; for (let seed = 1; seed <= 40; seed++) s.push(play(seed, p));
  s.sort((a, b) => a.score - b.score);
  const med = s[20];
  console.log(n.padEnd(7), 'p10', s[4].score, 'median', med.score, 'p90', s[36].score, '| rank', rankFor(med.score).name, '| combo', med.maxCombo, 'acc', Math.round(med.accuracy*100));
}
