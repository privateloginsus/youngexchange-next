// ============================================================================
// Grafico "Analisi dei mercati" — YoungExchange.
// Rendering con TradingView Lightweight Charts™ (Apache 2.0, vendor/), dati
// reali Kraken: storico REST + candela live dal WebSocket v2 condiviso con
// il resto del sito (nessuna seconda connessione). CoinGecko solo come storico
// alternativo. Mai valori simulati.
// ============================================================================
(function(){
'use strict';
const M=window.YE_CHART_MATH,LW=window.LightweightCharts;
if(!M||!LW){console.warn('Grafico non disponibile: libreria assente');return}

const INTERVALS=[[1,'1m'],[5,'5m'],[15,'15m'],[30,'30m'],[60,'1H'],[240,'4H'],[1440,'1G']];
const TYPES=[['candles','Candele','a candele'],['line','Linea','a linea'],['area','Area','ad area'],['ha','Heikin Ashi','Heikin Ashi']];
const UP='#19e68c',DOWN='#ff6f6f',MA_COLOR='#f5c451',EMA_COLOR='#6aa8ff';
const VOL_UP='rgba(25,230,140,.36)',VOL_DOWN='rgba(255,111,111,.36)';
const FLUSH_MS=100,STALE_MS=15000,MAX_ROWS=1500,POLL_MS=5000,RETRY_MS=5000;
const PREF_KEY='yeChartPrefs';
const nfCache=new Map();
const nf=(min,max=min)=>{const k=min+'/'+max;let f=nfCache.get(k);if(!f){f=new Intl.NumberFormat('it-IT',{minimumFractionDigits:min,maximumFractionDigits:max});nfCache.set(k,f)}return f};
const dtf={
 hm:new Intl.DateTimeFormat('it-IT',{hour:'2-digit',minute:'2-digit'}),
 d:new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'short'}),
 m:new Intl.DateTimeFormat('it-IT',{month:'short'}),
 y:new Intl.DateTimeFormat('it-IT',{year:'numeric'}),
 full:new Intl.DateTimeFormat('it-IT',{weekday:'short',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}),
 fullD:new Intl.DateTimeFormat('it-IT',{weekday:'short',day:'2-digit',month:'short',year:'numeric'})
};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let S=null,wsRef=null,reqSeq=0;

function loadPrefs(){
 const d={interval:60,type:'candles',ma:true,ema:false,vol:true,log:false};
 try{const p=JSON.parse(localStorage.getItem(PREF_KEY)||'{}');
  if(INTERVALS.some(i=>i[0]===p.interval))d.interval=p.interval;
  if(TYPES.some(t=>t[0]===p.type))d.type=p.type;
  for(const k of['ma','ema','vol','log'])if(typeof p[k]==='boolean')d[k]=p[k];
 }catch(e){}
 return d;
}
function savePrefs(){
 try{localStorage.setItem(PREF_KEY,JSON.stringify({interval:S.interval,type:S.type,ma:S.ind.ma,ema:S.ind.ema,vol:S.ind.vol,log:S.log}))}catch(e){}
}

// ---------- utilità ----------
const fmtPrice=v=>nf(S.prec).format(v);
const intervalLabel=()=>{
 if(S.fallback)return S.fbLabel;
 const i=INTERVALS.find(x=>x[0]===S.interval);return i?i[1]:S.interval+'m';
};
function findIdx(arr,t){let lo=0,hi=arr.length-1;while(lo<=hi){const m=(lo+hi)>>1;if(arr[m].t===t)return m;if(arr[m].t<t)lo=m+1;else hi=m-1}return-1}
function setText(el,text){if(el&&el.textContent!==text)el.textContent=text}

