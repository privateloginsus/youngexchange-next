const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const priceCode = fs.readFileSync('ye-prices.js', 'utf8');
const liveCode = fs.readFileSync('ye-live-prices.js', 'utf8');
const key = 'ye-market-prices-v1';
const now = Date.now();
const iso = n => new Date(n).toISOString();
const saved = [
  { currency: 'BTC', eur_rate: 100, updated_at: iso(now - 360000) },
  { currency: 'OLD', eur_rate: 5, updated_at: iso(now - 360000) }
];

function create(storage) {
  let resolveSnapshot;
  const snapshot = new Promise(resolve => { resolveSnapshot = resolve; });
  const handlers = {}, warnings = [];
  const channel = {
    on(_kind, filter, fn) { handlers[filter.event] = fn; return this; },
    subscribe() { return this; }
  };
  const sb = {
    channel: () => channel, removeChannel() {},
    from: () => ({ select: () => snapshot })
  };
  const context = {
    console: { warn: (...args) => warnings.push(args) },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    localStorage: storage, addEventListener() {}, removeEventListener() {},
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(priceCode, context);
  vm.runInContext(liveCode, context);
  context.YEPrices.init({ sb });
  const start = performance.now();
  context.YELivePrices.init({ server: context.YEPrices, assets: [] });
  assert.ok(performance.now() - start < 300, 'la lettura della cache è immediata');
  return { P: context.YEPrices, L: context.YELivePrices, handlers, resolveSnapshot, warnings };
}

(async () => {
  let serialized = JSON.stringify(saved);
  const storage = { getItem: name => name === key ? serialized : null, setItem: (name, value) => { if (name === key) serialized = value; } };
  const { P, L, handlers, resolveSnapshot } = create(storage);
  assert.equal(L.rate('BTC'), 100);
  assert.equal(P.rate('BTC'), null, 'la cache non entra nello store autorevole');
  assert.equal(L.state().text, 'Dati di mercato in aggiornamento');
  const events = [];
  L.onChange(changes => events.push(changes));
  const loading = P.start();
  handlers.UPDATE({ new: { currency: 'BTC', eur_rate: 110, updated_at: iso(now) } });
  assert.equal(L.rate('BTC'), 110);
  assert.equal(L.rate('OLD'), 5, 'Realtime non elimina la cache prima dello snapshot');
  resolveSnapshot({ data: [
    { currency: 'BTC', eur_rate: 105, updated_at: iso(now - 1000) },
    { currency: 'ETH', eur_rate: 20, updated_at: iso(now) }
  ] });
  await loading;
  assert.equal(P.rate('BTC'), 110, 'Realtime prevale su uno snapshot precedente');
  assert.equal(L.rate('OLD'), null, 'lo snapshot completo elimina le righe non più presenti');
  assert.ok(events.some(changes => changes.some(c => c.code === 'OLD' && c.rate === null)));
  assert.deepEqual(JSON.parse(serialized).map(r => r.currency).sort(), ['BTC', 'ETH']);
  assert.equal(L.state().text, 'Dati di mercato in tempo reale');
  P.stop();

  const fresh = create({ getItem: () => JSON.stringify([{ currency: 'BTC', eur_rate: 42, updated_at: iso(now) }]), setItem() {} });
  assert.equal(fresh.L.state().text, 'Dati di mercato in tempo reale');
  const future = create({ getItem: () => JSON.stringify([{ currency: 'BTC', eur_rate: 42, updated_at: iso(now + 600000) }]), setItem() {} });
  assert.equal(future.L.state().text, 'Dati di mercato in aggiornamento');
  const corrupt = create({ getItem: () => '{', setItem() {} });
  assert.equal(corrupt.L.rate('BTC'), null);
  assert.ok(corrupt.warnings.length);
  const denied = create({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } });
  assert.equal(denied.L.rate('BTC'), null);
  const job = denied.P.start();
  denied.resolveSnapshot({ data: [{ currency: 'BTC', eur_rate: 12, updated_at: iso(now) }] });
  await job;
  assert.equal(denied.L.rate('BTC'), 12, 'il blocco della memoria locale non blocca il feed');
  denied.P.stop();
  console.log('Cache e separazione prezzi server: OK');
})().catch(err => { console.error(err); process.exitCode = 1; });
