// ============================================================================
// Grafico "Analisi dei mercati" — funzioni pure. YoungExchange.
// Nessun dato inventato: trasformano soltanto candele reali già scaricate
// (Kraken REST, RPC ye_price_candles e prezzi ye_prices).
// Candela: {t: secondi UTC, o, h, l, c, v}. Testate da tests/ye-chart-math.test.js.
// ============================================================================
(function(root){
'use strict';

const num=Number.isFinite;

// Riga REST Kraken [time,o,h,l,c,vwap,volume,count] → candela. null se non valida.
function fromKrakenRest(x){
 if(!Array.isArray(x))return null;
 const t=Number(x[0]),o=Number(x[1]),h=Number(x[2]),l=Number(x[3]),c=Number(x[4]),v=Number(x[6]);
 if(![t,o,h,l,c].every(num)||o<=0||h<=0||l<=0||c<=0)return null;
 return{t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v:num(v)&&v>0?v:0};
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
 const t=Math.floor(Date.parse(r.t)/1000),o=Number(r.o),h=Number(r.h),l=Number(r.l),c=Number(r.c);
 if(![t,o,h,l,c].every(num)||o<=0||h<=0||l<=0||c<=0)return null;
 return{t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v:null};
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

const api={fromKrakenRest,fromKrakenWs,fromPriceCandle,fromCoinGecko,upsert,candleFromPrice,heikinAshi,sma,ema,decimalsOf,backoffDelay};
root.YE_CHART_MATH=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
