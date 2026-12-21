// vault: anonymous sign-in and encrypted storage. There is no server, no name, no email and no account.
//
//  guest    A temporary session. Its data is kept in sessionStorage, encrypted with a random AES-GCM key that
//           scripts cannot export. It ends when the tab closes or after 30 minutes without use.
//  passkey  A WebAuthn credential created on the player's device under a random name. The page checks its
//           signature over a fresh random challenge, and the records are encrypted with a key that only that
//           passkey can produce (PRF extension). The key stays in memory: a reload asks for the passkey again.
//
// What this protects is the player's own data in this browser. It is not access control for the game, whose code
// is public: that would need a server to check the sign-in.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const TTL_MS = 30 * 60 * 1000;
  const SESSION = 'tiroAsLatas.session', PASSKEY = 'tiroAsLatas.passkey';
  const enc = new TextEncoder(), dec = new TextDecoder();
  const subtle = () => root.crypto.subtle;

  const rand = n => root.crypto.getRandomValues(new Uint8Array(n));
  const bytes = b => (b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
  function b64u(buf) {
    let s = '';
    for (const x of bytes(buf)) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const same = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;
  const sha256 = async b => new Uint8Array(await subtle().digest('SHA-256', b));
  function fail(code) { const e = new Error(code); e.code = code; return e; }

  // ---- encryption: AES-256-GCM with a new IV each time, bound to what it is for (aad) ----
  async function seal(key, obj, aad) {
    const iv = rand(12);
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(obj)));
    return { iv: b64u(iv), ct: b64u(ct) };
  }
  async function open(key, box, aad) {
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64u(box.iv), additionalData: enc.encode(aad) }, key, unb64u(box.ct));
    return JSON.parse(dec.decode(pt));
  }
  const newKey = () => subtle().generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  async function keyFromPrf(secret) {
    const base = await subtle().importKey('raw', secret, 'HKDF', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('tiro-as-latas vault v1') },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // ---- WebAuthn checks ----
  // ES256 signatures come as ASN.1 DER; Web Crypto wants r || s.
  function derToRaw(der) {
    if (der[0] !== 0x30) throw fail('bad-signature');
    const out = new Uint8Array(64);
    let i = 2;
    for (const end of [32, 64]) {
      if (der[i] !== 0x02) throw fail('bad-signature');
      const len = der[i + 1];
      let v = der.subarray(i + 2, i + 2 + len);
      while (v.length > 32 && v[0] === 0) v = v.subarray(1);
      if (v.length > 32) throw fail('bad-signature');
      out.set(v, end - v.length);
      i += 2 + len;
    }
    return out;
  }

  function checkClientData(raw, type, challenge, origin) {
    const c = JSON.parse(dec.decode(raw));
    if (c.type !== type) throw fail('bad-type');
    if (!same(unb64u(c.challenge), challenge)) throw fail('bad-challenge');
    if (c.origin !== origin || c.crossOrigin === true) throw fail('bad-origin');
  }

  // Checks a sign-in and returns the new signature counter. Throws if anything is wrong.
  async function verifyAssertion(a, record, expected) {
    const cd = bytes(a.clientDataJSON), ad = bytes(a.authenticatorData), sig = bytes(a.signature);
    checkClientData(cd, 'webauthn.get', expected.challenge, expected.origin);
    if (ad.length < 37 || !same(ad.subarray(0, 32), await sha256(enc.encode(expected.rpId)))) throw fail('bad-rp');
    if ((ad[32] & 0x05) !== 0x05) throw fail('user-not-verified');         // present and verified (PIN, face, finger)
    const cdHash = await sha256(cd);
    const signed = new Uint8Array(ad.length + 32);
    signed.set(ad); signed.set(cdHash, ad.length);
    const es = record.alg === -7;
    if (!es && record.alg !== -257) throw fail('bad-alg');
    const imp = es ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await subtle().importKey('spki', unb64u(record.pub), imp, false, ['verify']);
    const ok = await subtle().verify(es ? { name: 'ECDSA', hash: 'SHA-256' } : imp.name, key, es ? derToRaw(sig) : sig, signed);
    if (!ok) throw fail('bad-signature');
    const count = new DataView(ad.buffer, ad.byteOffset).getUint32(33);
    if ((count || record.count) && count <= record.count) throw fail('cloned');   // a copied credential would repeat counters
    return count;
  }

  // ---- the guest key lives in IndexedDB, because sessionStorage can only hold text ----
  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const r = root.indexedDB.open('tiroAsLatas', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('keys', { keyPath: 'id' });
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const db = r.result, tx = db.transaction('keys', mode), q = fn(tx.objectStore('keys'));
        tx.oncomplete = () => { db.close(); resolve(q && q.result); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }
  async function purgeKeys() {
    const all = await idb('readonly', s => s.getAll()).catch(() => []);
    for (const k of all || []) if (k.exp < Date.now()) await idb('readwrite', s => s.delete(k.id)).catch(() => {});
  }

  let session = null;            // { kind, id, key, exp }
  let queue = Promise.resolve();
  const readRecord = () => { try { return JSON.parse(root.localStorage.getItem(PASSKEY)); } catch (e) { return null; } };
  const writeRecord = r => root.localStorage.setItem(PASSKEY, JSON.stringify(r));

  async function write(s, data) {
    if (s !== session) return;                              // signed out meanwhile
    s.exp = Date.now() + TTL_MS;
    if (s.kind === 'passkey') {
      const box = await seal(s.key, data, 'vault|' + s.id);
      const r = readRecord();
      if (s === session && r && r.id === s.id) writeRecord(Object.assign(r, { vault: box }));
      return;
    }
    const box = await seal(s.key, data, 'session|' + s.id);
    if (s !== session) return;
    root.sessionStorage.setItem(SESSION, JSON.stringify(Object.assign({ id: s.id, exp: s.exp }, box)));
    await idb('readwrite', st => st.put({ id: s.id, key: s.key, exp: s.exp })).catch(() => {});
  }
  // Writes one at a time, in order. The data is copied now, so later changes do not leak into this write.
  function save(data) {
    if (!session) return Promise.resolve();
    const s = session, copy = JSON.parse(JSON.stringify(data));
    queue = queue.then(() => write(s, copy)).catch(() => {});   // storage blocked or full: the game goes on
    return queue;
  }

  async function openGuest(data) {
    await close();
    session = { kind: 'guest', id: b64u(rand(16)), key: await newKey(), exp: Date.now() + TTL_MS };
    await save(data);
    return data;
  }

  // The guest session of this tab after a reload, or null.
  async function resume() {
    await purgeKeys();
    try {
      const box = JSON.parse(root.sessionStorage.getItem(SESSION));
      if (!box || box.exp < Date.now()) throw fail('expired');
      const k = await idb('readonly', s => s.get(box.id));
      const data = await open(k.key, box, 'session|' + box.id);
      session = { kind: 'guest', id: box.id, key: k.key, exp: box.exp };
      return data;
    } catch (e) {
      try { root.sessionStorage.removeItem(SESSION); } catch (e2) { /* storage blocked */ }
      return null;
    }
  }

  const rpId = () => root.location.hostname;
  const supported = () => !!(root.PublicKeyCredential && root.isSecureContext && root.navigator.credentials && /^https?:$/.test(root.location.protocol));

  async function assert(record) {
    const challenge = rand(32);
    const cred = await root.navigator.credentials.get({ publicKey: {
      challenge, rpId: rpId(), userVerification: 'required', timeout: 60000,
      allowCredentials: [{ type: 'public-key', id: unb64u(record.id) }],
      extensions: { prf: { eval: { first: unb64u(record.salt) } } },
    } });
    if (b64u(cred.rawId) !== record.id) throw fail('bad-credential');
    const count = await verifyAssertion(cred.response, record, { challenge, origin: root.location.origin, rpId: rpId() });
    const prf = cred.getClientExtensionResults().prf;
    if (!prf || !prf.results || !prf.results.first) throw fail('no-prf');
    return { count, secret: prf.results.first };
  }

  // Creates an anonymous passkey and stores data encrypted under it.
  async function createPasskey(data) {
    if (!supported()) throw fail('unsupported');
    const challenge = rand(32), salt = rand(32);
    const name = 'jogador-' + b64u(rand(4)).replace(/[^A-Za-z0-9]/g, '0').toLowerCase();
    const cred = await root.navigator.credentials.create({ publicKey: {
      rp: { id: rpId(), name: 'Tiro às Latas' },
      user: { id: rand(32), name, displayName: name },          // random: says nothing about the person
      challenge, timeout: 60000, attestation: 'none',           // and do not ask which device it is
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      extensions: { prf: { eval: { first: salt } } },
    } });
    checkClientData(bytes(cred.response.clientDataJSON), 'webauthn.create', challenge, root.location.origin);
    const id = b64u(cred.rawId);
    const prf = cred.getClientExtensionResults().prf;
    if (!prf || !prf.enabled) {
      forgetOnDevice(id);
      throw fail('no-prf');
    }
    const record = { v: 1, id, alg: cred.response.getPublicKeyAlgorithm(), pub: b64u(cred.response.getPublicKey()), salt: b64u(salt), count: 0 };
    const signed = await assert(record);                         // prove it works before trusting data to it
    record.count = signed.count;
    const key = await keyFromPrf(signed.secret);
    record.vault = await seal(key, data, 'vault|' + id);
    await close();
    writeRecord(record);
    session = { kind: 'passkey', id, key, exp: Date.now() + TTL_MS };
    return data;
  }

  async function signIn() {
    const record = readRecord();
    if (!record) throw fail('no-credential');
    const signed = await assert(record);
    const key = await keyFromPrf(signed.secret);
    const data = await open(key, record.vault, 'vault|' + record.id);
    await close();
    writeRecord(Object.assign(record, { count: signed.count }));
    session = { kind: 'passkey', id: record.id, key, exp: Date.now() + TTL_MS };
    return data;
  }

  // Ends the session. A guest's data goes with it; a passkey's records stay, encrypted.
  async function close() {
    await queue;
    const s = session;
    session = null;
    try { root.sessionStorage.removeItem(SESSION); } catch (e) { /* storage blocked */ }
    if (s && s.kind === 'guest') await idb('readwrite', st => st.delete(s.id)).catch(() => {});
  }

  // Asks the device to drop the passkey too, where the browser can.
  function forgetOnDevice(id) {
    const P = root.PublicKeyCredential;
    if (P && P.signalUnknownCredential) P.signalUnknownCredential({ rpId: rpId(), credentialId: id }).catch(() => {});
  }
  async function forget() {
    const r = readRecord();
    await close();
    try { root.localStorage.removeItem(PASSKEY); } catch (e) { /* storage blocked */ }
    if (r) forgetOnDevice(r.id);
  }

  TAN.vault = {
    openGuest, resume, createPasskey, signIn, save, close, forget, supported,
    get kind() { return session ? session.kind : null; },
    get expired() { return !!session && session.exp < Date.now(); },
    get hasPasskey() { return !!readRecord(); },
    _test: { verifyAssertion, seal, open, newKey, keyFromPrf, derToRaw, b64u, expire() { if (session) session.exp = 0; } },
  };
})(typeof window !== 'undefined' ? window : globalThis);
