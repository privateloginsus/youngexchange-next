// Test dei calcoli del pannello "Strumenti di mercato" (node tests/ye-tools-calc.test.js).
// Casi richiesti: conversione, profitto/perdita, obiettivo di prezzo, più i formati.
require('../ye-tools-calc.js');
const C=globalThis.YE_CALC;
let failed=0;
const eq=(actual,expected,label)=>{
 const ok=actual===expected;
 if(!ok)failed++;
 console.log((ok?'PASS':'FAIL')+' '+label+' → '+actual+(ok?'':' (atteso '+expected+')'));
};

// --- Interpretazione input (virgola e punto, solo positivi) ---
eq(C.fmt(C.parse('1.234,56'),2),'1.234,56','parse formato italiano 1.234,56');
eq(C.fmt(C.parse('1234.56'),2),'1.234,56','parse punto decimale 1234.56');
eq(C.fmt(C.parse('0,5'),2),'0,50','parse virgola decimale 0,5');
eq(C.parse('-5'),null,'valore negativo rifiutato (senza signed)');
eq(C.parse('abc'),null,'testo non numerico rifiutato');
eq(C.parse(''),null,'campo vuoto rifiutato');
eq(C.fmt(C.parse('-2,5',true),2),'-2,50','variazione negativa ammessa con signed');

// --- Caso 1: conversione 100 € con BTC a 55.684 € ---
const conv=C.convert(C.parse('100'),C.ONE,C.parse('55684'));
eq(C.fmt(conv.result,8).slice(0,9),'0,0017958','conversione 100 € → BTC ≈ 0,00179584 ('+C.fmt(conv.result,8)+' BTC)');
eq(C.fmt(conv.inverse,2),'55.684,00','cambio inverso 1 BTC = 55.684,00 €');

// --- Caso 2: profitto/perdita 0,1 × (50.000 → 55.000), commissione 0,1% per operazione ---
const p=C.pnl(C.parse('0,1'),C.parse('50000'),C.parse('55000'),C.parse('0,1'));
eq(C.fmt(p.net,2),'489,50','guadagno netto 489,50 €');
eq(C.fmt(p.pct,2),'9,78','rendimento 9,78% sul capitale');
eq(C.fmt(p.invested,2),'5.005,00','capitale investito con commissione 5.005,00 €');
eq(C.fmt(p.breakeven,2),'50.100,10','prezzo di pareggio 50.100,10 €');

// --- Caso 3: obiettivo 55.684 € e +10% → 61.252,40 € (senza errori di virgola mobile) ---
eq(C.fmt(C.targetFromPct(C.parse('55684'),C.parse('10',true)),2),'61.252,40','obiettivo +10% = 61.252,40 €');
eq(C.fmt(C.pctFromTarget(C.parse('55684'),C.parse('61252,40')),2),'10,00','variazione verso 61.252,40 = 10,00%');
eq(C.fmt(C.targetFromPct(C.parse('55684'),C.parse('-10',true)),2),'50.115,60','obiettivo -10% = 50.115,60 €');
eq(C.fmt(C.unitsFor(C.parse('100'),C.parse('55684')),8).slice(0,9),'0,0017958','quante unità con 100 €');

// --- Perdita (segno) ---
const loss=C.pnl(C.parse('1'),C.parse('100'),C.parse('90'),C.parse('0'));
eq(C.fmt(loss.net,2),'-10,00','perdita -10,00 € con commissione 0');

if(failed){console.error(failed+' test non superati');process.exit(1)}
console.log('Tutti i test superati.');
