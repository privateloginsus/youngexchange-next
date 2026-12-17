// ============================================================================
// Grafico "Analisi dei mercati" — YoungExchange.
// Rendering con TradingView Lightweight Charts™ (Apache 2.0, vendor/), dati
// reali da una sola fonte per grafico (RPC ye_price_candles, Kraken REST oppure
// Linea a 1 minuto, vedi YE_CHART_MATH.pickSeries) e tick live della stessa fonte.
// ============================================================================
(function(){
'use strict';
const M=window.YE_CHART_MATH,LW=window.LightweightCharts;
if(!M||!LW){console.warn('Grafico non disponibile: libreria assente');return}

const INTERVALS=[[1,'1m'],[5,'5m'],[15,'15m'],[30,'30m'],[60,'1H'],[240,'4H'],[1440,'1G']];
const TYPES=[['candles','Candele','a candele'],['line','Linea','a linea'],['area','Area','ad area'],['ha','Heikin Ashi','Heikin Ashi']];
const UP='#2ee59d',DOWN='#ff5d6c',MA_COLOR='#f5c451',EMA_COLOR='#6aa8ff';
const VOL_UP='rgba(46,229,157,.36)',VOL_DOWN='rgba(255,93,108,.36)';
const FLUSH_MS=100,MAX_ROWS=1500,RETRY_MS=5000,RPC_REFRESH_MS=60000,JUMP_RELOAD_MS=15000;
const PREF_KEY='yeChartPrefs';
const nfCache=new Map();
const locale=()=>window.YEI18N?.locale?.()||'it-IT';
const nf=(min,max=min)=>{const k=locale()+'/'+min+'/'+max;let f=nfCache.get(k);if(!f){f=new Intl.NumberFormat(locale(),{minimumFractionDigits:min,maximumFractionDigits:max});nfCache.set(k,f)}return f};
const tz=o=>window.YEI18N?.dateOptions?window.YEI18N.dateOptions(o):o;
const makeDtf=()=>({
 hm:new Intl.DateTimeFormat(locale(),tz({hour:'2-digit',minute:'2-digit'})),
 d:new Intl.DateTimeFormat(locale(),tz({day:'numeric',month:'short'})),
 m:new Intl.DateTimeFormat(locale(),tz({month:'short'})),
 y:new Intl.DateTimeFormat(locale(),tz({year:'numeric'})),
 full:new Intl.DateTimeFormat(locale(),tz({weekday:'short',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})),
 fullD:new Intl.DateTimeFormat(locale(),tz({weekday:'short',day:'2-digit',month:'short',year:'numeric'}))
});
let dtf=makeDtf();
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
 try{
  const p=S.asset.stable?loadPrefs():{type:S.userType,ma:S.ind.ma,ema:S.ind.ema};
  localStorage.setItem(PREF_KEY,JSON.stringify({...p,interval:S.interval,vol:S.ind.vol,log:S.log}));
 }catch(e){}
}

// ---------- utilità ----------
// Serie e scala restano in euro (dati del server/Kraken); solo le etichette usano la valuta di visualizzazione.
const curCode=()=>window.YECurrency?.code?.()||'EUR';
const toDisp=v=>{try{return window.YECurrency?window.YECurrency.convert(v):v}catch(e){return v}};
const fmtPrice=v=>{const d=toDisp(v),a=Math.abs(d);return nf(2,a<.01?8:a<1?4:2).format(d)};
const fmtMoney=v=>{try{return window.YECurrency?window.YECurrency.formatPrice(v):fmtPrice(v)+' €'}catch(e){return fmtPrice(v)+' €'}};
const priceStore=()=>window.YELivePrices||window.YEPrices;
const intervalLabel=()=>{
 if(S.updating&&S.step===60&&S.interval!==1)return '1m';
 const i=INTERVALS.find(x=>x[0]===S.interval);return i?i[1]:S.interval+'m';
};
function findIdx(arr,t){let lo=0,hi=arr.length-1;while(lo<=hi){const m=(lo+hi)>>1;if(arr[m].t===t)return m;if(arr[m].t<t)lo=m+1;else hi=m-1}return-1}
function setText(el,text){if(el&&el._yeSourceText!==text){el._yeSourceText=text;el.textContent=text}}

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
 const hide=(act,off)=>{const b=S.bar.querySelector('[data-act="'+act+'"]');if(b)b.hidden=off};
 hide('ind:vol',S.fallback);
 hide('ind:ma',S.loaded&&(S.updating||S.arr.length<20));
 hide('ind:ema',S.loaded&&(S.updating||S.arr.length<50));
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
  timeScale:{borderVisible:false,timeVisible:true,secondsVisible:false,rightOffset:5,barSpacing:10,minBarSpacing:6,fixLeftEdge:false,tickMarkFormatter:tickFmt},
  localization:{locale:window.YEI18N?.locale?.()||'it-IT',timeFormatter:t=>(S&&S.step>=86400?dtf.fullD:dtf.full).format(new Date(t*1000))},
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
 const precision=S.asset.stable?Math.max(4,S.prec):S.prec,min=Math.pow(10,-precision);
 return{type:'custom',minMove:min,formatter:v=>S.asset.stable?nf(2,precision).format(toDisp(v)):fmtPrice(v)};
}
function buildSeries(){
 for(const k of['vol','main','ma','ema'])if(S[k]){S.chart.removeSeries(S[k]);S[k]=null}
 const pf=priceFormat();
 S.vol=S.chart.addSeries(LW.HistogramSeries,{priceFormat:{type:'volume'},priceScaleId:'vol',lastValueVisible:false,priceLineVisible:false,visible:S.ind.vol&&!S.fallback});
 S.chart.priceScale('vol').applyOptions({scaleMargins:{top:.8,bottom:0},borderVisible:false});
 const common={priceFormat:pf,lastValueVisible:true,priceLineVisible:true,priceLineSource:LW.PriceLineSource.LastBar,priceLineStyle:LW.LineStyle.Dashed,priceLineWidth:1,
  ...(S.asset.stable?{autoscaleInfoProvider:stableScale}:{})};
 const accent=S.asset.accent||S.asset.color||UP;
 if(S.type==='line')S.main=S.chart.addSeries(LW.LineSeries,{...common,color:accent,lineWidth:2,pointMarkersVisible:!!S.updating&&S.arr.length<30,pointMarkersRadius:3});
 else if(S.type==='area')S.main=S.chart.addSeries(LW.AreaSeries,{...common,lineColor:accent,topColor:accent+'44',bottomColor:accent+'00',lineWidth:2});
 else S.main=S.chart.addSeries(LW.CandlestickSeries,{...common,upColor:UP,downColor:DOWN,borderUpColor:UP,borderDownColor:DOWN,wickUpColor:UP,wickDownColor:DOWN,autoscaleInfoProvider:S.asset.stable?stableScale:robustScale});
 const line=color=>({color,lineWidth:1.5,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,priceFormat:pf});
 S.ma=S.chart.addSeries(LW.LineSeries,{...line(MA_COLOR),visible:S.ind.ma});
 S.ema=S.chart.addSeries(LW.LineSeries,{...line(EMA_COLOR),visible:S.ind.ema});
 S.lineDir=null;S.full=true;S.appliedLastT=0;
 applyScaleOptions();
}
// L'asse segue le candele visibili senza allargarsi per un'ombra isolata.
function robustScale(original){
 const base=original();
 if(!S||!S.view||!S.view.length||!base||!base.priceRange)return base;
 const lr=S.chart.timeScale().getVisibleLogicalRange&&S.chart.timeScale().getVisibleLogicalRange();
 const rows=lr?S.view.slice(Math.max(0,Math.floor(lr.from)),Math.max(0,Math.ceil(lr.to)+1)):S.view;
 const r=M.robustRange(rows);
 return r?{...base,priceRange:{minValue:r.min,maxValue:r.max}}:base;
}
function stableScale(original){
 const base=original();
 if(!S||!S.view||!S.view.length||!base||!base.priceRange)return base;
 const range=S.chart.timeScale().getVisibleLogicalRange();
 if(range&&(range.to<0||range.from>=S.view.length))return base;
 const index=range?Math.min(S.view.length-1,Math.floor(range.to)):S.view.length-1;
 const price=S.view[index].c;
 return {...base,priceRange:{
  minValue:Math.min(base.priceRange.minValue,price*.997),
  maxValue:Math.max(base.priceRange.maxValue,price*1.003)
 }};
}
function applyScaleOptions(){
 S.chart.priceScale('right').applyOptions({mode:S.log?LW.PriceScaleMode.Logarithmic:LW.PriceScaleMode.Normal,scaleMargins:{top:.1,bottom:S.ind.vol&&!S.fallback?.24:.08}});
 S.chart.applyOptions({timeScale:{timeVisible:S.step<86400}});
}
function fitView(){
 const ts=S.chart.timeScale(),count=S.arr.length,width=ts.width();
 S.chart.priceScale('right').applyOptions({autoScale:true});
 if(!count||width<=0)return;
 ts.fitContent();
 ts.applyOptions({rightOffset:5,minBarSpacing:6,maxBarSpacing:width});
 if(count===1){ts.setVisibleLogicalRange({from:-.5,to:.5});return}
 // Riserva il 3% per lato ai centri delle barre, mantenendo almeno 6 px tra loro.
 const visible=Math.min(count,160,Math.max(2,Math.floor(width*.94/6)+1));
 const padding=(visible-1)*.03/.94;
 ts.setVisibleLogicalRange({from:count-visible+.5-padding,to:count-1-.5+padding});
}

