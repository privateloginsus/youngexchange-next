// ============================================================================
// Calcoli decimali per il pannello "Strumenti di mercato" — YoungExchange
// Aritmetica a precisione fissa (BigInt, 12 decimali): nessun errore di
// arrotondamento da virgola mobile (es. 55.684 × 1,10 = 61.252,40 esatto).
// Funzioni pure, testate da tests/ye-tools-calc.test.js (node).
// ============================================================================
(function(root){
'use strict';
const SCALE=12;
const ONE=10n**BigInt(SCALE);
const HUNDRED=100n*ONE;

// Divisione con arrotondamento alla cifra più vicina (metà verso l'alto), con segno.
function divRound(n,d){
 if(d===0n)return null;
 if(d<0n){n=-n;d=-d}
 const neg=n<0n,abs=neg?-n:n;
 const r=(abs+d/2n)/d;
 return neg?-r:r;
}
const mul=(a,b)=>a==null||b==null?null:divRound(a*b,ONE);
const div=(a,b)=>a==null||b==null||b===0n?null:divRound(a*ONE,b);

// Interpreta l'input dell'utente: accetta virgola e punto ("1.234,56", "1234.56",
// "0,5"). Solo valori positivi; signed=true ammette il segno meno (variazione %).
function parse(input,signed=false){
 if(input==null)return null;
 let s=String(input).trim().replace(/[\s€]/g,'');
 if(!s)return null;
 let neg=false;
 if(signed&&s.startsWith('-')){neg=true;s=s.slice(1)}
 if(s.startsWith('+'))s=s.slice(1);
 const hasC=s.includes(','),hasP=s.includes('.');
 if(hasC&&hasP){
  if(s.lastIndexOf(',')>s.lastIndexOf('.'))s=s.replace(/\./g,'').replace(',','.');
  else s=s.replace(/,/g,'');
 }else if(hasC)s=s.replace(/,/g,'.');
 if(!/^\d+(\.\d+)?$/.test(s)||(s.match(/\./g)||[]).length>1)return null;
 const [int,frac='']=s.split('.');
 const value=BigInt(int)*ONE+BigInt((frac+'0'.repeat(SCALE)).slice(0,SCALE));
 return neg?-value:value;
}
// Converte un prezzo del feed (numero) nel formato interno.
function fromNumber(n){
 if(!Number.isFinite(n))return null;
 return parse(Math.abs(n).toFixed(8),false)*(n<0?-1n:1n);
}
// Formato numerico secondo la lingua attiva, senza perdere precisione BigInt.
function fmt(v,dec=2){
 if(v==null)return '—';
 const neg=v<0n,abs=neg?-v:v;
 const f=10n**BigInt(SCALE-dec);
 const r=divRound(abs,f);
 const s=r.toString().padStart(dec+1,'0');
 const locale=root.YEI18N?.locale?.()||'it-IT';
 const int=dec?s.slice(0,-dec):s;
 const grouped=new Intl.NumberFormat(locale,{maximumFractionDigits:0,useGrouping:'always'}).format(BigInt(int));
 const decimal=new Intl.NumberFormat(locale).formatToParts(1.1).find(p=>p.type==='decimal')?.value||',';
 return (neg?'-':'')+grouped+(dec?decimal+s.slice(-dec):'');
}
const toNumber=v=>v==null?NaN:Number(v)/Number(ONE);

// --- Convertitore: importo "da" -> "a", con cambio e cambio inverso. ---
// priceFrom e priceTo sono prezzi in EUR (per l'EUR passare ONE).
function convert(amount,priceFrom,priceTo){
 if(amount==null||amount<=0n||priceFrom==null||priceFrom<=0n||priceTo==null||priceTo<=0n)return null;
 return {result:div(mul(amount,priceFrom),priceTo),rate:div(priceFrom,priceTo),inverse:div(priceTo,priceFrom)};
}
// --- Profitto/Perdita: commissione % applicata a ogni operazione. ---
function pnl(qty,buy,sell,feePct){
 if([qty,buy,sell].some(v=>v==null||v<=0n)||feePct==null||feePct<0n)return null;
 const feeRate=div(feePct,100n*ONE);
 const invested=mul(mul(qty,buy),ONE+feeRate);
 const proceeds=mul(mul(qty,sell),ONE-feeRate);
 const net=proceeds-invested;
 return {invested,proceeds,net,pct:invested>0n?div(net*100n,invested):null,breakeven:div(invested,mul(qty,ONE-feeRate))};
}
// --- Obiettivo di prezzo. ---
const targetFromPct=(price,pct)=>price==null||price<=0n||pct==null?null:mul(price,ONE+div(pct,100n*ONE));
const pctFromTarget=(price,target)=>price==null||price<=0n||target==null||target<=0n?null:div((target-price)*100n,price);
const unitsFor=(eur,price)=>eur==null||eur<=0n||price==null||price<=0n?null:div(eur,price);

root.YE_CALC={SCALE,ONE,parse,fromNumber,fmt,toNumber,mul,div,convert,pnl,targetFromPct,pctFromTarget,unitsFor};
})(typeof window!=='undefined'?window:globalThis);
