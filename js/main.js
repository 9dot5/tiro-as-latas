// main: input, the frame loop, and the wiring between gameState, renderer, audio, storage and card.
(function (root) {
  'use strict';
  const TAN = root.TAN;
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  const R = TAN.renderer, A = TAN.audio, S = TAN.storage;
  const seedParam = params.get('seed');
  const game = new TAN.Game({ seed: seedParam != null ? Number(seedParam) : null });
  TAN.game = game;          // handy in the console and for tests

  const stage = $('stage');
  const startBtn = $('start-btn');
  const faceUpload = $('face-upload');
  const overlay = $('card-overlay');
  const canvas = $('card-canvas');
  const nameInput = $('card-name');
  const status = $('card-status');

  let weapon = 'bat';
  let face = null;          // { url } when CHANGE FACE was used
  let lastSummary = null, lastRecord = null;

  function cleanName(s) {
    return String(s || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().toUpperCase().slice(0, 14);
  }
  const fileSlug = () => TAN.signTitle(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
  let name = cleanName(params.get('name')) || cleanName(S.data.settings.name) || TAN.DEFAULT_NAME;

  R.init();
  R.setName(name);
  R.setMuted(S.data.settings.muted);
  A.setMuted(S.data.settings.muted);

  function toStage(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(stage.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  }

  function setWeapon(w) {
    if (w === weapon) return;
    weapon = w;
    R.setWeapon(w);
    A.play('swap');
  }

  function toggleMute() {
    const m = !A.muted;
    A.setMuted(m);
    R.setMuted(m);
    S.setSetting('muted', m);
  }

  function start() {
    if (game.phase === 'playing') return;
    A.unlock();
    overlay.hidden = true;
    startBtn.classList.add('disabled');
    game.start();
  }

  // ---- result card ----
  function cardData() {
    return {
      summary: lastSummary, name, face, best: S.data.best, previousBest: lastRecord.previousBest, isRecord: lastRecord.isRecord,
      date: new Date().toLocaleDateString('pt-PT'),
    };
  }

  async function showCard(summary) {
    lastSummary = summary;
    lastRecord = S.recordGame(summary);
    nameInput.value = name;
    status.textContent = '';
    await TAN.card.render(canvas, cardData());
    if (game.phase !== 'playing') overlay.hidden = false;   // not if a new round already started
  }

  let renameTimer;
  nameInput.addEventListener('input', () => {
    clearTimeout(renameTimer);
    renameTimer = setTimeout(() => {
      name = cleanName(nameInput.value) || TAN.DEFAULT_NAME;
      R.setName(name);
      S.setSetting('name', name);
      if (lastSummary) TAN.card.render(canvas, cardData());
    }, 200);
  });

  $('card-again').addEventListener('click', start);
  $('card-download').addEventListener('click', async () => {
    await TAN.card.download(canvas, `${fileSlug()}-${lastSummary.score}.png`);
    status.textContent = 'PNG descarregado.';
  });
  $('card-copy').addEventListener('click', async () => {
    try {
      await TAN.card.copy(canvas);
      status.textContent = 'Cartão copiado: cola no Discord ou no WhatsApp.';
    } catch (e) {
      await TAN.card.download(canvas, `${fileSlug()}-${lastSummary.score}.png`);
      status.textContent = 'O browser não deixou copiar a imagem; descarreguei o PNG.';
    }
  });

  // ---- input ----
  startBtn.addEventListener('click', start);
  $('face-btn').addEventListener('click', () => faceUpload.click());
  $('mute-btn').addEventListener('click', () => { A.unlock(); toggleMute(); });
  document.querySelectorAll('.weapon').forEach(btn => btn.addEventListener('click', () => { A.unlock(); setWeapon(btn.dataset.weapon); }));

  faceUpload.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = ev => {
      face = { url: ev.target.result };
      R.setFace(face.url);
    };
    reader.readAsDataURL(file);
    faceUpload.value = '';
  });

  stage.addEventListener('pointermove', e => R.aimAt(toStage(e)));

  stage.addEventListener('pointerdown', e => {
    if (!e.isTrusted) return;              // no scripted clicks
    if (e.button !== 0 || e.target.closest('.btn')) return;
    A.unlock();
    const p = toStage(e);
    R.aimAt(p);
    if (weapon === 'awp') game.fireAwp(p);
    else game.fireBat(p);
  });

  stage.addEventListener('wheel', e => {
    e.preventDefault();
    setWeapon(weapon === 'bat' ? 'awp' : 'bat');
  }, { passive: false });

  document.addEventListener('keydown', e => {
    if (e.target === nameInput) return;
    if (e.key === '1') setWeapon('bat');
    else if (e.key === '2') setWeapon('awp');
    else if (e.key === 'm' || e.key === 'M') { A.unlock(); toggleMute(); }
    else if ((e.key === 'Enter' || e.key === ' ') && game.phase !== 'playing') { e.preventDefault(); start(); }
  });

  // ---- loop ----
  let last = performance.now();
  function frame(now) {
    const dt = now - last;
    last = now;
    game.update(dt);
    A.setRate(game.slowmoLeft > 0 ? 0.6 : 1);
    for (const ev of game.drainEvents()) {
      R.onEvent(ev, game);
      A.onEvent(ev);
      if (ev.type === 'end') {
        startBtn.classList.remove('disabled');
        setTimeout(() => showCard(ev.summary), 900);
      }
    }
    R.frame(game, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window);