const barOf=(r,type)=>{
 if(type==='line'||type==='area')return{time:r.t,value:r.c};
 const color=r.c>=r.o?UP:DOWN;
 return{time:r.t,open:r.o,high:r.h,low:r.l,close:r.c,color,borderColor:color,wickColor:color};
};
const volOf=r=>r.v==null?{time:r.t}:{time:r.t,value:r.v,color:r.c>=r.o?VOL_UP:VOL_DOWN};
const indicatorOf=p=>p.value==null?{time:p.t}:{time:p.t,value:p.value};

function flush(){
 S.raf=0;
 if(!S||!S.chart)return;
 S.lastFlush=performance.now();
 const arr=S.arr;
 if(!arr.length){S.view=null;S.main.setData([]);S.vol.setData([]);S.ma.setData([]);S.ema.setData([]);S.full=false;S.minT=null;S.appliedLastT=0;S.displayClose=null;renderLegend();renderSide();if(window.YE_HOOKS&&window.YE_HOOKS.refreshHeader)window.YE_HOOKS.refreshHeader();return}
 const incremental=!S.full&&S.minT!=null&&S.minT>=S.appliedLastT&&S.appliedLastT>0;
 const view=S.type==='ha'?M.heikinAshi(arr):arr;
 S.view=view;
 const maPts=S.ind.ma&&!S.updating?M.sma(arr,20,S.step):[],emaPts=S.ind.ema&&!S.updating?M.ema(arr,50,S.step):[];
 if(!incremental){
  S.main.setData(view.map(r=>barOf(r,S.type)));
  S.vol.setData(S.fallback?[]:view.map(volOf));
  S.ma.setData(maPts.map(indicatorOf));
  S.ema.setData(emaPts.map(indicatorOf));
  if(S.first){S.first=false;fitView()}
 }else{
  const from=S.minT;
  for(let i=0;i<view.length;i++)if(view[i].t>=from){S.main.update(barOf(view[i],S.type));if(!S.fallback)S.vol.update(volOf(view[i]))}
  for(const p of maPts)if(p.t>=from)S.ma.update(indicatorOf(p));
  for(const p of emaPts)if(p.t>=from)S.ema.update(indicatorOf(p));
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
  S.chartEl.setAttribute('aria-label','Grafico '+t[2]+' '+S.asset.symbol+'/'+curCode()+', intervallo '+intervalLabel()+', ultimo prezzo '+fmtMoney(last.c))}
}
function schedule(){
 if(!S||S.timer||S.raf)return;
 const wait=Math.max(0,FLUSH_MS-(performance.now()-S.lastFlush));
 const my=S;
 S.timer=setTimeout(()=>{my.timer=0;if(S===my)my.raf=requestAnimationFrame(flush)},wait);
}
function forceFlush(){S.full=true;schedule()}

