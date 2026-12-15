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
eq(M.fromPriceCandle({t:1796169600000,o:2,h:3,l:1,c:2}).t,1796169600,'RPC: timestamp millisecondi convertito in secondi');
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

{
 const start=1796169600,step=1800;
 const p=(t,c)=>({t,o:c,h:c,l:c,c,v:null});
 const raw=[p((start+40)*1000,101),p(start+10,100),p(start+10,100),p(start+step+2,102)];
 const built=M.buildCandles(raw,step);
 eq(built.rows.map(r=>[r.t,r.o,r.h,r.l,r.c]),[[start,100,101,100,101],[start+step,102,102,102,102]],'bucket, millisecondi, secondi e duplicati');
 const ticks=[];
 M.applyTick(ticks,100,(start+1)*1000,step);
 M.applyTick(ticks,101,(start+5)*1000,step);
 M.applyTick(ticks,99,(start+15)*1000,step);
 eq(ticks.map(r=>[r.t,r.o,r.h,r.l,r.c]),[[start,100,101,99,99]],'più tick nello stesso bucket');
 M.applyTick(ticks,100,(start+step+5)*1000,step);
 eq(ticks.map(r=>r.t),[start,start+step],'nuovo tick nel bucket successivo');
 const gaps=M.buildCandles([p(start,1),p(start+3*step,1),p(start+100*step,1)],step);
 eq(gaps.rows.map(r=>r.t),[start,start+step,start+2*step,start+3*step,start+100*step],'riempie solo buchi brevi');
 const spikes=M.buildCandles(Array.from({length:11},(_,i)=>p(start+i*step,i===5?1.02:1)),step,{stable:true});
 eq(spikes.rows.some(r=>r.t===start+5*step),false,'candela stablecoin oltre l’1% scartata con 5 vicini per lato');
 const peg=M.buildCandles(Array.from({length:11},(_,i)=>p(start+i*step,i===5?.945:.93)),step,{stable:true});
 eq(peg.rows.some(r=>r.t===start+5*step),false,'candela stablecoin isolata scartata');
 const spike=M.buildCandles(Array.from({length:11},(_,i)=>i===5?{...p(start+i*step,1),h:1.06}:p(start+i*step,1)),step);
 eq(spike.rows.some(r=>r.t===start+5*step),false,'massimo oltre il 5% scarta l’intera candela');
 const volatility=M.buildCandles([p(start,1),p(start+step,1.1),p(start+2*step,1.2)],step);
 eq(volatility.rows.map(r=>r.c),[1,1.1,1.2],'trend reale non filtrato');
 const old=JSON.stringify(raw);
 M.buildCandles(raw,step);
 eq(JSON.stringify(raw),old,'costruzione pura: dati originali invariati');
 const distant=[p(start,1)];
 M.applyTick(distant,1,(start+100*step)*1000,step);
 eq(distant.map(r=>r.t),[start,start+100*step],'tick dopo buco lungo senza candele in eccesso');
 const longGap=[p(start,1),p(start+step,2),p(start+10*step,3),p(start+11*step,4)];
 const ma=M.sma(longGap,2,step),ema=M.ema(longGap,2,step);
 eq(ma.filter(x=>x.value!=null).map(x=>x.t),[start+step,start+11*step],'MA usa candele reali e si azzera oltre un buco lungo');
 eq(ma.some(x=>x.t===start+2*step&&x.value==null),true,'MA interrompe la linea con whitespace nel buco');
 eq(ema.filter(x=>x.value!=null).map(x=>x.t),[start+step,start+11*step],'EMA usa segmenti reali senza attraversare buchi lunghi');
 const shortGap=M.buildCandles([p(start,1),p(start+2*step,3),p(start+3*step,4)],step);
 eq(shortGap.rows.filter(x=>x.filled).length,1,'riempie solo il bucket mancante entro 3 intervalli');
 eq(M.sma(shortGap.rows,2,step).some(x=>x.value!=null&&shortGap.rows.find(r=>r.t===x.t).filled),false,'le medie non usano candele di riempimento');
}

if(failed){console.log('\n'+failed+' test falliti');process.exit(1)}
console.log('\nTutti i test superati');
