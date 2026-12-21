// savekey: a short key that holds a whole saved game, to go on with it later or on another device.
// There is no server, so the key is the save itself: whoever has it can continue from that point.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const MARK = '#jogo=', VERSION = 1, DAY = 86400000, NAME_AT = 28;

  const toB64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const newId = () => toB64(root.crypto.getRandomValues(new Uint8Array(9)));
  function sum(b) { let h = 0x811c9dc5; for (const x of b) h = Math.imul(h ^ x, 0x01000193) >>> 0; return h; }   // catches typing mistakes

  // [version][id: 9][games: 4][best combo: 2][flags][volume][score: 4][accuracy: 2][combo: 2][day: 2][name][checksum: 4]
  function encode(d) {
    const s = d.settings, b = d.best, name = new TextEncoder().encode(s.name || ''), end = NAME_AT + name.length;
    const out = new Uint8Array(end + 4), v = new DataView(out.buffer);
    out[0] = VERSION;
    out.set(fromB64(d.saveId), 1);
    v.setUint32(10, d.games);
    v.setUint16(14, Math.min(65535, d.bestCombo));
    out[16] = (s.muted ? 1 : 0) | (s.music ? 2 : 0) | (b ? 4 : 0);
    out[17] = Math.round(s.volume * 100);
    if (b) {
      v.setUint32(18, b.score);
      v.setUint16(22, Math.round(b.accuracy * 10000));
      v.setUint16(24, Math.min(65535, b.maxCombo));
      v.setUint16(26, Math.floor(Date.parse(b.date) / DAY));
    }
    out.set(name, NAME_AT);
    v.setUint32(end, sum(out.subarray(0, end)));
    return toB64(out);
  }

  // The saved game in a key, or null when the key is damaged or not one of ours.
  function decode(key) {
    try {
      const b = fromB64(key), v = new DataView(b.buffer), end = b.length - 4;
      if (b[0] !== VERSION || end < NAME_AT || end > NAME_AT + 56 || v.getUint32(end) !== sum(b.subarray(0, end))) return null;
      const score = v.getUint32(18), accuracy = v.getUint16(22) / 10000, volume = b[17] / 100;
      if (score > 1e7 || accuracy > 1 || volume > 1) return null;
      const name = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(NAME_AT, end));
      return {
        version: 1, saveId: toB64(b.subarray(1, 10)), games: v.getUint32(10), bestCombo: v.getUint16(14),
        best: b[16] & 4 ? {
          score, rank: TAN.rankFor(score).name, accuracy, maxCombo: v.getUint16(24),
          date: new Date(v.getUint16(26) * DAY).toISOString().slice(0, 10),
        } : null,
        settings: { muted: !!(b[16] & 1), music: !!(b[16] & 2), volume, name: name || null },
      };
    } catch (e) {
      return null;
    }
  }

  // The key inside a link or pasted text, or null.
  function find(text) {
    const s = String(text || '').replace(/\s+/g, ''), i = s.indexOf(MARK);
    const m = /^[A-Za-z0-9_-]{43,120}$/.exec(i >= 0 ? s.slice(i + MARK.length) : s);
    return m ? m[0] : null;
  }

  // Joins a saved game to the one that is open. The best record wins; a fresh game takes the saved settings.
  function merge(now, saved) {
    const savedIsBetter = saved.best && (!now.best || saved.best.score > now.best.score), used = now.games > 0;
    return Object.assign({}, now, {
      saveId: (used && now.saveId) || saved.saveId,
      games: Math.max(now.games, saved.games),
      bestCombo: Math.max(now.bestCombo, saved.bestCombo),
      best: savedIsBetter ? saved.best : now.best,
      settings: used ? now.settings : saved.settings,
    });
  }

  TAN.savekey = { MARK, newId, encode, decode, find, merge };
})(typeof window !== 'undefined' ? window : globalThis);