// ---------- interfaccia ----------
function buildDom(root){
 const btn=(act,label,extra='')=>`<button type="button" data-act="${act}" ${extra}>${label}</button>`;
 root.innerHTML=
  '<div class="ye-chart-controls ye-tv-bar" role="toolbar" aria-label="Strumenti del grafico">'
  +'<div class="ye-tv-group" role="group" aria-label="Intervallo">'+INTERVALS.map(([v,l])=>btn('int:'+v,l,'aria-pressed="false"')).join('')+'</div>'
  +'<div class="ye-tv-group" role="group" aria-label="Tipo di grafico">'+TYPES.map(([v,l])=>btn('type:'+v,l,'aria-pressed="false"')).join('')+'</div>'
  +'<div class="ye-tv-group" role="group" aria-label="Indicatori">'+btn('ind:ma','MA20','aria-pressed="false"')+btn('ind:ema','EMA50','aria-pressed="false"')+btn('ind:vol','Volumi','aria-pressed="false"')+'</div>'
  +'<div class="ye-tv-group" role="group" aria-label="Vista">'+btn('log','Log','aria-pressed="false" title="Scala logaritmica"')+btn('fit','Adatta','title="Adatta il grafico alle ultime candele"')+btn('fs','⛶','aria-label="Schermo intero" aria-pressed="false" title="Schermo intero"')+'</div>'
  +'</div>'
  +'<div class="ye-tv-stage"><div class="ye-tv-legend"></div><div class="ye-tv-chart" role="img"></div><div class="ye-tv-msg" role="status"></div></div>';
 return{bar:root.querySelector('.ye-tv-bar'),legend:root.querySelector('.ye-tv-legend'),chartEl:root.querySelector('.ye-tv-chart'),msg:root.querySelector('.ye-tv-msg')};
}
function syncToolbar(){
 const set=(act,on)=>{const b=S.bar.querySelector('[data-act="'+act+'"]');if(b){b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',on?'true':'false')}};
 INTERVALS.forEach(([v])=>set('int:'+v,v===S.interval));
 TYPES.forEach(([v])=>set('type:'+v,v===S.type));
 set('ind:ma',S.ind.ma);set('ind:ema',S.ind.ema);set('ind:vol',S.ind.vol);set('log',S.log);
 set('fs',S.fs);
}
function setMsg(text){text=text||'';if(S.msg.textContent!==text){S.msg.textContent=text;S.msg.hidden=!text}}

// ---------- grafico ----------
function createChart(){
 const tickFmt=(time,type)=>{
  const d=new Date(time*1000);
  return type===0?dtf.y.format(d):type===1?dtf.m.format(d):type===2?dtf.d.format(d):dtf.hm.format(d);
 };
 S.chart=LW.createChart(S.chartEl,{
  width:S.chartEl.clientWidth||300,height:S.chartEl.clientHeight||300,
  layout:{background:{type:'solid',color:'rgba(0,0,0,0)'},textColor:'#8fb0a0',fontFamily:"'DM Sans',system-ui,sans-serif",fontSize:11,attributionLogo:false},
  grid:{vertLines:{color:'rgba(120,170,148,.055)'},horzLines:{color:'rgba(120,170,148,.055)'}},
  rightPriceScale:{borderVisible:false,scaleMargins:{top:.1,bottom:.24},minimumWidth:64},
  timeScale:{borderVisible:false,timeVisible:true,secondsVisible:false,rightOffset:6,barSpacing:8,minBarSpacing:1.5,tickMarkFormatter:tickFmt},
  localization:{locale:'it-IT',timeFormatter:t=>(S&&S.step>=86400?dtf.fullD:dtf.full).format(new Date(t*1000))},
  crosshair:{mode:LW.CrosshairMode.Normal,
   vertLine:{color:'rgba(190,255,225,.32)',style:LW.LineStyle.Dashed,labelBackgroundColor:'#0d5a40'},
   horzLine:{color:'rgba(190,255,225,.32)',style:LW.LineStyle.Dashed,labelBackgroundColor:'#0d5a40'}},
  handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},
  handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:true,axisDoubleClickReset:true}
 });
 S.chart.subscribeCrosshairMove(p=>{
  if(!S)return;
  S.hover=(p&&p.time&&p.point&&p.point.x>=0)?p.time:null;
  renderLegend();
 });
 buildSeries();
}
function priceFormat(){
 const min=Math.pow(10,-S.prec);
 return{type:'custom',minMove:min,formatter:v=>fmtPrice(v)};
}
function buildSeries(){
 for(const k of['vol','main','ma','ema'])if(S[k]){S.chart.removeSeries(S[k]);S[k]=null}
 const pf=priceFormat();
 S.vol=S.chart.addSeries(LW.HistogramSeries,{priceFormat:{type:'volume'},priceScaleId:'vol',lastValueVisible:false,priceLineVisible:false,visible:S.ind.vol&&!S.fallback});
 S.chart.priceScale('vol').applyOptions({scaleMargins:{top:.8,bottom:0},borderVisible:false});
 const common={priceFormat:pf,lastValueVisible:true,priceLineVisible:true,priceLineStyle:LW.LineStyle.Dashed,priceLineWidth:1};
 if(S.type==='line')S.main=S.chart.addSeries(LW.LineSeries,{...common,color:UP,lineWidth:2});
 else if(S.type==='area')S.main=S.chart.addSeries(LW.AreaSeries,{...common,lineColor:UP,topColor:'rgba(25,230,140,.28)',bottomColor:'rgba(25,230,140,0)',lineWidth:2});
 else S.main=S.chart.addSeries(LW.CandlestickSeries,{...common,upColor:UP,downColor:DOWN,borderUpColor:UP,borderDownColor:DOWN,wickUpColor:UP,wickDownColor:DOWN});
 const line=color=>({color,lineWidth:1.5,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,priceFormat:pf});
 S.ma=S.chart.addSeries(LW.LineSeries,{...line(MA_COLOR),visible:S.ind.ma});
 S.ema=S.chart.addSeries(LW.LineSeries,{...line(EMA_COLOR),visible:S.ind.ema});
 S.lineDir=null;S.full=true;S.appliedLastT=0;
 applyScaleOptions();
}
function applyScaleOptions(){
 S.chart.priceScale('right').applyOptions({mode:S.log?LW.PriceScaleMode.Logarithmic:LW.PriceScaleMode.Normal,scaleMargins:{top:.1,bottom:S.ind.vol&&!S.fallback?.24:.08}});
 S.chart.applyOptions({timeScale:{timeVisible:S.step<86400}});
}
function fitView(){
 const w=S.chartEl.clientWidth||600;
 S.chart.priceScale('right').applyOptions({autoScale:true});
 S.chart.timeScale().applyOptions({barSpacing:Math.max(4,Math.min(12,w/100))});
 S.chart.timeScale().scrollToRealTime();
}

