// audio: every sound is synthesised with the Web Audio API (no files to load, near-zero latency).
// The context starts on the first click or key press, as browsers require.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};

  let ctx = null, master = null, bus = null, noiseBuf = null;
  let muted = false;
  let rate = 1;            // < 1 during slow motion: everything sounds lower

  function unlock() {
    if (!ctx) {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      ctx = new AC({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      const comp = bus = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      master.connect(comp).connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  function setMuted(m) {
    muted = !!m;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.01);
  }

  function envelope(g, t, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  // A tone that slides from f0 to f1.
  function tone(type, f0, f1, dur, peak, opts) {
    if (!ctx || muted) return;
    const o = opts || {};
    const t = ctx.currentTime + (o.delay || 0);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0 * rate, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * rate), t + dur);
    const g = ctx.createGain();
    envelope(g, t, peak, dur);
    let node = osc;
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      node = node.connect(f);
    }
    node.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // Filtered white noise.
  function noise(dur, type, freq, peak, opts) {
    if (!ctx || muted) return;
    const o = opts || {};
    const t = ctx.currentTime + (o.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq * rate, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to * rate, t + dur);
    f.Q.value = o.q || 0.8;
    const g = ctx.createGain();
    envelope(g, t, peak, dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  const S = {
    start() { [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, 0.09, 0.12, { delay: i * 0.08, lowpass: 3000 })); },
    whoosh() { noise(0.16, 'bandpass', 500, 0.18, { to: 2200, q: 1.2 }); },
    bonk() {
      tone('sine', 230, 70, 0.14, 0.8);
      tone('triangle', 560, 190, 0.06, 0.35);
      noise(0.035, 'lowpass', 1600, 0.5);
    },
    awp() {
      noise(0.45, 'lowpass', 2600, 1.0, { to: 300 });
      tone('sine', 95, 38, 0.35, 0.9);
      noise(0.06, 'highpass', 3500, 0.7);
      // bolt action
      noise(0.03, 'bandpass', 1900, 0.45, { delay: 0.32, q: 8 });
      noise(0.03, 'bandpass', 1300, 0.45, { delay: 0.47, q: 8 });
    },
    dry() { noise(0.02, 'bandpass', 3200, 0.25, { q: 4 }); },
    clank() {
      tone('square', 1250, 1210, 0.2, 0.13, { lowpass: 5000 });
      tone('square', 1870, 1840, 0.16, 0.09, { lowpass: 6000 });
      tone('sine', 3150, 3050, 0.3, 0.08);
    },
    ding(combo) {
      const f = 660 * Math.pow(2, Math.min(combo, 24) / 24);
      tone('triangle', f, f, 0.12, 0.28);
      tone('sine', f * 2, f * 2, 0.08, 0.08);
    },
    headshot() { tone('triangle', 1760, 1760, 0.07, 0.22, { delay: 0.05 }); tone('triangle', 2349, 2349, 0.12, 0.2, { delay: 0.11 }); },
    collateral() { [988, 1319, 1976].forEach((f, i) => tone('square', f, f, 0.07, 0.1, { delay: 0.06 + i * 0.06, lowpass: 4000 })); },
    hostage() {
      tone('sawtooth', 140, 105, 0.4, 0.32, { lowpass: 1800 });
      tone('sawtooth', 149, 110, 0.4, 0.28, { lowpass: 1800 });
    },
    golden() { [1047, 1319, 1568, 2093].forEach((f, i) => tone('triangle', f, f, 0.1, 0.2, { delay: i * 0.05 })); },
    pop() { noise(0.07, 'highpass', 1400, 0.9); tone('sine', 640, 180, 0.06, 0.3); },
    slowmo() { tone('sine', 420, 110, 0.7, 0.3); noise(0.6, 'lowpass', 1500, 0.15, { to: 200 }); },
    bonus() { [784, 988, 1175].forEach((f, i) => tone('triangle', f, f, 0.09, 0.18, { delay: i * 0.06 })); },
    levelUp(level) {
      const base = [0, 523, 659, 784][level] || 523;
      [1, 1.25, 1.5].forEach((m, i) => tone('square', base * m, base * m, 0.18, 0.09, { delay: i * 0.04, lowpass: 3500 }));
      if (level === 3) tone('sawtooth', 300, 950, 0.45, 0.14, { delay: 0.1, lowpass: 2500 });
    },
    comboBreak() { tone('triangle', 330, 160, 0.22, 0.18); },
    miss() { tone('sine', 190, 120, 0.09, 0.16); },
    swap() { noise(0.025, 'bandpass', 2600, 0.3, { q: 3 }); tone('square', 900, 900, 0.02, 0.05); },
    tick(seconds) {
      if (seconds <= 3) tone('square', 1400, 1400, 0.13, 0.16, { lowpass: 5000 });
      else tone('square', 1000, 1000, 0.03, 0.07, { lowpass: 5000 });
    },
    end() { [220, 277, 330].forEach(f => tone('sawtooth', f, f * 0.98, 0.7, 0.13, { lowpass: 2200 })); },
  };

  function play(name, arg) {
    if (!ctx || muted || !S[name]) return;
    S[name](arg);
  }

  // Map game events to sounds.
  function onEvent(ev) {
    switch (ev.type) {
      case 'start': play('start'); break;
      case 'throw': play('whoosh'); break;
      case 'batLand': if (ev.hit) play('bonk'); break;
      case 'awpShot': play('awp'); break;
      case 'dryFire': play('dry'); break;
      case 'armorBreak': play('clank'); break;
      case 'hit':
        play('ding', ev.combo);
        if (ev.headshot) play('headshot');
        if (ev.collateral) play('collateral');
        if (ev.targetType === 'golden') play('golden');
        if (ev.pierced) play('clank');
        break;
      case 'hostage': play('hostage'); break;
      case 'balloonPop': play('pop'); play(ev.reward === 'slowmo' ? 'slowmo' : 'bonus'); break;
      case 'comboLevel': if (ev.up) play('levelUp', ev.level); break;
      case 'comboBreak': if (ev.combo >= 3) play('comboBreak'); break;
      case 'miss': play('miss'); break;
      case 'tick': if (ev.seconds <= 10 && ev.seconds > 0) play('tick', ev.seconds); break;
      case 'end': play('end'); break;
    }
  }

  TAN.audio = {
    unlock, setMuted, play, onEvent,
    get muted() { return muted; },
    get ctx() { return ctx; },          // shared with music.js
    get bus() { return bus; },          // after the effects' volume: keeps effects plus music from clipping
    setRate(r) { rate = r; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
