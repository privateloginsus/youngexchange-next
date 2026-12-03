/* Entrata grafica della schermata di accesso: monta la scena 3D (iframe); quando il cristallo atterra
   parte, una sola volta, la sequenza delle linee luminose (da youngexchange-login-v4.html): un filo esce
   dal cristallo, gli gira attorno, scende fino a campo/pulsante e ne disegna il contorno, poi l'elemento
   compare. Titolo, sottotitolo e testi compaiono in dissolvenza.
   Fallback: scena che non parte o 8 secondi senza atterraggio -> tutto subito visibile.
   Con prefers-reduced-motion nessuna animazione.
   app.js chiama YE_LOGIN.show() quando mostra l'accesso e YE_LOGIN.hide() entrando nel dashboard.
   Solo grafica: nessuna logica di autenticazione. */
(function(){'use strict';
var frame=null,timer=0,reduce=false,NS='http://www.w3.org/2000/svg';
try{reduce=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}
function root(){return document.getElementById('authScreen')}
function $(i){return document.getElementById(i)}

function focusFirst(){
  var a=root();if(!a||a.hidden)return;
  var cur=document.activeElement;if(cur&&cur!==document.body&&cur!==document.documentElement)return;
  var f=a.querySelector('.lg-step:not([hidden]) input');if(f)try{f.focus({preventScroll:true})}catch(e){}
}

/* ---------- sequenza delle linee luminose ---------- */
var intro={tok:0,svg:null,els:[],raf:0,timers:[],mo:null,on:false};
function stopIntro(){
  intro.tok++;intro.on=false;
  if(intro.raf)cancelAnimationFrame(intro.raf);intro.raf=0;
  intro.timers.forEach(clearTimeout);intro.timers=[];
  if(intro.mo){intro.mo.disconnect();intro.mo=null}
  removeEventListener('resize',endIntro);removeEventListener('scroll',endIntro);
  var a=root();if(a){a.removeEventListener('scroll',endIntro,true);a.removeEventListener('focusin',endIntro)}
  if(intro.svg&&intro.svg.parentNode)intro.svg.parentNode.removeChild(intro.svg);intro.svg=null;
  intro.els.forEach(function(e){e.style.opacity='';e.style.transition=''});intro.els=[];
}
// Fine (naturale o anticipata): niente linee residue, tutto visibile, focus sull'email se nessuno ha il focus.
function endIntro(){
  var was=intro.on;stopIntro();
  var a=root();if(a)a.classList.remove('lg-intro');
  if(was)focusFirst();
}
function rrPath(r,rad){var x=r.left,y=r.top,w=r.width,h=r.height,k=Math.min(rad,h/2,w/2),mx=x+w/2;
  return 'M'+mx+' '+y+' H'+(x+w-k)+' A'+k+' '+k+' 0 0 1 '+(x+w)+' '+(y+k)+' V'+(y+h-k)+' A'+k+' '+k+' 0 0 1 '+(x+w-k)+' '+(y+h)+' H'+(x+k)+' A'+k+' '+k+' 0 0 1 '+x+' '+(y+h-k)+' V'+(y+k)+' A'+k+' '+k+' 0 0 1 '+(x+k)+' '+y+' Z';}
function vis(el){if(!el||el.hidden)return false;var r=el.getBoundingClientRect();return r.width>0&&r.height>0}
function stageCenter(){var st=$('lgStage'),r=st?st.getBoundingClientRect():{left:0,width:innerWidth,top:0,height:innerHeight*.4};
  return{x:r.left+r.width/2,y:r.top+r.height*.5,r:Math.max(30,r.height*.3)};}

function runIntro(C){
  var a=root();if(!a)return;
  stopIntro();var tok=intro.tok;intro.on=true;
  var card=a.querySelector('.lg-card'),step=a.querySelector('.lg-step:not([hidden])');
  var Q=function(q){return card.querySelector(q)};
  // Piano [elemento, istante di comparsa in s, 1 = linea dal cristallo]: tempi del riferimento.
  var plan=[[Q('h1'),.3,0],[Q('.lg-sub'),.55,0]],LT=[1.7,2.2,3.2],li=0,pend=[];
  if(step)[].forEach.call(step.children,function(el){
    if(el.classList.contains('lg-err')||el.classList.contains('lg-warn')||!vis(el))return;
    var isLine=el.classList.contains('lg-fld')||el.classList.contains('lg-btn')||el.classList.contains('lg-btn2');
    if(isLine){var t=li<LT.length?LT[li]:LT[LT.length-1]+(li-LT.length+1)*.5;li++;
      pend.forEach(function(p){plan.push([p,t-.1,0])});pend=[];plan.push([el,t,1]);}
    else pend.push(el);});
  var lastLine=li?plan[plan.length-1][1]:1.7;
  pend.forEach(function(p){plan.push([p,lastLine+.4,0])});
  plan.push([Q('.lg-alt'),3.9,0],[Q('.lg-cfeats'),4.1,0]);

  var svg=document.createElementNS(NS,'svg');svg.setAttribute('class','lg-fx');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
  a.appendChild(svg);intro.svg=svg;
  var vw=innerWidth,k=Math.max(.45,Math.min(1,vw/1200)),base=Math.max(28,Math.min(46,(C.r||60)*.55)),lines=[],idx=0,endT=4.6;
  plan.forEach(function(p){var el=p[0];if(!el||!vis(el))return;
    intro.els.push(el);el.style.transition='opacity .7s ease';endT=Math.max(endT,p[1]+.75);
    if(!p[2]){intro.timers.push(setTimeout(function(){if(tok===intro.tok)el.style.opacity='1'},p[1]*1000));return}
    var box=el.classList.contains('lg-fld')?el.querySelector('input'):el,rect=box.getBoundingClientRect();
    var rad=parseFloat(getComputedStyle(box).borderTopLeftRadius)||12;
    var R=base+idx*base*.26,a0=idx*1.3+.4,rx=R,ry=R*.5,
      P0={x:C.x+Math.cos(a0)*rx,y:C.y+Math.sin(a0)*ry},P1={x:C.x-Math.cos(a0)*rx,y:C.y-Math.sin(a0)*ry},
      T={x:rect.left+rect.width/2,y:rect.top},dx=T.x>=C.x?1:-1;
    var dS='M'+P0.x+' '+P0.y+' A'+rx+' '+ry+' 0 0 1 '+P1.x+' '+P1.y+' A'+rx+' '+ry+' 0 0 1 '+P0.x+' '+P0.y+
      ' C'+(P0.x+dx*170*k)+' '+(P0.y-150*k)+' '+(T.x-dx*120*k)+' '+(T.y-130*k)+' '+T.x+' '+T.y;
    var ps=document.createElementNS(NS,'path'),po=document.createElementNS(NS,'path'),hd=document.createElementNS(NS,'circle');
    ps.setAttribute('class','st');ps.setAttribute('d',dS);po.setAttribute('d',rrPath(rect,rad));hd.setAttribute('r','3');hd.style.opacity=0;
    svg.appendChild(ps);svg.appendChild(po);svg.appendChild(hd);
    var Ls=ps.getTotalLength(),Lo=po.getTotalLength();
    ps.style.strokeDasharray=Ls;po.style.strokeDasharray=Lo;ps.style.strokeDashoffset=Ls;po.style.strokeDashoffset=Lo;
    lines.push({el:el,ps:ps,po:po,hd:hd,Ls:Ls,Lo:Lo,t0:p[1]-1.5,rv:p[1]});idx++;});

  // Un cambio di passo, un ridimensionamento o uno scorrimento chiudono subito la sequenza (le linee non resterebbero allineate).
  intro.mo=new MutationObserver(endIntro);
  [].forEach.call(a.querySelectorAll('.lg-step'),function(s){intro.mo.observe(s,{attributes:true,attributeFilter:['hidden']})});
  addEventListener('resize',endIntro);addEventListener('scroll',endIntro,{passive:true});a.addEventListener('scroll',endIntro,true);a.addEventListener('focusin',endIntro);

  var t0=performance.now(),last=t0,slow=0,nf=0;
  function cl(v){return v<0?0:v>1?1:v}
  function step_(now){
    if(tok!==intro.tok)return;
    var T=(now-t0)/1000,alive=false;
    // Computer lento: se i primi fotogrammi superano ~33 ms si tolgono gli aloni (filtri) e resta la sequenza.
    if(nf<24){nf++;if(now-last>33)slow++;if(slow>=3&&svg.getAttribute('class')==='lg-fx')svg.setAttribute('class','lg-fx lite')}last=now;
    lines.forEach(function(L){var e=T-L.t0,sp=cl(e/.9),op=cl((e-.9)/.9);
      L.ps.style.strokeDashoffset=L.Ls*(1-sp);L.ps.style.opacity=.9*(1-cl((e-1)/.6));
      L.po.style.strokeDashoffset=L.Lo*(1-op);
      var pt=null;if(e>0&&e<1.8)pt=op>0?L.po.getPointAtLength(op*L.Lo):L.ps.getPointAtLength(sp*L.Ls);
      if(pt){L.hd.setAttribute('cx',pt.x);L.hd.setAttribute('cy',pt.y);L.hd.style.opacity=1}else L.hd.style.opacity=0;
      if(T>=L.rv&&L.el.style.opacity!=='1')L.el.style.opacity='1';
      L.po.style.opacity=T>L.rv+.3?Math.max(0,1-(T-L.rv-.3)/.7):1;
      if(T<L.rv+1.1)alive=true;});
    if(T<endT||alive)intro.raf=requestAnimationFrame(step_);else{intro.raf=0;endIntro()}}
  intro.raf=requestAnimationFrame(step_);
}

/* ---------- entrata ---------- */
// Mostra tutto subito (fallback, reduced motion).
function reveal(){
  clearTimeout(timer);timer=0;
  var a=root();if(!a)return;
  var pre=a.classList.contains('lg-pre');
  a.classList.remove('lg-pre');
  if(pre||intro.on){stopIntro();a.classList.remove('lg-intro');focusFirst()}
}
// Il cristallo è atterrato: parte la sequenza (una sola volta per ogni comparsa della schermata).
function landed(d){
  var a=root();if(!a||!a.classList.contains('lg-pre'))return;
  clearTimeout(timer);timer=0;
  if(reduce||a.hidden){reveal();return}
  var C=stageCenter();
  if(d&&isFinite(d.x)&&isFinite(d.y)&&d.x>=0&&d.y>=0&&d.x<=innerWidth&&d.y<=innerHeight){C.x=+d.x;C.y=+d.y;if(isFinite(d.r)&&d.r>0)C.r=+d.r}
  a.classList.remove('lg-pre');
  try{runIntro(C)}catch(e){endIntro()}
}

// Il cristallo atterra sopra il riquadro: il bordo inferiore dell'area #lgStage.
function postStage(){
  if(!frame||!frame.contentWindow)return;
  var st=$('lgStage');if(!st)return;
  var b=st.getBoundingClientRect().bottom;
  if(b>0)frame.contentWindow.postMessage({type:'ye-login-stage',bottom:b},location.origin);
}
function pointer(e){
  if(frame&&frame.contentWindow)frame.contentWindow.postMessage({type:'ye-gem-pointer',x:e.clientX/innerWidth*2-1,y:e.clientY/innerHeight*2-1},location.origin);
}

function show(){
  var a=root();if(!a)return;
  if(frame){postStage();return}
  if(reduce)reveal();
  // Gli 8 secondi contano dal caricamento della pagina: non si riparte se il timer è già attivo.
  else{a.classList.add('lg-pre','lg-intro');if(!timer)timer=setTimeout(reveal,8000)}
  frame=document.createElement('iframe');
  frame.className='lg-scene';
  frame.src='ye-login-scene.html?v=3';
  frame.title='';
  frame.setAttribute('aria-hidden','true');
  frame.tabIndex=-1;
  frame.addEventListener('load',postStage);
  frame.addEventListener('error',reveal);
  a.insertBefore(frame,a.firstChild);
  addEventListener('resize',postStage);
  addEventListener('pointermove',pointer,{passive:true});
}

// Nel dashboard la scena 3D non serve: la si rimuove per non consumare GPU.
function hide(){
  clearTimeout(timer);timer=0;
  stopIntro();
  if(frame){frame.remove();frame=null}
  removeEventListener('resize',postStage);
  removeEventListener('pointermove',pointer);
  var a=root();if(a)a.classList.remove('lg-pre','lg-intro');
}

addEventListener('message',function(e){
  if(e.origin!==location.origin||!frame||e.source!==frame.contentWindow)return;
  var t=e.data&&e.data.type;
  if(t==='ye-login-landed')landed(e.data);
  else if(t==='ye-login-fail')reveal();
});

// I testi del riquadro restano nascosti fino all'atterraggio (la classe è aggiunta solo se questo script gira).
(function(){var a=root();if(a&&!reduce&&a.classList.contains('lg-pre'))a.classList.add('lg-intro')})();
// Rete di sicurezza: se app.js non chiama show() (errore all'avvio), il riquadro compare comunque.
if(reduce)reveal();else timer=setTimeout(reveal,8000);

window.YE_LOGIN={show:show,hide:hide,reveal:reveal};
})();