const barOf=(r,type)=>type==='line'||type==='area'?{time:r.t,value:r.c}:{time:r.t,open:r.o,high:r.h,low:r.l,close:r.c};
const volOf=r=>({time:r.t,value:r.v,color:r.c>=r.o?VOL_UP:VOL_DOWN});

function flush(){
 S.raf=0;
 if(!S||!S.chart)return;
 S.lastFlush=performance.now();
 const arr=S.arr;
 if(!arr.length){S.main.setData([]);S.vol.setData([]);S.ma.setData([]);S.ema.setData([]);S.full=false;S.minT=null;S.appliedLastT=0;renderLegend();renderSide();return}
 const incremental=!S.full&&S.minT!=null&&S.minT>=S.appliedLastT&&S.appliedLastT>0;
 const view=S.type==='ha'?M.heikinAshi(arr):arr;
 const maPts=S.ind.ma?M.sma(arr,20):[],emaPts=S.ind.ema?M.ema(arr,50):[];
 if(!incremental){
  S.main.setData(view.map(r=>barOf(r,S.type)));
  S.vol.setData(S.fallback?[]:arr.map(volOf));
  S.ma.setData(maPts.map(p=>({time:p.t,value:p.value})));
  S.ema.setData(emaPts.map(p=>({time:p.t,value:p.value})));
  if(S.first){S.first=false;fitView()}
 }else{
  const from=S.minT;
  for(let i=view.length-1;i>=0&&view[i].t>=from;i--){S.main.update(barOf(view[i],S.type));if(!S.fallback)S.vol.update(volOf(arr[i]))}
  for(let i=maPts.length-1;i>=0&&maPts[i].t>=from;i--)S.ma.update({time:maPts[i].t,value:maPts[i].value});
  for(let i=emaPts.length-1;i>=0&&emaPts[i].t>=from;i--)S.ema.update({time:emaPts[i].t,value:emaPts[i].value});
 }
 S.full=false;S.minT=null;S.appliedLastT=arr[arr.length-1].t;
 const last=arr[arr.length-1],dir=last.c>=last.o?UP:DOWN;
 if((S.type==='line'||S.type==='area')&&S.lineDir!==dir){S.lineDir=dir;S.main.applyOptions({priceLineColor:dir,...(S.type==='line'?{color:dir}:{lineColor:dir})})}
 setMsg(null);
 renderLegend();renderSide();
 if(window.YE_HOOKS&&window.YE_HOOKS.refreshHeader)window.YE_HOOKS.refreshHeader();
 const now=Date.now();
 if(now-S.ariaAt>1000){S.ariaAt=now;const t=TYPES.find(x=>x[0]===S.type);
  S.chartEl.setAttribute('aria-label','Grafico '+t[2]+' '+S.asset.symbol+'/EUR, intervallo '+intervalLabel()+', ultimo prezzo '+fmtPrice(last.c)+' euro')}
}
function schedule(){
 if(!S||S.timer||S.raf)return;
 const wait=Math.max(0,FLUSH_MS-(performance.now()-S.lastFlush));
 const my=S;
 S.timer=setTimeout(()=>{my.timer=0;if(S===my)my.raf=requestAnimationFrame(flush)},wait);
}
function forceFlush(){S.full=true;schedule()}

