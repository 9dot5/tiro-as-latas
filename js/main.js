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
  let botOn = false, botRound = false;   // botRound: the bot fired in this round, so it does not count as a record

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
    botRound = false;
    game.start();
  }

  // ---- result card ----
  function cardData() {
    return {
      summary: lastSummary, name, face, bot: lastRecord.bot, best: S.data.best, previousBest: lastRecord.previousBest, isRecord: lastRecord.isRecord,
      date: new Date().toLocaleDateString('pt-PT'),
    };
  }

  async function showCard(summary) {
    lastSummary = summary;
    lastRecord = botRound ? { isRecord: false, previousBest: S.data.best, bot: true } : S.recordGame(summary);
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

  stage.addEventListener('pointermove', e => { if (!botOn) R.aimAt(toStage(e)); });

  stage.addEventListener('pointerdown', e => {
    if (!e.isTrusted) return;              // no scripted clicks
    if (e.button !== 0 || e.target.closest('.btn')) return;
    if (botOn) setBot(false);              // a real click takes over from the bot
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
    else if (e.key === 'b' || e.key === 'B') { A.unlock(); setBot(!botOn); }
    else if ((e.key === 'Enter' || e.key === ' ') && game.phase !== 'playing') { e.preventDefault(); start(); }
  });

  // ---- demo bot ----
  // It plays through the same calls as a person: switch weapon, glide the crosshair, fire. Its rounds are
  // not saved as records. B or the BOT button turns it on and off; ?bot=1 starts with it on.
  const botBtn = $('bot-btn'), botText = $('bot-text');
  const bot = { plan: null, aim: { x: 640, y: 420 }, fireAt: 0, restartAt: 0, busy: new Map() };

  function setBot(on) {
    botOn = on;
    botBtn.classList.toggle('on', on);
    botText.textContent = on ? 'BOT: ON' : 'BOT: OFF';
    bot.plan = null;
    bot.restartAt = performance.now() + (game.phase === 'over' ? 4000 : 600);
  }

  function botStep(now, dt) {
    if (game.phase !== 'playing') {
      if (now >= bot.restartAt) start();
      return;
    }
    for (const [t, until] of bot.busy) if (now > until) bot.busy.delete(t);
    if (bot.plan && !TAN.bot.aimFor(game, bot.plan)) bot.plan = null;
    if (!bot.plan) {
      bot.plan = TAN.bot.plan(game, bot.busy);
      if (!bot.plan) return;
      bot.plan.miss = Math.random() < 0.07 ? (Math.random() < 0.5 ? -1 : 1) * 115 : 0;   // a human misses sometimes
      bot.fireAt = now + 170 + Math.random() * 200;                                      // reaction time
    }
    const goal = TAN.bot.aimFor(game, bot.plan);
    // A deliberate miss must not land on a hostage.
    if (bot.plan.miss && !TAN.bot.hitsHostage(game, { x: goal.x + bot.plan.miss, y: goal.y }, bot.plan.weapon)) goal.x += bot.plan.miss;
    const k = Math.min(1, dt / 60);                                                      // glide the crosshair
    bot.aim.x += (goal.x - bot.aim.x) * k;
    bot.aim.y += (goal.y - bot.aim.y) * k;
    R.aimAt(bot.aim);
    if (weapon !== bot.plan.weapon) { setWeapon(bot.plan.weapon); bot.fireAt = Math.max(bot.fireAt, now + 120); }
    if (now < bot.fireAt || Math.hypot(goal.x - bot.aim.x, goal.y - bot.aim.y) > 14) return;
    botRound = true;
    const p = { x: goal.x, y: goal.y };
    if (bot.plan.weapon === 'awp') game.fireAwp(p);
    else { game.fireBat(p); if (bot.plan.kind === 'target') bot.busy.set(bot.plan.ref, now + 450); }
    bot.plan = null;
  }

  botBtn.addEventListener('click', () => { A.unlock(); setBot(!botOn); });
  if (params.get('bot') === '1') setBot(true);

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
        bot.restartAt = performance.now() + 7000;   // let the card be seen before the bot plays again
        setTimeout(() => showCard(ev.summary), 900);
      }
    }
    if (botOn) botStep(now, dt);
    R.frame(game, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window);
