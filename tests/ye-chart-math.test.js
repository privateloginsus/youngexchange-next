// Test delle funzioni pure del grafico (node tests/ye-chart-math.test.js).
require('../ye-chart-math.js');
const M=globalThis.YE_CHART_MATH;
let failed=0;
const eq=(actual,expected,label)=>{
 const ok=JSON.stringify(actual)===JSON.stringify(expected);
 if(!ok)failed++;
 console.log((ok?'PASS':'FAIL')+' '+label+(ok?'':' → '+JSON.stringify(actual)+' (atteso '+JSON.stringify(expected)+')'));
};
const C=(t,o,h,l,c,v=1)=>({t,o,h,l,c,v});

eq(M.fromKrakenRest([1796180640,'55146.0','55155.9','55138.0','55155.9','55146.0','0.5',5]),{...C(1796180640,55146,55155.9,55138,55155.9,0.5),n:5},'REST: riga valida (con numero di scambi)');
eq(M.fromKrakenRest([1,'0','1','1','1','1','1',1]),null,'REST: prezzo zero scartato');
eq(M.fromKrakenWs({interval_begin:'2026-12-02T15:07:00.000000000Z',open:2,high:3,low:1,close:2.5,volume:4}),C(Date.parse('2026-12-02T15:07:00Z')/1000,2,3,1,2.5,4),'WS: nanosecondi gestiti');
eq(M.fromKrakenWs({open:1}),null,'WS: senza interval_begin scartato');
eq(M.fromPriceCandle({t:'2026-12-02T15:07:00Z',o:'2',h:'3',l:'1',c:'2.5',n:12}),{...C(Date.parse('2026-12-02T15:07:00Z')/1000,2,3,1,2.5,null),n:12},'RPC: timestamptz e OHLC senza volume');
eq(M.fromPriceCandle({t:'non valida',o:2,h:3,l:1,c:2}),null,'RPC: timestamp non valido scartato');
eq(M.fromCoinGecko([60000,1,2,0.5,1.5]),C(60,1,2,0.5,1.5,0),'CoinGecko: ms → s, volume 0');

const a=[];
eq(M.upsert(a,C(60,1,1,1,1)),'append','upsert: prima candela');
eq(M.upsert(a,C(120,1,2,1,2)),'append','upsert: nuova candela');
eq(M.upsert(a,C(120,1,3,1,3)),'replace-last','upsert: aggiorna ultima');
eq(M.upsert(a,C(60,5,5,5,5)),'insert','upsert: sostituisce nel passato');
eq(M.upsert(a,C(90,9,9,9,9)),'insert','upsert: inserisce nel mezzo');
eq(a.map(x=>x.t),[60,90,120],'upsert: ordine temporale');

const last=C(120,10,12,9,11,7);
eq(M.candleFromPrice(last,13,179000,60),C(120,10,13,9,13,7),'prezzo aggiorna massimo e chiusura');
eq(M.candleFromPrice(last,8,179000,60),C(120,10,12,8,8,7),'prezzo aggiorna minimo e chiusura');
eq(M.candleFromPrice(last,14,180000,60),C(180,14,14,14,14,null),'nuovo intervallo apre una candela senza volume inventato');
eq(M.candleFromPrice(last,14,119000,60),null,'prezzo precedente non altera lo storico');
eq(M.candleFromPrice(last,null,180000,60),null,'prezzo mancante non diventa zero');
eq(M.candleFromPrice(null,14,180000,60),C(180,14,14,14,14,null),'prezzo valido anche senza storico');

const ha=M.heikinAshi([C(1,10,12,9,11),C(2,11,13,10,12)]);
eq([ha[0].o,ha[0].c],[10.5,10.5],'Heikin Ashi: prima candela');
eq([ha[1].o,ha[1].c,ha[1].h,ha[1].l],[10.5,11.5,13,10],'Heikin Ashi: seconda candela');

eq(M.sma([C(1,0,0,0,1),C(2,0,0,0,2),C(3,0,0,0,3),C(4,0,0,0,4)],3).map(p=>p.value),[2,3],'SMA 3');
eq(M.ema([C(1,0,0,0,1),C(2,0,0,0,2),C(3,0,0,0,3),C(4,0,0,0,4)],3).map(p=>p.value),[2,3],'EMA 3 (k=0.5)');
eq(M.ema([C(1,1,1,1,1)],3),[],'EMA: dati insufficienti');

eq(M.decimalsOf([C(1,55146.7,55150,55100,55120)]),2,'Decimali: BTC → 2');
eq(M.decimalsOf([C(1,0.9204,0.9205,0.9201,0.92)]),4,'Decimali: stablecoin → 4');
eq([0,1,2,3,4,5,6,9].map(M.backoffDelay),[1000,2000,4000,8000,16000,30000,30000,30000],'Backoff 1s…30s');

if(failed){console.log('\n'+failed+' test falliti');process.exit(1)}
console.log('\nTutti i test superati');
