// Test delle funzioni pure del blocco "Andamento" (node tests/ye-trend-math.test.js).
require('../ye-trend-math.js');
const M=globalThis.YE_TREND_MATH;
let failed=0;
const eq=(actual,expected,label)=>{
 const ok=JSON.stringify(actual)===JSON.stringify(expected);
 if(!ok)failed++;
 console.log((ok?'PASS':'FAIL')+' '+label+(ok?'':' → '+JSON.stringify(actual)+' (atteso '+JSON.stringify(expected)+')'));
};

// --- cleanSeries: scarta punti non validi, ordina, taglia la finestra ---
eq(M.cleanSeries([{t:3,v:2},{t:1,v:1},{t:2,v:NaN},{t:4,v:-5},null,{t:5,v:3}],2),
 [{t:3,v:2},{t:5,v:3}],'cleanSeries filtra, ordina e applica la finestra');
eq(M.cleanSeries('non-una-serie'),[],'cleanSeries con input non valido → vuoto');

// --- ratioSeries: allineamento sugli stessi timestamp (bucket) ---
const a=[{t:0,v:10},{t:1000,v:20},{t:2000,v:30}];
const b=[{t:0,v:2},{t:2000,v:3}]; // manca il punto t=1000
eq(M.ratioSeries(a,b,1000),[{t:0,v:5},{t:2000,v:10}],'ratio solo dove entrambe le serie hanno un valore');
// Bucket più largo: vale l'ultimo valore del bucket per ciascuna serie.
eq(M.ratioSeries(a,b,2000),[{t:0,v:10},{t:2000,v:10}],'bucket largo → ultimo valore per intervallo');
eq(M.ratioSeries(a,b,0),[],'bucket non valido → vuoto');

// --- seriesStats: variazione %, minimo e massimo del periodo ---
const st=M.seriesStats([{t:1,v:100},{t:2,v:80},{t:3,v:110}]);
eq(st.min,80,'minimo del periodo');
eq(st.max,110,'massimo del periodo');
eq(st.last,110,'ultimo valore');
eq(Math.round(st.changePct*100)/100,10,'variazione del periodo +10%');
eq(M.seriesStats([{t:1,v:5}]),null,'serie con un solo punto → null (niente statistiche inventate)');

if(failed){console.error(failed+' test non superati');process.exit(1)}
console.log('Tutti i test superati.');
