// layout: fits the drawn scene to any screen. Bootstrap and style.css place the buttons and some empty boxes
// ([data-slot]); this file moves the scene so that the booth and the boards fall exactly on those boxes.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const $ = id => document.getElementById(id);
  const BOOTH = { x: 200, y: 0, w: 880, h: 720 };
  // slot: [node to move, the area it occupies in its own coordinates]
  const PARTS = {
    score: ['board-score', { x: -98, y: 0, w: 196, h: 122 }],
    time: ['board-time', { x: -98, y: 0, w: 196, h: 122 }],
    combo: ['combo-board', { x: -92, y: -24, w: 184, h: 104 }],
    rival: ['rival-board', { x: 28, y: 312, w: 184, h: 46 }],
    wheel: ['deco-wheel', { x: -120, y: -120, w: 240, h: 258 }],
    corner: ['fair-corner', { x: 0, y: 602, w: 200, h: 118 }],
    balloons: ['deco-balloons', { x: 1092, y: 426, w: 170, h: 218 }],
  };
  const view = { x: 0, y: 0, w: 1280, h: 720 };

  function update() {
    const stage = $('stage'), W = root.innerWidth, H = stage.getBoundingClientRect().height || root.innerHeight;
    const b = document.querySelector('[data-slot="booth"]').getBoundingClientRect();
    const s = Math.min(b.width / BOOTH.w, b.height / BOOTH.h);
    if (!(s > 0)) return;
    view.w = W / s; view.h = H / s;
    view.x = BOOTH.x + BOOTH.w / 2 - (b.left + b.width / 2) / s;
    view.y = BOOTH.y + BOOTH.h / 2 - (b.top + b.height / 2) / s;
    stage.setAttribute('viewBox', [view.x, view.y, view.w, view.h].map(n => n.toFixed(2)).join(' '));
    stage.style.setProperty('--h', `${view.h.toFixed(1)}px`);                          // how far the snow falls
    stage.style.setProperty('--k', Math.min(1.7, Math.max(1, 0.72 / s)).toFixed(2));    // small screens: larger effect texts
    for (const id of ['snow', 'stars']) $(id).setAttribute('transform', `translate(${view.x.toFixed(2)} ${view.y.toFixed(2)})`);
    for (const slot in PARTS) {
      const [id, a] = PARTS[slot], node = $(id);
      const r = document.querySelector(`[data-slot="${slot}"]`).getBoundingClientRect();
      const k = Math.min(r.width / a.w, r.height / a.h) / s;                            // scale inside the scene
      node.style.visibility = k * s < 0.22 ? 'hidden' : '';                             // no room: leave it out
      if (!(k > 0)) continue;
      const x = view.x + (r.left + r.width / 2) / s - (a.x + a.w / 2) * k;
      const y = view.y + (r.top + r.height / 2) / s - (a.y + a.h / 2) * k;
      node.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${k.toFixed(4)})`);
    }
  }

  function init() {
    const seen = new ResizeObserver(update);
    document.querySelectorAll('[data-slot]').forEach(e => seen.observe(e));
    root.addEventListener('resize', update);
    update();
  }

  TAN.layout = { init, update, view };
})(window);
