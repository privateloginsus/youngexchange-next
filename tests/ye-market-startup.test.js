const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('app.js', 'utf8');
const enter = source.slice(source.indexOf('async function enter(s){'), source.indexOf('\nfunction exit()', source.indexOf('async function enter(s){')));
const preview = source.slice(source.indexOf('function yeStartupPreview(){'), source.indexOf('\n// Scheda nascosta:', source.indexOf('function yeStartupPreview(){')));
const route = source.slice(source.indexOf('function route(){'), source.indexOf("window.addEventListener('hashchange',route);", source.indexOf('function route(){')));
const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};

(async () => {
  const prices = deferred(), assetsJob = deferred(), chart = deferred();
  const privateJob = deferred(), admin = deferred(), kyc = deferred();
  const calls = [], elements = Object.fromEntries(['authScreen', 'appScreen', 'avatar', 'pageContent'].map(id => [id, { innerHTML: '', hidden: false }]));
  const context = {
    console, Promise, document: { getElementById: () => ({}) },
    $: id => elements[id], session: null, yeMfaGateOpen: false, yeAccountReady: false, yeEnterSeq: 0, isAdmin: false,
    assets: [{ id: 'bitcoin', symbol: 'BTC', ohlc: 'XBTEUR', kraken: 'BTC/EUR' }], mainAsset: 'bitcoin',
    esc: String, price: () => '€ 100,00',
    yeSyncQuotes() {}, yeMarketStatus() {}, yeUpdateFooterLive() {}, ycCloseDrawer() {},
    yeStartMarketStream() { calls.push('socket'); },
    yeApplyAssetList(list) { calls.push('apply:' + list.map(a => a.code).join(',')); },
    fetchQuotes() {}, loadPrivate() { calls.push('private'); return privateJob.promise; },
    checkAdmin() { calls.push('admin'); return admin.promise; },
    yeAdmDepRealtime() {}, route() { calls.push('route'); }, yeLoadBadgeData() {},
    YEPrices: { start() { calls.push('prices'); return prices.promise; } },
    YEOps: { listAssets() { calls.push('assets'); return assetsJob.promise; }, startClientRealtime() {} },
    YEChart: { preload() { calls.push('chart'); return chart.promise; } },
    YEKyc: { start() { calls.push('kyc'); return kyc.promise; } },
    YELivePrices: { rate: () => 100 }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(preview + '\n' + enter, context);
  const start = performance.now();
  const job = context.enter({ user: { id: 'user', email: 'u@example.test' } });
  assert.ok(performance.now() - start < 300, 'la prima anteprima non attende la rete');
  assert.match(elements.pageContent.innerHTML, /BTC/);
  assert.match(elements.pageContent.innerHTML, /100,00/);
  assert.deepEqual(calls, ['socket', 'assets', 'prices', 'private', 'admin', 'kyc']);
  assert.ok(!calls.includes('route'), 'le pagine dell’account attendono i controlli');
  const gate = { session: {}, yeAccountReady: false };
  vm.createContext(gate);
  vm.runInContext(route + '\nroute();', gate);
  privateJob.resolve(); admin.resolve(); kyc.resolve();
  await new Promise(r => setTimeout(r, 0));
  assert.ok(!calls.includes('route'), 'le pagine attendono l’elenco di ye_list_assets');
  assetsJob.resolve({ list: [{ code: 'BTC' }, { code: 'ETH' }], error: null });
  await job;
  assert.ok(calls.indexOf('apply:BTC,ETH') < calls.indexOf('route'), 'elenco asset applicato prima del rendering');
  assert.ok(calls.includes('chart'), 'grafico precaricato dopo l’elenco asset');
  assert.ok(calls.includes('route'), 'il rendering non attende prezzi né grafico');
  prices.resolve(); chart.resolve();
  console.log('Avvio parallelo e anteprima mercati: OK');
})().catch(err => { console.error(err); process.exitCode = 1; });
