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
  let handlers = {}, database = [], requests = [], refreshes = 0, pendingRead = null, poll, chartWatchdog, rpcRows = [], rpcError = null, rpcFailAt = null, rpcJob = null;
  const rpcCalls = [];
  const sb = {
    from: () => ({ select: () => pendingRead || Promise.resolve({ data: database.map(r => ({ ...r })), error: null }) }),
    rpc(name, args) {
      assert.equal(name, 'ye_price_candles');
      rpcCalls.push(args);
      return rpcJob || Promise.resolve({ data: rpcRows, error: rpcError || (args.p_minutes === rpcFailAt ? { message: 'RPC non disponibile' } : null) });
    },
    channel: () => ({
      on(_type, filter, fn) { handlers[filter.event] = fn; return this; },
      subscribe(fn) { fn('SUBSCRIBED'); return this; }
    }),
    removeChannel() {}
  };
  const context = {
    console, document, sb, Date: Clock, Intl, Number, Math, Map, Set, JSON, Promise, AbortController,
    performance, setTimeout, clearTimeout,
    setInterval(fn, ms) { if (ms === 60000) poll = fn; if(ms===1000)chartWatchdog=fn; return setInterval(fn, ms); }, clearInterval,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    LightweightCharts: {
      CandlestickSeries: 'candles', HistogramSeries: 'volume', LineSeries: 'line', AreaSeries: 'area',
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
  const answer = (request, data, ok = true, pad = true) => {
    if (ok && pad && data.result) {
      const key = Object.keys(data.result).find(k => k !== 'last'), rows = data.result[key];
      if (rows && rows.length) {
        const step = Number(new URL(request.url).searchParams.get('interval')) * 60, first = rows[0];
        data.result[key] = Array.from({ length: Math.max(0, 20 - rows.length) }, (_, i) =>
          [first[0] - (20 - rows.length - i) * step, first[1], first[2], first[3], first[4], first[5], first[6]]).concat(rows);
      }
    }
    request.resolve({ ok, status: ok ? 200 : 503, json: async () => data });
  };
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
  assert.equal(rpcCalls.length, 0, 'Kraken con almeno 20 candele non usa la RPC');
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
  rpcRows = [3, 2, 1].map(n => ({ t: new Date(now - n * 300000).toISOString(), o: 130, h: 135, l: 125, c: 132, n: 1 }));
  answer(requests.shift(), {}, false);
  await wait();
  state = C._state();
  assert.equal(state.fallback, true);
  assert.equal(state.source, 'rpc');
  assert.equal(rpcCalls.at(-1).p_limit, 300);
  assert.equal(state.arr.at(-1).c, 140, 'il prezzo live aggiorna anche lo storico server');
  assert.equal(state.arr.at(-1).h, 140);
  assert.match(summary.innerHTML, /Volume non disponibile/);
  now += 60000;
  tick(row('HBAR', 0.00000582));
  now += 60000;
  tick(row('HBAR', 0.00000584));
  assert.equal(P.history('HBAR').length, 2, 'le osservazioni server sono conservate per il grafico');
  rpcRows = [2, 1].map(n => ({ t: new Date(now - n * 60000).toISOString(), o: 0.00000582, h: 0.00000584, l: 0.00000582, c: 0.00000584, n: 1 }));
  C.show('chart', { id: 'hedera-hashgraph', symbol: 'HBAR', ohlc: null, color: '#222222' });
  await wait();
  state = C._state();
  assert.equal(state.source, 'rpc', 'asset senza coppia Kraken usa lo storico server');
  assert.equal(state.type, 'line', 'lo storico server usa il grafico a linea');
  assert.match(legend.innerHTML, /Storico in aggiornamento/);
  onBarClick({ target: { closest: () => ({ dataset: { act: 'type:area' } }) } });
  assert.equal(state.type, 'line', 'la linea rimane attiva finché lo storico è insufficiente');
  rpcRows = Array.from({ length: 50 }, (_, i) => ({ t: new Date(now - (50 - i) * 300000).toISOString(), o: 1, h: 2, l: 1, c: 2, n: 1 }));
  now += 61000;
  chartWatchdog();
  await wait();
  assert.equal(state.type, 'area', 'ritorna alla vista scelta quando arrivano almeno tre candele');
  onBarClick({ target: { closest: () => ({ dataset: { act: 'type:candles' } }) } });
  await wait();
  assert.match(summary.innerHTML, /Apertura/);
  assert.doesNotMatch(summary.innerHTML, /Osservazioni|Prezzo registrato/);

  const leo = { id: 'leo-token', symbol: 'LEO', ohlc: null };
  rpcRows = [];
  C.show('chart', leo);
  await wait();
  state = C._state();
  assert.equal(state.arr.length, 0, 'nessun dato e nessun tick non inventano prezzi');
  assert.equal(state.type, 'line');
  assert.match(legend.innerHTML, /Storico in aggiornamento/);
  assert.equal(msg.hidden, true, 'nessun messaggio di errore sovrapposto al grafico');
  assert.deepEqual(rpcCalls.slice(-2).map(c => [c.p_currency, c.p_minutes, c.p_limit]), [['LEO', 5, 300], ['LEO', 1, 300]]);
  tick(row('LEO', 2, now));
  await wait();
  assert.equal(state.main.data.at(-1).value, 2, 'anche senza storico è mostrato il prezzo reale disponibile');
  tick(row('LEO', 0, now + 1000));
  rpcRows = [2, 1].map(n => ({ t: new Date(now - n * 60000).toISOString(), o: 1, h: 2, l: 1, c: 2, n: 1 }));
  C.show('chart', leo);
  await wait();
  assert.equal(state.arr.length, 2);
  assert.equal(state.type, 'line');
  rpcFailAt = 1;
  C.show('chart', leo);
  await wait();
  assert.equal(state.arr.length, 2, 'le candele disponibili restano visibili se la richiesta a un minuto fallisce');
  assert.match(msg.textContent, /1 minuto non disponibile/);
  rpcFailAt = null;
  now += 6000;
  chartWatchdog();
  await wait();
  assert.equal(msg.hidden, true);
  rpcRows = Array.from({ length: 50 }, (_, i) => ({ t: new Date(now - (50 - i) * 1800000).toISOString(), o: 1, h: 2, l: 1, c: 2, n: 1 }));
  onBarClick({ target: { closest: () => ({ dataset: { act: 'int:30' } }) } });
  await wait();
  assert.equal(rpcCalls.at(-1).p_minutes, 30, 'il cambio intervallo ricarica la RPC');
  assert.equal(state.arr.length, 50);
  assert.equal(state.type, 'candles');
  assert.equal(state.step, 1800);
  assert.equal(state.fallback, true);

  rpcRows = Array.from({ length: 3 }, (_, i) => ({ t: new Date(now - (3 - i) * 1800000).toISOString(), o: 1, h: 2, l: 1, c: 2, n: 1 }));
  C.show('chart', btc);
  const shortHistory = Array.from({ length: 19 }, (_, i) => [Math.floor(now / 1000) - (19 - i) * 1800, 1, 2, 1, 2, 0, 1]);
  answer(requests.shift(), { result: { XXBTZEUR: shortHistory } }, true, false);
  await wait();
  assert.equal(state.source, 'rpc', 'meno di 20 candele Kraken attivano la RPC');
  assert.equal(rpcCalls.at(-1).p_currency, 'BTC');
  rpcError = { message: 'Servizio non disponibile' };
  C.show('chart', btc);
  answer(requests.shift(), { result: { XXBTZEUR: shortHistory } }, true, false);
  await wait();
  assert.equal(state.source, 'kraken', 'le candele Kraken disponibili rimangono visibili se la RPC fallisce');
  assert.match(msg.textContent, /Storico server non disponibile/);
  C.show('chart', leo);
  await wait();
  assert.match(msg.textContent, /temporaneamente non disponibile/);
  rpcError = null;
  now += 6000;
  chartWatchdog();
  await wait();
  assert.equal(state.source, 'rpc', 'la RPC viene ritentata dopo un errore');
  assert.equal(msg.hidden, true);

  let finishOldRpc;
  rpcJob = new Promise(resolve => { finishOldRpc = resolve; });
  C.show('chart', leo);
  rpcJob = null;
  onBarClick({ target: { closest: () => ({ dataset: { act: 'int:5' } }) } });
  await wait();
  finishOldRpc({ data: [], error: null });
  await wait();
  assert.equal(state.interval, 5, 'una risposta precedente non sovrascrive il nuovo intervallo');
  assert.equal(state.step, 300);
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
