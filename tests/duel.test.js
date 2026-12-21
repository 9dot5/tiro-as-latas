// Duel codes, messages and QR codes: node tests/duel.test.js
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
require('../js/duel.js'); require('../js/qr.js');
const jsQR = require('../js/vendor/jsQR.js');
const D = globalThis.TAN.duel;
const print = [...crypto.randomBytes(32)].map(x => x.toString(16).padStart(2, '0')).join(':').toUpperCase();
const sdp = c => ['v=0', 'a=ice-ufrag:abCD', 'a=ice-pwd:' + 'x/+9'.repeat(8), `a=fingerprint:sha-256 ${print}`, ...c, ''].join('\r\n');
const cand = (a, p) => `a=candidate:1 1 udp 2122260223 ${a} ${p} typ host generation 0`;
const ID = Uint8Array.from([1, 2, 3, 250]);
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('a code carries everything needed to connect', () => {
  const name = crypto.randomUUID() + '.local';
  const d = D.decode(D.encode('O', ID, sdp([cand('192.168.1.7', 54321), cand('fd00::1:a', 9), cand(name, 65535), 'a=candidate:2 1 tcp 1 10.0.0.1 9 typ host tcptype active'])));
  assert.equal(d.kind, 'O'); assert.deepEqual([...d.id], [...ID]);
  assert.ok(d.sdp.includes(print) && d.sdp.includes('a=ice-ufrag:abCD\r\n') && d.sdp.includes('a=setup:actpass'));
  assert.deepEqual(d.candidates.map(c => c.split(' ').slice(4, 6).join(' ')), ['192.168.1.7 54321', 'fd00:0000:0000:0000:0000:0000:0001:000a 9', name + ' 65535']);
});
test('no usable network is reported', () => assert.throws(() => D.encode('O', ID, sdp([])), { code: 'no-network' }));
test('damaged or hostile codes are refused', () => {
  const good = D.encode('A', ID, sdp([cand('10.0.0.2', 1000)]));
  for (const bad of ['', '%%%', good.slice(0, -4), 'A'.repeat(100), good.slice(0, 30)]) assert.throws(() => D.decode(bad), { code: 'bad-code' });
  const b = Buffer.from(good, 'base64url'); b[8] = 13;       // a line break inside the ufrag would add SDP lines
  assert.throws(() => D.decode(b.toString('base64url')), { code: 'bad-code' });
  for (let i = 0; i < 3000; i++) { try { D.decode(crypto.randomBytes(i % 200).toString('base64url')); } catch (e) { assert.equal(e.code, 'bad-code'); } }
});
test('finds the code in a link or in plain text', () => {
  const c = D.encode('O', ID, sdp([cand('10.0.0.2', 1000)]));
  assert.equal(D.find(' https://x.test/jogo/#duelo=' + c + '\n'), c); assert.equal(D.find(c), c);
  for (const s of ['', null, 'olá', 'https://x.test/', 'https://x.test/#duelo=<script>']) assert.equal(D.find(s), null);
});
test('messages from the rival are checked', () => {
  assert.deepEqual(D.readMessage('{"t":"score","score":900,"fever":true,"x":1}'), { t: 'score', score: 900, fever: true });
  for (const s of ['', '{', 'null', '{"t":"go"}', '{"t":"go","seed":-1}', '{"t":"score","score":"9"}', '{"t":"score","score":1e99}', '{"t":"x"}', '"'.repeat(999), 5]) assert.equal(D.readMessage(s), null);
});
test('QR codes of every size are read back by another program', () => {
  for (let n = 1; n <= 858; n += n < 40 ? 3 : 19) {
    const text = crypto.randomBytes(n).toString('base64url').slice(0, n), m = globalThis.TAN.qr.encode(text);
    const s = 3, N = (m.length + 8) * s, px = new Uint8ClampedArray(N * N * 4).fill(255);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const row = m[Math.floor(y / s) - 4];
      if (row && row[Math.floor(x / s) - 4]) px.fill(0, (y * N + x) * 4, (y * N + x) * 4 + 3);
    }
    const r = jsQR(px, N, N);
    assert.ok(r && r.data === text, `${n} bytes`);
  }
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
