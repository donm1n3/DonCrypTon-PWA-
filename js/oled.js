(function () {
  'use strict';

  const OLED_KEY = 'doncrypton_oled';

  function applyOled(on) {
    document.body.classList.toggle('oled', !!on);
    const btn = document.getElementById('btn-oled');
    const icon = document.getElementById('oled-icon');
    if (btn) {
      btn.classList.toggle('is-active', !!on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = on ? 'OLED режим включён' : 'OLED режим выключен';
    }
    if (icon) icon.textContent = on ? '◑' : '◐';
    if (on) localStorage.setItem(OLED_KEY, '1');
    else localStorage.removeItem(OLED_KEY);
    if (window.__doncryptonRedraw) window.__doncryptonRedraw();
  }

  function init() {
    const btn = document.getElementById('btn-oled');
    if (btn) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyOled(!document.body.classList.contains('oled'));
      });
    }
    applyOled(localStorage.getItem(OLED_KEY) === '1');
  }

  window.DonCrypTonOled = { apply: applyOled };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();