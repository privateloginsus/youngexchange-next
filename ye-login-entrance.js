/* Entrata grafica della schermata di accesso: monta la scena 3D (iframe) e mostra
   riquadro e copyright con dissolvenza quando il cristallo atterra.
   Fallback: scena che non parte o 7 secondi. Con prefers-reduced-motion tutto subito visibile.
   app.js chiama YE_LOGIN.show() quando mostra l'accesso e YE_LOGIN.hide() entrando nel dashboard.
   Solo grafica: nessuna logica di autenticazione. */
(function(){'use strict';
var frame=null,timer=0,reduce=false;
try{reduce=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}
function root(){return document.getElementById('authScreen')}

function reveal(){
  clearTimeout(timer);timer=0;
  var a=root();if(!a||!a.classList.contains('lg-pre'))return;
  a.classList.remove('lg-pre');
  if(!a.hidden){var f=a.querySelector('.lg-step:not([hidden]) input');if(f)try{f.focus({preventScroll:true})}catch(e){}}
}

// Il cristallo atterra sopra il riquadro: il bordo inferiore dell'area #lgStage.
function postStage(){
  if(!frame||!frame.contentWindow)return;
  var st=document.getElementById('lgStage');if(!st)return;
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
  // I 7 secondi contano dal caricamento della pagina: non si riparte se il timer è già attivo.
  else{a.classList.add('lg-pre');if(!timer)timer=setTimeout(reveal,7000)}
  frame=document.createElement('iframe');
  frame.className='lg-scene';
  frame.src='ye-login-scene.html?v=2';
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
  if(frame){frame.remove();frame=null}
  removeEventListener('resize',postStage);
  removeEventListener('pointermove',pointer);
  var a=root();if(a)a.classList.remove('lg-pre');
}

addEventListener('message',function(e){
  if(e.origin!==location.origin||!frame||e.source!==frame.contentWindow)return;
  var t=e.data&&e.data.type;
  if(t==='ye-login-landed'||t==='ye-login-fail')reveal();
});

// Rete di sicurezza: se app.js non chiama show() (errore all'avvio), il riquadro compare comunque.
if(reduce)reveal();else timer=setTimeout(reveal,7000);

window.YE_LOGIN={show:show,hide:hide,reveal:reveal};
})();