function renderLegend(){
 if(!S||!S.arr.length){if(S)S.legend.innerHTML='<span class="ye-tv-sym">'+esc(S.asset.symbol)+'/'+curCode()+'</span><span class="ye-tv-int">'+esc(intervalLabel())+'</span>'+(S.updating?'<span class="ye-tv-when">'+esc(lineNote())+'</span>':'');return}
 const view=S.type==='ha'?M.heikinAshi(S.arr):S.arr;
 let c=null;
 if(S.hover){const i=findIdx(view,S.hover);if(i>=0)c=view[i]}
 const hovering=!!c;if(!c)c=view[view.length-1];
 const chg=(c.c-c.o)/c.o*100,cls=c.c>=c.o?'up':'down';
 const html='<span class="ye-tv-sym">'+esc(S.asset.symbol)+'/'+curCode()+'</span><span class="ye-tv-int">'+esc(intervalLabel())+'</span>'
  +'<span class="ye-tv-ohlc '+cls+'"><b>O</b>'+fmtPrice(c.o)+'<b>H</b>'+fmtPrice(c.h)+'<b>L</b>'+fmtPrice(c.l)+'<b>C</b>'+fmtPrice(c.c)
  +'<i>'+(chg>=0?'+':'')+nf(2).format(chg)+'%</i></span>'
  +(hovering?'<span class="ye-tv-when">'+esc((S.step>=86400?dtf.fullD:dtf.full).format(new Date(c.t*1000)))+'</span>':'')
  +(S.updating?'<span class="ye-tv-when">'+esc(lineNote())+'</span>':'');
 if(html!==S.legendHtml){S.legendHtml=html;S.legend.innerHTML=html}
}
const lineNote=()=>S.note||'Storico in aggiornamento';
function renderSide(){
 const el=document.getElementById('yeChartSummaryMain');if(!el)return;
 const store=priceStore();
 if(!S.arr.length||(S.source==='kraken'&&(!store||!(store.rate(S.asset.symbol)>0)))){
  el.innerHTML=['Apertura','Massimo','Minimo','Chiusura','Variazione','Volume'].map(k=>'<div><span>'+k+'</span><strong>—</strong></div>').join('');
  S.sideHtml=el.innerHTML;return;
 }
 const view=S.type==='ha'?M.heikinAshi(S.arr):S.arr;
 const c=view[view.length-1],chg=(c.c-c.o)/c.o*100,eur=fmtMoney;
 const vol=S.fallback||!(c.v>0)?'—':nf(0,c.v>=100?0:c.v>=1?2:4).format(c.v)+' '+S.asset.symbol;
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
function normalizedRows(rows,normalize,interval){
 const result=[];let future=0;
 const lastBucket=Math.floor(Date.now()/(interval*60000))*interval*60;
 for(const raw of rows){
  const row=normalize(raw),t=row&&(row.t>=1e11?row.t/1000:row.t);
  if(row&&Math.floor(t/(interval*60))*interval*60<=lastBucket)result.push(row);
  else if(row)future++;
 }
 if(future)console.warn('[YEChart] Candele future ignorate:',future,'intervallo:',interval);
 return result;
}
// Diagnostica: localStorage 'ye-chart-debug' = simbolo dell'asset (es. 'BTC').
function debugFor(asset,interval){
 try{if(localStorage.getItem('ye-chart-debug')!==asset.symbol.toUpperCase())return null}catch(e){return null}
 return(stage,rows)=>debugCandles(asset.symbol.toUpperCase()+' '+interval+'m',stage,rows);
}
function debugCandles(label,stage,rows){
 const times=rows.map(r=>typeof r.t==='string'?Date.parse(r.t)/1000:Number(r.t)).filter(Number.isFinite);
 const seconds=times.map(t=>t>=1e11?t/1000:t),deltas=seconds.slice(1).map((t,i)=>t-seconds[i]);
 console.debug('[grafico '+label+']',stage,{
  count:rows.length,first:seconds.length?new Date(seconds[0]*1000).toISOString():null,
  last:seconds.length?new Date(seconds[seconds.length-1]*1000).toISOString():null,
  duplicates:seconds.length-new Set(seconds).size,
  order:deltas.every(d=>d>0)?'crescente':deltas.every(d=>d<0)?'decrescente':'misto',
  units:[...new Set(rows.map(r=>typeof r.t==='string'?'ISO':Number(r.t)>=1e11?'ms':'s'))],
  intervalsSeconds:[...new Set(deltas)].sort((a,b)=>a-b)
 });
}
async function fetchKraken(pair,interval,control){
 const j=await getJson('https://api.kraken.com/0/public/OHLC?pair='+encodeURIComponent(pair)+'&interval='+interval,10000,control);
 if(j.error&&j.error.length)throw Error(j.error.join(', '));
 const key=Object.keys(j.result||{}).find(k=>k!=='last');if(!key)throw Error('OHLC assente');
 return normalizedRows(j.result[key],M.fromKrakenRest,interval);
}
async function fetchPriceCandles(asset,interval,limit,control){
 if(!window.sb||typeof window.sb.rpc!=='function')throw Error('Servizio storico non disponibile');
 const ctrl=new AbortController();control.ctrls.add(ctrl);
 let timer;
 try{
  let req=window.sb.rpc('ye_price_candles',{p_currency:asset.symbol.toUpperCase(),p_minutes:interval,p_limit:limit});
  if(req&&typeof req.abortSignal==='function')req=req.abortSignal(ctrl.signal);
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{ctrl.abort();reject(Error('Timeout storico prezzi'))},10000)});
  const res=await Promise.race([Promise.resolve(req),timeout]);
  if(!res||res.error)throw Error(res?.error?.message||'Risposta storico non disponibile');
  if(!Array.isArray(res.data))throw Error('Risposta storico non valida');
  const debug=limit===300?debugFor(asset,interval):null;if(debug)debug('grezzi',res.data);
  return normalizedRows(res.data,M.fromPriceCandle,interval);
 }finally{clearTimeout(timer);control.ctrls.delete(ctrl)}
}
// Una sola fonte per grafico, mai mescolata: Kraken e server in parallelo (vedi M.pickSeries).
async function fetchHistory(asset,interval,control){
 const res=await M.pickSeries({
  server:()=>fetchPriceCandles(asset,interval,300,control),
  kraken:asset.ohlc?()=>fetchKraken(asset.ohlc,interval,control):null,
  line:()=>fetchPriceCandles(asset,1,M.LIMITS.line,control),
  price:()=>window.YEPrices?window.YEPrices.rate(asset.symbol):null
 },interval*60,{now:Date.now(),cancelled:()=>control.cancelled,stable:!!asset.stable,diagnostic:debugFor(asset,interval)});
 if(!res)return null;
 return{rows:res.rows,source:res.source,step:res.step,updating:res.source==='line',note:res.note||null,stats:res};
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
 my.loading=true;my.lastTry=Date.now();
 if(my.loaded){
  const tick=serverTick(my.asset);
  if(tick)my.pending.push(tick);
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
  const {rows,source,step,updating,note}=result;
  my.source=source;my.step=step;my.updating=updating;my.note=note;my.stats=result.stats;
  my.fallback=source!=='kraken'||!rows.some(r=>r.v>0);
  my.type=updating?'line':my.userType;
  my.arr=rows.map(r=>({...r}));
  my.loaded=true;
  my.minT=null;my.full=true;my.first=true;
  const pending=my.pending;my.pending=[];
  for(const tick of pending)if(tickFits(tick))applyPrice(tick);
  {const debug=debugFor(my.asset,my.interval);if(debug)debug('unione tick live ('+source+')',my.arr)}
  my.prec=M.decimalsOf(my.arr);
  buildSeries();
  my.broken=false;
  setMsg(null);syncToolbar();renderStatus();schedule();
 }catch(e){
  if(S!==my||my.token!==token||my.control.cancelled)return;
  my.broken=true;my.pending=[];
  setMsg('Storico temporaneamente non disponibile. Nuovo tentativo in corso…');
  renderStatus();
 }finally{if(my.token===token)my.loading=false}
}

