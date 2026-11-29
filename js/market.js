(function () {
  'use strict';

  const STEP_MS = 5 * 60 * 1000;
  const POINTS_PER_HOUR = 12;
  const POINTS_PER_DAY = 288;
  const PRE_START_LIMIT = Date.UTC(2021, 0, 1);

  const SCENARIOS = [
    { id: 'btc-2020', symbol: 'BTC', name: 'Bitcoin', year: 2020,
      startPrice: 10600, endPrice: 29000, days: 365, sigma: 0.0035,
      startDate: Date.UTC(2020, 9, 1) },
    { id: 'sol-2021', symbol: 'SOL', name: 'Solana', year: 2021,
      startPrice: 35, endPrice: 150, days: 365, sigma: 0.0055,
      startDate: Date.UTC(2021, 7, 1) },
    { id: 'eth-2022', symbol: 'ETH', name: 'Ethereum', year: 2022,
      startPrice: 3500, endPrice: 1900, days: 365, sigma: 0.0035,
      startDate: Date.UTC(2022, 3, 1) },
    { id: 'btc-2023', symbol: 'BTC', name: 'Bitcoin', year: 2023,
      startPrice: 27000, endPrice: 42000, days: 365, sigma: 0.0028,
      startDate: Date.UTC(2023, 9, 1) },
    { id: 'ton-2024', symbol: 'TON', name: 'Toncoin', year: 2024,
      startPrice: 2.5, endPrice: 7.0, days: 365, sigma: 0.0045,
      startDate: Date.UTC(2024, 2, 1) },
    { id: 'doge-2021', symbol: 'DOGE', name: 'Dogecoin', year: 2021,
      startPrice: 0.12, endPrice: 0.55, days: 365, sigma: 0.0075,
      startDate: Date.UTC(2021, 3, 15) },
    { id: 'btc-2018', symbol: 'BTC', name: 'Bitcoin', year: 2018,
      startPrice: 6400, endPrice: 3700, days: 365, sigma: 0.0035,
      startDate: Date.UTC(2018, 10, 1) },
  ];

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gaussian(rand) {
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function generateSeries(scenario, seed) {
    if (seed === undefined) seed = (Math.random() * 1e9) >>> 0;
    const rand = mulberry32(seed);
    const N = scenario.days * POINTS_PER_DAY;
    const logP0 = Math.log(scenario.startPrice);
    const logP1 = Math.log(scenario.endPrice);

    const preLimitMs = PRE_START_LIMIT;
    const PRE_POINTS = scenario.startDate > preLimitMs
      ? Math.floor((scenario.startDate - preLimitMs) / STEP_MS)
      : 0;

    const pre = new Float64Array(PRE_POINTS);
    let pv = scenario.startPrice;
    for (let i = PRE_POINTS - 1; i >= 0; i--) {
      pv = pv / Math.exp(scenario.sigma * gaussian(rand) * 0.8);
      pre[i] = pv;
    }

    const walk = new Float64Array(N + 1);
    for (let i = 1; i <= N; i++) walk[i] = walk[i - 1] + scenario.sigma * gaussian(rand);
    const endWalk = walk[N];
    for (let i = 0; i <= N; i++) walk[i] -= endWalk * (i / N);

    const total = PRE_POINTS + N + 1;
    const prices = new Float64Array(total);
    const times = new Float64Array(total);

    for (let i = 0; i < PRE_POINTS; i++) {
      prices[i] = pre[i];
      times[i] = scenario.startDate - (PRE_POINTS - i) * STEP_MS;
    }
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      prices[PRE_POINTS + i] = Math.exp(logP0 + (logP1 - logP0) * t + walk[i]);
      times[PRE_POINTS + i] = scenario.startDate + i * STEP_MS;
    }

    return { prices, times, scenario, startIndex: PRE_POINTS, seed };
  }

  function pickRandom() { return SCENARIOS[Math.floor(Math.random() * SCENARIOS.length)]; }
  function findById(id) { return SCENARIOS.find((s) => s.id === id) || null; }

  window.Market = {
    STEP_MS, POINTS_PER_HOUR, POINTS_PER_DAY, PRE_START_LIMIT,
    SCENARIOS, pickRandom, findById, generateSeries,
  };
})();