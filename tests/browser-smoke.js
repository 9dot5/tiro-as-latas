// Browser smoke test (Edge via playwright-core): plays a round with real mouse clicks, checks the card,
// the download, the copy, ?name= and that the console stays clean. Screenshots go to tests/out/.
// Usage: PLAYWRIGHT_CORE=<path to playwright-core> node tests/browser-smoke.js [url]
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const TARGET = process.argv[2] || 'file:///' + path.join(__dirname, '..', 'index.html').replace(/\\/g, '/');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
  try { await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(TARGET).origin }); } catch (e) {}
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(TARGET + (TARGET.includes('?') ? '&' : '?') + 'seed=1234');
  await page.waitForTimeout(500);
  await page.click('#enter-guest');
  await page.waitForFunction(() => !document.getElementById('entry').open);

  const toScreen = (x, y) => page.evaluate(([x, y]) => {
    const p = new DOMPoint(x, y).matrixTransform(document.getElementById('stage').getScreenCTM());
    return { x: p.x, y: p.y };
  }, [x, y]);
  const click = async (x, y) => { const s = await toScreen(x, y); await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.up(); };
  const shot = n => page.screenshot({ path: path.join(OUT, n + '.png') });
  const state = () => page.evaluate(() => {
    const g = TAN.game;
    return {
      phase: g.phase, score: g.score, combo: g.combo, level: g.comboLevel, timeLeft: g.timeLeft, awp: g.awpReadyIn,
      targets: g.targets.filter(t => g.hittable(t)).map(t => ({ id: t.id, type: t.type, row: t.row, x: t.x, armor: t.armor })),
      balloons: g.balloons.map(b => ({ x: b.x, y: b.y })),
    };
  });

  await shot('01-idle');
  await page.setInputFiles('#face-upload', path.join(__dirname, 'fixtures', 'test-face.png'));
  await page.waitForTimeout(300);
  const customShown = await page.evaluate(() => !document.getElementById('face-custom').hasAttribute('display'));

  await click(1160, 150);                  // START
  await page.waitForTimeout(300);
  // Put one of each type on the shelves for a screenshot.
  await page.evaluate(() => {
    const g = TAN.game;
    g.targets = [];
    const set = t => { t.state = 'up'; t.age = 0; t.upMs = 4000; };
    set(g.spawn('normal', 0, 0)); set(g.spawn('armored', 1, 1)); set(g.spawn('hostage', 2, 2));
    const gold = g.spawn('golden', 2, null, { x: 300, vx: 120 }); set(gold);
    const b = g.spawnBalloon(); b.y = 380; b.baseX = 900;
    g.spawnIn = 2500;
  });
  await page.waitForTimeout(400);
  await shot('02-types');

  // Bat the armoured one twice (helmet off, then down), AWP the top one (x3).
  await page.keyboard.press('1');
  await click(640, 404 - 80); await page.waitForTimeout(150);
  await shot('03-helmet-off');
  await page.waitForTimeout(250);
  await click(640, 404 - 80); await page.waitForTimeout(120);
  await shot('04-bat-hit');
  await page.waitForTimeout(400);
  await page.keyboard.press('2');
  await click(386, 232 - 130); await page.waitForTimeout(60);
  await shot('05-awp-headshot');
  await page.waitForTimeout(800);
  const afterScripted = await state();

  // Force a combo of 14 and land the 15th hit: FEVER.
  await page.keyboard.press('1');
  const fx = await page.evaluate(() => { const g = TAN.game; g.setCombo(14); g.drainEvents(); const t = g.spawn('normal', 2, 0); t.state = 'up'; t.upMs = 5000; return t.x; });
  await click(fx, 576 - 80); await page.waitForTimeout(450);
  await shot('06-fever');
  const feverForced = await page.evaluate(() => TAN.game.fever);
  // Play the rest of the round like a player: real mouse clicks only.
  let n = 0, weaponNow = 'awp', fever = false, overtime = false, popped = false;
  const began = Date.now();
  while (true) {
    const s = await state();
    if (s.phase !== 'playing') break;
    if (!fever && s.level === 3) fever = true;
    if (!overtime && s.timeLeft < 9500) { overtime = true; await shot('07-overtime'); }
    if (Date.now() - began > 30000) { await page.waitForTimeout(250); continue; }   // balloons add time: a good player's round could go on and on
    const bal = s.balloons.find(b => b.y > 100 && b.y < 600);
    if (bal && s.awp === 0) {
      if (weaponNow !== 'awp') { await page.keyboard.press('2'); weaponNow = 'awp'; }
      await click(bal.x, bal.y); popped = true;
    } else {
      const t = s.targets.find(t => t.type !== 'hostage');
      if (t) {
        const useAwp = s.awp === 0 && (t.row < 2 || t.armor);
        const w = useAwp ? 'awp' : 'bat';
        if (w !== weaponNow) { await page.keyboard.press(w === 'awp' ? '2' : '1'); weaponNow = w; }
        await click(t.x, [232, 404, 576][t.row] - (useAwp ? 130 : 80));
        n++;
      }
    }
    await page.waitForTimeout(120 + Math.random() * 120);
  }
  await page.mouse.wheel(0, 100);          // scroll swaps weapon (just must not throw)
  await page.waitForTimeout(1400);
  const cardVisible = await page.evaluate(() => !document.getElementById('card-overlay').hidden);
  await shot('08-card');

  // Rename the target from the card.
  await page.fill('#card-name', 'Zé Manel');
  await page.waitForTimeout(500);
  const sign = await page.evaluate(() => document.getElementById('sign-text').textContent);

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#card-download')]);
  const pngPath = path.join(OUT, 'card-download.png');
  await dl.saveAs(pngPath);
  await page.click('#card-copy');
  await page.waitForTimeout(600);
  const copyStatus = await page.textContent('#card-status');
  const stored = await page.evaluate(() => TAN.storage.data);
  const summary = await page.evaluate(() => TAN.game.summary());

  // ?name= param
  const p2 = await ctx.newPage();
  p2.on('pageerror', e => errors.push('pageerror(p2): ' + e.message));
  await p2.goto(TARGET + (TARGET.includes('?') ? '&' : '?') + 'name=Rui');
  const sign2 = await p2.evaluate(() => document.getElementById('sign-text').textContent);

  console.log(JSON.stringify({
    customShown, feverForced, afterScripted: { score: afterScripted.score, combo: afterScripted.combo },
    playerClicks: n, fever, overtime, popped, cardVisible, sign, sign2, copyStatus,
    stored: { games: stored.games, best: stored.best, name: stored.settings.name },
    summary: { score: summary.score, rank: summary.rank.name, acc: summary.accuracy.toFixed(2), maxCombo: summary.maxCombo, fav: summary.favoriteWeapon, hs: summary.headshots, coll: summary.collaterals, hostages: summary.hostagesHit, balloons: summary.balloonsPopped },
    errors,
  }, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
