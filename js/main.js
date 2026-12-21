// main: input, the frame loop, and the wiring between gameState, renderer, audio, storage and card.
(function (root) {
  'use strict';
  const TAN = root.TAN;
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  const R = TAN.renderer, A = TAN.audio, S = TAN.storage, M = TAN.music, V = TAN.vault, U = TAN.duelUi;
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
  let aimed = null;         // keyboard play: { kind, ref } of the chosen target
  let pointer = { x: 640, y: 420 };
  const booth = $('booth');
  let botOn = false, botRound = false;   // botRound: the bot fired in this round, so it does not count as a record

  function cleanName(s) {
    return String(s || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().toUpperCase().slice(0, 14);
  }
  const fileSlug = () => TAN.signTitle(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
  let name = cleanName(params.get('name')) || TAN.DEFAULT_NAME;

  R.init();
  TAN.decor.init();
  TAN.layout.init();
  R.setName(name);

  // Sound may only start after a click or key press.
  function unlock() { A.unlock(); M.unlock(); }

  const live = $('live');
  function say(text) { live.textContent = text; }        // read aloud by screen readers
  const dialogOpen = () => !!document.querySelector('dialog[open]');

  // Settings of the session that has just been opened (or closed).
  function applySettings() {
    const s = S.data.settings;
    name = cleanName(params.get('name')) || cleanName(s.name) || TAN.DEFAULT_NAME;
    R.setName(name);
    showMuted(s.muted);
    M.setVolume(s.volume);
    M.setOn(s.music);
  }

  function toStage(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(stage.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  }

  function setWeapon(w) {
    if (w === weapon) return;
    weapon = w;
    R.setWeapon(w);
    document.querySelectorAll('.weapon').forEach(b => b.setAttribute('aria-pressed', b.dataset.weapon === w));
    A.play('swap');
  }

  function toggleMute() {
    showMuted(!A.muted);
    S.setSetting('muted', A.muted);
  }

  function showMuted(m) {
    A.setMuted(m);
    R.setMuted(m);
    $('mute-btn').setAttribute('aria-pressed', !m);
  }

  function toggleMusic() {
    M.setOn(!M.on);
    S.setSetting('music', M.on);
  }

  function start() {
    if (game.phase === 'playing') return;
    if (!V.kind || V.expired) { lock(); return; }
    if (U.active) { U.ready(); return; }   // in a duel both must be ready
    begin();
  }

  function begin(seed) {
    if (seed !== undefined) game.setSeed(seed);
    unlock();
    hideCard();
    if (document.activeElement && booth.contains(document.activeElement)) document.activeElement.blur();   // Space now fires
    aimed = null;
    startBtn.classList.add('disabled');
    botRound = false;
    V.save(S.data);                        // playing counts as use: the session stays open
    game.start();
  }

  // ---- result card ----
  function cardData() {
    return {
      summary: lastSummary, name, face, bot: lastRecord.bot, best: S.data.best, previousBest: lastRecord.previousBest, isRecord: lastRecord.isRecord,
      date: new Date().toLocaleDateString('pt-PT'), duel: U.result(),
    };
  }

  async function showCard(summary) {
    lastSummary = summary;
    lastRecord = botRound ? { isRecord: false, previousBest: S.data.best, bot: true } : S.recordGame(summary);
    nameInput.value = name;
    status.textContent = '';
    await TAN.card.render(canvas, cardData());
    showStats(summary);
    if (game.phase === 'playing') return;                   // a new round already started
    const text = `${summary.rank.name}, ${summary.score} pontos, precisão ${Math.round(summary.accuracy * 100)}%, maior streak ${summary.maxCombo}`;
    canvas.setAttribute('aria-label', `Cartão de resultado: ${text}`);
    overlay.hidden = false;
    booth.inert = true;
    if (!dialogOpen()) $('card-again').focus({ focusVisible: false });
    say(`Fim da ronda. ${text}.`);
    if (U.result()) duelStatus(U.result());
  }

  // The same numbers as text, for small screens where the ones on the card are tiny.
  function showStats(s) {
    const list = [['Pontos', s.score], ['Rank', s.rank.name], ['Precisão', `${Math.round(s.accuracy * 100)}%`], ['Maior streak', s.maxCombo]];
    $('card-stats').replaceChildren(...list.map(([k, v]) => {
      const col = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      col.className = 'col';
      dt.textContent = k;
      dd.textContent = v;
      col.append(dt, dd);
      return col;
    }));
  }

  function duelStatus(d) {
    status.textContent = d.over ? `${d.text}: ${d.mine} – ${d.rival}` : 'À espera que o rival acabe…';
    if (d.over) say(`Duelo. ${d.text}. ${d.mine} contra ${d.rival}.`);
  }

  function hideCard() {
    overlay.hidden = true;
    booth.inert = false;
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
  $('mute-btn').addEventListener('click', () => { unlock(); toggleMute(); });
  $('music-btn').addEventListener('click', () => { unlock(); toggleMusic(); });
  document.querySelectorAll('.weapon').forEach(btn => btn.addEventListener('click', () => { unlock(); setWeapon(btn.dataset.weapon); }));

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

  stage.addEventListener('pointermove', e => {
    if (botOn) return;
    aimed = null;
    pointer = toStage(e);
    R.aimAt(pointer);
  });

  stage.addEventListener('pointerdown', e => {
    if (!e.isTrusted) return;              // no scripted clicks
    if (e.button !== 0) return;
    if (botOn) setBot(false);              // a real click takes over from the bot
    unlock();
    aimed = null;
    pointer = toStage(e);
    fire(pointer);
  });

  function fire(p) {
    R.aimAt(p);
    if (weapon === 'awp') game.fireAwp(p);
    else game.fireBat(p);
  }

  // ---- keyboard play ----
  // The arrows walk through what is on the shelves, left to right, and the crosshair stays on the choice.
  const TARGET_NAMES = { normal: 'Lata', armored: 'Lata com capacete', golden: 'Lata dourada', hostage: 'Refém, não disparar' };
  const SHELVES = ['de cima', 'do meio', 'de baixo'];

  function chooseTarget(dir) {
    const list = game.targets.filter(t => game.hittable(t)).map(ref => ({ kind: 'target', ref }))
      .concat(game.balloons.map(ref => ({ kind: 'balloon', ref })))
      .sort((a, b) => a.ref.x - b.ref.x || a.ref.id - b.ref.id);
    if (!list.length) { say('Sem alvos'); return; }
    const i = aimed ? list.findIndex(c => c.ref === aimed.ref) : -1;
    aimed = list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length];
    say(aimed.kind === 'balloon' ? 'Balão' : `${TARGET_NAMES[aimed.ref.type]}, prateleira ${SHELVES[aimed.ref.row]}`);
  }

  function followChoice() {
    const p = aimed && TAN.bot.aimFor(game, { kind: aimed.kind, ref: aimed.ref, weapon });
    if (!p) { aimed = null; return; }
    if (aimed.kind === 'target') p.y = TAN.CFG.plankTops[aimed.ref.row] - 70;   // the middle: headshots are for the mouse
    pointer = p;
    R.aimAt(p);
  }

  stage.addEventListener('wheel', e => {
    e.preventDefault();
    setWeapon(weapon === 'bat' ? 'awp' : 'bat');
  }, { passive: false });

  document.addEventListener('keydown', e => {
    if (e.target === nameInput || dialogOpen() || e.ctrlKey || e.altKey || e.metaKey) return;
    const onButton = e.target.closest && e.target.closest('button');
    const playing = game.phase === 'playing';
    if (e.key === '1') setWeapon('bat');
    else if (e.key === '2') setWeapon('awp');
    else if (e.key === 'm' || e.key === 'M') { unlock(); toggleMute(); }
    else if (e.key === 'n' || e.key === 'N') { unlock(); toggleMusic(); }
    else if (e.key === 'b' || e.key === 'B') { unlock(); setBot(!botOn); }
    else if (playing && /^Arrow/.test(e.key)) {
      e.preventDefault();
      if (botOn) setBot(false);
      chooseTarget(e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
    } else if (playing && !botOn && !e.repeat && (e.key === 'f' || e.key === 'F' || (e.key === ' ' && !onButton))) {
      e.preventDefault();
      if (aimed) followChoice();
      fire(pointer);
    } else if ((e.key === 'Enter' || e.key === ' ') && !playing && !onButton) { e.preventDefault(); start(); }
  });

  // ---- demo bot ----
  // It plays through the same calls as a person: switch weapon, glide the crosshair, fire. Its rounds are
  // not saved as records. B or the BOT button turns it on and off; ?bot=1 starts with it on.
  const botBtn = $('bot-btn'), botText = $('bot-text');
  const bot = { plan: null, aim: { x: 640, y: 420 }, fireAt: 0, restartAt: 0, busy: new Map() };

  function setBot(on) {
    if (on && U.active) { R.banner('SEM BOT NO DUELO'); return; }
    botOn = on;
    botBtn.classList.toggle('on', on);
    botBtn.setAttribute('aria-pressed', on);
    aimed = null;
    botText.textContent = on ? 'BOT: ON' : 'BOT: OFF';
    bot.plan = null;
    bot.restartAt = performance.now() + (game.phase === 'over' ? 4000 : 600);
  }

  function botStep(now, dt) {
    if (game.phase !== 'playing') {
      if (now >= bot.restartAt && V.kind) start();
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

  botBtn.addEventListener('click', () => { unlock(); setBot(!botOn); });

  // ---- music panel ----
  const songs = $('songs'), songsUpload = $('songs-upload');

  function showMusic() {
    const t = M.title;
    $('music-btn').classList.toggle('off', !M.on);
    $('music-btn').setAttribute('aria-pressed', M.on);
    $('music-title').textContent = t.length > 19 ? t.slice(0, 18) + '…' : t;
    $('songs-now').textContent = M.on ? t : 'desligada';
    $('songs-xmas').hidden = !M.tracks.length;
    $('songs-list').replaceChildren(...(M.tracks.length ? M.tracks : M.SONGS.map(s => s.title)).map(title => {
      const li = document.createElement('li');
      li.textContent = title;                            // file names are text, never HTML
      if (title === t) li.setAttribute('aria-current', 'true');
      return li;
    }));
  }
  M.onChange = showMusic;

  $('songs-btn').addEventListener('click', () => {
    unlock();
    $('songs-volume').value = Math.round(M.volume * 100);
    $('songs-status').textContent = '';
    showMusic();
    songs.showModal();
  });
  $('songs-close').addEventListener('click', () => songs.close());
  $('songs-add').addEventListener('click', () => songsUpload.click());
  $('songs-next').addEventListener('click', () => M.next());
  $('songs-xmas').addEventListener('click', () => M.useBuiltIn());
  $('songs-volume').addEventListener('input', e => M.setVolume(e.target.value / 100));
  $('songs-volume').addEventListener('change', () => S.setSetting('volume', M.volume));
  songsUpload.addEventListener('change', () => {
    unlock();
    const n = M.addFiles(songsUpload.files);
    songsUpload.value = '';
    if (n && !M.on) toggleMusic();
    $('songs-status').textContent = n ? (n === 1 ? '1 música carregada.' : `${n} músicas carregadas.`) : 'Nenhum desses ficheiros é de música.';
  });

  // ---- sign-in ----
  const entry = $('entry'), entryStatus = $('entry-status');
  const ENTRY_ERRORS = {
    unsupported: 'Este browser não suporta passkeys nesta página. Podes jogar com a sessão temporária.',
    'no-prf': 'Este dispositivo cria passkeys, mas não consegue cifrar os recordes com elas. Podes jogar com a sessão temporária.',
    NotAllowedError: 'Cancelado ou sem resposta. Nada foi guardado.',
    OperationError: 'Não consegui decifrar os recordes com essa credencial.',
  };

  function showEntry(message) {
    const kind = V.kind;
    $('entry-title').textContent = kind ? 'A tua sessão' : 'Bem-vindo à feira';
    $('entry-text').textContent = kind === 'guest' ? 'Estás numa sessão temporária e cifrada, sem dados pessoais.'
      : kind === 'passkey' ? 'Entraste com a tua credencial privada. Os recordes ficam cifrados neste browser.'
        : `${U.invited ? 'Convidaram-te para um duelo. ' : ''}Não pedimos nome, email nem conta. Escolhe como queres entrar.`;
    $('enter-guest').hidden = !!kind;
    $('enter-signin').hidden = kind === 'passkey' || !V.hasPasskey || !V.supported();
    $('enter-create').hidden = kind === 'passkey' || V.hasPasskey || !V.supported();
    $('enter-end').hidden = !kind;
    $('end-note').textContent = kind === 'guest' ? 'Apaga já o que está nesta sessão.' : 'Os recordes continuam cifrados até voltares a entrar.';
    $('enter-forget').hidden = !V.hasPasskey;
    $('entry-close').hidden = !kind;
    $('key-form').hidden = !!kind;
    $('key-box').hidden = !kind;
    $('key-show').hidden = true;
    $('key-make').hidden = false;
    entryStatus.textContent = message || '';
    if (!entry.open) entry.showModal();
  }

  // ---- game keys: go on with a saved game, here or on another device ----
  const K = TAN.savekey, BAD_KEY = 'Essa chave não é válida ou está incompleta.';
  let saved = null;                                      // the game of the key that is being opened
  const about = d => `Chave lida: ${d.best ? `recorde de ${d.best.score} pontos, ` : ''}${d.games === 1 ? '1 ronda' : `${d.games} rondas`}.`;

  $('key-make').addEventListener('click', () => {
    if (!S.data.saveId) { S.data.saveId = K.newId(); V.save(S.data); }
    const key = K.encode(S.data);
    $('key-out').value = key;
    TAN.qr.toCanvas($('key-qr'), U.base() + K.MARK + key);
    $('key-make').hidden = true;
    $('key-show').hidden = false;
  });
  $('key-copy').addEventListener('click', () => navigator.clipboard.writeText($('key-out').value).then(
    () => { entryStatus.textContent = 'Chave copiada.'; },
    () => { $('key-out').select(); entryStatus.textContent = 'Copia a chave selecionada.'; }));
  $('key-form').addEventListener('submit', e => {
    e.preventDefault();
    const d = K.decode(K.find($('key-code').value) || '');
    if (!d) { entryStatus.textContent = BAD_KEY; return; }
    saved = d;
    enter(() => V.openGuest(S.data));
  });

  // Opened from the link in a key's QR code. The key is taken out of the address bar at once.
  function readKeyLink() {
    if (!location.hash.startsWith(K.MARK)) return;
    const key = K.find(location.hash), d = key && K.decode(key);
    history.replaceState(null, '', location.pathname + location.search);
    if (!d) { showEntry(BAD_KEY); return; }
    if (V.kind) {                                        // a game is already open: join the two
      S.load(K.merge(S.data, d));
      V.save(S.data);
      applySettings();
      showEntry(`${about(d)} Juntei-a a este jogo.`);
      return;
    }
    saved = d;                                           // also joins the records if the player signs in instead
    showEntry(`${about(d)} Carrega em Continuar.`);
    $('key-code').value = key;
  }
  root.addEventListener('hashchange', readKeyLink);

  // Runs one sign-in action with the buttons blocked, and reports what went wrong.
  async function enter(action) {
    const buttons = entry.querySelectorAll('button');
    buttons.forEach(b => { b.disabled = true; });
    entryStatus.textContent = 'Um momento…';
    try {
      const data = await action();
      S.load(saved ? K.merge(data, saved) : data);
      if (saved) { saved = null; $('key-code').value = ''; V.save(S.data); }
      applySettings();
      entry.close();
      unlock();
      U.followInvite();
    } catch (e) {
      entryStatus.textContent = ENTRY_ERRORS[e.code] || ENTRY_ERRORS[e.name] || 'A credencial não passou na verificação. Não entraste.';
    } finally {
      buttons.forEach(b => { b.disabled = false; });
    }
  }

  async function lock(message) {
    if (botOn) setBot(false);
    U.leave();
    await V.close();
    S.reset();
    hideCard();
    applySettings();
    showEntry(message);
  }

  $('enter-guest').addEventListener('click', () => enter(() => V.openGuest(S.data)));
  $('enter-create').addEventListener('click', () => enter(() => V.createPasskey(S.data)));
  $('enter-signin').addEventListener('click', () => enter(() => V.signIn()));
  $('enter-end').addEventListener('click', () => lock('Sessão terminada.'));
  $('enter-forget').addEventListener('click', async () => {
    const b = $('enter-forget');
    if (!b.dataset.sure) {                               // two steps: this cannot be undone
      b.dataset.sure = '1';
      entryStatus.textContent = 'Tens a certeza? Carrega outra vez em «Apagar os meus dados».';
      return;
    }
    delete b.dataset.sure;
    await V.forget();
    lock('Credencial e recordes apagados deste browser.');
  });
  $('entry-close').addEventListener('click', () => entry.close());
  $('session-btn').addEventListener('click', () => { unlock(); showEntry(); });
  entry.addEventListener('close', () => {
    delete $('enter-forget').dataset.sure;
    if (!V.kind) showEntry();                            // Esc closes the panel only once inside
  });
  setInterval(() => {
    if (V.expired && game.phase !== 'playing' && !entry.open) lock('A sessão expirou por falta de uso.');
  }, 5000);

  // Installable, and playable without internet (needs https or localhost).
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});

  (async function boot() {
    const old = S.takeOld();
    showMusic();
    U.init({
      inside: () => !!V.kind,
      banner: R.banner,
      say,
      begin(seed) {
        if (botOn) setBot(false);
        if (game.phase === 'playing') game.phase = 'idle';   // a round of one's own is dropped for the duel
        begin(seed);
      },
      changed(result) {                              // a new round is coming, or the rival's score is final
        if (!result) { hideCard(); return; }
        if (overlay.hidden || !lastSummary) return;
        TAN.card.render(canvas, cardData());
        duelStatus(result);
      },
    });
    const data = await V.resume();
    if (data) S.load(data);
    else if (old) S.load(old);
    applySettings();
    if (!V.kind && params.get('bot') === '1') await V.openGuest(S.data);      // demo link: straight to the bot
    if (params.get('bot') === '1') setBot(true);
    else if (!V.kind && !U.delivering) showEntry();
    if (V.kind) U.followInvite();
    readKeyLink();
  })();

  // ---- loop ----
  let last = performance.now();
  function frame(now) {
    const dt = now - last;
    last = now;
    const paused = dialogOpen() && !U.active;   // the round waits while a panel is open, but not a rival
    if (!paused) game.update(dt);
    A.setRate(game.slowmoLeft > 0 ? 0.6 : 1);
    for (const ev of game.drainEvents()) {
      R.onEvent(ev, game);
      A.onEvent(ev);
      if (ev.type === 'start') say('Começou. 30 segundos.');
      else if (ev.type === 'overtime') say('Últimos 10 segundos.');
      else if (ev.type === 'hostage') say('Refém atingido. Menos 3 segundos.');
      if (ev.type === 'end') {
        U.ended(ev.summary.score);
        startBtn.classList.remove('disabled');
        bot.restartAt = performance.now() + 7000;   // let the card be seen before the bot plays again
        setTimeout(() => showCard(ev.summary), 900);
      }
    }
    if (botOn && !paused) botStep(now, dt);
    if (aimed) followChoice();
    U.frame(now, game);
    R.frame(game, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window);
