// ============================================================================
// Grafico "Analisi dei mercati" — YoungExchange.
// Rendering con TradingView Lightweight Charts™ (Apache 2.0, vendor/), dati
// reali Kraken REST, RPC ye_price_candles e prezzi indicativi live.
// ============================================================================
(function(){
'use strict';
const M=window.YE_CHART_MATH,LW=window.LightweightCharts;
if(!M||!LW){console.warn('Grafico non disponibile: libreria assente');return}

const INTERVALS=[[1,'1m'],[5,'5m'],[15,'15m'],[30,'30m'],[60,'1H'],[240,'4H'],[1440,'1G']];
const TYPES=[['candles','Candele','a candele'],['line','Linea','a linea'],['area','Area','ad area'],['ha','Heikin Ashi','Heikin Ashi']];
const UP='#2ee59d',DOWN='#ff5d6c',MA_COLOR='#f5c451',EMA_COLOR='#6aa8ff';
const VOL_UP='rgba(46,229,157,.36)',VOL_DOWN='rgba(255,93,108,.36)';
const FLUSH_MS=100,MAX_ROWS=1500,RETRY_MS=5000,RPC_REFRESH_MS=60000;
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

let S=null,preloaded=null;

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
 try{localStorage.setItem(PREF_KEY,JSON.stringify({interval:S.interval,type:S.userType,ma:S.ind.ma,ema:S.ind.ema,vol:S.ind.vol,log:S.log}))}catch(e){}
}

// ---------- utilità ----------
const fmtPrice=v=>nf(2,v<.01?8:v<1?4:2).format(v);
const priceStore=()=>window.YELivePrices||window.YEPrices;
const intervalLabel=()=>{
 if(S.updating&&S.step===60&&S.interval!==1)return '1m';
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
 const vol=S.bar.querySelector('[data-act="ind:vol"]');if(vol)vol.hidden=S.source==='rpc';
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
 const common={priceFormat:pf,lastValueVisible:true,priceLineVisible:true,priceLineSource:LW.PriceLineSource.LastBar,priceLineStyle:LW.LineStyle.Dashed,priceLineWidth:1};
 const accent=S.asset.accent||S.asset.color||UP;
 if(S.type==='line')S.main=S.chart.addSeries(LW.LineSeries,{...common,color:accent,lineWidth:2,pointMarkersVisible:!!S.updating,pointMarkersRadius:3});
 else if(S.type==='area')S.main=S.chart.addSeries(LW.AreaSeries,{...common,lineColor:accent,topColor:accent+'44',bottomColor:accent+'00',lineWidth:2});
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

const barOf=(r,type)=>{
 if(type==='line'||type==='area')return{time:r.t,value:r.c};
 const color=r.c>=r.o?UP:DOWN;
 return{time:r.t,open:r.o,high:r.h,low:r.l,close:r.c,color,borderColor:color,wickColor:color};
};
const volOf=r=>r.v==null?{time:r.t}:{time:r.t,value:r.v,color:r.c>=r.o?VOL_UP:VOL_DOWN};

function flush(){
 S.raf=0;
 if(!S||!S.chart)return;
 S.lastFlush=performance.now();
 const arr=S.arr;
 if(!arr.length){S.main.setData([]);S.vol.setData([]);S.ma.setData([]);S.ema.setData([]);S.full=false;S.minT=null;S.appliedLastT=0;S.displayClose=null;renderLegend();renderSide();if(window.YE_HOOKS&&window.YE_HOOKS.refreshHeader)window.YE_HOOKS.refreshHeader();return}
 const incremental=!S.full&&S.minT!=null&&S.minT>=S.appliedLastT&&S.appliedLastT>0;
 const view=S.type==='ha'?M.heikinAshi(arr):arr;
 const maPts=S.ind.ma?M.sma(arr,20):[],emaPts=S.ind.ema?M.ema(arr,50):[];
 if(!incremental){
  S.main.setData(view.map(r=>barOf(r,S.type)));
  S.vol.setData(S.fallback?[]:view.map(volOf));
  S.ma.setData(maPts.map(p=>({time:p.t,value:p.value})));
  S.ema.setData(emaPts.map(p=>({time:p.t,value:p.value})));
  if(S.first){S.first=false;fitView()}
 }else{
  const from=S.minT;
  for(let i=0;i<view.length;i++)if(view[i].t>=from){S.main.update(barOf(view[i],S.type));if(!S.fallback)S.vol.update(volOf(view[i]))}
  for(const p of maPts)if(p.t>=from)S.ma.update({time:p.t,value:p.value});
  for(const p of emaPts)if(p.t>=from)S.ema.update({time:p.t,value:p.value});
 }
 S.full=false;S.minT=null;S.appliedLastT=arr[arr.length-1].t;
 const last=view[view.length-1],dir=last.c>=last.o?(S.asset.accent||S.asset.color||UP):DOWN;
 S.displayClose=last.c;
 if((S.type==='line'||S.type==='area')&&S.lineDir!==dir){S.lineDir=dir;S.main.applyOptions({priceLineColor:dir,...(S.type==='line'?{color:dir}:{lineColor:dir})})}
 if(!S.broken)setMsg(null);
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
 if(!S||!S.arr.length){if(S)S.legend.innerHTML='<span class="ye-tv-sym">'+esc(S.asset.symbol)+'/EUR</span><span class="ye-tv-int">'+esc(intervalLabel())+'</span>'+(S.updating?'<span class="ye-tv-when">Storico in aggiornamento</span>':'');return}
 const view=S.type==='ha'?M.heikinAshi(S.arr):S.arr;
 let c=null;
 if(S.hover){const i=findIdx(view,S.hover);if(i>=0)c=view[i]}
 const hovering=!!c;if(!c)c=view[view.length-1];
 const chg=(c.c-c.o)/c.o*100,cls=c.c>=c.o?'up':'down';
 const html='<span class="ye-tv-sym">'+esc(S.asset.symbol)+'/EUR</span><span class="ye-tv-int">'+esc(intervalLabel())+'</span>'
  +'<span class="ye-tv-ohlc '+cls+'"><b>O</b>'+fmtPrice(c.o)+'<b>H</b>'+fmtPrice(c.h)+'<b>L</b>'+fmtPrice(c.l)+'<b>C</b>'+fmtPrice(c.c)
  +'<i>'+(chg>=0?'+':'')+nf(2).format(chg)+'%</i></span>'
  +(hovering?'<span class="ye-tv-when">'+esc((S.step>=86400?dtf.fullD:dtf.full).format(new Date(c.t*1000)))+'</span>':'')
  +(S.updating?'<span class="ye-tv-when">Storico in aggiornamento</span>':'');
 if(html!==S.legendHtml){S.legendHtml=html;S.legend.innerHTML=html}
}
function renderSide(){
 const el=document.getElementById('yeChartSummaryMain');if(!el)return;
 const store=priceStore();
 if(!S.arr.length||(S.source!=='rpc'&&(!store||!(store.rate(S.asset.symbol)>0)))){
  el.innerHTML=['Apertura','Massimo','Minimo','Chiusura','Variazione','Volume'].map(k=>'<div><span>'+k+'</span><strong>—</strong></div>').join('');
  S.sideHtml=el.innerHTML;return;
 }
 const view=S.type==='ha'?M.heikinAshi(S.arr):S.arr;
 const c=view[view.length-1],chg=(c.c-c.o)/c.o*100,eur=v=>fmtPrice(v)+' €';
 const vol=S.fallback?'Volume non disponibile':c.v==null?'—':nf(0,c.v>=100?0:c.v>=1?2:4).format(c.v)+' '+S.asset.symbol;
 const rows=[['Apertura',eur(c.o)],['Massimo',eur(c.h)],['Minimo',eur(c.l)],['Chiusura',eur(c.c)],['Variazione',(chg>=0?'+':'')+nf(2).format(chg)+'%'],['Volume',vol]];
 const html=rows.map(([k,v])=>'<div><span>'+k+'</span><strong'+(k==='Variazione'?' class="'+(chg>=0?'positive':'negative')+'"':'')+'>'+v+'</strong></div>').join('');
 if(html!==S.sideHtml){S.sideHtml=html;el.innerHTML=html}
}

// ---------- dati ----------
function abortAll(){S.control.cancelled=true;for(const c of S.control.ctrls)c.abort();S.control.ctrls.clear()}
async function getJson(url,timeout=10000,control){
 const ctrl=new AbortController();control.ctrls.add(ctrl);
 const timer=setTimeout(()=>ctrl.abort(),timeout);
 try{const r=await fetch(url,{signal:ctrl.signal,cache:'no-store',headers:{accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}
 finally{clearTimeout(timer);control.ctrls.delete(ctrl)}
}
function normalizedRows(rows,normalize){
 const result=[];
 for(const raw of rows){const row=normalize(raw);if(row)M.upsert(result,row)}
 return result;
}
async function fetchKraken(pair,interval,control){
 const j=await getJson('https://api.kraken.com/0/public/OHLC?pair='+encodeURIComponent(pair)+'&interval='+interval,10000,control);
 if(j.error&&j.error.length)throw Error(j.error.join(', '));
 const key=Object.keys(j.result||{}).find(k=>k!=='last');if(!key)throw Error('OHLC assente');
 return normalizedRows(j.result[key],M.fromKrakenRest);
}
async function fetchPriceCandles(asset,interval,control){
 if(!window.sb||typeof window.sb.rpc!=='function')throw Error('Servizio storico non disponibile');
 const ctrl=new AbortController();control.ctrls.add(ctrl);
 let timer;
 try{
  let req=window.sb.rpc('ye_price_candles',{p_currency:asset.symbol.toUpperCase(),p_minutes:interval,p_limit:300});
  if(req&&typeof req.abortSignal==='function')req=req.abortSignal(ctrl.signal);
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{ctrl.abort();reject(Error('Timeout storico prezzi'))},10000)});
  const res=await Promise.race([Promise.resolve(req),timeout]);
  if(!res||res.error)throw Error(res?.error?.message||'Risposta storico non disponibile');
  if(!Array.isArray(res.data))throw Error('Risposta storico non valida');
  return normalizedRows(res.data,M.fromPriceCandle);
 }finally{clearTimeout(timer);control.ctrls.delete(ctrl)}
}
async function fetchHistory(asset,interval,control){
 let krakenRows=[];
 if(asset.ohlc){
  try{
   krakenRows=await fetchKraken(asset.ohlc,interval,control);
   if(krakenRows.length>=20)return{rows:krakenRows,source:'kraken',step:interval*60,updating:false};
  }catch(e){if(control.cancelled)return null}
 }
 if(control.cancelled)return null;
 let rows;
 try{rows=await fetchPriceCandles(asset,interval,control)}
 catch(e){
  if(control.cancelled)return null;
  if(!krakenRows.length)throw e;
  return{rows:krakenRows,source:'kraken',step:interval*60,updating:krakenRows.length<3,warning:'Storico server non disponibile. Nuovo tentativo in corso…'};
 }
 if(control.cancelled)return null;
 if(rows.length>=3)return{rows,source:'rpc',step:interval*60,updating:false};
 let minute=rows;
 if(interval!==1){
  try{minute=await fetchPriceCandles(asset,1,control)}
  catch(e){
   if(control.cancelled)return null;
   if(!rows.length)throw e;
   return{rows,source:'rpc',step:interval*60,updating:true,warning:'Storico a 1 minuto non disponibile. Nuovo tentativo in corso…'};
  }
 }
 if(control.cancelled)return null;
 return{rows:minute.length?minute:rows,source:'rpc',step:minute.length||!rows.length?60:interval*60,updating:true};
}
function preload(asset){
 if(!asset)return Promise.resolve(null);
 const interval=loadPrefs().interval,key=asset.id+':'+interval;
 if(preloaded&&preloaded.key===key)return preloaded.job;
 clearPreload();
 const control={ctrls:new Set(),cancelled:false};
 const job=fetchHistory(asset,interval,control);
 preloaded={key,control,job};
 return job;
}
function clearPreload(){
 if(!preloaded)return;
 preloaded.control.cancelled=true;for(const c of preloaded.control.ctrls)c.abort();
 preloaded=null;
}
async function load(){
 const my=S,token=my.token;
 if(my.loading)return;
 const firstLoad=!my.loaded;
 my.loading=true;my.lastTry=Date.now();
 if(my.loaded){
  const store=priceStore(),rate=store&&store.rate(my.asset.symbol);
  if(rate>0)my.pending.push({rate,at:Date.now()});
 }
 try{
  const key=my.asset.id+':'+my.interval;
  let job;
  if(preloaded&&preloaded.key===key){my.control=preloaded.control;job=preloaded.job;preloaded=null}
  else job=fetchHistory(my.asset,my.interval,my.control);
  const result=await job;
  if(S!==my||my.token!==token)return;
  if(!result){
   my.broken=true;
   if(!my.arr.length)setMsg('Dati non disponibili. Nuovo tentativo in corso…');
   renderStatus();return;
  }
  const {rows,source,step,updating,warning}=result;
  my.source=source;my.fallback=source==='rpc';my.step=step;my.updating=updating;
  my.type=updating?'line':my.userType;
  my.arr=[];for(const r of rows)M.upsert(my.arr,r);
  for(const tick of my.pending)applyPrice(tick);
  my.pending=[];my.loaded=true;
  my.prec=M.decimalsOf(my.arr);
  buildSeries();
  my.first=firstLoad;my.full=true;
  my.broken=!!warning;
  setMsg(warning||null);syncToolbar();renderStatus();schedule();
 }catch(e){
  if(S!==my||my.token!==token||my.control.cancelled)return;
  my.broken=true;my.pending=[];
  setMsg('Storico temporaneamente non disponibile. Nuovo tentativo in corso…');
  renderStatus();
 }finally{if(my.token===token)my.loading=false}
}

function applyPrice(tick){
 const c=M.candleFromPrice(S.arr[S.arr.length-1],tick.rate,tick.at,S.step);
 if(!c)return;
 const precision=M.decimalsOf([c]);
 if(precision>S.prec){
  S.prec=precision;
  for(const series of [S.main,S.ma,S.ema])if(series)series.applyOptions({priceFormat:priceFormat()});
 }
 M.upsert(S.arr,c);
 S.minT=S.minT==null?c.t:Math.min(S.minT,c.t);
 if(S.arr.length>MAX_ROWS){S.arr.splice(0,200);S.full=true}
 schedule();
}
function onPrices(changes){
 if(!S)return;
 let selectedChanged=false;
 for(const tick of changes){
  if(tick.code!==S.asset.symbol.toUpperCase())continue;
  selectedChanged=true;
  if(!Number.isFinite(tick.at))continue;
  const samples=tick.samples||[tick];
  for(const sample of samples){
   if(!S.loaded||S.loading)S.pending.push(sample);
   applyPrice(sample);
  }
 }
 if(selectedChanged)schedule();
 renderStatus();
}

// ---------- stato, polling, watchdog ----------
function paintStatus(el,text,off){
 if(!el)return;
 const key=text+off;if(el._ye===key)return;el._ye=key;
 el.classList.toggle('is-off',off);el.innerHTML='<i></i> '+esc(text);
}
function renderStatus(){
 const store=priceStore(),marketLive=!!(store&&store.state().live);
 const alive=marketLive&&store.rate(S.asset.symbol)>0;
 const text=alive?'LIVE':S.broken?'Connessione ai dati interrotta':'MERCATO';
 paintStatus(document.getElementById('yeChartStatus'),text,!alive);
 paintStatus(document.querySelector('.pl-ticker .pl-live-indicator'),marketLive?'LIVE':'MERCATO',!marketLive);
 const side=document.getElementById('yeSideLive');
 if(side){setText(side,alive?'● LIVE':'● FERMO');side.classList.toggle('is-off',!alive)}
}
function watchdog(){
 if(!S)return;
 const now=Date.now();
 if(!S.loading&&((!S.loaded||S.broken)&&now-S.lastTry>RETRY_MS||(S.loaded&&S.source==='rpc'&&now-S.lastTry>RPC_REFRESH_MS)))load();
 renderStatus();
}

// ---------- ciclo di vita ----------
function select(asset,interval){
 abortAll();
 S.control={ctrls:new Set(),cancelled:false};
 S.token++;S.asset=asset;S.pair=asset.ohlc;S.symbol=asset.kraken;S.interval=interval;S.step=interval*60;
 S.arr=[];S.pending=[];S.loaded=false;S.loading=false;S.fallback=false;S.source=null;S.updating=false;S.type=S.userType;S.minT=null;S.appliedLastT=0;S.displayClose=null;
 S.hover=null;S.broken=false;S.lastTry=Date.now();S.legendHtml='';S.sideHtml='';S.prec=2;S.first=true;
 buildSeries();
 setMsg('Caricamento…');renderLegend();renderSide();syncToolbar();savePrefs();
 const store=priceStore();if(store){const rate=store.rate(asset.symbol),at=store.at(asset.symbol);if(rate>0&&at!=null)onPrices([{code:asset.symbol.toUpperCase(),rate,at:Date.now()}])}
 load();
}
function onBarClick(e){
 const b=e.target.closest('button[data-act]');if(!b||!S)return;
 const [act,val]=b.dataset.act.split(':');
 if(act==='int'){const v=Number(val);if(v!==S.interval)select(S.asset,v);return}
 if(act==='type'){if(val!==S.userType){S.userType=val;if(!S.updating){S.type=val;buildSeries();S.first=false;schedule()}syncToolbar();savePrefs()}return}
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
 if(!root||!asset)return false;
 if(S&&S.root===root&&root.isConnected){select(asset,S.interval);return true}
 destroy();
 const prefs=loadPrefs(),dom=buildDom(root);
 S={root,rootId,...dom,asset,pair:asset.ohlc,symbol:asset.kraken,interval:prefs.interval,type:prefs.type,userType:prefs.type,
  ind:{ma:prefs.ma,ema:prefs.ema,vol:prefs.vol},log:prefs.log,step:prefs.interval*60,prec:2,
  arr:[],pending:[],loaded:false,loading:false,fallback:false,token:0,control:{ctrls:new Set(),cancelled:false},
  broken:false,lastTry:0,lastFlush:0,
  timer:0,raf:0,minT:null,appliedLastT:0,full:true,first:true,hover:null,legendHtml:'',sideHtml:'',ariaAt:0,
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
 const store=priceStore();S.offPrices=store?store.onChange(onPrices):null;
 S.dog=setInterval(watchdog,1000);
 syncToolbar();
 select(asset,S.interval);
 return true;
}
function destroy(){
 if(!S)return;
 const my=S;
 abortAll();
 if(my.offPrices)my.offPrices();
 clearInterval(my.dog);clearTimeout(my.timer);cancelAnimationFrame(my.raf);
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
window.addEventListener('pagehide',()=>{destroy();clearPreload()});

window.YEChart={show,destroy,preload,clearPreload,
 headerPrice:assetId=>S&&S.rootId==='yeTvMain'&&S.asset.id===assetId?S.displayClose:null,
 _state:()=>S};
})();
