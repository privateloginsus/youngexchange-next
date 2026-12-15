// Test delle funzioni pure della pagina Portafoglio (node tests/ye-portafoglio.test.js).
const W = require('../ye-portafoglio.js');
let failed = 0;
const eq = (actual, expected, label) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + label + (ok ? '' : ' → ' + JSON.stringify(actual) + ' (atteso ' + JSON.stringify(expected) + ')'));
};
const round = (v, d = 6) => v == null ? v : Math.round(v * 10 ** d) / 10 ** d;

// Variazione 24h: prezzo attuale contro prezzo di 24 ore fa
eq(round(W.pct24({ current_price: 110, yeBaseline24h: 100 })), 10, 'variazione da prezzo di 24h fa');
eq(W.pct24({ current_price: 110, price_change_percentage_24h: -2 }), -2, 'variazione dal feed se manca il prezzo di 24h fa');
eq(W.pct24({ current_price: 110, price_change_percentage_24h: null }), null, 'variazione assente');

// Patrimonio totale e variazione 24h
const H = [{ c: 'EUR', qty: 100, price: 1, pct: 0 }, { c: 'BTC', qty: 0.5, price: 40000, pct: 25 }];
const t = W.totals(H);
eq([t.total, t.prev], [20100, 16100], 'totale e valore di 24h fa');
eq(W.totals([...H, { c: 'ETH', qty: 1, price: 2000, pct: null }]).prev, null, 'variazione nascosta se manca il dato di un asset');
eq(W.totals([...H, { c: 'ETH', qty: 1, price: null, pct: 1 }]).total, null, 'totale non calcolabile senza prezzo');
eq(W.totals([...H, { c: 'ETH', qty: 0, price: null, pct: null }]).total, 20100, 'asset a saldo zero ignorato');

// Coerenza del registro (segno degli importi nelle attività)
const wallets = [{ id: 'w1', currency: 'EUR', balance: 50 }, { id: 'w2', currency: 'BTC', balance: 0.1 }];
const ledger = [
  { wallet_id: 'w1', amount: 100, operation_type: 'deposit', created_at: '2026-01-01T00:00:00Z' },
  { wallet_id: 'w1', amount: -50, operation_type: 'swap', created_at: '2026-01-02T00:00:00Z' },
  { wallet_id: 'w2', amount: 0.1, operation_type: 'swap', created_at: '2026-01-02T00:00:00Z' }
];
eq(W.ledgerHistory(wallets, ledger).ok, true, 'registro coerente');
eq(W.ledgerHistory(wallets, [{ wallet_id: 'w1', amount: 50, operation_type: 'withdrawal', created_at: '2026-01-01T00:00:00Z' }]).ok, false, 'uscite senza segno');
eq(W.ledgerHistory(wallets, [{ wallet_id: 'w1', amount: 80, operation_type: 'deposit', created_at: '2026-01-01T00:00:00Z' }]).ok, false, 'saldo storico negativo');

// Storico del patrimonio (ye_my_portfolio_history)
const T1 = Date.parse('2026-01-01T10:00:00Z'), T2 = Date.parse('2026-01-01T10:30:00Z');
eq(W.normHistory([{ t: '2026-01-01T10:30:00Z', total_eur: '120.5' }, { t: '2026-01-01T10:00:00Z', total_eur: 100 }, { t: 'x', total_eur: 1 }, { t: '2026-01-01T11:00:00Z', total_eur: null }]),
  [{ t: T1, v: 100 }, { t: T2, v: 120.5 }], 'punti validi in ordine di tempo');
eq(W.normHistory(JSON.stringify([{ t: T1 / 1000, total_eur: 7 }])), [{ t: T1, v: 7 }], 'risposta JSON e tempo in secondi');
eq(W.normHistory(null), [], 'risposta vuota');
eq(W.withLive([{ t: T1, v: 100 }, { t: T2, v: 120 }], 130, T2 + 60000).slice(-1)[0], { t: T2 + 60000, v: 130 }, 'il punto finale è il patrimonio attuale');
eq(W.withLive([{ t: T1, v: 100 }, { t: T2, v: 120 }], 130, T2), [{ t: T1, v: 100 }, { t: T2, v: 130 }], 'punto non anteriore ad adesso sostituito dal valore attuale');
eq(W.withLive([{ t: T1, v: 100 }], null, T2), [{ t: T1, v: 100 }], 'senza totale nessun punto aggiunto');
eq(W.snapshotPrices([{ c: 'EUR', price: 1 }, { c: 'BTC', price: 43848.5 }, { c: 'ETH', price: null }, { c: 'USDT', price: 0.92 }]), { BTC: 43848.5, USDT: 0.92 }, 'prezzi del feed per lo snapshot');
eq(W.snapshotPrices([{ c: 'EUR', price: 1 }, { c: 'BTC', price: null }]), null, 'nessun prezzo: parametro omesso');
eq(W.nearestIndex([0, 100, 300, 600], 190), 1, 'punto più vicino al puntatore');

// Andamento delle posizioni (quantità attuali × prezzi reali del periodo)
const s = [{ t: 100, v: 10 }, { t: 200, v: 20 }, { t: 300, v: 30 }];
eq([W.priceAt(s, 50), W.priceAt(s, 100), W.priceAt(s, 250), W.priceAt(s, 999)], [null, 10, 20, 30], 'prezzo all\'istante');
const ps = W.positionSeries({ EUR: 100, BTC: 2, ETH: 1, USDT: 0 },
  { BTC: [{ t: 50, v: 1 }, { t: 100, v: 10 }, { t: 200, v: 12 }], ETH: [{ t: 150, v: 5 }, { t: 250, v: 4 }] },
  { BTC: 11, ETH: 3, USDT: 0.9 }, 400, 80);
