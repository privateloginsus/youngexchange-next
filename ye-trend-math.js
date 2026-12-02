// ============================================================================
// Blocco "Andamento" — funzioni pure sulle serie storiche. YoungExchange.
// Nessun dato inventato: queste funzioni trasformano soltanto punti reali
// {t: millisecondi, v: valore} già scaricati dai provider (Kraken/CoinGecko).
// Testate da tests/ye-trend-math.test.js (node).
// ============================================================================
(function(root){
'use strict';

// Tiene solo i punti validi (numero finito, valore positivo) non più vecchi
// di fromTs, ordinati per tempo crescente.
function cleanSeries(pts,fromTs){
 return (Array.isArray(pts)?pts:[])
  .filter(p=>p&&Number.isFinite(p.t)&&Number.isFinite(p.v)&&p.v>0&&p.t>=(fromTs||0))
  .sort((a,b)=>a.t-b.t);
}

// Rapporto fra due serie (es. ETH/BTC) allineando i punti sugli stessi
// timestamp: ogni serie è ridotta a "ultimo valore per intervallo" (bucket)
// e il rapporto esiste solo dove entrambe le serie hanno un valore.
function ratioSeries(aPts,bPts,bucketMs){
 if(!Number.isFinite(bucketMs)||bucketMs<=0)return [];
 const bucketize=pts=>{
  const m=new Map();
  for(const p of cleanSeries(pts))m.set(Math.floor(p.t/bucketMs),p.v);
  return m;
 };
 const ma=bucketize(aPts),mb=bucketize(bPts),out=[];
 for(const [k,va] of ma){
  const vb=mb.get(k);
  if(vb>0)out.push({t:k*bucketMs,v:va/vb});
 }
 return out.sort((a,b)=>a.t-b.t);
}

// Statistiche del periodo: ultimo valore, variazione %, minimo e massimo.
function seriesStats(pts){
 const s=cleanSeries(pts);
 if(s.length<2)return null;
 let min=s[0].v,max=s[0].v;
 for(const p of s){if(p.v<min)min=p.v;if(p.v>max)max=p.v}
 return {first:s[0].v,last:s[s.length-1].v,min,max,changePct:(s[s.length-1].v/s[0].v-1)*100};
}

root.YE_TREND_MATH={cleanSeries,ratioSeries,seriesStats};
})(typeof window!=='undefined'?window:globalThis);
