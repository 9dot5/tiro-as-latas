// decor: the Christmas fair around the booth (snow, lights, bunting, tree, popcorn). Scenery only: hidden from
// screen readers, and it stands still for players who ask their system for reduced motion.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const NS = 'http://www.w3.org/2000/svg';
  const COLORS = ['#ff5252', '#ffd54f', '#69f0ae', '#40c4ff', '#ff80ab'];

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent.appendChild(e);
    return e;
  }

  // Lights hanging on a wire between two points.
  function garland(g, x0, y0, x1, y1, sag, n) {
    const at = t => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + sag * 4 * t * (1 - t)];
    el('path', { d: `M${x0} ${y0} Q${(x0 + x1) / 2} ${(y0 + y1) / 2 + sag * 2} ${x1} ${y1}`, fill: 'none', stroke: '#1c2b22', 'stroke-width': 2 }, g);
    for (let i = 1; i < n; i++) {
      const [x, y] = at(i / n);
      el('ellipse', { class: 'xmas-light', cx: x.toFixed(1), cy: (y + 5).toFixed(1), rx: 3.6, ry: 5, fill: COLORS[i % COLORS.length], style: `animation-delay:${-(i % 5) * 0.4}s` }, g);
    }
  }

  function init() {
    const $ = id => document.getElementById(id);

    // Stars and snow cover the whole view, whatever its shape (js/layout.js keeps them in place).
    for (let i = 0; i < 30; i++) el('circle', { cx: `${((i * 61.8) % 100).toFixed(1)}%`, cy: `${((i * 38.2 + 3) % 100).toFixed(1)}%`, r: i % 3 ? 1.2 : 1.8 }, $('stars'));
    const snow = $('snow');
    for (let i = 0; i < 44; i++) {
      el('circle', { class: 'flake', cx: `${((i * 23.6 + 2) % 100).toFixed(1)}%`, cy: 0, r: 1.4 + (i % 4) * 0.7, style: `animation-duration:${8 + (i * 7) % 9}s;animation-delay:${-((i * 37) % 170) / 10}s;--rest:${((i * 0.157) % 1).toFixed(2)}` }, snow);
    }

    // Lights down both posts and across the sky.
    const lights = $('fair-lights');
    for (let y = 100, i = 0; y <= 620; y += 26, i++) {
      for (const x of [230, 1050]) el('circle', { class: 'xmas-light', cx: x, cy: y, r: 4, fill: COLORS[i % COLORS.length], style: `animation-delay:${-(i % 5) * 0.4}s` }, lights);
    }
    garland(lights, 0, 2, 200, 2, 9, 9);
    garland(lights, 1080, 2, 1280, 2, 9, 9);

    // Bunting along the counter.
    const bunting = $('bunting');
    el('path', { d: 'M202 650 H1078', stroke: '#fff8e1', 'stroke-width': 2 }, bunting);
    for (let x = 208, i = 0; x < 1070; x += 36, i++) {
      const f = ['#c62828', '#2e7d32', '#f9a825', '#fafafa'][i % 4];
      el('path', { d: `M${x} 650 h30 l-15 28 Z`, fill: f, stroke: '#3e2723', 'stroke-width': 1.2 }, bunting);
    }

    // A tree, presents and a popcorn box beside the booth.
    const c = $('fair-corner');
    c.innerHTML =
      '<rect x="46" y="698" width="12" height="18" fill="#5d4037"/>' +
      '<path d="M52 618 L82 656 H70 L92 684 H78 L100 704 H4 L26 684 H12 L34 656 H22 Z" fill="#2e7d32" stroke="#17451a" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M52 606 l4 9 l10 1 l-8 6 l3 10 l-9 -6 l-9 6 l3 -10 l-8 -6 l10 -1 Z" fill="#ffd54f" stroke="#8d6e00" stroke-width="1"/>' +
      '<g transform="translate(112 688)"><rect width="30" height="28" fill="#c62828" stroke="#3e2723" stroke-width="1.5"/><path d="M15 0 V28 M0 12 H30" stroke="#ffd54f" stroke-width="4"/><path d="M15 0 q-12 -12 -3 -11 q4 2 3 11 q0 -9 4 -11 q8 0 -4 11" fill="#ffd54f"/></g>' +
      '<g transform="translate(156 668)">' +
      '<g fill="#fff8e1" stroke="#c9a94f" stroke-width="1"><circle cx="6" cy="0" r="7"/><circle cx="18" cy="-5" r="8"/><circle cx="30" cy="0" r="7"/><circle cx="12" cy="3" r="6"/><circle cx="24" cy="3" r="6"/></g>' +
      '<path d="M-2 4 H38 L33 48 H3 Z" fill="#fafafa" stroke="#3e2723" stroke-width="1.5"/><path d="M6 4 h7 l1 44 h-5 Z M22 4 h7 l-3 44 h-5 Z" fill="#e53935"/></g>';
    [[52, 640], [40, 662], [64, 668], [30, 692], [54, 690], [78, 694]].forEach(([x, y], i) =>
      el('circle', { class: 'xmas-light', cx: x, cy: y, r: 4, fill: COLORS[i % COLORS.length], style: `animation-delay:${-i * 0.4}s` }, c));
  }

  TAN.decor = { init };
})(window);
