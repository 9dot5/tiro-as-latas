// Checks the page on phones, tablets and computers: everything on the screen, nothing on top of anything else,
// buttons large enough for a finger, and a round that can be played by touch. Screenshots go to tests/out/.
// Usage: PLAYWRIGHT_CORE=<path> node tests/browser-responsive.js [url]
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'out');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const SIZES = [[320, 568, 1], [360, 640, 1], [375, 553, 1], [390, 844, 1], [568, 320, 1], [667, 375, 1], [844, 390, 1], [768, 1024, 1], [1024, 768, 1],
  [1024, 1366, 1], [1280, 720], [1366, 640], [800, 760], [1920, 1080], [2560, 1080], [3840, 2160]];
fs.mkdirSync(OUT, { recursive: true });

// Runs in the page: every problem found, in words.
function problems(touch) {
  const W = innerWidth, H = innerHeight, bad = [];
  const box = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const buttons = [...document.querySelectorAll('#layout button')].map(e => ({ n: e.id || e.dataset.weapon, e, ...box(e) }));
  const booth = box(document.querySelector('[data-slot="booth"]')), m = document.getElementById('stage').getScreenCTM();
  const drawn = { n: 'booth', x: 200 * m.a + m.e, r: 1080 * m.a + m.e, y: m.f, b: 720 * m.d + m.f };
  const boards = ['board-score', 'board-time', 'combo-board'].map(id => ({ n: id, ...box(document.getElementById(id).querySelector('rect')) }));
  const hit = (a, b) => Math.min(a.r, b.r) - Math.max(a.x, b.x) > 1.5 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 1.5;
  const all = [...buttons, ...boards, drawn];
  for (const a of all) if (a.x < -1.5 || a.y < -1.5 || a.r > W + 1.5 || a.b > H + 1.5) bad.push(`${a.n} leaves the screen`);
  all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (hit(a, b)) bad.push(`${a.n} covers ${b.n}`); }));
  for (const b of buttons) {
    if (b.h < 38 || b.w < 40) bad.push(`${b.n} is small: ${b.w.toFixed(0)}x${b.h.toFixed(0)}`);
    if (b.e.scrollWidth > b.e.clientWidth + 1 && b.n !== 'music-btn') bad.push(`${b.n}: the text is cut`);
    if (!b.e.matches('.disabled') && !b.e.contains(document.elementFromPoint(b.x + b.w / 2, b.y + b.h / 2))) bad.push(`${b.n} cannot be pressed`);
  }
  if (Math.abs((drawn.x + drawn.r) / 2 - (booth.x + booth.r) / 2) > 1.5) bad.push('the booth is off its place');
  const can = 102 * m.a;
  if (touch && can < 32) bad.push(`targets are small: ${can.toFixed(0)} px`);
  if (document.documentElement.scrollWidth > W) bad.push('the page scrolls sideways');
  return { bad, booth: Math.round(100 * (drawn.r - drawn.x) * (drawn.b - drawn.y) / (W * H)), can: Math.round(can) };
}

function panel(id) {
  const e = document.getElementById(id), r = e.getBoundingClientRect(), bad = [];
  if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) bad.push(`${id} leaves the screen`);
  if (e.scrollWidth > e.clientWidth + 1) bad.push(`${id} scrolls sideways`);
  return bad;
}

(async () => {
  let base = process.argv[2];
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
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  let failed = 0;
  async function check([w, h, touch]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: touch ? 2 : 1, serviceWorkers: 'block' });
    ctx.setDefaultTimeout(6000);
    const p = await ctx.newPage(), bad = [], name = `${w}x${h}`;
    p.on('pageerror', e => bad.push(e.message));
    p.on('console', m => { if (m.type() === 'error') bad.push(m.text()); });
    const press = s => (touch ? p.tap(s) : p.click(s));
    await p.goto(base + '?seed=7');
    await p.waitForSelector('#entry[open]');
    bad.push(...await p.evaluate(panel, 'entry'));
    await p.screenshot({ path: path.join(OUT, `r-${name}-entry.png`) });
    await press('#enter-guest');
    await p.waitForFunction(() => !document.getElementById('entry').open);
    const look = await p.evaluate(problems, !!touch);
    bad.push(...look.bad);
    for (const [open, id, close] of [['#songs-btn', 'songs', '#songs-close'], ['#duel-btn', 'duel', '#duel-close'], ['#session-btn', 'entry', '#entry-close']]) {
      await press(open);
      if (id === 'duel') { await press('#duel-create'); await p.waitForSelector('#duel-qr:not([hidden])'); }
      if (id === 'entry') await press('#key-make');
      bad.push(...await p.evaluate(panel, id));
      await press(close);
    }
    // One can of each shelf, hit by finger or mouse.
    await press('#start-btn');
    await p.evaluate(() => { const g = TAN.game; g.targets = []; g.spawnIn = 1e6; [0, 1, 2].forEach(r => { g.spawn('normal', r, r).upMs = 9000; }); });
    await p.waitForTimeout(350);
    await p.screenshot({ path: path.join(OUT, `r-${name}-play.png`) });
    for (const r of [0, 1, 2]) {
      const at = await p.evaluate(r => { const q = new DOMPoint([386, 640, 894][r], [232, 404, 576][r] - 80).matrixTransform(document.getElementById('stage').getScreenCTM()); return [q.x, q.y]; }, r);
      if (touch) await p.touchscreen.tap(...at); else await p.mouse.click(...at);
      await p.waitForTimeout(420);
    }
    const score = await p.evaluate(() => TAN.game.score);
    if (score < 300) bad.push(`three hits gave only ${score}`);
    await p.evaluate(() => { TAN.game.timeLeft = 20; });
    await p.waitForSelector('#card-overlay:not([hidden])');
    await p.waitForTimeout(400);
    bad.push(...await p.evaluate(() => {
      const o = document.getElementById('card-overlay'), out = [];
      if (o.scrollWidth > o.clientWidth + 1) out.push('the card scrolls sideways');
      if (document.getElementById('card-again').getBoundingClientRect().bottom > innerHeight) out.push('the play-again button is off the screen');
      return out;
    }));
    await p.screenshot({ path: path.join(OUT, `r-${name}-card.png`) });
    if (touch) {                                                   // turned round
      await press('#card-again');
      await p.setViewportSize({ width: h, height: w });
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, `r-${name}-turned.png`) });
      bad.push(...(await p.evaluate(problems, true)).bad.map(b => `turned: ${b}`));
    }
    await ctx.close().catch(() => {});
    if (bad.length) failed++;
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name.padEnd(9)} booth ${look.booth}% of the screen, cans ${look.can} px wide${bad.length ? '\n     ' + [...new Set(bad)].join('\n     ') : ''}`);
  }
  const todo = SIZES.slice();
  await Promise.all([1, 2, 3].map(async () => {
    while (todo.length) {
      const size = todo.shift();
      await check(size).catch(e => { failed++; console.log(`FAIL ${size[0]}x${size[1]} ${e.message.split('\n')[0]}`); });
    }
  }));
  await browser.close();
  assert.equal(failed, 0, `${failed} sizes with problems`);
  process.exit(0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