// I tick seguono la fonte del grafico: prezzi server (YEPrices) per lo storico
// server e la Linea, ticker Kraken (YELivePrices) per le candele Kraken.
const tickFits=tick=>S.source==='kraken'?tick.src==='kraken':tick.src==='server';
function serverTick(asset){
 const store=window.YEPrices,rate=store&&store.rate(asset.symbol);
 if(!(rate>0))return null;
 const at=store.at?store.at(asset.symbol):null;
 return{rate,at:Number.isFinite(at)?at:Date.now(),src:'server'};
}
function applyPrice(tick){
 if(Math.floor(tick.at/1000/S.step)!==Math.floor(Date.now()/1000/S.step))return;
 const res=M.applyTick(S.arr,tick.rate,tick.at,S.step,{stable:!!S.asset.stable});
 if(res.reload){
  // Tick anomalo: non si disegna, si ricaricano le candele dalla fonte.
  const now=Date.now();
  if(!S.loading&&now-(S.jumpReloadAt||0)>JUMP_RELOAD_MS){S.jumpReloadAt=now;S.lastTry=now;load()}
  return;
 }
 if(res.changed==null)return;
 {const debug=debugFor(S.asset,S.interval);if(debug)debug('unione tick live ('+S.source+')',S.arr)}
 const last=S.arr[S.arr.length-1],precision=M.decimalsOf([last]);
 if(precision>S.prec){
  S.prec=precision;
  for(const series of [S.main,S.ma,S.ema])if(series)series.applyOptions({priceFormat:priceFormat()});
 }
 S.minT=S.minT==null?res.changed:Math.min(S.minT,res.changed);
 if(S.arr.length>MAX_ROWS){S.arr.splice(0,S.arr.length-MAX_ROWS+200);S.full=true}
 schedule();
}
function onTicks(changes,src){
 if(!S)return;
 let selectedChanged=false;
 for(const tick of changes){
  if(tick.code!==S.asset.symbol.toUpperCase())continue;
  if(src==='kraken'&&tick.source!=='kraken')continue;
  selectedChanged=true;
  if(!Number.isFinite(tick.at))continue;
  for(const sample of tick.samples||[tick]){
   const t={rate:sample.rate,at:sample.at,src};
   if(!S.loaded||S.loading){S.pending.push(t);continue}
   if(tickFits(t))applyPrice(t);
  }
 }
 if(selectedChanged)schedule();
 renderStatus();
}
const onServerPrices=changes=>onTicks(changes,'server');
const onLivePrices=changes=>onTicks(changes,'kraken');

