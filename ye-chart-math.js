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
function indicatorSegments(rows,step){
 const real=(rows||[]).filter(r=>r&&!r.filled),segments=[];let segment=[];
 for(const r of real){
  const prev=segment[segment.length-1],gap=prev?Math.round((r.t-prev.t)/step)-1:0;
  if(prev&&gap>LIMITS.maxFill){segments.push(segment);segment=[]}
  segment.push(r);
 }
 if(segment.length)segments.push(segment);
 return segments;
}
function indicatorPoints(rows,n,step,average){
 const real=(rows||[]).filter(r=>r&&!r.filled),times=new Map(real.map(r=>[r.t,r]));
 if(!(step>0)){
  const deltas=real.slice(1).map((r,i)=>r.t-real[i].t).filter(v=>v>0);
  step=deltas.length?median(deltas):1;
 }
 const out=[];let previous=null;
 for(const segment of indicatorSegments(real,step)){
  if(previous&&segment[0].t-previous.t>step*(LIMITS.maxFill+1))out.push({t:previous.t+step});
  out.push(...average(segment,n));
  previous=segment[segment.length-1];
 }
 return out.filter((p,i)=>!i||p.t>out[i-1].t);
}
// Le medie ignorano candele di riempimento e si interrompono sui buchi lunghi.
function sma(rows,n,step){
 return indicatorPoints(rows,n,step,segment=>{
  const out=[];let sum=0;
  for(let i=0;i<segment.length;i++){
   sum+=segment[i].c;if(i>=n)sum-=segment[i-n].c;
   if(i>=n-1)out.push({t:segment[i].t,value:sum/n});
  }
  return out;
 });
}

// Media mobile esponenziale, inizializzata con la media semplice delle prime n.
function ema(rows,n,step){
 return indicatorPoints(rows,n,step,segment=>{
  const out=[];if(segment.length<n)return out;
  const k=2/(n+1);let prev=0;
  for(let i=0;i<n;i++)prev+=segment[i].c;prev/=n;
  out.push({t:segment[n-1].t,value:prev});
  for(let i=n;i<segment.length;i++){prev=segment[i].c*k+prev*(1-k);out.push({t:segment[i].t,value:prev})}
  return out;
 });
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

// Riempie solo i buchi fino a tre intervalli; i buchi più lunghi restano vuoti.
function fillGaps(rows,step,untilT,blocked=new Set()){
 const out=[],afterGap=new Set();let filled=0;
 for(const r of rows){
  const prev=out[out.length-1];
  if(prev){
   if(r.t<=prev.t)continue;
   const missing=Math.round((r.t-prev.t)/step)-1;
   if(missing>0&&missing<=LIMITS.maxFill){
    let containsRejected=false;
    for(let k=1;k<=missing;k++)if(blocked.has(prev.t+k*step))containsRejected=true;
    if(!containsRejected){
     for(let k=1;k<=missing;k++){out.push(flat(prev.t+k*step,prev.c,prev.v));filled++}
     afterGap.add(r.t);
    }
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
function filterOutliers(rows,stable){
 const threshold=stable?.005:.05,keep=new Set(rows),filtered=[];
 for(let i=stable?0:5;i<(stable?rows.length:rows.length-5);i++){
  const neighbors=rows.slice(Math.max(0,i-5),i).concat(rows.slice(i+1,i+6));
  if(neighbors.length<2)continue;
  const reference=median(neighbors.map(r=>r.c)),row=rows[i];
  if(row.h>reference*(1+threshold)||row.l<reference*(1-threshold)){
   keep.delete(row);filtered.push(row);
  }
 }
 return{rows:rows.filter(r=>keep.has(r)),filtered};
}

// Normalizza, aggrega, filtra anomalie e riempie solo buchi brevi.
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
   if(last.v!=null&&r.v!=null)last.v+=r.v;else if(r.v!=null)last.v=r.v;
  }else rows.push({...r,t,h:Math.max(r.h,r.o,r.c),l:Math.min(r.l,r.o,r.c)});
 }
 if(diagnostic)diagnostic('normalizzati',rows);
 const filtered=filterOutliers(rows,stable);
 if(diagnostic)diagnostic('filtro anomalie',filtered.rows);
 const f=fillGaps(filtered.rows,step,null,new Set(filtered.filtered.map(r=>r.t)));
 if(diagnostic)diagnostic('riempimento buchi',f.rows);
 return{rows:f.rows,observed:filtered.rows.length,filled:f.filled,clipped:filtered.filtered.length,filtered:filtered.filtered.length};
}

function prepareCandles(input,step,{min=LIMITS.server,stable=false,diagnostic=null}={}){
 const result=buildCandles(input,step,{stable,diagnostic});
 if(result.observed<min)return{ok:false,reason:'short',count:result.observed,...result};
 return{ok:true,count:result.rows.length,trimmed:0,...result};
}

// Vista Linea: usa lo stesso bucket, filtro anomalie e gestione buchi delle candele.
function prepareLine(input,{stable=false}={}){
 const result=buildCandles(input,60,{stable});
 return{rows:result.rows,count:result.rows.length,clipped:result.filtered,filtered:result.filtered};
}

// Fonte unica per grafico. Kraken e ye_price_candles sono caricati in parallelo:
// (1) Kraken se ha almeno 150 candele valide e l'ultima chiusura dista meno dell'1%
//     dal prezzo server ye_prices; per stablecoin preferisce il server se più aggiornato;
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
  const stale=stable&&r.ok&&server&&server.ok&&server.rows[server.rows.length-1].t>r.rows[r.rows.length-1].t+step;
  if(r.ok&&drift!=null&&drift<=LIMITS.krakenDrift&&!stale)kraken=r;
  tried.push({source:'kraken',reason:!r.ok?r.reason:drift==null?'price':drift>LIMITS.krakenDrift?'drift':stale?'stale':'ok',count:r.count,drift});
 }else if(kr&&kr.error)tried.push({source:'kraken',reason:'error',error:kr.error});
 if(kraken)return{source:'kraken',step,...kraken,tried};
 if(server)tried.push({source:'rpc',reason:server.ok?'ok':server.reason,count:server.count});
 else if(srv&&srv.error)tried.push({source:'rpc',reason:'error',error:srv.error});
 if(server&&server.ok)return{source:'rpc',step,...server,tried};
 let pts;
 try{pts=await get.line()}catch(e){if(cancelled())return null;throw srv&&srv.error&&!(kr&&kr.rows)?srv.error:e}
 if(cancelled())return null;
 const L=prepareLine(pts,{stable});
 return{source:'line',step:60,rows:L.rows,count:L.count,filled:L.rows.filter(r=>r.filled).length,clipped:L.clipped,filtered:L.filtered,tried,
  note:tried.some(t=>t.reason==='jump')?'Dati insufficienti':null};
}