eq(ps.pts, [{ t: 150, v: 125 }, { t: 200, v: 129 }, { t: 250, v: 128 }, { t: 400, v: 125 }], 'serie dal primo istante comune, ultimo punto ai prezzi attuali');
eq([ps.changeCents, ps.contrib.map(o => [o.c, o.cents])], [0, [['BTC', 200], ['ETH', -200]]], 'contributi ordinati, somma = variazione');
const pr = W.positionSeries({ BTC: 1, ETH: 1, USDT: 1 }, { BTC: [{ t: 0, v: 1 }], ETH: [{ t: 0, v: 1 }], USDT: [{ t: 0, v: 1 }] }, { BTC: 1.00333, ETH: 1.00333, USDT: 1.00334 }, 10, 0);
eq(pr.contrib.reduce((a, o) => a + o.cents, 0), pr.changeCents, 'centesimi dei contributi sommano alla variazione');
eq(W.positionSeries({ EUR: 50 }, {}, {}, 10, 0), null, 'solo EUR: nessuna curva');
eq(W.positionSeries({ BTC: 1 }, { BTC: [{ t: 5, v: 1 }] }, { BTC: null }, 10, 0), null, 'senza prezzo attuale nessuna curva');
eq(W.positionSeries({ BTC: 1 }, { BTC: [{ t: 5, v: 1 }] }, { BTC: 2 }, 10, 6), null, 'nessuna candela nel periodo');

// Mercati in movimento
eq(W.topMovers([{ sym: 'A', pct: 1 }, { sym: 'B', pct: -9 }, { sym: 'C', pct: null }, { sym: 'D', pct: 5 }, { sym: 'E', pct: 0.5 }, { sym: 'F', pct: 2 }]).map(x => x.sym), ['B', 'D', 'F', 'A'], 'prime 4 per variazione assoluta');

// Attività recenti
const wc = new Map([['w1', 'EUR'], ['w2', 'BTC']]);
const rows = W.recentActivity(
  [{ id: 'r1', operation_type: 'withdrawal', currency: 'EUR', amount: 20, status: 'pending', created_at: '2026-01-03T00:00:00Z' }],
  [{ wallet_id: 'w1', amount: -20, operation_type: 'withdrawal', reference_id: 'r1', created_at: '2026-01-03T00:00:01Z' }, ...ledger.map(e => ({ ...e, reference_id: null }))], wc, 3);
eq(rows.map(r => [r.src, r.currency, r.amount]), [['op', 'EUR', 20], ['ledger', 'EUR', -50], ['ledger', 'BTC', 0.1]], 'unione, ordine e niente doppioni');
eq(W.signedAmount(rows[0], true), -20, 'richiesta di prelievo in uscita');
eq(W.signedAmount({ src: 'ledger', type: 'withdrawal', amount: 5 }, false), -5, 'segno dedotto dal tipo se il registro non ha segno');
eq(W.signedAmount({ src: 'op', type: 'swap', amount: 5 }, true), null, 'conversione senza segno');

// QR bonifico SEPA (EPC)
eq(W.epcPayload({ iban: 'IT60 X054 2811 1010 0000 0123 456', holder: 'Mario Rossi', bic: '', reference: 'YE-123' }), 'BCD\n002\n1\nSCT\n\nMario Rossi\nIT60X0542811101000000123456\n\n\n\nYE-123', 'payload EPC');
eq(W.epcPayload({ iban: 'IT60X0542811101000000123456' }), 'IT60X0542811101000000123456', 'senza intestatario: solo IBAN');

// Asset mostrati e prezzi (feed mercati / eur_rate di ye_list_assets)
eq(W.walletCodes([{ currency: 'SOL', balance: 2 }, { currency: 'XRP', balance: 0 }, { currency: 'BTC', balance: 0 }, { currency: 'PEPE', balance: '10' }]), ['EUR', 'BTC', 'ETH', 'USDT', 'SOL', 'PEPE'], 'base sempre, altri asset solo con saldo > 0');
eq(W.walletCodes([{ currency: 'DAI', balance: 5 }, { currency: 'SOL', balance: 1 }], ['BTC', 'SOL']), ['EUR', 'BTC', 'SOL'], 'con ye_list_assets: asset non attivi nascosti anche con saldo');
eq(W.assetPrice('EUR', null), 1, 'EUR vale 1');
eq(W.assetPrice('BTC', 59000), 59000, 'BTC: prezzo del server (ye_prices)');
eq(W.assetPrice('SOL', '149.5'), 149.5, 'altri asset: prezzo del server');
eq(W.assetPrice('PEPE', null), null, 'nessun prezzo inventato');
eq(W.assetPrice('PEPE', 0), null, 'prezzo zero non valido');
eq(W.totals([{ c: 'EUR', qty: 10, price: 1, pct: 0 }, { c: 'PEPE', qty: 1000, price: W.assetPrice('PEPE', 0.002), pct: null }]).total, 12, 'nuovo asset incluso nel totale');

console.log(failed ? failed + ' test falliti' : 'Tutti i test superati');
process.exit(failed ? 1 : 0);
