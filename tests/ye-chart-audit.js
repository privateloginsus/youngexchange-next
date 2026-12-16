// Audit dei grafici su tutti gli asset attivi e su 1m, 5m, 15m, 30m, 1H, 4H, 1G.
// Usa la stessa scelta della fonte del sito (YE_CHART_MATH.pickSeries).
//   node tests/ye-chart-audit.js          dati simulati (nessuna rete)
//   node tests/ye-chart-audit.js --live   dati reali: ye_price_candles + Kraken REST + ye_prices.
//   node tests/ye-chart-audit.js --compact  tabella asset × intervallo in formato compatto.
//   --diagnostic=CODICE stampa gli stadi della pipeline dell'asset a 30 minuti.
//   Filtri facoltativi: --assets=BTC,ETH  --intervals=30,60,240
//     Elenco asset da ye_list_assets() se è impostato YE_ACCESS_TOKEN (JWT di un
//     utente), altrimenti dai codici attivi della tabella pubblica ye_prices.
// Esce con codice 1 solo se ci sono problemi che dipendono dal codice.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const M = require('../ye-chart-math.js');

const ROOT = path.join(__dirname, '..');
const LIVE = process.argv.includes('--live');
const ALL_INTERVALS = [[1, '1m'], [5, '5m'], [15, '15m'], [30, '30m'], [60, '1H'], [240, '4H'], [1440, '1G']];
const arg = name => { const a = process.argv.find(x => x.startsWith('--' + name + '=')); return a ? a.split('=')[1].split(',').filter(Boolean) : null; };
const ONLY_ASSETS = arg('assets') && arg('assets').map(x => x.toUpperCase());
const DIAGNOSTIC = arg('diagnostic') ? arg('diagnostic')[0].toUpperCase() : null;
const INTERVALS = arg('intervals') ? ALL_INTERVALS.filter(([m]) => arg('intervals').includes(String(m))) : ALL_INTERVALS;
const SOURCE_LABEL = { rpc: 'server', kraken: 'Kraken', line: 'linea' };

function catalog() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'ye-coins.js'), 'utf8'), ctx);
  return ctx.window.YE_COINS;
}
const coins = catalog();
const meta = code => coins.find(c => c.symbol.toUpperCase() === code) || { symbol: code, ohlc: null };

