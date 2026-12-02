/* Entrata grafica della schermata di accesso: monta la scena 3D (iframe) e mostra
   riquadro e copyright con dissolvenza quando il cristallo atterra.
   Fallback: scena che non parte o 7 secondi. Con prefers-reduced-motion tutto subito visibile.
   Solo grafica: nessuna logica di autenticazione. */
(function(){'use strict';
var root=document.getElementById('authScreen');
if(!root)return;
var frame=null,timer=0,reduce=false;
try{reduce=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}

function reveal(){clearTimeout(timer);root.classList.remove('ye-pre')}

function postStage(){
  if(!frame||!frame.contentWindow)return;
  var box=root.querySelector('.auth-box');if(!box)return;
  // Durante l'entrata il riquadro è traslato di 22px e scalato a .985 (vedi ye-login-entrance.css).
  var r=box.getBoundingClientRect(),top=root.classList.contains('ye-pre')?r.top-22-r.height*.0075/.985:r.top;
  if(!(top>0))return;
  frame.contentWindow.postMessage({type:'ye-login-stage',bottom:top-8},location.origin);
}

function mount(){
  frame=document.createElement('iframe');
  frame.className='ye-claude-scene';
  frame.src='ye-login-scene.html?v=1';
  frame.title='';
  frame.setAttribute('aria-hidden','true');
  frame.tabIndex=-1;
  frame.addEventListener('load',postStage);
  frame.addEventListener('error',reveal);
  root.insertBefore(frame,root.firstChild);
  addEventListener('resize',postStage);
  root.addEventListener('pointermove',function(e){
    if(!frame.contentWindow)return;
    frame.contentWindow.postMessage({type:'ye-gem-pointer',x:e.clientX/innerWidth*2-1,y:e.clientY/innerHeight*2-1},location.origin);
  },{passive:true});
  root.addEventListener('pointerleave',function(){
    if(frame.contentWindow)frame.contentWindow.postMessage({type:'ye-gem-pointer',x:0,y:0},location.origin);
  });
}

addEventListener('message',function(e){
  if(e.origin!==location.origin||!frame||e.source!==frame.contentWindow)return;
  var t=e.data&&e.data.type;
  if(t==='ye-login-landed'||t==='ye-login-fail')reveal();
});

if(reduce)reveal();
else timer=setTimeout(reveal,7000);
mount();
})();
