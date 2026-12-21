// storage: records and settings in localStorage. Versioned, and safe when storage is blocked or full.
(function (root) {
  'use strict';
  const TAN = root.TAN = root.TAN || {};
  const KEY = 'tiroAsLatas.v1';

  function defaults() {
    return {
      version: 1,
      games: 0,
      best: null,                 // { score, rank, accuracy, maxCombo, date }
      bestCombo: 0,
      settings: { muted: false, name: null },
      unlocks: [],                // phase 3 (prize stand)
      tickets: 0,                 // phase 3
    };
  }

  function load() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(KEY);
      if (!raw) return defaults();
      const data = JSON.parse(raw);
      if (!data || data.version !== 1) return defaults();
      const d = defaults();
      return Object.assign(d, data, { settings: Object.assign(d.settings, data.settings) });
    } catch (e) {
      return defaults();
    }
  }

  function save(data) {
    try {
      root.localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  let data = load();

  TAN.storage = {
    get data() { return data; },
    setSetting(name, value) { data.settings[name] = value; save(data); },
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
      save(data);
      return { isRecord: isRecord && summary.score > 0, previousBest };
    },
    reset() { data = defaults(); save(data); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
