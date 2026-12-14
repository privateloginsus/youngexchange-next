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
  let visibleRange = null, fitCount = 0, scaleOptions = null, plotWidth = 536, resizeChart;
  const chart = {
    all: [], subscribeCrosshairMove() {}, removeSeries() {},
    addSeries() { const s = series(); this.all.push(s); return s; },
    priceScale() { return { applyOptions() {} }; },
    timeScale() { return { width: () => plotWidth, applyOptions(options) { scaleOptions = options; }, scrollToRealTime() {}, fitContent() { fitCount++; }, setVisibleLogicalRange(range) { visibleRange = range; } }; },
    applyOptions() {}, remove() {}
  };
  let handlers = {}, database = [], requests = [], refreshes = 0, pendingRead = null, poll, chartWatchdog, rpcRows = [], rpcError = null, rpcFailAt = null, rpcJob = null;
  const rpcCalls = [];
  let krakenAuto = true;
  const sb = {
    from: () => ({ select: () => pendingRead || Promise.resolve({ data: database.map(r => ({ ...r })), error: null }) }),
    rpc(name, args) {
      assert.equal(name, 'ye_price_candles');
      rpcCalls.push(args);
      const data = typeof rpcRows === 'function' ? rpcRows(args) : rpcRows;
      return rpcJob || Promise.resolve({ data, error: rpcError || (args.p_minutes === rpcFailAt ? { message: 'RPC non disponibile' } : null) });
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
    ResizeObserver: class { constructor(cb) { resizeChart = cb; } observe() {} disconnect() {} },
    LightweightCharts: {
      CandlestickSeries: 'candles', HistogramSeries: 'volume', LineSeries: 'line', AreaSeries: 'area',
      createChart: () => chart, CrosshairMode: { Normal: 0 }, LineStyle: { Dashed: 0 },
      PriceScaleMode: { Logarithmic: 1, Normal: 0 }, PriceLineSource: { LastBar: 0 }
    },
    addEventListener() {}, removeEventListener() {},
    fetch: (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      if (krakenAuto) { resolve({ ok: true, status: 200, json: async () => ({ error: [], result: { X: [] } }) }); return; }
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
  const flushJobs = () => new Promise(resolve => setTimeout(resolve, 0));
  // Candele server allineate all'intervallo richiesto, prezzo stabile.
  const candles = (minutes, count, price, extra = {}) => {
    const ms = minutes * 60000, last = Math.floor(now / ms) * ms;
    return Array.from({ length: count }, (_, i) => ({ t: new Date(last - (count - 1 - i) * ms).toISOString(), o: price, h: price * 1.004, l: price * 0.996, c: price, n: 5, ...extra }));
  };
  const answer = (request, data, ok = true, pad = 60) => {
    if (ok && pad && data.result) {
      const key = Object.keys(data.result).find(k => k !== 'last'), rows = data.result[key];
      if (rows && rows.length) {
        const step = Number(new URL(request.url).searchParams.get('interval')) * 60, first = rows[0];
        data.result[key] = Array.from({ length: Math.max(0, pad - rows.length) }, (_, i) =>
          [first[0] - (pad - rows.length - i) * step, first[4], first[4], first[4], first[4], first[5], first[6], 1]).concat(rows);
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
  tick(row('OLD', 1, now - 3600000));
  assert.equal(P.state().live, false, 'un asset vecchio resta individuabile');
  assert.equal(P.marketState().live, true, 'un asset vecchio non ferma il feed globale fresco');
  now += 5 * 60000;
  assert.equal(P.marketState().live, false, 'feed globale scaduto dopo cinque minuti');
  tick(row('BTC', 100, now));
  assert.equal(P.marketState().live, true, 'la freschezza torna automaticamente al nuovo aggiornamento');

  const btc = { id: 'bitcoin', symbol: 'BTC', ohlc: 'XBTEUR', kraken: 'BTC/EUR' };
  // (a) Storico server con almeno 40 candele: fonte unica, niente Kraken.
  rpcRows = args => args.p_currency === 'BTC' ? candles(args.p_minutes, 50, 100).concat({
    t: new Date(Math.floor(now / (args.p_minutes * 60000)) * args.p_minutes * 60000 + args.p_minutes * 120000).toISOString(),
    o: 1000, h: 1000, l: 1000, c: 1000, n: 1
  }) : [];
  const preload = C.preload(btc);
  C.show('chart', btc);
  tick(row('BTC', 105));
  await preload;
  await wait();
  let state = C._state();
  assert.equal(rpcCalls.length, 1, 'il montaggio riusa la richiesta anticipata');
  assert.equal(state.stats.tried[0].reason, 'short', 'Kraken caricato in parallelo ma senza 150 candele: storico server');
  assert.equal(state.source, 'rpc');
  assert.equal(state.arr.at(-1).c, 105);
  assert.equal(state.arr.at(-1).h, 105);
  assert.ok(state.arr.every(r => r.t <= Math.floor(now / 3600000) * 3600), 'nessuna candela futura');
  assert.match(summary.innerHTML, /105,00/);
  assert.match(summary.innerHTML, /Volume<\/span><strong>—/, 'volume non disponibile mostrato come trattino');
  assert.ok(refreshes > 0);
  const beforeReload = fitCount;
  now += 61000;
  chartWatchdog();
  await wait();
  assert.ok(fitCount > beforeReload, 'ogni ricarica dei dati riadatta il grafico');

  tick(row('BTC', 96, now + 1000));
  tick(row('ETH', 25, now + 1000));
  await wait();
  assert.equal(state.arr.at(-1).l, 96);
  assert.equal(state.arr.at(-1).c, 96, 'un altro asset non modifica il grafico');
  now += 3600000;
  tick(row('BTC', 100));
  now += 3600000;
  tick(row('BTC', 104));
  await wait();
  assert.equal(state.arr.at(-1).o, 104, 'la nuova candela apre al primo prezzo osservato');
  assert.equal(state.arr.at(-2).o, 100);
  assert.equal(state.arr.at(-2).c, 100);
  assert.equal(state.main.data.at(-1).close, 104);
  assert.deepEqual(Array.from(context.YE_CHART_MATH.verifySeries(state.arr, 3600)), [], 'serie continua dopo i tick');

  onBarClick({ target: { closest: () => ({ dataset: { act: 'int:5' } }) } });
  await wait();
  state = C._state();
  assert.equal(state.step, 300);
  assert.equal(rpcCalls.at(-1).p_minutes, 5);
  assert.equal(state.arr.at(-1).c, 104, 'prezzo corrente mantenuto dopo il cambio intervallo');
  now += 300000;
  tick(row('BTC', 106));
  await wait();
  assert.equal(state.arr.at(-1).t, Math.floor(now / 300000) * 300);

  // Salto oltre il 10%: il tick non è disegnato e le candele vengono ricaricate.
  const before = rpcCalls.length;
  tick(row('BTC', 130, now + 1000));
  await wait();
  assert.notEqual(state.arr.at(-1).c, 130, 'il salto non diventa una candela enorme');
  assert.ok(state.arr.every(r => r.h < 120), 'nessuna candela disegnata verso il prezzo anomalo');
  assert.ok(rpcCalls.length > before, 'il salto ricarica le candele dal server');

  // (b) Kraken con almeno 150 candele e chiusura entro l'1% dal prezzo server: fonte unica Kraken.
  const eth = { id: 'ethereum', symbol: 'ETH', ohlc: 'ETHEUR', kraken: 'ETH/EUR' };
  const start = Math.floor(now / 3600000) * 3600;
  onBarClick({ target: { closest: () => ({ dataset: { act: 'int:60' } }) } });
  await wait();
  krakenAuto = false;
  C.show('chart', eth);
  await flushJobs();
  answer(requests.shift(), { error: [], result: { XETHZEUR: [[start, 25.1, 25.2, 25, 25.1, 0, 1, 4], [start + 7200, 500, 500, 500, 500, 0, 1, 4]], last: start } }, true, 201);
  await wait();
  state = C._state();
  assert.equal(state.source, 'kraken');
  assert.equal(state.arr.at(-1).c, 25.1);
  assert.ok(visibleRange.from > 110 && visibleRange.from < 120 && visibleRange.to > 199, 'finestra adattata alla larghezza senza eliminare lo storico');
  assert.equal(scaleOptions.minBarSpacing, 6);
  assert.equal(state.arr.length, 200);
  const beforeResize = fitCount;
  plotWidth = 256;
  resizeChart([{ contentRect: { width: 320, height: 300 } }]);
  await wait();
  assert.ok(fitCount > beforeResize && visibleRange.from > 150, 'resize ricalcola la finestra');
  const times = new Set(state.arr.map(r => r.t));
  assert.ok(state.ma.data.every(r => times.has(r.time)) && state.ema.data.every(r => times.has(r.time)), 'medie senza punti esterni alle candele');
  plotWidth = 536;
  assert.doesNotMatch(summary.innerHTML, /Volume<\/span><strong>—/, 'Kraken fornisce il volume');
  tick(row('ETH', 25.5, now + 1000));
  await wait();
  assert.equal(state.arr.at(-1).c, 25.1, 'le candele Kraken non usano il prezzo server');
  tick(row('BTC', 120, now + 1000));
  assert.equal(state.arr.at(-1).c, 25.1);
  C.show('chart', eth);
  await flushJobs();
  answer(requests.shift(), { error: [], result: { XETHZEUR: [[start, 26, 26.1, 25.9, 26, 0, 1, 4]], last: start } }, true, 150);
  await wait();
  assert.equal(state.source, 'line', 'chiusura Kraken oltre l’1% dal prezzo server: niente Kraken');
  assert.equal(state.stats.tried[0].reason, 'drift');
  tick(row('ETH', 0, now + 1000));
  assert.equal(P.rate('ETH'), null);
  assert.equal(P.codes().includes('ETH'), false);
  await wait();
  assert.match(summary.innerHTML, /—/, 'prezzo mancante nel riepilogo è mostrato come trattino');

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

  // (c) Né server né Kraken sufficienti: Linea con i punti a 1 minuto.
  tick(row('BTC', 140, now));
  rpcRows = args => args.p_minutes === 1 ? candles(1, 30, 132) : candles(args.p_minutes, 3, 132);
  krakenAuto = false;
  C.show('chart', btc);
  await flushJobs();
  answer(requests.shift(), {}, false);
  krakenAuto = true;
  await wait();
  state = C._state();
  assert.equal(state.source, 'line');
  assert.equal(state.type, 'line');
  assert.equal(state.fallback, true);
  assert.deepEqual([rpcCalls.at(-1).p_minutes, rpcCalls.at(-1).p_limit], [1, 500]);
  assert.equal(state.arr.at(-1).c, 140, 'il prezzo server aggiorna la Linea');
  assert.match(summary.innerHTML, /Volume<\/span><strong>—/);

  now += 60000;
  tick(row('HBAR', 0.00000582));
  now += 60000;
  tick(row('HBAR', 0.00000584));
  assert.equal(P.history('HBAR').length, 2, 'le osservazioni server sono conservate per il grafico');
  rpcRows = [2, 1].map(n => ({ t: new Date(Math.floor(now / 60000) * 60000 - n * 60000).toISOString(), o: 0.00000582, h: 0.00000584, l: 0.00000582, c: 0.00000584, n: 1 }));
  C.show('chart', { id: 'hedera-hashgraph', symbol: 'HBAR', ohlc: null, color: '#222222' });
  await wait();
  state = C._state();
  assert.equal(state.source, 'line', 'asset senza coppia Kraken e storico breve usa la Linea');
  assert.equal(state.type, 'line');
  assert.equal(state.prec, 8, 'la scala mantiene la precisione per prezzi piccoli');
  assert.match(legend.innerHTML, /Storico in aggiornamento/);
  onBarClick({ target: { closest: () => ({ dataset: { act: 'type:area' } }) } });
  assert.equal(state.type, 'line', 'la linea rimane attiva finché lo storico è insufficiente');
  rpcRows = args => candles(args.p_minutes, 50, 0.0000058);
  now += 61000;
  chartWatchdog();
  await wait();
  assert.equal(state.source, 'rpc');
  assert.equal(state.type, 'area', 'ritorna alla vista scelta quando lo storico server è sufficiente');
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
  assert.deepEqual(rpcCalls.slice(-2).map(c => [c.p_currency, c.p_minutes, c.p_limit]), [['LEO', 60, 300], ['LEO', 1, 500]]);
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
  assert.match(msg.textContent, /temporaneamente non disponibile/, 'errore della Linea a 1 minuto segnalato');
  rpcFailAt = null;
  now += 6000;
  chartWatchdog();
  await wait();
  assert.equal(msg.hidden, true);
  assert.equal(state.arr.length, 2);
  rpcRows = args => candles(args.p_minutes, 50, 2);
  onBarClick({ target: { closest: () => ({ dataset: { act: 'int:30' } }) } });
  await wait();
  assert.equal(rpcCalls.at(-1).p_minutes, 30, 'il cambio intervallo ricarica la RPC');
  assert.ok(state.arr.length >= 50);
  assert.equal(state.type, 'candles');
  assert.equal(state.step, 1800);
  assert.equal(state.fallback, true, 'storico server senza volumi');

  // Kraken con meno di 150 candele e server in errore: nessuna candela mescolata, errore e nuovo tentativo.
  rpcError = { message: 'Servizio non disponibile' };
  krakenAuto = false;
  C.show('chart', btc);
  await flushJobs();
  const shortHistory = Array.from({ length: 19 }, (_, i) => [Math.floor(now / 1800000) * 1800 - (18 - i) * 1800, 2, 2, 2, 2, 0, 1, 3]);
  answer(requests.shift(), { result: { XXBTZEUR: shortHistory } }, true, false);
  await wait();
  assert.match(msg.textContent, /temporaneamente non disponibile/);
  rpcError = null;
  now += 6000;
  krakenAuto = true;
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
  requests.length = 0;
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
  rpcRows = [];
  krakenAuto = false;
  C.show('chart', eth);
  await flushJobs();
  const hour = Math.floor(now / 3600000) * 3600;
  answer(requests.shift(), { error: [], result: { XETHZEUR: [[hour, 30, 30.2, 29.8, 30, 0, 1, 4]], last: hour } }, true, 150);
  const marketTick = rate => socket.onmessage({ data: JSON.stringify({ channel: 'ticker', data: [{ symbol: 'ETH/EUR', last: rate, change_pct: 2 }] }) });
  marketTick(31);
  await wait();
  now += 200; marketTick(32.5);
  now += 200; marketTick(29.5);
  now += 200; marketTick(31.5);
  now += 400;
  await new Promise(resolve => setTimeout(resolve, 1150));
  state = C._state();
  assert.equal(state.source, 'kraken');
  assert.equal(state.arr.at(-1).h, 32.5, 'il massimo intermedio arriva al grafico');
  assert.equal(state.arr.at(-1).l, 29.5, 'il minimo intermedio arriva al grafico');
  assert.equal(state.arr.at(-1).c, 31.5);
  assert.match(summary.innerHTML, /31,50/);
  assert.equal(P.rate('ETH'), 30, 'il prezzo server non è modificato dal ticker');
  now += 1000; marketTick(0.00000012);
  await wait();
  assert.equal(state.arr.at(-1).c, 31.5, 'un tick anomalo non viene disegnato');
  assert.equal(requests.length, 1, 'il tick anomalo ricarica le candele Kraken');
  socket.onerror();
  await wait();
  assert.equal(state.arr.at(-1).c, 31.5, 'senza ticker Kraken il grafico non passa a un’altra fonte');
  C.destroy();
  requests.length = 0;
  const firstPreload = C.preload(btc);
  await flushJobs();
  const firstRequest = requests.shift();
  const secondPreload = C.preload(eth);
  await flushJobs();
  const secondRequest = requests.shift();
  assert.equal(firstRequest.signal.aborted, true, 'un nuovo asset annulla la prelettura precedente');
  const linesBefore = rpcCalls.filter(c => c.p_minutes === 1).length;
  await firstPreload;
  assert.equal(rpcCalls.filter(c => c.p_minutes === 1).length, linesBefore, 'la richiesta annullata non avvia il ripiego');
  C.clearPreload();
  assert.equal(secondRequest.signal.aborted, true, 'la chiusura annulla la prelettura non ancora montata');
  await secondPreload;
  L.stop();
  P.stop();
  console.log('Integrazione prezzi e grafico: OK');
}

main().catch(e => { console.error(e); process.exit(1); });
