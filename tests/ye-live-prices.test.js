// Feed Kraken e fallback sullo store server, con orologio e socket controllati.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let now = 1000000, nextTimer = 1;
const timers = new Map(), sockets = [], updates = [], warnings = [];
function setTimer(fn, delay, repeat = false) {
  const id = nextTimer++;
  timers.set(id, { fn, at: now + delay, delay, repeat });
  return id;
}
function advance(ms) {
  const end = now + ms;
  for (;;) {
    const entry = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!entry) break;
    const [id, timer] = entry;
    now = timer.at;
    if (timer.repeat) timer.at += timer.delay; else timers.delete(id);
    timer.fn();
  }
  now = end;
}
class FakeSocket {
  constructor(url) { this.url = url; sockets.push(this); }
  send(data) { this.request = JSON.parse(data); }
  close() { this.closed = true; }
  open() { this.onopen(); }
  message(data) { this.onmessage({ data: JSON.stringify(data) }); }
  fail() { this.onerror(); }
}
let serverListener, serverLive = false;
const rows = new Map([['BTC', { rate: 100, at: now - 360000 }], ['ETH', { rate: 20, at: now }], ['LEO', { rate: 5, at: now }]]);
const server = {
  rate: c => rows.get(String(c).toUpperCase())?.rate ?? null,
  at: c => rows.get(String(c).toUpperCase())?.at ?? null,
  codes: () => [...rows.keys()],
  loaded: () => true,
  state: () => ({ loaded: true, live: serverLive, text: serverLive ? 'Dati di mercato in tempo reale' : 'Dati di mercato in ritardo' }),
  onChange(fn) { serverListener = fn; return () => {}; }
};
const sandbox = {
  Date: class extends Date { static now() { return now; } },
  WebSocket: FakeSocket,
  setTimeout: (fn, ms) => setTimer(fn, ms), clearTimeout: id => timers.delete(id),
  setInterval: (fn, ms) => setTimer(fn, ms, true), clearInterval: id => timers.delete(id),
  localStorage: { getItem: () => null, setItem() {} },
  console: { warn: (...args) => warnings.push(args) }
};
sandbox.window = sandbox;
vm.runInNewContext(fs.readFileSync(require.resolve('../ye-live-prices.js'), 'utf8'), sandbox);
const L = sandbox.YELivePrices;
L.init({ server, assets: [
  { symbol: 'BTC', kraken: 'BTC/EUR' }, { symbol: 'ETH', kraken: 'ETH/EUR' },
  { symbol: 'LEO', kraken: null }, { symbol: 'USD', kraken: 'USD/USD' }
] });
L.onChange(changes => updates.push(changes));
L.start();
const first = sockets[0];
assert.equal(first.url, 'wss://ws.kraken.com/v2');
assert.equal(L.rate('BTC'), 100);
first.open();
assert.deepEqual(first.request.params.symbol, ['BTC/EUR', 'ETH/EUR']);
first.onmessage({ data: 'null' });
first.message({ channel: 'ticker', data: [null, {}, { symbol: 'BTC/EUR', last: 0 }] });
assert.equal(L.rate('BTC'), 100);
const tick = (ws, symbol, last, change_pct = 1) => ws.message({ channel: 'ticker', data: [{ symbol, last, change_pct }] });
tick(first, 'BTC/EUR', 110, 2);
assert.equal(L.rate('BTC'), 110);
assert.equal(L.rate('LEO'), 5);
assert.equal(L.state().live, true);
assert.equal(rows.get('BTC').rate, 100, 'il ticker non modifica il prezzo server');
assert.equal(updates.at(-1)[0].pct, 2);
const app = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const between = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
sandbox.YEPrices = server;
vm.runInNewContext(`
  const assets = [{id:'bitcoin',symbol:'BTC'},{id:'ethereum',symbol:'ETH'},{id:'leo-token',symbol:'LEO'}];
  let quotes = {};
  const yeMarketObservations = new Map();
  const q = a => quotes[a.id];
  ${between('function yeSyncQuotes(', '\nfunction yeMarketCount')}
  ${between('function yeMarketCount(', '\nconst yePxLive')}
  ${between('function yeMarketOf(', '\n// Saldi per i moduli operativi')}
  window.testApp = { sync: yeSyncQuotes, count: yeMarketCount, market: yeMarketOf, quote: () => quotes.bitcoin };
`, sandbox);
sandbox.testApp.sync(updates.at(-1));
assert.equal(sandbox.testApp.quote().current_price, 110, 'la quotazione visualizzata usa Kraken');
assert.equal(sandbox.testApp.quote().price_change_percentage_24h, 2);
assert.equal(sandbox.testApp.count(), 3);
assert.equal(sandbox.testApp.market('BTC').price, 100, 'il contesto delle operazioni usa il prezzo server');
const count = updates.length;
advance(200); tick(first, 'BTC/EUR', 120);
advance(200); tick(first, 'BTC/EUR', 90);
advance(200); tick(first, 'BTC/EUR', 115);
assert.equal(updates.length, count, 'nessun aggiornamento prima di un secondo');
assert.equal(L.rate('BTC'), 110);
advance(400);
assert.equal(updates.length, count + 1);
assert.equal(L.rate('BTC'), 115);
assert.deepEqual(Array.from(updates.at(-1)[0].samples, s => s.rate), [120, 90, 115], 'i massimi e minimi intermedi sono conservati');
rows.set('BTC', { rate: 101, at: now });
serverListener([{ code: 'BTC', rate: 101, at: now }]);
assert.equal(L.rate('BTC'), 115, 'Realtime non sovrascrive un ticker fresco');
assert.equal(updates.at(-1).length, 0);
rows.set('ETH', { rate: 21, at: now });
serverListener([{ code: 'ETH', rate: 21, at: now }]);
assert.equal(L.rate('ETH'), 21);
assert.equal(updates.at(-1)[0].code, 'ETH');
first.fail();
assert.equal(L.rate('BTC'), 101, 'fallback immediato alla caduta del socket');
assert.equal(L.state().text, 'Dati di mercato in tempo reale', 'prezzi server recenti anche con socket chiuso');
assert.equal(updates.at(-1)[0].rate, 101);
assert.equal(updates.at(-1)[0].at, now);
advance(999); assert.equal(sockets.length, 1);
advance(1); assert.equal(sockets.length, 2, 'primo retry dopo 1 secondo');
sockets[1].open(); sockets[1].fail();
advance(1999); assert.equal(sockets.length, 2);
advance(1); assert.equal(sockets.length, 3, 'secondo retry dopo 2 secondi');
sockets[2].open(); sockets[2].fail();
advance(4999); assert.equal(sockets.length, 3);
advance(1); assert.equal(sockets.length, 4, 'terzo retry dopo 5 secondi');
sockets[3].open(); sockets[3].fail();
advance(9999); assert.equal(sockets.length, 4);
advance(1); assert.equal(sockets.length, 5, 'retry successivo dopo 10 secondi');
const active = sockets[4]; active.open();
tick(active, 'BTC/EUR', 150);
serverLive = true;
assert.equal(L.state().live, true);
advance(9000); active.message({ channel: 'heartbeat' });
advance(1000);
assert.equal(L.rate('BTC'), 101, 'ticker scaduto dopo 10 secondi');
assert.equal(L.state().live, true, 'il server fresco mantiene lo stato live');
serverLive = false;
for (const [code, row] of rows) rows.set(code, { ...row, at: now - 360000 });
serverListener([...rows.keys()].map(code => ({ code })));
assert.equal(L.state().live, false, 'ticker scaduto e server vecchio sono in ritardo');
L.stop();
assert.equal(timers.size, 0, 'timer e socket vengono chiusi');
assert.equal(warnings.length, 0);

// Un blocco del browser non deve interrompere il fallback o registrare dati.
sandbox.WebSocket = class { constructor() { throw new Error('bloccato'); } };
L.start();
assert.equal(L.rate('BTC'), 101);
assert.equal(L.state().live, false);
assert.equal(warnings.length, 0);
L.stop();
console.log('Feed Kraken e fallback: OK');
