// music: Christmas tunes played by a small Web Audio synth (traditional and public-domain melodies, no files),
// or the player's own songs. Uploaded files are played from memory: they never leave the browser.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};

  // "note:beats"; one bass root per bar.
  const SONGS = [
    {
      title: 'Jingle Bells', bpm: 184, bar: 4, pickup: 0,
      bass: 'C C C C F C D G C C C C F C G C',
      notes: 'E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 ' +
        'E5:1 D5:1 D5:1 E5:1 D5:2 G5:2 E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 ' +
        'F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 G5:1 G5:1 F5:1 D5:1 C5:4',
    },
    {
      title: 'We Wish You a Merry Christmas', bpm: 150, bar: 3, pickup: 1,
      bass: 'G C A D B E C G',
      notes: 'D5:1 G5:1 G5:.5 A5:.5 G5:.5 F#5:.5 E5:1 E5:1 E5:1 A5:1 A5:.5 B5:.5 A5:.5 G5:.5 F#5:1 D5:1 D5:1 ' +
        'B5:1 B5:.5 C6:.5 B5:.5 A5:.5 G5:1 E5:1 D5:.5 D5:.5 E5:1 A5:1 F#5:1 G5:2',
    },
    {
      title: 'Deck the Halls', bpm: 168, bar: 4, pickup: 0,
      bass: 'C C G C C C G C G C G G C C F C',
      notes: 'G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 ' +
        'G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 ' +
        'D5:1.5 E5:.5 F5:1 D5:1 E5:1.5 F5:.5 G5:1 D5:1 E5:.5 F#5:.5 G5:1 A5:.5 B5:.5 C6:1 B5:1 A5:1 G5:2 ' +
        'G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 A5:.5 A5:.5 A5:.5 A5:.5 G5:1.5 F5:.5 E5:1 D5:1 C5:2',
    },
  ];

  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function freq(name) {
    const m = /^([A-G])(#?)(\d)$/.exec(name);
    return 440 * Math.pow(2, (STEP[m[1]] + (m[2] ? 1 : 0) + (Number(m[3]) + 1) * 12 - 69) / 12);
  }

  // A song as a list of { at, dur, f, kind } in beats, sorted by time.
  function parse(song) {
    const out = [];
    let at = 0;
    for (const tok of song.notes.split(' ')) {
      const [n, d] = tok.split(':');
      out.push({ at, dur: Number(d), f: freq(n), kind: 'bell' });
      at += Number(d);
    }
    song.bass.split(' ').forEach((n, i) => {
      const b = song.pickup + i * song.bar;
      if (b >= at) return;
      out.push({ at: b, dur: 1.2, f: freq(n + '3'), kind: 'bass' });
      if (song.bar === 4) out.push({ at: b + 2, dur: 1.2, f: freq(n + '3') * 0.75, kind: 'bass' });
    });
    for (let b = 0; b < at; b++) out.push({ at: b, dur: 0.2, f: 0, kind: 'jingle' });
    return { events: out.sort((a, b) => a.at - b.at), beats: at };
  }

  let ctx = null, out = null, noise = null, timer = null;
  let on = true, volume = 0.5, hidden = false;
  let song = 0, parsed = null, idx = 0, t0 = 0;
  let player = null, uploads = [], track = 0, failed = 0;
  let onChange = () => {};

  function voice(e, t, beat) {
    const g = ctx.createGain();
    const end = t + Math.max(0.12, e.dur * beat * 1.3);
    g.connect(out);
    if (e.kind === 'jingle') {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
      s.buffer = noise; f.type = 'highpass'; f.frequency.value = 7500;
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      s.connect(f).connect(g);
      s.start(t, Math.random() * 0.3, 0.08);
      return;
    }
    const peak = e.kind === 'bass' ? 0.3 : 0.24;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    for (const [mult, level, type] of e.kind === 'bass' ? [[1, 1, 'triangle']] : [[1, 1, 'triangle'], [3, 0.16, 'sine']]) {
      const o = ctx.createOscillator(), l = ctx.createGain();
      o.type = type; o.frequency.value = e.f * mult; l.gain.value = level;
      o.connect(l).connect(g);
      o.start(t); o.stop(end + 0.02);
    }
  }

  function loadSong(i) {
    song = i % SONGS.length;
    parsed = parse(SONGS[song]);
    idx = 0;
    t0 = ctx.currentTime + 0.15;
    onChange();
  }

  // Schedules a little ahead of the clock, so timer jitter is not heard.
  function pump() {
    const beat = 60 / SONGS[song].bpm;
    while (idx < parsed.events.length && t0 + parsed.events[idx].at * beat < ctx.currentTime + 0.4) {
      const e = parsed.events[idx++];
      voice(e, Math.max(ctx.currentTime, t0 + e.at * beat), beat);
    }
    if (idx >= parsed.events.length && ctx.currentTime > t0 + (parsed.beats + 2) * beat) loadSong(song + 1);
  }

  const playing = () => on && !hidden && !!ctx;

  function refresh() {
    clearInterval(timer);
    timer = null;
    if (out) out.gain.setTargetAtTime(playing() && !uploads.length ? volume * 0.5 : 0, ctx.currentTime, 0.03);
    if (player) {
      player.volume = volume;
      if (playing() && uploads.length) player.play().catch(() => {});
      else player.pause();
    }
    if (playing() && !uploads.length) {
      loadSong(song);
      timer = setInterval(pump, 100);
    }
    onChange();
  }

  function playTrack(i) {
    track = (i + uploads.length) % uploads.length;
    player.src = uploads[track].url;
    refresh();
  }

  // After the first click or key press (browsers do not allow sound before that).
  function unlock() {
    if (ctx || !TAN.audio.ctx) return;
    ctx = TAN.audio.ctx;
    out = ctx.createGain();
    out.gain.value = 0;
    out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    refresh();
  }

  // Returns how many of the files were audio.
  function addFiles(files) {
    const songs = [...files].filter(f => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i.test(f.name));
    if (!songs.length) return 0;
    if (!player) {
      player = new Audio();
      player.addEventListener('ended', () => { failed = 0; playTrack(track + 1); });
      player.addEventListener('playing', () => { failed = 0; });
      player.addEventListener('error', () => {            // unsupported file: try the next, once round the list
        if (uploads.length && ++failed < uploads.length) playTrack(track + 1);
        else if (uploads.length) useBuiltIn();
      });
    }
    const first = uploads.length;
    for (const f of songs) uploads.push({ title: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f) });
    failed = 0;
    playTrack(first);
    return songs.length;
  }

  function useBuiltIn() {
    uploads.forEach(u => URL.revokeObjectURL(u.url));
    uploads = [];
    if (player) { player.pause(); player.removeAttribute('src'); }
    refresh();
  }

  function next() {
    if (uploads.length) playTrack(track + 1);
    else { song = (song + 1) % SONGS.length; refresh(); }
  }

  if (root.document) document.addEventListener('visibilitychange', () => { hidden = document.hidden; refresh(); });

  TAN.music = {
    SONGS, parse, unlock, addFiles, useBuiltIn, next,
    setOn(v) { on = !!v; refresh(); },
    setVolume(v) { volume = Math.min(1, Math.max(0, Number(v) || 0)); if (ctx) out.gain.setTargetAtTime(playing() && !uploads.length ? volume * 0.5 : 0, ctx.currentTime, 0.03); if (player) player.volume = volume; },
    get on() { return on; },
    get volume() { return volume; },
    get title() { return uploads.length ? uploads[track].title : SONGS[song].title; },
    get tracks() { return uploads.map(u => u.title); },
    get running() { return playing() && (uploads.length ? !player.paused : !!timer); },
    set onChange(fn) { onChange = fn; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
