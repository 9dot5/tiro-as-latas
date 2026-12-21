// Two browsers play a duel over a real direct connection.
// Usage: PLAYWRIGHT_CORE=<path> node tests/browser-duel.js [url] [edge|firefox] [edge|firefox]     (host, guest)
'use strict';
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'out');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
fs.mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2), kinds = args.filter(a => /^(edge|firefox)$/.test(a));
const [hostKind = 'edge', guestKind = 'edge'] = kinds;

(async () => {
  let base = args.find(a => /^https?:/.test(a));
  if (!base) {
    const server = http.createServer((q, r) => {
      const f = path.join(ROOT, q.url.split('?')[0] === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
      r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    });
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    base = `http://localhost:${server.address().port}/`;
  }
  const launch = k => (k === 'edge' ? pw.chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
    : pw.firefox.launch({ channel: 'moz-firefox', headless: true }));
  const A = await launch(hostKind), B = guestKind === hostKind ? A : await launch(guestKind);
  const errors = [];
  const visitor = async (b, url) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await p.goto(url); await p.waitForSelector('#entry[open]');
    return p;
  };
  const step = async (n, f) => { const t = Date.now(); await f(); console.log(`ok   ${n} (${((Date.now() - t) / 1000).toFixed(1)} s)`); };
  // Reads the QR code that is on the screen, from a screenshot, with the game's own reader.
  const readScreen = async (p, reader) => {
    const png = (await p.locator('#duel-qr').screenshot()).toString('base64');
    return reader.evaluate(async src => {
      if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'js/vendor/jsQR.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
      const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode();
      const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
      const x = c.getContext('2d'); x.drawImage(i, 0, 0);
      return jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height).data;
    }, png);
  };
  const has = (p, id, re) => p.waitForFunction(([i, r]) => new RegExp(r).test(document.getElementById(i).textContent), [id, re], { timeout: 15000 });

  const h = await visitor(A, base);
  await h.click('#enter-guest');
  await h.waitForFunction(() => TAN.vault.kind);
  let invite, g;
  await step('the host shows an invitation as a QR code', async () => {
    await h.click('#duel-btn'); await h.click('#duel-create');
    await h.waitForSelector('#duel-qr:not([hidden])');
    invite = await readScreen(h, h);
    assert.ok(invite.startsWith(base) && invite.includes('#duelo='), invite);
    assert.equal(await h.isVisible('#duel-video'), false);
    await h.screenshot({ path: path.join(OUT, '20-invite.png') });
  });
  await step('the guest opens it, enters, and shows an answer', async () => {
    g = await visitor(B, invite);
    assert.equal(await g.evaluate(() => location.hash), '');
    await has(g, 'entry-text', 'Convidaram-te');
    await g.click('#enter-guest');
    await has(g, 'duel-title', 'resposta');
  });
  await step('wrong codes are explained', async () => {
    await h.fill('#duel-code', 'olá'); await h.click('#duel-paste button'); await has(h, 'duel-status', 'não é de um duelo');
    await h.fill('#duel-code', invite); await h.click('#duel-paste button'); await has(h, 'duel-status', 'código do convite');
  });
  if (hostKind === 'edge') await step('the camera reads the answer, some seconds later', async () => {
    const answer = await readScreen(g, h);
    // the camera of the test browser is replaced by one that films the guest's screen
    await h.evaluate(text => {
      navigator.mediaDevices.getUserMedia = async () => {
        const q = document.createElement('canvas'), c = document.createElement('canvas'), x = c.getContext('2d');
        TAN.qr.toCanvas(q, text); c.width = 1280; c.height = 720;
        setInterval(() => { x.fillStyle = '#667'; x.fillRect(0, 0, 1280, 720); x.save(); x.translate(640, 360); x.rotate(0.12); x.filter = 'blur(1px)'; x.drawImage(q, -240, -240, 480, 480); x.restore(); }, 60);
        return c.captureStream(15);
      };
    }, answer);
    await h.waitForTimeout(9000);
    await h.click('#duel-scan');
  });
  else await step('the answer, opened as a link in a new tab, reaches the waiting tab', async () => {
    const t = await h.context().newPage();
    await t.goto(await readScreen(g, h));
    await has(t, 'duel-status', 'Entregue');
    assert.equal(await t.evaluate(() => document.getElementById('entry').open), false);
    await t.close();
  });
  await step('both are linked, and nothing starts until both are ready', async () => {
    await has(h, 'duel-title', 'Ligados'); await has(g, 'duel-title', 'Ligados');
    await h.click('#duel-ready'); await h.waitForTimeout(700);
    assert.notEqual(await h.evaluate(() => TAN.game.phase), 'playing');
    await g.click('#duel-ready');
    await Promise.all([h, g].map(p => p.waitForFunction(() => TAN.game.phase === 'playing', null, { timeout: 8000 })));
    assert.equal(await h.evaluate(() => TAN.game.seed), await g.evaluate(() => TAN.game.seed));
  });
  const play = (p, pace) => p.evaluate(async ms => {              // a simple player; the guest is the slower one
    const busy = new Map();
    while (TAN.game.phase === 'playing') {
      const x = TAN.bot.plan(TAN.game, busy), at = x && TAN.bot.aimFor(TAN.game, x);
      if (at) { if (x.weapon === 'awp') TAN.game.fireAwp(at); else { TAN.game.fireBat(at); busy.set(x.ref, 1); setTimeout(() => busy.delete(x.ref), 450); } }
      await new Promise(r => setTimeout(r, ms));
    }
  }, pace);
  await step('the bot is refused, and the rival\'s score is live', async () => {
    await h.keyboard.press('b');
    assert.equal(await h.getAttribute('#bot-btn', 'aria-pressed'), 'false');
    for (const p of [h, g]) await p.evaluate(() => { TAN.game.timeLeft = 9000; });       // a short round
    const both = Promise.all([play(h, 300), play(g, 900)]);
    await h.waitForFunction(() => Number(document.getElementById('rival-score').textContent) > 0, null, { timeout: 15000 });
    await h.screenshot({ path: path.join(OUT, '21-duel.png') });
    await both;
  });
  await step('both see the same result, from their own side', async () => {
    const res = await Promise.all([h, g].map(async p => {
      await p.waitForSelector('#card-overlay:not([hidden])');
      await has(p, 'card-status', 'VITÓRIA|DERROTA|EMPATE');
      return p.textContent('#card-status');
    }));
    console.log('     ' + res.join(' | '));
    const n = res.map(r => r.match(/(\S+): (\d+) – (\d+)/));
    assert.equal(n[0][2], n[1][3]); assert.equal(n[0][3], n[1][2]);
    assert.deepEqual(n.map(x => x[1]).sort(), ['DERROTA', 'VITÓRIA']);
    assert.equal(n[0][1], Number(n[0][2]) > Number(n[0][3]) ? 'VITÓRIA' : 'DERROTA');
    await h.screenshot({ path: path.join(OUT, '22-duel-card.png') });
  });
  await step('a rematch, and the rival leaving in the middle', async () => {
    await g.click('#card-again'); await h.click('#card-again');
    await Promise.all([h, g].map(p => p.waitForFunction(() => TAN.game.phase === 'playing', null, { timeout: 8000 })));
    await g.close();
    await h.waitForFunction(() => document.getElementById('rival-score').textContent === 'saiu', null, { timeout: 30000 });
    await h.evaluate(() => { TAN.game.timeLeft = 50; });
    await has(h, 'card-status', 'O RIVAL SAIU');
    await h.click('#card-again');                                       // alone again: starts at once
    await h.waitForFunction(() => TAN.game.phase === 'playing', null, { timeout: 2000 });
  });
  assert.deepEqual(errors, []);
  console.log('ok   no errors in either browser');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
