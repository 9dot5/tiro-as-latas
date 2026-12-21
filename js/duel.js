// duel: connects two devices directly (WebRTC data channel), with no server in between.
//
// The devices must swap connection details once each way. They fit in a short code, carried by a QR code or a link:
// the host shows an offer (O), the guest answers with (A). Each code holds the fingerprint of its device's one-time
// certificate, so the connection is encrypted end to end between exactly those two devices.
// No STUN or TURN server is used, so both must be on the same network.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const VERSION = 1, MAX_CANDS = 6;
  const MARK = '#duelo=';

  function fail(code) { const e = new Error(code); e.code = code; return e; }
  const toB64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const hex = b => [...b].map(x => x.toString(16).padStart(2, '0'));

  // ---- the code: only what cannot be guessed from an SDP, in binary ----
  // [version][kind O/A][duel id: 4][ufrag][pwd][fingerprint: 32] then per candidate [type 4/6/m][address][port: 2]
  function ip6bytes(s) {
    const [a, b] = s.split('::');
    const part = p => (p ? p.split(':') : []);
    const l = part(a), r = part(b), full = b === undefined ? l : [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r];
    if (full.length !== 8 || !full.every(g => /^[0-9a-f]{1,4}$/i.test(g))) return null;
    return full.flatMap(g => { const n = parseInt(g, 16); return [n >> 8, n & 255]; });
  }
  function addressBytes(s) {
    if (/^\d+(\.\d+){3}$/.test(s)) return [4, ...s.split('.').map(Number)];
    const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.local$/i.exec(s);
    if (m) return [1, ...m[1].replace(/-/g, '').match(/../g).map(h => parseInt(h, 16))];
    const b = s.includes(':') && ip6bytes(s);
    return b ? [6, ...b] : null;
  }

  function encode(kind, id, sdp) {
    const get = re => { const m = re.exec(sdp); if (!m) throw fail('bad-sdp'); return m[1]; };
    const text = s => [s.length, ...new TextEncoder().encode(s)];
    const out = [VERSION, kind.charCodeAt(0), ...id, ...text(get(/a=ice-ufrag:(\S+)/)), ...text(get(/a=ice-pwd:(\S+)/)),
      ...get(/a=fingerprint:sha-256 (\S+)/i).split(':').map(h => parseInt(h, 16))];
    let n = 0;
    for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gi)) {
      const a = n < MAX_CANDS && addressBytes(m[1]);
      if (!a) continue;
      out.push(...a, m[2] >> 8, m[2] & 255);
      n++;
    }
    if (!n) throw fail('no-network');
    return toB64(Uint8Array.from(out));
  }

  // Everything here comes from the other device, so nothing is copied into the SDP without being checked.
  function decode(code) {
    try {
      const b = fromB64(code);
      let i = 0;
      const take = n => { if (i + n > b.length) throw fail('bad-code'); return b.subarray(i, i += n); };
      const text = () => {
        const s = String.fromCharCode(...take(take(1)[0]));
        if (!/^[A-Za-z0-9+/]{4,256}$/.test(s)) throw fail('bad-code');
        return s;
      };
      if (take(1)[0] !== VERSION) throw fail('bad-code');
      const kind = String.fromCharCode(take(1)[0]);
      if (kind !== 'O' && kind !== 'A') throw fail('bad-code');
      const id = take(4), ufrag = text(), pwd = text();
      const print = hex(take(32)).join(':').toUpperCase();
      const cands = [];
      while (i < b.length && cands.length < MAX_CANDS) {
        const type = take(1)[0];
        let addr;
        if (type === 4) addr = [...take(4)].join('.');
        else if (type === 6) addr = hex(take(16)).join('').match(/.{4}/g).join(':');
        else if (type === 1) addr = hex(take(16)).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') + '.local';
        else throw fail('bad-code');
        const [hi, lo] = take(2);
        cands.push({ addr, port: hi * 256 + lo });
      }
      if (!cands.length) throw fail('bad-code');
      const sdp = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
        'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
        `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, 'a=ice-options:trickle', `a=fingerprint:sha-256 ${print}`,
        `a=setup:${kind === 'O' ? 'actpass' : 'active'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');
      const lines = cands.map((c, k) => `candidate:${k + 1} 1 udp ${2122260223 - k * 256} ${c.addr} ${c.port} typ host`);
      return { kind, id, sdp, candidates: lines };
    } catch (e) {
      throw e.code === 'bad-code' ? e : fail('bad-code');
    }
  }

  // The code inside a link, a scanned QR code or pasted text; null if there is none.
  function find(text) {
    const s = String(text || '').trim(), i = s.indexOf(MARK);
    const m = /^[A-Za-z0-9_-]{60,700}$/.exec(i >= 0 ? s.slice(i + MARK.length) : s);
    return m ? m[0] : null;
  }

  // ---- messages between the two games ----
  const num = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  function readMessage(raw) {
    if (typeof raw !== 'string' || raw.length > 200) return null;
    let m;
    try { m = JSON.parse(raw); } catch (e) { return null; }
    if (!m || typeof m !== 'object') return null;
    if (m.t === 'ready') return { t: 'ready' };
    if (m.t === 'go') { const seed = num(m.seed, 0xffffffff); return seed === null ? null : { t: 'go', seed }; }
    if (m.t === 'score' || m.t === 'end') {
      const score = num(m.score, 1e7);
      return score === null ? null : { t: m.t, score, fever: m.fever === true };
    }
    return null;
  }

  // ---- the connection ----
  let pc = null, ch = null, id = null, role = null, open = false;
  let on = {};

  function drop() {
    const was = open, p = pc;
    open = false; pc = ch = id = role = null;
    if (p) p.close();
    if (was && on.close) on.close();
  }

  function setup(newRole) {
    drop();
    role = newRole;
    const p = pc = new root.RTCPeerConnection({ iceServers: [] });
    p.addEventListener('connectionstatechange', () => {
      if (p !== pc) return;
      if (p.connectionState === 'failed') { const linked = open, was = role; drop(); if (!linked && on.fail) on.fail(was); }
    });
    return p;
  }

  function useChannel(c) {
    if (ch) { c.close(); return; }
    ch = c;
    const ready = () => { if (c === ch && !open) { open = true; if (on.open) on.open(role); } };
    c.addEventListener('open', ready);
    c.addEventListener('close', () => { if (c === ch) drop(); });
    c.addEventListener('message', e => { const m = c === ch && readMessage(e.data); if (m && on.message) on.message(m); });
    if (c.readyState === 'open') ready();
  }

  // All of this device's addresses, or what there is after 3 s.
  const gathered = p => new Promise(ok => {
    if (p.iceGatheringState === 'complete') { ok(); return; }
    p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') ok(); });
    setTimeout(ok, 3000);
  });

  // First device: returns the offer code.
  async function host() {
    const p = setup('host'), myId = root.crypto.getRandomValues(new Uint8Array(4));
    id = myId;
    useChannel(p.createDataChannel('duelo'));
    await p.setLocalDescription(await p.createOffer());
    await gathered(p);
    if (p !== pc) throw fail('cancelled');
    return encode('O', myId, p.localDescription.sdp);
  }

  // Second device: takes the offer code and returns the answer code.
  async function join(code) {
    const offer = decode(code);
    if (offer.kind !== 'O') throw fail('not-offer');
    const p = setup('guest');
    p.addEventListener('datachannel', e => { if (p === pc) useChannel(e.channel); });
    await p.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
    await p.setLocalDescription(await p.createAnswer());
    // The host only replies once it has read the answer. Trying its addresses meanwhile keeps this side alive
    // (Firefox gives up after 5 s with nothing to try). If it does give up, on.fail lets the page make a new answer.
    for (const candidate of offer.candidates) await p.addIceCandidate({ candidate, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {});
    await gathered(p);
    if (p !== pc) throw fail('cancelled');
    return encode('A', offer.id, p.localDescription.sdp);
  }

  // First device again: takes the answer and connects.
  async function accept(code) {
    const answer = decode(code);
    if (answer.kind !== 'A') throw fail('not-answer');
    if (role !== 'host' || !pc || answer.id.some((x, i) => x !== id[i])) throw fail('other-duel');
    if (pc.signalingState !== 'have-local-offer') return;            // read twice
    const p = pc;
    await p.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
    for (const candidate of answer.candidates) await p.addIceCandidate({ candidate, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {});
    await p.addIceCandidate({ candidate: '', sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {});
  }

  function send(m) { if (open && ch.readyState === 'open') ch.send(JSON.stringify(m)); }

  TAN.duel = {
    MARK, host, join, accept, send, close: drop, find, encode, decode, readMessage,
    get supported() { return !!root.RTCPeerConnection; },
    get open() { return open; },
    get role() { return role; },
    get waiting() { return role === 'host' && !open; },
    set handlers(h) { on = h; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
