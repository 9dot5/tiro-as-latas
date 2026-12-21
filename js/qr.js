// qr: draws a text as a QR code (byte mode, error correction L, versions 1 to 20: up to 858 bytes).
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28];   // per block
  const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8];

  // Modules left for data once the fixed patterns are drawn, in bytes.
  function totalBytes(v) {
    let n = (16 * v + 128) * v + 64;
    if (v >= 2) {
      const a = Math.floor(v / 7) + 2;
      n -= (25 * a - 10) * a - 55;
      if (v >= 7) n -= 36;
    }
    return Math.floor(n / 8);
  }
  const dataBytes = v => totalBytes(v) - ECC[v] * BLOCKS[v];

  // Reed-Solomon over GF(256), polynomial 0x11d.
  function mul(a, b) {
    let r = 0;
    for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >>> 7) * 0x11d); r ^= ((b >>> i) & 1) * a; }
    return r;
  }
  function divisor(n) {
    const d = new Uint8Array(n);
    d[n - 1] = 1;
    for (let i = 0, x = 1; i < n; i++, x = mul(x, 2)) {
      for (let j = 0; j < n; j++) d[j] = mul(d[j], x) ^ (j + 1 < n ? d[j + 1] : 0);
    }
    return d;
  }
  function remainder(data, div) {
    const r = Array(div.length).fill(0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      div.forEach((c, i) => { r[i] ^= mul(c, f); });
    }
    return r;
  }

  function codewords(bytes, v) {
    const bits = [];
    const put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
    const cap = dataBytes(v) * 8;
    put(4, 4);
    put(bytes.length, v < 10 ? 8 : 16);
    bytes.forEach(b => put(b, 8));
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

    const n = BLOCKS[v], raw = totalBytes(v), short = n - raw % n, len = Math.floor(raw / n) - ECC[v], div = divisor(ECC[v]);
    const blocks = [];
    for (let i = 0, k = 0; i < n; i++) {
      const d = data.slice(k, k += len + (i < short ? 0 : 1));
      blocks.push({ d, e: remainder(d, div) });
    }
    const out = [];
    for (let i = 0; i <= len; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
    for (let i = 0; i < ECC[v]; i++) for (const b of blocks) out.push(b.e[i]);
    return out;
  }

  const MASKS = [
    (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3,
    (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2,
  ];

  function draw(v, words, mask) {
    const size = v * 4 + 17;
    const m = Array.from({ length: size }, () => Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => Array(size).fill(false));
    const set = (x, y, on) => { m[y][x] = !!on; fixed[y][x] = true; };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
      }
    }
    if (v > 1) {
      const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
      const pos = [6];
      for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
      pos.forEach((cx, i) => pos.forEach((cy, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }));
    }
    // format: level L (01) and the mask
    let f = (1 << 3) | mask, r = f;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    f = ((f << 10) | r) ^ 0x5412;
    const bit = i => (f >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1);
    if (v >= 7) {
      r = v;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const info = (v << 12) | r;
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + i % 3, b = Math.floor(i / 3);
        set(a, b, (info >>> i) & 1); set(b, a, (info >>> i) & 1);
      }
    }
    // data, in the zigzag from the bottom right corner
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
        if (fixed[y][x]) continue;
        const on = i < words.length * 8 && ((words[i >> 3] >>> (7 - (i & 7))) & 1);
        i++;
        m[y][x] = !!on !== (MASKS[mask](x, y) === 0);
      }
    }
    return m;
  }

  // The standard's score for how hard a mask is to read: long runs, blocks, false finders, imbalance.
  function penalty(m) {
    const n = m.length;
    let p = 0, dark = 0;
    for (let a = 0; a < n; a++) for (const get of [b => m[a][b], b => m[b][a]]) {
      let run = 0, s = '';
      for (let b = 0; b < n; b++) {
        run = b && get(b) === get(b - 1) ? run + 1 : 1;
        if (run === 5) p += 3; else if (run > 5) p++;
        s += get(b) ? 1 : 0;
      }
      for (const f of ['10111010000', '00001011101']) for (let i = s.indexOf(f); i >= 0; i = s.indexOf(f, i + 1)) p += 40;
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
    return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
  }

  // The modules of the QR code for a text, as rows of booleans.
  function encode(text) {
    const bytes = new TextEncoder().encode(text);
    let v = 1;
    while (v <= 20 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > dataBytes(v) * 8) v++;
    if (v > 20) throw new Error('qr: text too long');
    const words = codewords(bytes, v);
    let best = null, low = Infinity;
    for (let k = 0; k < 8; k++) {
      const m = draw(v, words, k), p = penalty(m);
      if (p < low) { low = p; best = m; }
    }
    return best;
  }

  function toCanvas(canvas, text) {
    const m = encode(text), n = m.length + 8, s = Math.max(4, Math.ceil(560 / n));
    canvas.width = canvas.height = n * s;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, n * s, n * s);
    ctx.fillStyle = '#000';
    m.forEach((row, y) => row.forEach((on, x) => { if (on) ctx.fillRect((x + 4) * s, (y + 4) * s, s, s); }));
  }

  TAN.qr = { encode, toCanvas };
})(typeof window !== 'undefined' ? window : globalThis);