// ---------- stato, polling, watchdog ----------
function paintStatus(el,text,off){
 if(!el)return;
 const key=text+off;if(el._ye===key)return;el._ye=key;
 el.classList.toggle('is-off',off);el.innerHTML='<i></i> '+esc(text);
}
function renderStatus(){
 const store=window.YEPrices,marketLive=!!(store&&(store.marketState||store.state)().live);
 const at=store&&store.at(S.asset.symbol);
 const alive=!!(at!=null&&Date.now()-at<5*60*1000&&store.rate(S.asset.symbol)>0);
 const text=alive?'LIVE':S.broken?'Connessione ai dati interrotta':'MERCATO';
 paintStatus(document.getElementById('yeChartStatus'),text,!alive);
 paintStatus(document.querySelector('.pl-ticker .pl-live-indicator'),marketLive?'LIVE':'MERCATO',!marketLive);
 const side=document.getElementById('yeSideLive');
 if(side){setText(side,alive?'● LIVE':at==null?'● IN ATTESA':'● FERMO');side.classList.toggle('is-off',!alive)}
}
function watchdog(){
 if(!S)return;
 const now=Date.now();
 if(!S.loading&&((!S.loaded||S.broken)&&now-S.lastTry>RETRY_MS||(S.loaded&&S.source!=='kraken'&&now-S.lastTry>RPC_REFRESH_MS)))load();
 renderStatus();
}

