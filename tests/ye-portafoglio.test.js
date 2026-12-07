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

// Storico saldi dal registro
const wallets = [{ id: 'w1', currency: 'EUR', balance: 50 }, { id: 'w2', currency: 'BTC', balance: 0.1 }];
const ledger = [
  { wallet_id: 'w1', amount: 100, operation_type: 'deposit', created_at: '2026-01-01T00:00:00Z' },
  { wallet_id: 'w1', amount: -50, operation_type: 'swap', created_at: '2026-01-02T00:00:00Z' },
  { wallet_id: 'w2', amount: 0.1, operation_type: 'swap', created_at: '2026-01-02T00:00:00Z' }
];
const h = W.ledgerHistory(wallets, ledger);
eq(h.ok, true, 'registro coerente');
eq(W.balancesAt(h, Date.parse('2026-01-01T12:00:00Z')), { EUR: 100, BTC: 0 }, 'saldi a metà periodo');
eq(W.balancesAt(h, Date.parse('2025-12-31T00:00:00Z')), { EUR: 0, BTC: 0 }, 'saldi prima del primo movimento');
eq(W.ledgerHistory(wallets, [{ wallet_id: 'w1', amount: 50, operation_type: 'withdrawal', created_at: '2026-01-01T00:00:00Z' }]).ok, false, 'uscite senza segno: storico non affidabile');
eq(W.ledgerHistory(wallets, [{ wallet_id: 'w1', amount: 80, operation_type: 'deposit', created_at: '2026-01-01T00:00:00Z' }]).ok, false, 'saldo storico negativo: storico non affidabile');
eq(W.ledgerHistory(wallets, [{ wallet_id: 'zz', amount: 1, operation_type: 'deposit', created_at: '2026-01-01T00:00:00Z' }]).ok, false, 'portafoglio sconosciuto');
eq(W.neededAssets(h, Date.parse('2025-12-01T00:00:00Z')), ['BTC'], 'asset da prezzare nel periodo');

// Serie del patrimonio con prezzi reali
const T0 = Date.parse('2026-01-01T12:00:00Z'), T1 = Date.parse('2026-01-02T12:00:00Z');
const prices = { BTC: [{ t: Date.parse('2026-01-01T00:00:00Z'), v: 400 }, { t: Date.parse('2026-01-02T06:00:00Z'), v: 500 }] };
eq(W.portfolioSeries(h, [T0, T1], prices, 0), [{ t: T0, v: 100 }, { t: T1, v: 100 }], 'valore = saldi × prezzi in ogni punto');
eq(W.portfolioSeries(h, [T0, T1], {}, 0), null, 'nessuna serie senza prezzi per un asset con saldo');
eq(W.priceAt(prices.BTC, Date.parse('2025-12-31T23:30:00Z'), 3600e3), 400, 'primo prezzo entro la tolleranza');
eq(W.priceAt(prices.BTC, Date.parse('2025-12-31T00:00:00Z'), 3600e3), null, 'prezzo assente prima della serie');
eq(W.gridFor(0, 250, 100), [0, 100, 200, 250], 'griglia regolare fino ad adesso');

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

console.log(failed ? failed + ' test falliti' : 'Tutti i test superati');
process.exit(failed ? 1 : 0);
