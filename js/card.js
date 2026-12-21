// card: the end-of-round result card, drawn on a canvas so it can be downloaded or copied as a PNG.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const W = 1200, H = 630;
  const FONT = "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif";

  const imageCache = new Map();
  function loadImage(src) {
    if (!imageCache.has(src)) {
      imageCache.set(src, new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
      }));
    }
    return imageCache.get(src);
  }

  // Tier colours: Silver, Gold Nova, Master Guardian, Eagle, Supreme, Global Elite.
  function tier(index) {
    if (index <= 5) return { name: 'silver', from: '#dfe6ec', to: '#8e9ba6', ink: '#1b1b2f' };
    if (index <= 9) return { name: 'gold', from: '#ffe680', to: '#c99a0e', ink: '#1b1b2f' };
    if (index <= 13) return { name: 'mg', from: '#9fd3ff', to: '#2f6fb0', ink: '#fff' };
    if (index <= 15) return { name: 'eagle', from: '#ffb199', to: '#b8322a', ink: '#fff' };
    if (index === 16) return { name: 'smfc', from: '#e3b5ff', to: '#6d2fa8', ink: '#fff' };
    return { name: 'ge', from: '#fff6c2', to: '#e0a800', ink: '#3a1d00' };
  }

  function text(ctx, s, x, y, size, color, opts) {
    const o = opts || {};
    ctx.font = `${o.weight || 900} ${size}px ${FONT}`;
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'alphabetic';
    if (o.maxWidth) {
      let sz = size;
      while (sz > 10 && ctx.measureText(s).width > o.maxWidth) { sz -= 1; ctx.font = `${o.weight || 900} ${sz}px ${FONT}`; }
    }
    if (o.stroke) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = o.strokeWidth || 6;
      ctx.strokeStyle = o.stroke;
      ctx.strokeText(s, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  }

  function starPath(ctx, cx, cy, spikes, outer, inner) {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = Math.PI * i / spikes;
      ctx[i ? 'lineTo' : 'moveTo'](cx + r * Math.sin(a), cy - r * Math.cos(a));
    }
    ctx.closePath();
  }

  function drawBackground(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#141b33');
    g.addColorStop(1, '#3a2a5c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    [[60, 120], [150, 560], [1130, 110], [1150, 590], [420, 600], [980, 600], [30, 330]].forEach(([x, y]) => {
      ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
    });
    // wall stripes behind the panels
    ctx.save();
    ctx.globalAlpha = 0.35;
    for (let x = 0; x < W; x += 80) {
      ctx.fillStyle = '#7b1e2b'; ctx.fillRect(x, 70, 40, H - 70);
      ctx.fillStyle = '#6a1824'; ctx.fillRect(x + 40, 70, 40, H - 70);
    }
    ctx.restore();
    // awning
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 58);
    for (let x = W; x > 0; x -= 80) ctx.ellipse(x - 40, 58, 40, 18, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.clip();
    for (let x = 0; x < W; x += 80) {
      ctx.fillStyle = '#e74c3c'; ctx.fillRect(x, 0, 40, 80);
      ctx.fillStyle = '#f5f5f5'; ctx.fillRect(x + 40, 0, 40, 80);
    }
    ctx.restore();
    // counter at the bottom
    ctx.fillStyle = '#a5651f'; ctx.fillRect(0, H - 34, W, 34);
    ctx.fillStyle = '#d9a05b'; ctx.fillRect(0, H - 34, W, 5);
  }

  function drawSign(ctx, name) {
    ctx.fillStyle = '#1b1b2f';
    ctx.strokeStyle = '#f1c40f';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(330, 14, 540, 62, 10); ctx.fill(); ctx.stroke();
    text(ctx, TAN.signTitle(name), W / 2, 46, 36, '#f1c40f', { align: 'center', baseline: 'middle', maxWidth: 500 });
    ctx.fillStyle = '#fff3b0';
    for (let x = 338; x <= 862; x += 26) {
      ctx.beginPath(); ctx.arc(x, 11, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, 79, 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  async function drawFace(ctx, face, cx, cy) {
    // wooden target ring
    ctx.save();
    ctx.fillStyle = '#a5651f';
    ctx.strokeStyle = '#3e2723';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(cx, cy, 168, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7b1e2b';
    ctx.beginPath(); ctx.arc(cx, cy, 150, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    try {
      if (face && face.url) {
        const img = await loadImage(face.url);
        const rx = 92, ry = 140;
        ctx.save();
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
        const s = Math.max((rx * 2) / img.width, (ry * 2) / img.height);
        ctx.drawImage(img, cx - img.width * s / 2, cy - img.height * s / 2, img.width * s, img.height * s);
        ctx.restore();
      } else {
        const img = await loadImage(TAN.DEFAULT_FACE);
        const b = TAN.DEFAULT_FACE_BOX, s = 290 / b.h;
        ctx.drawImage(img, cx - b.w * s / 2, cy - b.h * s / 2 + 10, b.w * s, b.h * s);
      }
    } catch (e) {
      text(ctx, '?', cx, cy, 120, '#f1c40f', { align: 'center', baseline: 'middle' });
    }

    // green crosshair on the can (or the uploaded face)
    ctx.save();
    ctx.fillStyle = '#00ff00';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5;
    const hx = cx, hy = cy - 8;
    [[-2.5, -30, 5, 20], [-2.5, 10, 5, 20], [-30, -2.5, 20, 5], [10, -2.5, 20, 5]].forEach(([x, y, w, h]) => {
      ctx.fillRect(hx + x, hy + y, w, h); ctx.strokeRect(hx + x, hy + y, w, h);
    });
    ctx.restore();
  }

  function drawRank(ctx, rank, x, y) {
    const t = tier(rank.index);
    const w = 470, h = 96;
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, t.from);
    g.addColorStop(1, t.to);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#1b1b2f'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.stroke();
    // stars: more for higher ranks
    const stars = 1 + Math.floor(rank.index / 4);
    ctx.fillStyle = t.ink;
    for (let i = 0; i < stars; i++) { starPath(ctx, x + 30 + i * 26, y + 26, 5, 10, 4.5); ctx.fill(); }
    text(ctx, 'RANK', x + w - 18, y + 30, 16, t.ink, { align: 'right' });
    text(ctx, rank.name.toUpperCase(), x + w / 2, y + 72, 32, t.ink, { align: 'center', maxWidth: w - 36 });
  }

  function statBox(ctx, label, value, x, y, w) {
    ctx.fillStyle = 'rgba(27,27,47,0.88)';
    ctx.strokeStyle = '#f1c40f';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(x, y, w, 86, 10); ctx.fill(); ctx.stroke();
    text(ctx, label, x + 16, y + 28, 16, '#ffe9b0');
    text(ctx, value, x + 16, y + 70, 36, '#fff', { maxWidth: w - 28 });
  }

  // data: { summary, name, face: {url}|null, best, previousBest, isRecord, date }
  async function render(canvas, data) {
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const s = data.summary;
    drawBackground(ctx);
    drawSign(ctx, data.name);
    await drawFace(ctx, data.face, 250, 345);

    const X = 500;
    drawRank(ctx, s.rank, X + 120, 104);
    // score
    text(ctx, 'SCORE', X + 20, 250, 20, '#ffe9b0');
    text(ctx, String(s.score), X + 20, 330, 84, '#f1c40f', { stroke: '#000', strokeWidth: 9, maxWidth: 420 });
    const ref = data.isRecord ? data.previousBest : data.best;
    if (ref) text(ctx, `${data.isRecord ? 'RECORDE ANTERIOR' : 'RECORDE'} ${ref.score}`, W - 30, 250, 20, '#ffe9b0', { align: 'right' });

    const bw = 215, gap = 12, y1 = 360, y2 = 458;
    statBox(ctx, 'PRECISÃO', `${Math.round(s.accuracy * 100)}%`, X + 20, y1, bw);
    statBox(ctx, 'MAIOR STREAK', String(s.maxCombo), X + 20 + bw + gap, y1, bw);
    statBox(ctx, 'ARMA FAVORITA', s.favoriteWeapon, X + 20 + 2 * (bw + gap), y1, bw - 40);
    const extras = `${s.headshots} HS · ${s.collaterals} COLL · ${s.hostagesHit} REFÉNS`;
    statBox(ctx, 'EXTRAS', extras, X + 20, y2, 3 * bw + 2 * gap - 40);

    text(ctx, `${data.date} · ${TAN.signTitle(data.name).toLowerCase()}`, 30, H - 10, 16, '#3e2723', { weight: 800 });
    text(ctx, `${data.bot ? 'jogado pelo BOT · ' : ''}${s.kills} alvos · ${s.shots} tiros`, W - 30, H - 10, 16, '#3e2723', { align: 'right', weight: 800 });

    if (data.duel) {
      const color = { 'VITÓRIA': '#7dff8a', 'DERROTA': '#ff8a80' }[data.duel.text] || '#ffd54f';
      text(ctx, data.duel.text, 250, 546, 30, color, { align: 'center', stroke: '#000', strokeWidth: 6, maxWidth: 440 });
      text(ctx, `${data.duel.mine} – ${data.duel.rival}`, 250, 578, 24, '#fff', { align: 'center' });
    }

    if (data.isRecord) {
      ctx.save();
      ctx.translate(140, 150);
      ctx.rotate(-0.32);
      ctx.fillStyle = '#e74c3c';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(-120, -26, 240, 52, 8); ctx.fill(); ctx.stroke();
      text(ctx, 'NOVO RECORDE!', 0, 2, 28, '#fff', { align: 'center', baseline: 'middle' });
      ctx.restore();
    }
  }

  function toBlob(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
  }

  async function download(canvas, filename) {
    const blob = await toBlob(canvas);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function copy(canvas) {
    if (!navigator.clipboard || !root.ClipboardItem) throw new Error('clipboard unavailable');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(canvas) })]);
  }

  TAN.card = { render, download, copy, toBlob };
})(typeof window !== 'undefined' ? window : globalThis);