// ---------- ciclo di vita ----------
function select(asset,interval){
 abortAll();
 S.control={ctrls:new Set(),cancelled:false};
 S.token++;S.asset=asset;S.pair=asset.ohlc;S.symbol=asset.kraken;S.interval=interval;S.step=interval*60;
 S.arr=[];S.pending=[];S.loaded=false;S.loading=false;S.fallback=false;S.source=null;S.updating=false;S.note=null;S.jumpReloadAt=0;S.view=null;S.type=S.userType;S.minT=null;S.appliedLastT=0;S.displayClose=null;
 S.hover=null;S.broken=false;S.lastTry=Date.now();S.legendHtml='';S.sideHtml='';S.prec=2;S.first=true;
 buildSeries();
 setMsg('Caricamento…');renderLegend();renderSide();syncToolbar();savePrefs();
 const tick=serverTick(asset);if(tick)S.pending.push(tick);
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
function setLocale(){
 nfCache.clear();dtf=makeDtf();
 if(!S||!S.chart)return;
 S.chart.applyOptions({localization:{locale:locale(),timeFormatter:t=>(S&&S.step>=86400?dtf.fullD:dtf.full).format(new Date(t*1000))}});
 for(const series of [S.main,S.ma,S.ema])if(series)series.applyOptions({priceFormat:priceFormat()});
 S.legendHtml=S.sideHtml=null;renderLegend();renderSide();schedule();
}
window.addEventListener('ye:languagechange',setLocale);
window.addEventListener('ye:currencychange',setLocale);
window.addEventListener('ye:timezonechange',setLocale);

function show(rootId,asset){
 const root=document.getElementById(rootId);
 if(!root||!asset)return false;
 if(S&&S.root===root&&root.isConnected){
  if(asset.stable){S.userType='line';S.ind.ma=false;S.ind.ema=false}
  else if(S.asset.stable){const p=loadPrefs();S.userType=p.type;S.ind.ma=p.ma;S.ind.ema=p.ema}
  select(asset,S.interval);return true;
 }
 destroy();
 const prefs=loadPrefs(),dom=buildDom(root);
 if(asset.stable){prefs.type='line';prefs.ma=false;prefs.ema=false}
 S={root,rootId,...dom,asset,pair:asset.ohlc,symbol:asset.kraken,interval:prefs.interval,type:prefs.type,userType:prefs.type,
  ind:{ma:prefs.ma,ema:prefs.ema,vol:prefs.vol},log:prefs.log,step:prefs.interval*60,prec:2,
  arr:[],pending:[],loaded:false,loading:false,fallback:false,token:0,control:{ctrls:new Set(),cancelled:false},
  broken:false,lastTry:0,lastFlush:0,
  timer:0,raf:0,resizeRaf:0,minT:null,appliedLastT:0,full:true,first:true,hover:null,legendHtml:'',sideHtml:'',ariaAt:0,
  fs:false,pseudoFs:false};
 createChart();
 S.bar.addEventListener('click',onBarClick);
 S.ro=new ResizeObserver(entries=>{
  const r=entries[0].contentRect;
  if(S&&S.chart&&r.width>0&&r.height>0){
   const my=S;
   my.chart.applyOptions({width:Math.floor(r.width),height:Math.floor(r.height)});
   cancelAnimationFrame(my.resizeRaf);
   my.resizeRaf=requestAnimationFrame(()=>{
    my.resizeRaf=0;
    if(S===my&&my.loaded&&my.arr.length)fitView();
   });
  }
 });
 S.ro.observe(S.chartEl);
 document.addEventListener('fullscreenchange',onFsChange);
 document.addEventListener('keydown',onKey);
 const offs=[];
 if(window.YEPrices&&window.YEPrices.onChange)offs.push(window.YEPrices.onChange(onServerPrices));
 if(window.YELivePrices&&window.YELivePrices.onChange)offs.push(window.YELivePrices.onChange(onLivePrices));
 S.offPrices=()=>offs.forEach(off=>off());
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
 clearInterval(my.dog);clearTimeout(my.timer);cancelAnimationFrame(my.raf);cancelAnimationFrame(my.resizeRaf);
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

window.YEChart={show,destroy,preload,clearPreload,setLocale,
 headerPrice:assetId=>S&&S.rootId==='yeTvMain'&&S.asset.id===assetId?S.displayClose:null,
 _state:()=>S};
})();
