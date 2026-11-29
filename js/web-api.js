// Shim: подменяет Electron IPC на localStorage.
// В Electron preload уже выставил window.api → шим пропускается.
(function () {
  'use strict';

  if (window.api) return; // Electron: preload уже всё дал

  const PREFIX = 'doncrypton_profile_';

  // Безопасная обёртка над localStorage: в приватном режиме / на file://
  // обращение может кинуть исключение — не даём приложению упасть.
  function safeStorage() {
    try {
      const t = '__dc_probe__';
      window.localStorage.setItem(t, '1');
      window.localStorage.removeItem(t);
      return window.localStorage;
    } catch (_) {
      return null;
    }
  }

  const store = safeStorage();

  function keyOf(name) {
    return PREFIX + String(name || 'guest');
  }

  function readRaw(key) {
    if (!store) return null;
    try { return store.getItem(key); } catch (_) { return null; }
  }

  function writeRaw(key, val) {
    if (!store) return false;
    try { store.setItem(key, val); return true; } catch (_) { return false; }
  }

  window.api = {
    async loadStats(name) {
      const raw = readRaw(keyOf(name));
      if (!raw) return null;
      try {
        const data = JSON.parse(raw);
        return (data && typeof data === 'object') ? data : null;
      } catch (_) {
        return null;
      }
    },

    async saveStats(name, data) {
      if (!data || typeof data !== 'object') return false;
      try {
        return writeRaw(keyOf(name), JSON.stringify(data));
      } catch (_) {
        return false;
      }
    },

    async listProfiles() {
      if (!store) return [];
      const out = [];
      try {
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (k && k.indexOf(PREFIX) === 0) out.push(k.slice(PREFIX.length));
        }
      } catch (_) {}
      return out;
    },
  };

  if (!store) {
    console.warn('DonCrypTon: localStorage недоступен — прогресс в браузере сохраняться не будет.');
  }
})();