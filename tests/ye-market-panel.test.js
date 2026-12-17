const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('app.js', 'utf8');
const sync = source.slice(source.indexOf('function yeSyncQuotes('), source.indexOf('\nfunction yeMarketCount()'));
const panel = source.slice(source.indexOf('const yePanelHasPrice='), source.indexOf('\nfunction yeMarketTableRows()'));
let now = Date.parse('2026-12-11T12:00:00Z');
class Clock extends Date { static now() { return now; } }
const rates = { BTC: 100, SHIB: 0.00000582 };
const ctx = {
  Date: Clock, Math, Number, String, Set, Map,
  assets: [
    { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', color: '#f7931a', available: true },
    { id: 'shiba-inu', symbol: 'SHIB', name: 'Shiba Inu', color: '#f9a603', available: true },
    { id: 'missing', symbol: 'MISS', name: 'Missing', color: '#333', available: false }
  ],
  quotes: {}, yeMarketObservations: new Map(), mainAsset: 'bitcoin',
  yeMktTab: 'all', yeMktSearch: '', yeMktSort: null, yeMktDir: -1, yeFavs: new Set(['shiba-inu']),
  YELivePrices: { rate: code => rates[code] || null },
  coinIcon: () => '<i></i>', esc: String,
  fmt: n => Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  eurPrice: n => '€ ' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  yeMoney: (n, o) => '€ ' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: o.min, maximumFractionDigits: o.max })
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext('const q=a=>quotes[a.id];\n' + sync + '\n' + panel +
  '\nthis.panel={yeSyncQuotes,yePanelPrice,yeMarketPct,yeMarketSpark,yeMarketBadge,yeMktList,yeMarketRows};', ctx);
const P = ctx.panel;
P.yeSyncQuotes();
assert.equal(P.yePanelPrice(ctx.assets[1]), '€ 0,00000582');
assert.equal(P.yePanelPrice(ctx.assets[2]), '—');
assert.match(P.yeMarketRows(), /is-selected/);
assert.match(P.yeMarketRows(), /is-no-price/);
assert.match(P.yeMarketRows(), /Asset.*Andamento.*Prezzo.*24h/);
assert.match(P.yeMarketBadge(ctx.assets[2]), /is-neutral/);

