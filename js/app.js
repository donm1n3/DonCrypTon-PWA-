(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const FEE_RATE = 0.001;
  const POINTS_PER_SIM_MIN = 1 / 5;
  const DEFAULT_PROFILE = 'Гость';
  const TF_SPANS = { day: 288, month: 8640, year: 105120 };
  const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
  const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
  const FOLLOW_THRESHOLD = 5;
  const CURRENT_PROFILE_KEY = 'doncrypton_current_profile';
  const WEATHER_KEY = 'doncrypton_weather';

  const DIFFICULTIES = {
    sandbox: { key: 'sandbox', name: 'Песочница', deposit: 100000, target: null, sleep: false, events: false },
    medium:  { key: 'medium',  name: 'Средний',  deposit: 1000,  target: 2000,  sleep: false, events: false },
    hard:    { key: 'hard',    name: 'Сложный',  deposit: 250,   target: 1000,  sleep: true,  events: false },
    insane:  { key: 'insane',  name: 'БЕЗУМИЕ',  deposit: 250,   target: 1000,  sleep: true,  events: true  },
  };

  const STEP_CHANCES = {
    '5m': { payment: 0.005, oversleep: 0.01 },
    '1h': { payment: 0.05,  oversleep: 0.03 },
    '1d': { payment: 0.20,  oversleep: 0.10 },
  };

  const state = {
    scenario: null,
    series: null,
    index: 0,
    startIndex: 0,
    simStartTime: 0,
    usd: 0,
    initialCapital: 250,
    crypto: 0,
    openCost: 0,
    trades: [],
    difficulty: DIFFICULTIES.medium,
    monthsPaid: 0,
    view: { span: null, end: null, mode: null },
    hover: null,
    _geom: null,
    _hoverInfo: null,

    profile: DEFAULT_PROFILE,
    profiles: { [DEFAULT_PROFILE]: { best: 0, sessions: [], inProgress: null } },
    weather: null,

    get stats() { return this.profiles[this.profile]; },
  };

  let ended = false;
  let lastRealTime = Date.now();
  let drag = null;
  let persistTimer = null;
  let confirmCallback = null;
  const infoQueue = [];

  const ui = {};
  const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const usdFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // ---------- Палитра (зависит от OLED-режима) ----------
  function chartColors() {
    const oled = document.body.classList.contains('oled');
    return {
      RED: oled ? '#F87171' : '#991B1B',
      GREEN: oled ? '#4ADE80' : '#166534',
      BLACK: oled ? '#FFFFFF' : '#0A0A0A',
      GRID: oled ? '#1F1F1F' : '#EFEFEF',
      MUTED: oled ? '#6E6E6E' : '#A3A3A3',
      LABEL_BG: oled ? '#0A0A0A' : '#FFFFFF',
      HOLD_HALO: oled ? 'rgba(248,113,113,0.20)' : 'rgba(153,27,27,0.14)',
      DOT_HALO: oled ? 'rgba(255,255,255,0.15)' : 'rgba(10,10,10,0.12)',
    };
  }

  // ---------- Форматирование ----------
  function hideMeta() {
    return state.difficulty.key === 'insane'
      && ui.screenTrade && ui.screenTrade.classList.contains('active');
  }

  function formatMoney(v) {
    const num = usdFmt.format(v);
    return hideMeta() ? num : '$' + num;
  }

  function formatCharge(v) {
    return usdFmt.format(v).replace(/\.00$/, '') + '$';
  }

  function formatPnL(v) {
    const sign = v >= 0 ? '+' : '-';
    const num = usdFmt.format(Math.abs(v));
    return sign + (hideMeta() ? num : '$' + num);
  }
  function formatPrice(p) {
    const pre = hideMeta() ? '' : '$';
    if (p >= 1000) return pre + usdFmt.format(p);
    if (p >= 1) return pre + p.toFixed(2);
    if (p >= 0.01) return pre + p.toFixed(4);
    return pre + p.toFixed(6);
  }
  function formatPriceShort(p) {
    const pre = hideMeta() ? '' : '$';
    if (p >= 1000) return pre + (p / 1000).toFixed(1) + 'K';
    if (p >= 1) return pre + p.toFixed(2);
    if (p >= 0.01) return pre + p.toFixed(4);
    return pre + p.toFixed(6);
  }
  function formatCrypto(amount, symbol) {
    if (amount === 0) return '0.0000 ' + symbol;
    if (amount < 0.001) return amount.toFixed(6) + ' ' + symbol;
    if (amount < 1) return amount.toFixed(4) + ' ' + symbol;
    return amount.toFixed(3) + ' ' + symbol;
  }
  function formatSimDate(ms) {
    const d = new Date(ms);
    const day = d.getUTCDate();
    const month = MONTHS[d.getUTCMonth()];
    const year = d.getUTCFullYear();
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    if (hideMeta()) return `${day} ${month}, ${hh}:${mm}`;
    return `${day} ${month} ${year}, ${hh}:${mm}`;
  }

  // ---------- UI cache ----------
  function cacheUI() {
    ui.screenStart = $('#screen-start');
    ui.screenTrade = $('#screen-trade');
    ui.screenResult = $('#screen-result');
    ui.bestValue = $('#best-value');
    ui.sessionsValue = $('#sessions-value');
    ui.btnContinue = $('#btn-continue');
    ui.profileBar = $('.profile-bar');
    ui.btnProfile = $('#btn-profile');
    ui.profileName = $('#profile-name');
    ui.profileMenu = $('#profile-menu');
    ui.profileList = $('#profile-list');
    ui.profileNewInput = $('#profile-new-input');
    ui.profileNewBtn = $('#profile-new-btn');
    ui.btnWeather = $('#btn-weather');
    ui.weatherIcon = $('#weather-icon');
    ui.weatherMenu = $('#weather-menu');
    ui.fxLayer = $('#fxLayer');
    ui.topLeft = $('#top-left');
    ui.btnBurger = $('#btn-burger');
    ui.controlsDrawer = $('#controls-drawer');

    ui.coinSymbol = $('#coin-symbol');
    ui.coinYear = $('#coin-year');
    ui.simDate = $('#sim-date');
    ui.usdValue = $('#usd-value');
    ui.cryptoValue = $('#crypto-value');
    ui.totalValue = $('#total-value');
    ui.pnlValue = $('#pnl-value');
    ui.priceValue = $('#price-value');
    ui.priceChange = $('#price-change');
    ui.hudDifficulty = $('#hud-difficulty');
    ui.hudGoal = $('#hud-goal');
    ui.hudSleep = $('#hud-sleep');
    ui.btnBuy = $('#btn-buy');
    ui.btnSell = $('#btn-sell');
    ui.chart = $('#chart');
    ui.chartTooltip = $('#chart-tooltip');
    ui.amount = $('#order-amount');

    ui.finalStart = $('#final-start');
    ui.finalCapital = $('#final-capital');
    ui.finalPnl = $('#final-pnl');
    ui.finalTrades = $('#final-trades');
    ui.resultTagline = $('#result-tagline');
    ui.resultBadge = $('#result-badge');
    ui.toast = $('#toast');

    ui.confirmModal = $('#confirm-modal');
    ui.modalBackdrop = $('#modal-backdrop');
    ui.modalTitle = $('#modal-title');
    ui.modalText = $('#modal-text');
    ui.modalCancel = $('#modal-cancel');
    ui.modalConfirm = $('#modal-confirm');

    ui.difficultyModal = $('#difficulty-modal');
    ui.diffBackdrop = $('#diff-backdrop');
    ui.diffWarning = $('#diff-warning');
    ui.diffCancel = $('#diff-cancel');

    ui.infoModal = $('#info-modal');
    ui.infoBackdrop = $('#info-backdrop');
    ui.infoTitle = $('#info-title');
    ui.infoText = $('#info-text');
    ui.infoOk = $('#info-ok');
  }

  function showScreen(name) {
    ui.screenStart.classList.toggle('active', name === 'start');
    ui.screenTrade.classList.toggle('active', name === 'trade');
    ui.screenResult.classList.toggle('active', name === 'result');
    if (ui.profileBar) ui.profileBar.style.display = name === 'start' ? '' : 'none';
    if (ui.topLeft) ui.topLeft.style.display = name === 'trade' ? 'none' : '';
    if (name === 'trade' && ui.topLeft) {
      ui.topLeft.classList.remove('open');
      if (ui.btnBurger) ui.btnBurger.setAttribute('aria-expanded', 'false');
      if (ui.weatherMenu && ui.weatherMenu.classList.contains('show')) closeWeatherMenu();
    }
  }
  function reveal(el) {
    if (!el) return;
    el.classList.remove('reveal'); void el.offsetWidth; el.classList.add('reveal');
  }
  function toast(text) {
    ui.toast.textContent = text;
    ui.toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => ui.toast.classList.remove('show'), 2000);
  }
  function anyModalOpen() {
    return ui.confirmModal.classList.contains('show')
      || ui.difficultyModal.classList.contains('show')
      || ui.infoModal.classList.contains('show');
  }

  function openConfirm(title, text, label, cb) {
    ui.modalTitle.textContent = title;
    ui.modalText.textContent = text;
    ui.modalConfirm.textContent = label;
    confirmCallback = cb;
    ui.confirmModal.classList.add('show');
    setTimeout(() => ui.modalConfirm.focus(), 80);
  }
  function closeConfirm() {
    ui.confirmModal.classList.remove('show');
    confirmCallback = null;
  }

  function triggerInfo(title, text) {
    infoQueue.push({ title, text });
    if (!ui.infoModal.classList.contains('show')) showNextInfo();
  }
  function showNextInfo() {
    if (!infoQueue.length) return;
    const ev = infoQueue[0];
    ui.infoTitle.textContent = ev.title;
    ui.infoText.textContent = ev.text;
    ui.infoModal.classList.add('show');
  }
  function closeInfo() {
    infoQueue.shift();
    ui.infoModal.classList.remove('show');
    if (infoQueue.length) setTimeout(showNextInfo, 200);
  }

  // ---------- Профили ----------
  function ensureProfile(name) {
    if (!state.profiles[name]) {
      state.profiles[name] = { best: 0, sessions: [], inProgress: null };
    }
    return state.profiles[name];
  }

  async function loadProfileFromDisk(name) {
    if (!window.api || !window.api.loadStats) return;
    try {
      const data = await window.api.loadStats(name);
      if (data) {
        state.profiles[name] = {
          best: Number(data.best) || 0,
          sessions: Array.isArray(data.sessions) ? data.sessions : [],
          inProgress: data.inProgress || null,
        };
      }
    } catch (_) {}
  }

  async function loadAllProfiles() {
    let list = [];
    if (window.api && window.api.listProfiles) {
      try { list = await window.api.listProfiles(); } catch (_) {}
    }
    if (!list.includes(DEFAULT_PROFILE)) list.push(DEFAULT_PROFILE);

    for (const name of list) {
      ensureProfile(name);
      await loadProfileFromDisk(name);
    }

    const saved = localStorage.getItem(CURRENT_PROFILE_KEY);
    if (saved && state.profiles[saved]) state.profile = saved;
    ensureProfile(state.profile);
  }

  async function saveCurrentProfile() {
    if (!window.api || !window.api.saveStats) return;
    try {
      await window.api.saveStats(state.profile, {
        best: state.stats.best || 0,
        sessions: state.stats.sessions || [],
        inProgress: state.stats.inProgress || null,
      });
    } catch (_) {}
  }

  function persistSoon() {
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      if (state.series && !ended) saveInProgress();
      saveCurrentProfile();
    }, 300);
  }

  function saveInProgress() {
    if (!state.series || ended) return;
    state.stats.inProgress = {
      scenarioId: state.scenario.id,
      seed: state.series.seed,
      difficultyKey: state.difficulty.key,
      index: state.index,
      usd: state.usd,
      crypto: state.crypto,
      openCost: state.openCost,
      trades: state.trades,
      monthsPaid: state.monthsPaid,
      startedAt: Date.now(),
    };
  }

  function renderStartScreen() {
    ui.bestValue.textContent = formatMoney(state.stats.best || 0);
    ui.sessionsValue.textContent = String((state.stats.sessions || []).length);
    ui.profileName.textContent = state.profile;
    ui.btnContinue.style.display = state.stats.inProgress ? '' : 'none';
  }

  function renderProfileList() {
    ui.profileList.innerHTML = '';
    for (const name of Object.keys(state.profiles)) {
      const item = document.createElement('div');
      item.className = 'profile-item' + (name === state.profile ? ' active' : '');
      item.textContent = name;
      item.addEventListener('click', () => switchProfile(name));
      ui.profileList.appendChild(item);
    }
  }

  async function switchProfile(name) {
    if (!state.profiles[name] || name === state.profile) {
      closeProfileMenu();
      return;
    }
    await saveCurrentProfile();
    state.profile = name;
    localStorage.setItem(CURRENT_PROFILE_KEY, name);
    closeProfileMenu();
    renderStartScreen();
  }

  function toggleProfileMenu() {
    const open = ui.profileMenu.classList.toggle('show');
    if (open) {
      renderProfileList();
      setTimeout(() => ui.profileNewInput.focus(), 50);
    }
  }
  function closeProfileMenu() {
    ui.profileMenu.classList.remove('show');
    ui.btnProfile.setAttribute('aria-expanded', 'false');
  }

  async function createProfile() {
    const name = (ui.profileNewInput.value || '').trim().slice(0, 24);
    if (!name) { toast('Введите имя'); return; }
    if (!state.profiles[name]) {
      state.profiles[name] = { best: 0, sessions: [], inProgress: null };
    }
    ui.profileNewInput.value = '';
    await saveCurrentProfile();
    state.profile = name;
    localStorage.setItem(CURRENT_PROFILE_KEY, name);
    closeProfileMenu();
    renderStartScreen();
    await saveCurrentProfile();
  }

  // ---------- Погода ----------
  function applyWeather(mode) {
    document.body.classList.remove('fx-autumn', 'fx-winter', 'fx-spring');
    if (mode) document.body.classList.add('fx-' + mode);
    spawnWeatherFx(mode);
    state.weather = mode || null;
    if (mode) localStorage.setItem(WEATHER_KEY, mode);
    else localStorage.removeItem(WEATHER_KEY);
    updateWeatherButton();
  }
  function updateWeatherButton() {
    if (!ui.btnWeather) return;
    const m = state.weather;
    if (ui.weatherIcon) {
      ui.weatherIcon.textContent = m === 'autumn' ? '🍁' : m === 'winter' ? '❄️' : m === 'spring' ? '🌸' : '☀️';
    }
    ui.btnWeather.classList.toggle('is-active', !!m);
    $$('.weather-item').forEach(b => {
      b.classList.toggle('is-active', b.dataset.weather === (m || ''));
    });
  }
  function spawnWeatherFx(mode) {
    const layer = ui.fxLayer;
    if (!layer) return;
    layer.innerHTML = '';
    if (!mode) return;
    const isMobile = window.matchMedia('(max-width: 640px)').matches;
    const count = isMobile ? 18 : 30;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      const size = mode === 'winter' ? 3 + Math.random() * 4 : 8 + Math.random() * 10;
      if (mode === 'autumn') {
        el.className = 'fx-autumn-item';
        el.textContent = ['🍁','🍂'][Math.floor(Math.random()*2)];
        el.style.fontSize = (14 + Math.random() * 14) + 'px';
      } else if (mode === 'winter') {
        if (Math.random() < 0.5) {
          el.className = 'fx-winter-item';
          el.style.width = el.style.height = size + 'px';
        } else {
          el.className = 'fx-winter-item--flake';
          el.style.fontSize = (10 + Math.random() * 10) + 'px';
          el.textContent = '❄';
        }
      } else if (mode === 'spring') {
        el.className = Math.random() < 0.5 ? 'fx-spring-item' : 'fx-spring-item--light';
        el.style.width = el.style.height = size + 'px';
      }
      el.style.left = Math.random() * 100 + 'vw';
      el.style.setProperty('--sway', (Math.random() * 120 - 60) + 'px');
      el.style.animationDuration = (6 + Math.random() * 8) + 's';
      el.style.animationDelay = (-Math.random() * 12) + 's';
      el.style.opacity = mode === 'autumn' ? (0.5 + Math.random() * 0.5) : (0.6 + Math.random() * 0.4);
      layer.appendChild(el);
    }
  }
  function toggleWeatherMenu() {
    const open = ui.weatherMenu.classList.toggle('show');
    ui.btnWeather.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function closeWeatherMenu() {
    ui.weatherMenu.classList.remove('show');
    ui.btnWeather.setAttribute('aria-expanded', 'false');
  }

  // ---------- Сон ----------
  function isAsleep(ms) {
    if (!state.difficulty.sleep) return false;
    const h = new Date(ms).getUTCHours();
    return h >= 23 || h < 8;
  }
  function nextWakeMs(ms) {
    const d = new Date(ms);
    const h = d.getUTCHours();
    if (h < 8) return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8, 0, 0);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 8, 0, 0);
  }
  function msToIndex(ms) {
    const times = state.series.times;
    let lo = 0, hi = times.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (times[mid] < ms) lo = mid + 1;
      else hi = mid;
    }
    return Math.min(times.length - 1, lo);
  }

  // ---------- Цена/время ----------
  function currentPrice() {
    if (!state.series) return 0;
    const p = state.series.prices;
    const i = Math.min(state.index, p.length - 1);
    const i0 = Math.floor(i);
    const frac = i - i0;
    if (i0 >= p.length - 1) return p[p.length - 1];
    return p[i0] * (1 - frac) + p[i0 + 1] * frac;
  }
  function currentTime() {
    if (!state.series) return 0;
    const t = state.series.times;
    const i = Math.min(state.index, t.length - 1);
    const i0 = Math.floor(i);
    const frac = i - i0;
    if (i0 >= t.length - 1) return t[t.length - 1];
    return t[i0] + frac * (t[i0 + 1] - t[i0]);
  }
  function resetHover() {
    state.hover = null;
    state._hoverInfo = null;
    if (ui.chartTooltip) ui.chartTooltip.classList.remove('show');
  }
  function updateTfButtons() {
    $$('.tf-btn').forEach((b) => b.classList.toggle('active', b.dataset.tf === state.view.mode));
  }

  // ---------- Минимальная длительность сессии ----------
  function sessionElapsedMs() {
    return currentTime() - state.simStartTime;
  }
  function canEndSession() {
    if (state.difficulty.key === 'sandbox') return true;
    return sessionElapsedMs() >= YEAR_MS;
  }

  // ---------- Сессия ----------
  function startSession(difficultyKey, resume) {
    ended = false;
    drag = null;
    closeConfirm();
    resetHover();
    infoQueue.length = 0;
    ui.infoModal.classList.remove('show');

    const diff = DIFFICULTIES[difficultyKey] || DIFFICULTIES.medium;
    state.difficulty = diff;
    state.initialCapital = diff.deposit;

    let scenario, series;
    if (resume) {
      scenario = Market.findById(resume.scenarioId) || Market.pickRandom();
      series = Market.generateSeries(scenario, resume.seed);
      state.index = resume.index;
      state.usd = resume.usd;
      state.crypto = resume.crypto;
      state.openCost = resume.openCost;
      state.trades = resume.trades || [];
      state.monthsPaid = resume.monthsPaid || 0;
    } else {
      scenario = Market.pickRandom();
      series = Market.generateSeries(scenario);
      state.index = series.startIndex;
      state.usd = diff.deposit;
      state.crypto = 0;
      state.openCost = 0;
      state.trades = [];
      state.monthsPaid = 0;

      if (diff.sleep) {
        const startMs = series.times[series.startIndex];
        if (isAsleepInScenario(startMs)) {
          const wakeMs = nextWakeMs(startMs);
          const wakeIdx = msToIndexFromSeries(series, wakeMs);
          state.index = Math.min(series.prices.length - 1, wakeIdx);
        }
      }
    }

    state.scenario = scenario;
    state.series = series;
    state.startIndex = series.startIndex;
    state.simStartTime = series.times[series.startIndex];
    state.view = { span: null, end: null, mode: null };
    lastRealTime = Date.now();

    updateTfButtons();
    ui.amount.value = '';
    ui.coinSymbol.textContent = scenario.symbol;
    ui.coinYear.textContent = diff.key === 'insane' ? 'XXXXX' : String(scenario.year);
    ui.hudDifficulty.textContent = diff.name;
    ui.hudDifficulty.classList.toggle('insane', diff.key === 'insane');
    ui.hudGoal.textContent = diff.target ? 'Цель: ' + formatMoney(diff.target) : 'Без цели';

    showScreen('trade');
    updateUI(true);
    requestAnimationFrame(() => {
      drawChart();
      reveal(ui.coinSymbol);
      reveal(ui.coinYear);
    });
    persistSoon();
  }

  function isAsleepInScenario(ms) {
    const h = new Date(ms).getUTCHours();
    return h >= 23 || h < 8;
  }
  function msToIndexFromSeries(series, ms) {
    const t = series.times;
    let lo = 0, hi = t.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (t[mid] < ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function endSession() {
    if (ended || !state.series) return;
    if (!canEndSession()) {
      ended = false;
      toast('Сессия должна длиться минимум год');
      return;
    }
    ended = true;
    closeConfirm();
    resetHover();
    state.stats.inProgress = null;

    const price = currentPrice();
    const total = state.usd + state.crypto * price;
    const pnl = total - state.initialCapital;
    const pnlPct = state.initialCapital ? (pnl / state.initialCapital) * 100 : 0;

    ui.finalStart.textContent = formatMoney(state.initialCapital);
    ui.finalCapital.textContent = formatMoney(total);
    ui.finalPnl.textContent = formatPnL(pnl) + ' (' + (pnl >= 0 ? '+' : '') + pnlPct.toFixed(2) + '%)';
    ui.finalTrades.textContent = String(state.trades.length);
    ui.resultTagline.textContent = state.scenario.symbol + ' • ' + state.scenario.year + ' • ' + state.difficulty.name;

    const target = state.difficulty.target;
    const reached = target ? total >= target : null;
    if (reached === true) {
      ui.resultBadge.textContent = '✓ Цель достигнута — ' + formatMoney(target);
      ui.resultBadge.className = 'result-badge success';
    } else if (reached === false) {
      ui.resultBadge.textContent = '✗ Цель не достигнута — нужно ' + formatMoney(target);
      ui.resultBadge.className = 'result-badge fail';
    } else {
      ui.resultBadge.textContent = 'Песочница · без цели';
      ui.resultBadge.className = 'result-badge neutral';
    }

    if (state.difficulty.key !== 'sandbox' && total > state.stats.best) state.stats.best = total;
    state.stats.sessions.unshift({
      symbol: state.scenario.symbol, name: state.scenario.name, year: state.scenario.year,
      difficulty: state.difficulty.key,
      capital: Number(total.toFixed(2)), pnl: Number(pnl.toFixed(2)),
      trades: state.trades.length, date: new Date().toISOString(),
    });
    state.stats.sessions = state.stats.sessions.slice(0, 100);

    saveCurrentProfile();
    renderStartScreen();
    showScreen('result');
  }

  function goBack() {
    if (!state.series || ended) { showScreen('start'); renderStartScreen(); return; }
    saveInProgress();
    state.series = null;
    resetHover();
    saveCurrentProfile();
    showScreen('start');
    renderStartScreen();
  }

  function continueSession() {
    const prog = state.stats.inProgress;
    if (!prog) { toast('Нет сохранённой сессии'); return; }
    startSession(prog.difficultyKey, prog);
  }

  // ---------- PnL ----------
  function openPnL(price) {
    const value = state.crypto * price;
    const cost = state.openCost;
    if (state.crypto <= 0 || cost <= 0) return { pnl: 0, pnlPct: 0, value };
    const pnl = value - cost;
    return { pnl, pnlPct: (pnl / cost) * 100, value };
  }

  // ---------- UI update ----------
  function updateUI(animate) {
    if (!state.series) return;
    const price = currentPrice();
    const prevIdx = Math.max(0, Math.floor(state.index) - 1);
    const prevPrice = state.series.prices[prevIdx] || price;
    const total = state.usd + state.crypto * price;
    const pos = openPnL(price);

    ui.usdValue.textContent = formatMoney(state.usd);
    ui.totalValue.textContent = formatMoney(total);
    ui.cryptoValue.textContent = hideMeta() ? 'XXXXX' : formatMoney(pos.value);
    ui.pnlValue.textContent = formatPnL(pos.pnl) + ' (' + (pos.pnl >= 0 ? '+' : '') + pos.pnlPct.toFixed(2) + '%)';

    ui.priceValue.textContent = formatPrice(price);
    const change = prevPrice ? ((price - prevPrice) / prevPrice) * 100 : 0;
    ui.priceChange.textContent = (change >= 0 ? '▲ ' : '▼ ') + Math.abs(change).toFixed(2) + '%';
    ui.priceChange.classList.toggle('neg', change < 0);

    ui.simDate.textContent = formatSimDate(currentTime());

    const asleep = isAsleep(currentTime());
    ui.hudSleep.style.display = asleep ? '' : 'none';

    const canSkip = state.difficulty.sleep && asleep;
    ui.btnBuy.textContent = canSkip ? 'Пропустить сон' : 'Купить';
    ui.btnBuy.classList.toggle('is-skip-sleep', canSkip);
    ui.btnSell.classList.toggle('is-disabled', asleep);

    if (animate) {
      reveal(ui.priceValue); reveal(ui.totalValue);
      reveal(ui.cryptoValue); reveal(ui.pnlValue); reveal(ui.simDate);
    }
    drawChart();
  }

  // ---------- Торговля ----------
  function fillPercent(pct) {
    if (ended) return;
    const price = currentPrice();
    const basis = state.usd >= 0.01 ? state.usd : state.crypto * price;
    if (basis <= 0) return;
    ui.amount.value = (basis * pct / 100).toFixed(2);
  }

  function skipToWake() {
    if (!state.difficulty.sleep || !isAsleep(currentTime())) return;
    const targetMs = nextWakeMs(currentTime());
    const newIdx = msToIndex(targetMs);
    if (newIdx > state.index) {
      state.index = newIdx;
      checkMonthlyFee();
      updateUI(true);
      persistSoon();
    }
  }

  function onBuyClick() {
    if (ended) return;
    if (state.difficulty.sleep && isAsleep(currentTime())) { skipToWake(); return; }
    doBuy();
  }

  function doBuy() {
    if (ended) return;
    const price = currentPrice();
    let amount = parseFloat(ui.amount.value);
    if (!amount || amount <= 0) { toast('Введите сумму'); return; }
    if (amount > state.usd) amount = state.usd;
    if (amount < 0.01) { toast('Недостаточно средств'); return; }

    const fee = amount * FEE_RATE;
    const net = amount - fee;
    const qty = net / price;

    state.usd -= amount;
    state.crypto += qty;
    state.openCost += net;
    state.trades.push({ type: 'buy', index: state.index, price, qty, usd: amount, fee, remainingQty: qty, closed: false });

    ui.amount.value = '';
    updateUI(true);
    persistSoon();
    toast('Куплено ' + formatCrypto(qty, state.scenario.symbol) + ' · комиссия ' + formatMoney(fee));
  }

  function doSell() {
    if (ended) return;
    if (isAsleep(currentTime())) { toast('Вы спите'); return; }
    const price = currentPrice();
    const cryptoValue = state.crypto * price;
    if (cryptoValue < 0.01) { toast('Нет крипты'); return; }

    let amount = parseFloat(ui.amount.value);
    if (!amount || amount <= 0) amount = cryptoValue;
    if (amount > cryptoValue) amount = cryptoValue;

    const qty = amount / price;
    const fee = amount * FEE_RATE;
    const net = amount - fee;

    const proportion = state.crypto > 0 ? qty / state.crypto : 0;
    const costReduction = state.openCost * proportion;

    state.crypto -= qty;
    if (state.crypto < 1e-9) state.crypto = 0;
    state.usd += net;
    state.openCost -= costReduction;
    if (state.crypto === 0) state.openCost = 0;

    let toSellQty = qty;
    for (const t of state.trades) {
      if (t.type !== 'buy' || t.closed) continue;
      if (toSellQty <= 1e-12) break;
      const take = Math.min(t.remainingQty, toSellQty);
      t.remainingQty -= take;
      toSellQty -= take;
      if (t.remainingQty <= 1e-12) t.closed = true;
    }

    state.trades.push({ type: 'sell', index: state.index, price, qty, usd: net, fee });

    ui.amount.value = '';
    updateUI(true);
    persistSoon();
    toast('Продано ' + formatCrypto(qty, state.scenario.symbol) + ' · комиссия ' + formatMoney(fee));
  }

  // ---------- Безумные события ----------
  function checkMonthlyFee() {
    if (!state.difficulty.events) return;
    const elapsed = currentTime() - state.simStartTime;
    const monthsElapsed = Math.floor(elapsed / MONTH_MS);
    while (state.monthsPaid < monthsElapsed) {
      state.monthsPaid++;
      const actual = Math.min(state.usd, 50);
      state.usd -= actual;
      triggerInfo('Ежемесячный платёж', 'Списано ' + formatCharge(actual) + ' за обслуживание счёта.');
    }
  }

  function checkInsaneStepEvents(step) {
    if (!state.difficulty.events) return;
    checkMonthlyFee();
    const chances = STEP_CHANCES[step] || STEP_CHANCES['5m'];

    if (Math.random() < chances.payment) {
      const actual = Math.min(state.usd, 10);
      state.usd -= actual;
      triggerInfo('Внезапный платёж', 'Списано ' + formatCharge(actual) + ' по неожиданной причине.');
    }

    if (!isAsleep(currentTime()) && Math.random() < chances.oversleep) {
      const max = state.series.prices.length - 1;
      const extra = Math.min(max, state.index + Market.POINTS_PER_HOUR);
      if (extra > state.index) {
        state.index = extra;
        triggerInfo('Вы проспали!', 'Вы случайно проспали час. Время прыгнуло вперёд.');
      }
    }
  }

  // ---------- Шаг времени ----------
  function maybeResumeFollow() {
    if (state.view.end !== null && state.view.end >= state.index - FOLLOW_THRESHOLD) {
      state.view.end = null;
    }
  }

  function stepTime(step) {
    if (ended || !state.series) return;
    const pointsMap = { '5m': 1, '1h': Market.POINTS_PER_HOUR, '1d': Market.POINTS_PER_DAY };
    const inc = pointsMap[step] || 1;
    const max = state.series.prices.length - 1;
    const newIdx = Math.min(max, state.index + inc);

    if (newIdx === state.index) {
      toast('Конец эпохи');
      setTimeout(() => { if (!ended) endSession(); }, 400);
      return;
    }

    maybeResumeFollow();
    state.index = newIdx;
    checkInsaneStepEvents(step);
    updateUI(true);
    persistSoon();

    if (state.index >= max && !ended) {
      setTimeout(() => { if (!ended && !anyModalOpen()) endSession(); }, 900);
    }
  }

  function realTimeTick() {
    const now = Date.now();
    const dt = now - lastRealTime;
    lastRealTime = now;

    if (ended || !state.series) return;
    if (!ui.screenTrade.classList.contains('active')) return;
    if (anyModalOpen()) return;
    if (state.difficulty.sleep && isAsleep(currentTime())) return;

    const inc = dt * (POINTS_PER_SIM_MIN / 60000);
    const max = state.series.prices.length - 1;
    const newIdx = Math.min(max, state.index + inc);

    if (newIdx > state.index) {
      maybeResumeFollow();
      state.index = newIdx;
      checkMonthlyFee();
      updateUI(false);
      if (state.index >= max && !ended) {
        setTimeout(() => { if (!ended && !anyModalOpen()) endSession(); }, 800);
      }
    }
  }

  // ---------- Рисование ----------
  function minViewIndex() {
    return state.difficulty.key === 'insane' ? state.startIndex : 0;
  }

  function xOfFactory(g) { return (idx) => g.padL + ((idx - g.viewStart) / g.viewSpan) * g.plotW; }
  function yOfFactory(g) { return (price) => g.padT + (1 - (price - g.min) / g.rangeY) * g.plotH; }

  function drawChart() {
    const canvas = ui.chart;
    if (!canvas || !state.series) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = window.devicePixelRatio || 1;
    const W = rect.width, H = rect.height;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const C = chartColors();

    const padL = 6, padR = 48, padT = 14, padB = 22;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const prices = state.series.prices, times = state.series.times;
    const totalPoints = prices.length;
    const minIdx = minViewIndex();

    let viewEnd, viewStart;
    if (state.view.span === null) {
      viewEnd = state.index;
      const minStart = state.difficulty.key === 'insane' ? state.startIndex : Math.max(0, state.startIndex - 288);
      viewStart = Math.max(minStart, viewEnd - 288);
    } else {
      viewEnd = Math.min(state.index, state.view.end === null ? state.index : state.view.end);
      viewStart = Math.max(minIdx, viewEnd - state.view.span);
    }
    if (viewStart < minIdx) viewStart = minIdx;
    if (viewEnd <= viewStart) viewEnd = viewStart + 1;
    const viewSpan = viewEnd - viewStart;

    if (viewSpan < 0.001) {
      ctx.beginPath(); ctx.fillStyle = C.BLACK;
      ctx.arc(padL + 3, padT + plotH / 2, 3.5, 0, Math.PI * 2); ctx.fill();
      state._geom = null; state._hoverInfo = null; return;
    }

    const firstI = Math.max(minIdx, Math.ceil(viewStart));
    const lastI = Math.min(totalPoints - 1, Math.floor(viewEnd));
    const endFrac = viewEnd - lastI;

    let min = Infinity, max = -Infinity;
    for (let i = firstI; i <= lastI; i++) {
      const v = prices[i];
      if (v < min) min = v; if (v > max) max = v;
    }
    if (endFrac > 0.001 && lastI < totalPoints - 1) {
      const p = prices[lastI] + (prices[lastI + 1] - prices[lastI]) * endFrac;
      if (p < min) min = p; if (p > max) max = p;
    }
    if (!isFinite(min)) { min = 0; max = 1; }
    if (min === max) { min *= 0.99; max *= 1.01; }
    const range = max - min;
    const pad = range * 0.06 || Math.abs(max) * 0.01 || 1;
    min -= pad; max += pad;
    const rangeY = max - min;

    const g = { padL, padT, plotW, plotH, min, rangeY, viewStart, viewEnd, viewSpan, W, H };
    const xOf = xOfFactory(g);
    const yOf = yOfFactory(g);

    ctx.strokeStyle = C.GRID; ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const yy = Math.round(padT + (plotH * i) / 4) + 0.5;
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(padL + plotW, yy); ctx.stroke();
    }

    const pts = [];
    const rangeI = Math.max(1, lastI - firstI);
    const drawStep = Math.max(1, Math.floor(rangeI / (plotW * 2)));
    for (let i = firstI; i <= lastI; i += drawStep) pts.push({ idx: i, price: prices[i] });
    if (!pts.length || pts[pts.length - 1].idx < lastI) pts.push({ idx: lastI, price: prices[lastI] });
    if (endFrac > 0.001 && lastI < totalPoints - 1) {
      const p = prices[lastI] + (prices[lastI + 1] - prices[lastI]) * endFrac;
      pts.push({ idx: viewEnd, price: p });
    }

    if (state.startIndex >= viewStart && state.startIndex <= viewEnd) {
      const sx = xOf(state.startIndex);
      ctx.save();
      ctx.strokeStyle = C.MUTED; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.round(sx) + 0.5, padT); ctx.lineTo(Math.round(sx) + 0.5, padT + plotH);
      ctx.stroke(); ctx.restore();
      ctx.fillStyle = C.MUTED; ctx.font = '9px -apple-system, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText('СТАРТ', sx, padT - 12);
    }

    ctx.strokeStyle = C.BLACK; ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = xOf(pts[i].idx), py = yOf(pts[i].price);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    for (const t of state.trades) {
      if (t.index < viewStart - 0.5 || t.index > viewEnd + 0.5) continue;
      const tx = xOf(t.index), ty = yOf(t.price);
      if (tx < padL - 10 || tx > padL + plotW + 10) continue;
      ctx.beginPath(); ctx.fillStyle = C.LABEL_BG; ctx.arc(tx, ty, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      if (t.type === 'buy') ctx.fillStyle = t.closed ? C.GREEN : C.RED;
      else ctx.fillStyle = C.GREEN;
      ctx.arc(tx, ty, 3.2, 0, Math.PI * 2); ctx.fill();
    }

    if (state.index >= viewStart - 0.5 && state.index <= viewEnd + 0.5) {
      const cx = xOf(state.index);
      const cy = yOf(currentPrice());
      const holding = state.crypto > 0;
      ctx.beginPath();
      ctx.fillStyle = holding ? C.HOLD_HALO : C.DOT_HALO;
      ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = holding ? C.RED : C.BLACK;
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
    }

    ctx.fillStyle = C.MUTED; ctx.font = '10px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'right'; ctx.textBaseline = 'top';
    ctx.fillText(formatPriceShort(max), W - 4, padT);
    ctx.textBaseline = 'bottom';
    ctx.fillText(formatPriceShort(min), W - 4, padT + plotH);

    const axisSpanMs = times[lastI] - times[firstI];
    const showHHMM = axisSpanMs < 2 * 24 * 3600 * 1000;
    const axisLabel = (ms) => {
      const d = new Date(ms);
      if (showHHMM) return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
      return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()];
    };
    ctx.fillStyle = C.MUTED; ctx.font = '10px -apple-system, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left'; ctx.fillText(axisLabel(times[firstI]), padL, H - padB + 4);
    ctx.textAlign = 'right'; ctx.fillText(axisLabel(times[lastI]), padL + plotW, H - padB + 4);

    state._geom = g;
    if (state.hover) drawCrosshair(ctx, g, state.hover.x, state.hover.y);
    else state._hoverInfo = null;
    updateTooltip();
  }

  function drawCrosshair(ctx, g, mouseX, mouseY) {
    const C = chartColors();
    const { padL, padT, plotW, plotH, min, rangeY, viewStart, viewSpan } = g;
    if (viewSpan < 0.001) return;
    const clampedX = Math.max(padL, Math.min(padL + plotW, mouseX));
    const frac = (clampedX - padL) / plotW;
    const idxFloat = viewStart + frac * viewSpan;
    const idx = Math.max(0, Math.min(state.series.prices.length - 1, Math.round(idxFloat)));
    const price = state.series.prices[idx];
    const time = state.series.times[idx];
    const snappedX = padL + ((idx - viewStart) / viewSpan) * plotW;
    const snappedY = padT + (1 - (price - min) / rangeY) * plotH;

    ctx.save();
    ctx.strokeStyle = C.BLACK; ctx.globalAlpha = 0.28; ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(Math.round(snappedX) + 0.5, padT); ctx.lineTo(Math.round(snappedX) + 0.5, padT + plotH); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(padL, Math.round(snappedY) + 0.5); ctx.lineTo(padL + plotW, Math.round(snappedY) + 0.5); ctx.stroke();
    ctx.restore();

    ctx.beginPath(); ctx.fillStyle = C.BLACK; ctx.arc(snappedX, snappedY, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.fillStyle = C.LABEL_BG; ctx.arc(snappedX, snappedY, 1.6, 0, Math.PI * 2); ctx.fill();

    state._hoverInfo = { price, time, idx, snappedX, snappedY, mouseX, mouseY };
  }

  function updateTooltip() {
    const tt = ui.chartTooltip;
    const info = state._hoverInfo;
    const g = state._geom;
    if (!tt) return;
    if (!info || !g) { tt.classList.remove('show'); return; }
    tt.innerHTML = '<div class="tt-price">' + formatPrice(info.price) + '</div>' +
      '<div class="tt-time">' + formatSimDate(info.time) + '</div>';
    const tipW = tt.offsetWidth, tipH = tt.offsetHeight;
    const W = g.W, H = g.H;
    let left = info.mouseX + 14;
    if (left + tipW > W - 6) left = info.mouseX - tipW - 14;
    left = Math.max(6, Math.min(W - tipW - 6, left));
    let top = info.mouseY - tipH - 10;
    if (top < 6) top = info.mouseY + 14;
    top = Math.max(6, Math.min(H - tipH - 6, top));
    tt.style.left = left + 'px'; tt.style.top = top + 'px';
    tt.classList.add('show');
  }

  function zoomAt(mouseX, factor) {
    const g = state._geom;
    if (!g) return;
    const minIdx = minViewIndex();
    const curSpan = state.view.span !== null ? state.view.span : Math.max(1, state.index - g.viewStart);
    const curEnd = state.view.end !== null ? state.view.end : state.index;
    if (curSpan < 1) return;
    const frac = Math.max(0, Math.min(1, (mouseX - g.padL) / g.plotW));
    const newSpan = Math.max(20, Math.min(state.series.prices.length, curSpan * factor));
    if (Math.abs(newSpan - curSpan) < 0.5) return;
    const curStart = curEnd - curSpan;
    const pointAtMouse = curStart + frac * curSpan;
    let newStart = pointAtMouse - frac * newSpan;
    let newEnd = newStart + newSpan;
    if (newEnd > state.index) { newEnd = state.index; newStart = newEnd - newSpan; }
    if (newStart < minIdx) { newStart = minIdx; newEnd = newStart + newSpan; }
    state.view.span = newSpan; state.view.end = newEnd; state.view.mode = 'custom';
    updateTfButtons();
    drawChart();
  }

  // ---------- Wire ----------
  function wire() {
    ui.btnBurger.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = ui.topLeft.classList.toggle('open');
      ui.btnBurger.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (!open) { closeWeatherMenu(); }
    });
    $('#btn-new-session').addEventListener('click', () => {
      ui.diffWarning.style.display = state.stats.inProgress ? '' : 'none';
      ui.difficultyModal.classList.add('show');
    });
    $('#btn-again').addEventListener('click', () => {
      showScreen('start'); renderStartScreen();
      ui.diffWarning.style.display = 'none';
      ui.difficultyModal.classList.add('show');
    });
    ui.btnContinue.addEventListener('click', continueSession);
    $('#btn-back').addEventListener('click', goBack);
    $('#btn-end').addEventListener('click', () => {
      if (ended) return;
      if (!canEndSession()) {
        toast('Сессия должна длиться минимум год');
        return;
      }
      openConfirm('Завершить сессию?', 'Текущий капитал и сделки будут записаны в историю.', 'Завершить', endSession);
    });

    ui.modalCancel.addEventListener('click', closeConfirm);
    ui.modalBackdrop.addEventListener('click', closeConfirm);
    ui.modalConfirm.addEventListener('click', () => {
      const cb = confirmCallback; closeConfirm(); if (cb) cb();
    });

    ui.diffCancel.addEventListener('click', () => ui.difficultyModal.classList.remove('show'));
    ui.diffBackdrop.addEventListener('click', () => ui.difficultyModal.classList.remove('show'));
    $$('.difficulty-btn').forEach((b) => {
      b.addEventListener('click', () => {
        ui.difficultyModal.classList.remove('show');
        startSession(b.dataset.diff, null);
      });
    });

    ui.infoOk.addEventListener('click', closeInfo);
    ui.infoBackdrop.addEventListener('click', closeInfo);

    ui.btnProfile.addEventListener('click', (e) => { e.stopPropagation(); toggleProfileMenu(); });
    ui.profileNewBtn.addEventListener('click', createProfile);
    ui.profileNewInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); createProfile(); }
    });

    ui.btnWeather.addEventListener('click', (e) => {
      e.stopPropagation();
      if (ui.weatherMenu.classList.contains('show')) closeWeatherMenu();
      else { toggleWeatherMenu(); updateWeatherButton(); }
    });
    $$('.weather-item').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = b.dataset.weather || null;
        applyWeather(state.weather === mode ? null : mode);
        closeWeatherMenu();
      });
    });

    document.addEventListener('click', (e) => {
      if (ui.profileMenu.classList.contains('show') && !ui.profileBar.contains(e.target)) closeProfileMenu();
      if (ui.weatherMenu.classList.contains('show')
          && !ui.weatherMenu.contains(e.target)
          && !ui.btnWeather.contains(e.target)) closeWeatherMenu();
      if (ui.topLeft.classList.contains('open')
          && !ui.topLeft.contains(e.target)
          && !ui.weatherMenu.contains(e.target)) {
        ui.topLeft.classList.remove('open');
        ui.btnBurger.setAttribute('aria-expanded', 'false');
        closeWeatherMenu();
      }
    });

    $$('.btn--step').forEach((b) => b.addEventListener('click', () => stepTime(b.dataset.step)));
    $$('.btn--pct').forEach((b) => b.addEventListener('click', () => fillPercent(Number(b.dataset.pct))));
    $$('.tf-btn').forEach((b) => b.addEventListener('click', () => {
      const span = TF_SPANS[b.dataset.tf];
      if (!span) return;
      state.view = { span, end: null, mode: b.dataset.tf };
      updateTfButtons(); drawChart();
    }));

    ui.btnBuy.addEventListener('click', onBuyClick);
    ui.btnSell.addEventListener('click', doSell);

    ui.chart.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !state.series || !state._geom) return;
      e.preventDefault();
      const g = state._geom;
      const curSpan = state.view.span !== null ? state.view.span : Math.max(1, state.index - g.viewStart);
      const curEnd = state.view.end !== null ? state.view.end : state.index;
      drag = { startX: e.clientX, startEnd: curEnd, span: curSpan };
      state.hover = null;
      ui.chart.classList.add('dragging');
      drawChart();
    });

    window.addEventListener('mousemove', (e) => {
      if (!state.series) return;
      if (drag) {
        const g = state._geom; if (!g) return;
        const dx = e.clientX - drag.startX;
        const ptsPerPx = drag.span / g.plotW;
        const minIdx = minViewIndex();
        const maxStart = Math.max(minIdx, state.index - drag.span);
        let newStart = (drag.startEnd - drag.span) - dx * ptsPerPx;
        newStart = Math.max(minIdx, Math.min(maxStart, newStart));
        const newEnd = newStart + drag.span;
        state.view.span = drag.span;
        state.view.end = newEnd;
        state.view.mode = 'custom';
        updateTfButtons();
        drawChart();
        return;
      }
      if (!state._geom) return;
      const rect = ui.chart.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const g = state._geom;
      if (mx < 0 || mx > rect.width || my < 0 || my > rect.height
          || mx < g.padL - 6 || mx > g.padL + g.plotW + 6) {
        if (state.hover) { state.hover = null; drawChart(); }
        return;
      }
      state.hover = { x: mx, y: my };
      drawChart();
    });

    window.addEventListener('mouseup', () => {
      if (!drag) return;
      if (state.view.end !== null && state.view.end >= state.index - FOLLOW_THRESHOLD) {
        state.view.end = null;
      }
      drag = null;
      ui.chart.classList.remove('dragging');
    });

    ui.chart.addEventListener('mouseleave', () => {
      if (drag) return;
      if (!state.hover) return;
      state.hover = null;
      drawChart();
    });

    ui.chart.addEventListener('wheel', (e) => {
      if (!state.series || !state._geom) return;
      e.preventDefault();
      const rect = ui.chart.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.deltaY > 0 ? 1.25 : 1 / 1.25);
    }, { passive: false });

    document.addEventListener('keydown', (e) => {
      if (anyModalOpen()) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (ui.infoModal.classList.contains('show')) closeInfo();
          else if (ui.difficultyModal.classList.contains('show')) ui.difficultyModal.classList.remove('show');
          else closeConfirm();
        }
        return;
      }
      if (!ui.screenTrade.classList.contains('active')) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT') return;
      if (e.key === '1') stepTime('5m');
      else if (e.key === '2') stepTime('1h');
      else if (e.key === '3') stepTime('1d');
    });

    window.addEventListener('resize', () => drawChart());
  }

  async function init() {
    cacheUI();
    await loadAllProfiles();
    wire();
    renderStartScreen();
    showScreen('start');

    const savedWeather = localStorage.getItem(WEATHER_KEY);
    if (savedWeather) applyWeather(savedWeather);
    updateWeatherButton();

    // Хук для перерисовки графика при смене темы (OLED).
    window.__doncryptonRedraw = () => { if (state.series) drawChart(); };

  async function init() {
    cacheUI();
    await loadAllProfiles();
    wire();
    renderStartScreen();
    showScreen('start');

    const savedWeather = localStorage.getItem(WEATHER_KEY);
    if (savedWeather) applyWeather(savedWeather);
    updateWeatherButton();

    // Хук для перерисовки графика при смене темы (OLED).
    window.__doncryptonRedraw = () => { if (state.series) drawChart(); };

    // === НАЧАЛО ВСТАВКИ ДЛЯ PWA ===
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(err => {
          console.log('SW registration failed: ', err);
        });
      });
    }

    setInterval(realTimeTick, 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();