// Sign-in and encryption tests: node tests/vault.test.js
// A small software authenticator signs like a real passkey, so every check can be broken on purpose.
'use strict';
const assert = require('node:assert/strict');
if (!globalThis.crypto) globalThis.crypto = require('node:crypto').webcrypto;
require('../js/vault.js');
const { verifyAssertion, seal, open, newKey, keyFromPrf, b64u } = globalThis.TAN.vault._test;
const subtle = crypto.subtle, enc = new TextEncoder();
const RP = 'example.test', ORIGIN = 'https://example.test';

function toDer(raw) {
  const int = v => {
    let i = 0;
    while (i < 31 && v[i] === 0) i++;
    v = [...v.subarray(i)];
    if (v[0] & 0x80) v.unshift(0);
    return [2, v.length, ...v];
  };
  const body = [...int(raw.subarray(0, 32)), ...int(raw.subarray(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}

async function passkey(alg) {
  const spec = alg === -7 ? { name: 'ECDSA', namedCurve: 'P-256' }
    : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
  const pair = await subtle.generateKey(spec, true, ['sign', 'verify']);
  return { pair, record: { alg, count: 0, pub: b64u(await subtle.exportKey('spki', pair.publicKey)) } };
}

async function sign(pk, o) {
  const c = Object.assign({ type: 'webauthn.get', origin: ORIGIN, rpId: RP, flags: 0x05, count: 1 }, o);
  const clientDataJSON = enc.encode(JSON.stringify({ type: c.type, challenge: b64u(c.challenge), origin: c.origin, crossOrigin: !!c.cross }));
  const ad = new Uint8Array(37);
  ad.set(new Uint8Array(await subtle.digest('SHA-256', enc.encode(c.rpId))));
  ad[32] = c.flags;
  new DataView(ad.buffer).setUint32(33, c.count);
  const signed = new Uint8Array(69);
  signed.set(ad); signed.set(new Uint8Array(await subtle.digest('SHA-256', clientDataJSON)), 37);
  const es = pk.record.alg === -7;
  const raw = new Uint8Array(await subtle.sign(es ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', pk.pair.privateKey, signed));
  return { clientDataJSON, authenticatorData: ad, signature: es ? toDer(raw) : raw };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const challenge = crypto.getRandomValues(new Uint8Array(32));
const expected = { challenge, origin: ORIGIN, rpId: RP };

test('a genuine ES256 passkey signs in (many signatures, all DER shapes)', async () => {
  const pk = await passkey(-7);
  for (let i = 1; i <= 300; i++) assert.equal(await verifyAssertion(await sign(pk, { challenge, count: i }), pk.record, expected), i);
});
test('a genuine RS256 passkey signs in', async () => {
  const pk = await passkey(-257);
  assert.equal(await verifyAssertion(await sign(pk, { challenge }), pk.record, expected), 1);
});
for (const [what, change, code] of [
  ['an old challenge (replay)', { challenge: new Uint8Array(32) }, 'bad-challenge'],
  ['another site', { origin: 'https://evil.test' }, 'bad-origin'],
  ['a page that embeds this one', { cross: true }, 'bad-origin'],
  ['another relying party', { rpId: 'evil.test' }, 'bad-rp'],
  ['a registration used as a sign-in', { type: 'webauthn.create' }, 'bad-type'],
  ['a user who was not verified (no PIN or biometrics)', { flags: 0x01 }, 'user-not-verified'],
]) {
  test('refuses ' + what, async () => {
    const pk = await passkey(-7);
    await assert.rejects(verifyAssertion(await sign(pk, Object.assign({ challenge }, change)), pk.record, expected), { code });
  });
}
test('refuses another passkey and a changed signature', async () => {
  const a = await passkey(-7), b = await passkey(-7);
  const s = await sign(b, { challenge });
  await assert.rejects(verifyAssertion(s, a.record, expected), { code: 'bad-signature' });
  const t = await sign(a, { challenge });
  t.authenticatorData[36] ^= 1;
  await assert.rejects(verifyAssertion(t, a.record, expected), { code: 'bad-signature' });
});
test('refuses a repeated counter (copied credential)', async () => {
  const pk = await passkey(-7);
  pk.record.count = 5;
  await assert.rejects(verifyAssertion(await sign(pk, { challenge, count: 5 }), pk.record, expected), { code: 'cloned' });
});
test('data is unreadable without the key, and tampering is detected', async () => {
  const key = await newKey(), data = { best: { score: 9999 }, settings: { name: 'SEGREDO' } };
  const box = await seal(key, data, 'vault|a');
  assert.deepEqual(await open(key, box, 'vault|a'), data);
  assert.ok(!Buffer.from(box.ct, 'base64url').toString('latin1').includes('SEGREDO'));
  assert.notEqual((await seal(key, data, 'vault|a')).iv, box.iv);
  await assert.rejects(open(await newKey(), box, 'vault|a'));
  await assert.rejects(open(key, box, 'vault|b'));
  const ct = Buffer.from(box.ct, 'base64url'); ct[0] ^= 1;
  await assert.rejects(open(key, { iv: box.iv, ct: ct.toString('base64url') }, 'vault|a'));
});
test('the keys cannot be exported, and the same passkey secret gives the same key', async () => {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const k = await keyFromPrf(secret);
  await assert.rejects(subtle.exportKey('raw', k));
  await assert.rejects(subtle.exportKey('raw', await newKey()));
  assert.deepEqual(await open(await keyFromPrf(secret), await seal(k, { a: 1 }, 'x'), 'x'), { a: 1 });
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