// ---------- dati reali ----------
function liveConfig() {
  const src = fs.readFileSync(path.join(ROOT, 'config.production.js'), 'utf8');
  return { url: src.match(/supabaseUrl:\s*'([^']+)'/)[1], key: src.match(/supabasePublishableKey:\s*'([^']+)'/)[1] };
}
async function rest(cfg, pathName, body) {
  const headers = { apikey: cfg.key, 'Content-Type': 'application/json' };
  if (process.env.YE_ACCESS_TOKEN) headers.Authorization = 'Bearer ' + process.env.YE_ACCESS_TOKEN;
  const res = await fetch(cfg.url + pathName, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.message) || 'HTTP ' + res.status);
  return data;
}
async function liveAssets(cfg) {
  if (process.env.YE_ACCESS_TOKEN) {
    const rows = await rest(cfg, '/rest/v1/rpc/ye_list_assets', {});
    return { from: 'ye_list_assets()', codes: rows.map(r => String(r.code).toUpperCase()).filter(c => c !== 'EUR') };
  }
  const rows = await rest(cfg, '/rest/v1/ye_prices?select=currency,eur_rate');
  return { from: 'ye_prices (imposta YE_ACCESS_TOKEN per usare ye_list_assets)', codes: rows.filter(r => Number(r.eur_rate) > 0).map(r => String(r.currency).toUpperCase()).filter(c => c !== 'EUR').sort() };
}
async function livePrices(cfg) {
  const rows = await rest(cfg, '/rest/v1/ye_prices?select=currency,eur_rate,updated_at');
  return new Map(rows.map(r => [String(r.currency).toUpperCase(), { rate: Number(r.eur_rate), at: Date.parse(r.updated_at) }]));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let krakenAt = 0;
async function kraken(pair, minutes) {
  const wait = 1100 - (Date.now() - krakenAt);
  if (wait > 0) await sleep(wait);
  krakenAt = Date.now();
  const res = await fetch('https://api.kraken.com/0/public/OHLC?pair=' + encodeURIComponent(pair) + '&interval=' + minutes);
  const j = await res.json();
  if (j.error && j.error.length) throw new Error(j.error.join(', '));
  const key = Object.keys(j.result || {}).find(k => k !== 'last');
  const out = [];
  for (const raw of key ? j.result[key] : []) { const r = M.fromKrakenRest(raw); if (r) M.upsert(out, r); }
  return out;
}
function liveSource(cfg, prices) {
  const candles = async (code, minutes, limit) => {
    const rows = await rest(cfg, '/rest/v1/rpc/ye_price_candles', { p_currency: code, p_minutes: minutes, p_limit: limit });
    if (code === DIAGNOSTIC && minutes === 30 && limit === 300) describe('grezzi', rows);
    const out = [];
    for (const raw of rows) { const r = M.fromPriceCandle(raw); if (r) out.push(r); }
    return out;
  };
  return (code, minutes) => {
    const pair = meta(code).ohlc;
    return {
      server: () => candles(code, minutes, 300),
      kraken: pair ? () => kraken(pair, minutes) : null,
      line: () => candles(code, 1, M.LIMITS.line),
      price: () => prices.get(code)?.rate || null,
      priceAt: () => prices.get(code)?.at
    };
  };
}
function describe(stage, rows) {
  const raw = rows.map(r => r.t);
  const times = raw.map(t => typeof t === 'string' ? Date.parse(t) / 1000 : Number(t) >= 1e11 ? Number(t) / 1000 : Number(t));
  const deltas = times.slice(1).map((t, i) => t - times[i]);
  console.log('\nDAI 30m ' + stage + ': ' + JSON.stringify({
    count: rows.length, first: times.length ? new Date(times[0] * 1000).toISOString() : null,
    last: times.length ? new Date(times.at(-1) * 1000).toISOString() : null,
    duplicates: times.length - new Set(times).size,
    order: deltas.every(d => d > 0) ? 'crescente' : deltas.every(d => d < 0) ? 'decrescente' : 'misto',
    units: [...new Set(raw.map(t => typeof t === 'string' ? 'ISO' : Number(t) >= 1e11 ? 'ms' : 's'))],
    intervalsSeconds: [...new Set(deltas)].sort((a, b) => a - b)
  }));
}

// ---------- dati simulati (deterministici) ----------
function rng(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }
function walk(seed, count, step, endT, price, scale = 1) {
  const rand = rng(seed), out = [];
  let c = price;
  for (let i = 0; i < count; i++) {
    const o = c * (1 + (rand() - 0.5) * 0.004 * scale);
    c = o * (1 + (rand() - 0.5) * 0.02 * scale);
    out.push({ t: endT - (count - 1 - i) * step, o, h: Math.max(o, c) * (1 + rand() * 0.004 * scale), l: Math.min(o, c) * (1 - rand() * 0.004 * scale), c, v: null, n: 1 + Math.floor(rand() * 20) });
  }
  return out;
}
function simulatedSource(now) {
  const scenarios = ['full', 'full', 'full', 'gaps', 'spike', 'jump'];
  return (code, minutes, index) => {
    const step = minutes * 60, endT = Math.floor(now / 1000 / step) * step, seed = [...code].reduce((a, ch) => a * 31 + ch.charCodeAt(0), minutes);
    const scenario = scenarios[(index + minutes) % scenarios.length], pair = meta(code).ohlc;
    const stable = !!meta(code).stable, basePrice = stable ? 1 : 100, scale = stable ? 0.03 : 1;
    const server = () => {
      const rows = walk(seed, 120, step, endT, basePrice, scale);
      if (scenario === 'gaps') return rows.filter((_, i) => i % 6 !== 3);
      if (scenario === 'spike') rows[60] = { ...rows[60], h: rows[60].h * 1.6, l: rows[60].l * 0.5 };
      if (scenario === 'jump') rows[rows.length - 1] = { ...rows.at(-1), o: rows.at(-2).c * 1.3, h: rows.at(-2).c * 1.3, c: rows.at(-2).c * 1.28, n: 1 };
      return rows;
    };
    return {
      server: async () => server(),
      kraken: pair ? async () => walk(seed + 7, 300, step, endT, basePrice, scale).map(r => ({ ...r, v: 1 })) : null,
      line: async () => walk(seed + 13, 200, 60, Math.floor(now / 60000) * 60, basePrice, scale),
      // Prezzo server: allineato a Kraken salvo nello scenario 'jump' (fonti divergenti).
      price: () => pair && scenario !== 'jump' ? walk(seed + 7, 300, step, endT, basePrice, scale).at(-1).c : null
    };
  };
}

// ---------- audit ----------
function dataReason(res, code) {
  const parts = [];
  for (const t of res.tried) {
    const name = SOURCE_LABEL[t.source];
    if (t.reason === 'short') parts.push(name + ' storico breve (' + t.count + ' candele)');
    else if (t.reason === 'gaps') parts.push(name + ' con troppi buchi');
    else if (t.reason === 'jump') parts.push(name + ' con salto senza dati intermedi');
    else if (t.reason === 'error') parts.push(name + ' non disponibile (' + t.error.message + ')');
    else if (t.reason === 'drift') parts.push(name + ' a ' + (t.drift * 100).toFixed(1) + '% dal prezzo server');
    else if (t.reason === 'stale') parts.push(name + ' meno aggiornato del server dopo il filtro');
    else if (t.reason === 'price') parts.push(name + ' senza prezzo server di confronto');
  }
  if (!meta(code).ohlc) parts.push('nessuna coppia EUR su Kraken');
  if (!res.rows.length) parts.push('nessun punto a 1 minuto');
  return parts.join('; ');
}
async function main() {
  const now = Date.now();
  let codes, from, source;
  if (LIVE) {
    const cfg = liveConfig();
    ({ codes, from } = await liveAssets(cfg));
    source = liveSource(cfg, await livePrices(cfg));
  } else {
    codes = coins.map(c => c.symbol.toUpperCase());
    from = 'catalogo ye-coins.js (simulazione di ye_list_assets)';
    source = simulatedSource(now);
  }
  if (ONLY_ASSETS) codes = codes.filter(c => ONLY_ASSETS.includes(c));
  console.log('Audit grafici · ' + (LIVE ? 'dati reali' : 'dati simulati') + ' · asset da ' + from + ' · ' + codes.length + ' asset\n');
  const rows = [], codeIssues = [], dataIssues = [];
  for (const [index, code] of codes.entries()) {
    for (const [minutes, label] of INTERVALS) {
      let res, outcome, detail = '';
      try {
        const get = source(code, minutes, index);
        const diagnostic = code === DIAGNOSTIC && minutes === 30 ? describe : null;
        res = await M.pickSeries(get, minutes * 60, { now, stable: !!meta(code).stable, diagnostic });
        if (diagnostic && res) {
          if (res.source === 'rpc') {
            const rate = get.price();
            const at = get.priceAt ? get.priceAt() : now;
            if (rate > 0 && Number.isFinite(at)) M.applyTick(res.rows, rate, at, res.step, { stable: !!meta(code).stable });
          } else if (LIVE && res.source === 'kraken') {
            try {
              const response = await fetch('https://api.kraken.com/0/public/Ticker?pair=' + encodeURIComponent(meta(code).ohlc));
              const ticker = await response.json();
              if (!response.ok || ticker.error && ticker.error.length) throw new Error('ticker Kraken non disponibile');
              const key = Object.keys(ticker.result || {})[0], rate = Number(key && ticker.result[key].c[0]);
              if (!(rate > 0)) throw new Error('ticker Kraken non valido');
              M.applyTick(res.rows, rate, Date.now(), res.step, { stable: !!meta(code).stable });
            } catch (e) {
              console.warn('Diagnostica tick live non disponibile: ' + e.message);
            }
          }
          res.count = res.rows.length;
          describe('unione tick live (' + res.source + ')', res.rows);
        }
      } catch (e) {
        res = null;
        outcome = 'DA CONTROLLARE';
        detail = 'dati: nessuna fonte disponibile (' + e.message + ')';
        dataIssues.push([code, label, detail]);
      }
      if (res) {
        const problems = M.verifySeries(res.rows, res.step, { line: res.source === 'line' });
        if (problems.length) { outcome = 'DA CONTROLLARE'; detail = 'codice: ' + problems.slice(0, 3).join(', '); codeIssues.push([code, label, detail]); }
        else if (res.source === 'line') { outcome = 'DA CONTROLLARE'; detail = 'dati: ' + dataReason(res, code) + (res.note ? ' → ' + res.note : ''); dataIssues.push([code, label, detail]); }
        else if (res.rows.length && res.rows.at(-1).t < Math.floor(now / 1000 / res.step) * res.step - res.step) {
          outcome = 'DA CONTROLLARE'; detail = 'dati: storico non aggiornato'; dataIssues.push([code, label, detail]);
        }
        else outcome = 'OK';
      }
      const why = res ? res.tried.filter(t => t.reason !== 'ok').map(t => SOURCE_LABEL[t.source] + ': ' + (t.reason === 'drift' ? 'scarto ' + (t.drift * 100).toFixed(1) + '%' : t.reason === 'short' ? t.count + ' candele' : t.reason === 'gaps' ? 'buchi' : t.reason === 'jump' ? 'salto' : t.reason === 'price' ? 'senza prezzo' : t.reason === 'stale' ? 'meno aggiornato' : 'errore')).join(', ') : '';
      const mean = res && res.rows.length > 1 ? ((res.rows.at(-1).t - res.rows[0].t) / (res.rows.length - 1) / 60).toFixed(1) : '—';
      rows.push([code, label, res ? SOURCE_LABEL[res.source] : '—', res ? res.count : 0, res ? M.maxGap(res.rows,res.step) : '—', res ? res.filled : 0, res ? res.filtered : 0, outcome, why, mean]);
      if (LIVE) process.stdout.write('.');
    }
  }
  if (LIVE) process.stdout.write('\n\n');
  if (process.argv.includes('--compact')) {
    const labels = INTERVALS.map(([, label]) => label), byAsset = new Map();
    for (const row of rows) {
      if (!byAsset.has(row[0])) byAsset.set(row[0], new Map());
      byAsset.get(row[0]).set(row[1], row[3] + '/' + row[4] + '/' + row[7]);
    }
    console.log(['Asset', ...labels].join(' │ '));
    for (const [asset, intervals] of byAsset) console.log([asset, ...labels.map(label => intervals.get(label) || '—')].join(' │ '));
  } else {
    const head = ['Asset', 'Intervallo', 'Fonte', 'Candele', 'Buco max', 'Buchi riempiti', 'Anomale scartate', 'Esito', 'Fonti scartate', 'Media min'];
    const width = head.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)));
    const line = r => r.map((v, i) => String(v).padEnd(width[i])).join(' │ ');
    console.log(line(head));
    console.log(width.map(w => '─'.repeat(w)).join('─┼─'));
    rows.forEach(r => console.log(line(r)));
  }
  const ok = rows.filter(r => r[7] === 'OK').length;
  console.log('\nOK: ' + ok + ' · DA CONTROLLARE: ' + (rows.length - ok) + ' (codice ' + codeIssues.length + ', dati ' + dataIssues.length + ')');
  if (codeIssues.length) { console.log('\nDipendono dal codice:'); codeIssues.forEach(([a, i, d]) => console.log(' - ' + a + ' ' + i + ': ' + d)); }
  if (dataIssues.length) { console.log('\nDipendono dai dati:'); dataIssues.forEach(([a, i, d]) => console.log(' - ' + a + ' ' + i + ': ' + d)); }
  if (codeIssues.length) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
