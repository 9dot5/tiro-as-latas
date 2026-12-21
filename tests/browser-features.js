// Browser test of the sign-in, the music and the keyboard (Edge via playwright-core, with a virtual passkey device).
// Usage: PLAYWRIGHT_CORE=<path to playwright-core> node tests/browser-features.js [https://site/] [online|offline]
// 'online' and 'offline' run only that part, so the two can run at the same time.
// Without a URL it serves the folder on localhost, because passkeys do not work on file://.
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// One second of a 440 Hz tone.
function wav() {
  const n = 8000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i * 2 * Math.PI * 440 / 8000)), 44 + i * 2);
  return b;
}

(async () => {
  const args = process.argv.slice(2), part = args.find(a => /^(online|offline)$/.test(a));
  let base = args.find(a => /^https?:/.test(a)), server;
  if (!base) {
    server = http.createServer((q, r) => {
      const f = path.join(ROOT, q.url === '/' || q.url.startsWith('/?') ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
      r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    });
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    base = `http://localhost:${server.address().port}/`;
  }
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [], outside = [];
  async function visitor(opts, prf = true) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 720 } }, opts));
    const page = await ctx.newPage();
    await page.addInitScript(() => {                          // listen to whatever reaches the speakers
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to === this.context.destination) {
          const a = this.context.createAnalyser();
          a.fftSize = 2048;
          connect.call(this, a);
          (window.taps = window.taps || []).push(a);
        }
        return connect.call(this, to, ...rest);
      };
      window.loudest = async ms => {
        let max = 0;
        for (const end = performance.now() + ms; performance.now() < end; await new Promise(r => setTimeout(r, 40))) {
          for (const a of window.taps || []) { const d = new Float32Array(2048); a.getFloatTimeDomainData(d); for (const x of d) max = Math.max(max, Math.abs(x)); }
        }
        return max;
      };
    });
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('request', q => { if (!/^(data|blob):/.test(q.url()) && !q.url().startsWith(new URL(base).origin)) outside.push(q.url()); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
      hasPrf: prf, isUserVerified: true, automaticPresenceSimulation: true } });
    await page.goto(base);
    await page.waitForSelector('#entry[open]');
    return { ctx, page, cdp, authenticatorId };
  }
  const closed = p => p.waitForFunction(() => !document.getElementById('entry').open, null, { timeout: 15000 });
  const step = async (name, fn) => { await fn(); console.log('ok   ' + name); };

  if (part !== 'offline') {
  const { page, cdp, authenticatorId, ctx } = await visitor();
  await step('nobody plays before entering, and Esc does not skip it', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.getElementById('start-btn').dispatchEvent(new MouseEvent('click')));
    await page.waitForSelector('#entry[open]');
    assert.notEqual(await page.evaluate(() => TAN.game.phase), 'playing');
  });
  await page.screenshot({ path: path.join(OUT, '10-entry.png') });

  await step('guest session: encrypted, survives a reload, gone when ended', async () => {
    await page.click('#enter-guest'); await closed(page);
    await page.evaluate(() => { TAN.storage.data.best = { score: 4321, rank: 'Silver I' }; TAN.storage.setSetting('name', 'SEGREDO'); return TAN.vault.save(TAN.storage.data); });
    const text = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]));
    assert.ok(text.includes('"ct') || text.includes('ct\\"')); assert.ok(!text.includes('SEGREDO') && !text.includes('4321'));
    await page.reload(); await page.waitForFunction(() => TAN.vault.kind === 'guest');
    assert.equal(await page.evaluate(() => TAN.storage.data.best.score), 4321);
    await page.click('#session-btn'); await page.click('#enter-end');
    await page.waitForFunction(() => !TAN.vault.kind && !document.getElementById('enter-guest').hidden);
    assert.deepEqual(await page.evaluate(() => [sessionStorage.length, TAN.storage.data.best]), [0, null]);
  });
  await step('a session left unused expires', async () => {
    await page.click('#enter-guest'); await closed(page);
    await page.evaluate(() => TAN.vault._test.expire());
    await page.waitForSelector('#entry[open]', { timeout: 8000 });
    assert.equal(await page.evaluate(() => TAN.vault.kind), null);
  });
  await step('passkey: anonymous, verified, and it alone opens the records', async () => {
    await page.click('#enter-create'); await closed(page);
    assert.equal(await page.evaluate(() => TAN.vault.kind), 'passkey');
    const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
    assert.equal(credentials.length, 1);
    assert.match(credentials[0].userName || 'jogador-x', /^jogador-/);
    await page.evaluate(() => { TAN.storage.data.best = { score: 8765, rank: 'Gold Nova II' }; TAN.storage.setSetting('name', 'SEGREDO'); return TAN.vault.save(TAN.storage.data); });
    const text = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    assert.ok(!text.includes('SEGREDO') && !text.includes('8765'));
    await page.reload(); await page.waitForSelector('#entry[open]');
    assert.equal(await page.evaluate(() => TAN.storage.data.best), null);      // locked again after a reload
    await page.click('#enter-signin'); await closed(page);
    assert.equal(await page.evaluate(() => TAN.storage.data.best.score), 8765);
  });
  await step('no PIN or biometrics: not let in', async () => {
    await page.click('#session-btn'); await page.click('#enter-end');
    await page.waitForFunction(() => !document.getElementById('enter-signin').hidden);
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await page.click('#enter-signin');
    await page.waitForFunction(() => /Cancelado|verificação/.test(document.getElementById('entry-status').textContent), null, { timeout: 70000 });
    assert.equal(await page.evaluate(() => TAN.vault.kind), null);
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
  });
  await step('erasing asks twice and leaves nothing', async () => {
    await page.click('#enter-forget');
    assert.ok(await page.evaluate(() => TAN.vault.hasPasskey));
    await page.click('#enter-forget');
    await page.waitForFunction(() => !TAN.vault.hasPasskey && !document.getElementById('enter-create').hidden);
    assert.equal(await page.evaluate(() => localStorage.length), 0);
  });

  await step('game key: the same game goes on in another browser, and joins one that is open', async () => {
    const v = await visitor({ permissions: ['clipboard-read', 'clipboard-write'] });
    await v.page.click('#enter-guest'); await closed(v.page);
    await v.page.evaluate(() => { TAN.storage.recordGame({ score: 12345, rank: { name: 'Gold Nova Master' }, accuracy: 0.8, maxCombo: 14 }); TAN.storage.setSetting('name', 'ZÉ'); });
    await v.page.click('#session-btn'); await v.page.click('#key-make');
    const key = await v.page.inputValue('#key-out');
    await v.page.click('#key-copy');
    assert.equal(await v.page.evaluate(() => navigator.clipboard.readText()), key);
    await v.page.screenshot({ path: path.join(OUT, '30-key.png') });
    await v.ctx.close();
    const w = await visitor();                                 // a browser that knows nothing about it
    await w.page.fill('#key-code', key.slice(0, -3)); await w.page.click('#key-form button');
    await w.page.waitForFunction(() => /não é válida/.test(document.getElementById('entry-status').textContent));
    await w.page.fill('#key-code', key); await w.page.click('#key-form button'); await closed(w.page);
    const got = () => w.page.evaluate(() => [TAN.storage.data.best.score, TAN.storage.data.games, document.getElementById('sign-text').textContent]);
    assert.deepEqual(await got(), [12345, 1, 'TIRO AO ZÉ']);
    await w.page.waitForTimeout(300); await w.page.reload(); await w.page.waitForFunction(() => TAN.vault.kind);
    assert.deepEqual(await got(), [12345, 1, 'TIRO AO ZÉ']);  // and it stays
    const better = await w.page.evaluate(() => { const d = JSON.parse(JSON.stringify(TAN.storage.data)); d.best.score = 20000; d.games = 9; return TAN.savekey.encode(d); });
    await w.page.evaluate(k => { location.hash = '#jogo=' + k; }, better);
    await w.page.waitForSelector('#entry[open]');
    assert.deepEqual(await got(), [20000, 9, 'TIRO AO ZÉ']);
    assert.equal(await w.page.evaluate(() => location.hash), '');
    await w.ctx.close();
  });
  await step('music: plays, turns off, takes uploads, goes back to Christmas', async () => {
    await page.click('#enter-guest'); await closed(page);
    assert.ok(await page.evaluate(() => TAN.music.running));
    await page.waitForFunction(() => TAN.audio.ctx.currentTime > 0.3, null, { timeout: 10000 });    // the sound card can start late
    const loud = await page.evaluate(() => loudest(1500));
    assert.ok(loud > 0.02 && loud < 0.9, `level ${loud}`);
    await page.click('#music-btn');
    assert.equal(await page.evaluate(() => TAN.music.running), false);
    await page.waitForTimeout(900);
    assert.ok(await page.evaluate(() => loudest(600)) < 0.001);
    assert.equal(await page.getAttribute('#music-btn', 'aria-pressed'), 'false');
    await page.keyboard.press('n');
    assert.ok(await page.evaluate(() => TAN.music.running));
    await page.click('#songs-btn');
    await page.screenshot({ path: path.join(OUT, '11-music.png') });
    await page.setInputFiles('#songs-upload', [
      { name: '<b>A minha</b>.wav', mimeType: 'audio/wav', buffer: wav() }, { name: 'segunda.wav', mimeType: 'audio/wav', buffer: wav() },
      { name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
    await page.waitForFunction(() => TAN.music.running);
    assert.equal(await page.textContent('#songs-status'), '2 músicas carregadas.');
    assert.equal(await page.textContent('#songs-now'), '<b>A minha</b>');
    await page.waitForFunction(() => TAN.music.title === 'segunda', null, { timeout: 8000 });   // moves on by itself
    await page.click('#songs-xmas');
    assert.ok(await page.evaluate(() => TAN.music.running && !TAN.music.tracks.length));
    await page.click('#songs-close');
  });

  await step('keyboard only: start, choose, fire, score, restart from the card', async () => {
    await page.evaluate(() => document.getElementById('start-btn').focus());
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => TAN.game.phase), 'playing');
    await page.keyboard.press('2');
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && await page.evaluate(() => TAN.game.phase === 'playing')) {
      await page.keyboard.press('ArrowRight');
      const said = await page.textContent('#live');
      if (/Lata|Balão/.test(said)) await page.keyboard.press(Math.random() < 0.5 ? 'f' : ' ');
      await page.waitForTimeout(240);
    }
    const s = await page.evaluate(() => { const x = TAN.game.summary(); return { score: x.score, hostages: x.hostagesHit }; });
    console.log('     keyboard round: ' + JSON.stringify(s));
    assert.ok(s.score > 1000);
    await page.waitForSelector('#card-overlay:not([hidden])');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'card-again');
    assert.match(await page.textContent('#live'), /Fim da ronda/);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => TAN.game.phase), 'playing');
  });
  await step('every control has a name and is reachable with Tab', async () => {
    const r = await page.evaluate(() => {
      const all = [...document.querySelectorAll('button, input, a, [role="button"]')].filter(b => b.type !== 'file');
      const named = b => b.getAttribute('aria-label') || b.textContent.trim() || (b.labels && b.labels.length) || b.id === 'duel-scan';   // that one is named when its panel opens
      return all.filter(b => b.tabIndex < 0 || !named(b)).map(b => b.id || b.outerHTML.slice(0, 80));
    });
    assert.deepEqual(r, []);
  });
  await ctx.close();

  await step('a device without encryption support is told so, and can still play', async () => {
    const v = await visitor({}, false);
    await v.page.click('#enter-create');
    await v.page.waitForFunction(() => /não consegue cifrar/.test(document.getElementById('entry-status').textContent));
    assert.equal(await v.page.evaluate(() => TAN.vault.kind || localStorage.length), 0);
    await v.page.click('#enter-guest'); await closed(v.page);
    await v.ctx.close();
  });
  await step('reduced motion: nothing moves in the scenery', async () => {
    const v = await visitor({ reducedMotion: 'reduce' });
    assert.equal(await v.page.evaluate(() => document.getAnimations().filter(a => a instanceof CSSAnimation).length), 0);
    await v.ctx.close();
  });
  }
  if (part !== 'online') await step('installable, and plays a round without internet', async () => {
    const v = await visitor();
    const { errors: bad } = await v.cdp.send('Page.getAppManifest');
    assert.deepEqual(bad, []);
    const { installabilityErrors } = await v.cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors.map(e => e.errorId).filter(e => e !== 'in-incognito'), []);
    await v.page.evaluate(() => navigator.serviceWorker.ready);
    await v.ctx.setOffline(true);
    if (server) { server.closeAllConnections(); await new Promise(ok => server.close(ok)); server = null; }   // really gone
    await v.page.goto(base + '?bot=1');
    await v.page.waitForFunction(() => TAN.game.phase === 'over', null, { timeout: 90000 });
    assert.ok(await v.page.evaluate(() => TAN.game.score) > 3000);
    await v.ctx.close();
  });
  await step('no errors in the console and no request to any other site', async () => {
    assert.deepEqual(errors, []); assert.deepEqual(outside, []);
  });
  await browser.close();
  if (server) server.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
