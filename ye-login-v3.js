/* Regia della schermata di accesso: monta la scena 3D (iframe), nasconde il
   riquadro finché il cristallo non atterra, con fallback a 7 secondi e
   rispetto di prefers-reduced-motion. Nessuna logica di autenticazione. */
(function(){'use strict';
var S={frame:null,timer:null,ro:null,resize:null};
function root(){return document.getElementById('authScreen')}
function reveal(){
 var a=root();if(!a)return;
 clearTimeout(S.timer);S.timer=null;
 if(!a.classList.contains('lg-pre'))return;
 a.classList.remove('lg-pre');
 if(!a.hidden){var f=a.querySelector('.lg-step:not([hidden]) input');if(f)try{f.focus({preventScroll:true})}catch(e){}}
}
function stagePost(){
 var st=document.getElementById('lgStage');
 if(!st||!S.frame||!S.frame.contentWindow)return;
 var r=st.getBoundingClientRect();
 try{S.frame.contentWindow.postMessage({type:'ye-login-stage',top:r.top,height:r.height,width:r.width},location.origin)}catch(e){}
}
function show(){
 var a=root();if(!a)return;
 var reduce=false;try{reduce=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}
 if(reduce||!('postMessage' in window)){a.classList.remove('lg-pre');}
 else if(a.classList.contains('lg-pre')||!S.frame){a.classList.add('lg-pre');clearTimeout(S.timer);S.timer=setTimeout(reveal,7000);}
 if(S.frame){stagePost();return}
 var f=document.createElement('iframe');
 f.className='lg-scene';f.src='youngexchange-login-scene-v3.html?v=1';f.title='';
 f.setAttribute('aria-hidden','true');f.tabIndex=-1;
 f.addEventListener('load',stagePost);
 f.addEventListener('error',reveal);
 a.insertBefore(f,a.firstChild);S.frame=f;
 S.resize=stagePost;addEventListener('resize',S.resize);
 var st=document.getElementById('lgStage');
 if(st&&window.ResizeObserver){S.ro=new ResizeObserver(stagePost);S.ro.observe(st)}
}
function hide(){
 var a=root();
 clearTimeout(S.timer);S.timer=null;
 if(S.frame){S.frame.remove();S.frame=null}
 if(S.resize){removeEventListener('resize',S.resize);S.resize=null}
 if(S.ro){S.ro.disconnect();S.ro=null}
 if(a)a.classList.remove('lg-pre');
}
addEventListener('message',function(e){
 if(e.origin!==location.origin)return;
 if(e.data&&e.data.type==='ye-login-landed')reveal();
});
addEventListener('pointermove',function(e){
 if(!S.frame||!S.frame.contentWindow)return;
 try{S.frame.contentWindow.postMessage({type:'ye-gem-pointer',x:e.clientX/innerWidth*2-1,y:e.clientY/innerHeight*2-1},location.origin)}catch(err){}
},{passive:true});
window.YE_LOGIN={show:show,hide:hide,reveal:reveal};
})();
