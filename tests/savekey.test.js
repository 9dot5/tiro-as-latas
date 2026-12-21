// Game keys: node tests/savekey.test.js
'use strict';
const assert = require('node:assert/strict'), crypto = require('node:crypto');
require('../js/gameState.js'); require('../js/savekey.js');
const K = globalThis.TAN.savekey;
const game = o => Object.assign({
  version: 1, saveId: K.newId(), games: 12, bestCombo: 23,
  best: { score: 35525, rank: 'Legendary Eagle Master', accuracy: 0.94, maxCombo: 17, date: '2026-12-21' },
  settings: { muted: false, music: true, volume: 0.35, name: 'ZÉ DA FEIRA' },
}, o);
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('a key brings back the whole game', () => {
  for (const g of [game(), game({ best: null, games: 0, bestCombo: 0 }), game({ settings: { muted: true, music: false, volume: 0, name: null } })]) assert.deepEqual(K.decode(K.encode(g)), g);
});
test('each game has its own key, short enough to copy', () => {
  const a = K.encode(game()), b = K.encode(game());
  assert.notEqual(a, b); assert.ok(a.length < 70, `${a.length} characters`);
});
test('found in a link, or in text with spaces and line breaks', () => {
  const k = K.encode(game());
  assert.equal(K.find(`https://x.test/#jogo=${k}`), k); assert.equal(K.find(` ${k.slice(0, 20)}\n ${k.slice(20)} `), k);
  for (const s of ['', null, 'olá', 'https://x.test/#duelo=' + k]) assert.equal(K.find(s), null);
});
test('a changed or cut key is refused', () => {
  const k = K.encode(game());
  for (let i = 0; i < k.length; i++) { const d = K.decode(k.slice(0, i) + (k[i] === 'A' ? 'B' : 'A') + k.slice(i + 1)); assert.ok(d === null || i === k.length - 1, `character ${i}`); }
  assert.equal(K.decode(k.slice(0, -5)), null);
  for (let i = 0; i < 3000; i++) assert.equal(K.decode(crypto.randomBytes(i % 90).toString('base64url')), null);
});
test('joining two games keeps the best of both', () => {
  const old = game({ games: 40 }), now = game({ games: 3, bestCombo: 30, best: { score: 900, rank: 'Silver II', accuracy: 0.5, maxCombo: 4, date: '2026-12-20' } });
  const m = K.merge(now, old);
  assert.equal(m.best.score, 35525); assert.equal(m.games, 40); assert.equal(m.bestCombo, 30); assert.equal(m.saveId, now.saveId);
  assert.equal(K.merge(old, now).best.score, 35525);
  const fresh = K.merge({ version: 1, games: 0, best: null, bestCombo: 0, settings: { name: null } }, old);
  assert.deepEqual(fresh, old);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
