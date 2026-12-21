// duel-ui: the duel panel (QR codes, camera, links) and the flow of a duel: link up, both ready, same seed, result.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const D = TAN.duel, $ = id => document.getElementById(id);
  const SITE = 'https://9dot5.github.io/tiro-as-latas/';
  const ERRORS = {
    'bad-code': 'Esse código não é de um duelo, ou está incompleto.',
    'not-offer': 'Esse código é a resposta. Quem o deve ler é quem criou o duelo.',
    'not-answer': 'Esse é o código do convite. Falta ler o código que aparece no outro dispositivo.',
    'other-duel': 'Esse código é de outro duelo. Peçam um novo.',
    'no-network': 'Não encontrei nenhuma rede. Liga o Wi-Fi e tenta outra vez.',
    NotAllowedError: 'Sem acesso à câmara. Usa o link ou autoriza a câmara no browser.',
    NotFoundError: 'Não encontrei nenhuma câmara. Usa o link.',
  };

  let game = null;            // what main.js offers: { begin, inside, banner, say, changed }
  let link = '', invite = null, offer = null, retries = 0;
  let stream = null, scanning = 0;
  let mine = false, theirs = false, counting = false;     // who is ready
  let rival = null;           // { score, done, left } of the current or last round
  let playing = false, myEnd = null;
  const panel = () => $('duel');
  const status = t => { $('duel-status').textContent = t || ''; };
  const channel = root.BroadcastChannel ? new BroadcastChannel('tiro-as-latas.duelo') : null;

  // view: menu, offer (host shows a code), answer (guest shows a code), linked
  function show(view) {
    const V = {
      menu: ['Duelo', 'Dois dispositivos no mesmo Wi-Fi, ligados diretamente um ao outro. Ganha quem fizer mais pontos na mesma ronda.'],
      offer: ['1. Convida o rival', 'O rival aponta a câmara do telemóvel a este código. Depois aparece-lhe outro código, que tens de ler aqui.'],
      answer: ['2. Mostra a resposta', 'Quem te convidou tem de ler este código. Mantém esta página aberta.'],
      linked: ['Ligados!', 'A ligação é direta e cifrada. A ronda começa quando os dois carregarem em Pronto.'],
    }[view];
    $('duel-title').textContent = V[0];
    $('duel-text').textContent = V[1];
    const at = (...views) => !views.includes(view);
    $('duel-create').hidden = at('menu');
    $('duel-qr').hidden = $('duel-copy').hidden = at('offer', 'answer');
    $('duel-scan').hidden = at('menu', 'offer');
    $('duel-scan').textContent = view === 'offer' ? '2. Ler a resposta com a câmara' : 'Ler um convite com a câmara';
    $('duel-paste').hidden = at('menu', 'offer');
    $('duel-ready').hidden = at('linked');
    $('duel-leave').hidden = at('offer', 'answer', 'linked');
    $('duel-code').value = '';
  }

  function openPanel(view) {
    if (view) show(view);
    if (!panel().open) panel().showModal();
  }

  const base = () => (location.protocol === 'file:' ? SITE : location.origin + location.pathname);

  function showCode(code, view) {
    link = base() + D.MARK + code;
    TAN.qr.toCanvas($('duel-qr'), link);
    show(view);
  }

  const explain = e => status(ERRORS[e.code] || ERRORS[e.name] || 'Não consegui preparar o duelo neste browser.');

  async function create() {
    status('A preparar…');
    try { showCode(await D.host(), 'offer'); status(''); } catch (e) { if (e.code !== 'cancelled') explain(e); }
  }

  async function join(code) {
    status('A preparar a resposta…');
    try {
      offer = code;
      showCode(await D.join(code), 'answer');
      status('À espera de quem te convidou…');
    } catch (e) { if (e.code !== 'cancelled') { offer = null; show('menu'); explain(e); } }
  }

  // A code from the camera, a pasted link or an opened link.
  async function take(text) {
    const code = D.find(text);
    if (!code) { status(ERRORS['bad-code']); return; }
    try {
      if (D.waiting) { await D.accept(code); status('A ligar…'); return; }
      if (D.decode(code).kind === 'A') throw Object.assign(new Error('other-duel'), { code: 'other-duel' });
      await join(code);
    } catch (e) { explain(e); }
  }

  // ---- camera ----
  let reader = null;
  async function getReader() {
    if (reader) return reader;
    if (root.BarcodeDetector && (await root.BarcodeDetector.getSupportedFormats().catch(() => [])).includes('qr_code')) {
      const d = new root.BarcodeDetector({ formats: ['qr_code'] });
      reader = async c => { const r = await d.detect(c).catch(() => []); return r.length ? r[0].rawValue : null; };
      return reader;
    }
    if (!root.jsQR) {
      await new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = 'js/vendor/jsQR.js'; s.onload = ok; s.onerror = no;
        document.head.appendChild(s);
      });
    }
    reader = async c => { const r = root.jsQR(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height); return r && r.data; };
    return reader;
  }

  function stopCamera() {
    scanning++;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    const v = $('duel-video');
    v.srcObject = null;
    v.hidden = true;
  }

  async function scan() {
    if (stream) { stopCamera(); status(''); return; }
    const run = ++scanning, v = $('duel-video');
    try {
      if (!navigator.mediaDevices) throw Object.assign(new Error('camera'), { name: 'NotFoundError' });
      status('A abrir a câmara…');
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
      if (run !== scanning || !panel().open) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s;
      v.srcObject = s;
      v.hidden = false;
      await v.play();
      const read = await getReader(), c = document.createElement('canvas');
      c.getContext('2d', { willReadFrequently: true });
      status('Aponta ao código do outro dispositivo.');
      while (run === scanning) {
        if (v.videoWidth) {
          const k = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
          c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          const text = await read(c);
          if (run !== scanning) return;
          if (text && D.find(text)) { stopCamera(); await take(text); return; }
        }
        await new Promise(r => setTimeout(r, 120));
      }
    } catch (e) {
      if (run !== scanning) return;
      stopCamera();
      explain(e);
    }
  }

  // ---- the duel ----
  function board() {
    const on = D.open || playing;
    $('rival-board').setAttribute('display', on ? 'inline' : 'none');
    document.querySelector('[data-slot="rival"]').hidden = !on;
    TAN.layout.update();
    $('rival-score').textContent = rival ? (rival.left ? 'saiu' : rival.score) : '—';
  }

  function ready() {
    if (!D.open || mine || playing || counting) return;
    mine = true;
    D.send({ t: 'ready' });
    panel().close();
    if (!theirs) { game.banner('À ESPERA…'); game.say('Pronto. À espera do rival.'); }
    tryGo();
  }

  // The host picks the seed, so both rounds bring the same sequence.
  function tryGo() {
    if (D.role !== 'host' || !mine || !theirs) return;
    const seed = root.crypto.getRandomValues(new Uint32Array(1))[0];
    D.send({ t: 'go', seed });
    countdown(seed);
  }

  function countdown(seed) {
    mine = theirs = false;
    counting = true;
    rival = { score: 0, done: false, left: false };
    myEnd = null;
    panel().close();
    game.changed();                                       // hides the last card
    board();
    let n = 3;
    (function tick() {
      if (!D.open) { counting = false; return; }
      if (n) { game.banner(String(n)); game.say(String(n)); n--; setTimeout(tick, 900); return; }
      counting = false;
      playing = true;
      game.begin(seed);
    })();
  }

  function onMessage(m) {
    if (m.t === 'ready') { theirs = true; if (!mine) game.banner('RIVAL PRONTO'); tryGo(); }
    else if (m.t === 'go') { if (D.role === 'guest' && mine && !counting && !playing) countdown(m.seed); }
    else if (rival && (playing || myEnd !== null || counting)) {
      if (rival.done) return;
      rival.score = m.score;
      rival.done = m.t === 'end';
      board();
      if (rival.done && myEnd !== null) game.changed(result());
    }
  }

  // Result so far, for the card: null when this was not a duel round.
  function result() {
    if (!rival || myEnd === null) return null;
    const over = rival.done || rival.left;
    const text = rival.left && !rival.done ? 'O RIVAL SAIU' : !over ? 'RIVAL AINDA A JOGAR' : myEnd > rival.score ? 'VITÓRIA' : myEnd < rival.score ? 'DERROTA' : 'EMPATE';
    return { text, mine: myEnd, rival: rival.score, over };
  }

  let sent = 0;
  function frame(now, g) {                                // the running score, five times a second
    if (!playing || now - sent < 200) return;
    sent = now;
    D.send({ t: 'score', score: g.score, fever: g.fever });
  }

  function ended(score) {
    if (!playing) { rival = null; myEnd = null; return; }
    playing = false;
    myEnd = score;
    D.send({ t: 'end', score });
  }

  function init(g) {
    game = g;
    D.handlers = {
      open() {
        offer = null; mine = theirs = false; rival = null;
        stopCamera();
        openPanel('linked');
        status('');
        $('duel-ready').focus();
        board();
      },
      close() {
        mine = theirs = counting = false;
        if (rival && !rival.done) rival.left = true;
        board();
        game.say('O rival saiu do duelo.');
        if (myEnd !== null && rival) game.changed(result()); else if (!playing) game.banner('O RIVAL SAIU', 'red');
        if (panel().open) { show('menu'); status('O rival saiu do duelo.'); }
      },
      fail(role) {
        // The guest waited too long and gave up: make a fresh answer while its code is still on the screen.
        if (role === 'guest' && offer && panel().open && retries++ < 20) { join(offer); return; }
        show('menu');
        status('Não consegui ligar. Confirma que estão no mesmo Wi-Fi e cria um duelo novo. Alguns Wi-Fi públicos não deixam.');
      },
      message: onMessage,
    };
    $('duel-btn').addEventListener('click', () => {
      status(D.supported ? '' : 'Este browser não suporta ligações diretas.');
      openPanel(D.open ? 'linked' : D.role ? null : 'menu');
    });
    $('duel-create').addEventListener('click', create);
    $('duel-scan').addEventListener('click', scan);
    $('duel-paste').addEventListener('submit', e => { e.preventDefault(); take($('duel-code').value); });
    $('duel-copy').addEventListener('click', () => navigator.clipboard.writeText(link).then(() => status('Link copiado.'), () => status('O browser não deixou copiar.')));
    $('duel-ready').addEventListener('click', ready);
    $('duel-leave').addEventListener('click', leave);
    $('duel-close').addEventListener('click', () => panel().close());
    panel().addEventListener('close', stopCamera);

    // A phone's own camera app opens the code as a link, in a new tab. An answer opened like that is handed to the
    // tab that is waiting for it.
    if (channel) channel.onmessage = e => {
      const m = e.data || {};
      if (typeof m.answer === 'string' && D.waiting) { channel.postMessage({ taken: true }); openPanel(); take(m.answer); }
      if (m.taken === true && invite === 'answer') status('Entregue. Volta ao separador do jogo: podes fechar este.');
    };
    root.addEventListener('hashchange', readLink);
    readLink();
  }

  function leave() {
    offer = null;
    D.close();
    mine = theirs = counting = false;
    board();
    show('menu');
    status('');
  }

  // The page was opened from a duel link. The code is taken out of the address bar at once.
  function readLink() {
    if (!location.hash.startsWith(D.MARK)) return;
    const code = D.find(location.hash);
    history.replaceState(null, '', location.pathname + location.search);
    invite = null;
    let kind = null;
    try { kind = D.decode(code || '').kind; } catch (e) { /* not a duel code */ }
    if (kind === 'O') { invite = code; if (game.inside()) followInvite(); }
    else if (kind === 'A' && D.waiting) { openPanel(); take(code); }
    else {
      openPanel('menu');
      status(ERRORS['bad-code']);
      if (kind === 'A') {
        invite = 'answer';
        status('Abre este código no dispositivo que criou o duelo, com o jogo aberto.');
        if (channel) channel.postMessage({ answer: code });
      }
    }
  }

  // After signing in, go on with the invitation that opened the page.
  function followInvite() {
    if (!invite || invite === 'answer') return;
    const code = invite;
    invite = null;
    openPanel('menu');
    join(code);
  }

  TAN.duelUi = {
    init, base, ready, leave, frame, ended, result, followInvite,
    get invited() { return !!invite && invite !== 'answer'; },
    get active() { return D.open || counting || playing; },     // START means "ready", and panels do not pause
    get delivering() { return invite === 'answer'; },           // this tab only hands an answer over
  };
})(window);