// Tick live: aggiorna l'ultima candela o apre un nuovo bucket al primo prezzo.
// Oltre il 10% dall'ultima chiusura il tick non è disegnato: {reload:true}.
function applyTick(arr,rate,atMs,step,{stable=false}={}){
 if(!(rate>0)||!num(rate)||!num(atMs)||!(step>0))return{changed:null};
 const t=Math.floor(atMs/1000/step)*step,last=arr[arr.length-1];
 const point={t:atMs/1000,o:rate,h:rate,l:rate,c:rate,v:null};
 if(!last){arr.push(buildCandles([point],step).rows[0]);return{changed:t}}
 if(t<last.t)return{changed:null};
 if(stable){
  const neighbors=arr.filter(r=>!r.filled&&r.t<t).slice(-10);
  if(neighbors.length>=2&&rel(rate,median(neighbors.map(r=>r.c)))>.005)return{changed:null,reload:true};
 }
 if(rel(rate,last.c)>LIMITS.tick)return{changed:null,reload:true};
 if(t===last.t){arr[arr.length-1]=buildCandles([last,point],step).rows[0];return{changed:t}}
 const gap=Math.round((t-last.t)/step)-1,missing=gap>0&&gap<=LIMITS.maxFill?gap:0;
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
   if((p&&r.t<=p.t)||(!line&&r.t%step!==0)||(!line&&p&&Math.abs((r.t-p.t)/step-Math.round((r.t-p.t)/step))>1e-8))problems.push('tempo non valido a '+r.t);
   if(![r.o,r.h,r.l,r.c].every(v=>num(v)&&v>0)||r.h<Math.max(r.o,r.c)||r.l>Math.min(r.o,r.c))problems.push('OHLC non valido a '+r.t);
   if(r.filled&&(!p||r.t-p.t!==step||i+1>=rows.length||rows[i+1].t-r.t!==step))problems.push('riempimento non valido a '+r.t);
 }
 return problems;
}

function maxGap(rows,step){
 let max=0;
 for(let i=1;i<(rows||[]).length;i++)max=Math.max(max,Math.max(0,Math.round((rows[i].t-rows[i-1].t)/step)-1));
 return max;
}

const api={fromKrakenRest,fromKrakenWs,fromPriceCandle,fromCoinGecko,upsert,candleFromPrice,heikinAshi,sma,ema,decimalsOf,backoffDelay,
 LIMITS,median,fillGaps,filterOutliers,buildCandles,prepareCandles,prepareLine,pickSeries,applyTick,verifySeries,maxGap,robustRange};
root.YE_CHART_MATH=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
