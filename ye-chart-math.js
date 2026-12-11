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
 if(!r||typeof r.t!=='string')return null;
 const t=Math.floor(Date.parse(r.t)/1000),o=Number(r.o),h=Number(r.h),l=Number(r.l),c=Number(r.c),n=Number(r.n);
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
 if(last&&t===last.t)return {...last,h:Math.max(last.h,rate),l:Math.min(last.l,rate),c:rate};
 return {t,o:rate,h:rate,l:rate,c:rate,v:null};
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

// ---------- Qualità delle serie: una sola fonte, continua, senza anomalie ----------
// Soglie (frazioni): candele minime per fonte, buchi ammessi, continuità apertura,
// ombre anomale rispetto alla mediana di 5 candele, salto senza dati, salto del tick live.
const LIMITS={server:40,kraken:60,line:500,gaps:.3,cont:.05,wick:.12,jump:.15,tick:.10,maxFill:5000};

function median(a){const s=a.slice().sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2}
const rel=(a,b)=>Math.abs(a-b)/b;
const flat=(t,p,v)=>({t,o:p,h:p,l:p,c:p,v:v==null?null:0,n:0,filled:true});

// Riempie gli intervalli senza dati con candele piatte alla chiusura precedente,
// anche fino all'intervallo corrente (untilT). Le candele senza scambi (n=0)
// contano come buchi. Le righe devono essere ordinate.
function fillGaps(rows,step,untilT){
 const out=[],afterGap=new Set();let filled=0;
 for(const r of rows){
  const prev=out[out.length-1];
  if(prev){
   if(r.t<=prev.t)continue;
   const missing=Math.round((r.t-prev.t)/step)-1;
   if(missing>LIMITS.maxFill)return null;
   for(let k=1;k<=missing;k++){out.push(flat(prev.t+k*step,prev.c,prev.v));filled++}
   if(missing>0)afterGap.add(r.t);
  }
  // Intervallo senza scambi (n=0, es. Kraken poco liquido): è un buco già piatto.
  if(r.n===0){out.push({...r,o:r.c,h:r.c,l:r.c,filled:true});filled++}
  else out.push({...r});
 }
 const last=out[out.length-1];
 if(last&&untilT!=null&&untilT>last.t){
  const missing=Math.round((untilT-last.t)/step);
  if(missing>LIMITS.maxFill)return null;
  for(let k=1;k<=missing;k++){out.push(flat(last.t+k*step,last.c,last.v));filled++}
 }
 return{rows:out,filled,afterGap};
}

// Taglia ombre (e aperture) che si discostano oltre il 12% dalla mediana delle
// chiusure delle 5 candele vicine, portandole al valore plausibile più vicino.
function clipAnomalies(rows){
 let clipped=0;
 for(let i=0;i<rows.length;i++){
  const r=rows[i],win=rows.slice(Math.max(0,i-2),i+3);
  if(win.length<3)continue;
  const med=median(win.map(x=>x.c)),hiCap=med*(1+LIMITS.wick),loCap=med*(1-LIMITS.wick);
  const others=win.filter(x=>x!==r);
  let hit=false;
  if(i>0&&rel(r.o,med)>LIMITS.wick&&rel(r.o,rows[i-1].c)>LIMITS.cont){r.o=rows[i-1].c;hit=true}
  if(r.h>hiCap){const near=Math.min(hiCap,Math.max(...others.map(x=>x.h)));const h=Math.max(r.o,r.c,near);if(h<r.h){r.h=h;hit=true}}
  if(r.l<loCap){const near=Math.max(loCap,Math.min(...others.map(x=>x.l)));const l=Math.min(r.o,r.c,near);if(l>r.l){r.l=l;hit=true}}
  r.h=Math.max(r.h,r.o,r.c);r.l=Math.min(r.l,r.o,r.c);
  if(hit)clipped++;
 }
 return clipped;
}

// Apertura uguale alla chiusura precedente quando la differenza è sotto il 5%.
function joinOpens(rows){
 for(let i=1;i<rows.length;i++){
  const r=rows[i],pc=rows[i-1].c;
  if(r.o!==pc&&rel(r.o,pc)<LIMITS.cont){r.o=pc;r.h=Math.max(r.h,pc);r.l=Math.min(r.l,pc)}
 }
}

// Salto oltre il 15% in una sola candela senza dati intermedi (una sola
// osservazione, oppure subito dopo un buco).
function findJump(rows,afterGap){
 for(let i=1;i<rows.length;i++){
  const r=rows[i],p=rows[i-1];
  if(rel(r.c,p.c)<=LIMITS.jump&&rel(r.o,p.c)<=LIMITS.jump)continue;
  if((r.n!=null&&r.n<=1)||p.filled||afterGap.has(r.t))return r.t;
 }
 return null;
}

