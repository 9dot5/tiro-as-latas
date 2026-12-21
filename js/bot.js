// bot: a demo player. It decides what to shoot from the game state only (no DOM), and main.js plays its
// choices through the same calls as a human: switch weapon, move the crosshair, fire.
(function (root) {
  'use strict';
  const TAN = (root.TAN = root.TAN || {});

  const BAT_FLIGHT_S = 0.25;   // a thrown bat lands after ~0.2–0.3 s: lead moving targets by this much

  // Where to aim at target t with this weapon, from its live position.
  function pointFor(t, weapon) {
    const top = TAN.CFG.plankTops[t.row];
    if (weapon === 'awp') return { x: t.x, y: top - 130 };            // upper part: headshot
    return { x: t.x + (t.vx || 0) * BAT_FLIGHT_S, y: top - 80 };
  }

  // Would this shot also hit a hostage (at the landing point, or on the AWP's line)?
  function hitsHostage(game, p, weapon) {
    const muzzle = weapon === 'awp' ? TAN.muzzleFor(p) : null;
    return game.targets.some(h => {
      if (h.type !== 'hostage' || !game.hittable(h)) return false;
      const box = TAN.boxOf(h);
      if (TAN.inBox(weapon === 'bat' ? TAN.boxOf(h, TAN.CFG.batPad) : box, p)) return true;
      return weapon === 'awp' && !TAN.inBox(box, muzzle) && TAN.segmentHitsBox(muzzle, p, box);
    });
  }

  // The next shot, or null. busy: targets already hit by a bat still in the air.
  function plan(game, busy) {
    const awpReady = game.awpReadyIn <= 0;
    if (awpReady) {
      const b = game.balloons.find(b => b.y > 140 && b.y < 600);
      if (b && !hitsHostage(game, b, 'awp')) return { kind: 'balloon', ref: b, weapon: 'awp' };
    }
    const value = t => (t.type === 'golden' ? 300 : t.type === 'armored' ? 160 : 100) + (2 - t.row) * 20;
    const cands = game.targets
      .filter(t => t.type !== 'hostage' && game.hittable(t) && !busy.has(t))
      .sort((a, b) => value(b) - value(a));
    for (const t of cands) {
      const wantAwp = awpReady && (t.row < 2 || t.armor || t.type === 'golden');
      const order = wantAwp ? ['awp', 'bat'] : ['bat'];
      for (const weapon of order) {
        if (!hitsHostage(game, pointFor(t, weapon), weapon)) return { kind: 'target', ref: t, weapon };
      }
    }
    return null;
  }

  // Live aim point for a plan, or null when its target is gone.
  function aimFor(game, p) {
    if (p.kind === 'balloon') return game.balloons.includes(p.ref) ? { x: p.ref.x, y: p.ref.y } : null;
    return game.hittable(p.ref) ? pointFor(p.ref, p.weapon) : null;
  }

  TAN.bot = { plan, aimFor, hitsHostage };
})(typeof window !== 'undefined' ? window : globalThis);
