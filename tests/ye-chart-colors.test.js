// Verifica colori, prezzi e tick del grafico senza rete.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function main() {
  const now = Date.parse('2026-12-11T12:00:10Z');
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const element = () => ({
    textContent: '', innerHTML: '', hidden: false, isConnected: true,
    clientWidth: 600, clientHeight: 300, classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {}, addEventListener() {}, removeEventListener() {}, querySelector() { return null; }
  });
  const bar = element(), legend = element(), chartEl = element(), msg = element(), root = element();
  let click, tick, respond, header;
  bar.addEventListener = (name, fn) => { if (name === 'click') click = fn; };
  root.querySelector = s => ({ '.ye-tv-bar': bar, '.ye-tv-legend': legend, '.ye-tv-chart': chartEl, '.ye-tv-msg': msg })[s];
  const summary = element();
  const document = {
    documentElement: { classList: { remove() {} } },
    getElementById: id => ({ yeTvMain: root, yeChartSummaryMain: summary })[id] || null,
    querySelector: () => null, addEventListener() {}, removeEventListener() {}
  };
  let logicalRange = null;
  const chart = {
    subscribeCrosshairMove() {}, removeSeries() {}, remove() {}, applyOptions() {},
    priceScale() { return { applyOptions() {} }; },
    timeScale() { return { width: () => 536, applyOptions() {}, scrollToRealTime() {}, fitContent() {}, setVisibleLogicalRange() {}, getVisibleLogicalRange: () => logicalRange }; },
    addSeries(type, options) {
      return {
        type, options, data: [],
        setData(rows) { this.data = rows.slice(); },
        update(row) {
          if (this.data.length && this.data.at(-1).time === row.time) this.data[this.data.length - 1] = row;
          else this.data.push(row);
        },
        applyOptions(options) { Object.assign(this.options, options); }
      };
    }
  };
  const store = {
    rate: () => 10, at: () => now, state: () => ({ live: true }),
    onChange(fn) { tick = fn; return () => {}; }
  };
  const storage = new Map();
  const ctx = {
    console, document, Date: Clock, Intl, Number, Math, Map, Set, JSON, Promise, AbortController,
    performance, setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    ResizeObserver: class { observe() {} disconnect() {} },
    LightweightCharts: {
      CandlestickSeries: 'candles', HistogramSeries: 'volume', LineSeries: 'line', AreaSeries: 'area',
      createChart: () => chart, CrosshairMode: { Normal: 0 }, LineStyle: { Dashed: 0 }, PriceLineSource: { LastBar: 0 },
      PriceScaleMode: { Logarithmic: 1, Normal: 0 }
    },
    YELivePrices: store, YEPrices: { rate: () => 10, at: () => now, state: () => ({ live: true }), onChange: () => () => {} }, addEventListener() {}, removeEventListener() {},
    fetch: () => new Promise(resolve => { respond = resolve; }),
    YE_HOOKS: { refreshHeader() { header = ctx.YEChart.headerPrice('bitcoin'); } }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const file of ['ye-chart-math.js', 'ye-pro-chart.js'])
    vm.runInContext(fs.readFileSync(require.resolve('../' + file), 'utf8'), ctx, { filename: file });
  const C = ctx.YEChart;
  const start = Math.floor(now / 3600000) * 3600;
  C.show('yeTvMain', { id: 'bitcoin', symbol: 'BTC', ohlc: 'XBTEUR', color: '#ff0000' });
  await new Promise(resolve => setTimeout(resolve, 0));
  const earlier = Array.from({ length: 147 }, (_, i) => [start - (149 - i) * 3600, 10, 10, 10, 10, 0, 1]);
  respond({ ok: true, json: async () => ({ error: [], result: { XXBTZEUR: [...earlier,
    [start - 7200, 10, 13, 9, 12, 0, 3],
    [start - 3600, 12, 13, 8, 9, 0, 4],
    [start, 10, 11, 9, 10, 0, 5]
  ] } }) });
  const wait = () => new Promise(resolve => setTimeout(resolve, 160));
  await wait();
  let state = C._state();
  const colors = rows => Array.from(rows, r => r.color);
  assert.deepEqual(colors(state.main.data).slice(-3), ['#2ee59d', '#ff5d6c', '#2ee59d']);
  for (const row of state.main.data) {
    assert.equal(row.borderColor, row.color);
    assert.equal(row.wickColor, row.color);
  }
  assert.equal(state.main.options.upColor, '#2ee59d');
  assert.equal(state.main.options.downColor, '#ff5d6c');
  assert.equal(state.main.options.priceLineSource, 0, 'la linea usa l’ultima candela, anche scorrendo il grafico');
  assert.deepEqual(colors(state.vol.data).slice(-3), ['rgba(46,229,157,.36)', 'rgba(255,93,108,.36)', 'rgba(46,229,157,.36)']);
  assert.equal(state.main.data.at(-1).time, start, 'timestamp in secondi');
  assert.equal(header, state.main.data.at(-1).close, 'prezzo in testata uguale alla serie');

  assert.equal(state.source, 'kraken', 'storia Kraken lunga e prezzo allineato al server: Kraken');
  tick([{ code: 'BTC', rate: 9.5, at: now + 1000, source: 'kraken' }]);
  await wait();
  assert.equal(state.main.data.at(-1).open, 10, 'il tick conserva l’apertura storica');
  assert.equal(state.main.data.at(-1).close, 9.5);
  assert.equal(state.main.data.at(-1).color, '#ff5d6c');
  assert.equal(header, state.main.data.at(-1).close);
  assert.equal(state.vol.data.at(-1).color, 'rgba(255,93,108,.36)');

  click({ target: { closest: () => ({ dataset: { act: 'type:ha' } }) } });
  await wait();
  state = C._state();
  const ha = ctx.YE_CHART_MATH.heikinAshi(state.arr);
  assert.deepEqual(colors(state.main.data), Array.from(ha, r => r.c >= r.o ? '#2ee59d' : '#ff5d6c'));
  assert.deepEqual(colors(state.vol.data), Array.from(ha, r => r.c >= r.o ? 'rgba(46,229,157,.36)' : 'rgba(255,93,108,.36)'));
  assert.notEqual(state.main.data.at(-1).close, state.arr.at(-1).c, 'la chiusura Heikin Ashi è distinta dal prezzo sottostante');
  assert.equal(header, state.main.data.at(-1).close, 'Heikin Ashi usa la chiusura visualizzata');
  assert.match(summary.innerHTML, /Chiusura/);

  ctx.sb = { rpc: (_name, args) => Promise.resolve({ data: Array.from({ length: 60 }, (_, i) => {
    const time = Math.floor(now / (args.p_minutes * 60000)) * args.p_minutes * 60000 - (59 - i) * args.p_minutes * 60000;
    const value = 10 + i * 0.00001;
    return { t: new Date(time).toISOString(), o: value, h: value, l: value, c: value, n: 1 };
  }), error: null }) };
  const stable = { id: 'usd-coin', symbol: 'USDC', stable: true, ohlc: null };
  C.show('yeTvMain', stable);
  await wait();
  state = C._state();
  assert.equal(state.type, 'line', 'stablecoin inizialmente a linea');
  assert.deepEqual([state.ind.ma, state.ind.ema], [false, false], 'medie inizialmente nascoste');
  const close = state.arr.at(-1).c, provider = state.main.options.autoscaleInfoProvider;
  const base = { priceRange: { minValue: close - .0001, maxValue: close + .0001 } };
  const scale = provider(() => base);
  assert.ok(scale.priceRange.minValue <= close * .997 && scale.priceRange.maxValue >= close * 1.003, 'scala almeno ±0,3%');
  const wide = provider(() => ({ priceRange: { minValue: close * .95, maxValue: close * 1.05 } }));
  assert.deepEqual([wide.priceRange.minValue, wide.priceRange.maxValue], [close * .95, close * 1.05], 'variazioni reali non tagliate');
  assert.match(state.main.options.priceFormat.formatter(1.0001), /0001/, 'precisione asse per stablecoin');
  logicalRange = { from: 0, to: 10 };
  const historical = state.arr[10].c, historicScale = provider(() => ({ priceRange: { minValue: historical, maxValue: historical } }));
  assert.ok(historicScale.priceRange.minValue <= historical * .997 && historicScale.priceRange.maxValue >= historical * 1.003, 'scala centrata sul prezzo visibile');
  logicalRange = null;
  click({ target: { closest: () => ({ dataset: { act: 'type:candles' } }) } });
  click({ target: { closest: () => ({ dataset: { act: 'ind:ma' } }) } });
  await wait();
  assert.equal(state.type, 'candles', 'candele selezionabili');
  assert.equal(state.ind.ma, true, 'media attivabile');
  assert.equal(state.main.data.at(-1).close, close, 'nessuna variazione inventata');
  click({ target: { closest: () => ({ dataset: { act: 'int:30' } }) } });
  await wait();
  assert.equal(state.type, 'candles', 'preferenza esplicita conservata al cambio intervallo');
  assert.equal(state.ind.ma, true);
  for (const symbol of ['DAI', 'USDT', 'USDC', 'USDE', 'RLUSD']) {
    C.show('yeTvMain', { id: symbol.toLowerCase(), symbol, stable: true, ohlc: null });
    await wait();
    assert.equal(state.type, 'line', symbol + ': vista iniziale');
    assert.deepEqual([state.ind.ma, state.ind.ema], [false, false], symbol + ': medie nascoste');
    assert.ok(state.main.options.autoscaleInfoProvider, symbol + ': scala stablecoin');
  }
  ctx.fetch = async () => ({ ok: true, json: async () => ({ error: [], result: { X: [] } }) });
  C.show('yeTvMain', { id: 'bitcoin', symbol: 'BTC', ohlc: 'XBTEUR', color: '#ff0000' });
  await wait();
  assert.equal(state.type, 'ha', 'preferenza degli asset non stabili preservata');
  assert.equal(state.ind.ma, true);
  C.destroy();
  console.log('Colori e prezzi del grafico: OK');
}

main().catch(e => { console.error(e); process.exit(1); });
