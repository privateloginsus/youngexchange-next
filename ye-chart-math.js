// ============================================================================
// Grafico "Analisi dei mercati" — funzioni pure. YoungExchange.
// Nessun dato inventato: trasformano soltanto candele reali già scaricate
// (Kraken REST, RPC ye_price_candles e prezzi ye_prices).
// Candela: {t: secondi UTC, o, h, l, c, v, n = osservazioni/scambi se noti}.
// Testate da tests/ye-chart-math.test.js e tests/ye-chart-quality.test.js.
// ============================================================================
(function(root){
'use strict';

const num=Number.isFinite;

// Riga REST Kraken [time,o,h,l,c,vwap,volume,count] → candela. null se non valida.
function fromKrakenRest(x){
 if(!Array.isArray(x))return null;
 const t=Number(x[0]),o=Number(x[1]),h=Number(x[2]),l=Number(x[3]),c=Number(x[4]),v=Number(x[6]),n=Number(x[7]);
 if(![t,o,h,l,c].every(num)||o<=0||h<=0||l<=0||c<=0)return null;
 const r={t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v:num(v)&&v>0?v:0};
 if(num(n))r.n=n;
 return r;
}

// Messaggio WebSocket v2 canale "ohlc" → candela. interval_begin porta nanosecondi:
// si tolgono le frazioni prima del parsing.
function fromKrakenWs(d){
 if(!d||typeof d.interval_begin!=='string')return null;
 const t=Date.parse(d.interval_begin.replace(/\.\d+Z$/,'Z'))/1000;
 const o=Number(d.open),h=Number(d.high),l=Number(d.low),c=Number(d.close),v=Number(d.volume);
 if(![t,o,h,l,c].every(num)||o<=0||h<=0||l<=0||c<=0)return null;
 return{t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v:num(v)&&v>0?v:0};
}

// RPC ye_price_candles: timestamptz e OHLC senza volumi.
function fromPriceCandle(r){
 if(!r||r.t==null)return null;
 const raw=typeof r.t==='number'?r.t:Date.parse(r.t)/1000;
 const t=Math.floor(raw>=1e11?raw/1000:raw),o=Number(r.o),h=Number(r.h),l=Number(r.l),c=Number(r.c),n=Number(r.n);
 if(![t,o,h,l,c].every(num)||o<=0||h<=0||l<=0||c<=0)return null;
 const out={t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v:null};
 if(r.n!=null&&num(n))out.n=n;
 return out;
}

// CoinGecko /ohlc: [ms,o,h,l,c], senza volumi.
function fromCoinGecko(x){
 if(!Array.isArray(x))return null;
 const t=Math.floor(Number(x[0])/1000),o=Number(x[1]),h=Number(x[2]),l=Number(x[3]),c=Number(x[4]);
 if(![t,o,h,l,c].every(num)||o<=0||h<=0||l<=0||c<=0)return null;
 return{t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v:0};
}

// Inserisce o sostituisce una candela in un array ordinato per tempo.
// Restituisce 'append' (in coda, nuova), 'replace-last' (ultima aggiornata)
// oppure 'insert' (qualsiasi modifica nel passato: richiede ridisegno completo).
function upsert(arr,c){
 const n=arr.length;
 if(!n||c.t>arr[n-1].t){arr.push(c);return'append'}
 if(c.t===arr[n-1].t){arr[n-1]=c;return'replace-last'}
 let lo=0,hi=n-1;
 while(lo<=hi){const m=(lo+hi)>>1;if(arr[m].t===c.t){arr[m]=c;return'insert'}if(arr[m].t<c.t)lo=m+1;else hi=m-1}
 arr.splice(lo,0,c);return'insert';
}

// Il prezzo è un'osservazione, non un volume di scambi.
function candleFromPrice(last,rate,at,step){
 if(!(rate>0)||!num(rate)||!num(at)||!(step>0))return null;
 const t=Math.floor(at/1000/step)*step;
 if(last&&t<last.t)return null;
 const point={t:at/1000,o:rate,h:rate,l:rate,c:rate,v:null};
 return buildCandles(last&&t===last.t?[last,point]:[point],step).rows[0];
}

function heikinAshi(rows){
 const out=[];let po=0,pc=0;
 rows.forEach((r,i)=>{
  const c=(r.o+r.h+r.l+r.c)/4,o=i?(po+pc)/2:(r.o+r.c)/2;
  out.push({t:r.t,o,h:Math.max(r.h,o,c),l:Math.min(r.l,o,c),c,v:r.v});po=o;pc=c;
 });
 return out;
}

// Media mobile semplice: un punto per candela a partire dalla n-esima.
function sma(rows,n){
 const out=[];let sum=0;
 for(let i=0;i<rows.length;i++){
  sum+=rows[i].c;if(i>=n)sum-=rows[i-n].c;
  if(i>=n-1)out.push({t:rows[i].t,value:sum/n});
 }
 return out;
}

// Media mobile esponenziale, inizializzata con la media semplice delle prime n.
function ema(rows,n){
 const out=[];if(rows.length<n)return out;
 const k=2/(n+1);let prev=0;
 for(let i=0;i<n;i++)prev+=rows[i].c;prev/=n;
 out.push({t:rows[n-1].t,value:prev});
 for(let i=n;i<rows.length;i++){prev=rows[i].c*k+prev*(1-k);out.push({t:rows[i].t,value:prev})}
 return out;
}

// Decimali realmente presenti nei prezzi (min 2, max 8) per formattare gli assi.
function decimalsOf(rows){
 let d=2;
 for(const r of rows.slice(-200))for(const v of [r.o,r.h,r.l,r.c]){
  const s=v.toFixed(8).replace(/0+$/,'');const i=s.indexOf('.');
  if(i>=0)d=Math.max(d,s.length-i-1);
 }
 return Math.min(8,d);
}

// Attesa di riconnessione: 1s, 2s, 4s … fino a 30s.
function backoffDelay(attempt){return Math.min(30000,1000*Math.pow(2,Math.max(0,attempt)))}

// ---------- Qualità delle serie: una sola fonte, senza anomalie isolate ----------
const LIMITS={server:40,kraken:150,krakenDrift:.01,line:500,gaps:.3,cont:.05,wick:.12,jump:.15,tick:.10,lead:.03,maxFill:3};

function median(a){const s=a.slice().sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2}
const rel=(a,b)=>Math.abs(a-b)/b;
const flat=(t,p,v)=>({t,o:p,h:p,l:p,c:p,v:v==null?null:0,n:0,filled:true});

// Riempie solo buchi brevi con candele piatte alla chiusura precedente.
function fillGaps(rows,step,untilT){
 const out=[],afterGap=new Set();let filled=0;
 for(const r of rows){
  const prev=out[out.length-1];
  if(prev){
   if(r.t<=prev.t)continue;
   const missing=Math.round((r.t-prev.t)/step)-1;
   if(missing>0&&missing<=LIMITS.maxFill){
    for(let k=1;k<=missing;k++){out.push(flat(prev.t+k*step,prev.c,prev.v));filled++}
    afterGap.add(r.t);
   }
  }
  out.push({...r});
 }
 const last=out[out.length-1];
 if(last&&untilT!=null&&untilT>last.t){
  const missing=Math.round((untilT-last.t)/step);
  if(missing<=LIMITS.maxFill)for(let k=1;k<=missing;k++){out.push(flat(last.t+k*step,last.c,last.v));filled++}
 }
 return{rows:out,filled,afterGap};
}

// Aggrega gli OHLC per bucket, colma i buchi brevi e filtra i picchi isolati.
function buildCandles(input,step,{stable=false,diagnostic=null}={}){
 if(!(step>0))throw new RangeError('Intervallo candele non valido');
 const sorted=(input||[]).filter(Boolean).map(r=>{
  const t=Number(r.t),seconds=t>=1e11?t/1000:t;
  return {...r,t:seconds};
 }).filter(r=>num(r.t)&&[r.o,r.h,r.l,r.c].every(v=>num(v)&&v>0)).sort((a,b)=>a.t-b.t);
 const rows=[];
 for(const r of sorted){
  const t=Math.floor(r.t/step)*step,last=rows[rows.length-1];
  if(last&&last.t===t){
   last.h=Math.max(last.h,r.h);last.l=Math.min(last.l,r.l);last.c=r.c;
  }else rows.push({...r,t,h:Math.max(r.h,r.o,r.c),l:Math.min(r.l,r.o,r.c)});
 }
 if(diagnostic)diagnostic('normalizzati',rows);
 const f=fillGaps(rows,step);
 if(diagnostic)diagnostic('riempimento buchi',f.rows);
 const threshold=stable?.01:.06,original=f.rows.map(r=>({...r}));
 let clipped=0;
 for(let i=1;i<original.length-1;i++){
  const a=original[i-1],r=original[i],b=original[i+1];
  if(a.filled||b.filled||r.filled||r.t-a.t!==step||b.t-r.t!==step||rel(a.c,b.c)>threshold/2)continue;
  const reference=(a.c+b.c)/2,target=f.rows[i];
  if(rel(r.c,reference)>threshold){
   target.o=target.h=target.l=target.c=a.c;target.filtered=true;clipped++;continue;
  }
  let changed=false;
  if(r.h>reference*(1+threshold)&&r.h>Math.max(a.h,b.h)*(1+threshold/2)){target.h=Math.max(target.o,target.c,a.h,b.h);changed=true}
  if(r.l<reference*(1-threshold)&&r.l<Math.min(a.l,b.l)*(1-threshold/2)){target.l=Math.min(target.o,target.c,a.l,b.l);changed=true}
  if(changed)clipped++;
 }
 if(diagnostic)diagnostic('filtro anomalie',f.rows);
 return{rows:f.rows,observed:rows.length,filled:f.filled,clipped};
}

function prepareCandles(input,step,{min=LIMITS.server,stable=false,diagnostic=null}={}){
 const result=buildCandles(input,step,{stable,diagnostic});
 if(result.observed<min)return{ok:false,reason:'short',count:result.observed,...result};
 return{ok:true,count:result.rows.length,trimmed:0,...result};
}

// Vista Linea (punti a 1 minuto): chiusure in ordine; un picco isolato (oltre il 12% dalla mediana
// delle 5 vicine) è riportato alla mediana.
function prepareLine(input,{stable=false}={}){
 let rows=buildCandles(input,60,{stable}).rows;
 // Punti iniziali isolati (dopo di loro un intervallo vuoto e un salto oltre il 3%).
 while(rows.length>1&&rows[1].t-rows[0].t>90&&rel(rows[1].c,rows[0].c)>LIMITS.lead)rows=rows.slice(1);
 let clipped=0;
 const closes=rows.map(r=>r.c);
 for(let i=0;i<rows.length;i++){
  const win=closes.slice(Math.max(0,i-2),i+3);
  if(win.length<5)continue;
  const med=median(win);
  if(rel(closes[i],med)>LIMITS.wick){const r=rows[i];r.c=r.o=r.h=r.l=med;clipped++}
 }
 return{rows,count:rows.length,clipped};
}

// Fonte unica per grafico. Kraken e ye_price_candles sono caricati in parallelo:
// (1) Kraken se ha almeno 150 candele valide e l'ultima chiusura dista meno dell'1%
//     dal prezzo server ye_prices;
// (2) altrimenti ye_price_candles con almeno 40 candele;
// (3) altrimenti Linea con ye_price_candles a 1 minuto.
// get = {server, kraken (null se la coppia EUR manca), line, price (prezzo server o null)}.
async function pickSeries(get,step,{now=Date.now(),cancelled=()=>false,stable=false,diagnostic=null}={}){
 const tried=[];
 const load=fetcher=>fetcher?Promise.resolve().then(fetcher).then(rows=>({rows}),error=>({error})):Promise.resolve(null);
 const [srv,kr]=await Promise.all([load(get.server),load(get.kraken)]);
 if(cancelled())return null;
 let serverPrice=get.price?Number(get.price()):NaN,server=null,kraken=null;
 if(srv&&srv.rows){
  server=prepareCandles(srv.rows,step,{min:LIMITS.server,stable,diagnostic});
 }
 if(kr&&kr.rows){
  const last=kr.rows.length?kr.rows.reduce((a,b)=>b.t>a.t?b:a):null;
  const drift=last&&serverPrice>0?rel(last.c,serverPrice):null;
  const r=prepareCandles(kr.rows,step,{min:LIMITS.kraken,stable});
  if(r.ok&&drift!=null&&drift<=LIMITS.krakenDrift)kraken=r;
  tried.push({source:'kraken',reason:!r.ok?r.reason:drift==null?'price':drift>LIMITS.krakenDrift?'drift':'ok',count:r.count,drift});
 }else if(kr&&kr.error)tried.push({source:'kraken',reason:'error',error:kr.error});
 if(kraken)return{source:'kraken',step,...kraken,tried};
 if(server)tried.push({source:'rpc',reason:server.ok?'ok':server.reason,count:server.count});
 else if(srv&&srv.error)tried.push({source:'rpc',reason:'error',error:srv.error});
 if(server&&server.ok)return{source:'rpc',step,...server,tried};
 let pts;
 try{pts=await get.line()}catch(e){if(cancelled())return null;throw srv&&srv.error&&!(kr&&kr.rows)?srv.error:e}
 if(cancelled())return null;
 const L=prepareLine(pts,{stable});
 return{source:'line',step:60,rows:L.rows,count:L.count,filled:0,clipped:L.clipped,tried,
  note:tried.some(t=>t.reason==='jump')?'Dati insufficienti':null};
}

// Tick live: aggiorna l'ultima candela o apre un nuovo bucket al primo prezzo.
// Oltre il 10% dall'ultima chiusura il tick non è disegnato: {reload:true}.
function applyTick(arr,rate,atMs,step){
 if(!(rate>0)||!num(rate)||!num(atMs)||!(step>0))return{changed:null};
 const t=Math.floor(atMs/1000/step)*step,last=arr[arr.length-1];
 const point={t:atMs/1000,o:rate,h:rate,l:rate,c:rate,v:null};
 if(!last){arr.push(buildCandles([point],step).rows[0]);return{changed:t}}
 if(t<last.t)return{changed:null};
 if(rel(rate,last.c)>LIMITS.tick)return{changed:null,reload:true};
 if(t===last.t){arr[arr.length-1]=buildCandles([last,point],step).rows[0];return{changed:t}}
 const gap=Math.round((t-last.t)/step)-1,missing=gap<=LIMITS.maxFill?gap:0;
 for(let k=1;k<=missing;k++)arr.push(flat(last.t+k*step,last.c,last.v));
 arr.push(buildCandles([point],step).rows[0]);
 return{changed:missing>0?last.t+step:t};
}

// Scala dei prezzi senza picchi isolati: corpi delle candele più le ombre entro
// 3 volte l'escursione tipica (mediana di massimo-minimo, almeno lo 0,2% del prezzo).
function robustRange(rows){
 const list=(rows||[]).filter(r=>r&&num(r.h)&&num(r.l));
 if(!list.length)return null;
 const spans=list.map(r=>r.h-r.l).filter(v=>v>0),typ=spans.length?median(spans):0;
 let min=Infinity,max=-Infinity;
 for(const r of list){
  const bl=Math.min(r.o,r.c),bh=Math.max(r.o,r.c),pad=Math.max(typ*3,bh*.002);
  min=Math.min(min,Math.max(r.l,bl-pad));max=Math.max(max,Math.min(r.h,bh+pad));
 }
 return{min,max};
}

// Controllo di una serie già pronta: elenco dei problemi trovati (vuoto = OK).
function verifySeries(rows,step,{line=false}={}){
 const problems=[];
 for(let i=0;i<rows.length;i++){
   const r=rows[i],p=rows[i-1];
   if((p&&r.t<=p.t)||(!line&&r.t%step!==0))problems.push('tempo non valido a '+r.t);
   if(![r.o,r.h,r.l,r.c].every(v=>num(v)&&v>0)||r.h<Math.max(r.o,r.c)||r.l>Math.min(r.o,r.c))problems.push('OHLC non valido a '+r.t);
 }
 return problems;
}

const api={fromKrakenRest,fromKrakenWs,fromPriceCandle,fromCoinGecko,upsert,candleFromPrice,heikinAshi,sma,ema,decimalsOf,backoffDelay,
 LIMITS,median,fillGaps,buildCandles,prepareCandles,prepareLine,pickSeries,applyTick,verifySeries,robustRange};
root.YE_CHART_MATH=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
