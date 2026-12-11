// Test delle funzioni pure dello store prezzi (node tests/ye-prices.test.js).
const P = require('../ye-prices.js');
let failed = 0;
const eq = (actual, expected, label) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + label + (ok ? '' : ' → ' + JSON.stringify(actual) + ' (atteso ' + JSON.stringify(expected) + ')'));
};
const T = Date.parse('2026-12-10T18:00:00Z'), MIN = 60000;

// Righe di ye_prices
eq(P.normRow({ currency: 'btc', eur_rate: '60000.5', updated_at: '2026-12-10T18:00:00Z' }), { code: 'BTC', rate: 60000.5, at: T }, 'riga valida');
eq(P.normRow({ currency: 'ETH', eur_rate: 0, updated_at: null }), null, 'prezzo zero scartato');
eq(P.normRow({ currency: '', eur_rate: 1 }), null, 'codice mancante');

// Freschezza: prezzo più vecchio tra gli asset abilitati, EUR esclusa
const rows = [{ code: 'EUR', rate: 1, at: T - 100 * MIN }, { code: 'BTC', rate: 1, at: T - 1 * MIN }, { code: 'ETH', rate: 1, at: T - 4 * MIN }, { code: 'OLD', rate: 1, at: T - 30 * MIN }];
eq(P.freshness(rows, ['BTC', 'ETH', 'EUR'], T).live, true, 'abilitati entro 5 minuti → tempo reale');
eq(P.freshness(rows, null, T).live, false, 'senza elenco abilitati conta anche OLD → in ritardo');
eq(P.freshness(rows, ['BTC', 'ETH'], T + 61000).live, false, 'ETH oltre 5 minuti → in ritardo');
eq(P.freshness([], ['BTC'], T).live, false, 'nessun prezzo → non in tempo reale');
eq(P.freshness([{ code: 'BTC', rate: 1, at: null }], null, T).live, false, 'data mancante → in ritardo');
eq(P.freshness([{ code: 'BTC', rate: 1, at: T - 5 * MIN }], null, T).live, false, 'cinque minuti esatti → in ritardo');
eq(P.freshness(rows, ['btc'], T).oldest, T - MIN, 'codici abilitati senza distinzione maiuscole');

// Orologio: si corregge solo se la differenza con il server è grande
eq(P.nextOffset(0, T, T - 10 * MIN, false), 10 * MIN, 'dispositivo indietro di 10 minuti');
eq(P.nextOffset(0, T, T - 20000, true), 0, 'piccola differenza ignorata');
eq(P.nextOffset(0, T, T + 2 * 3600000, true), -2 * 3600000, 'dispositivo avanti di 2 ore (scrittura appena avvenuta)');
eq(P.nextOffset(0, T, T + 2 * 3600000, false), 0, 'dato non recente: non si deduce nulla');
eq(P.nextOffset(-2 * 3600000, T, T + 5000, true), 0, 'orologi di nuovo allineati');
const off = P.nextOffset(0, T, T + 2 * 3600000, true);
eq(P.freshness([{ code: 'BTC', rate: 1, at: T }], null, T + 2 * 3600000 + off).live, true, 'con orologio avanti il prezzo appena scritto resta in tempo reale');

// Direzione del lampeggio ed etichetta
eq([P.direction(10, 11), P.direction(10, 9), P.direction(10, 10), P.direction(null, 10)], [1, -1, 0, 0], 'direzione del prezzo');
eq([P.statusText(true), P.statusText(false)], ['Dati di mercato in tempo reale', 'Dati di mercato in ritardo'], 'etichette');

if (failed) { console.log(failed + ' test falliti'); process.exit(1); }
console.log('Tutti i test superati');
