// Integrazione store Supabase e grafico, senza rete o browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function main() {
  let now = Date.parse('2026-12-10T18:00:10Z');
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const classes = () => ({ toggle() {}, add() {}, remove() {} });
  const element = () => ({
    textContent: '', innerHTML: '', hidden: false, classList: classes(), dataset: {},
    clientWidth: 600, clientHeight: 300, isConnected: true,
    setAttribute() {}, addEventListener() {}, removeEventListener() {}, querySelector() { return null; }
  });
  const bar = element(), legend = element(), chartEl = element(), msg = element(), summary = element();
  let onBarClick;
  bar.addEventListener = (name, fn) => { if (name === 'click') onBarClick = fn; };
  const chartRoot = element();
  chartRoot.querySelector = s => ({ '.ye-tv-bar': bar, '.ye-tv-legend': legend, '.ye-tv-chart': chartEl, '.ye-tv-msg': msg })[s];
  const ids = { chart: chartRoot, yeChartSummaryMain: summary, yeChartStatus: element(), yeSideLive: element() };
  const document = {
    hidden: false, documentElement: { classList: classes() },
    getElementById: id => ids[id] || null, querySelector: () => null,
    addEventListener() {}, removeEventListener() {}
  };
  const series = () => ({
    data: [],
    setData(data) { this.data = data.slice(); },
    update(row) {
      const last = this.data.at(-1);
      assert.ok(!last || row.time >= last.time, 'gli aggiornamenti del grafico devono essere ordinati');
      if (last && row.time === last.time) this.data[this.data.length - 1] = row;
      else this.data.push(row);
    },
    applyOptions() {}
  });
  const chart = {
    all: [], subscribeCrosshairMove() {}, removeSeries() {},
    addSeries() { const s = series(); this.all.push(s); return s; },
    priceScale() { return { applyOptions() {} }; },
    timeScale() { return { applyOptions() {}, scrollToRealTime() {} }; },
    applyOptions() {}, remove() {}
  };
  let handlers = {}, database = [], requests = [], refreshes = 0, pendingRead = null, poll;
  const sb = {
    from: () => ({ select: () => pendingRead || Promise.resolve({ data: database.map(r => ({ ...r })), error: null }) }),
    channel: () => ({
      on(_type, filter, fn) { handlers[filter.event] = fn; return this; },
      subscribe(fn) { fn('SUBSCRIBED'); return this; }
    }),
    removeChannel() {}
  };
  const context = {
    console, document, Date: Clock, Intl, Number, Math, Map, Set, JSON, Promise, AbortController,
    performance, setTimeout, clearTimeout,
    setInterval(fn, ms) { if (ms === 60000) poll = fn; return setInterval(fn, ms); }, clearInterval,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    LightweightCharts: {
      createChart: () => chart, CrosshairMode: { Normal: 0 }, LineStyle: { Dashed: 0 },
      PriceScaleMode: { Logarithmic: 1, Normal: 0 }, PriceLineSource: { LastBar: 0 }
    },
    addEventListener() {}, removeEventListener() {},
    fetch: (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      requests.push({ url, resolve, signal: options.signal });
    }),
    YE_HOOKS: { refreshHeader() { refreshes++; } }
  };
  context.window = context;
  vm.createContext(context);
  for (const file of ['ye-chart-math.js', 'ye-prices.js', 'ye-pro-chart.js']) {
    vm.runInContext(fs.readFileSync(require.resolve('../' + file), 'utf8'), context, { filename: file });
  }
  const P = context.YEPrices, C = context.YEChart;
  const row = (currency, rate, at = now) => ({ currency, eur_rate: rate, updated_at: new Date(at).toISOString() });
  const tick = r => { database = database.filter(x => x.currency !== r.currency).concat(r); handlers.UPDATE({ new: r }); };
  const wait = () => new Promise(resolve => setTimeout(resolve, 150));
  const answer = (request, data, ok = true) => request.resolve({ ok, status: ok ? 200 : 503, json: async () => data });
  database = [row('BTC', 100), row('ETH', 20)];
  P.init({ sb });
  await P.start();
  assert.equal(P.rate('BTC'), 100);
  assert.equal(P.state().live, true);
  assert.equal(typeof poll, 'function', 'ricarica di sicurezza ogni 60 secondi');
  assert.deepEqual(Object.keys(handlers).sort(), ['DELETE', 'INSERT', 'UPDATE']);

  const btc = { id: 'bitcoin', symbol: 'BTC', ohlc: 'XBTEUR', kraken: 'BTC/EUR' };
  const preload = C.preload(btc);
  assert.equal(requests.length, 1, 'lo storico parte prima del montaggio');
  C.show('chart', btc);
  assert.equal(requests.length, 1, 'il montaggio riusa la richiesta anticipata');
  tick(row('BTC', 105));
  const start = Math.floor(now / 3600000) * 3600;
  answer(requests.shift(), { error: [], result: { XXBTZEUR: [[start, 98, 102, 97, 100, 0, 3]], last: start } });
  await preload;
  await wait();
  let state = C._state();
  assert.equal(state.arr.at(-1).c, 105);
  assert.equal(state.arr.at(-1).h, 105);
  assert.match(summary.innerHTML, /105,00/);
  assert.ok(refreshes > 0);

  tick(row('BTC', 96, now + 1000));
  tick(row('ETH', 25, now + 1000));
  await wait();
  assert.equal(state.arr.at(-1).l, 96);
  assert.equal(state.arr.at(-1).c, 96, 'un altro asset non modifica il grafico');
  now += 3600000;
  tick(row('BTC', 110));
  now += 3600000;
  tick(row('BTC', 115));
  await wait();
  assert.equal(state.arr.at(-1).o, 115);
  assert.equal(state.arr.at(-2).c, 110);
  assert.equal(state.main.data.at(-1).close, 115);

  onBarClick({ target: { closest: () => ({ dataset: { act: 'int:5' } }) } });
  const fiveMinute = Math.floor(now / 300000) * 300;
  answer(requests.shift(), { error: [], result: { XXBTZEUR: [[fiveMinute, 112, 114, 111, 113, 0, 2]], last: fiveMinute } });
  await wait();
  state = C._state();
  assert.equal(state.step, 300);
  assert.equal(state.arr.at(-1).c, 115, 'prezzo corrente mantenuto dopo il cambio intervallo');
  now += 300000;
  tick(row('BTC', 118));
  await wait();
  assert.equal(state.arr.at(-1).t, fiveMinute + 300);

  const eth = { id: 'ethereum', symbol: 'ETH', ohlc: 'ETHEUR', kraken: 'ETH/EUR' };
  C.show('chart', eth);
  answer(requests.shift(), { error: [], result: { XETHZEUR: [[start, 18, 21, 17, 20, 0, 1]], last: start } });
  await wait();
  state = C._state();
  assert.equal(state.arr.at(-1).c, 25);
  tick(row('BTC', 120, now + 1000));
  assert.equal(state.arr.at(-1).c, 25);
  tick(row('ETH', 0, now + 1000));
  assert.equal(P.rate('ETH'), null);
  assert.equal(P.codes().includes('ETH'), false);
  await wait();
  assert.doesNotMatch(summary.innerHTML, /25,00/, 'prezzo mancante nel riepilogo è mostrato come trattino');
  assert.match(summary.innerHTML, /—/);

  now += 3600000;
  database = [row('BTC', 100, now - 3600000)];
  await P.load();
  assert.equal(P.state().live, false, 'un prezzo vecchio rimane in ritardo anche dopo il polling');
  assert.equal(P.rate('BTC'), 120, 'uno snapshot vecchio non sovrascrive Realtime');
  let finishRead;
  pendingRead = new Promise(resolve => { finishRead = resolve; });
  const load = P.load();
  tick(row('BTC', 130, now));
  finishRead({ data: [row('BTC', 125, now)], error: null });
  await load;
  pendingRead = null;
  assert.equal(P.rate('BTC'), 130, 'uno snapshot concorrente non sovrascrive Realtime');
  database = [];
  poll();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(P.rate('BTC'), null, 'una riga eliminata scompare al ricaricamento');

  tick(row('BTC', 140, now));
  C.show('chart', btc);
  answer(requests.shift(), {}, false);
  await new Promise(resolve => setImmediate(resolve));
  const fallback = requests.shift();
  assert.match(fallback.url, /coingecko/);
  const halfHour = Math.floor(now / 1800000) * 1800;
  answer(fallback, [[(halfHour + 1800) * 1000, 130, 135, 125, 132]]);
  await wait();
  state = C._state();
  assert.equal(state.fallback, true);
  assert.equal(state.arr.at(-1).c, 140, 'il prezzo live aggiorna anche lo storico alternativo');
  assert.equal(state.arr.at(-1).h, 140);
  now += 60000;
  tick(row('HBAR', 0.00000582));
  now += 60000;
  tick(row('HBAR', 0.00000584));
  assert.equal(P.history('HBAR').length, 2, 'le osservazioni server sono conservate per il grafico');
  C.show('chart', { id: 'hedera-hashgraph', symbol: 'HBAR', ohlc: null, color: '#222222' });
  await wait();
  state = C._state();
  assert.equal(state.serverHistory, true, 'asset senza coppia Kraken usa lo storico server');
  assert.equal(state.type, 'line', 'lo storico server usa il grafico a linea');
  assert.match(legend.innerHTML, /Storico in costruzione/);
  C.destroy();
  let finishOld;
  pendingRead = new Promise(resolve => { finishOld = resolve; });
  const oldLoad = P.load();
  P.stop();
  pendingRead = null;
  database = [row('ETH', 30)];
  await P.start();
  finishOld({ data: [row('BTC', 999)], error: null });
  await oldLoad;
  assert.equal(P.rate('BTC'), null, 'una vecchia sessione non contamina la successiva');
  assert.equal(P.rate('ETH'), 30);

  let socket;
  context.WebSocket = class {
    constructor() { socket = this; }
    send() {}
    close() {}
  };
  vm.runInContext(fs.readFileSync(require.resolve('../ye-live-prices.js'), 'utf8'), context, { filename: 'ye-live-prices.js' });
  const L = context.YELivePrices;
  L.init({ server: P, assets: [eth] });
  L.start();
  socket.onopen();
  C.show('chart', eth);
  const hour = Math.floor(now / 3600000) * 3600;
  answer(requests.shift(), { error: [], result: { XETHZEUR: [[hour, 28, 33, 27, 30, 0, 1]], last: hour } });
  const marketTick = rate => socket.onmessage({ data: JSON.stringify({ channel: 'ticker', data: [{ symbol: 'ETH/EUR', last: rate, change_pct: 2 }] }) });
  marketTick(40);
  await wait();
  now += 200; marketTick(55);
  now += 200; marketTick(25);
  now += 200; marketTick(45);
  now += 400;
  await new Promise(resolve => setTimeout(resolve, 1150));
  state = C._state();
  assert.equal(state.arr.at(-1).h, 55, 'il massimo intermedio arriva al grafico');
  assert.equal(state.arr.at(-1).l, 25, 'il minimo intermedio arriva al grafico');
  assert.equal(state.arr.at(-1).c, 45);
  assert.match(summary.innerHTML, /45,00/);
  assert.equal(P.rate('ETH'), 30, 'il prezzo server non è modificato dal ticker');
  now += 1000; marketTick(0.00000012);
  await wait();
  assert.equal(state.arr.at(-1).c, 0.00000012);
  assert.equal(state.prec, 8, 'la scala mantiene la precisione per prezzi piccoli');
  assert.match(summary.innerHTML, /0,00000012/);
  socket.onerror();
  await wait();
  assert.equal(state.arr.at(-1).c, 30, 'il grafico passa al prezzo server quando il socket cade');
  C.destroy();
  const firstPreload = C.preload(btc), firstRequest = requests.shift();
  const secondPreload = C.preload(eth), secondRequest = requests.shift();
  assert.equal(firstRequest.signal.aborted, true, 'un nuovo asset annulla la prelettura precedente');
  await firstPreload;
  assert.equal(requests.length, 0, 'la richiesta annullata non avvia il ripiego');
  C.clearPreload();
  assert.equal(secondRequest.signal.aborted, true, 'la chiusura annulla la prelettura non ancora montata');
  await secondPreload;
  L.stop();
  P.stop();
  console.log('Integrazione prezzi e grafico: OK');
}

main().catch(e => { console.error(e); process.exit(1); });