function renderLegend(){
 if(!S||!S.arr.length){if(S)S.legend.innerHTML='<span class="ye-tv-sym">'+esc(S.asset.symbol)+'/EUR</span><span class="ye-tv-int">'+esc(intervalLabel())+'</span>';return}
 let c=null;
 if(S.hover){const i=findIdx(S.arr,S.hover);if(i>=0)c=S.arr[i]}
 const hovering=!!c;if(!c)c=S.arr[S.arr.length-1];
 const chg=(c.c-c.o)/c.o*100,cls=c.c>=c.o?'up':'down';
 const html='<span class="ye-tv-sym">'+esc(S.asset.symbol)+'/EUR</span><span class="ye-tv-int">'+esc(intervalLabel())+'</span>'
  +'<span class="ye-tv-ohlc '+cls+'"><b>O</b>'+fmtPrice(c.o)+'<b>H</b>'+fmtPrice(c.h)+'<b>L</b>'+fmtPrice(c.l)+'<b>C</b>'+fmtPrice(c.c)
  +'<i>'+(chg>=0?'+':'')+nf(2).format(chg)+'%</i></span>'
  +(hovering?'<span class="ye-tv-when">'+esc((S.step>=86400?dtf.fullD:dtf.full).format(new Date(c.t*1000)))+'</span>':'')
  +(S.fallback?'<span class="ye-tv-when">Storico alternativo CoinGecko · non in tempo reale</span>':'');
 if(html!==S.legendHtml){S.legendHtml=html;S.legend.innerHTML=html}
}
function renderSide(){
 const el=document.getElementById('yeChartSummaryMain');if(!el||!S.arr.length)return;
 const c=S.arr[S.arr.length-1],chg=(c.c-c.o)/c.o*100,eur=v=>fmtPrice(v)+' €';
 const vol=S.fallback?'—':nf(0,c.v>=100?0:c.v>=1?2:4).format(c.v)+' '+S.asset.symbol;
 const rows=[['Apertura',eur(c.o)],['Massimo',eur(c.h)],['Minimo',eur(c.l)],['Chiusura',eur(c.c)],['Variazione',(chg>=0?'+':'')+nf(2).format(chg)+'%'],['Volume',vol]];
 const html=rows.map(([k,v])=>'<div><span>'+k+'</span><strong'+(k==='Variazione'?' class="'+(chg>=0?'positive':'negative')+'"':'')+'>'+v+'</strong></div>').join('');
 if(html!==S.sideHtml){S.sideHtml=html;el.innerHTML=html}
}