ctx.quotes.bitcoin.yeBaseline24h = 200;
now += 60000;
rates.BTC = 110;
P.yeSyncQuotes([{ code: 'BTC', rate: 110, source: 'server' }]);
assert.ok(Math.abs(P.yeMarketPct(ctx.assets[0]) + 45) < 1e-10);
assert.match(P.yeMarketBadge(ctx.assets[0]), /is-down/);
assert.match(P.yeMarketSpark(ctx.assets[0]), /#ff5d6c/, 'il colore segue la variazione 24h, non il tratto recente');
ctx.quotes.bitcoin.yeBaseline24h = 110;
assert.match(P.yeMarketBadge(ctx.assets[0]), /is-up/);
assert.match(P.yeMarketSpark(ctx.assets[0]), /#2ee59d/);

ctx.yeMktTab = 'fav';
assert.deepEqual(Array.from(P.yeMktList(), a => a.symbol), ['SHIB']);
ctx.yeMktTab = 'all';
ctx.yeMktSearch = 'shiba';
assert.deepEqual(Array.from(P.yeMktList(), a => a.symbol), ['SHIB']);
ctx.yeMktSearch = '';
ctx.yeMktSort = 'price'; ctx.yeMktDir = 1;
assert.deepEqual(Array.from(P.yeMktList(), a => a.symbol), ['SHIB', 'BTC', 'MISS']);
ctx.yeMktDir = -1;
assert.deepEqual(Array.from(P.yeMktList(), a => a.symbol), ['BTC', 'SHIB', 'MISS']);

const selections = {};
ctx.document = { querySelectorAll: () => ctx.assets.map(a => ({
  dataset: { yeAsset: a.id }, classList: { toggle: (_name, selected) => { selections[a.id] = selected; } }
})) };
let shown;
ctx.$ = id => id === 'yeTvMain' ? { closest: () => null } : null;
ctx.YEChart = { show: (_id, asset) => { shown = asset.id; } };
vm.runInContext(source.slice(source.indexOf('function yeSetMainChart('), source.indexOf('\nfunction yeRowNoChart(')), ctx);
assert.equal(ctx.yeSetMainChart('shiba-inu'), true);
assert.equal(shown, 'shiba-inu');
assert.equal(selections.bitcoin, false);
assert.equal(selections['shiba-inu'], true);

vm.runInContext(source.slice(source.indexOf('function yeUpdatePriceEl('), source.indexOf('\n// Il grafico aggiorna', source.indexOf('function yeUpdatePriceEl('))), ctx);
const classes = new Set();
const priceEl = {
  id: '', dataset: { yePrice: 'bitcoin', yeRaw: '110' }, textContent: '€ 110,00',
  hasAttribute: name => name === 'data-ye-panel-price',
  classList: { add: c => classes.add(c), remove: (...names) => names.forEach(c => classes.delete(c)) }
};
rates.BTC = 110.001;
P.yeSyncQuotes([{ code: 'BTC', rate: rates.BTC, source: 'server' }]);
ctx.yeUpdatePriceEl(priceEl);
assert.ok(classes.has('ye-flash-up'), 'il cambio lampeggia anche se arrotondato allo stesso prezzo');
assert.equal(priceEl.textContent, '€ 110,00');
// Asset aggiunti nel database: elenco da ye_list_assets, metadati (colore, iniziali, Kraken) da YE_COINS.
const coinsCtx = { window: {} };
vm.runInNewContext(fs.readFileSync('ye-coins.js', 'utf8'), coinsCtx);
const listCtx = {
  window: { YE_COINS: coinsCtx.window.YE_COINS },
  assets: [], esc: String, CRYPTO_NETWORKS: { BTC: ['BTC'], ETH: ['ETH'], USDT: ['ERC20'] },
  yeSyncQuotes() {}, yeMktRerender() {}, yeRenderHeat() {}, yeTickerHtml: () => '', $: () => null, yeMarketDirty: false
};
vm.createContext(listCtx);
vm.runInContext(source.slice(source.indexOf('function coinIcon('), source.indexOf('\nfunction yeAssetOptions(')) +
  source.slice(source.indexOf('function yeTransferAssetPreview('), source.indexOf('\n// Valute per i wallet crypto')) +
  source.slice(source.indexOf('function yeCryptoWalletOptions('), source.indexOf('\n// Preferiti dei Mercati')) +
  '\nthis.api={yeApplyAssetList,yeTransferAssetPreview,yeCryptoWalletOptions};', listCtx);
const added = { HYPE: '#97FCE4', ZEC: '#F4B728', NEAR: '#000000', DAI: '#F5AC37', USDE: '#17191d', RLUSD: '#1E5BFF', DOT: '#E6007A', ATOM: '#2E3148', AVAX: '#E84142', CC: '#F5C400', XAUT: '#D9A441', USDG: '#1FA37A', PYUSD: '#0070E0', SUI: '#4DA2FF', UNI: '#FF007A', GRAM: '#0098EA' };
listCtx.api.yeApplyAssetList(['BTC', ...Object.keys(added), 'usdc', 'NEWX', 'NEWSTABLE'].map(code => ({ code, name: code === 'GRAM' ? 'Gram' : null, kind: 'crypto', category: code === 'NEWSTABLE' ? 'stablecoin' : '', decimals: 8, available: code !== 'XAUT' })));
const bySym = Object.fromEntries(listCtx.assets.map(a => [a.symbol, a]));
for (const [sym, color] of Object.entries(added)) {
  assert.equal(bySym[sym].color, color, sym + ': colore del marchio');
  assert.notEqual(bySym[sym].name, sym, sym + ': nome dal catalogo');
  assert.ok(bySym[sym].img || bySym[sym].glyph, sym + ': icona o iniziali');
}
assert.equal(bySym.NEAR.fg, '#FFFFFF', 'NEAR: simbolo bianco');
assert.equal(bySym.HYPE.fg, '#072723', 'HYPE: testo scuro');
assert.equal(bySym.SUI.ohlc, 'SUIEUR', 'SUI ha la coppia EUR su Kraken');
assert.equal(bySym.GRAM.ohlc, null, 'GRAM senza coppia Kraken: candele da ye_price_candles');
assert.equal(bySym.XAUT.available, false, 'asset senza prezzo resta in elenco come non disponibile');
assert.equal(bySym.NEWX.glyph, 'NE', 'asset futuro senza catalogo: iniziali del simbolo');
assert.equal(bySym.USDC.stable, true, 'USDC usa i metadati del catalogo senza distinzione maiuscole');
assert.equal(bySym.USDC.ohlc, 'USDCEUR');
for (const sym of ['DAI', 'USDT', 'USDC', 'USDE', 'RLUSD']) {
  const coin = coinsCtx.window.YE_COINS.find(a => a.symbol === sym);
  assert.ok(coin && coin.stable && coin.name && coin.color && (coin.img || coin.glyph), sym + ': metadati stablecoin');
}
assert.equal(bySym.DAI.img, 'icons/dai.svg');
assert.equal(bySym.USDE.img, 'icons/usde.svg');
assert.match(listCtx.api.yeTransferAssetPreview('DAI'), /icons\/dai\.svg.*DAI · Dai/);
assert.match(listCtx.api.yeTransferAssetPreview('USDE'), /icons\/usde\.svg.*USDE · Ethena USDe/);
assert.match(listCtx.api.yeTransferAssetPreview('EUR'), /EUR · Euro/);
for (const coin of coinsCtx.window.YE_COINS) {
  if (coin.img) assert.ok(fs.existsSync(coin.img), coin.symbol + ': immagine locale presente');
}
assert.deepEqual(listCtx.assets.map(a => a.symbol), ['BTC', ...Object.keys(added), 'USDC', 'NEWX', 'NEWSTABLE'], 'solo gli asset di ye_list_assets, nessuno aggiunto dal catalogo');
assert.equal(bySym.NEWSTABLE.stable, true, 'categoria stablecoin dal database');
const walletOpts = listCtx.api.yeCryptoWalletOptions();
assert.match(walletOpts, /<option value="BTC">BTC<\/option>/);
assert.match(walletOpts, /value="SUI" disabled>SUI — Rete non configurata/);
console.log('Lista mercati: OK');
