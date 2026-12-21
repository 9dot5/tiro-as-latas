// renderer: draws the game state into the SVG and plays the visual effects for game events.
// Effects act on the target's group, so they work the same with any face from CHANGE FACE.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const svgNS = 'http://www.w3.org/2000/svg';
  const $ = id => document.getElementById(id);

  let stage, world, fx, decals, banner, hand, arm, crosshair, wheelAnim;
  let scoreEl, timeEl, comboCount, comboMult, comboBar, buffText, awpReload, signText, muteBtn, muteText;
  const rows = [];
  const targetNodes = new Map();
  const balloonNodes = new Map();
  const flying = new Map();
  let aim = 0;
  let shakeMag = 0;
  const calm = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };   // no shake, no flashes
  let shownScore = -1, shownTime = -1, shownCombo = -1, shownLevel = -1;
  let wheelRate = 1;

  const CFG = () => TAN.CFG;
  const gripX = 790, gripY = 620;
  const handShift = `translate(${gripX}px,${gripY}px)`;
  const armShift = 'translate(768px,666px)';
  const HIT_LINES = ['BONK!', 'toma!', 'na mouche!', 'PLING!', 'lata ao chão!'];
  const MISS_LINE = 'ups, nem lhe tocou 😅';
  const BALLOON_COLORS = ['#e74c3c', '#f1c40f', '#3498db', '#9b59b6'];

  function svgEl(tag, attrs, parent) {
    const el = document.createElementNS(svgNS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
    if (parent) parent.appendChild(el);
    return el;
  }

  function starPoints(spikes, outer, inner) {
    const pts = [];
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = Math.PI * i / spikes;
      pts.push(`${(r * Math.sin(a)).toFixed(1)},${(-r * Math.cos(a)).toFixed(1)}`);
    }
    return pts.join(' ');
  }

  function init() {
    $('face-default').innerHTML = TAN.CAN_MARKUP;   // the default target: a tin can
    stage = $('stage'); world = $('world'); fx = $('fx'); decals = $('decals'); banner = $('banner');
    hand = $('hand'); arm = $('ct-arm'); crosshair = $('crosshair');
    scoreEl = $('score'); timeEl = $('time'); comboCount = $('combo-count'); comboMult = $('combo-mult');
    comboBar = $('combo-bar'); buffText = $('buff-text'); awpReload = $('awp-reload'); signText = $('sign-text');
    muteBtn = $('mute-btn'); muteText = $('mute-text');
    for (let r = 0; r < 3; r++) rows.push($('row-' + r));
    wheelAnim = $('wheel').getAnimations ? $('wheel').getAnimations()[0] : null;

    // The sign's chasing bulbs (same positions as v1).
    const bulbs = $('bulbs');
    const pos = [];
    for (let x = 424; x <= 856; x += 24) pos.push([x, 3]);
    [16, 32, 48].forEach(y => pos.push([864, y]));
    pos.push([856, 57]);
    for (let x = 832; x >= 424; x -= 24) pos.push([x, 57]);
    [48, 32, 16].forEach(y => pos.push([416, y]));
    pos.forEach(([x, y], i) => svgEl('circle', { class: 'bulb', cx: x, cy: y, r: 3, style: `animation-delay: -${(i * 0.0442).toFixed(2)}s` }, bulbs));
  }

  function setFace(url) {
    const custom = $('face-custom'), def = $('face-default');
    if (url) {
      custom.setAttribute('href', url);
      custom.removeAttribute('display');
      def.setAttribute('display', 'none');
    } else {
      custom.setAttribute('display', 'none');
      def.removeAttribute('display');
    }
  }

  function setName(name) {
    signText.textContent = TAN.signTitle(name);
    if (signText.textContent.length > 16) {
      signText.setAttribute('textLength', '420');
      signText.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    } else {
      signText.removeAttribute('textLength');
      signText.removeAttribute('lengthAdjust');
    }
  }

  function setMuted(m) {
    muteBtn.classList.toggle('off', m);
    muteText.textContent = m ? 'MUDO' : 'SOM';
  }

  function setWeapon(w) {
    hand.dataset.weapon = w;
    stage.classList.toggle('awp', w === 'awp');
    document.querySelectorAll('.weapon').forEach(b => b.classList.toggle('selected', b.dataset.weapon === w));
    hand.animate([
      { transform: `${handShift} rotate(${aim}deg) translate(0px,40px) scale(0.7)` },
      { transform: `${handShift} rotate(${aim}deg)` },
    ], { duration: 140, easing: 'ease-out' });
  }

  function aimAt(p) {
    aim = TAN.aimAngle(p);
    hand.style.transform = `${handShift} rotate(${aim}deg)`;
    crosshair.style.transform = `translate(${p.x}px,${p.y}px)`;
    crosshair.style.visibility = 'visible';
  }

  function kick() {
    crosshair.querySelectorAll('.xh').forEach(bar => {
      bar.animate([
        { transform: 'translate(0px,0px)' },
        { transform: `translate(${bar.dataset.dx}px,${bar.dataset.dy}px)`, offset: 0.3 },
        { transform: 'translate(0px,0px)' },
      ], { duration: 200 });
    });
  }

  // ---- floating text, bursts, banners ----
  function shout(text, p, cls, opts) {
    const o = opts || {};
    const pow = svgEl('text', { class: 'pow ' + (cls || '') }, fx);
    pow.textContent = text;
    const v = TAN.layout.view, half = pow.getComputedTextLength() * 0.575 + 6;      // keep the words on the screen
    const x = Math.max(v.x + half, Math.min(v.x + v.w - half, p.x));
    const rise = o.rise || 50;
    pow.animate([
      { transform: `translate(${x}px,${p.y}px) scale(0.5)`, opacity: 1 },
      { transform: `translate(${x}px,${p.y - rise * 0.25}px) scale(1.15)`, opacity: 1, offset: 0.2 },
      { transform: `translate(${x}px,${p.y - rise * 0.6}px) scale(1.1)`, opacity: 1, offset: 0.7 },
      { transform: `translate(${x}px,${p.y - rise}px) scale(1.05)`, opacity: 0 },
    ], { duration: o.duration || 900, delay: o.delay || 0, fill: 'backwards' })
      .addEventListener('finish', () => pow.remove());
  }

  function burst(p, rotation, color, outer, duration) {
    const star = svgEl('g', {}, fx);
    svgEl('polygon', { points: starPoints(8, outer, outer * 0.4), fill: color }, star);
    svgEl('polygon', { points: starPoints(8, outer * 0.55, outer * 0.22), fill: '#fff' }, star);
    star.animate([
      { transform: `translate(${p.x}px,${p.y}px) rotate(${rotation}deg) scale(0.3)`, opacity: 1 },
      { transform: `translate(${p.x}px,${p.y}px) rotate(${rotation}deg) scale(1.4)`, opacity: 0 },
    ], { duration }).addEventListener('finish', () => star.remove());
  }

  function confetti(p, colors, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 70;
      const bit = svgEl('rect', { x: -3, y: -3, width: 6, height: 6, fill: colors[i % colors.length] }, fx);
      bit.animate([
        { transform: `translate(${p.x}px,${p.y}px) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${p.x + Math.cos(a) * d}px,${p.y + Math.sin(a) * d + 30}px) rotate(${360 * Math.random()}deg)`, opacity: 0 },
      ], { duration: 450 + Math.random() * 250, easing: 'cubic-bezier(.2,.8,.4,1)' }).addEventListener('finish', () => bit.remove());
    }
  }

  function showBanner(text, cls) {
    banner.replaceChildren();
    const t = svgEl('text', { class: 'banner ' + (cls || ''), x: 0, y: 0 }, banner);
    t.textContent = text;
    t.animate([
      { transform: 'translate(640px,330px) scale(0.3)', opacity: 0 },
      { transform: 'translate(640px,330px) scale(1.18)', opacity: 1, offset: 0.18 },
      { transform: 'translate(640px,330px) scale(1)', opacity: 1, offset: 0.3 },
      { transform: 'translate(640px,320px) scale(1)', opacity: 1, offset: 0.75 },
      { transform: 'translate(640px,300px) scale(1.05)', opacity: 0 },
    ], { duration: 1000, easing: 'ease-out' }).addEventListener('finish', () => t.remove());
  }

  function flash(color) {
    if (calm.matches) return;
    const r = svgEl('rect', { x: -3000, y: -3000, width: 8000, height: 8000, fill: color, 'pointer-events': 'none' }, fx);
    r.animate([{ opacity: 0.22 }, { opacity: 0 }], { duration: 200 }).addEventListener('finish', () => r.remove());
  }

  function shake(mag) { if (!calm.matches) shakeMag = Math.max(shakeMag, mag); }

  // ---- targets ----
  function makeTarget(t) {
    const g = svgEl('g', { class: `target type-${t.type}` }, rows[t.row]);
    const body = svgEl('g', { class: 'body' }, g);
    if (t.type === 'golden') svgEl('use', { href: '#sparkle-art', class: 'sparkles' }, body);
    svgEl('use', { href: '#face-art', class: 'face-use' }, body);
    const helmet = t.type === 'armored' ? svgEl('use', { href: '#helmet-art', class: 'helmet' }, body) : null;
    if (t.type === 'hostage') svgEl('use', { href: '#hostage-art' }, body);
    const node = { g, body, helmet, y: 0 };
    targetNodes.set(t.id, node);
    return node;
  }

  function popFor(t) {
    const c = CFG();
    switch (t.state) {
      case 'rising': { const k = Math.min(1, t.age / c.riseMs); return 1 - (1 - k) * (1 - k); }
      case 'up': return 1;
      case 'falling': return Math.max(0, 1 - t.age / c.fallMs);
      case 'hit': return t.age < c.hitMs - 150 ? 1 : Math.max(0, 1 - (t.age - (c.hitMs - 150)) / 150);
      default: return 0;
    }
  }

  function dizzy(node) {
    if (node.dizzy) return;
    const dz = svgEl('g', { transform: 'translate(0 -175) scale(1 0.35)' }, node.g);
    const ring = svgEl('g', {}, dz);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      svgEl('polygon', {
        points: starPoints(5, 10, 4.5), fill: '#ffe14d', stroke: '#000', 'stroke-width': 1,
        transform: `translate(${(Math.cos(a) * 50).toFixed(1)} ${(Math.sin(a) * 50).toFixed(1)}) scale(1 2.6)`,
      }, ring);
    }
    ring.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 520, iterations: Infinity });
    node.dizzy = dz;
  }

  function whack(node, strong) {
    node.g.classList.add('whacked');
    node.body.animate([
      { transform: 'scale(1,1)' },
      { transform: `scale(${strong ? 1.38 : 1.28},${strong ? 0.62 : 0.72})`, offset: 0.14 },
      { transform: 'scale(0.84,1.2) rotate(-4deg)', offset: 0.38 },
      { transform: 'scale(1.06,0.95) rotate(8deg)', offset: 0.68 },
      { transform: 'scale(0.9,0.9) rotate(14deg)' },
    ], { duration: 330, easing: 'ease-out', fill: 'forwards' });
    dizzy(node);
  }

  // ---- per-frame ----
  function frame(game, dt) {
    const c = CFG();
    const seen = new Set();
    for (const t of game.targets) {
      seen.add(t.id);
      const node = targetNodes.get(t.id) || makeTarget(t);
      const y = c.plankTops[t.row] + 175 - 165 * popFor(t);
      node.x = t.x;
      node.y = y;
      node.g.setAttribute('transform', `translate(${t.x.toFixed(1)} ${y.toFixed(1)})`);
    }
    for (const [id, node] of targetNodes) if (!seen.has(id)) { node.g.remove(); targetNodes.delete(id); }

    const seenB = new Set();
    for (const b of game.balloons) {
      seenB.add(b.id);
      let g = balloonNodes.get(b.id);
      if (!g) g = makeBalloon(b);
      g.setAttribute('transform', `translate(${b.x.toFixed(1)} ${b.y.toFixed(1)}) rotate(${(Math.sin(b.age / 420 + b.phase) * 6).toFixed(1)})`);
    }
    for (const [id, g] of balloonNodes) if (!seenB.has(id)) { g.remove(); balloonNodes.delete(id); }

    // HUD
    if (game.score !== shownScore) {
      if (shownScore >= 0 && game.score > shownScore) {
        scoreEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 250 });
      }
      shownScore = game.score;
      scoreEl.textContent = game.score;
    }
    const secs = Math.max(0, Math.ceil(game.timeLeft / 1000));
    if (secs !== shownTime) { shownTime = secs; timeEl.textContent = secs; }
    if (game.combo !== shownCombo || game.comboLevel !== shownLevel) {
      shownCombo = game.combo;
      comboCount.textContent = game.combo;
      if (game.comboLevel !== shownLevel) {
        shownLevel = game.comboLevel;
        comboMult.textContent = game.fever ? 'FEVER' : '×' + game.multiplier;
        comboMult.setAttribute('font-size', game.fever ? 28 : 34);
        comboMult.setAttribute('fill', ['#f1c40f', '#f39c12', '#ff6b5b', '#7dff8a'][game.comboLevel]);
        comboMult.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.5)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 300 });
      }
      const steps = c.comboSteps;
      const lo = [0, ...steps][game.comboLevel], hi = steps[game.comboLevel];
      const frac = hi ? (game.combo - lo) / (hi - lo) : 1;
      comboBar.setAttribute('width', (152 * Math.max(0, Math.min(1, frac))).toFixed(1));
      comboBar.setAttribute('fill', game.fever ? '#7dff8a' : '#f1c40f');
    }
    const buffs = [];
    if (game.doubleLeft > 0) buffs.push(`PONTOS ×2 ${Math.ceil(game.doubleLeft / 1000)}s`);
    if (game.slowmoLeft > 0) buffs.push(`SLOW-MO ${Math.ceil(game.slowmoLeft / 1000)}s`);
    const bt = buffs.join(' · ');
    if (buffText.textContent !== bt) buffText.textContent = bt;
    awpReload.style.transform = `scaleX(${(1 - game.awpCooldown).toFixed(3)})`;

    const playing = game.phase === 'playing';
    stage.classList.toggle('fever', playing && game.fever);
    stage.classList.toggle('overtime', playing && game.overtime);
    stage.classList.toggle('slowmo', game.slowmoLeft > 0);
    const rate = playing && game.fever ? 9 : game.slowmoLeft > 0 ? 0.4 : 1;
    if (rate !== wheelRate && wheelAnim) { wheelAnim.playbackRate = rate; wheelRate = rate; }

    // screen shake
    if (shakeMag > 0.3) {
      const dx = (Math.random() * 2 - 1) * shakeMag, dy = (Math.random() * 2 - 1) * shakeMag;
      world.setAttribute('transform', `translate(${dx.toFixed(1)} ${dy.toFixed(1)}) rotate(${(dx * 0.05).toFixed(2)} 640 360)`);
      shakeMag *= Math.exp(-dt / 70);
    } else if (shakeMag) {
      shakeMag = 0;
      world.removeAttribute('transform');
    }
  }

  function makeBalloon(b) {
    const g = svgEl('g', { class: 'bonus-balloon' }, $('balloon-layer'));
    const color = BALLOON_COLORS[b.color];
    svgEl('path', { d: 'M0 34 Q-8 60 4 90', fill: 'none', stroke: '#ddd', 'stroke-width': 1.5 }, g);
    svgEl('ellipse', { cx: 0, cy: 0, rx: 28, ry: 34, fill: color, stroke: '#00000055', 'stroke-width': 1.5 }, g);
    svgEl('path', { d: 'M0 33 l-5 8 h10 Z', fill: color }, g);
    svgEl('ellipse', { cx: -9, cy: -12, rx: 6, ry: 10, fill: '#fff', opacity: 0.4 }, g);
    const star = svgEl('polygon', { points: starPoints(5, 11, 5), fill: '#fff', opacity: 0.9 }, g);
    star.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 2400, iterations: Infinity });
    balloonNodes.set(b.id, g);
    return g;
  }

  // ---- weapons ----
  function throwBat(ev, game) {
    const a = ev.angle;
    const p = { x: ev.x, y: ev.y };
    hand.style.visibility = 'hidden';
    arm.animate([
      { transform: `${armShift} rotate(26deg)` },
      { transform: `${armShift} rotate(${a - 15}deg)`, offset: 0.35 },
      { transform: `${armShift} rotate(26deg)` },
    ], { duration: 260, easing: 'ease-out' });
    setTimeout(() => {
      hand.style.visibility = 'visible';
      hand.animate([
        { transform: `${handShift} rotate(${aim}deg) scale(0.2)` },
        { transform: `${handShift} rotate(${aim}deg) scale(1)` },
      ], { duration: 110 });
    }, 90);

    const c0 = ev.from;
    const spin = p.x >= gripX ? 720 : -720;
    const el = svgEl('g', { class: 'flying' }, fx);
    const holder = svgEl('g', { transform: 'translate(0 61)' }, el);
    holder.appendChild(hand.querySelector('.bat').cloneNode(true));
    el.animate([
      { transform: `translate(${c0.x}px,${c0.y}px) rotate(${a}deg) scale(1)` },
      { transform: `translate(${p.x}px,${p.y}px) rotate(${a + spin}deg) scale(0.55)` },
    ], { duration: ev.duration / (game.timeScale || 1), easing: 'ease-out', fill: 'forwards' });
    flying.set(ev.id, { el, a, spin });
  }

  function batLand(ev) {
    const f = flying.get(ev.id);
    if (!f) return;
    flying.delete(ev.id);
    const p = { x: ev.x, y: ev.y };
    f.el.getAnimations().forEach(an => an.cancel());
    f.el.style.transform = `translate(${p.x}px,${p.y}px) rotate(${f.a + f.spin}deg) scale(0.55)`;
    if (ev.hit) {
      f.el.animate([
        { transform: `translate(${p.x}px,${p.y}px) rotate(${f.a + f.spin}deg) scale(0.55)`, opacity: 1 },
        { transform: `translate(${p.x + (p.x >= gripX ? 70 : -70)}px,${p.y + 140}px) rotate(${f.a + f.spin * 1.5}deg) scale(0.55)`, opacity: 0 },
      ], { duration: 350, easing: 'ease-in', fill: 'forwards' }).addEventListener('finish', () => f.el.remove());
    } else {
      f.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).addEventListener('finish', () => f.el.remove());
    }
  }

  function awpShot(ev) {
    const m = ev.muzzle;
    burst(m, ev.angle, '#ffd23f', 18, 90);
    const tracer = svgEl('line', { class: 'tracer', x1: m.x, y1: m.y, x2: ev.x, y2: ev.y }, fx);
    tracer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140 }).addEventListener('finish', () => tracer.remove());
    hand.animate([
      { transform: `${handShift} rotate(${aim}deg)` },
      { transform: `${handShift} rotate(${aim}deg) translate(0px,18px)` },
      { transform: `${handShift} rotate(${aim}deg)` },
    ], { duration: 180 });
    // bolt action
    setTimeout(() => hand.animate([
      { transform: `${handShift} rotate(${aim}deg)` },
      { transform: `${handShift} rotate(${aim + 7}deg) translate(0px,8px)`, offset: 0.4 },
      { transform: `${handShift} rotate(${aim}deg)` },
    ], { duration: 260 }), 300);
    shake(ev.hit ? 11 : 7);
    flash('#fff6c8');
  }

  function bulletHole(p) {
    const b = CFG().booth;
    if (p.x < b.left || p.x > b.right || p.y < b.top || p.y > b.bottom) return;
    const hole = svgEl('g', { class: 'hole' }, decals);
    svgEl('circle', { cx: p.x, cy: p.y, r: 6, fill: 'none', stroke: '#c9b79c', 'stroke-width': 1.5 }, hole);
    svgEl('circle', { cx: p.x, cy: p.y, r: 4, fill: '#120a08' }, hole);
    hole.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 1500 })
      .addEventListener('finish', () => hole.remove());
  }

  function helmetOff(ev) {
    const node = targetNodes.get(ev.id);
    if (!node || !node.helmet) return;
    node.helmet.remove();
    node.helmet = null;
    const h = svgEl('use', { href: '#helmet-art' }, fx);
    const dir = Math.random() < 0.5 ? -1 : 1;
    h.animate([
      { transform: `translate(${node.x}px,${node.y}px) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${node.x + dir * 60}px,${node.y - 90}px) rotate(${dir * 120}deg)`, opacity: 1, offset: 0.4 },
      { transform: `translate(${node.x + dir * 120}px,${node.y + 120}px) rotate(${dir * 300}deg)`, opacity: 0 },
    ], { duration: 650, easing: 'ease-out' }).addEventListener('finish', () => h.remove());
    node.body.animate([{ transform: 'scale(1.15,0.85)' }, { transform: 'scale(1,1)' }], { duration: 160 });
    burst({ x: node.x, y: node.y - 150 }, 0, '#cfd8dc', 16, 160);
  }

  function onEvent(ev, game) {
    switch (ev.type) {
      case 'start':
        for (const n of targetNodes.values()) n.g.remove();
        targetNodes.clear();
        fx.replaceChildren();
        decals.replaceChildren();
        flying.clear();
        shownScore = -1;
        showBanner('VAI!');
        break;
      case 'throw': kick(); throwBat(ev, game); break;
      case 'batLand': batLand(ev); break;
      case 'awpShot': kick(); awpShot(ev); break;
      case 'dryFire':
        awpReload.animate([{ background: '#ff4d4d' }, { background: '#f1c40f' }], { duration: 250 });
        break;
      case 'miss':
        if (game.phase === 'playing' || Math.random() < 0.6) shout(MISS_LINE, ev, 'miss');
        if (ev.weapon === 'awp') bulletHole(ev);
        break;
      case 'hit': {
        const node = targetNodes.get(ev.id);
        if (node) whack(node, ev.weapon === 'awp');
        const p = { x: ev.x, y: ev.y };
        if (ev.weapon === 'awp') { burst(p, 0, '#ff8c1a', 20, 160); shake(ev.collateral ? 16 : 12); }
        else { burst(p, Math.random() * 40, '#ffe14d', 14, 140); shake(4); }
        shout(`+${ev.points}`, p, 'points', { rise: 60 });
        let dy = 34;
        if (ev.headshot) { shout('HEADSHOT!', { x: p.x, y: p.y - dy }, 'big', { duration: 1000 }); dy += 34; }
        if (ev.collateral) { shout('COLLATERAL!', { x: ev.tx, y: p.y - dy }, 'gold big', { duration: 1100 }); dy += 34; }
        if (ev.pierced) shout('CLANK!', { x: ev.tx, y: p.y + 30 }, 'blue');
        if (ev.targetType === 'golden') {
          confetti(p, ['#ffd700', '#fff6a8', '#f39c12'], 18);
          shout(ev.reward === 'time' ? '+2s' : 'PONTOS ×2!', { x: p.x, y: p.y - dy }, 'gold big', { duration: 1200 });
        } else if (!ev.headshot && !ev.collateral && Math.random() < 0.3) {
          shout(HIT_LINES[Math.floor(Math.random() * HIT_LINES.length)], { x: p.x, y: p.y - dy }, '', { delay: 80 });
        }
        break;
      }
      case 'armorBreak':
        helmetOff(ev);
        shout('CLANK!', { x: ev.x, y: ev.y - 160 }, 'blue');
        shout(`+${ev.points}`, { x: ev.x, y: ev.y - 120 }, 'points', { delay: 60 });
        shake(3);
        break;
      case 'hostage': {
        const node = targetNodes.get(ev.id);
        if (node) whack(node, true);
        shout('REFÉM! -3s', { x: ev.tx, y: ev.y }, 'big', { duration: 1200, rise: 70 });
        flash('#ff2020');
        flash('#ff2020');
        shake(10);
        break;
      }
      case 'comboLevel':
        if (ev.up) showBanner(ev.level === 3 ? 'FEVER!' : `×${ev.level + 1}!`, ev.level === 3 ? 'fever' : '');
        break;
      case 'comboBreak':
        if (ev.combo >= 5) shout(`COMBO ${ev.combo} PERDIDO`, { x: 1170, y: 600 }, 'miss', { rise: 30 });
        break;
      case 'balloonPop': {
        const g = balloonNodes.get(ev.id);
        if (g) { g.remove(); balloonNodes.delete(ev.id); }
        confetti(ev, ['#fff', '#7fdbff', '#f1c40f'], 14);
        burst(ev, 0, '#7fdbff', 22, 180);
        shout(ev.reward === 'slowmo' ? 'SLOW-MO!' : '+3s', { x: ev.x, y: ev.y - 20 }, 'blue big', { duration: 1200 });
        break;
      }
      case 'overtime': showBanner('OVERTIME!', 'red'); break;
      case 'end': showBanner('TEMPO!', 'red'); break;
    }
  }

  TAN.renderer = { init, frame, onEvent, aimAt, setWeapon, setFace, setName, setMuted, kick, shout, banner: showBanner };
})(typeof window !== 'undefined' ? window : globalThis);