// ---------- dati ----------
function abortAll(){for(const c of S.ctrls)c.abort();S.ctrls.clear()}
async function getJson(url,timeout=10000){
 const ctrl=new AbortController(),my=S;my.ctrls.add(ctrl);
 const timer=setTimeout(()=>ctrl.abort(),timeout);
 try{const r=await fetch(url,{signal:ctrl.signal,cache:'no-store',headers:{accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}
 finally{clearTimeout(timer);my.ctrls.delete(ctrl)}
}
async function fetchKraken(pair,interval,since){
 const j=await getJson('https://api.kraken.com/0/public/OHLC?pair='+encodeURIComponent(pair)+'&interval='+interval+(since?'&since='+since:''));
 if(j.error&&j.error.length)throw Error(j.error.join(', '));
 const key=Object.keys(j.result||{}).find(k=>k!=='last');if(!key)throw Error('OHLC assente');
 return j.result[key].map(M.fromKrakenRest).filter(Boolean);
}
// Alternativa: CoinGecko offre candele fisse da 30 min / 4 h / 4 giorni, senza volumi.
async function fetchCoinGecko(id,interval){
 const cfg=interval<=60?{days:2,step:1800,label:'30m'}:interval<=240?{days:30,step:14400,label:'4H'}:{days:90,step:345600,label:'4G'};
 const j=await getJson('https://api.coingecko.com/api/v3/coins/'+encodeURIComponent(id)+'/ohlc?vs_currency=eur&days='+cfg.days,12000);
 return{rows:(Array.isArray(j)?j:[]).map(M.fromCoinGecko).filter(Boolean),...cfg};
}
function markAlive(){S.lastAlive=Date.now();S.broken=false}

async function load(){
 const my=S,token=my.token;
 if(my.loading)return;
 my.loading=true;my.lastTry=Date.now();
 try{
  let rows=null,fb=null;
  try{rows=await fetchKraken(my.pair,my.interval,0)}
  catch(e){
   if(S!==my||my.token!==token)return;
   try{fb=await fetchCoinGecko(my.asset.id,my.interval);if(!fb.rows.length)fb=null}catch(e2){fb=null}
  }
  if(S!==my||my.token!==token)return;
  if(!rows&&!fb){
   my.broken=true;
   if(!my.arr.length)setMsg('Dati non disponibili. Nuovo tentativo in corso…');
   renderStatus();return;
  }
  my.fallback=!rows;
  if(my.fallback){unsubscribe();my.step=fb.step;my.fbLabel=fb.label;rows=fb.rows}else{my.step=my.interval*60}
  my.arr=[];for(const r of rows)M.upsert(my.arr,r);
  for(const c of my.pending)M.upsert(my.arr,c);
  my.pending=[];my.loaded=true;
  my.prec=M.decimalsOf(my.arr);
  buildSeries();
  my.first=true;my.full=true;
  markAlive();
  if(!my.fallback)subscribe();
  if(!my.arr.length)setMsg('Nessun dato per questo intervallo');
  renderStatus();schedule();
 }finally{if(my.token===token)my.loading=false}
}

// Recupera le candele perse durante una disconnessione e le unisce senza buchi.
async function catchUp(){
 const my=S,token=my.token;
 if(!my.loaded||my.fallback||my.loading||!my.arr.length)return;
 const lastT=my.arr[my.arr.length-1].t;
 if(Date.now()/1000-lastT>600*my.step){my.loaded=false;my.arr=[];my.pending=[];my.full=true;load();return}
 try{
  const rows=await fetchKraken(my.pair,my.interval,Math.max(0,lastT-2*my.step));
  if(S!==my||my.token!==token)return;
  for(const r of rows)upsertCandle(r);
  markAlive();
 }catch(e){
  if(S===my&&my.token===token)my.broken=true;
 }
}
function upsertCandle(c){
 if(!S||!S.loaded){if(S)S.pending.push(c);return}
 M.upsert(S.arr,c);
 S.minT=S.minT==null?c.t:Math.min(S.minT,c.t);
 if(S.arr.length>MAX_ROWS){S.arr.splice(0,200);S.full=true}
 schedule();
}

// ---------- WebSocket condiviso (aperto da app.js) ----------
function wsOpen(){return wsRef&&wsRef.readyState===1}
function subscribe(){
 if(!S||S.fallback||S.subbed||!wsOpen())return;
 S.subReq=++reqSeq;S.subFailed=false;
 S.subbed={symbol:S.symbol,interval:S.interval};
 wsRef.send(JSON.stringify({method:'subscribe',req_id:S.subReq,params:{channel:'ohlc',symbol:[S.symbol],interval:S.interval,snapshot:true}}));
}
function unsubscribe(){
 if(!S||!S.subbed)return;
 const sub=S.subbed;S.subbed=null;
 if(wsOpen())wsRef.send(JSON.stringify({method:'unsubscribe',params:{channel:'ohlc',symbol:[sub.symbol],interval:sub.interval}}));
}
function onSocketOpen(ws){
 wsRef=ws;
 if(!S)return;
 S.subbed=null;S.subFailed=false;S.lastWsAt=Date.now();
 if(!S.fallback)subscribe();
 catchUp();
}
function onSocketClose(){wsRef=null;if(S)S.subbed=null}
function onMessage(msg){
 if(!S||!msg)return;
 S.lastWsAt=Date.now();
 if(S.subbed&&!S.subFailed)S.lastAlive=S.lastWsAt;
 if(msg.channel==='ohlc'&&Array.isArray(msg.data)){
  for(const d of msg.data){
   if(!S.subbed||d.symbol!==S.subbed.symbol||Number(d.interval)!==S.subbed.interval)continue;
   const c=M.fromKrakenWs(d);if(c)upsertCandle(c);
  }
 }else if(msg.method==='subscribe'&&msg.success===false&&msg.req_id===S.subReq){
  S.subFailed=true;S.subbed=null;
 }
}

// ---------- stato, polling, watchdog ----------
function paintStatus(el,text,off){
 if(!el)return;
 const key=text+off;if(el._ye===key)return;el._ye=key;
 el.classList.toggle('is-off',off);el.innerHTML='<i></i> '+esc(text);
}
function renderStatus(){
 const alive=Date.now()-S.lastAlive<STALE_MS;
 const text=alive?'LIVE':S.broken?'Connessione ai dati interrotta':'MERCATO';
 paintStatus(document.getElementById('yeChartStatus'),text,!alive);
 paintStatus(document.querySelector('.pl-ticker .pl-live-indicator'),alive?'LIVE':'MERCATO',!alive);
 const side=document.getElementById('yeSideLive');
 if(side){setText(side,alive?'● LIVE':'● FERMO');side.classList.toggle('is-off',!alive)}
}
async function pollOnce(){
 const my=S,token=my.token;
 if(document.hidden)return;
 if(!my.loaded){if(!my.loading)load();return}
 if(my.fallback||!my.arr.length)return;
 const lastT=my.arr[my.arr.length-1].t;
 try{
  const rows=await fetchKraken(my.pair,my.interval,Math.max(0,lastT-2*my.step));
  if(S!==my||my.token!==token)return;
  for(const r of rows)upsertCandle(r);
  markAlive();
 }catch(e){if(S===my&&my.token===token)my.broken=true}
 if(S===my)renderStatus();
}
function watchdog(){
 if(!S)return;
 const now=Date.now();
 const wsHealthy=wsOpen()&&now-S.lastWsAt<12000&&S.subbed&&!S.subFailed;
 if(!wsHealthy&&!S.fallback){if(!S.poll)S.poll=setInterval(pollOnce,POLL_MS)}
 else if(S.poll){clearInterval(S.poll);S.poll=0}
 if(wsOpen()&&!S.subbed&&!S.subFailed&&!S.fallback&&S.loaded)subscribe();
 if(!S.loading&&!S.loaded&&now-S.lastTry>RETRY_MS)load();
 if(S.fallback&&!S.loading&&now-S.lastTry>30000)load();
 renderStatus();
}

// ---------- ciclo di vita ----------
function select(asset,interval){
 unsubscribe();abortAll();
 S.token++;S.asset=asset;S.pair=asset.ohlc;S.symbol=asset.kraken;S.interval=interval;S.step=interval*60;
 S.arr=[];S.pending=[];S.loaded=false;S.loading=false;S.fallback=false;S.minT=null;S.appliedLastT=0;
 S.hover=null;S.broken=false;S.lastTry=Date.now();S.legendHtml='';S.sideHtml='';S.prec=2;S.first=true;S.fbLabel='';
 S.main.setData([]);S.vol.setData([]);S.ma.setData([]);S.ema.setData([]);
 applyScaleOptions();
 const side=document.getElementById('yeChartSummaryMain');if(side)side.textContent='Caricamento dati di mercato…';
 setMsg('Caricamento…');renderLegend();syncToolbar();savePrefs();
 subscribe();load();
}
function onBarClick(e){
 const b=e.target.closest('button[data-act]');if(!b||!S)return;
 const [act,val]=b.dataset.act.split(':');
 if(act==='int'){const v=Number(val);if(v!==S.interval)select(S.asset,v);return}
 if(act==='type'){if(val!==S.type){S.type=val;buildSeries();S.first=false;schedule();syncToolbar();savePrefs()}return}
 if(act==='ind'){S.ind[val]=!S.ind[val];if(val==='vol'){S.vol.applyOptions({visible:S.ind.vol&&!S.fallback});applyScaleOptions()}else{S[val].applyOptions({visible:S.ind[val]})}forceFlush();syncToolbar();savePrefs();return}
 if(act==='log'){S.log=!S.log;applyScaleOptions();syncToolbar();savePrefs();return}
 if(act==='fit'){fitView();return}
 if(act==='fs')toggleFullscreen();
}
function toggleFullscreen(){
 const el=S.root;
 if(document.fullscreenElement===el){document.exitFullscreen();return}
 if(S.pseudoFs){setPseudoFs(false);return}
 if(el.requestFullscreen)el.requestFullscreen().catch(()=>setPseudoFs(true));
 else setPseudoFs(true);
}
function setPseudoFs(on){S.pseudoFs=on;S.root.classList.toggle('is-pseudo-fs',on);document.documentElement.classList.toggle('ye-tv-lock',on);S.fs=on;syncToolbar()}
function onFsChange(){if(!S)return;S.fs=document.fullscreenElement===S.root||S.pseudoFs;syncToolbar()}
function onKey(e){if(e.key==='Escape'&&S&&S.pseudoFs)setPseudoFs(false)}

function show(rootId,asset){
 const root=document.getElementById(rootId);
 if(!root||!asset||!asset.ohlc||!asset.kraken)return false;
 if(S&&S.root===root&&root.isConnected){select(asset,S.interval);return true}
 destroy();
 const prefs=loadPrefs(),dom=buildDom(root);
 S={root,...dom,asset,pair:asset.ohlc,symbol:asset.kraken,interval:prefs.interval,type:prefs.type,
  ind:{ma:prefs.ma,ema:prefs.ema,vol:prefs.vol},log:prefs.log,step:prefs.interval*60,prec:2,
  arr:[],pending:[],loaded:false,loading:false,fallback:false,fbLabel:'',token:0,ctrls:new Set(),
  subbed:null,subReq:0,subFailed:false,lastWsAt:0,lastAlive:0,broken:false,lastTry:0,lastFlush:0,
  timer:0,raf:0,poll:0,minT:null,appliedLastT:0,full:true,first:true,hover:null,legendHtml:'',sideHtml:'',ariaAt:0,
  fs:false,pseudoFs:false};
 createChart();
 S.bar.addEventListener('click',onBarClick);
 S.ro=new ResizeObserver(entries=>{
  const r=entries[0].contentRect;
  if(S&&S.chart&&r.width>0&&r.height>0)S.chart.applyOptions({width:Math.floor(r.width),height:Math.floor(r.height)});
 });
 S.ro.observe(S.chartEl);
 document.addEventListener('fullscreenchange',onFsChange);
 document.addEventListener('keydown',onKey);
 S.dog=setInterval(watchdog,1000);
 syncToolbar();
 select(asset,S.interval);
 return true;
}
function destroy(){
 if(!S)return;
 const my=S;
 unsubscribe();abortAll();
 clearInterval(my.dog);clearInterval(my.poll);clearTimeout(my.timer);cancelAnimationFrame(my.raf);
 my.ro.disconnect();
 document.removeEventListener('fullscreenchange',onFsChange);
 document.removeEventListener('keydown',onKey);
 document.documentElement.classList.remove('ye-tv-lock');
 if(document.fullscreenElement===my.root)document.exitFullscreen().catch(()=>{});
 try{my.chart.remove()}catch(e){}
 my.bar.removeEventListener('click',onBarClick);
 my.root.classList.remove('is-pseudo-fs');
 S=null;
}
window.addEventListener('pagehide',destroy);

window.YEChart={show,destroy,onSocketOpen,onSocketClose,onMessage,
 _state:()=>S};
})();
