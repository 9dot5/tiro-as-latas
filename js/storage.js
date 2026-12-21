// storage: the player's records and settings, in memory. vault.js encrypts and stores every change.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const OLD_KEY = 'tiroAsLatas.v1';   // before sign-in existed: plain text in localStorage

  function defaults() {
    return {
      version: 1,
      games: 0,
      best: null,                 // { score, rank, accuracy, maxCombo, date }
      bestCombo: 0,
      settings: { muted: false, name: null, music: true, volume: 0.5 },
      unlocks: [],                // later: prize stand
      tickets: 0,
    };
  }

  function normal(raw) {
    const d = defaults();
    if (!raw || raw.version !== 1) return d;
    return Object.assign(d, raw, { settings: Object.assign(d.settings, raw.settings) });
  }

  let data = defaults();
  const save = () => TAN.vault.save(data);

  TAN.storage = {
    get data() { return data; },
    load(raw) { data = normal(raw); },
    reset() { data = defaults(); },
    // Data saved in plain text by the first version: read it once and remove it.
    takeOld() {
      try {
        const raw = root.localStorage.getItem(OLD_KEY);
        root.localStorage.removeItem(OLD_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },
    setSetting(name, value) { data.settings[name] = value; save(); },
    // Returns { isRecord, previousBest } and stores the game.
    recordGame(summary) {
      const previousBest = data.best;
      const isRecord = !previousBest || summary.score > previousBest.score;
      data.games++;
      data.bestCombo = Math.max(data.bestCombo, summary.maxCombo);
      if (isRecord && summary.score > 0) {
        data.best = {
          score: summary.score, rank: summary.rank.name, accuracy: summary.accuracy,
          maxCombo: summary.maxCombo, date: new Date().toISOString().slice(0, 10),
        };
      }
      save();
      return { isRecord: isRecord && summary.score > 0, previousBest };
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