// Candele pronte da disegnare oppure motivo del rifiuto: 'short' | 'gaps' | 'jump'.
function prepareCandles(input,step,{min=LIMITS.server,now=null}={}){
 const rows=(input||[]).filter(Boolean).slice().sort((a,b)=>a.t-b.t);
 if(rows.length<min)return{ok:false,reason:'short',count:rows.length};
 const untilT=now==null?null:Math.floor(now/1000/step)*step;
 const f=fillGaps(rows,step,untilT);
 if(!f||f.filled/f.rows.length>=LIMITS.gaps)return{ok:false,reason:'gaps',count:rows.length,filled:f?f.filled:null};
 // Prima le aperture collegate, poi il taglio delle ombre sui valori definitivi.
 joinOpens(f.rows);
 const clipped=clipAnomalies(f.rows);
 if(findJump(f.rows,f.afterGap)!=null)return{ok:false,reason:'jump',count:rows.length,filled:f.filled,clipped};
 return{ok:true,rows:f.rows,count:f.rows.length,filled:f.filled,clipped};
}

// Vista Linea: chiusure in ordine; un picco isolato (oltre il 12% dalla mediana
// delle 5 vicine) è riportato alla mediana.
function prepareLine(input){
 const rows=[];
 for(const r of (input||[]).filter(Boolean).slice().sort((a,b)=>a.t-b.t))if(!rows.length||r.t>rows[rows.length-1].t)rows.push({...r});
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

// Ordine delle fonti, mai mescolate: (a) ye_price_candles con almeno 40 candele,
// (b) Kraken con almeno 60 candele, (c) Linea con ye_price_candles a 1 minuto.
// get = {server, kraken, line}: funzioni asincrone (kraken null se la coppia EUR manca).
async function pickSeries(get,step,{now=Date.now(),cancelled=()=>false}={}){
 const tried=[];let lastError=null;
 const attempt=async(name,fetcher,min)=>{
  if(!fetcher)return null;
  let rows;
  try{rows=await fetcher()}catch(e){if(cancelled())return null;lastError=e;tried.push({source:name,reason:'error',error:e});return null}
  if(cancelled())return null;
  const r=prepareCandles(rows,step,{min,now});
  tried.push({source:name,reason:r.ok?'ok':r.reason,count:r.count});
  return r.ok?{source:name,step,...r}:null;
 };
 const a=await attempt('rpc',get.server,LIMITS.server);if(a||cancelled())return a?{...a,tried}:null;
 const b=await attempt('kraken',get.kraken,LIMITS.kraken);if(b||cancelled())return b?{...b,tried}:null;
 let pts;
 try{pts=await get.line()}catch(e){if(cancelled())return null;throw lastError&&!tried.some(t=>t.reason!=='error')?lastError:e}
 if(cancelled())return null;
 const L=prepareLine(pts);
 return{source:'line',step:60,rows:L.rows,count:L.count,filled:0,clipped:L.clipped,tried,
  note:tried.some(t=>t.reason==='jump')?'Dati insufficienti':null};
}

// Tick live: aggiorna solo massimo, minimo e chiusura dell'ultima candela; un nuovo
// intervallo apre alla chiusura precedente (gli intervalli saltati diventano piatti).
// Oltre il 10% dall'ultima chiusura il tick non è disegnato: {reload:true}.
function applyTick(arr,rate,atMs,step){
 if(!(rate>0)||!num(rate)||!num(atMs)||!(step>0))return{changed:null};
 const t=Math.floor(atMs/1000/step)*step,last=arr[arr.length-1];
 if(!last){arr.push({t,o:rate,h:rate,l:rate,c:rate,v:null});return{changed:t}}
 if(t<last.t)return{changed:null};
 if(rel(rate,last.c)>LIMITS.tick)return{changed:null,reload:true};
 if(t===last.t){arr[arr.length-1]={...last,h:Math.max(last.h,rate),l:Math.min(last.l,rate),c:rate};return{changed:t}}
 const missing=Math.min(LIMITS.maxFill,Math.round((t-last.t)/step)-1);
 for(let k=1;k<=missing;k++)arr.push(flat(last.t+k*step,last.c,last.v));
 arr.push({t,o:last.c,h:Math.max(last.c,rate),l:Math.min(last.c,rate),c:rate,v:last.v==null?null:0});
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
 for(let i=1;i<rows.length;i++){
  const r=rows[i],p=rows[i-1];
  if(!line&&r.t-p.t!==step){problems.push('spazio a '+r.t);continue}
  if(line)continue;
  if(r.o!==p.c&&rel(r.o,p.c)<LIMITS.cont)problems.push('apertura scollegata a '+r.t);
  if(rel(r.c,p.c)>LIMITS.jump&&((r.n!=null&&r.n<=1)||p.filled))problems.push('salto a '+r.t);
 }
 for(let i=0;i<rows.length;i++){
  const win=rows.slice(Math.max(0,i-2),i+3);if(win.length<3)continue;
  const med=median(win.map(x=>x.c)),r=rows[i];
  if(line){if(win.length===5&&rel(r.c,med)>LIMITS.wick)problems.push('picco a '+r.t);continue}
  if(r.h>Math.max(r.o,r.c,med*(1+LIMITS.wick))*(1+1e-9)||r.l<Math.min(r.o,r.c,med*(1-LIMITS.wick))*(1-1e-9))problems.push('ombra anomala a '+r.t);
 }
 return problems;
}

const api={fromKrakenRest,fromKrakenWs,fromPriceCandle,fromCoinGecko,upsert,candleFromPrice,heikinAshi,sma,ema,decimalsOf,backoffDelay,
 LIMITS,median,fillGaps,clipAnomalies,prepareCandles,prepareLine,pickSeries,applyTick,verifySeries,robustRange};
root.YE_CHART_MATH=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
