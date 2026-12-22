(()=>{'use strict';
const cfg=window.YEX_CONFIG||{};const configured=cfg.supabasePublishableKey&&cfg.supabasePublishableKey.startsWith('sb_publishable_');// Vecchi link di recupero (redirect alla home): si passa alla pagina dedicata prima che il client legga i token dall'indirizzo.
const yeRecoveryRedirect=/(?:^|[#&?])type=recovery(?:&|$)/.test(location.hash)||/[?&]type=recovery(?:&|$)/.test(location.search);if(yeRecoveryRedirect)location.replace(location.origin+'/reset-password.html'+location.search+location.hash);
const yeResetPasswordUrl=()=>window.location.origin+'/reset-password.html';
// Identificativo del dispositivo (ye-dispositivo.js, caricato prima): intestazione x-ye-device su ogni richiesta.
// YEDevice.fetch la toglie solo verso le funzioni Edge, che non la accettano nel CORS (lì il codice è nel body).
const sb=!yeRecoveryRedirect&&configured&&window.supabase?window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{detectSessionInUrl:true,autoRefreshToken:true,persistSession:true},global:window.YEDevice?{headers:YEDevice.headers(),fetch:YEDevice.fetch}:{}}):null;
window.sb = sb;
// Validazione IBAN: normalizzazione, controllo formato e cifre di controllo (mod 97).
function normalizzaIban(raw){return String(raw||'').replace(/\s+/g,'').toUpperCase()}
function ibanValido(raw){
 var s=normalizzaIban(raw);
 if(!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s))return false;
 if(s.slice(0,2)==='IT'&&s.length!==27)return false;
 var r=s.slice(4)+s.slice(0,4),rem=0;
 for(var i=0;i<r.length;i++){var c=r.charCodeAt(i),v=c>=65?String(c-55):r[i];for(var j=0;j<v.length;j++)rem=(rem*10+Number(v[j]))%97}
 return rem===1;
}
function ibanGruppi(raw){return normalizzaIban(raw).replace(/(.{4})/g,'$1 ').trim()}
// Wallet crypto: reti ammesse per valuta e formati degli indirizzi.
// I formati sono IDENTICI al vincolo client_crypto_wallets_address_format
// di supabase/wallet_crypto_clienti.sql: la verifica vera resta nel database.
const CRYPTO_NETWORKS={BTC:['BTC'],ETH:['ETH'],USDT:['ERC20','TRC20','BEP20']};
function cryptoAddressValido(network,address){
 const a=String(address||'').trim();
 if(network==='BTC')return /^(bc1[a-z0-9]{20,74}|[13][a-km-zA-HJ-NP-Z1-9]{24,33})$/.test(a);
 if(network==='ETH'||network==='ERC20'||network==='BEP20')return /^0x[0-9a-fA-F]{40}$/.test(a);
 if(network==='TRC20')return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a);
 return false;
}
function cryptoAddressHint(network){
 if(network==='BTC')return 'un indirizzo BTC inizia con bc1 oppure con 1 o 3';
 if(network==='TRC20')return 'un indirizzo TRC20 è T seguito da 33 caratteri';
 return 'un indirizzo '+network+' è 0x seguito da 40 caratteri esadecimali';
}
function cryptoAbbr(address){const s=String(address||'');return s.length>18?s.slice(0,10)+'…'+s.slice(-6):s}
const $=id=>document.getElementById(id);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const fmt=(n,d=2)=>Number(n||0).toLocaleString(window.YEI18N?.locale?.()||'it-IT',{minimumFractionDigits:d,maximumFractionDigits:d});const yeCurCode=()=>window.YECurrency?.code?.()||'EUR';const yeToDisp=v=>{try{return window.YECurrency?YECurrency.convert(Number(v)):Number(v)}catch(e){return Number(v)}};const yeFromDisp=v=>{const r=yeToDisp(1);return r>0?Number(v)/r:Number(v)};const yeDispFmt=(v,o={})=>{const min=o.min??2,max=o.max??min;return new Intl.NumberFormat(window.YEI18N?.locale?.()||'it-IT',{style:'currency',currency:yeCurCode(),minimumFractionDigits:min,maximumFractionDigits:max}).format(Number(v)||0)};const yeMoney=(n,o)=>yeDispFmt(yeToDisp(Number(n||0)),o);const yeCurSym=()=>new Intl.NumberFormat(window.YEI18N?.locale?.()||'it-IT',{style:'currency',currency:yeCurCode(),currencyDisplay:'narrowSymbol'}).formatToParts(0).find(p=>p.type==='currency')?.value||yeCurCode();const yeDate=(v,o)=>window.YEI18N?.formatDate?YEI18N.formatDate(v,o):new Date(v).toLocaleString('it-IT',o);
// eur: valori indicativi nella valuta di visualizzazione; eurAbs: importi realmente in euro (conto EUR, operazioni, amministrazione).
const eur=n=>yeMoney(n);const eurAbs=n=>'€ '+fmt(n);const assets=[];let isAdmin=false,adminChecked=false,adminSelectedUser=null,adminStatusFilter='',session=null,profile=null,wallets=[],quotes={},history=[],selected='bitcoin',mode='login',lastFetch=0,loading=false;const toast=msg=>{const t=$('toast');t.textContent=window.YEI18N&&/(?:non riuscit|non disponibile|non aggiornat|non salv|errore|error|failed)/i.test(String(msg))?window.YEI18N.error(msg):msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),5500)};
// Icona moneta dal catalogo YE_COINS: SVG open source oppure cerchio nel
// colore ufficiale del marchio con il glifo/simbolo. Nessun logo disegnato a mano.
function coinIcon(a,size=29){
 if(a.img)return '<img class="ye-cicon" src="'+a.img+'" alt="" width="'+size+'" height="'+size+'" loading="lazy">';
 const bg=a.color2?'linear-gradient(135deg,'+a.color+','+a.color2+')':(a.color||'#0b5b44');
 const g=esc(a.glyph||String(a.symbol||'').slice(0,2)),fs=g.length>2?Math.max(7,Math.round(size*.26)):Math.round(size*.52);
 return '<span class="ye-cicon" style="width:'+size+'px;height:'+size+'px;background:'+bg+';color:'+(a.fg||'#fff')+';font-size:'+fs+'px;box-shadow:0 0 0 1px '+(a.accent||a.color||'#fff')+'55">'+g+'</span>';
}
function yeApplyAssetList(rows){
 if(!Array.isArray(rows))return;
 const catalog=window.YE_COINS||[];
 const next=rows.filter(r=>r&&String(r.code||'').trim()&&String(r.code).toUpperCase()!=='EUR').map(r=>{
  const symbol=String(r.code).trim().toUpperCase(),meta=catalog.find(a=>String(a.symbol||'').toUpperCase()===symbol)||{};
  const codeColor=window.YEOps&&YEOps.assetColor?YEOps.assetColor(symbol):'#1c8f66';
  return{...meta,id:meta.id||'rpc-'+symbol.toLowerCase(),symbol,name:String(r.name||meta.name||symbol),color:meta.color||codeColor,
   fg:meta.fg||'#fff',glyph:meta.glyph||symbol.slice(0,2),kraken:meta.kraken||null,ohlc:meta.ohlc||null,
   stable:!!meta.stable||/stable/i.test(String(r.kind||'')+' '+String(r.category||'')),kind:String(r.kind||''),decimals:r.decimals!=null&&r.decimals!==''&&Number.isInteger(Number(r.decimals))?Math.max(0,Math.min(8,Number(r.decimals))):8,
   eur_rate:Number(r.eur_rate)>0?Number(r.eur_rate):null,available:r.available===true};
 });
 assets.splice(0,assets.length,...next);
 if(window.YELivePrices&&YELivePrices.setAssets)YELivePrices.setAssets(assets);
 yeSyncQuotes();
 yeMktRerender();
 yeRenderHeat();
 const ticker=$('yeTicker');if(ticker)ticker.innerHTML=yeTickerHtml();
 yeMarketDirty=true;
}
function yeAssetOptions({withdrawal=false}={}){
 const options=['<option value="EUR">EUR</option>'],supportedWithdrawals=new Set(['BTC','ETH','USDT']);
 for(const a of assets){
  const unsupportedWithdrawal=withdrawal&&!supportedWithdrawals.has(a.symbol),unavailable=a.available===false;
  const suffix=unavailable?' — Prezzo non disponibile':unsupportedWithdrawal?' — Prelievo non configurato':'';
  options.push('<option value="'+esc(a.symbol)+'"'+(unavailable||unsupportedWithdrawal?' disabled':'')+'>'+esc(a.symbol+suffix)+'</option>');
 }
 return options.join('');
}
function yeTransferAssetPreview(symbol){
 const a=symbol==='EUR'?{symbol:'EUR',name:'Euro',color:'#1c7a57',fg:'#fff',glyph:'€'}:assets.find(x=>x.symbol===symbol);
 return a?coinIcon(a,24)+' <span>'+esc(a.symbol)+' · '+esc(a.name)+'</span>':'';
}
// Valute per i wallet crypto dei clienti: elenco da ye_list_assets, attive solo quelle con rete configurata.
function yeCryptoWalletOptions(){
 return assets.filter(a=>a.symbol!=='EUR').map(a=>CRYPTO_NETWORKS[a.symbol]?'<option value="'+esc(a.symbol)+'">'+esc(a.symbol)+'</option>':'<option value="'+esc(a.symbol)+'" disabled>'+esc(a.symbol)+' — Rete non configurata</option>').join('');
}
// Preferiti dei Mercati: salvati solo nel browser (localStorage), nessun database.
let yeFavs;try{yeFavs=new Set(JSON.parse(localStorage.getItem('yeFavs')||'[]'))}catch(e){yeFavs=new Set()}
const yeSaveFavs=()=>{try{localStorage.setItem('yeFavs',JSON.stringify([...yeFavs]))}catch(e){}};
// ---------- Accesso a passi (email -> password), registrazione, recupero ----------
let authEmail='';
const AUTH_TXT={login:['Accedi al tuo conto','Inserisci la tua email per continuare.'],password:['Accedi al tuo conto','Inserisci la password per continuare.'],register:['Crea il tuo conto','Inizia il tuo percorso con YoungExchange.'],forgot:['Recupera la password','Ti invieremo un link per reimpostare la password.'],recovery:['Imposta una nuova password','Scegli una nuova password di almeno 12 caratteri.']};
const AUTH_STEP={login:'stepEmail',password:'stepPassword',register:'stepRegister',forgot:'stepForgot',recovery:'stepRecovery'};
const AUTH_EMAIL_RE=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function authErr(id,t,inp){if(window.YEI18N&&/(?:non riuscit|non disponibile|non aggiornat|non salv|errore|error|failed)/i.test(String(t)))t=window.YEI18N.error(t);const el=$(id);if(el){el.textContent=t||'';el.classList.remove('ok')}if(inp)inp.setAttribute('aria-invalid',t?'true':'false')}
function authOk(id,t){const el=$(id);if(el){el.textContent=t;el.classList.add('ok')}}
function authBusy(btn,on){if(btn){btn.classList.toggle('load',!!on);btn.disabled=!!on}}
function authMode(m){mode=m;const t=AUTH_TXT[m]||AUTH_TXT.login;$('authTitle').textContent=t[0];$('authDesc').textContent=t[1];for(const k in AUTH_STEP){const el=$(AUTH_STEP[k]);if(el)el.hidden=k!==m}const prog=$('authProg');if(prog){prog.hidden=!(m==='login'||m==='password');if(prog.children[1])prog.children[1].className=m==='password'?'on':''}const alt=$('authAlt');if(alt)alt.innerHTML=m==='register'?'Hai già un account? <button type="button" id="tabRegister">Accedi</button>':'Non hai un account? <button type="button" id="tabRegister">Registrati</button>';const cw=$('capsWarn');if(cw)cw.hidden=true;for(const id of ['errEmail','errPassword','errRegister','errForgot','errRecovery'])authErr(id,'');const scr=$('authScreen');if(scr&&!scr.hidden&&!scr.classList.contains('lg-pre')){const f=scr.querySelector('.lg-step:not([hidden]) input');if(f)setTimeout(()=>{try{f.focus({preventScroll:true})}catch(e){}},30)}}
// Verifica lato server dell'esistenza dell'email (RPC con rate limit, vedi supabase/ye_email_exists.sql).
// Se la funzione non è installata o fallisce, si prosegue al passo password (errore generico dopo).
async function yeEmailExists(email){try{const {data,error}=await sb.rpc('ye_email_exists',{p_email:email});if(error)throw error;if(data===true)return 'yes';if(data===false)return 'no';return 'unknown'}catch(e){return 'unknown'}}
$('authAlt').addEventListener('click',e=>{if(e.target.closest('#tabRegister'))authMode(mode==='register'?'login':'register')});
$('chgEmail').addEventListener('click',()=>authMode('login'));
// Senza un'email già inserita (es. da "Invia un nuovo link") il passo mostra il campo email.
function yeForgotOpen(){const known=authEmail||$('email').value.trim(),ask=!AUTH_EMAIL_RE.test(known);$('forgotEmail').textContent=ask?'':known;$('forgotEmailFld').hidden=!ask;$('forgotHint').hidden=ask;$('forgotHintEmail').hidden=ask;if(ask)$('forgotEmailInput').value=known;authMode('forgot')}
$('forgotLink').addEventListener('click',yeForgotOpen);
$('backLogin').addEventListener('click',()=>authMode(authEmail?'password':'login'));
for(const [bid,fid] of [['togglePassword','password'],['toggleRegPassword','regPassword'],['toggleNewPassword','newPassword']]){const b=$(bid);if(b)b.addEventListener('click',()=>{const f=$(fid),h=f.type==='password';f.type=h?'text':'password';b.setAttribute('aria-label',h?'Nascondi password':'Mostra password');f.focus()})}
{const pw=$('password'),caps=e=>{const cw=$('capsWarn');if(cw)cw.hidden=!(e.getModifierState&&e.getModifierState('CapsLock'))};pw.addEventListener('keydown',caps);pw.addEventListener('keyup',caps);pw.addEventListener('blur',()=>{const cw=$('capsWarn');if(cw)cw.hidden=true})}
for(const [fid,eid] of [['email','errEmail'],['password','errPassword'],['regEmail','errRegister'],['regPassword','errRegister'],['displayName','errRegister'],['regTerms','errRegister'],['newPassword','errRecovery'],['forgotEmailInput','errForgot']]){const f=$(fid);if(f)f.addEventListener(fid==='regTerms'?'change':'input',()=>authErr(eid,'',f))}
$('authForm').addEventListener('submit',async e=>{e.preventDefault();if(!sb){toast('Apri config.js e inserisci la tua Supabase Publishable Key per attivare l’accesso.');return}
 if(mode==='login'){const v=$('email').value.trim();if(!AUTH_EMAIL_RE.test(v)){authErr('errEmail','Inserisci un indirizzo email valido.',$('email'));$('email').focus();return}authErr('errEmail','',$('email'));const b=$('btnContinue');authBusy(b,true);const found=await yeEmailExists(v);authBusy(b,false);if(found==='no'){authErr('errEmail','Nessun account trovato con questa email. Controlla l’indirizzo oppure registrati.',$('email'));$('email').focus();return}authEmail=v;$('chipEmail').textContent=v;$('forgotEmail').textContent=v;$('password').value='';authMode('password');return}
 if(mode==='password'){const pwd=$('password').value;if(!pwd){authErr('errPassword','Inserisci la password.',$('password'));$('password').focus();return}const b=$('btnLogin');authBusy(b,true);try{const r=await sb.auth.signInWithPassword({email:authEmail,password:pwd});if(r.error)throw r.error;if(r.data.session)await enter(r.data.session)}catch(err){const msg=/invalid login credentials/i.test(err.message||'')?'Email o password non corretti.':/email not confirmed/i.test(err.message||'')?'Email non ancora confermata: controlla la tua casella di posta.':'Accesso non riuscito: '+err.message;authErr('errPassword',msg,$('password'));$('password').focus()}finally{authBusy(b,false)}return}
 if(mode==='register'){const v=$('regEmail').value.trim(),nm=$('displayName').value.trim().slice(0,80),pwd=$('regPassword').value;if(!AUTH_EMAIL_RE.test(v)){authErr('errRegister','Inserisci un indirizzo email valido.',$('regEmail'));$('regEmail').focus();return}if(pwd.length<12){authErr('errRegister','La password deve contenere almeno 12 caratteri.',$('regPassword'));$('regPassword').focus();return}if(!$('regTerms').checked){authErr('errRegister','Per procedere accetta i Termini e condizioni.',$('regTerms'));$('regTerms').focus();return}const b=$('btnRegister');authBusy(b,true);try{const r=await sb.auth.signUp({email:v,password:pwd,options:{emailRedirectTo:location.origin+location.pathname,data:{display_name:nm}}});if(r.error)throw r.error;authOk('errRegister','Registrazione inviata. Controlla la tua email e conferma l’account (guarda anche nello spam).');toast('Registrazione inviata. Controlla la tua email e conferma l’account.')}catch(err){authErr('errRegister','Registrazione non riuscita: '+err.message)}finally{authBusy(b,false)}return}
 if(mode==='forgot'){const ask=!$('forgotEmailFld').hidden,target=ask?$('forgotEmailInput').value.trim():authEmail||$('email').value.trim();if(!AUTH_EMAIL_RE.test(target)){authErr('errForgot','Inserisci prima un indirizzo email valido.',ask?$('forgotEmailInput'):null);if(ask)$('forgotEmailInput').focus();return}const b=$('btnForgot');authBusy(b,true);try{const r=await sb.auth.resetPasswordForEmail(target,{redirectTo:yeResetPasswordUrl()});if(r.error)throw r.error;authOk('errForgot','Se l’indirizzo è registrato, riceverai un’email con il link.')}catch(err){authErr('errForgot','Invio non riuscito: '+err.message)}finally{authBusy(b,false)}return}
 if(mode==='recovery'){const pwd=$('newPassword').value;if(pwd.length<12){authErr('errRecovery','La password deve contenere almeno 12 caratteri.',$('newPassword'));$('newPassword').focus();return}const b=$('btnRecovery');authBusy(b,true);try{const r=await sb.auth.updateUser({password:pwd});if(r.error)throw r.error;toast('Password aggiornata. Accedi con la nuova password.');await sb.auth.signOut();exit()}catch(err){authErr('errRecovery','Aggiornamento non riuscito: '+err.message)}finally{authBusy(b,false)}return}});
// Verifica in due passaggi: con un fattore TOTP verificato e sessione aal1 si chiede il codice prima di entrare.
let yeMfaGateOpen=false,yeAccountReady=false,yeEnterSeq=0;
async function enter(s){
 if(yeMfaGateOpen)return;
 if(window.YESec){yeMfaGateOpen=true;let ok=false;try{ok=await YESec.gate(sb)}finally{yeMfaGateOpen=false}if(!ok)return;const {data}=await sb.auth.getSession();if(!data?.session)return;s=data.session}
 // Dispositivo nuovo: schermata "Verifica di sicurezza" (email, poi SMS) prima di aprire il conto.
 if(window.YEDevice){yeMfaGateOpen=true;let ok=false;try{ok=await YEDevice.ensure({email:s.user?.email||''})}finally{yeMfaGateOpen=false}if(!ok)return;const {data}=await sb.auth.getSession();if(!data?.session)return;s=data.session}
 const enterSeq=++yeEnterSeq;yeAccountReady=false;session=s;
 const savedLanguage=s.user.user_metadata?.ye_preferences?.language;
 const restoredLanguage=!!(savedLanguage&&window.YEI18N&&YEI18N.setLanguage(savedLanguage,{saveAccount:false}));
 const savedPrefs=s.user.user_metadata?.ye_preferences||{};
 if(savedPrefs.timeZone&&window.YEI18N?.validTimeZone?.(savedPrefs.timeZone))YEI18N.setTimeZone(savedPrefs.timeZone,{saveAccount:false});
 if(savedPrefs.currency&&window.YECurrency)YECurrency.restore(savedPrefs.currency);
 if(!savedLanguage&&!restoredLanguage&&window.YEI18N)yeAccountPreferences?.update({language:YEI18N.language}).catch(e=>{console.warn('Lingua non salvata',e);toast('Preferenze non salvate: '+(e.message||'riprova più tardi'))});
 if(window.YE_LOGIN)YE_LOGIN.hide();$('authScreen').hidden=true;$('appScreen').hidden=false;
 if(!document.getElementById('yeCorner')){const badge=document.createElement('div');badge.id='yeCorner';badge.className='ye-corner';badge.innerHTML='<span class="ye-orbit">Y</span><span>YoungExchange · Workspace</span>';document.body.append(badge)}
 const mail=s.user.email||'';$('avatar').textContent=mail.charAt(0).toUpperCase()||'Y';
 ycCloseDrawer();yeSyncQuotes();yeMarketStatus();yeUpdateFooterLive();yeStartupPreview();
 yeStartMarketStream();
 // L'elenco degli asset arriva solo da ye_list_assets: le pagine dell'account lo attendono, prezzi e grafico no.
 const assetJob=(window.YEOps?Promise.resolve(YEOps.listAssets(true)):Promise.resolve(null))
  .then(r=>{if(r&&!r.error&&yeEnterSeq===enterSeq)yeApplyAssetList(r.list)})
  .catch(()=>console.warn('Elenco asset non disponibile'));
 Promise.all([window.YEPrices?YEPrices.start():null,assetJob.then(()=>{if(yeEnterSeq!==enterSeq)return;fetchQuotes();const main=assets.find(a=>a.id===mainAsset)||assets.find(a=>a.ohlc&&a.kraken);return window.YEChart&&main?YEChart.preload(main):null})])
  .catch(()=>console.warn('Caricamento iniziale dei mercati non riuscito'));
 await Promise.all([loadPrivate(),checkAdmin(),window.YEKyc?YEKyc.start(s.user.id):null,assetJob]);
 if(yeEnterSeq!==enterSeq||!session||session.user.id!==s.user.id)return;
 yeAccountReady=true;if(window.YEOps)YEOps.startClientRealtime(s.user.id);yeAdmDepRealtime(isAdmin);route();yeLoadBadgeData();
}
function exit(){if(window.YEDevice)YEDevice.reset();ycCloseDrawer();if(window.YESupport)YESupport.reset();yeEnterSeq++;yeAccountReady=false;if(window.YEOps)YEOps.stopClientRealtime();if(window.YEPrices)YEPrices.stop();if(window.YEKyc)YEKyc.stop();if(window.YEWallet)YEWallet.unmount();if(window.YESec)YESec.unmount();yeAdmDepRealtime(false);if(window.YEChart){YEChart.destroy();YEChart.clearPreload()}yeStopMarketStream();assets.length=0;document.getElementById('yeCorner')?.remove();isAdmin=false;adminChecked=false;adminSelectedUser=null;const adminLink=$('adminNavLink');if(adminLink){adminLink.hidden=true;adminLink.style.display='none'};session=null;profile=null;wallets=[];$('appScreen').hidden=true;$('authScreen').hidden=false;authEmail='';$('password').value='';if(window.YE_LOGIN)YE_LOGIN.show();authMode('login')}
async function loadPrivate(){if(!sb||!session)return;const id=session.user.id;const [p,w]=await Promise.all([sb.from('profiles').select('id,display_name,phone_verified,created_at').eq('id',id).maybeSingle(),sb.from('wallets').select('id,currency,balance,locked_balance').eq('user_id',id)]);if(p.error)toast('Profilo non disponibile: '+p.error.message);if(w.error)toast('Wallet non disponibili: '+w.error.message);profile=p.data||null;wallets=w.data||[]}
async function checkAdmin(){isAdmin=false;adminChecked=false;try{const {data,error}=await sb.rpc('is_youngexchange_admin');if(error)throw error;isAdmin=data===true}catch(e){console.warn('Controllo amministratore non disponibile',e)}adminChecked=true;const link=$('adminNavLink');if(link){link.hidden=!isAdmin;link.style.display=isAdmin?'':'none'}}
$('signout').addEventListener('click',async()=>{if(sb)await sb.auth.signOut();exit()});$('menuToggle').addEventListener('click',()=>document.querySelector('.sidebar').classList.toggle('open'));document.querySelectorAll('#nav a').forEach(a=>a.addEventListener('click',()=>document.querySelector('.sidebar').classList.remove('open')));
async function fetchQuotes(force=false){if(loading||(!force&&Date.now()-lastFetch<60000))return;const ids=assets.filter(a=>a.id&&!a.id.startsWith('rpc-')).map(a=>a.id);if(!ids.length)return;loading=true;try{const r=await fetch('https://api.coingecko.com/api/v3/coins/markets?vs_currency=eur&ids='+ids.join(',')+'&price_change_percentage=24h,7d&sparkline=true',{headers:{accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);const data=await r.json();if(!Array.isArray(data))throw Error('Risposta quotazioni non valida');const latest=Object.fromEntries(data.map(x=>[x.id,x]));for(const [id,item] of Object.entries(latest)){const cgPrice=Number(item.current_price);/* CoinGecko fornisce solo riferimento 24h, mini-grafici e capitalizzazione. */item.yeBaseline24h=cgPrice>0?cgPrice/(1+Number(item.price_change_percentage_24h||0)/100):null;delete item.current_price;quotes[id]=item}yeSyncQuotes();lastFetch=Date.now();if(session){yeMarketDirty=true;yeMarketRefreshUI()}}catch(e){/* I prezzi indicativi restano disponibili dagli store condivisi. */}finally{loading=false}}
// Il feed indicativo è separato dai prezzi del server usati dalle operazioni.
let yeMarketDirty=false,yeSparkStamp=0;
const yeMarketObservations=new Map();
function yeStartMarketStream(){if(session&&window.YELivePrices)YELivePrices.start()}
function yeStopMarketStream(){if(window.YELivePrices)YELivePrices.stop()}
// Rete assente o tornata: si reagisce subito invece di aspettare il timeout TCP.
window.addEventListener('offline',yeStopMarketStream);
window.addEventListener('online',()=>{if(session&&!document.hidden)yeStartMarketStream()});
function yeSyncQuotes(changes=[]){
 const store=window.YELivePrices||window.YEPrices;if(!store)return;
 const changed=new Set(changes.map(t=>t.code));
 for(const tick of changes){if(tick.source!=='kraken'||tick.pct==null||tick.pct<=-100)continue;const a=assets.find(x=>x.symbol.toUpperCase()===tick.code);if(a){quotes[a.id]={...(quotes[a.id]||{}),id:a.id,price_change_percentage_24h:tick.pct,yeBaseline24h:tick.rate/(1+tick.pct/100)}}}
 for(const a of assets){const r=store.rate(a.symbol),old=quotes[a.id];if(r>0){const was=Number(old?.current_price);quotes[a.id]={...(old||{}),id:a.id,current_price:r,yePrevPrice:was>0&&was!==r?was:old?.yePrevPrice};
  let points=yeMarketObservations.get(a.id);
  if(!points||changed.has(a.symbol.toUpperCase())){
   if(!points){points=[];yeMarketObservations.set(a.id,points)}
   const now=Date.now(),last=points[points.length-1];
   if(last&&Math.floor(last.at/60000)===Math.floor(now/60000))last.rate=r;else points.push({at:now,rate:r});
   while(points.length>1440||points.length&&points[0].at<now-86400000)points.shift();
  }
 }else if(old)delete old.current_price}
}
function yeMarketCount(){return assets.filter(a=>a.symbol!=='EUR').length}
const yeServerState=()=>window.YEPrices?(YEPrices.marketState||YEPrices.state)(assets.filter(a=>a.available!==false).map(a=>a.symbol)):null;
const yePxLive=()=>!!yeServerState()?.live;
// Stato live basato su updated_at dei prezzi server.
function yeMarketStatus(){
 const el=$('marketStatus'),s=yeServerState();if(!el||!s)return;
 const box=el.closest('.market-status'),dot=box&&box.querySelector('.dot');
 if(el._yeSourceText!==s.text){el._yeSourceText=s.text;el.textContent=s.text}
 if(dot){const waiting=s.text==='Caricamento mercati'||s.text==='Dati di mercato in aggiornamento';dot.classList.toggle('is-late',!waiting&&!s.live);dot.classList.toggle('is-wait',waiting)}
 if(box){const t=s.text+(s.oldest?' · prezzo più vecchio: ore '+yeDate(s.oldest,{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'');if(box._yeSourceTitle!==t){box._yeSourceTitle=t;box.title=t;box.setAttribute('aria-label',t)}}
}
function yeStartupPreview(){
 const root=$('pageContent'),store=window.YELivePrices||window.YEPrices;if(!root)return;
 ycPage='';ycHash='';
 const available=assets.filter(a=>a.available===false||store&&store.rate(a.symbol)>0);
 root.innerHTML=available.length?'<section class="card"><h3>Quotazioni di mercato</h3><div class="pl-market-list">'+available.map(a=>'<div class="pl-market-row"><strong>'+esc(a.symbol)+'</strong><span data-ye-price="'+a.id+'">'+price(a)+'</span></div>').join('')+'</div><p class="small">Preparazione dello spazio personale…</p></section>':'';
}
// Scheda nascosta: ferma stream e aggiornamenti; al ritorno riparte tutto subito.
document.addEventListener('visibilitychange',()=>{if(document.hidden)yeStopMarketStream();else if(session){yeStartMarketStream();fetchQuotes(true)}});
function yeUpdatePriceEl(el){
 const a=assets.find(x=>x.id===el.dataset.yePrice);if(!a)return;
 const chartClose=el.id==='yeChartPriceMain'&&window.YEChart?YEChart.headerPrice(a.id):null;
 const panelPrice=el.hasAttribute('data-ye-panel-price');
 const t=panelPrice?yePanelPrice(a):chartClose!=null?eurPrice(chartClose):price(a);
 // Valore precedente: quello già mostrato dall'elemento o, al primo aggiornamento, l'ultimo prezzo del server.
 const prev=el.dataset.yeRaw?Number(el.dataset.yeRaw):Number(q(a)?.yePrevPrice),cur=panelPrice&&!yePanelHasPrice(a)?NaN:chartClose!=null?chartClose:Number(q(a)?.current_price);
 if(el.textContent===t&&(!panelPrice||!Number.isFinite(cur)||el.dataset.yeRaw===String(cur)))return;
 el.textContent=t;
 if(Number.isFinite(prev)&&Number.isFinite(cur)&&cur!==prev){el.classList.remove('ye-flash-up','ye-flash-down');void el.offsetWidth;el.classList.add(cur>prev?'ye-flash-up':'ye-flash-down')}
 if(Number.isFinite(cur))el.dataset.yeRaw=cur;else delete el.dataset.yeRaw;
}
// Il grafico aggiorna prezzo e variazione in testata a ogni suo ciclo (max 10/s).
window.YE_HOOKS={refreshHeader(){
 const el=$('yeChartPriceMain');if(!el)return;
 yeUpdatePriceEl(el);
 const sib=el.nextElementSibling,a=sib&&sib.dataset&&assets.find(x=>x.id===sib.dataset.yeChange);
 if(a)sib.innerHTML=change(a);
}};
function yeMarketRefreshUI(){
 if(!session||document.hidden)return;
 const state=yeServerState(),stale=!!(state&&state.age!=null&&state.age>=5*60*1000);
 yeMarketStatus();
 document.querySelectorAll('[data-ye-stale]').forEach(el=>{el.hidden=!stale});
 yeHeatClock();
 // Al cambio di stato del feed i calcoli vengono sospesi/riattivati subito.
 const toolStale=yeStaleNow();
 if(toolStale!==yeLastStale){yeLastStale=toolStale;if($('yeToolOut'))yeToolsRecalc()}
 if(window.YEWallet)YEWallet.onTick();
 if(!yeMarketDirty)return;yeMarketDirty=false;
 const key=location.hash.slice(1).split('?')[0]||'dashboard';
 if(!['dashboard','markets','wallet'].includes(key))return;
 if(key==='wallet'&&window.YEWallet)YEWallet.onPrices();
 // Aggiornamenti in blocco, al massimo uno al secondo per riga: niente ridisegno
 // della pagina, perdita di scroll o focus. Il prezzo lampeggia se cambia.
 const root=$('pageContent');if(!root)return;
 root.querySelectorAll('[data-ye-price]').forEach(yeUpdatePriceEl);
 root.querySelectorAll('[data-ye-change]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeChange);if(a)el.innerHTML=change(a)});
 root.querySelectorAll('[data-ye-change7]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeChange7);if(a)el.innerHTML=change7(a)});
 root.querySelectorAll('[data-ye-market-change]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeMarketChange);if(a)el.innerHTML=yeMarketBadge(a)});
 root.querySelectorAll('[data-ye-market-spark]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeMarketSpark);if(a)el.innerHTML=yeMarketSpark(a)});
 root.querySelectorAll('.pl-market-row[data-ye-asset]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeAsset);if(a)el.classList.toggle('is-no-price',!yePanelHasPrice(a))});
 root.querySelectorAll('tr.ye-mkt-row[data-ye-trow]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeTrow);if(a)el.classList.toggle('is-no-price',!yePanelHasPrice(a))});
 // Mini-grafici 7 giorni: ridisegnati solo quando arrivano dati nuovi dal feed.
 if(lastFetch>yeSparkStamp){yeSparkStamp=lastFetch;root.querySelectorAll('[data-ye-spark]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeSpark);if(a)el.innerHTML=sparkSvg(a,Number(el.dataset.w)||72,Number(el.dataset.h)||26)})}
 root.querySelectorAll('[data-ye-total]').forEach(el=>el.textContent=eur(total()));
 root.querySelectorAll('[data-ye-wallet-value]').forEach(el=>{const a=assets.find(x=>x.symbol===el.dataset.yeWalletValue);if(a)el.textContent=q(a)?.current_price>0?eur(balance(a.symbol)*q(a).current_price):'—'});
 const count=$('yeMarketCount');if(count)count.textContent=yeMarketCount();
 // Strumenti di mercato: risultati e striscia migliori/peggiori seguono i prezzi live.
 if($('yeToolOut'))yeToolsRecalc();
 const movers=$('yeMovers');if(movers){const h=yeMoversHtml();if(movers._yeH!==h){movers._yeH=h;movers.innerHTML=h}}
 yeRenderHeat();
 // Ridisegna gli indicatori live del grafico senza rigenerare l'intera pagina.
 if(key==='dashboard'&&$('mainChart'))$('mainChart')._yeCandle?.paint?.();
 if(key==='markets'&&$('marketChart'))$('marketChart')._yeCandle?.paint?.();
}
setInterval(yeMarketRefreshUI,1000);
window.addEventListener('ye:languagechange',()=>{
 yeMarketDirty=true;yeMarketRefreshUI();
 if(window.YEWallet)YEWallet.onPrices();
 $('mainChart')?._yeCandle?.paint?.();
 $('marketChart')?._yeCandle?.paint?.();
});
// Valuta o fuso cambiati: si ridisegna la pagina corrente. Sicurezza (moduli in modifica), KYC e amministrazione
// si aggiornano da soli o restano in euro; con l'assistenza aperta si aggiornano solo i valori live.
let yeShownCur=yeCurCode(),yeShownTz=window.YEI18N?.timeZone?.()||null;
function yeDisplayChanged(){
 const cur=yeCurCode(),tz=window.YEI18N?.timeZone?.()||null;
 if(cur===yeShownCur&&tz===yeShownTz)return;
 yeShownCur=cur;yeShownTz=tz;
 yeMarketDirty=true;yeMarketRefreshUI();
 if(!session||!yeAccountReady||['security','admin','kyc'].includes(ycPage)||document.querySelector('#ycDrawer.on')){if(window.YEWallet)YEWallet.onPrices();return}
 route();
}
window.addEventListener('ye:currencychange',yeDisplayChanged);
window.addEventListener('ye:timezonechange',yeDisplayChanged);
const q=a=>quotes[a.id];const eurPrice=v=>{const d=yeToDisp(v),a=Math.abs(d);return yeDispFmt(d,{min:2,max:a<.01?8:a<1?4:2})};const eurPriceAbs=v=>'€ '+Number(v).toLocaleString(window.YEI18N?.locale?.()||'it-IT',{minimumFractionDigits:2,maximumFractionDigits:v<.01?8:v<1?4:2});const pctArrow=v=>v==null||!Number.isFinite(Number(v))?'—':`<span class="${v>=0?'positive':'negative'}">${v>=0?'▲':'▼'} ${fmt(Math.abs(v))}%</span>`;const change=a=>{const item=q(a);const v=item?.yeBaseline24h>0?(item.current_price/item.yeBaseline24h-1)*100:item?.price_change_percentage_24h;return pctArrow(v)};const change7=a=>pctArrow(q(a)?.price_change_percentage_7d_in_currency);const coin=a=>`<div class="coin">${coinIcon(a,39)}<div><div class="coin-name">${esc(a.name)}</div><div class="coin-sub">${esc(a.symbol)}</div></div></div>`;const price=a=>a.available===false?'Prezzo non disponibile':q(a)?.current_price!=null?eurPrice(q(a).current_price):'—';const livePrice=a=>`<span data-ye-price="${esc(a.id)}">${price(a)}</span>`;const liveChange=a=>`<span data-ye-change="${esc(a.id)}">${change(a)}</span>`;const liveChange7=a=>`<span data-ye-change7="${esc(a.id)}">${change7(a)}</span>`;const wallet=a=>wallets.find(w=>w.currency===a);const balance=a=>Number(wallet(a)?.balance||0);const total=()=>wallets.reduce((sum,w)=>sum+(w.currency==='EUR'?Number(w.balance):Number(w.balance)*(assets.find(a=>a.symbol===w.currency)?q(assets.find(a=>a.symbol===w.currency))?.current_price||0:0)),0);
const heading=(title,sub,right='')=>`<div class="page-heading"><div><h1>${title}</h1><p>${sub}</p></div>${right}</div>`;const card=(label,value,foot='')=>`<div class="card"><div class="card-label">${label}</div><div class="metric">${value}</div><div class="small">${foot}</div></div>`;const empty=`<div class="empty">Nessun movimento da mostrare.<br>Le attività del conto appariranno qui quando disponibili.</div>`;
// ===== Pannello Mercati: filtri, ricerca, ordinamento, mini-grafici, preferiti =====
let yeMktTab='all',yeMktSearch='',yeMktSort=null,yeMktDir=-1,mainAsset='bitcoin';
function sparkSvg(a,w=72,h=26){
 const raw=q(a)?.sparkline_in_7d?.price;
 const v=Array.isArray(raw)?raw.map(Number).filter(Number.isFinite):[];
 if(v.length<2)return '<span class="small">—</span>';
 const min=Math.min(...v),max=Math.max(...v),span=max-min||1;
 const first=points[0].at,duration=points[points.length-1].at-first;
 const pts=v.map((p,i)=>((points[i].at-first)/Math.max(1,duration)*w).toFixed(1)+','+(h-2-(p-min)/span*(h-4)).toFixed(1)).join(' ');
 const ch=Number(q(a)?.price_change_percentage_7d_in_currency);
 const col=!Number.isFinite(ch)||ch>=0?'#31e5a4':'#ff7185';
 return `<svg class="ye-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}
const spark=(a,w=72,h=26)=>`<span class="ye-sparkwrap" data-ye-spark="${a.id}" data-w="${w}" data-h="${h}">${sparkSvg(a,w,h)}</span>`;
const yePanelHasPrice=a=>a.available!==false&&Number(q(a)?.current_price)>0;
const yePanelPrice=a=>{
 if(!yePanelHasPrice(a))return '—';
 const value=Number(q(a).current_price);
 return value<.01?yeMoney(value,{min:8,max:8}):eurPrice(value);
};
function yeMarketPct(a){
 if(!yePanelHasPrice(a))return null;
 const item=q(a),v=item.yeBaseline24h>0?(item.current_price/item.yeBaseline24h-1)*100:item.price_change_percentage_24h;
 return v!=null&&Number.isFinite(Number(v))?Number(v):null;
}
function yeMarketBadge(a){
 const v=yeMarketPct(a);if(v==null)return '<span class="ye-market-badge is-neutral">—</span>';
 return '<span class="ye-market-badge '+(v>=0?'is-up':'is-down')+'">'+(v>=0?'+':'')+fmt(v)+'%</span>';
}
function yeMarketSpark(a){
 const points=yeMarketObservations.get(a.id)||[],v=points.map(p=>p.rate),pct=yeMarketPct(a);
 if(!yePanelHasPrice(a)||v.length<2)return '<span class="ye-market-spark-empty">—</span>';
 const min=Math.min(...v),max=Math.max(...v),span=max-min||1,w=48,h=24;
 const pts=v.map((p,i)=>(i/(v.length-1)*w).toFixed(1)+','+(h-2-(p-min)/span*(h-4)).toFixed(1)).join(' ');
 const color=pct==null?'#78988a':pct>=0?'#2ee59d':'#ff5d6c';
 return '<svg class="ye-spark" viewBox="0 0 48 24" aria-hidden="true" preserveAspectRatio="none"><polyline points="'+pts+'" fill="none" stroke="'+color+'" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
}
function yeMktList(){
 let list=assets.slice();
 if(yeMktTab==='stable')list=list.filter(a=>a.stable);
 else if(yeMktTab==='crypto')list=list.filter(a=>!a.stable);
 else if(yeMktTab==='fav')list=list.filter(a=>yeFavs.has(a.id));
 if(yeMktSearch){const s=yeMktSearch.trim().toLocaleLowerCase();if(s)list=list.filter(a=>a.symbol.toLocaleLowerCase().includes(s)||a.name.toLocaleLowerCase().includes(s))}
 if(yeMktSort){
  const val=a=>yeMktSort==='price'?(yePanelHasPrice(a)?Number(q(a).current_price):null):yeMarketPct(a);
  list.sort((x,y)=>{const vx=val(x),vy=val(y);if(vx==null)return vy==null?0:1;if(vy==null)return -1;return (vx-vy)*yeMktDir});
 }
 return list;
}
const yeMktTabsHtml=()=>[['all','Tutti'],['fav','Preferiti'],['crypto','Crypto'],['stable','Stablecoin']].map(([k,l])=>`<span data-ye-tab="${k}" class="${yeMktTab===k?'selected':''}" role="button" tabindex="0" aria-pressed="${yeMktTab===k}">${l}</span>`).join('');
const yeMktSortBtn=(k,label)=>`<button type="button" class="ye-mkt-sort ${yeMktSort===k?'is-on':''}" data-ye-sort="${k}" data-label="${label}">${label}${yeMktSort===k?(yeMktDir<0?' ↓':' ↑'):''}</button>`;
const yeMktControls=()=>`<div class="ye-mkt-controls"><input id="yeMktSearch" type="search" placeholder="Cerca moneta…" autocomplete="off" aria-label="Cerca moneta" value="${esc(yeMktSearch)}">${yeMktSortBtn('price','Prezzo')}${yeMktSortBtn('change','24h')}</div>`;
const yeFavBtn=a=>{const on=yeFavs.has(a.id),label=on?'Rimuovi dai preferiti':'Aggiungi ai preferiti';return `<button type="button" class="ye-fav ${on?'is-fav':''}" data-ye-fav="${a.id}" aria-pressed="${on}" title="${label}" aria-label="${label}">★</button>`};
function yeMarketRows(){
 const list=yeMktList();
 const head='<div class="ye-market-head"><span>Asset</span><span class="ye-market-trend">Andamento</span><span>Prezzo</span><span>24h</span><span></span></div>';
 if(!list.length)return head+'<p class="small" style="padding:14px 2px">'+(yeMktTab==='fav'&&!yeFavs.size?'Nessun preferito: tocca la stella di una moneta per salvarla qui.':'Nessuna moneta corrisponde ai filtri.')+'</p>';
 return head+list.map(a=>`<div class="pl-market-row ye-mkt-row${a.id===mainAsset?' is-selected':''}${yePanelHasPrice(a)?'':' is-no-price'}" data-ye-asset="${esc(a.id)}" ${a.available===false?'aria-disabled="true"':'data-ye-row="'+esc(a.id)+'" role="button" tabindex="0" title="Mostra il grafico"'} style="--ye-asset-accent:${a.accent||a.color}" aria-label="${a.available===false?'Prezzo non disponibile per '+esc(a.name):'Mostra il grafico '+esc(a.name)}"><div class="ye-market-asset">${coinIcon(a,29)}<div class="pl-asset"><strong>${esc(a.symbol)}</strong><small>${esc(a.name)}${a.available===false?' · Prezzo non disponibile':''}</small></div></div><span class="ye-market-trend ye-market-spark" data-ye-market-spark="${esc(a.id)}">${yeMarketSpark(a)}</span><span class="pl-market-price"><span data-ye-price="${esc(a.id)}" data-ye-panel-price>${yePanelPrice(a)}</span></span><span class="pl-market-change" data-ye-market-change="${esc(a.id)}">${yeMarketBadge(a)}</span>${yeFavBtn(a)}</div>`).join('');
}
function yeMarketTableRows(){
 const list=yeMktList();
 if(!list.length)return '<tr><td colspan="6" class="yc-mut">'+(yeMktTab==='fav'&&!yeFavs.size?'Nessun preferito: tocca la stella di una moneta per salvarla qui.':'Nessuna moneta corrisponde ai filtri.')+'</td></tr>';
 return list.map(a=>`<tr class="ye-mkt-row yc-cl${yePanelHasPrice(a)?'':' is-no-price'}" data-ye-trow="${esc(a.id)}" ${a.available===false?'aria-disabled="true"':'data-ye-row="'+esc(a.id)+'" tabindex="0"'} style="--ye-asset-accent:${a.accent||a.color}" aria-label="${a.available===false?'Prezzo non disponibile per '+esc(a.name):'Apri la scheda '+esc(a.name)}"><td>${yeFavBtn(a)}</td><td><div class="yc-co">${coinIcon(a,28)}<div>${esc(a.symbol)}<small>${esc(a.name)}${a.available===false?' · Prezzo non disponibile':''}</small></div></div></td><td class="num">${livePrice(a)}</td><td class="num">${liveChange(a)}</td><td class="num yc-c7">${liveChange7(a)}</td><td class="yc-spark-cell">${spark(a,110,28)}</td></tr>`).join('');
}
function yeMktRerender(){
 const list=$('yeMktPanelList');if(list)list.innerHTML=yeMarketRows();
 const tbody=$('yeMktTableBody');if(tbody)tbody.innerHTML=yeMarketTableRows();
 document.querySelectorAll('[data-ye-mkt-tabs]').forEach(t=>{t.innerHTML=yeMktTabsHtml()});
 document.querySelectorAll('[data-ye-sort]').forEach(b=>{const k=b.dataset.yeSort;b.classList.toggle('is-on',yeMktSort===k);b.textContent=b.dataset.label+(yeMktSort===k?(yeMktDir<0?' ↓':' ↑'):'')});
}
// Cambio della coppia del grafico "Analisi dei mercati" dalla riga del pannello.
function yeSetMainChart(id){
 const a=assets.find(x=>x.id===id);if(!a||a.available===false)return false;
 mainAsset=id;
 document.querySelectorAll('.pl-market-row[data-ye-asset]').forEach(row=>row.classList.toggle('is-selected',row.dataset.yeAsset===id));
 const panel=$('yeTvMain')?.closest('.pl-chart-panel');if(panel)panel.style.setProperty('--ye-asset-accent',a.accent||a.color||'#00de8d');
 const t=$('yeMainPairTitle');if(t)t.innerHTML=coinIcon(a,24)+' '+esc(a.name)+' / EUR <small>'+a.symbol+'/EUR</small>';
 const p=$('yeChartPriceMain');if(p){p.dataset.yePrice=a.id;delete p.dataset.yeRaw;p.textContent=price(a);const sib=p.nextElementSibling;if(sib&&sib.dataset){sib.dataset.yeChange=a.id;sib.innerHTML=change(a)}}
 if($('yeTvMain')&&window.YEChart)YEChart.show('yeTvMain',a);
 return true;
}
function yeRowNoChart(row){
 if(row.querySelector('.ye-nochart'))return;
 const n=document.createElement('small');n.className='ye-nochart';n.textContent='Grafico non disponibile';
 (row.querySelector('.pl-asset')||row.querySelector('.coin')||row).appendChild(n);
 setTimeout(()=>n.remove(),2600);
}
// Un solo gestore delegato su #pageContent per righe, stelle, schede, ricerca e ordinamento.
function yeBindMarkets(){
 const root=$('pageContent');if(!root||root._yeMktBound)return;root._yeMktBound=true;
 const activate=target=>{
  // Selettore moneta con ricerca: apertura, scelta e chiusura.
  if(!target.closest('.ye-picker'))yeClosePickers(null);
  const pickOpt=target.closest('[data-ye-pick]');
  if(pickOpt){
   const picker=pickOpt.closest('[data-ye-picker]');
   if(picker){const field=picker.dataset.yePicker,s=yeToolState[yeTool];s[field]=pickOpt.dataset.yePick;if(yeTool==='pnl'&&field==='coin')s.sellTouched=false;const body=$('yeToolBody');if(body)body.innerHTML=yeToolForm();if(yeTool==='pnl')yeToolPrefillSell();yeToolsRecalc();yeTrendLoad()}
   return}
  const pickBtn=target.closest('.ye-picker-btn');
  if(pickBtn){
   const picker=pickBtn.closest('[data-ye-picker]'),pop=picker.querySelector('.ye-picker-pop');
   const show=pop.hidden;yeClosePickers(show?picker:null);pop.hidden=!show;pickBtn.setAttribute('aria-expanded',show?'true':'false');
   if(show)pop.querySelector('.ye-picker-search')?.focus();
   return}
  const badgeDot=target.closest('[data-ye-badge-dot]');
  if(badgeDot){yeBadgeIdx=Number(badgeDot.dataset.yeBadgeDot)||0;yeRenderBadge();return}
  const tool=target.closest('[data-ye-tool]');
  if(tool){yeTool=tool.dataset.yeTool;const body=$('yeToolBody');if(body)body.innerHTML=yeToolForm();document.querySelectorAll('[data-ye-tools-tabs]').forEach(t=>t.innerHTML=yeToolsTabsHtml());yeToolsRecalc();yeTrendLoad();return}
  const swap=target.closest('[data-ye-swap]');
  if(swap){const s=yeToolState.conv;const f=s.from;s.from=s.to;s.to=f;const body=$('yeToolBody');if(body)body.innerHTML=yeToolForm();yeToolsRecalc();yeTrendLoad();return}
  const quick=target.closest('[data-ye-quick]');
  if(quick){const s=yeToolState.conv;s.amount=quick.dataset.yeQuick;const inp=document.querySelector('#yeToolBody [data-ye-tf="amount"]');if(inp)inp.value=s.amount;yeQuickSync();yeToolsRecalc();return}
  const trendP=target.closest('[data-ye-trend-p]');
  if(trendP){if(YE_TREND_P[trendP.dataset.yeTrendP]&&yeTrendPeriod!==trendP.dataset.yeTrendP){yeTrendPeriod=trendP.dataset.yeTrendP;yeTrendLoad()}return}
  const fav=target.closest('[data-ye-fav]');
  if(fav){const id=fav.dataset.yeFav;if(yeFavs.has(id))yeFavs.delete(id);else yeFavs.add(id);yeSaveFavs();yeMktRerender();return}
  const tab=target.closest('[data-ye-tab]');
  if(tab){yeMktTab=tab.dataset.yeTab;yeMktRerender();return}
  const sort=target.closest('[data-ye-sort]');
  if(sort){const k=sort.dataset.yeSort;if(yeMktSort===k)yeMktDir=-yeMktDir;else{yeMktSort=k;yeMktDir=-1}yeMktRerender();return}
  const conv=target.closest('[data-ye-convert]');
  if(conv){openOperation('swap');return}
  const chartBtn=target.closest('[data-ye-chart]');
  if(chartBtn){selected=chartBtn.dataset.yeChart;if($('marketChart')){draw('marketChart',selected);yeMarketTitle();$('marketChart').scrollIntoView({behavior:'smooth',block:'center'})}return}
  const heatCell=target.closest('[data-ye-heat-cell]');
  if(heatCell&&$('ycMarkets')){ycOpenCoin(heatCell.dataset.yeHeatCell);return}
  const row=target.closest('[data-ye-row]');
  if(!row)return;
  const a=assets.find(x=>x.id===row.dataset.yeRow);if(!a||a.available===false)return;
  if($('ycMarkets')){ycOpenCoin(a.id);return}
  if(!a.ohlc&&!window.YEChart){yeRowNoChart(row);return}
  if($('yeTvMain'))yeSetMainChart(a.id);
  else if($('marketChart')){selected=a.id;draw('marketChart',a.id);yeMarketTitle()}
 };
 root.addEventListener('click',e=>activate(e.target));
 root.addEventListener('keydown',e=>{if(e.key==='Escape'){yeClosePickers(null);return}if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-ye-row],[data-ye-tab]')){e.preventDefault();activate(e.target)}});
 root.addEventListener('input',e=>{if(e.target.id==='yeMktSearch'){yeMktSearch=e.target.value;const list=$('yeMktPanelList');if(list)list.innerHTML=yeMarketRows();const tbody=$('yeMktTableBody');if(tbody)tbody.innerHTML=yeMarketTableRows();return}if(e.target.classList&&e.target.classList.contains('ye-picker-search')){const picker=e.target.closest('[data-ye-picker]');if(picker){const list=picker.querySelector('.ye-picker-list');if(list)list.innerHTML=yePickerOptions(picker.dataset.yeWithEur,e.target.value)}return}yeToolsInput(e)});
 root.addEventListener('mouseover',e=>{const c=e.target.closest&&e.target.closest('[data-ye-heat-cell]');if(c)yeHeatDetailShow(c.dataset.yeHeatCell)});
 root.addEventListener('focusin',e=>{const c=e.target.closest&&e.target.closest('[data-ye-heat-cell]');if(c)yeHeatDetailShow(c.dataset.yeHeatCell)});
 root.addEventListener('change',e=>yeToolsInput(e));
}
// ===== Pannello "Strumenti di mercato": convertitore, profitto/perdita, obiettivo =====
// Calcoli in ye-tools-calc.js (precisione decimale, testati). Prezzi: gli stessi
// del pannello Mercati; con prezzi server vecchi oltre 5 minuti i calcoli sono sospesi.
const YC=window.YE_CALC;
const TM=window.YE_TREND_MATH;
let yeTool='conv',yeLastStale=false;
const yeToolState={conv:{amount:'',from:'EUR',to:'BTC'},pnl:{coin:'BTC',qty:'',buy:'',sell:'',fee:'0,1',sellTouched:false},target:{coin:'BTC',pct:'',price:'',spend:''}};
const yeStaleNow=()=>{
 const store=window.YEPrices,s=yeToolState[yeTool];
 if(!store||!yePxLive())return true;
 const symbols=yeTool==='conv'?[s.from,s.to]:[s.coin];
 return symbols.some(code=>{if(code==='EUR')return false;const at=store.at(code);return at==null||Date.now()-at>=5*60*1000});
};
function yeDecimals(sym){
 if(sym==='EUR')return 2;if(sym==='BTC')return 8;if(sym==='ETH')return 6;
 const a=assets.find(x=>x.symbol===sym);
 if(a?.stable)return 4;
 const p=a?Number(quotes[a.id]?.current_price):NaN;
 return Number.isFinite(p)&&p<1?6:4;
}
const yePriceDecimals=sym=>{const a=assets.find(x=>x.symbol===sym);const p=a?Number(quotes[a.id]?.current_price):NaN;return Number.isFinite(p)&&p<1?5:2};
function yePriceOf(sym){
 if(sym==='EUR')return YC.ONE;
 const a=assets.find(x=>x.symbol===sym);
 const p=a?Number(quotes[a.id]?.current_price):NaN;
 return Number.isFinite(p)&&p>0?YC.fromNumber(p):null;
}
function yePriceTime(symbols){
 const store=window.YELivePrices||window.YEPrices;
 const ts=symbols.filter(s=>s!=='EUR').map(s=>store?store.at(s):null).filter(Boolean);
 const t=ts.length?Math.min(...ts):null;
 return t?'<span class="ye-tool-time">Ultimo prezzo usato: ore '+yeDate(t,{hour:'2-digit',minute:'2-digit',second:'2-digit'})+'</span>':'';
}
const yeToolOpts=(sel,withEur)=>((withEur?['EUR']:[]).concat(assets.map(a=>a.symbol))).map(s=>'<option'+(s===sel?' selected':'')+'>'+s+'</option>').join('');
// Selettore moneta con icona e ricerca (Convertitore, Profitto/Perdita, Obiettivo).
const YE_EURO={symbol:'EUR',name:'Euro',color:'#1c7a57',fg:'#fff',glyph:'€'};
const yePickerAsset=sym=>sym==='EUR'?YE_EURO:(assets.find(x=>x.symbol===sym)||assets[0]||{symbol:sym||'—',name:sym||'—'});
function yePickerOptions(withEur,qstr){
 const list=(withEur==='1'?[YE_EURO]:[]).concat(assets);
 const s=String(qstr||'').trim().toLocaleLowerCase();
 const f=s?list.filter(a=>a.symbol.toLocaleLowerCase().includes(s)||a.name.toLocaleLowerCase().includes(s)):list;
 return f.length?f.map(a=>`<button type="button" class="ye-picker-opt" data-ye-pick="${a.symbol}" role="option">${coinIcon(a,18)}<span>${a.symbol}</span><small>${esc(a.name)}</small></button>`).join(''):'<p class="small" style="padding:6px 8px;margin:0">Nessuna moneta trovata.</p>';
}
function yeCoinPicker(field,sym,withEur){
 const a=yePickerAsset(sym);
 return `<div class="ye-picker" data-ye-picker="${field}" data-ye-with-eur="${withEur?'1':'0'}"><button type="button" class="ye-picker-btn" aria-haspopup="listbox" aria-expanded="false" title="Scegli la moneta">${coinIcon(a,20)}<span>${esc(a.symbol)}</span><i aria-hidden="true">▾</i></button><div class="ye-picker-pop" hidden><input type="search" class="ye-picker-search" placeholder="Cerca moneta…" aria-label="Cerca moneta" autocomplete="off"><div class="ye-picker-list" role="listbox">${yePickerOptions(withEur?'1':'0','')}</div></div></div>`;
}
function yeClosePickers(except){document.querySelectorAll('.ye-picker-pop').forEach(p=>{if(p.parentElement!==except){p.hidden=true;p.parentElement.querySelector('.ye-picker-btn')?.setAttribute('aria-expanded','false')}})}
const yeToolsTabsHtml=()=>[['conv','Convertitore'],['pnl','Profitto / Perdita'],['target','Obiettivo di prezzo']].map(([k,l])=>`<button type="button" data-ye-tool="${k}" class="${yeTool===k?'is-on':''}">${l}</button>`).join('');
// Importi rapidi del Convertitore: un clic compila il campo e ricalcola subito.
// Solo aritmetica locale (il confronto usa YE_CALC.parse, stessa precisione dei calcoli).
// Valore sempre non ambiguo ('1000'); l'etichetta è nel formato italiano ('1.000').
const YE_QUICK_AMOUNTS=[['50','50'],['100','100'],['500','500'],['1000','1.000'],['5000','5.000']];
function yeQuickChips(){
 const s=yeToolState.conv,cur=YC?YC.parse(s.amount):null,suffix=s.from==='EUR'?' €':'';
 return '<div class="ye-quick" role="group" aria-label="Importi rapidi">'+YE_QUICK_AMOUNTS.map(([v,l])=>{
  const on=YC!=null&&cur!=null&&YC.parse(v)===cur;
  return '<button type="button" class="ye-quick-chip'+(on?' is-on':'')+'" data-ye-quick="'+v+'" aria-pressed="'+(on?'true':'false')+'">'+l+suffix+'</button>';
 }).join('')+'</div>';
}
function yeQuickSync(){
 const wrap=document.querySelector('#yeToolBody .ye-quick');if(!wrap||!YC)return;
 const cur=YC.parse(yeToolState.conv.amount);
 wrap.querySelectorAll('[data-ye-quick]').forEach(b=>{
  const on=cur!=null&&YC.parse(b.dataset.yeQuick)===cur;
  b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',on?'true':'false');
 });
}
function yeToolForm(){
 const s=yeToolState[yeTool];
 const pick=(label,field,sym,withEur)=>`<div class="ye-tool-field"><span class="ye-tool-lbl">${label}</span>${yeCoinPicker(field,sym,withEur)}</div>`;
 if(yeTool==='conv')return `<div class="ye-tool-grid"><label>Importo<input data-ye-tf="amount" value="${esc(s.amount)}" inputmode="decimal" placeholder="es. 100" autocomplete="off"></label>${pick('Da','from',s.from,true)}<button type="button" class="ye-swap" data-ye-swap title="Inverti le valute" aria-label="Inverti le valute">⇅</button>${pick('A','to',s.to,true)}</div>${yeQuickChips()}<div class="ye-tool-out" id="yeToolOut" role="status" aria-live="polite"></div>`;
 if(yeTool==='pnl')return `<div class="ye-tool-grid">${pick('Moneta','coin',s.coin,false)}<label>Quantità<input data-ye-tf="qty" value="${esc(s.qty)}" inputmode="decimal" placeholder="es. 0,1" autocomplete="off"></label><label>Prezzo d’acquisto <span data-ye-i18n-manual>(${esc(yeCurSym())})</span><input data-ye-tf="buy" value="${esc(s.buy)}" inputmode="decimal" placeholder="es. 50.000" autocomplete="off"></label><label>Prezzo di vendita <span data-ye-i18n-manual>(${esc(yeCurSym())})</span><input data-ye-tf="sell" value="${esc(s.sell)}" inputmode="decimal" placeholder="prezzo attuale" autocomplete="off"></label><label>Commissione % per operazione<input data-ye-tf="fee" value="${esc(s.fee)}" inputmode="decimal" placeholder="es. 0,1" autocomplete="off"></label></div><div class="ye-tool-out" id="yeToolOut" role="status" aria-live="polite"></div>`;
 return `<div class="ye-tool-grid">${pick('Moneta','coin',s.coin,false)}<label>Variazione % (anche negativa)<input data-ye-tf="pct" value="${esc(s.pct)}" inputmode="decimal" placeholder="es. +10 o -5" autocomplete="off"></label><label>Oppure prezzo obiettivo <span data-ye-i18n-manual>(${esc(yeCurSym())})</span><input data-ye-tf="price" value="${esc(s.price)}" inputmode="decimal" placeholder="es. 61.252,40" autocomplete="off"></label><label>Quante unità compro con <span data-ye-i18n-manual>(${esc(yeCurSym())})</span><input data-ye-tf="spend" value="${esc(s.spend)}" inputmode="decimal" placeholder="es. 100" autocomplete="off"></label></div><div class="ye-tool-out" id="yeToolOut" role="status" aria-live="polite"></div>`;
}
function yeToolPrefillSell(){
 if(!YC)return;
 const s=yeToolState.pnl,a=assets.find(x=>x.symbol===s.coin),p=a?Number(quotes[a.id]?.current_price):NaN;
 if(!s.sellTouched&&Number.isFinite(p)&&p>0){s.sell=YC.fmt(YC.fromNumber(yeToDisp(p)),yePriceDecimals(s.coin));const el=document.querySelector('#yeToolBody [data-ye-tf="sell"]');if(el&&document.activeElement!==el)el.value=s.sell}
}
const yeToolErr='<p class="ye-tool-warn">Valore non valido: usa numeri positivi, con virgola o punto (es. 1.234,56).</p>';
function yeToolsRecalc(){
 const out=$('yeToolOut');if(!out)return;
 if(!YC){out.innerHTML='<p class="ye-tool-warn">Calcolatori non disponibili: ricarica la pagina.</p>';return}
 if(yeStaleNow()){out.innerHTML='<p class="ye-tool-warn">Dati non aggiornati: calcoli sospesi finché i prezzi non tornano disponibili.</p>';return}
 const s=yeToolState[yeTool];
 if(yeTool==='conv'){
  if(!String(s.amount).trim()){out.innerHTML='<p class="small">Inserisci un importo per calcolare la conversione.</p>';return}
  const amount=YC.parse(s.amount);
  if(amount==null||amount<=0n){out.innerHTML=yeToolErr;return}
  const pf=yePriceOf(s.from),pt=yePriceOf(s.to);
  if(!pf||!pt){out.innerHTML='<p class="ye-tool-warn">Prezzo non ancora disponibile per '+esc(!pf?s.from:s.to)+'.</p>';return}
  const r=YC.convert(amount,pf,pt);if(!r){out.innerHTML=yeToolErr;return}
  out.innerHTML='<strong>'+YC.fmt(amount,yeDecimals(s.from))+' '+esc(s.from)+' = <span class="green">'+YC.fmt(r.result,yeDecimals(s.to))+' '+esc(s.to)+'</span></strong><br>'
   +'Cambio: 1 '+esc(s.from)+' = '+YC.fmt(r.rate,yeDecimals(s.to))+' '+esc(s.to)+' · 1 '+esc(s.to)+' = '+YC.fmt(r.inverse,yeDecimals(s.from))+' '+esc(s.from)+'<br>'
   +(yeCurCode()!=='EUR'?'Controvalore indicativo: '+eur(YC.toNumber(YC.mul(amount,pf)))+'<br>':'')
   +'<span class="small">Prezzo di mercato indicativo, senza commissioni né spread.</span>'+yePriceTime([s.from,s.to]);
  return;
 }
 if(yeTool==='pnl'){
  yeToolPrefillSell();
  if(![s.qty,s.buy,s.sell].every(v=>String(v).trim())){out.innerHTML='<p class="small">Inserisci quantità, prezzo d\'acquisto e prezzo di vendita.</p>';return}
  const qty=YC.parse(s.qty),buy=YC.parse(s.buy),sell=YC.parse(s.sell),fee=YC.parse(String(s.fee).trim()||'0');
  if([qty,buy,sell].some(v=>v==null||v<=0n)||fee==null){out.innerHTML=yeToolErr;return}
  const r=YC.pnl(qty,buy,sell,fee);if(!r){out.innerHTML=yeToolErr;return}
  const upDown=r.net>=0n?'positive':'negative',sign=r.net>=0n?'+':'';
  out.innerHTML='<strong>'+(r.net>=0n?'Guadagno':'Perdita')+': <span class="'+upDown+'">'+sign+yeDispFmt(YC.toNumber(r.net))+' ('+sign+YC.fmt(r.pct,2)+'%)</span></strong><br>'
   +'Capitale investito (con commissione): '+yeDispFmt(YC.toNumber(r.invested))+'<br>'
   +'Prezzo di pareggio: '+yeDispFmt(YC.toNumber(r.breakeven))
   +yePriceTime([s.coin]);
  return;
 }
 const a=assets.find(x=>x.symbol===s.coin),pNum=a?Number(quotes[a.id]?.current_price):NaN;
 if(!Number.isFinite(pNum)||pNum<=0){out.innerHTML='<p class="ye-tool-warn">Prezzo non ancora disponibile per '+esc(s.coin)+'.</p>';return}
 const priceBig=YC.fromNumber(yeToDisp(pNum)),pd=yePriceDecimals(s.coin),money=v=>yeDispFmt(YC.toNumber(v),{min:pd,max:pd}),lines=['Prezzo attuale '+esc(s.coin)+': <strong>'+money(priceBig)+'</strong>'];
 let anyInvalid=false;
 if(String(s.pct).trim()){const pct=YC.parse(s.pct,true);if(pct==null)anyInvalid=true;else lines.push('Con '+(pct>=0n?'+':'')+YC.fmt(pct,2)+'% → prezzo obiettivo: <span class="green">'+money(YC.targetFromPct(priceBig,pct))+'</span>')}
 if(String(s.price).trim()){const tp=YC.parse(s.price);if(tp==null||tp<=0n)anyInvalid=true;else{const v=YC.pctFromTarget(priceBig,tp);lines.push('Per arrivare a '+money(tp)+' serve: <span class="'+(v>=0n?'positive':'negative')+'">'+(v>=0n?'+':'')+YC.fmt(v,2)+'%</span>')}}
 if(String(s.spend).trim()){const sp=YC.parse(s.spend);if(sp==null||sp<=0n)anyInvalid=true;else lines.push('Con '+yeDispFmt(YC.toNumber(sp))+' compri: <span class="green">'+YC.fmt(YC.unitsFor(sp,priceBig),yeDecimals(s.coin))+' '+esc(s.coin)+'</span>')}
 if(anyInvalid){out.innerHTML=yeToolErr;return}
 if(lines.length===1)lines.push('<span class="small">Inserisci una variazione %, un prezzo obiettivo o un importo.</span>');
 out.innerHTML=lines.join('<br>')+yePriceTime([s.coin]);
}
function yeToolsInput(e){
 const tf=e.target?.dataset?.yeTf;
 if(tf==null)return;
 const s=yeToolState[yeTool];
 s[tf]=e.target.value;
 if(yeTool==='pnl'&&tf==='sell')s.sellTouched=true;
 if(yeTool==='pnl'&&tf==='coin'){s.sellTouched=false;yeToolPrefillSell()}
 if(yeTool==='conv'&&tf==='amount')yeQuickSync();
 // La linea di riferimento del grafico segue il prezzo d'acquisto o l'obiettivo.
 if((yeTool==='pnl'&&tf==='buy')||(yeTool==='target'&&tf==='price'))yeTrendRefSync();
 yeToolsRecalc();
}
// Striscia: le 3 monete migliori e le 3 peggiori delle ultime 24 ore.
function yeMoversHtml(){
 const withCh=assets.map(a=>{const item=q(a);const v=item?.yeBaseline24h>0?(item.current_price/item.yeBaseline24h-1)*100:Number(item?.price_change_percentage_24h);return {a,v}}).filter(x=>Number.isFinite(x.v));
 if(withCh.length<6)return '<p class="small">In attesa dei dati di mercato…</p>';
 const sorted=[...withCh].sort((x,y)=>y.v-x.v);
 const worst=sorted.slice(-3).reverse();
 // Se anche le "peggiori" sono positive, il titolo diventa "Meno performanti".
 const worstLabel=worst.every(x=>x.v>=0)?'MENO PERFORMANTI 24 ORE':'PEGGIORI 24 ORE';
 const chip=({a,v})=>`<button type="button" class="ye-mover" data-ye-row="${a.id}" title="Mostra il grafico" aria-label="Mostra il grafico ${esc(a.name)}">${coinIcon(a,20)}<span class="ye-mover-sym">${a.symbol}</span><span class="${v>=0?'positive':'negative'}">${v>=0?'▲':'▼'} ${fmt(Math.abs(v))}%</span></button>`;
 return '<div class="ye-mover-col"><span class="ye-mover-label">MIGLIORI 24 ORE</span>'+sorted.slice(0,3).map(chip).join('')+'</div><div class="ye-mover-col"><span class="ye-mover-label">'+worstLabel+'</span>'+worst.map(chip).join('')+'</div>';
}
function yeToolsPanel(){
 return `<section class="pl-panel ye-tools-panel"><div class="pl-panel-title"><div><span class="pl-eyebrow">STRUMENTI DI MERCATO</span><h2>Calcolatori</h2></div><span class="ye-stale" data-ye-stale hidden>Dati non aggiornati</span></div><div class="ye-tools-tabs" data-ye-tools-tabs>${yeToolsTabsHtml()}</div><div id="yeToolBody">${yeToolForm()}</div><div class="ye-trend" id="yeTrend" hidden></div><div class="ye-movers" id="yeMovers">${yeMoversHtml()}</div><p class="ye-tools-note">Strumenti informativi, non consulenza finanziaria.</p></section>`;
}
// ===== Blocco "Andamento": storico reale dei prezzi nel pannello Calcolatori =====
// Solo serie storiche reali: Kraken OHLC (coppie in EUR) con CoinGecko come
// riserva — gli stessi provider già usati dal resto del sito, senza chiavi API.
// Cache in memoria per coppia e intervallo (24h ≈ 5 min, 7g/30g ≈ 15 min) e
// richieste deduplicate: nessuna chiamata ripetuta, rate limit rispettati.
let yeTrendPeriod='7g',yeTrendSerial=0,yeTrendLast=null,yeTrendRO=null,yeTrendRAF=0;
const YE_TREND_P={
 '24h':{label:'24h',ms:86400000,kr:15,cg:1,ttl:300000},
 '7g':{label:'7g',ms:7*86400000,kr:60,cg:7,ttl:900000},
 '30g':{label:'30g',ms:30*86400000,kr:240,cg:30,ttl:900000}
};
const yeTrendCache=new Map(),yeTrendJobs=new Map();
async function yeTrendKrakenSeries(pair,interval){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),9000);
 try{
  const r=await fetch('https://api.kraken.com/0/public/OHLC?pair='+encodeURIComponent(pair)+'&interval='+interval,{signal:ctrl.signal,cache:'no-store'});
  if(!r.ok)throw Error('HTTP '+r.status);
  const j=await r.json();if(j.error?.length)throw Error(j.error.join('; '));
  const k=Object.keys(j.result||{}).find(x=>x!=='last');if(!k)throw Error('Serie OHLC assente');
  // Chiusura di ogni candela reale: nessun punto interpolato o inventato.
  return j.result[k].map(x=>({t:Number(x[0])*1000,v:Number(x[4])}));
 }finally{clearTimeout(timer)}
}
async function yeTrendCoinGeckoSeries(id,days){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),9000);
 try{
  const r=await fetch('https://api.coingecko.com/api/v3/coins/'+encodeURIComponent(id)+'/market_chart?vs_currency=eur&days='+days,{signal:ctrl.signal,headers:{accept:'application/json'}});
  if(!r.ok)throw Error('HTTP '+r.status);
  const j=await r.json();
  return (j.prices||[]).map(x=>({t:Number(x[0]),v:Number(x[1])}));
 }finally{clearTimeout(timer)}
}
// Serie "prezzo in EUR" di una moneta, con cache e deduplicazione per coppia+intervallo.
async function yeTrendSeries(sym,period){
 const key=sym+':'+period,p=YE_TREND_P[period];
 const saved=yeTrendCache.get(key);
 if(saved&&Date.now()-saved.at<p.ttl)return saved;
 if(yeTrendJobs.has(key))return yeTrendJobs.get(key);
 const job=(async()=>{
  const a=sym==='EUR'?null:assets.find(x=>x.symbol===sym);
  if(!a)throw Error('Storico non disponibile per '+sym);
  let pts=null,src='kraken';
  if(a.ohlc){try{pts=await yeTrendKrakenSeries(a.ohlc,p.kr)}catch(e){pts=null}}
  if(!pts||pts.length<2){
   if(!a.ohlc){
    const history=window.YEPrices&&window.YEPrices.history?window.YEPrices.history(a.symbol):[];
    pts=history.map(r=>({t:r.at,v:r.rate}));src='server';
    if(pts.length<2)throw Error('Storico in costruzione');
   }else{src='coingecko';pts=await yeTrendCoinGeckoSeries(a.id,p.cg)}
  }
  pts=TM.cleanSeries(pts,Date.now()-p.ms);
  if(pts.length<2)throw Error('Storico insufficiente per '+sym);
  const entry={at:Date.now(),pts,src};
  yeTrendCache.set(key,entry);
  return entry;
 })();
 yeTrendJobs.set(key,job);
 try{return await job}finally{yeTrendJobs.delete(key)}
}
// Cosa disegnare in base alla scheda e alla coppia selezionata.
function yeTrendSpec(){
 if(!TM)return null;
 if(yeTool==='conv'){
  const s=yeToolState.conv;
  if(s.from===s.to)return null; // stesso asset su entrambi i lati: blocco nascosto
  if(s.from==='EUR'||s.to==='EUR'){const c=s.from==='EUR'?s.to:s.from;return {kind:'eur',coin:c,title:c,unit:'€',ref:null}}
  return {kind:'ratio',base:s.from,quote:s.to,title:s.from+'/'+s.to,unit:s.to,ref:null};
 }
 const s=yeToolState[yeTool];
 let ref=null;
 if(YC){
  const raw=yeTool==='pnl'?s.buy:s.price;
  const v=String(raw||'').trim()?YC.parse(raw):null;
  if(v!=null&&v>0n)ref={value:yeFromDisp(YC.toNumber(v)),label:yeTool==='pnl'?"Prezzo d'acquisto":'Obiettivo'};
 }
 return {kind:'eur',coin:s.coin,title:s.coin,unit:'€',ref};
}
const yeTrendKey=spec=>spec.kind==='eur'?spec.coin:spec.base+'>'+spec.quote;
const yeTrendFmt=(v,unit)=>unit==='€'?eurPrice(v):Number(v).toLocaleString(window.YEI18N?.locale?.()||'it-IT',{maximumSignificantDigits:6})+' '+unit;
function yeTrendHeadHtml(title,stale,source){
 return '<div class="ye-trend-head"><span class="ye-trend-title">Andamento · '+esc(title)+'</span>'
  +(stale?'<span class="ye-trend-stale">Dati non aggiornati</span>':'')
  +(source==='server'?'<span class="ye-trend-stale">Storico in costruzione</span>':'')
  +'<div class="ye-trend-periods" role="group" aria-label="Intervallo del grafico andamento">'
  +Object.entries(YE_TREND_P).map(([k,p])=>'<button type="button" data-ye-trend-p="'+k+'" aria-pressed="'+(k===yeTrendPeriod?'true':'false')+'" class="'+(k===yeTrendPeriod?'is-on':'')+'">'+p.label+'</button>').join('')
  +'</div></div>';
}
const yeTrendRefocus=(box,key)=>{if(key)box.querySelector('[data-ye-trend-p="'+key+'"]')?.focus()};
function yeTrendSkeleton(title){
 const box=$('yeTrend');if(!box)return;
 const focus=document.activeElement?.dataset?.yeTrendP;
 box.hidden=false;
 box.innerHTML=yeTrendHeadHtml(title,false)+'<div class="ye-trend-skel" aria-hidden="true"><i></i><i></i><i></i></div>';
 yeTrendRefocus(box,focus);yeTrendObserve(box);
}
function yeTrendErrorUI(title){
 const box=$('yeTrend');if(!box)return;
 const focus=document.activeElement?.dataset?.yeTrendP;
 box.hidden=false;
 box.innerHTML=yeTrendHeadHtml(title,false)+'<p class="ye-trend-msg">Andamento non disponibile al momento.</p>';
 yeTrendRefocus(box,focus);
}
function yeTrendRender(){
 const box=$('yeTrend'),d=yeTrendLast;if(!box||!d)return;
 const st=d.stats,up=st.changePct>=0,stale=Date.now()-d.at>1800000;
 const focus=document.activeElement?.dataset?.yeTrendP;
 box.hidden=false;
 box.innerHTML=yeTrendHeadHtml(d.spec.title,stale,d.src)
  +'<div class="ye-trend-stats"><strong>'+yeTrendFmt(st.last,d.spec.unit)+'</strong><span class="'+(up?'positive':'negative')+'">'+(up?'▲ +':'▼ ')+fmt(st.changePct)+'%</span><span>Min '+yeTrendFmt(st.min,d.spec.unit)+'</span><span>Max '+yeTrendFmt(st.max,d.spec.unit)+'</span></div>'
  +'<div class="ye-trend-plot" id="yeTrendPlot"></div>'
  // Attribuzione: prevista dai termini CoinGecko per i dati esposti al pubblico;
  // i dati pubblici Kraken non richiedono attribuzione.
  +(d.src==='coingecko'?'<p class="ye-trend-attrib"><a href="https://www.coingecko.com" target="_blank" rel="noopener">Dati forniti da CoinGecko</a></p>':'');
 yeTrendRefocus(box,focus);yeTrendObserve(box);yeTrendPaint();
}
// Grafico ad area in SVG, nei colori del sito; linea guida e tooltip al passaggio.
function yeTrendPaint(){
 const box=$('yeTrend'),d=yeTrendLast;if(!box||box.hidden||!d)return;
 const plot=$('yeTrendPlot');if(!plot)return;
 const headH=box.querySelector('.ye-trend-head')?.offsetHeight||0;
 const statsH=box.querySelector('.ye-trend-stats')?.offsetHeight||0;
 const attrH=box.querySelector('.ye-trend-attrib')?.offsetHeight||0;
 // Poco spazio verticale: restano valore, variazione e minimo/massimo, senza grafico.
 const avail=box.clientHeight-headH-statsH-attrH-14;
 const compact=box.classList.contains('is-compact')?avail<132:avail<118;
 box.classList.toggle('is-compact',compact);
 if(compact){plot.innerHTML='';return}
 const W=plot.clientWidth,H=plot.clientHeight;
 if(W<80||H<80)return;
 const pts=d.pts,st=d.stats,n=pts.length,up=st.changePct>=0,col=up?'#31e5a4':'#ff7185';
 let lo=st.min,hi=st.max,refOk=false;
 const ref=d.spec.ref;
 if(ref&&ref.value>0&&ref.value>=st.min*0.8&&ref.value<=st.max*1.25){lo=Math.min(lo,ref.value);hi=Math.max(hi,ref.value);refOk=true}
 const span=(hi-lo)||hi*0.005||1;lo-=span*0.07;hi+=span*0.07;
 const t0=pts[0].t,t1=pts[n-1].t;
 const X=t=>(t-t0)/Math.max(1,t1-t0)*W;
 const Y=v=>(hi-v)/(hi-lo)*H;
 let path='';for(let i=0;i<n;i++)path+=(i?'L':'M')+X(pts[i].t).toFixed(1)+' '+Y(pts[i].v).toFixed(1);
 const area=path+'L'+W.toFixed(1)+' '+H+'L0 '+H+'Z';
 const label='Grafico andamento '+d.spec.title+', intervallo '+YE_TREND_P[d.period].label+': variazione '+(up?'+':'')+fmt(st.changePct)+'%, minimo '+yeTrendFmt(st.min,d.spec.unit)+', massimo '+yeTrendFmt(st.max,d.spec.unit);
 plot.innerHTML='<svg role="img" aria-label="'+esc(label)+'" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'">'
  +'<defs><linearGradient id="yeTrendGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+col+'" stop-opacity=".3"/><stop offset="1" stop-color="'+col+'" stop-opacity="0"/></linearGradient></defs>'
  +'<path d="'+area+'" fill="url(#yeTrendGrad)"/>'
  +'<path d="'+path+'" fill="none" stroke="'+col+'" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'
  +(refOk?'<line x1="0" y1="'+Y(ref.value).toFixed(1)+'" x2="'+W+'" y2="'+Y(ref.value).toFixed(1)+'" stroke="#f5c95f" stroke-width="1.2" stroke-dasharray="5 5" opacity=".85"><title>'+esc(ref.label)+'</title></line>':'')
  +'<line data-ye-cross x1="0" x2="0" y1="0" y2="'+H+'" stroke="#d7f9e6" stroke-opacity=".5" stroke-dasharray="3 4" visibility="hidden"/>'
  +'<circle data-ye-dot r="3.5" fill="'+col+'" stroke="#0c2118" stroke-width="1.5" visibility="hidden"/>'
  +'</svg>';
 const tip=document.createElement('div');tip.className='ye-trend-tip';tip.hidden=true;plot.appendChild(tip);
 const cross=plot.querySelector('[data-ye-cross]'),dot=plot.querySelector('[data-ye-dot]');
 const show=e=>{
  const r=plot.getBoundingClientRect(),x=Math.max(0,Math.min(r.width,e.clientX-r.left));
  const tt=t0+(x/Math.max(1,r.width))*(t1-t0);
  let best=0,bd=Infinity;
  for(let i=0;i<n;i++){const dd=Math.abs(pts[i].t-tt);if(dd<bd){bd=dd;best=i}}
  const px=X(pts[best].t).toFixed(1),py=Y(pts[best].v).toFixed(1);
  cross.setAttribute('x1',px);cross.setAttribute('x2',px);cross.setAttribute('visibility','visible');
  dot.setAttribute('cx',px);dot.setAttribute('cy',py);dot.setAttribute('visibility','visible');
  tip.textContent=yeDate(pts[best].t,{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+yeTrendFmt(pts[best].v,d.spec.unit);
  tip.hidden=false;
  tip.style.left=Math.max(4,Math.min(r.width-160,Number(px)+10))+'px';
  tip.style.top='6px';
 };
 const hide=()=>{cross.setAttribute('visibility','hidden');dot.setAttribute('visibility','hidden');tip.hidden=true};
 plot.onpointermove=show;plot.onpointerdown=show;plot.onpointerleave=hide;plot.onpointercancel=hide;
}
function yeTrendObserve(box){
 if(!('ResizeObserver' in window))return;
 if(!yeTrendRO)yeTrendRO=new ResizeObserver(()=>{if(yeTrendRAF)return;yeTrendRAF=requestAnimationFrame(()=>{yeTrendRAF=0;yeTrendPaint()})});
 if(yeTrendRO._el!==box){if(yeTrendRO._el)yeTrendRO.unobserve(yeTrendRO._el);yeTrendRO.observe(box);yeTrendRO._el=box}
}
window.addEventListener('resize',()=>{if($('yeTrend'))yeTrendPaint()});
async function yeTrendLoad(){
 const box=$('yeTrend');if(!box)return;
 const spec=yeTrendSpec();
 if(!spec){box.hidden=true;box.innerHTML='';yeTrendLast=null;return}
 const period=yeTrendPeriod,p=YE_TREND_P[period],serial=++yeTrendSerial;
 const same=yeTrendLast&&yeTrendLast.period===period&&yeTrendKey(yeTrendLast.spec)===yeTrendKey(spec);
 // Scheletro animato solo quando non c'è già un grafico per la stessa coppia+intervallo.
 if(same){yeTrendLast.spec=spec;yeTrendRender()}else yeTrendSkeleton(spec.title);
 try{
  let pts,src,at;
  if(spec.kind==='eur'){const e=await yeTrendSeries(spec.coin,period);pts=e.pts;src=e.src;at=e.at}
  else{
   // Entrambe criptovalute: rapporto fra i due prezzi, serie allineate sugli stessi timestamp.
   const [ea,eb]=await Promise.all([yeTrendSeries(spec.base,period),yeTrendSeries(spec.quote,period)]);
   pts=TM.ratioSeries(ea.pts,eb.pts,p.kr*60000);
   src=(ea.src==='server'||eb.src==='server')?'server':(ea.src==='coingecko'||eb.src==='coingecko')?'coingecko':'kraken';
   at=Math.min(ea.at,eb.at);
  }
  const stats=TM.seriesStats(pts);
  if(!stats)throw Error('Storico insufficiente');
  // Una risposta superata (cambio rapido di coppia o intervallo) non sovrascrive mai la corrente.
  if(serial!==yeTrendSerial||!$('yeTrend'))return;
  yeTrendLast={spec,period,pts,src,at,stats};
  yeTrendRender();
 }catch(err){
  if(serial!==yeTrendSerial||!$('yeTrend'))return;
  // Provider non raggiungibile: se esiste una serie già scaricata (anche scaduta)
  // la mostriamo con l'avviso "Dati non aggiornati"; altrimenti il blocco degrada
  // a un messaggio e il resto del pannello resta utilizzabile.
  const old=sym=>{const c=yeTrendCache.get(sym+':'+period);return c||null};
  let pts=null,src='kraken',at=0;
  if(spec.kind==='eur'){const c=old(spec.coin);if(c){pts=c.pts;src=c.src;at=c.at}}
  else{const a=old(spec.base),b=old(spec.quote);if(a&&b){pts=TM.ratioSeries(a.pts,b.pts,p.kr*60000);src=(a.src==='server'||b.src==='server')?'server':(a.src==='coingecko'||b.src==='coingecko')?'coingecko':'kraken';at=Math.min(a.at,b.at)}}
  const stats=pts?TM.seriesStats(pts):null;
  if(stats){yeTrendLast={spec,period,pts,src,at,stats};yeTrendRender()}
  else if(err&&err.message==='Storico in costruzione'){
   yeTrendLast=null;box.hidden=false;box.innerHTML=yeTrendHeadHtml(spec.title,false,'server')+'<p class="ye-trend-msg">Storico in costruzione: le osservazioni dei prezzi server verranno mostrate man mano che si registrano.</p>';
  }else{yeTrendLast=null;yeTrendErrorUI(spec.title)}
 }
}
// Aggiorna la linea di riferimento (prezzo d'acquisto/obiettivo) senza nuove richieste.
function yeTrendRefSync(){
 if(!yeTrendLast)return;
 const spec=yeTrendSpec();
 if(!spec||yeTrendKey(spec)!==yeTrendKey(yeTrendLast.spec))return;
 yeTrendLast.spec=spec;yeTrendPaint();
}
// Ricarica quando la cache scade (rispettando i TTL) e aggiorna l'avviso di dati vecchi.
setInterval(()=>{
 const box=$('yeTrend');if(!box||box.hidden||document.hidden)return;
 if(!yeTrendLast){if(yeTrendSpec())yeTrendLoad();return}
 if(Date.now()-yeTrendLast.at>YE_TREND_P[yeTrendLast.period].ttl)yeTrendLoad();
 else if(Date.now()-yeTrendLast.at>1800000)yeTrendRender();
},60000);
// ===== Riquadro messaggi a rotazione sotto la lista dei Mercati =====
// I contenuti arrivano dal catalogo, dalle funzioni reali del sito e dalla
// tabella site_badge_settings (script supabase/badge_mercati.sql). Se tabella
// o funzione non esistono ancora, i messaggi relativi non compaiono: nessun
// errore e nessun valore inventato. Nessun numero fisso nel codice.
let yeBadgeIdx=0,yeBadgeTimer=null,yeBadgePaused=false;
const yeBadgeData={settings:null,usersTier:null};
const yeBadgeReduced=()=>window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
async function yeLoadBadgeData(){
 if(!sb||!session)return;
 try{const r=await sb.from('site_badge_settings').select('*').eq('id',1).maybeSingle();yeBadgeData.settings=r.error?null:r.data}catch(e){yeBadgeData.settings=null}
 try{const r=await sb.rpc('ye_active_users_tier');const v=Number(r.data);yeBadgeData.usersTier=!r.error&&Number.isFinite(v)&&v>=1000?v:null}catch(e){yeBadgeData.usersTier=null}
 yeRenderBadge();
}
function yeBadgeMessages(){
 const s=yeBadgeData.settings;
 const on=k=>s?s[k]!==false:true; // senza tabella: messaggi di base attivi
 const msgs=[];
 const fixedText=s?String(s.fixed_text||'').trim():'Servizio disponibile in tutta Italia';
 if(on('fixed_enabled')&&fixedText)msgs.push({g:1,icon:'◈',title:fixedText,sub:'YoungExchange'});
 if(on('coins_enabled')&&assets.length)msgs.push({g:2,icon:'⌁',title:assets.length+' monete con prezzi in tempo reale',sub:'Quotazioni live dai mercati, mai simulate'});
 const dep=assets.filter(a=>a.depositi).map(a=>a.symbol);
 if(on('deposits_enabled')&&dep.length)msgs.push({g:3,icon:'↓',title:'Depositi disponibili in '+dep.join(', '),sub:'Wallet dedicati assegnati al tuo conto'});
 // Funzioni mostrate solo se esistono davvero nel codice del sito.
 if(on('phone_enabled'))msgs.push({g:4,icon:'♢',title:'Verifica del telefono disponibile',sub:'Proteggi il conto dalla sezione Sicurezza'});
 if(on('support_enabled')&&cfg.crispWebsiteId)msgs.push({g:5,icon:'◌',title:'Assistenza via chat integrata',sub:'Il team ti risponde dalla sezione Assistenza'});
 if(on('users_enabled')&&yeBadgeData.usersTier)msgs.push({g:6,icon:'♙',title:'Oltre '+String(yeBadgeData.usersTier).replace(/\B(?=(\d{3})+(?!\d))/g,'.')+' utenti attivi',sub:'Soglia calcolata dal database, aggiornata automaticamente'});
 if(on('company_enabled')&&s&&[s.company_name,s.company_vat,s.company_seat].every(v=>String(v||'').trim())){
  msgs.push({g:1,icon:'▤',title:String(s.company_name).trim(),sub:'P. IVA '+String(s.company_vat).trim()+' · '+String(s.company_seat).trim()+(String(s.company_reg||'').trim()?' · '+String(s.company_reg).trim():'')});
 }
 return msgs;
}
function yeRenderBadge(){
 const host=$('yeBadge');if(!host)return;
 clearTimeout(yeBadgeTimer);yeBadgeTimer=null;
 const msgs=yeBadgeMessages();
 if(!msgs.length){host.hidden=true;return}
 host.hidden=false;
 if(yeBadgeIdx>=msgs.length)yeBadgeIdx=0;
 const m=msgs[yeBadgeIdx];
 host.className='ye-badge ye-badge-g'+m.g+(yeBadgePaused?' is-paused':'');
 host.innerHTML='<div class="ye-badge-slide"><span class="ye-badge-ico" aria-hidden="true">'+m.icon+'</span><div class="ye-badge-copy"><div class="ye-badge-title">'+esc(m.title)+'</div><div class="ye-badge-sub">'+esc(m.sub)+'</div></div></div>'
  +(msgs.length>1?'<div class="ye-badge-dots" role="tablist" aria-label="Scegli il messaggio">'+msgs.map((x,i)=>'<button type="button" class="ye-badge-dot'+(i===yeBadgeIdx?' is-on':'')+'" data-ye-badge-dot="'+i+'" aria-label="Messaggio '+(i+1)+' di '+msgs.length+'"'+(i===yeBadgeIdx?' aria-current="true"':'')+'></button>').join('')+'</div>':'');
 if(msgs.length>1&&!yeBadgePaused&&!yeBadgeReduced())yeBadgeTimer=setTimeout(yeBadgeAdvance,6000);
}
function yeBadgeAdvance(){
 const host=$('yeBadge');
 if(!host||!host.isConnected)return;
 if(document.hidden||yeBadgePaused||yeBadgeReduced()){yeRenderBadge();return}
 const slide=host.querySelector('.ye-badge-slide');
 if(slide)slide.classList.add('is-out');
 // Dissolvenza di circa 600 ms: 300 ms in uscita + 300 ms in entrata.
 setTimeout(()=>{if(!host.isConnected)return;yeBadgeIdx++;yeRenderBadge()},300);
}
function yeBadgePause(flag){
 if(yeBadgePaused===flag)return;
 yeBadgePaused=flag;
 const host=$('yeBadge');if(!host)return;
 host.classList.toggle('is-paused',flag);
 clearTimeout(yeBadgeTimer);yeBadgeTimer=null;
 if(!flag)yeRenderBadge(); // alla ripresa il ciclo riparte pulito
}
function yeBindBadge(){
 const host=$('yeBadge');if(!host||host._yeBound)return;host._yeBound=true;
 host.addEventListener('mouseenter',()=>yeBadgePause(true));
 host.addEventListener('mouseleave',()=>yeBadgePause(false));
 host.addEventListener('focusin',()=>yeBadgePause(true));
 host.addEventListener('focusout',e=>{if(!host.contains(e.relatedTarget))yeBadgePause(false)});
 yeRenderBadge();
}
// ===== Mappa dei mercati · 24h: mappa termica sotto il badge =====
// Nessuna nuova chiamata: usa gli stessi dati (quotes) del pannello Mercati e
// si aggiorna con loro. Mai valori inventati: senza dato la casella mostra "—".
function yeHeatChange(a){
 const item=q(a);if(!item)return null;
 const v=item.yeBaseline24h>0?(item.current_price/item.yeBaseline24h-1)*100:Number(item.price_change_percentage_24h);
 return Number.isFinite(v)?v:null;
}
function yeHeatClock(){
 const dot=$('yeHeatDot'),t=$('yeHeatTime');if(!dot||!t)return;
 const store=window.YELivePrices||window.YEPrices,s=store?store.state():null;
 dot.className=s&&s.live?'is-live':'is-stale';
 t.textContent=s&&s.newest?yeDate(s.newest,{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
}
const yeHeatPct=v=>(v>0?'+':'')+v.toFixed(2).replace('.',',')+'%';
const yeHeatCard=(label,r)=>'<div class="ye-heat-card">'+label+'<b class="'+(r.v>=0?'positive':'negative')+'">'+r.a.symbol+' '+yeHeatPct(r.v)+'</b></div>';
function yeRenderHeat(){
 const grid=$('yeHeatGrid');if(!grid)return;
 yeHeatClock();
 const bar=$('yeHeatBar'),cards=$('yeHeatCards');
 const rows=assets.map(a=>({a,v:yeHeatChange(a)}));
 const withData=rows.filter(r=>r.v!=null);
 if(!withData.length){
  grid.innerHTML='<p class="ye-heat-empty">Dati di mercato non disponibili</p>';
  if(bar)bar.innerHTML='';if(cards)cards.innerHTML='';
  return;
 }
 // Dalla variazione più alta alla più bassa; le monete senza dato in coda.
 const sorted=[...rows].sort((x,y)=>{if(x.v==null)return 1;if(y.v==null)return -1;return y.v-x.v});
 const focusId=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.yeHeatCell:null;
 grid.innerHTML=sorted.map((r,i)=>{
  const {a,v}=r;
  if(v==null)return `<button type="button" class="ye-heat-cell is-nodata" data-ye-heat-cell="${a.id}" aria-label="${esc(a.name)}: dato non disponibile"><b>${a.symbol}</b><span>—</span></button>`;
  const up=v>=0,intensity=Math.min(Math.abs(v)/6,1); // saturazione massima a ±6%
  const alpha=(0.14+intensity*0.62).toFixed(2);
  return `<button type="button" class="ye-heat-cell${i===0?' is-top':''}" data-ye-heat-cell="${a.id}" style="background:rgba(${up?'46,230,166':'229,72,77'},${alpha})" aria-label="${esc(a.name)}: ${yeHeatPct(v)} nelle ultime 24 ore"><b>${a.symbol}</b><span>${yeHeatPct(v)}</span></button>`;
 }).join('');
 if(focusId){const el=grid.querySelector('[data-ye-heat-cell="'+focusId+'"]');if(el)el.focus()}
 const ups=withData.filter(r=>r.v>0).length,downs=withData.filter(r=>r.v<0).length,tot=withData.length;
 if(bar)bar.innerHTML='<div class="ye-heat-meter" aria-hidden="true"><i style="width:'+(ups/tot*100).toFixed(1)+'%;background:#2ee6a6"></i><i style="width:'+(downs/tot*100).toFixed(1)+'%;background:#e5484d"></i></div><div class="ye-heat-counts"><span class="positive">▲ '+ups+' in rialzo</span><span class="negative">'+downs+' in ribasso ▼</span></div>';
 const sd=sorted.filter(r=>r.v!=null);
 if(cards)cards.innerHTML=yeHeatCard('Migliore 24h',sd[0])+yeHeatCard('Peggiore 24h',sd[sd.length-1]);
}
function yeHeatDetailShow(id){
 const el=$('yeHeatDetail');if(!el)return;
 const a=assets.find(x=>x.id===id);if(!a)return;
 const v=yeHeatChange(a);
 el.innerHTML=v==null?'<span>'+esc(a.name)+' · dato non disponibile</span><strong>&nbsp;</strong>'
  :'<span>'+esc(a.name)+' · '+price(a)+'</span><strong class="'+(v>=0?'positive':'negative')+'">'+yeHeatPct(v)+'</strong>';
}
// ===== Nastro quotazioni: tutte le monete del catalogo, in loop continuo =====
// Stessi dati condivisi del pannello Mercati (quotes): nessuna nuova richiesta.
// Prezzi e variazioni si aggiornano tramite [data-ye-price]/[data-ye-change]
// già gestiti da yeMarketRefreshUI: cambia solo il testo, il nastro non viene
// ricostruito e l'animazione CSS non riparte mai per un aggiornamento prezzi.
const yeTickHtml=a=>`<button type="button" class="pl-tick ye-tick" data-ye-row="${esc(a.id)}" ${a.available===false?'disabled':''} title="Mostra il grafico" aria-label="${a.available===false?'Prezzo non disponibile per '+esc(a.name):'Mostra il grafico '+esc(a.name)}">${coinIcon(a,20)}<b>${esc(a.symbol)}</b><span data-ye-price="${esc(a.id)}">${price(a)}</span><span data-ye-change="${esc(a.id)}">${change(a)}</span></button>`;
function yeTickerHtml(){
 const set='<div class="ye-ticker-set">'+assets.map(yeTickHtml).join('')+'</div>';
 // Sequenza duplicata per il loop: la copia è solo decorativa (aria-hidden).
 return '<div class="ye-ticker-track"><div class="ye-ticker-seq">'+set+'</div><div class="ye-ticker-seq" aria-hidden="true">'+set+'</div></div>';
}
function yeTickerInit(){
 const box=$('yeTicker');if(!box)return;
 const track=box.querySelector('.ye-ticker-track');if(!track)return;
 const [seq,dup]=track.querySelectorAll('.ye-ticker-seq');
 const baseSet=seq.querySelector('.ye-ticker-set');if(!baseSet||!dup)return;
 const base=baseSet.outerHTML;
 seq.innerHTML=base; // riparte dal set originale (es. dopo un ridimensionamento)
 // Se le voci non riempiono la larghezza, il set viene ripetuto finché la riempie.
 let guard=0;
 while(seq.scrollWidth<box.clientWidth&&guard<8){seq.insertAdjacentHTML('beforeend',base.replace('class="ye-ticker-set"','class="ye-ticker-set" aria-hidden="true"'));guard++}
 dup.innerHTML=seq.innerHTML;
 // Le copie servono solo al loop: mai annunciate né raggiungibili da tastiera.
 track.querySelectorAll('[aria-hidden] .ye-tick').forEach(b=>{b.tabIndex=-1});
 // Velocità costante e leggibile (~60 px/s): durata calcolata dalla larghezza reale.
 track.style.setProperty('--ye-ticker-dur',Math.max(10,seq.scrollWidth/60).toFixed(2)+'s');
 if(!box._yeTickerBound){
  box._yeTickerBound=true;
  // Pausa durante il tocco; hover e focus da tastiera sono gestiti in CSS.
  const paused=on=>box.querySelector('.ye-ticker-track')?.classList.toggle('is-paused',on);
  box.addEventListener('touchstart',()=>paused(true),{passive:true});
  box.addEventListener('touchend',()=>paused(false),{passive:true});
  box.addEventListener('touchcancel',()=>paused(false),{passive:true});
 }
}
// Al ridimensionamento ricalcola riempimento e durata (mai durante gli aggiornamenti prezzi).
let yeTickerResizeT=0;
window.addEventListener('resize',()=>{clearTimeout(yeTickerResizeT);yeTickerResizeT=setTimeout(()=>{if($('yeTicker'))yeTickerInit()},200)});
function dashboard(){
 const mainA=assets.find(a=>a.id===mainAsset)||assets[0]||{id:'',symbol:'—',name:'Mercati',glyph:'—'};
 const kpi=[['◈','Patrimonio complessivo',eur(total()),yeCurCode()==='EUR'?'Valore stimato EUR':'Valore stimato '+yeCurCode()],['▣','Saldo disponibile',eurAbs(balance('EUR')),'Conto EUR'],['◎','Portafogli attivi',wallets.length,'Asset del conto'],['▥','Mercati monitorati',yeMarketCount(),'Quotazioni disponibili']];
 const cards=kpi.map(([icon,label,value,note],i)=>`<section class="pl-kpi"><span class="pl-kpi-icon">${icon}</span><div><div class="pl-kpi-label">${label}</div><div class="pl-kpi-value"${i===3?' id="yeMarketCount"':''}>${value}</div><small>${note}</small></div></section>`).join('');
 return `<div class="pl-dashboard"><div class="pl-ticker"><span class="pl-ticker-label">PLATINUM <i>◆</i></span><div class="ye-ticker" id="yeTicker" role="marquee" aria-label="Quotazioni in tempo reale">${yeTickerHtml()}</div><span class="pl-live-indicator"><i></i> LIVE</span></div><div class="pl-intro"><div><span class="pl-eyebrow">YOUNGEXCHANGE / PLATINUM EXPERIENCE</span><h1>Panoramica<span class="pl-head-spark">✦</span></h1><p>Il tuo spazio finanziario, in una nuova dimensione.</p></div><span class="pl-intro-chip">✧ PLATINUM WORKSPACE</span></div><div class="pl-kpi-grid">${cards}</div><div class="pl-main-grid"><div class="ye-left-stack"><section class="pl-panel pl-chart-panel"><div class="pl-chart-heading"><div><span class="pl-eyebrow">ANALISI DEI MERCATI</span><h2 id="yeMainPairTitle">${coinIcon(mainA,24)} ${esc(mainA.name)} / EUR <small>${mainA.symbol}/EUR</small></h2><div class="pl-price-line"><span id="yeChartPriceMain" data-ye-price="${mainA.id}">${price(mainA)}</span><span data-ye-change="${mainA.id}">${change(mainA)}</span></div></div><span class="pl-live-indicator is-off" id="yeChartStatus"><i></i> MERCATO</span></div><div class="ye-tv-workspace"><div class="ye-tv-main" id="yeTvMain"></div><aside class="ye-chart-side ye-tv-side"><div class="ye-side-title">Panoramica <span id="yeSideLive">● LIVE</span></div><div id="yeChartSummaryMain" class="ye-summary-rows">Caricamento dati di mercato…</div><p class="ye-tv-note">Dati di mercato indicativi</p></aside></div></section>${yeToolsPanel()}</div><section class="pl-panel pl-markets-panel"><div class="pl-panel-title"><div><span class="pl-eyebrow">PANORAMICA ASSET</span><h2>Mercati <span class="pl-green">↗</span></h2></div><span class="ye-stale" data-ye-stale hidden>Dati non aggiornati</span><a href="#markets">Esplora tutti ↗</a></div>${yeMktControls()}<div class="pl-market-tabs" data-ye-mkt-tabs>${yeMktTabsHtml()}</div><div class="pl-market-list" id="yeMktPanelList">${yeMarketRows()}</div><div class="ye-badge" id="yeBadge" tabindex="0" hidden aria-roledescription="carosello" aria-label="Messaggi informativi YoungExchange"></div><div class="ye-heat" id="yeHeat"><div class="ye-heat-head"><span class="ye-heat-title">Mappa dei mercati · 24h</span><span class="ye-heat-clock"><i id="yeHeatDot" class="is-stale" aria-hidden="true"></i><span id="yeHeatTime">—</span></span></div><div class="ye-heat-grid" id="yeHeatGrid" role="group" aria-label="Mappa delle variazioni 24 ore"></div><div class="ye-heat-detail" id="yeHeatDetail" role="status" aria-live="polite"><span>Passa sopra una moneta</span><strong>&nbsp;</strong></div><div class="ye-heat-bar" id="yeHeatBar"></div><div class="ye-heat-cards" id="yeHeatCards"></div></div></section></div><div class="pl-bottom-grid"><section class="pl-panel pl-activity-panel"><div class="pl-panel-title"><div><span class="pl-eyebrow">WORKSPACE</span><h2>Attività recenti</h2></div><a href="#activity">Apri attività ↗</a></div><div class="pl-empty"><span>▤</span><div><strong>Le tue operazioni, in un unico posto</strong><p>Consulta lo storico delle richieste e dei movimenti nella sezione Attività.</p></div></div><a class="pl-inline-link" href="#activity">Visualizza attività →</a></section><section class="pl-panel pl-wallet-panel"><div class="pl-panel-title"><div><span class="pl-eyebrow">PORTAFOGLIO</span><h2>I tuoi saldi</h2></div><a href="#wallet">Apri wallet ↗</a></div><div class="pl-wallet-total" data-ye-total>${eur(total())}</div><div class="pl-wallet-list">${['EUR','USDT','BTC','ETH'].map(c=>`<div><span>${c==='EUR'?'€':c==='USDT'?'₮':c==='BTC'?'₿':'Ξ'} &nbsp; ${c}</span><strong>${c==='EUR'?eurAbs(balance(c)):fmt(balance(c),c==='BTC'||c==='ETH'?6:2)+' '+c}</strong></div>`).join('')}</div></section><section class="pl-panel pl-actions-panel"><div class="pl-panel-title"><div><span class="pl-eyebrow">OPERAZIONI</span><h2>Azioni rapide</h2></div><span class="pl-green">✦</span></div><div class="actions">${actions()}</div><div class="pl-security-line">♢ &nbsp; Le operazioni richiedono autorizzazioni e verifiche.</div></section></div></div>`;
}
function actions(){return [['↓','Deposita','deposit'],['↑','Preleva','withdraw'],['↔','Trasferisci','transfer'],['⇄','Converti','swap']].map(([i,n,a])=>`<button class="action" data-action="${a}"><strong>${i}</strong><span>${n}</span></button>`).join('')}
// ===== Area cliente: Mercati, Portafoglio, Attività, Sicurezza e pannello laterale =====
// Solo dati reali (saldi e richieste dal database, prezzi dal feed condiviso `quotes`):
// dove un dato manca si mostra "—". Nessuna nuova richiesta di prezzi per pagina.
const ycSvg=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
const YC_IC={deposit:'M12 4v14M6 12l6 6 6-6',withdraw:'M12 20V6M6 12l6-6 6 6',swap:'M7 7h11l-3-3M17 17H6l3 3',transfer:'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',other:'M12 7v5l3 2M12 21a9 9 0 110-18 9 9 0 010 18',lock:'M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z',key:'M8 19a4 4 0 110-8 4 4 0 010 8M11 12l9-9M16 7l3 3',mail:'M3 6h18v12H3zM3.5 7l8.5 6 8.5-6',phone:'M7 3h10v18H7zM11 18h2',clock:'M12 7v5l3 2M12 21a9 9 0 110-18 9 9 0 010 18'};
const ycDash=v=>{const s=v==null?'':String(v).trim();return s?esc(s):'—'};
// --- Pannello laterale (Assistenza, scheda moneta, dettaglio attività) ---
let ycDrawerClose=null,ycDrawerOpener=null,ycDrawerClear=0,ycPage='',ycHash='';
function ycNavMark(key){document.querySelectorAll('#nav a').forEach(a=>{const on=a.dataset.page===key;a.classList.toggle('active',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')})}
function ycDrawer(title,body,{foot='',wide=false,onClose=null,receipt=false}={}){
 let ov=$('ycOverlay'),dr=$('ycDrawer');
 if(!dr){
  ov=document.createElement('div');ov.id='ycOverlay';ov.className='yc-ov';
  dr=document.createElement('aside');dr.id='ycDrawer';dr.className='yc-dr';dr.setAttribute('role','dialog');dr.setAttribute('aria-modal','true');dr.setAttribute('aria-labelledby','ycDrawerTitle');
  document.body.append(ov,dr);ov.addEventListener('click',()=>ycCloseDrawer());
  document.addEventListener('keydown',e=>{
   if(!dr.classList.contains('on')||document.querySelector('.modal-overlay'))return;
   if(e.key==='Escape'){ycCloseDrawer();return}
   if(e.key==='Tab'){const f=[...dr.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')].filter(x=>x.offsetParent!==null);if(!f.length)return;const first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}else if(!dr.contains(document.activeElement)){e.preventDefault();first.focus()}}
  });
 }
 clearTimeout(ycDrawerClear);
 if(dr.classList.contains('on')){const f=ycDrawerClose;ycDrawerClose=null;if(f)f()}else ycDrawerOpener=document.activeElement;
 dr.classList.toggle('wide',wide);
 dr.classList.toggle('yc-receipt-drawer',receipt);
 dr.innerHTML=receipt?body:'<div class="yc-dh"><h2 id="ycDrawerTitle">'+title+'</h2><button type="button" class="yc-x" aria-label="Chiudi" data-yc-close>×</button></div><div class="yc-db" id="ycDrawerBody">'+body+'</div>'+(foot?'<div class="yc-df">'+foot+'</div>':'');
 dr.querySelector('[data-yc-close]').onclick=()=>ycCloseDrawer();
 ycDrawerClose=onClose;ov.classList.add('on');dr.classList.add('on');
 setTimeout(()=>{if(dr.classList.contains('on')&&!dr.contains(document.activeElement))dr.querySelector('[data-yc-close]')?.focus({preventScroll:true})},40);
 return dr;
}
function ycCloseDrawer(){
 const dr=$('ycDrawer');if(!dr||!dr.classList.contains('on'))return;
 dr.classList.remove('on');$('ycOverlay')?.classList.remove('on');
 const f=ycDrawerClose;ycDrawerClose=null;if(f)f();
 // Svuotato a fine animazione: nessun id duplicato resta nella pagina.
 ycDrawerClear=setTimeout(()=>{if(!dr.classList.contains('on'))dr.innerHTML=''},320);
 const o=ycDrawerOpener;ycDrawerOpener=null;if(o&&o.isConnected&&typeof o.focus==='function')o.focus({preventScroll:true});
}
// Prezzi live anche nel pannello (fuori da #pageContent): stessi dati condivisi.
setInterval(()=>{const dr=$('ycDrawer');if(!dr||!dr.classList.contains('on')||document.hidden)return;dr.querySelectorAll('[data-ye-price]').forEach(yeUpdatePriceEl);dr.querySelectorAll('[data-ye-change]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeChange);if(a)el.innerHTML=change(a)});dr.querySelectorAll('[data-ye-change7]').forEach(el=>{const a=assets.find(x=>x.id===el.dataset.yeChange7);if(a)el.innerHTML=change7(a)})},1000);
// --- Assistenza: FAQ da Impostazioni sito; contatti condivisi con le pagine legali. ---
let ycSupportTab='chat';
function ycOpenSupport(tab){if(tab)ycSupportTab=tab;ycRenderSupport();ycNavMark('support')}
function ycSupportContacts(){
 const c=window.YE_CONTACTS||{},lang=window.YEI18N?.language||'it';
 const copy=window.YE_SUPPORT_CONTENT?.[lang]||window.YE_SUPPORT_CONTENT?.en||window.YE_SUPPORT_CONTENT?.it||{};
 const mail=String(c.email||'').trim(),phone=String(c.phone||'').trim(),tel=phone.replace(/[\s().-]/g,'');
 const link=(value,href)=>href?'<a href="'+esc(href)+'">'+esc(value)+'</a>':ycDash(value);
 const localized=value=>[value?.[lang],value?.en,value?.it].find(v=>v!=null&&String(v).trim());
 return '<div class="yc-kv yc-support-contacts"><span>'+esc(copy.email||'Email')+'</span><div>'+link(mail,/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(mail)?'mailto:'+mail:'')+'</div><span>'+esc(copy.phone||'Telefono')+'</span><div>'+link(phone,/^\+?[0-9]+$/.test(tel)?'tel:'+tel:'')+'</div><span>'+esc(copy.hours||'Orari')+'</span><div>'+ycDash(localized(c.hours))+'</div><span>'+esc(copy.responseTime||'Tempi di risposta')+'</span><div>'+ycDash(localized(c.responseTime))+'</div></div>';
}
window.addEventListener('ye:languagechange',()=>{
 const dr=document.querySelector('#ycDrawer.on'),panel=dr?.querySelector('[data-yc-support-contacts]');
 if(panel)panel.innerHTML=ycSupportContacts();
 const lang=window.YEI18N?.language||'it',copy=window.YE_SUPPORT_CONTENT?.[lang]||window.YE_SUPPORT_CONTENT?.en||window.YE_SUPPORT_CONTENT?.it;
 if(dr&&copy){
  const title=dr.querySelector('#ycDrawerTitle');if(title)title.textContent=copy.supportTitle;
  const tablist=dr.querySelector('.yc-tabs');if(tablist)tablist.setAttribute('aria-label',copy.supportTabs);
  for(const [key,label] of [['chat',copy.tabChat],['faq',copy.tabFaq],['requests',copy.tabRequests],['contacts',copy.tabContacts]]){
   const tab=dr.querySelector('[data-yc-stab="'+key+'"]');if(tab)tab.textContent=label;
  }
 }
 if(dr?.querySelector('[data-ye-support-host]')&&window.YESupport)YESupport.refresh();
});
function ycRenderSupport(){
 const t=ycSupportTab,lang=window.YEI18N?.language||'it',copy=window.YE_SUPPORT_CONTENT?.[lang]||window.YE_SUPPORT_CONTENT?.en||window.YE_SUPPORT_CONTENT?.it;let body='';
 if(t==='chat'||t==='faq'||t==='requests')body='<div data-ye-support-host data-ye-i18n-manual></div>';
 else body='<div data-yc-support-contacts>'+ycSupportContacts()+'</div>';
 const tabs='<div class="yc-tabs" role="tablist" aria-label="'+esc(copy.supportTabs)+'">'+[['chat',copy.tabChat],['faq',copy.tabFaq],['requests',copy.tabRequests],['contacts',copy.tabContacts]].map(([k,l])=>'<button type="button" role="tab" aria-selected="'+(t===k)+'" class="'+(t===k?'on':'')+'" data-yc-stab="'+k+'">'+esc(l)+'</button>').join('')+'</div>';
 const dr=ycDrawer(copy.supportTitle,tabs+'<div role="tabpanel">'+body+'</div>',{onClose:()=>{if(window.YESupport)YESupport.unmount();ycNavMark(ycPage)}});
 if(t==='chat'||t==='faq'||t==='requests'){
  if(window.YESupport&&window.YE_SUPPORT_CONTENT)YESupport.mount(dr.querySelector('[data-ye-support-host]'),t,{
   language:()=>window.YEI18N?.language||'it',contacts:()=>window.YE_CONTACTS,prices:yeServerState,chatConfigured:()=>!!cfg.crispWebsiteId,
   openChat:(topic,message)=>{if(!cfg.crispWebsiteId){yeOpenSupport(topic,message);return}ycCloseDrawer();yeOpenSupport(topic,message)},
   openRequests:()=>{ycSupportTab='requests';ycRenderSupport();dr.querySelector('#yesRequestMessage')?.focus()},
   go:target=>{if(target==='contacts'){ycCloseDrawer();ycOpenSupport('contacts');return}ycCloseDrawer();if(['deposit','withdraw','swap','transfer'].includes(target))action(target);else if(['security','kyc','activity','markets','wallet'].includes(target)){if(location.hash==='#'+target)route();else location.hash=target}}
  });
  else dr.querySelector('[data-ye-support-host]').textContent='Assistenza non disponibile: ricarica la pagina.';
 }
 dr.querySelectorAll('[data-yc-stab]').forEach(b=>b.onclick=()=>{ycSupportTab=b.dataset.ycStab;ycRenderSupport();dr.querySelector('[data-yc-stab="'+ycSupportTab+'"]')?.focus()});
 dr.querySelectorAll('[data-yc-topic]').forEach(b=>b.onclick=()=>{const topic=b.dataset.ycTopic;ycCloseDrawer();yeOpenSupport(topic)});
}
// --- Mercati ---
let ycMktView='list';
const yeHeatMarkup=()=>'<div class="ye-heat" id="yeHeat"><div class="ye-heat-head"><span class="ye-heat-title">Mappa dei mercati · 24h</span><span class="ye-heat-clock"><i id="yeHeatDot" class="is-stale" aria-hidden="true"></i><span id="yeHeatTime">—</span></span></div><div class="ye-heat-grid" id="yeHeatGrid" role="group" aria-label="Mappa delle variazioni 24 ore"></div><div class="ye-heat-detail" id="yeHeatDetail" role="status" aria-live="polite"><span>Passa sopra una moneta o toccala per aprire la scheda</span><strong>&nbsp;</strong></div><div class="ye-heat-bar" id="yeHeatBar"></div><div class="ye-heat-cards" id="yeHeatCards"></div></div>';
function ycMktBody(){
 if(ycMktView==='map')return yeHeatMarkup();
 if(ycMktView==='tools')return yeToolsPanel();
 return '<div class="yc-row yc-mkt-bar">'+yeMktControls()+'<div class="pl-market-tabs" data-ye-mkt-tabs>'+yeMktTabsHtml()+'</div><span class="ye-stale" data-ye-stale hidden>Dati non aggiornati</span></div><div class="yc-tw"><table class="yc-t"><thead><tr><th aria-label="Preferito"></th><th>Moneta</th><th class="num">Prezzo</th><th class="num">24h</th><th class="num yc-c7">7 giorni</th><th>Andamento 7g</th></tr></thead><tbody id="yeMktTableBody">'+yeMarketTableRows()+'</tbody></table></div><p class="yc-mut" style="margin:12px 0 0">Tocca una moneta per aprire la scheda con il grafico dei prezzi in tempo reale.</p>';
}
function markets(){
 return '<div class="yc-page" id="ycMarkets"><section class="yc-card"><div class="yc-tabs" role="tablist" aria-label="Viste dei mercati">'+[['list','Elenco'],['map','Mappa dei mercati'],['tools','Convertitore']].map(([k,l])=>'<button type="button" role="tab" aria-selected="'+(ycMktView===k)+'" class="'+(ycMktView===k?'on':'')+'" data-yc-mview="'+k+'">'+l+'</button>').join('')+'</div><div id="ycMktBody" role="tabpanel">'+ycMktBody()+'</div></section></div>';
}
function ycMktAfter(){if(ycMktView==='map')yeRenderHeat();if(ycMktView==='tools'){yeToolsRecalc();yeTrendLoad()}}
function ycBindMarkets(){
 const root=$('ycMarkets');if(!root)return;
 root.querySelectorAll('[data-yc-mview]').forEach(b=>b.onclick=()=>{
  if(ycMktView===b.dataset.ycMview)return;ycMktView=b.dataset.ycMview;
  root.querySelectorAll('[data-yc-mview]').forEach(x=>{const on=x===b;x.classList.toggle('on',on);x.setAttribute('aria-selected',String(on))});
  $('ycMktBody').innerHTML=ycMktBody();ycMktAfter();
 });
}
function ycOpenCoin(id){
 const a=assets.find(x=>x.id===id);if(!a||a.available===false)return;const item=q(a),chart=!!window.YEChart;
 const body='<div class="yc-row" style="align-items:baseline;margin-bottom:10px"><span class="yc-coin-price" data-ye-price="'+a.id+'">'+price(a)+'</span><span data-ye-change="'+a.id+'">'+change(a)+'</span><span class="yc-mut">24 ore</span></div>'
  +(chart?'<div class="yc-coin-chart" style="--ye-asset-accent:'+(a.accent||a.color||'#00de8d')+'"><div class="ye-tv-main" id="ycCoinChart"></div></div><div class="yc-card yc-coin-sum"><div class="yc-row" style="margin-bottom:8px"><b>Prezzi registrati</b><span class="yc-sp"></span><span class="yc-mut" id="yeSideLive">● LIVE</span></div><div id="yeChartSummaryMain" class="ye-summary-rows">Caricamento dati di mercato…</div></div>':'<p class="yc-mut">Grafico non disponibile.</p>')
  +'<h3 class="yc-h2 yc-sub">Dati di mercato</h3><div class="yc-kv"><span>Variazione 7 giorni</span><div data-ye-change7="'+a.id+'">'+change7(a)+'</div><span>Capitalizzazione</span><div>'+(item?.market_cap!=null?eur(item.market_cap):'—')+'</div><span>Volume 24 ore</span><div>'+(item?.total_volume!=null?eur(item.total_volume):'—')+'</div><span>Il tuo saldo</span><div>'+(wallet(a.symbol)?esc(fmt(balance(a.symbol),a.decimals??8)+' '+a.symbol):'—')+'</div></div><p class="yc-mut" style="margin:14px 0 0">Dati di mercato indicativi: da questo grafico non viene eseguito alcun ordine.</p>';
 const foot='<div class="yc-row"><button type="button" class="yc-btn sm" data-yc-coin-op="swap">Converti</button><button type="button" class="yc-btn sm" data-yc-coin-op="deposit">Deposita</button></div>';
 const dr=ycDrawer(coinIcon(a,24)+'<span>'+esc(a.name)+' <span class="yc-mut">'+a.symbol+'/EUR</span></span>',body,{foot,wide:true,onClose:()=>{if(window.YEChart&&$('ycCoinChart'))YEChart.destroy()}});
 dr.querySelectorAll('[data-yc-coin-op]').forEach(b=>b.onclick=()=>{const t=b.dataset.ycCoinOp;ycCloseDrawer();ycOp(t,t==='deposit'?a.symbol:'')});
 if(chart)YEChart.show('ycCoinChart',a);
}
// --- Portafoglio ---
// Stesso modale attuale; la valuta della riga viene preselezionata se il modale la prevede.
function ycOp(type,cur){
 openOperation(type,cur);
 const sel=[...document.querySelectorAll('.modal-overlay select[name="currency"]')].pop();
 if(sel&&cur&&sel.value!==cur&&[...sel.options].some(o=>o.value===cur)){sel.value=cur;sel.dispatchEvent(new Event('change'))}
}
// --- Attività ---
let ycActFilter='all',ycActRows=[];
const YC_ACT_FILTERS=[['all','Tutte'],['deposit','Depositi'],['withdraw','Prelievi'],['swap','Conversioni'],['transfer','Trasferimenti']];
const ycKind=t=>{t=String(t||'').toLowerCase();return ['deposit','internal_deposit'].includes(t)?'deposit':['withdraw','withdrawal'].includes(t)?'withdraw':['swap','buy','sell'].includes(t)?'swap':t==='transfer'?'transfer':'other'};
const ycTypeLabel=t=>adminOperationLabels[t]||({withdraw:'Prelievo'})[t]||String(t||'Operazione');
function ycStatus(s){
 const k=String(s||'').toLowerCase();
 if(['completed','posted','executed','done','succeeded','success'].includes(k))return ['Completato','ok'];
 if(k==='registered')return ['Registrato sul conto','ok'];
 if(k==='approved')return ['Approvato','ok'];
 if(['pending','processing','in_review','review','requested','submitted','open','waiting'].includes(k))return ['In attesa','wr'];
 if(['rejected','refused','denied','declined'].includes(k))return ['Rifiutato','er'];
 if(['cancelled','canceled'].includes(k))return ['Annullato','mu'];
 if(k==='failed')return ['Non riuscito','er'];
 return [s?String(s):'—','mu'];
}
const ycReason=r=>{const v=r&&(r.rejection_reason??r.reject_reason??r.review_reason??r.decision_reason??r.reason??r.motivo);return v==null?'':String(v).trim()};
const ycAmount=r=>{const n=Number(r.amount);if(!Number.isFinite(n))return '—';const k=ycKind(r.type);return (k==='deposit'?'+':k==='withdraw'?'−':'')+fmt(Math.abs(n),r.currency==='EUR'?2:8)+(r.currency?' '+r.currency:'')};
const ycDate=v=>{const d=new Date(v);return v&&!isNaN(d)?yeDate(d,{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—'};
async function activity(){
 const uid=session.user.id;
 const [ops,reqs,entries,internal]=await Promise.all([
  sb.from('operation_requests').select('*').eq('user_id',uid).order('created_at',{ascending:false}).limit(40),
  sb.rpc('ye_my_client_requests'),
  sb.from('ledger_entries').select('id,operation_type,amount,created_at').eq('user_id',uid).order('created_at',{ascending:false}).limit(40),
  sb.rpc('ye_my_internal_deposits')]);
 if(ops.error)toast('Impossibile caricare le richieste: '+ops.error.message);
 if(reqs.error)console.warn('Richieste cliente non disponibili:',reqs.error.message);
 if(internal.error)console.warn('Depositi interni non disponibili:',internal.error.message);
 if(location.hash.slice(1).split('?')[0]!=='activity'||!$('ycActivity'))return;
 ycActRows=[
  ...(ops.data||[]).map(r=>({src:'Richiesta operativa',type:r.operation_type,currency:r.currency,amount:r.amount,status:r.status,at:r.created_at,ref:r.id,reason:ycReason(r),dest:r.destination_address||r.destination||'',tx_hash:r.tx_hash})),
  ...(reqs.data||[]).map(r=>({src:'Richiesta del cliente',type:r.kind||r.operation_type,currency:r.currency,amount:r.amount,status:r.status,at:r.created_at,ref:r.reference||r.id,reason:ycReason(r),dest:r.destination||'',target:r.target||'',tx_hash:r.tx_hash})),
  ...(internal.data||[]).map(r=>({src:'Deposito registrato',type:'internal_deposit',currency:r.currency,amount:r.amount,status:'registered',at:r.created_at,ref:r.reference||'',reason:'',tx_hash:r.tx_hash}))
 ].sort((x,y)=>new Date(y.at)-new Date(x.at));
 ycRenderActivity();
 const led=$('ycLedger');
 if(led)led.innerHTML=entries.data?.length?'<ul class="yc-list">'+entries.data.map(r=>'<li><div class="yc-grow"><b>'+esc(ycTypeLabel(r.operation_type))+'</b><div class="yc-mut">'+esc(ycDate(r.created_at))+'</div></div><b>'+esc(fmt(r.amount,8))+'</b></li>').join('')+'</ul>':'<p class="yc-empty">—</p>';
}
const ycActFiltered=()=>ycActRows.filter(r=>ycActFilter==='all'||ycKind(r.type)===ycActFilter);
function ycRenderActivity(){
 const host=$('ycActList');if(!host)return;
 const rows=ycActFiltered();
 document.querySelectorAll('[data-yc-afilter]').forEach(b=>{const on=b.dataset.ycAfilter===ycActFilter;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on))});
 const ex=$('ycActExport');if(ex)ex.disabled=!rows.length;
 host.innerHTML=rows.length?'<ul class="yc-list">'+rows.map((r,i)=>{const [label,cls]=ycStatus(r.status),k=ycKind(r.type);return '<li class="yc-cl" tabindex="0" role="button" data-yc-act="'+i+'" aria-label="Dettaglio '+esc(ycTypeLabel(r.type))+' '+esc(ycDate(r.at))+'"><div class="yc-ic">'+ycSvg(YC_IC[k]||YC_IC.other)+'</div><div class="yc-grow"><b>'+esc(ycTypeLabel(r.type))+'</b><div class="yc-mut">'+esc(r.src)+' · '+esc(ycDate(r.at))+'</div>'+(r.reason?'<div class="yc-mut">Motivo: '+esc(r.reason)+'</div>':'')+'</div><div style="text-align:right;flex:none"><b>'+esc(ycAmount(r))+'</b><br><span class="yc-b '+cls+'">'+esc(label)+'</span></div></li>'}).join('')+'</ul>':'<p class="yc-empty">'+(ycActRows.length?'Nessuna operazione per questo filtro.':'Nessuna operazione da mostrare. Le attività del conto appariranno qui quando disponibili.')+'</p>';
 const open=li=>{const r=rows[+li.dataset.ycAct];if(r)ycActDetail(r)};
 host.querySelectorAll('[data-yc-act]').forEach(li=>{li.onclick=()=>open(li);li.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(li)}}});
}
function ycActDetail(r){
 const [label,cls]=ycStatus(r.status);
 const title=ycTypeLabel(r.type),hash=r.tx_hash==null?'':String(r.tx_hash).trim();
 const icon=cls==='ok'?'M5 13l4 4L19 7':cls==='wr'?'M12 6v6l4 2':cls==='er'?'M6 6l12 12M18 6L6 18':'M12 7v5m0 4h.01';
 const kv=[['Tipo',esc(title)],...(r.reason?[['Motivo',esc(r.reason)]]:[]),['Data',esc(ycDate(r.at))],['Origine',esc(r.src)],...(r.dest?[['Destinazione',esc(r.dest),true]]:[]),...(r.target?[['Asset desiderato',esc(r.target)]]:[]),['Riferimento',r.ref?esc(r.ref):'—',true],...(hash?[['Hash transazione',esc(hash),true]]:[])];
 const body='<button type="button" class="yc-receipt-close" aria-label="Chiudi" data-yc-close>×</button><div class="yc-receipt-top"><div class="yc-receipt-icon '+cls+'">'+ycSvg(icon)+'</div><h2 id="ycDrawerTitle">'+esc(title)+'</h2><div class="yc-receipt-amount" data-ye-i18n-manual>'+esc(ycAmount(r))+'</div><span class="yc-receipt-pill '+cls+'">'+esc(label)+'</span></div><div class="yc-receipt-body">'+kv.map(([k,v,mono])=>'<div class="yc-receipt-row"><span>'+k+'</span><span class="yc-receipt-value'+(mono?' mono':'')+'"'+(mono?' data-ye-i18n-manual':'')+'>'+v+'</span></div>').join('')+'</div><div class="yc-receipt-perf" aria-hidden="true"></div><div class="yc-receipt-footer">'+(r.status==='approved'?'<p class="yc-receipt-note">L’approvazione non equivale all’esecuzione di un trasferimento esterno.</p>':'')+'<p class="yc-receipt-note">Documento interno generato da YoungExchange.<br>Non costituisce certificazione fiscale o bancaria.</p><div class="yc-receipt-actions"><button type="button" data-yc-copy'+(r.ref?'':' disabled')+'>Copia riferimento</button><button type="button" class="primary" data-yc-done>Chiudi</button></div></div>';
 const dr=ycDrawer(esc(title),body,{receipt:true});
 dr.querySelector('[data-yc-done]').onclick=()=>ycCloseDrawer();
 dr.querySelector('[data-yc-copy]').onclick=async()=>{try{await navigator.clipboard.writeText(String(r.ref));toast('Copiato ✓')}catch(e){toast('Copia non riuscita: copia il dato manualmente.')}};
}
function ycConfirm({title,text,ok='Conferma'}){
 return new Promise(resolve=>{
  const overlay=document.createElement('div');overlay.className='modal-overlay';
  overlay.innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-labelledby="ycConfirmTitle"><button class="modal-close" type="button" aria-label="Chiudi">×</button><h3 id="ycConfirmTitle">'+esc(title)+'</h3><p>'+text+'</p><div class="btn-row mt" style="justify-content:flex-end"><button type="button" class="secondary-btn" data-v="0">Annulla</button><button type="button" class="primary" data-v="1">'+esc(ok)+'</button></div></div>';
  const opener=document.activeElement;
  const done=v=>{document.removeEventListener('keydown',key,true);overlay.remove();if(opener&&opener.isConnected)opener.focus({preventScroll:true});resolve(v)};
  const key=e=>{if(e.key==='Escape'){e.stopPropagation();done(false)}};
  document.addEventListener('keydown',key,true);
  overlay.addEventListener('click',e=>{if(e.target===overlay)done(false)});
  overlay.querySelector('.modal-close').onclick=()=>done(false);
  overlay.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>done(b.dataset.v==='1'));
  document.body.append(overlay);overlay.querySelector('[data-v="1"]').focus();
 });
}
async function ycExportActivity(){
 const rows=ycActFiltered();if(!rows.length)return;
 const f=YC_ACT_FILTERS.find(x=>x[0]===ycActFilter)[1];
 if(!await ycConfirm({title:'Esporta le attività',ok:'Scarica CSV',text:'Verrà scaricato un file CSV con '+rows.length+' operazion'+(rows.length===1?'e':'i')+' (filtro: '+esc(f)+'). Il file contiene dati del tuo conto: conservalo in un luogo sicuro.'}))return;
 const cell=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
 const lines=[['Data','Tipo','Importo','Valuta','Stato','Motivo','Origine','Riferimento'].map(cell).join(';'),...rows.map(r=>[ycDate(r.at),ycTypeLabel(r.type),r.amount,r.currency||'',ycStatus(r.status)[0],r.reason,r.src,r.ref].map(cell).join(';'))];
 const url=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='youngexchange-attivita-'+new Date().toISOString().slice(0,10)+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 toast('File CSV scaricato.');
}
function activityPage(){
 return '<div class="yc-page" id="ycActivity"><section class="yc-card"><div class="yc-row" style="margin-bottom:12px"><div class="yc-chips" role="group" aria-label="Filtra le attività">'+YC_ACT_FILTERS.map(([k,l])=>'<button type="button" data-yc-afilter="'+k+'" aria-pressed="'+(ycActFilter===k)+'" class="'+(ycActFilter===k?'on':'')+'">'+l+'</button>').join('')+'</div><span class="yc-sp"></span><button type="button" class="yc-btn sm" id="ycActExport" disabled>Esporta</button></div><div id="ycActList"><p class="yc-mut">Caricamento delle operazioni…</p></div></section><section class="yc-card"><h2>Registro movimenti</h2><div id="ycLedger"><p class="yc-mut">Caricamento…</p></div></section></div>';
}
function ycBindActivity(){
 if(!$('ycActivity'))return;
 document.querySelectorAll('[data-yc-afilter]').forEach(b=>b.onclick=()=>{ycActFilter=b.dataset.ycAfilter;ycRenderActivity()});
 $('ycActExport').onclick=()=>ycExportActivity();
}
// --- Sicurezza e impostazioni: ye-sicurezza.js (window.YESec) ---
function security(){return window.YESec?YESec.html():'<p class="yc-empty">—</p>'}
function yeOpenSupport(topic='',message=''){const id=cfg.crispWebsiteId;if(!id){toast('Chat non configurata: verifica il Website ID del servizio di assistenza.');return;}if(!window.$crisp){window.$crisp=[];window.CRISP_WEBSITE_ID=id;const script=document.createElement('script');script.src='https://client.crisp.chat/l.js';script.async=true;script.onerror=()=>toast('Servizio chat non raggiungibile. Riprova più tardi.');document.head.appendChild(script);}if(topic)window.$crisp.push(['set','session:data',[["argomento",topic]]]);if(message)window.$crisp.push(['set','message:text',[message]]);window.$crisp.push(['do','chat:open']);}

// Amministrazione: menu laterale fisso + area di lavoro. Le autorizzazioni restano nelle RPC del database.
const adminNavItems=[
 ['overview','Panoramica','M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z'],
 ['users','Utenti e conti','M16 20v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 18.5V20M10 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7M20 20v-1.5a3.5 3.5 0 00-2.5-3.3M15.5 4.2a3.5 3.5 0 010 6.6'],
 ['deposits','Depositi','M12 4v14M6 12l6 6 6-6'],
 ['withdrawals','Prelievi','M12 20V6M6 12l6-6 6 6'],
 ['transactions','Transazioni','M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4'],
 ['balances','Saldi','M12 3l9 9-9 9-9-9z'],
 ['crypto','Crypto e cambi','M7 7h11l-3-3M17 17H6l3 3'],
 ['iban','IBAN Clienti','M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18'],
 ['kyc','Verifiche KYC','M4 5h16v14H4zM9 10a2 2 0 100-4 2 2 0 000 4M6 15c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14 9h4M14 13h3'],
 ['history','Storico e controlli','M5 4h14v16H5zM9 9h6M9 13h6M9 17h4'],
 ['settings','Impostazioni sito','M12 15a3 3 0 100-6 3 3 0 000 6M19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 00-2-1.2L14 3h-4l-.6 2.7a7 7 0 00-2 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 000 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 002 1.2L10 21h4l.6-2.7a7 7 0 002-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2']
];
const adminSectionLabel=id=>(adminNavItems.find(n=>n[0]===id)||[])[1]||'Amministrazione';
function adminPage(){
 const email=session?.user?.email||'';
 return '<div class="yeadm" id="yeAdmin"><aside class="yeadm-side"><div class="yeadm-lab" id="yeAdmNavLabel">Amministrazione</div><nav class="yeadm-nav" aria-labelledby="yeAdmNavLabel">'+
  adminNavItems.map(([id,label,icon])=>'<button type="button" data-admin-section="'+id+'" class="'+(activeAdminSection===id?'active':'')+'"'+(activeAdminSection===id?' aria-current="page"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icon+'"/></svg><span class="yeadm-nav-label">'+esc(label)+'</span>'+(id==='deposits'||id==='withdrawals'?'<span class="yeadm-bd" data-admin-badge="'+id+'" hidden></span>':'')+'</button>').join('')+
  '</nav><div class="yeadm-me"><span class="yeadm-av" aria-hidden="true">'+esc((email[0]||'A').toUpperCase())+'</span><div><span>Amministratore</span><small>'+esc(email||'Platinum Control Center')+'</small></div></div></aside>'+
  '<div class="yeadm-main"><div class="yeadm-top"><div><div class="yeadm-crumb">YoungExchange / Amministrazione</div><h1 id="yeAdmTitle" tabindex="-1">'+esc(adminSectionLabel(activeAdminSection))+'</h1></div><button type="button" class="yeadm-bell" id="yeAdmBell" data-admin-section="deposits" aria-label="Richieste di deposito">🔔<span class="cnt" hidden></span></button><span class="yeadm-live" id="yeAdmLive"><i aria-hidden="true"></i><span>Aggiornamento live</span></span></div>'+
  '<div id="adminWorkspace" class="yeadm-ws ye-plat-workspace"><section class="card yeadm-loading" aria-busy="true"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento dati amministrativi…</section></div></div></div>';
}
// PLATINUM: helper amministrativi centralizzati. Ogni RPC applica le autorizzazioni nel database.
const adminDate=value=>{if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':yeDate(date,{dateStyle:'short',timeStyle:'short'})};
const adminOperationLabels={deposit:'Deposito',withdrawal:'Prelievo',transfer:'Trasferimento',swap:'Conversione',buy:'Acquisto',sell:'Vendita',internal_deposit:'Accredito interno',manual_credit:'Rettifica positiva',manual_debit:'Rettifica negativa'};
const adminStatusLabels={pending:'In attesa',approved:'Approvata',rejected:'Rifiutata',completed:'Completata',posted:'Contabilizzata',ready:'Inviata',failed:'Non riuscita',cancelled:'Annullata'};
const adminErr=error=>{console.error('[YoungExchange Platinum] Errore amministrazione:',error);const message=window.YEI18N?window.YEI18N.error(error):error?.message||String(error);toast('Amministrazione: '+message)};
async function adminRpc(name,args={}){
 if(!sb||!session||!isAdmin)throw Error('Sessione amministratore non autorizzata.');
 const {data,error}=await sb.rpc(name,args);
 if(error)throw Error(name+': '+error.message);
 if(data==null)return [];
 return Array.isArray(data)?data:[data];
}
const adminSections=['overview','users','deposits','withdrawals','transactions','balances','crypto','iban','kyc','history','settings'];
let activeAdminSection='overview';
let yeIbanTab='iban'; // scheda attiva nella sezione "IBAN clienti": 'iban' | 'crypto'
function adminTable(rows,columns){return '<div class="table-wrap"><table><thead><tr>'+columns.map(c=>'<th>'+esc(c[0])+'</th>').join('')+'</tr></thead><tbody>'+(rows.length?rows.map(r=>'<tr>'+columns.map(c=>'<td>'+c[1](r)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+columns.length+'">Nessun dato disponibile.</td></tr>')+'</tbody></table></div>'}
function yeAdmPriceTable(){
 const codes=[...new Set(assets.map(a=>a.symbol.toUpperCase()))].filter(c=>c!=='EUR').sort();
 const rows=codes.map(c=>{const a=assets.find(x=>x.symbol.toUpperCase()===c);return {name:a?a.name:c,symbol:a?a.symbol:c,price:window.YEPrices?YEPrices.rate(c):null,at:window.YEPrices?YEPrices.at(c):null,change:a?q(a)?.price_change_percentage_24h:null}});
 return adminTable(rows,[['Asset',a=>adminCell(a.name)+' ('+adminCell(a.symbol)+')'],['Prezzo EUR',a=>a.price==null?'—':eurPriceAbs(a.price)],['Aggiornato',a=>adminCell(adminDate(a.at))],['Variazione 24h',a=>a.change==null?'—':fmt(a.change)+'%']]);
}
function adminTools(rows,kind){
 const id='adm-'+kind;
 return '<div class="mt yeadm-toolbar"><label for="'+id+'-search" class="yeadm-sr">Cerca in '+esc(kind)+'</label><input id="'+id+'-search" type="search" data-admin-search="'+esc(kind)+'" placeholder="Cerca per utente, valuta, stato o identificativo" autocomplete="off"><button type="button" class="secondary-btn" data-admin-export="'+esc(kind)+'">Esporta CSV</button></div>';
}
function adminFilter(rows,query){const q=String(query||'').trim().toLocaleLowerCase();return q?rows.filter(row=>Object.values(row).some(v=>String(v??'').toLocaleLowerCase().includes(q))):rows}
function adminExport(rows,kind){
 const keys=[...new Set(rows.flatMap(row=>Object.keys(row)))];
 const cell=v=>'"'+String(v??'').replace(/"/g,'""').replace(/^[=+@-]/,'\t$&')+'"';
 const csv='\ufeff'+keys.map(cell).join(',')+'\r\n'+rows.map(row=>keys.map(k=>cell(row[k])).join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='youngexchange-'+kind+'-'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function adminBindTools(workspace,rows,kind,columns){
 const input=workspace.querySelector('[data-admin-search="'+kind+'"]');
 const target=workspace.querySelector('[data-admin-results="'+kind+'"]');
 const exportButton=workspace.querySelector('[data-admin-export="'+kind+'"]');
 if(input&&target)input.oninput=()=>target.innerHTML=adminTable(adminFilter(rows,input.value),columns);
 if(exportButton)exportButton.onclick=()=>adminExport(adminFilter(rows,input?.value),kind);
}
const adminCell=v=>esc(v??'—');
const adminStatusTag=status=>'<span class="tag yeadm-st yeadm-st-'+esc(String(status||'').replace(/[^a-z_]/gi,''))+'">'+adminCell(adminStatusLabels[status]||status)+'</span>';
const adminAmount=r=>fmt(r.amount,r.currency==='EUR'?2:8)+' '+esc(r.currency||'');
const adminOperationColumns=[['Data',r=>adminCell(adminDate(r.operation_date||r.created_at))],['Utente',r=>adminCell(r.email||r.user_id)],['Tipo',r=>adminCell(adminOperationLabels[r.operation_type]||r.operation_type)],['Importo',adminAmount],['Stato',r=>adminStatusTag(r.status)]];
// Richieste clienti: elenco protetto e revisione lato database; nessun movimento esterno automatico.
let yeQueueBusy=false,yeQueueLast=0;
async function yeRefreshQueue(section){
 if(!isAdmin||!session||yeQueueBusy)return;
 const host=$('yeClientQueue');if(!host||!host.isConnected)return;
 yeQueueBusy=true;
 try{
  const {data,error}=await sb.rpc('ye_admin_client_requests');if(error)throw error;
  const relevant=(data||[]).filter(r=>section==='deposits'?r.kind==='deposit':section==='withdrawals'?r.kind==='withdraw':section==='crypto'?['swap','buy','sell'].includes(r.kind):true);
  const pending=relevant.filter(r=>r.status==='pending').length;
  host.innerHTML='<div class="section-head"><h3>Richieste clienti · '+pending+' in attesa</h3><button type="button" class="secondary-btn" id="yeQueueReload">Aggiorna</button></div><p class="small">Aggiornamento automatico ogni 15 secondi. I prezzi sono indicativi, non eseguibili: approvare significa autorizzare la richiesta, non trasferire fondi né effettuare uno swap.</p>'+
   adminTable(relevant,[['Data',r=>adminCell(adminDate(r.created_at))],['Cliente',r=>adminCell(r.email||r.user_id)],['Tipo',r=>adminCell(({deposit:'Deposito',withdraw:'Prelievo',swap:'Conversione',buy:'Acquisto',sell:'Vendita'})[r.kind]||r.kind)],['Importo',r=>adminCell(fmt(r.amount,r.currency==='EUR'?2:8)+' '+r.currency)],['Destinazione',r=>adminCell(r.target||r.destination||'—')],['Stato',r=>adminStatusTag(r.status)],['Quotazione EUR',r=>yeQuoteCell(r)],['Decisione',r=>r.status==='pending'?'<button type="button" class="secondary-btn" data-ye-decision="approved" data-ye-id="'+esc(r.id)+'">Approva</button> <button type="button" class="secondary-btn" data-ye-decision="rejected" data-ye-id="'+esc(r.id)+'">Rifiuta</button>':'—']]);
  host.querySelector('#yeQueueReload').onclick=()=>yeRefreshQueue(section);
  host.querySelectorAll('[data-ye-decision]').forEach(b=>b.onclick=async()=>{
   const r=relevant.find(x=>x.id===b.dataset.yeId);if(!r)return;
   b.disabled=true;
   try{if(await yeReviewClientRequest(r,b.dataset.yeDecision)){yeAdmRefreshCounts(true);setTimeout(()=>yeRefreshQueue(section),100)}}finally{b.disabled=false}
  });
  yeAdmRefreshCounts();
 }catch(e){host.innerHTML='<p class="small">Coda richieste non disponibile: '+esc(e.message)+'. Installa prima il file SQL YE_RICHIESTE_ADMIN.sql.</p>'}finally{yeQueueBusy=false}
}
async function yeReviewClientRequest(r,decision){
 if(!confirm((decision==='approved'?'Autorizzare':'Rifiutare')+' la richiesta '+r.kind+' di '+r.amount+' '+r.currency+'? Nessun pagamento o cambio sarà eseguito automaticamente.'))return false;
 try{const {error}=await sb.rpc('ye_admin_review_client_request',{p_request_id:r.id,p_decision:decision});if(error)throw error;toast('Decisione registrata. Nessuna esecuzione esterna.');return true}catch(e){toast('Revisione non riuscita: '+e.message);return false}
}
function yeQuoteCell(r){
 if(!['swap','buy','sell'].includes(r.kind))return '—';
 const source=r.currency==='EUR'?1:q(assets.find(a=>a.symbol===r.currency)||{})?.current_price;
 const target=r.target==='EUR'?1:q(assets.find(a=>a.symbol===r.target)||{})?.current_price;
 if(!source||!target||!lastFetch||Date.now()-lastFetch>120000)return '<span class="small">Quotazione non disponibile o scaduta</span>';
 const rate=source/target;
 return '<span class="small">1 '+esc(r.currency)+' ≈ '+fmt(rate,8)+' '+esc(r.target)+'<br>Stima: '+fmt(Number(r.amount)*rate,8)+' '+esc(r.target)+'<br>CoinGecko · '+esc(yeDate(lastFetch,{hour:'2-digit',minute:'2-digit',second:'2-digit'}))+' · indicativa</span>';
}
async function yeAttachQueue(section){
 if(!['deposits','withdrawals','crypto','transactions'].includes(section))return;
 const w=$('adminWorkspace');if(!w||activeAdminSection!==section)return;
 const box=document.createElement('section');box.className='card mt';box.id='yeClientQueue';box.innerHTML='<h3>Caricamento richieste clienti…</h3>';w.append(box);
 await yeRefreshQueue(section);
}
setInterval(()=>{if(isAdmin&&session&&$('yeClientQueue')?.isConnected)yeRefreshQueue(activeAdminSection)},15000);
// Panoramica e contatori: dati reali dalle RPC amministrative; se una fonte non risponde il valore resta "—".
const yeAdmPendingSources={deposits:['admin_list_all_operations','ye_admin_client_requests','ye_admin_list_entries'],withdrawals:['admin_list_all_operations','ye_admin_client_requests']};
const yeAdmTodaySources=['admin_list_all_operations','ye_admin_client_requests','ye_admin_list_entries','ye_admin_list_transfers'];
let yeAdmCounts={deposits:null,withdrawals:null},yeAdmCountsBusy=null,yeAdmCountsAt=0;
async function yeAdmLoadRequests(){
 if(!window.YEAdminOperationRequests)throw Error('Modulo richieste amministrative non disponibile.');
 if(!sb||!session||!isAdmin)throw Error('Sessione amministratore non autorizzata.');
 const result=await window.YEAdminOperationRequests.load((name,args,range)=>sb.rpc(name,args).range(range.from,range.to));
 const failed=new Set(result.errors.map(e=>e.rpc));
 const available=list=>list.every(rpc=>!failed.has(rpc));
 const pendingOf=type=>available(yeAdmPendingSources[type])?result.rows.filter(r=>r.status==='pending'&&r.operation_type===(type==='deposits'?'deposit':'withdrawal')).length:null;
 yeAdmCounts={deposits:pendingOf('deposits'),withdrawals:pendingOf('withdrawals')};yeAdmCountsAt=Date.now();
 yeAdmApplyBadges();
 return {...result,available};
}
function yeAdmApplyBadges(){
 document.querySelectorAll('[data-admin-badge]').forEach(b=>{const n=yeAdmCounts[b.dataset.adminBadge];const show=Number.isInteger(n)&&n>0;b.hidden=!show;b.textContent=show?(n>99?'99+':String(n)):'';const host=b.closest('button');if(host)host.setAttribute('aria-label',adminSectionLabel(b.dataset.adminBadge)+(show?' · '+n+(n===1?' richiesta in attesa':' richieste in attesa'):''))});
 const live=$('yeAdmLive');if(live&&yeAdmCountsAt)live.lastElementChild.textContent='Aggiornato alle '+yeDate(yeAdmCountsAt,{hour:'2-digit',minute:'2-digit'});
}
function yeAdmRefreshCounts(force){
 if(!isAdmin||!session||!$('yeAdmin')?.isConnected)return Promise.resolve();
 if(yeAdmCountsBusy)return yeAdmCountsBusy;
 if(!force&&Date.now()-yeAdmCountsAt<5000)return Promise.resolve();
 yeAdmCountsBusy=yeAdmLoadRequests().catch(e=>{console.warn('[YoungExchange] Contatori amministrazione non disponibili:',e);yeAdmCounts={deposits:null,withdrawals:null};yeAdmApplyBadges()}).finally(()=>{yeAdmCountsBusy=null});
 return yeAdmCountsBusy;
}
setInterval(()=>{if(document.visibilityState==='visible')yeAdmRefreshCounts()},20000);
const yeAdmInitials=s=>{const parts=String(s||'').replace(/@.*/,'').split(/[\s._-]+/).filter(Boolean);return esc(((parts[0]||'?')[0]+((parts[1]||'')[0]||'')).toUpperCase())};
function yeAdmWho(name,email,id){const main=name||email||id||'—';const sub=name&&email&&name.toLocaleLowerCase()!==String(email).toLocaleLowerCase()?email:(main===id?'':id||'');return '<div class="yeadm-u"><span class="yeadm-av" aria-hidden="true">'+yeAdmInitials(name||email)+'</span><div><span>'+esc(main)+'</span>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</div></div>'}
const yeAdmTypeSection=r=>r.operation_type==='deposit'?'deposits':r.operation_type==='withdrawal'?'withdrawals':['swap','buy','sell'].includes(r.operation_type)?'crypto':'transactions';
function yeAdmPendingActions(r,i){return yeAdmCanReview(r)?yeAdmReviewButtons(r,i):'<button type="button" class="secondary-btn" data-admin-section="'+yeAdmTypeSection(r)+'">Apri '+esc(adminSectionLabel(yeAdmTypeSection(r)))+'</button>'}
async function yeAdmOverview(workspace,isCurrent){
 const [reqResult,usersResult]=await Promise.allSettled([yeAdmLoadRequests(),adminRpc('admin_list_users')]);
 if(!isCurrent())return;
 const req=reqResult.status==='fulfilled'?reqResult.value:null,users=usersResult.status==='fulfilled'?usersResult.value:null;
 const usersById=new Map((users||[]).map(u=>[u.user_id,u]));
 const dash='—',now=new Date(),startToday=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime(),weekAgo=Date.now()-7*864e5;
 const pendingAvailable=req&&req.available(yeAdmPendingSources.deposits);
 const pendingRows=req?req.rows.filter(r=>r.status==='pending'):[];
 const kpi=(label,value,note,warn)=>'<section class="card yeadm-kpi'+(warn&&value!==dash&&value>0?' warn':'')+'"><small>'+label+'</small><b>'+value+'</b><span>'+note+'</span></section>';
 const newUsers=users?users.filter(u=>{const t=Date.parse(u.registered_at||u.created_at);return Number.isFinite(t)&&t>=weekAgo}).length:dash;
 const today=req&&req.available(yeAdmTodaySources)?req.rows.filter(r=>{const t=Date.parse(r.operation_date);return Number.isFinite(t)&&t>=startToday}).length:dash;
 const failures=[...(req?req.errors.map(e=>e.rpc+': '+e.message):[reqResult.reason?.message||String(reqResult.reason)]),...(users?[]:['admin_list_users: '+(usersResult.reason?.message||String(usersResult.reason))])];
 const amount=r=>esc(fmt(r.amount,r.currency==='EUR'?2:8)+' '+(r.currency||''));
 const who=r=>{const u=usersById.get(r.user_id);return yeAdmWho(u?.display_name,u?.email||r.email,r.user_id)};
 const pendingTable=!req?'<p class="yeadm-empty">Richieste non disponibili.</p>':!pendingRows.length?'<p class="yeadm-empty">Nessuna richiesta in attesa.</p>':
  '<div class="yeadm-pending">'+adminTable(pendingRows.slice(0,10),[['Cliente',who],['Tipo',r=>adminCell(adminOperationLabels[r.operation_type]||r.operation_type)],['Importo',amount],['Data',r=>adminCell(adminDate(r.operation_date))],['Stato',r=>adminStatusTag(r.status)],['Azioni',r=>yeAdmPendingActions(r,pendingRows.indexOf(r))]])+'</div>'+(pendingRows.length>10?'<p class="small">Altre '+(pendingRows.length-10)+' richieste nelle sezioni Depositi, Prelievi e Crypto e cambi.</p>':'');
 const recent=req?req.rows.slice(0,8):[];
 const recentList=!req?'<p class="yeadm-empty">Attività non disponibile.</p>':!recent.length?'<p class="yeadm-empty">Nessuna attività registrata.</p>':'<ul class="yeadm-tl">'+recent.map(r=>'<li><time datetime="'+esc(r.operation_date||'')+'">'+esc(adminDate(r.operation_date))+'</time><span>'+esc(adminOperationLabels[r.operation_type]||r.operation_type)+' di '+amount(r)+' · '+esc(r.client)+' · '+esc(adminStatusLabels[r.status]||r.status||'—')+'</span></li>').join('')+'</ul>';
 workspace.innerHTML=(failures.length?'<div class="yeadm-alert" role="alert"><strong>Alcuni dati non sono disponibili.</strong> I valori mancanti sono indicati con "—".<br><span class="small">'+failures.map(esc).join('<br>')+'</span> <button type="button" class="secondary-btn" data-admin-retry="overview">Riprova</button></div>':'')+
  '<div class="yeadm-kpis">'+kpi('Richieste in attesa',pendingAvailable?pendingRows.length:dash,'da gestire',true)+kpi('Nuovi utenti (7 giorni)',newUsers,'account creati')+kpi('Operazioni di oggi',today,'richieste e movimenti')+kpi('Utenti registrati',users?users.length:dash,'totale')+'</div>'+
  '<div class="yeadm-cols"><section class="card"><h3>Richieste da gestire</h3>'+pendingTable+'</section><section class="card"><h3>Attività recente</h3>'+recentList+'</section></div>';
 yeAdmBindReview(workspace,pendingRows,()=>adminSelectSection('overview'));
}
// Utenti e conti, scheda cliente, richieste con motivo e storico. Solo funzioni e tabelle esistenti, più le note interne.
const YEADM_PAGE=20,YEADM_HIST_PAGE=50;
const yeAdmStatusInfo={active:['Attivo','ok'],unverified:['Non verificato','wr'],suspended:['Sospeso','er']};
const yeAdmStatusBadge=s=>{const i=yeAdmStatusInfo[s];return i?'<span class="tag yeadm-b-'+i[1]+'">'+i[0]+'</span>':'<span class="tag">—</span>'};
const yeAdmMissingTable=e=>{const c=e?.code||'';return c==='42P01'||c==='PGRST205'||/does not exist|schema cache/i.test(e?.message||'')};
const yeAdmAmount=r=>fmt(r.amount,r.currency==='EUR'?2:8)+' '+(r.currency||'');
const yeAdmDay=v=>{const t=Date.parse(v);return Number.isFinite(t)?yeDate(t,{dateStyle:'short'}):'—'};
const yeAdmLabel=u=>u?(u.name||u.email||u.id):'';
const yeAdmCanReview=r=>r.status==='pending'&&(r.source==='ye_client_requests'||(r.source==='operation_requests'&&r.operation_type==='withdrawal'));
const yeAdmCanFinalize=r=>r.status==='approved'&&r.source==='operation_requests'&&r.operation_type==='withdrawal';
const yeAdmSourceLabel={operation_requests:'Richiesta operativa',ye_client_requests:'Richiesta del cliente',ye_admin_entries:'Registrata dall\'amministrazione',ye_admin_transfers:'Trasferimento interno'};
let yeAdmDirCache=null,yeAdmAccountsCache=null,yeAdmUserTab='overview';
let yeAdmUsersUi={q:'',status:'',sort:'registered',dir:'desc',page:0};
async function yeAdmQuery(builder,label){const {data,error}=await builder;if(error)throw Object.assign(Error(label+': '+error.message),{code:error.code,missing:yeAdmMissingTable(error)});return data||[]}
// Stato e nome dall'elenco protetto della Edge Function esistente (azione "list"); se non risponde i campi restano "—".
async function yeAdmAuthAccounts(){
 if(yeAdmAccountsCache&&Date.now()-yeAdmAccountsCache.at<120000)return yeAdmAccountsCache.map;
 const {data:auth,error:sessionError}=await sb.auth.getSession();
 if(sessionError||!auth?.session?.access_token)throw Error('sessione amministrativa scaduta');
 const {data,error}=await sb.functions.invoke('admin-invite-user',{body:{action:'list',page:1},headers:{Authorization:'Bearer '+auth.session.access_token}});
 if(error||!data?.ok||!Array.isArray(data.users))throw Error(data?.error||error?.message||'elenco account non disponibile');
 const map=new Map(data.users.filter(u=>u&&u.user_id).map(u=>[u.user_id,u]));
 yeAdmAccountsCache={at:Date.now(),map};return map;
}
async function yeAdmProfiles(ids){
 const map=new Map();
 for(let i=0;i<ids.length;i+=100)(await yeAdmQuery(sb.from('profiles').select('id,display_name,created_at').in('id',ids.slice(i,i+100)),'profiles')).forEach(p=>map.set(p.id,p));
 return map;
}
async function yeAdmActiveSet(table){return new Set((await yeAdmQuery(sb.from(table).select('client_id').eq('active',true),table)).map(r=>r.client_id))}
function yeAdmAccountStatus(u,acc){
 const src=acc||u;
 if(src.account_disabled===true||(src.banned_until&&Date.parse(src.banned_until)>Date.now()))return 'suspended';
 if(acc&&acc.email_status_known===false)return null;
 if(src.email_confirmed_at!==undefined)return src.email_confirmed_at?'active':'unverified';
 return null;
}
function yeAdmDirectory(force){
 if(!force&&yeAdmDirCache&&Date.now()-yeAdmDirCache.at<60000)return yeAdmDirCache.promise;
 const promise=(async()=>{
  const raw=await adminRpc('admin_list_users');
  const ids=[...new Set(raw.map(u=>u.user_id).filter(Boolean))];
  const [pr,ib,cw,ac]=await Promise.allSettled([yeAdmProfiles(ids),yeAdmActiveSet('client_ibans'),yeAdmActiveSet('client_crypto_wallets'),yeAdmAuthAccounts()]);
  const val=r=>r.status==='fulfilled'?r.value:null;
  const profiles=val(pr),ibans=val(ib),wallets=val(cw),accounts=val(ac);
  const notices=[];
  if(!ibans)notices.push('IBAN assegnati non disponibili ('+(ib.reason?.message||ib.reason)+').');
  if(!wallets)notices.push('Wallet assegnati non disponibili ('+(cw.reason?.message||cw.reason)+').');
  if(!accounts)console.warn('[YoungExchange] Stato account non disponibile:',ac.reason);
  if(!profiles)console.warn('[YoungExchange] Profili non disponibili:',pr.reason);
  const users=raw.filter(u=>u&&u.user_id).map(u=>{
   const p=profiles?.get(u.user_id),a=accounts?.get(u.user_id);
   const name=[u.display_name,u.full_name,u.name,p?.display_name,a?.display_name].map(v=>String(v||'').trim()).find(Boolean)||'';
   return {id:u.user_id,email:String(u.email||a?.email||''),name,registered:u.registered_at||u.created_at||p?.created_at||a?.created_at||null,lastLogin:u.last_sign_in_at||u.last_login_at||a?.last_sign_in_at||null,status:yeAdmAccountStatus(u,a),iban:ibans?ibans.has(u.user_id):null,wallet:wallets?wallets.has(u.user_id):null};
  });
  return {users,byId:new Map(users.map(u=>[u.id,u])),notices,statusKnown:!!accounts||users.some(u=>u.status)};
 })();
 yeAdmDirCache={at:Date.now(),promise};
 promise.catch(()=>{if(yeAdmDirCache?.promise===promise)yeAdmDirCache=null});
 return promise;
}
// Saldo EUR per cliente dalla funzione esistente admin_list_wallets (total_balance del wallet EUR).
async function yeAdmLoadBalances(ids){
 const out=new Map();let next=0;
 const worker=async()=>{while(next<ids.length){const id=ids[next++];try{const w=(await adminRpc('admin_list_wallets',{p_user_id:id})).find(x=>x.currency==='EUR');const n=w?Number(w.total_balance):NaN;out.set(id,Number.isFinite(n)?n:null)}catch(e){out.set(id,null)}}};
 await Promise.all(Array.from({length:Math.min(6,ids.length)},worker));
 return out;
}
function yeAdmPager(total,page,size,label){
 const pages=Math.max(1,Math.ceil(total/size));
 return '<div class="yeadm-pg"><span>'+total+' '+(total===1?label[0]:label[1])+'</span><span class="yeadm-pg-nav"><button type="button" class="secondary-btn" data-pg="-1" aria-label="Pagina precedente"'+(page>0?'':' disabled')+'>‹</button><span aria-live="polite">Pagina '+(page+1)+' di '+pages+'</span><button type="button" class="secondary-btn" data-pg="1" aria-label="Pagina successiva"'+(page<pages-1?'':' disabled')+'>›</button></span></div>';
}
// Livello fisso sopra l'intestazione del sito per finestre e pannelli; rimosso a ogni cambio di sezione o pagina.
function yeAdmLayer(kind){
 const app=$('appScreen');if(!app||!$('adminWorkspace'))return null;
 yeAdmClearLayers();
 const layer=document.createElement('div');layer.className='yeadm yeadm-layer '+kind;app.append(layer);return layer;
}
function yeAdmClearLayers(){document.querySelectorAll('#appScreen>.yeadm-layer').forEach(n=>n.remove())}
window.addEventListener('hashchange',yeAdmClearLayers);
// Finestra di dialogo modale (conferme, azioni sul cliente, approvazione/rifiuto).
function yeAdmDialog({title,html,ok='Conferma',danger=false,onOk,opener,wide=false}){
 const wrap=yeAdmLayer('yeadm-dialog-wrap');if(!wrap)return null;
 const tid='yeAdmDlg'+Date.now();
 wrap.innerHTML='<div class="yeadm-overlay" data-yeadm-close></div><form class="yeadm-modal'+(wide?' wide':'')+'" role="dialog" aria-modal="true" aria-labelledby="'+tid+'"><h3 id="'+tid+'">'+esc(title)+'</h3>'+html+'<div class="yeadm-actions yeadm-actions-end"><button type="button" class="secondary-btn" data-yeadm-close>Annulla</button><button type="submit" class="'+(danger?'secondary-btn yeadm-no':'primary')+'">'+esc(ok)+'</button></div></form>';
 const form=wrap.querySelector('form'),back=opener||document.activeElement;
 const close=()=>{wrap.remove();document.removeEventListener('keydown',onKey);if(back&&back.isConnected)back.focus()};
 const onKey=e=>{if(!wrap.isConnected){document.removeEventListener('keydown',onKey);return}if(e.key==='Escape'){e.preventDefault();close();return}if(e.key==='Tab'){const f=[...form.querySelectorAll('input:not([type=hidden]),select,textarea,button:not([disabled])')];const first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}};
 document.addEventListener('keydown',onKey);
 wrap.querySelectorAll('[data-yeadm-close]').forEach(el=>el.onclick=close);
 form.onsubmit=async e=>{e.preventDefault();const btn=form.querySelector('[type=submit]');btn.disabled=true;let res;try{res=await onOk(form)}finally{btn.disabled=false}if(res!==false&&wrap.isConnected)close()};
 (form.querySelector('input:not([type=hidden]),select,textarea')||form.querySelector('[type=submit]')).focus();
 return {close,form};
}
function yeAdmConfirmExport(rows,kind,what,opener){
 yeAdmDialog({opener,title:'Esporta CSV',ok:'Scarica',html:'<p class="small">Verrà scaricato un file CSV con '+rows.length+' '+esc(what)+'. Il file contiene dati personali: conservalo in modo sicuro.</p>',onOk:()=>{adminExport(rows,kind);toast('File CSV scaricato.')}});
}
// Assegnazione IBAN e wallet: stessa validazione, conferma e scrittura della sezione IBAN Clienti.
async function yeAdmAssignIban(clientId,clientLabel,f){
 if(!clientId){toast('Seleziona un cliente.');return false}
 const iban=normalizzaIban(f.iban);
 if(!ibanValido(iban)){toast('IBAN non valido: controlla formato e cifre di controllo (per l\'Italia 27 caratteri).');return false}
 const intestatario=String(f.intestatario||'').trim();
 if(!intestatario){toast('Indica l\'intestatario del conto.');return false}
 if(!confirm('Confermi l\'assegnazione IBAN?\n\nCliente: '+clientLabel+'\nID cliente: '+clientId+'\nIBAN: '+ibanGruppi(iban)+'\nIntestatario: '+intestatario+'\n\nL\'eventuale IBAN attivo precedente verrà disattivato.'))return false;
 try{
  const off=await sb.from('client_ibans').update({active:false}).eq('client_id',clientId).eq('active',true);
  if(off.error)throw off.error;
  const ins=await sb.from('client_ibans').insert({client_id:clientId,iban,intestatario,banca:String(f.banca||'').trim()||null,causale:String(f.causale||'').trim()||null});
  if(ins.error)throw ins.error;
  toast('IBAN salvato: il cliente lo vede subito nel pulsante Deposita.');yeAdmDirCache=null;return true;
 }catch(err){adminErr(err);return false}
}
// Errori del database sul salvataggio wallet → messaggio tradotto; known=false solo per errori non riconosciuti.
function yeAdmWalletErrorMessage(err,network){
 const t=(k,v)=>window.YEI18N?YEI18N.t(k,v):k;
 const raw=[err?.message,err?.details,err?.hint].filter(Boolean).join(' '),code=String(err?.code||''),status=Number(err?.status)||0;
 if(/già assegnato a un altro cliente/i.test(raw))return {known:true,text:t('adminWalletAddressTaken')};
 if(/ccw_formato_indirizzo|client_crypto_wallets_address_format/i.test(raw)){
  const hint=network==='TRC20'?t('adminWalletHintTRC20'):network==='BTC'?t('adminWalletHintBTC'):['ETH','ERC20','BEP20'].includes(network)?t('adminWalletHintEVM',{network}):[t('adminWalletHintTRC20'),t('adminWalletHintEVM',{network:'ERC20/BEP20/ETH'}),t('adminWalletHintBTC')].join('; ');
  return {known:true,text:t('adminWalletAddressInvalid',{hint})};
 }
 if(/ccw_asset_rete|client_crypto_wallets_asset_network/i.test(raw))return {known:true,text:t('adminWalletNetworkInvalid')};
 if(code==='42501'||status===401||status===403||/permission denied|row-level security|permesso negato|non autorizzat|amministratore non riconosciut|not (an )?admin/i.test(raw))return {known:true,text:t('adminPermissionDenied')};
 return {known:false,text:t('genericDatabaseError')};
}
async function yeAdmAssignWallet(clientId,clientLabel,f,form){
 if(!clientId){toast('Seleziona un cliente.');return false}
 const asset=f.asset,network=f.network;
 if(!network){toast('Seleziona la rete per '+asset+' (ERC20, TRC20 o BEP20): è obbligatoria.');return false}
 const address=String(f.address||'').trim();
 if(!cryptoAddressValido(network,address)){toast('Indirizzo non valido per la rete '+network+': '+cryptoAddressHint(network)+'.');return false}
 if(!confirm('Confermi l\'assegnazione del wallet?\n\nCliente: '+clientLabel+'\nValuta: '+asset+'\nRete: '+network+'\nIndirizzo: '+address+'\n\nControlla la rete: un indirizzo sulla rete sbagliata comporta la perdita dei fondi.\n\nL\'eventuale wallet attivo precedente per questa valuta e rete verrà disattivato.'))return false;
 try{
  const ins=await sb.from('client_crypto_wallets').insert({client_id:clientId,asset,network,address,memo:String(f.memo||'').trim()||null,note:String(f.note||'').trim()||null});
  if(ins.error)throw ins.error;
  toast('Wallet salvato: il cliente lo vede subito nel pulsante Deposita.');yeAdmDirCache=null;return true;
 }catch(err){
  const m=yeAdmWalletErrorMessage(err,network);
  if(!m.known)console.error('[YoungExchange Platinum] Assegna wallet: errore non riconosciuto:',err?.message||String(err),err);
  const box=form?.querySelector('[data-yeadm-wallet-err]');
  if(box){box.textContent=m.text;box.hidden=false}
  toast(m.text);return false;
 }
}
// Finestre "Assegna IBAN" e "Assegna wallet": usate dalla scheda cliente e dalle richieste di deposito.
function yeAdmIbanDialog({clientId,label,email,opener,onDone}){
 return yeAdmDialog({opener,title:'Assegna IBAN · '+label,ok:'Salva IBAN',html:'<p class="small">L\'eventuale IBAN attivo precedente verrà disattivato. Ogni salvataggio è tracciato nel registro IBAN.</p><label for="yeAdmIb">IBAN</label><input id="yeAdmIb" name="iban" required maxlength="42" placeholder="IT60X0542811101000000123456" autocomplete="off"><label for="yeAdmIh">Intestatario</label><input id="yeAdmIh" name="intestatario" required maxlength="140" autocomplete="off"><label for="yeAdmIk">Banca</label><input id="yeAdmIk" name="banca" maxlength="140" placeholder="Facoltativa" autocomplete="off"><label for="yeAdmIc">Causale / riferimento</label><input id="yeAdmIc" name="causale" maxlength="140" placeholder="Facoltativa" autocomplete="off">',
  onOk:async form=>{const v=n=>form.elements[n].value;if(await yeAdmAssignIban(clientId,email||label,{iban:v('iban'),intestatario:v('intestatario'),banca:v('banca'),causale:v('causale')})){if(onDone)await onDone();return}return false}});
}
function yeAdmWalletDialog({clientId,label,email,opener,onDone,asset}){
 const d=yeAdmDialog({opener,title:'Assegna wallet · '+label,ok:'Salva wallet',html:'<p class="small">Un nuovo indirizzo per la stessa valuta e rete disattiva il precedente; nessun wallet viene cancellato.</p><label for="yeAdmWa">Valuta</label><select id="yeAdmWa" name="asset">'+yeCryptoWalletOptions()+'</select><label for="yeAdmWn">Rete</label><select id="yeAdmWn" name="network"></select><label for="yeAdmWi">Indirizzo</label><input id="yeAdmWi" name="address" required maxlength="100" autocomplete="off"><label for="yeAdmWm">Memo / tag (facoltativo)</label><input id="yeAdmWm" name="memo" maxlength="100" autocomplete="off"><label for="yeAdmWo">Note</label><input id="yeAdmWo" name="note" maxlength="200" placeholder="Note interne (facoltative)" autocomplete="off"><div class="yeadm-alert" role="alert" data-yeadm-wallet-err data-ye-i18n-manual hidden></div>',
  onOk:async form=>{const v=n=>form.elements[n].value;const box=form.querySelector('[data-yeadm-wallet-err]');if(box){box.hidden=true;box.textContent=''}if(await yeAdmAssignWallet(clientId,email||label,{asset:v('asset'),network:v('network'),address:v('address'),memo:v('memo'),note:v('note')},form)){if(onDone)await onDone();return}return false}});
 if(d){if(asset&&CRYPTO_NETWORKS[asset])d.form.elements.asset.value=asset;yeAdmBindNetwork(d.form)}
 return d;
}
function yeAdmBindNetwork(form){
 const assetSel=form.querySelector('[name=asset]'),netSel=form.querySelector('[name=network]');
 const sync=()=>{const nets=CRYPTO_NETWORKS[assetSel.value]||[];netSel.innerHTML=(nets.length>1?'<option value="">— Seleziona rete —</option>':'')+nets.map(n=>'<option>'+n+'</option>').join('');netSel.disabled=nets.length===1};
 assetSel.onchange=sync;sync();
}
// Note interne (tabella ye_admin_client_notes, solo amministratori).
const yeAdmNoteCols='id,client_id,body,kind,ref_source,ref_id,decision,created_by,created_at';
const yeAdmNotes=clientId=>yeAdmQuery(sb.from('ye_admin_client_notes').select(yeAdmNoteCols).eq('client_id',clientId).order('created_at',{ascending:false}).limit(200),'ye_admin_client_notes');
const yeAdmAllNotes=()=>yeAdmQuery(sb.from('ye_admin_client_notes').select(yeAdmNoteCols).order('created_at',{ascending:false}).limit(1000),'ye_admin_client_notes');
async function yeAdmInsertNote(row){const {error}=await sb.from('ye_admin_client_notes').insert(row);if(error)throw Object.assign(Error('ye_admin_client_notes: '+error.message),{missing:yeAdmMissingTable(error)})}
const yeAdmNotesMissingMsg='Le note interne non sono ancora attive: va eseguito, una sola volta, lo script <strong>supabase/ye_admin_client_notes.sql</strong> nel SQL Editor di Supabase.';
// Approvazione e rifiuto con motivo: stesse funzioni del database usate finora; il motivo è salvato nelle note interne.
function yeAdmReviewButtons(r,i){return yeAdmCanReview(r)?'<span class="yeadm-btns"><button type="button" class="secondary-btn yeadm-ok" data-yeadm-review="approved" data-i="'+i+'">Approva</button><button type="button" class="secondary-btn yeadm-no" data-yeadm-review="rejected" data-i="'+i+'">Rifiuta</button></span>':yeAdmCanFinalize(r)?'<span class="yeadm-btns"><button type="button" class="secondary-btn yeadm-ok" data-yeadm-finalize data-i="'+i+'">Completa</button></span>':''}
function yeAdmBindReview(container,rows,after){container.querySelectorAll('[data-yeadm-review]').forEach(b=>b.onclick=()=>{const r=rows[+b.dataset.i];if(r)yeAdmReviewDialog(r,b.dataset.yeadmReview,after,b)});container.querySelectorAll('[data-yeadm-finalize]').forEach(b=>b.onclick=()=>{const r=rows[+b.dataset.i];if(r)yeAdmFinalizeDialog(r,after,b)})}
// Completa: funzione esistente admin_finalize_withdrawal, solo per i prelievi già approvati.
function yeAdmFinalizeDialog(r,after,opener){
 yeAdmDialog({opener,title:'Completa prelievo',ok:'Completa',
  html:'<p class="yeadm-dl-sum"><strong>'+esc(r.who?.name?r.who.name+(r.who.email?' · '+r.who.email:''):(r.client||r.user_id||'—'))+'</strong><br>'+esc(yeAdmAmount(r))+' · '+esc(adminDate(r.operation_date))+'</p><p class="small">Il prelievo approvato viene segnato come completato.</p>',
  onOk:async()=>{try{await adminRpc('admin_finalize_withdrawal',{p_request_id:r.sourceId})}catch(e){toast('Completamento non riuscito: '+(e.message||e));return false}toast('Prelievo completato.');yeAdmRefreshCounts(true);if(after)await after()}});
}
function yeAdmReviewDialog(r,decision,after,opener){
 const ok=decision==='approved',type=(adminOperationLabels[r.operation_type]||r.operation_type||'richiesta').toLowerCase();
 yeAdmDialog({opener,title:(ok?'Approva ':'Rifiuta ')+type,ok:ok?'Approva':'Rifiuta',danger:!ok,
  html:'<p class="yeadm-dl-sum"><strong>'+esc(r.who?.name?r.who.name+(r.who.email?' · '+r.who.email:''):(r.client||r.user_id||'—'))+'</strong><br>'+esc(yeAdmAmount(r))+' · '+esc(adminDate(r.operation_date))+' · '+esc(yeAdmSourceLabel[r.source]||'')+'</p><p class="small">'+(ok?'Approvare significa autorizzare la richiesta: nessun pagamento, invio o cambio viene eseguito automaticamente.':'La richiesta verrà rifiutata.'+(r.source==='operation_requests'&&r.operation_type==='withdrawal'?' L\'importo riservato torna disponibile al cliente.':''))+'</p><label for="yeAdmReason">Motivo '+(ok?'(facoltativo)':'(obbligatorio)')+'</label><textarea id="yeAdmReason" name="reason" maxlength="500"'+(ok?'':' required')+' placeholder="'+(ok?'Annotazione sulla decisione':'Spiega perché la richiesta viene rifiutata')+'"></textarea><p class="small">Il motivo viene salvato nelle note interne del cliente e nello storico.</p>',
  onOk:async form=>{
   const reason=form.elements.reason.value.trim();
   if(!ok&&!reason){toast('Inserisci il motivo del rifiuto.');form.elements.reason.focus();return false}
   try{
    if(r.source==='ye_client_requests'){const {error}=await sb.rpc('ye_admin_review_client_request',{p_request_id:r.sourceId,p_decision:decision});if(error)throw error}
    else if(r.source==='operation_requests'&&r.operation_type==='withdrawal'){if(ok)await adminRpc('review_youngexchange_withdrawal',{p_request_id:r.sourceId,p_decision:'approve'});else await adminRpc('ye_admin_reject_withdrawal',{p_request_id:r.sourceId,p_note:reason})}
    else throw Error('nessuna azione disponibile per questa richiesta');
   }catch(e){toast('Revisione non riuscita: '+(e.message||e));return false}
   let note='';
   if(reason&&r.user_id){try{await yeAdmInsertNote({client_id:r.user_id,body:reason,kind:'review',ref_source:r.source,ref_id:String(r.sourceId),decision})}catch(e){console.warn('[YoungExchange] Motivo non salvato:',e);note=e.missing?' Motivo NON salvato: eseguire supabase/ye_admin_client_notes.sql.':' Motivo NON salvato: '+e.message}}
   toast((ok?'Richiesta approvata.':'Richiesta rifiutata.')+' Nessuna esecuzione esterna.'+note);
   yeAdmRefreshCounts(true);if(after)await after();
  }});
}
// Elenco richieste per Depositi e Prelievi.
async function yeAdmRequestsCard(host,section){
 const type=section==='deposits'?'deposit':'withdrawal';
 const [reqR,dirR,notesR]=await Promise.allSettled([yeAdmLoadRequests(),yeAdmDirectory(),yeAdmAllNotes()]);
 if(!host.isConnected)return;
 if(reqR.status!=='fulfilled'){host.innerHTML='<section class="card"><div class="yeadm-alert" role="alert"><strong>Richieste non disponibili.</strong><br><span class="small">'+esc(reqR.reason?.message||reqR.reason)+'</span></div></section>';return}
 const req=reqR.value,dir=dirR.status==='fulfilled'?dirR.value:null;
 const reasons=new Map();(notesR.status==='fulfilled'?notesR.value:[]).filter(n=>n.kind==='review'&&n.ref_id).forEach(n=>{const k=n.ref_source+':'+n.ref_id;if(!reasons.has(k))reasons.set(k,n)});
 const rows=req.rows.filter(r=>r.operation_type===type).map(r=>({...r,who:dir?.byId.get(r.user_id)||null}));
 const ui={q:'',status:'',page:0};
 const pending=rows.filter(r=>r.status==='pending').length;
 const statuses=[...new Set(rows.map(r=>r.status).filter(Boolean))];
 host.innerHTML='<section class="card"><div class="yeadm-card-head"><h3>'+(type==='deposit'?'Richieste di deposito':'Richieste di prelievo')+'</h3><span class="tag'+(pending?' yeadm-b-wr':'')+'">'+pending+' in attesa</span></div>'+
  (req.errors.length?'<div class="yeadm-alert" role="alert"><strong>Alcune fonti non sono disponibili.</strong><br><span class="small">'+req.errors.map(e=>esc(e.rpc+': '+e.message)).join('<br>')+'</span></div>':'')+
  '<div class="yeadm-toolbar-row"><label class="yeadm-sr" for="yeAdmRq">Cerca richieste</label><input id="yeAdmRq" type="search" placeholder="Cerca per cliente, email o importo" autocomplete="off"><label class="yeadm-sr" for="yeAdmRs">Filtra per stato</label><select id="yeAdmRs" class="yeadm-fit"><option value="">Tutti gli stati</option>'+statuses.map(s=>'<option value="'+esc(s)+'">'+esc(adminStatusLabels[s]||s)+'</option>').join('')+'</select></div><div data-yeadm-req></div>'+
  '<p class="small yeadm-foot">Approva e Rifiuta usano le funzioni esistenti del database. Le richieste senza pulsanti non hanno un\'azione di revisione disponibile.</p></section>';
 const target=host.querySelector('[data-yeadm-req]');
 const draw=()=>{
  const q=ui.q.trim().toLocaleLowerCase();
  const list=rows.filter(r=>(!ui.status||r.status===ui.status)&&(!q||[r.client,r.who?.name,r.who?.email,r.user_id,yeAdmAmount(r)].some(v=>String(v||'').toLocaleLowerCase().includes(q)))).sort((a,b)=>(a.status==='pending'?0:1)-(b.status==='pending'?0:1));
  const pages=Math.max(1,Math.ceil(list.length/YEADM_PAGE));if(ui.page>=pages)ui.page=pages-1;
  const slice=list.slice(ui.page*YEADM_PAGE,ui.page*YEADM_PAGE+YEADM_PAGE);
  target.innerHTML=!list.length?'<p class="yeadm-empty">Nessuna richiesta trovata.</p>':'<div class="table-wrap"><table class="yeadm-req"><thead><tr><th scope="col">Cliente</th><th scope="col">Tipo</th><th scope="col" class="yeadm-num">Importo</th><th scope="col">Data</th><th scope="col">Stato</th><th scope="col"><span class="yeadm-sr">Azioni</span></th></tr></thead><tbody>'+slice.map((r,i)=>{
   const n=reasons.get(r.source+':'+r.sourceId),dest=r.destination||r.destination_address||r.destination_iban||r.target||'';
   return '<tr><td>'+yeAdmWho(r.who?.name||null,r.who?.email||r.email||(r.who?'':r.client),r.user_id)+'</td><td>'+esc(adminOperationLabels[r.operation_type]||r.operation_type)+'<small class="yeadm-sub">'+esc(yeAdmSourceLabel[r.source]||r.source)+(dest?' · '+esc(cryptoAbbr(dest)):'')+'</small></td><td class="yeadm-num">'+esc(yeAdmAmount(r))+'</td><td>'+esc(adminDate(r.operation_date))+'</td><td>'+adminStatusTag(r.status)+(n?'<small class="yeadm-sub" title="'+esc(n.body)+'">Motivo: '+esc(n.body.length>60?n.body.slice(0,60)+'…':n.body)+'</small>':'')+'</td><td class="yeadm-act">'+yeAdmReviewButtons(r,i)+'</td></tr>'}).join('')+'</tbody></table></div>'+yeAdmPager(list.length,ui.page,YEADM_PAGE,['richiesta','richieste']);
  yeAdmBindReview(target,slice,()=>adminSelectSection(section));
  target.querySelectorAll('[data-pg]').forEach(b=>b.onclick=()=>{ui.page+=+b.dataset.pg;draw()});
 };
 host.querySelector('#yeAdmRq').oninput=e=>{ui.q=e.target.value;ui.page=0;draw()};
 host.querySelector('#yeAdmRs').onchange=e=>{ui.status=e.target.value;ui.page=0;draw()};
 draw();
}
async function yeAdmAuditLog(){
 const sorted=await sb.from('audit_log').select('*').order('created_at',{ascending:false}).limit(1000);
 if(!sorted.error)return Object.assign(sorted.data||[],{truncated:(sorted.data||[]).length>=1000});
 const c=sorted.error.code||'';
 if(c!=='42703'&&!/column/i.test(sorted.error.message||''))throw Object.assign(Error('audit_log: '+sorted.error.message),{code:c,missing:yeAdmMissingTable(sorted.error)});
 const rows=await yeAdmQuery(sb.from('audit_log').select('*').limit(1000),'audit_log');
 return Object.assign(rows,{truncated:rows.length>=1000});
}
// Storico: eventi già registrati dal sito (richieste, registro operazioni amministrative, registro IBAN, wallet, audit_log, note). Solo lettura.
async function yeAdmHistory(){
 const [dirR,reqR,entR,ibR,cwR,auR,noR]=await Promise.allSettled([
  yeAdmDirectory(),yeAdmLoadRequests(),adminRpc('ye_admin_list_entries'),
  yeAdmQuery(sb.from('client_iban_log').select('id,client_id,azione,iban_prima,iban_dopo,eseguito_da,eseguito_il').order('eseguito_il',{ascending:false}).limit(1000),'client_iban_log'),
  yeAdmQuery(sb.from('client_crypto_wallets').select('id,client_id,asset,network,address,active,created_at').order('created_at',{ascending:false}).limit(1000),'client_crypto_wallets'),
  yeAdmAuditLog(),
  yeAdmAllNotes()]);
 const dir=dirR.status==='fulfilled'?dirR.value:null,events=[],unavailable=[];
 const miss=(r,label)=>{if(r.status!=='fulfilled'){unavailable.push(label+(r.reason?.missing?' (tabella non presente)':': '+(r.reason?.message||r.reason)));return true}return false};
 const add=(at,uid,action,detail,source,actor,uid2)=>events.push({at,t:Date.parse(at)||0,uid,uid2,action,detail:detail||'',source,actor});
 if(!miss(reqR,'Richieste e trasferimenti')){
  const req=reqR.value;req.errors.forEach(e=>unavailable.push(e.rpc+': '+e.message));
  req.rows.forEach(r=>{const label=adminOperationLabels[r.operation_type]||r.operation_type;
   if(r.source==='ye_admin_transfers')add(r.operation_date,r.from_user_id,'Trasferimento interno',yeAdmAmount(r)+(r.reason?' · '+r.reason:''),'Trasferimenti interni',null,r.to_user_id);
   else add(r.operation_date,r.user_id,'Richiesta di '+label.toLowerCase()+' · '+(adminStatusLabels[r.status]||r.status||'—'),yeAdmAmount(r),yeAdmSourceLabel[r.source]||r.source);
   const decided=r.reviewed_at||r.decided_at;if(decided&&r.status!=='pending')add(decided,r.user_id,label+' '+String(adminStatusLabels[r.status]||r.status).toLowerCase(),yeAdmAmount(r),yeAdmSourceLabel[r.source]||r.source,r.reviewed_by||null)});
 }
 if(!miss(entR,'Registro operazioni amministrative'))entR.value.filter(r=>r.kind!=='deposit_request').forEach(r=>add(r.created_at,r.user_id,adminOperationLabels[r.kind]||r.kind,yeAdmAmount(r)+(r.reason?' · '+r.reason:''),'Registro operazioni amministrative',r.created_by||r.admin_id||null));
 if(!miss(ibR,'Registro IBAN'))ibR.value.forEach(r=>{const a=String(r.azione||'').toUpperCase();add(r.eseguito_il,r.client_id,a==='INSERT'?'IBAN assegnato':a==='DELETE'?'IBAN eliminato':'IBAN modificato',a==='INSERT'?ibanGruppi(r.iban_dopo):a==='DELETE'?ibanGruppi(r.iban_prima):(r.iban_prima===r.iban_dopo?ibanGruppi(r.iban_dopo)+' · stato aggiornato':ibanGruppi(r.iban_prima)+' → '+ibanGruppi(r.iban_dopo)),'Registro IBAN',r.eseguito_da)});
 if(!miss(cwR,'Wallet crypto'))cwR.value.forEach(r=>add(r.created_at,r.client_id,'Wallet '+r.asset+' assegnato',(r.network?r.network+' · ':'')+cryptoAbbr(r.address)+(r.active?'':' · sostituito'),'Wallet crypto'));
 if(!miss(auR,'audit_log')&&auR.value.truncated)unavailable.push('audit_log: mostrati solo 1000 eventi');
 if(auR.status==='fulfilled')auR.value.forEach(r=>{const at=r.created_at||r.occurred_at||r.inserted_at||r.at||r.timestamp,act=r.action||r.event||r.operation||r.kind||r.type||'Evento';const meta=r.details||r.detail||r.metadata||r.payload||r.data||null;add(at,r.user_id||r.target_user_id||r.client_id||null,String(act),meta==null?'':typeof meta==='string'?meta:JSON.stringify(meta),'audit_log',r.actor_id||r.admin_id||r.performed_by||r.created_by||null)});
 if(!miss(noR,'Note interne'))noR.value.forEach(n=>add(n.created_at,n.client_id,n.kind==='review'?'Motivo decisione · '+(n.decision==='approved'?'Approvata':'Rifiutata'):'Nota interna aggiunta',n.body,'Note interne',n.created_by));
 events.sort((a,b)=>b.t-a.t);
 return {events,unavailable,dir};
}
function yeAdmHistoryView(host,data,opts={}){
 const {events,unavailable,dir}=data,ui={q:'',from:'',to:'',page:0};
 const who=id=>id?(yeAdmLabel(dir?.byId.get(id))||(id===session?.user?.id?session.user.email:id)):'';
 const rows=(opts.userId?events.filter(e=>e.uid===opts.userId||e.uid2===opts.userId):events).map(e=>({...e,client:who(e.uid)+(e.uid2?' → '+who(e.uid2):''),by:who(e.actor)}));
 host.innerHTML=(unavailable.length?'<p class="small yeadm-note">Fonti non disponibili: '+unavailable.map(esc).join(' · ')+'</p>':'')+
  '<div class="yeadm-toolbar-row">'+(opts.userId?'':'<label class="yeadm-sr" for="yeAdmHq">Cerca nello storico</label><input id="yeAdmHq" type="search" placeholder="Cerca per cliente o azione" autocomplete="off">')+'<label class="yeadm-inl">Dal <input type="date" data-h="from"></label><label class="yeadm-inl">Al <input type="date" data-h="to"></label>'+(opts.userId?'':'<button type="button" class="secondary-btn" data-h-csv>Esporta CSV</button>')+'</div><div data-h-list></div>';
 const list=host.querySelector('[data-h-list]');
 const filtered=()=>{const q=ui.q.trim().toLocaleLowerCase(),from=ui.from?new Date(ui.from+'T00:00:00').getTime():null,to=ui.to?new Date(ui.to+'T23:59:59.999').getTime():null;
  return rows.filter(e=>(!q||[e.client,e.uid,e.uid2,e.action,e.detail,e.source].some(v=>String(v||'').toLocaleLowerCase().includes(q)))&&(from==null||e.t>=from)&&(to==null||e.t<=to))};
 const draw=()=>{const f=filtered(),pages=Math.max(1,Math.ceil(f.length/YEADM_HIST_PAGE));if(ui.page>=pages)ui.page=pages-1;const slice=f.slice(ui.page*YEADM_HIST_PAGE,ui.page*YEADM_HIST_PAGE+YEADM_HIST_PAGE);
  list.innerHTML=!f.length?'<p class="yeadm-empty">Nessun evento trovato.</p>':'<div class="table-wrap"><table class="yeadm-hist"><thead><tr><th scope="col">Data</th>'+(opts.userId?'':'<th scope="col">Cliente</th>')+'<th scope="col">Azione</th><th scope="col">Dettaglio</th><th scope="col">Fonte</th></tr></thead><tbody>'+slice.map(e=>'<tr><td class="yeadm-nw"><time datetime="'+esc(e.at||'')+'">'+esc(adminDate(e.at))+'</time></td>'+(opts.userId?'':'<td>'+esc(e.client||'—')+'</td>')+'<td>'+esc(e.action)+(e.by?'<small class="yeadm-sub">da '+esc(e.by)+'</small>':'')+'</td><td class="yeadm-wrap">'+esc(e.detail||'—')+'</td><td><span class="small">'+esc(e.source)+'</span></td></tr>').join('')+'</tbody></table></div>'+yeAdmPager(f.length,ui.page,YEADM_HIST_PAGE,['evento','eventi']);
  list.querySelectorAll('[data-pg]').forEach(b=>b.onclick=()=>{ui.page+=+b.dataset.pg;draw()})};
 host.querySelector('#yeAdmHq')?.addEventListener('input',e=>{ui.q=e.target.value;ui.page=0;draw()});
 host.querySelectorAll('[data-h]').forEach(i=>i.onchange=()=>{ui[i.dataset.h]=i.value;ui.page=0;draw()});
 const csv=host.querySelector('[data-h-csv]');if(csv)csv.onclick=()=>yeAdmConfirmExport(filtered().map(e=>({Data:e.at||'',Cliente:e.client,'ID cliente':e.uid||'',Azione:e.action,Dettaglio:e.detail,Fonte:e.source,Autore:e.by||''})),'storico','eventi',csv);
 draw();
}
// Utenti e conti: elenco con ricerca, filtro, ordinamento, 20 per pagina.
function yeAdmUsersList(workspace,dir){
 const st=yeAdmUsersUi;let balances=null;
 const ids=dir.users.map(u=>u.id);
 const balanceOf=u=>balances?balances.get(u.id):undefined;
 const cols=[['name','Cliente'],['status','Stato'],['registered','Registrazione'],['last','Ultimo accesso'],['iban','IBAN',1],['wallet','Wallet',1],['eur','Saldo EUR',0,1]];
 const key={name:u=>(u.name||u.email||'').toLocaleLowerCase(),status:u=>u.status?yeAdmStatusInfo[u.status][0]:null,registered:u=>Date.parse(u.registered)||null,last:u=>Date.parse(u.lastLogin)||null,eur:u=>{const v=balanceOf(u);return Number.isFinite(v)?v:null}};
 const hasUnknown=dir.users.some(u=>!u.status);
 workspace.innerHTML=(dir.notices.length?'<div class="yeadm-alert" role="alert">'+dir.notices.map(esc).join('<br>')+'</div>':'')+
  '<section class="card"><div class="yeadm-toolbar-row"><label class="yeadm-sr" for="yeAdmUq">Cerca clienti</label><input id="yeAdmUq" type="search" placeholder="Cerca per nome, email o identificativo" autocomplete="off" value="'+esc(st.q)+'"><label class="yeadm-sr" for="yeAdmUs">Filtra per stato</label><select id="yeAdmUs" class="yeadm-fit"><option value="">Tutti gli stati</option>'+Object.entries(yeAdmStatusInfo).map(([v,[l]])=>'<option value="'+v+'"'+(st.status===v?' selected':'')+'>'+l+'</option>').join('')+(hasUnknown?'<option value="none"'+(st.status==='none'?' selected':'')+'>Stato non disponibile</option>':'')+'</select><button type="button" class="secondary-btn" id="yeAdmUcsv">Esporta CSV</button><button type="button" class="primary" id="yeNewClient" aria-haspopup="dialog" aria-controls="yeNewClientDrawer">+ Nuovo cliente</button></div><div id="yeAdmUtable"></div>'+(dir.statusKnown?'':'<p class="small yeadm-foot">Stato del conto non disponibile: l\'elenco account protetto non ha risposto. Gli altri dati sono aggiornati.</p>')+'</section>'+
  `<div class="yeadm-overlay" data-ye-drawer-close hidden></div><aside class="yeadm-drawer" id="yeNewClientDrawer" role="dialog" aria-modal="true" aria-labelledby="yeNewClientTitle" hidden><h3 id="yeNewClientTitle">Crea account cliente</h3><p class="small">Crea un account cliente NON verificato, senza invito. Il cliente richiede personalmente il codice email OTP dalla pagina Accesso OTP. Il telefono resta non verificato.</p><form id="adminInviteForm"><label for="yeInviteName">Nome e cognome</label><input id="yeInviteName" name="name" maxlength="120" required><label for="yeInviteEmail">Email</label><input id="yeInviteEmail" name="email" type="email" required><label for="yeInvitePhone">Telefono (facoltativo, formato +39...)</label><input id="yeInvitePhone" name="phone" type="tel" placeholder="+393..."><div class="yeadm-actions"><button type="button" class="secondary-btn" data-ye-drawer-close>Annulla</button><button class="primary" type="submit">Crea account non verificato</button></div></form></aside>`;
 const table=workspace.querySelector('#yeAdmUtable');
 const filtered=()=>{const q=st.q.trim().toLocaleLowerCase();return dir.users.filter(u=>(!q||[u.name,u.email,u.id].some(v=>String(v||'').toLocaleLowerCase().includes(q)))&&(!st.status||(st.status==='none'?!u.status:u.status===st.status)))};
 const sorted=list=>{const k=key[st.sort]||key.registered,m=st.dir==='asc'?1:-1;return list.map(u=>[u,k(u)]).sort((a,b)=>a[1]==null&&b[1]==null?0:a[1]==null?1:b[1]==null?-1:(a[1]<b[1]?-1:a[1]>b[1]?1:0)*m).map(x=>x[0])};
 const flag=v=>v==null?'<span class="tag">—</span>':v?'<span class="tag yeadm-b-ok">Assegnato</span>':'<span class="tag">Non assegnato</span>';
 const draw=()=>{
  const list=sorted(filtered()),pages=Math.max(1,Math.ceil(list.length/YEADM_PAGE));if(st.page>=pages)st.page=pages-1;
  const slice=list.slice(st.page*YEADM_PAGE,st.page*YEADM_PAGE+YEADM_PAGE);
  table.innerHTML='<div class="table-wrap"><table class="yeadm-users"><thead><tr>'+cols.map(([k,l,nosort,num])=>{const on=st.sort===k;return '<th scope="col"'+(num?' class="yeadm-num"':'')+(nosort?'':' aria-sort="'+(on?(st.dir==='asc'?'ascending':'descending'):'none')+'"')+'>'+(nosort?esc(l):'<button type="button" class="yeadm-sort'+(on?' on':'')+'" data-sort="'+k+'">'+esc(l)+'<span aria-hidden="true">'+(on?(st.dir==='asc'?' ↑':' ↓'):'')+'</span></button>')+'</th>'}).join('')+'</tr></thead><tbody>'+
   (slice.length?slice.map(u=>{const v=balanceOf(u);return '<tr class="yeadm-click" data-user="'+esc(u.id)+'"><td><button type="button" class="yeadm-rowbtn" data-open-user="'+esc(u.id)+'" aria-label="Apri la scheda di '+esc(yeAdmLabel(u))+'"><span class="yeadm-u"><span class="yeadm-av" aria-hidden="true">'+yeAdmInitials(u.name||u.email)+'</span><span><span>'+esc(u.name||'—')+'</span><small>'+esc(u.email||'—')+'</small></span></span></button></td><td>'+yeAdmStatusBadge(u.status)+'</td><td>'+esc(yeAdmDay(u.registered))+'</td><td>'+esc(adminDate(u.lastLogin))+'</td><td>'+flag(u.iban)+'</td><td>'+flag(u.wallet)+'</td><td class="yeadm-num" data-eur="'+esc(u.id)+'">'+(balances?(Number.isFinite(v)?esc(eurAbs(v)):'—'):'<span class="yeadm-dim" aria-label="in caricamento">…</span>')+'</td></tr>'}).join(''):'<tr><td colspan="7" class="yeadm-empty">Nessun cliente trovato.</td></tr>')+
   '</tbody></table></div>'+yeAdmPager(list.length,st.page,YEADM_PAGE,['cliente','clienti']);
  table.querySelectorAll('[data-pg]').forEach(b=>b.onclick=()=>{st.page+=+b.dataset.pg;draw()});
  table.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>{const k=b.dataset.sort;if(st.sort===k)st.dir=st.dir==='asc'?'desc':'asc';else{st.sort=k;st.dir=k==='name'||k==='status'?'asc':'desc'}st.page=0;draw();table.querySelector('[data-sort="'+k+'"]')?.focus()});
 };
 table.onclick=e=>{const row=e.target.closest('[data-user]');if(row){adminSelectedUser=row.dataset.user;yeAdmUserTab='overview';adminSelectSection('users')}};
 const q=workspace.querySelector('#yeAdmUq');q.oninput=()=>{st.q=q.value;st.page=0;draw()};
 workspace.querySelector('#yeAdmUs').onchange=e=>{st.status=e.target.value;st.page=0;draw()};
 const balancesReady=yeAdmLoadBalances(ids).then(m=>{balances=m;if(table.isConnected)draw()});
 const csvBtn=workspace.querySelector('#yeAdmUcsv');
 csvBtn.onclick=async()=>{csvBtn.disabled=true;try{await balancesReady}finally{csvBtn.disabled=false}
  const rows=sorted(filtered()).map(u=>{const v=balanceOf(u);return {'ID cliente':u.id,Nome:u.name||'',Email:u.email||'',Stato:u.status?yeAdmStatusInfo[u.status][0]:'',Registrazione:u.registered||'','Ultimo accesso':u.lastLogin||'',IBAN:u.iban==null?'':u.iban?'Assegnato':'Non assegnato',Wallet:u.wallet==null?'':u.wallet?'Assegnato':'Non assegnato','Saldo EUR':Number.isFinite(v)?v.toFixed(2):''}});
  yeAdmConfirmExport(rows,'utenti','clienti (filtri applicati)',csvBtn)};
 const inviteForm=workspace.querySelector('#adminInviteForm');inviteForm.onsubmit=adminInviteUser;
 const drawer=workspace.querySelector('#yeNewClientDrawer'),overlay=workspace.querySelector('.yeadm-overlay[data-ye-drawer-close]'),opener=workspace.querySelector('#yeNewClient');
 const closeDrawer=()=>{drawer.hidden=true;overlay.hidden=true;document.removeEventListener('keydown',onKey);if(opener.isConnected)opener.focus()};
 const onKey=e=>{if(!drawer.isConnected){document.removeEventListener('keydown',onKey);return}if(e.key==='Escape'){e.preventDefault();closeDrawer();return}if(e.key==='Tab'){const f=[...drawer.querySelectorAll('input,button:not([disabled])')];const first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}};
 opener.onclick=()=>{if(!drawer.closest('.yeadm-layer')){const layer=yeAdmLayer('yeadm-drawer-wrap');if(layer)layer.append(overlay,drawer)}drawer.hidden=false;overlay.hidden=false;document.addEventListener('keydown',onKey);drawer.querySelector('input').focus()};
 [overlay,...drawer.querySelectorAll('[data-ye-drawer-close]')].forEach(el=>el.onclick=closeDrawer);
 draw();
}
// Scheda cliente: intestazione, azioni e schede.
const yeAdmEntryFields=(id,kinds)=>'<input type="hidden" name="user" value="'+esc(id)+'">'+(kinds.length===1?'<input type="hidden" name="kind" value="'+kinds[0][0]+'">':'<label for="yeAdmEk">Operazione</label><select id="yeAdmEk" name="kind" required>'+kinds.map(([v,l])=>'<option value="'+v+'">'+esc(l)+'</option>').join('')+'</select>')+
 '<label for="yeAdmEc">Valuta</label><select id="yeAdmEc" name="currency">'+yeAssetOptions()+'</select><label for="yeAdmEa">Importo</label><input id="yeAdmEa" name="amount" type="number" min="0.0000000001" step="any" required inputmode="decimal"><label for="yeAdmEs">Provenienza dichiarata (non verificata)</label><input id="yeAdmEs" name="source" maxlength="200" placeholder="Es. pratica interna, bonifico dichiarato, wallet dichiarato"><label for="yeAdmEd">Data e ora dichiarate (solo riferimento, non data contabile)</label><input id="yeAdmEd" name="reported_at" type="datetime-local"><label for="yeAdmEr">Riferimento esterno / pratica</label><input id="yeAdmEr" name="reference" maxlength="160" placeholder="Identificativo pratica o documento"><label for="yeAdmEm">Motivazione e giustificativo</label><textarea id="yeAdmEm" name="reason" minlength="8" maxlength="500" required placeholder="Motivazione verificabile dell’operazione"></textarea>';
async function yeAdmUserCard(workspace,dir,u){
 const id=u.id,isCurrent=()=>activeAdminSection==='users'&&adminSelectedUser===id&&workspace.isConnected;
 const [walR,reqR,entR,ibR,cwR,noR]=await Promise.allSettled([
  adminRpc('admin_list_wallets',{p_user_id:id}),yeAdmLoadRequests(),adminRpc('ye_admin_list_entries'),
  yeAdmQuery(sb.from('client_ibans').select('id,client_id,iban,intestatario,banca,causale,active,created_at,updated_at').eq('client_id',id).order('created_at',{ascending:false}),'client_ibans'),
  yeAdmQuery(sb.from('client_crypto_wallets').select('id,client_id,asset,network,address,memo,note,active,created_at,updated_at').eq('client_id',id).order('created_at',{ascending:false}),'client_crypto_wallets'),
  yeAdmNotes(id)]);
 if(!isCurrent())return;
 const ok=r=>r.status==='fulfilled',err=r=>esc(r.reason?.message||String(r.reason));
 const wallets=ok(walR)?walR.value:null,eurW=wallets?.find(w=>w.currency==='EUR'),eurBal=eurW&&Number.isFinite(Number(eurW.total_balance))?Number(eurW.total_balance):null;
 const ops=ok(reqR)?reqR.value.rows.filter(r=>r.user_id===id||r.to_user_id===id):null;
 const entries=ok(entR)?entR.value.filter(r=>r.user_id===id&&r.kind!=='deposit_request'):null;
 const ibans=ok(ibR)?ibR.value:null,activeIban=ibans?.find(r=>r.active),cws=ok(cwR)?cwR.value:null,activeCw=cws?cws.filter(r=>r.active):null;
 const month=Date.now()-30*864e5;
 const opsAll=ops&&entries?[...ops.map(r=>({...r,who:u})),...entries.map(r=>({...r,source:'ye_admin_entries',sourceId:r.id,operation_type:r.kind,operation_date:r.created_at}))].sort((a,b)=>(Date.parse(b.operation_date)||0)-(Date.parse(a.operation_date)||0)):ops;
 const label=yeAdmLabel(u);
 workspace.innerHTML='<button type="button" class="yeadm-back" data-ye-users-back>‹ Torna a Utenti e conti</button><section class="card yeadm-profile"><div class="yeadm-head"><span class="yeadm-av" aria-hidden="true">'+yeAdmInitials(u.name||u.email)+'</span><div><h2>'+esc(u.name||u.email||'—')+'</h2><small>'+esc(u.email||'—')+'</small><small class="yeadm-mono">'+esc(id)+'</small></div><span class="yeadm-sp"></span>'+yeAdmStatusBadge(u.status)+'</div>'+
  '<div class="yeadm-btns yeadm-head-actions"><button type="button" class="primary" data-act="saldo">+ Aggiungi saldo</button><button type="button" class="secondary-btn" data-act="dep">Registra deposito</button><button type="button" class="secondary-btn" data-act="iban">Assegna IBAN</button><button type="button" class="secondary-btn" data-act="wal">Assegna wallet</button>'+(window.YEDevice?'<button type="button" class="secondary-btn" data-act="dv2fa">'+esc(window.YEI18N?YEI18N.t('dvAdmReset'):'Reimposta verifica (telefono e dispositivi)')+'</button>':'')+'</div>'+
  '<div class="tabs" role="tablist" aria-label="Schede cliente">'+[['overview','Panoramica'],['balances','Saldi'],['iban','IBAN'],['wallet','Wallet'],['ops','Operazioni'],['notes','Note'],['history','Cronologia']].map(([k,l])=>'<button type="button" role="tab" id="yeAdmTab-'+k+'" aria-controls="yeAdmTabPanel" aria-selected="'+(yeAdmUserTab===k)+'" tabindex="'+(yeAdmUserTab===k?0:-1)+'" class="'+(yeAdmUserTab===k?'active':'')+'" data-tab="'+k+'">'+l+'</button>').join('')+'</div><div id="yeAdmTabPanel" role="tabpanel" aria-labelledby="yeAdmTab-'+yeAdmUserTab+'" tabindex="0"></div></section>';
 const panel=workspace.querySelector('#yeAdmTabPanel');
 const unavailable=(r,what)=>'<div class="yeadm-alert" role="alert"><strong>'+what+' non disponibili.</strong><br><span class="small">'+err(r)+'</span></div>';
 const walletTable=list=>adminTable(list,[['Valuta',r=>adminCell(r.asset)],['Rete',r=>adminCell(r.network)],['Indirizzo',r=>'<span class="yeadm-mono">'+esc(r.address)+'</span>'],['Memo / tag',r=>adminCell(r.memo)],['Stato',r=>'<span class="tag'+(r.active?' yeadm-b-ok':'')+'">'+(r.active?'Attivo':'Storico')+'</span>'],['Data',r=>adminCell(adminDate(r.updated_at||r.created_at))]]);
 const tabs={
  overview:()=>{const n30=opsAll?opsAll.filter(r=>(Date.parse(r.operation_date)||0)>=month).length:null,pend=ops?ops.filter(r=>r.status==='pending').length:null;
   return '<div class="yeadm-grid3"><div class="yeadm-mini"><small>Saldo EUR</small><b data-eur-card>'+(wallets?(eurBal==null?'—':esc(eurAbs(eurBal))):'—')+'</b></div><div class="yeadm-mini"><small>Portafogli</small><b>'+(wallets?wallets.length:'—')+'</b></div><div class="yeadm-mini"><small>Operazioni (30 giorni)</small><b>'+(n30==null?'—':n30)+'</b></div></div>'+
   '<dl class="yeadm-kv"><dt>Nome</dt><dd>'+esc(u.name||'—')+'</dd><dt>Email</dt><dd>'+esc(u.email||'—')+'</dd><dt>Stato</dt><dd>'+yeAdmStatusBadge(u.status)+'</dd><dt>Registrazione</dt><dd>'+esc(adminDate(u.registered))+'</dd><dt>Ultimo accesso</dt><dd>'+esc(adminDate(u.lastLogin))+'</dd><dt>IBAN</dt><dd>'+(ibans?(activeIban?'<span class="yeadm-mono">'+esc(ibanGruppi(activeIban.iban))+'</span>':'Non assegnato'):'—')+'</dd><dt>Wallet crypto</dt><dd>'+(activeCw?(activeCw.length?activeCw.map(r=>esc(r.asset+(r.network&&r.network!==r.asset?' ('+r.network+')':''))).join(', '):'Non assegnato'):'—')+'</dd><dt>Richieste in attesa</dt><dd>'+(pend==null?'—':pend)+'</dd></dl>'+
   (wallets?'':unavailable(walR,'Saldi'))},
  balances:()=>wallets?adminTable(wallets,[['Valuta',w=>adminCell(w.currency)],['Saldo',w=>'<span class="yeadm-num-c" data-bal="'+esc(w.currency)+'">'+fmt(w.total_balance,w.currency==='EUR'?2:8)+'</span>'],['Impegnato',w=>fmt(w.reserved_balance,w.currency==='EUR'?2:8)],['Disponibile',w=>fmt(w.available_balance,w.currency==='EUR'?2:8)]]):unavailable(walR,'Saldi'),
  iban:()=>!ibans?(ibR.reason?.missing?'<p class="small">Tabella IBAN non presente: eseguire supabase/client_ibans_secure.sql.</p>':unavailable(ibR,'IBAN')):(activeIban?'<div class="yeadm-mini"><small>IBAN attivo</small><b class="yeadm-mono">'+esc(ibanGruppi(activeIban.iban))+'</b><dl class="yeadm-kv"><dt>Intestatario</dt><dd>'+adminCell(activeIban.intestatario)+'</dd><dt>Banca</dt><dd>'+adminCell(activeIban.banca)+'</dd><dt>Causale</dt><dd>'+adminCell(activeIban.causale)+'</dd><dt>Aggiornato</dt><dd>'+adminCell(adminDate(activeIban.updated_at))+'</dd></dl></div>':'<p class="yeadm-empty">Nessun IBAN attivo.<br><br><button type="button" class="primary" data-act="iban">Assegna IBAN</button></p>')+
   (ibans.length>(activeIban?1:0)?'<h3 class="mt">Storico IBAN</h3>'+adminTable(ibans.filter(r=>!r.active),[['IBAN',r=>'<span class="yeadm-mono">'+esc(ibanGruppi(r.iban))+'</span>'],['Intestatario',r=>adminCell(r.intestatario)],['Stato',()=>'<span class="tag">Disattivato</span>'],['Aggiornato',r=>adminCell(adminDate(r.updated_at))]]):''),
  wallet:()=>!cws?(cwR.reason?.missing?'<p class="small">Tabella wallet non presente: eseguire supabase/wallet_crypto_clienti.sql.</p>':unavailable(cwR,'Wallet')):cws.length?walletTable(cws):'<p class="yeadm-empty">Nessun wallet assegnato.<br><br><button type="button" class="primary" data-act="wal">Assegna wallet</button></p>',
  ops:()=>{if(!opsAll)return unavailable(reqR,'Operazioni');if(!opsAll.length)return '<p class="yeadm-empty">Nessuna operazione.</p>';
   const extra=!entries?'<p class="small">Registro operazioni amministrative non disponibile: '+err(entR)+'</p>':'';
   return extra+'<div class="table-wrap"><table><thead><tr><th scope="col">Data</th><th scope="col">Tipo</th><th scope="col" class="yeadm-num">Importo</th><th scope="col">Stato</th><th scope="col">Dettaglio</th><th scope="col"><span class="yeadm-sr">Azioni</span></th></tr></thead><tbody>'+opsAll.map((r,i)=>'<tr><td class="yeadm-nw">'+esc(adminDate(r.operation_date))+'</td><td>'+esc(adminOperationLabels[r.operation_type]||r.operation_type)+(r.source==='ye_admin_transfers'?'<small class="yeadm-sub">'+(r.to_user_id===id?'in entrata':'in uscita')+'</small>':'')+'</td><td class="yeadm-num">'+esc(yeAdmAmount(r))+'</td><td>'+adminStatusTag(r.status)+'</td><td class="yeadm-wrap"><span class="small">'+esc(yeAdmSourceLabel[r.source]||r.source||'')+(r.reason?' · '+esc(r.reason):'')+((r.destination_address||r.destination_iban||r.destination)?' · '+esc(cryptoAbbr(r.destination_address||r.destination_iban||r.destination)):'')+'</span></td><td class="yeadm-act">'+yeAdmReviewButtons(r,i)+'</td></tr>').join('')+'</tbody></table></div>'},
  notes:()=>{if(!ok(noR))return noR.reason?.missing?'<div class="yeadm-alert" role="status">'+yeAdmNotesMissingMsg+'</div>':unavailable(noR,'Note');
   return '<form id="yeAdmNoteForm" class="yeadm-noteform"><label for="yeAdmNote">Nuova nota interna (non visibile al cliente)</label><textarea id="yeAdmNote" name="body" maxlength="2000" required placeholder="Scrivi una nota…"></textarea><div class="yeadm-actions"><button type="submit" class="primary">Salva nota</button></div></form>'+
   (noR.value.length?'<ul class="yeadm-tl yeadm-notes">'+noR.value.map(n=>'<li><time datetime="'+esc(n.created_at)+'">'+esc(adminDate(n.created_at))+(n.created_by?' · '+esc(yeAdmLabel(dir.byId.get(n.created_by))||(n.created_by===session?.user?.id?session.user.email:'amministratore')):'')+'</time>'+(n.kind==='review'?'<span class="tag '+(n.decision==='approved'?'yeadm-b-ok':'yeadm-b-er')+'">Motivo '+(n.decision==='approved'?'approvazione':'rifiuto')+'</span>':'')+'<span class="yeadm-wrap">'+esc(n.body)+'</span></li>').join('')+'</ul>':'<p class="yeadm-empty">Nessuna nota.</p>')},
  history:()=>'<div id="yeAdmUserHist"><p class="yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento cronologia…</p></div>'
 };
 const reload=()=>adminSelectSection('users');
 const show=k=>{yeAdmUserTab=k;workspace.querySelectorAll('[data-tab]').forEach(b=>{const on=b.dataset.tab===k;b.classList.toggle('active',on);b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1});panel.setAttribute('aria-labelledby','yeAdmTab-'+k);panel.innerHTML=tabs[k]();bindPanel()};
 const bindPanel=()=>{
  panel.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>act(b.dataset.act,b));
  if(yeAdmUserTab==='ops'&&opsAll)yeAdmBindReview(panel,opsAll,reload);
  const nf=panel.querySelector('#yeAdmNoteForm');
  if(nf)nf.onsubmit=async e=>{e.preventDefault();const body=nf.elements.body.value.trim();if(!body){toast('Scrivi il testo della nota.');return}const b=nf.querySelector('[type=submit]');b.disabled=true;try{await yeAdmInsertNote({client_id:id,body});toast('Nota salvata.');yeAdmUserTab='notes';await reload()}catch(err){adminErr(err);b.disabled=false}};
  if(yeAdmUserTab==='history')yeAdmHistory().then(h=>{const host=panel.querySelector('#yeAdmUserHist');if(host&&isCurrent())yeAdmHistoryView(host,h,{userId:id})}).catch(err=>{const host=panel.querySelector('#yeAdmUserHist');if(host)host.innerHTML='<div class="yeadm-alert" role="alert">Cronologia non disponibile: '+esc(err.message||err)+'</div>'});
 };
 const act=(k,opener)=>{
  const title=t=>t+' · '+label;
  if(k==='saldo')return yeAdmDialog({opener,wide:true,title:title('Aggiungi saldo'),ok:'Registra accredito',html:'<p class="small">Rettifica positiva del saldo interno, registrata con motivazione nel registro delle operazioni amministrative. Non certifica un pagamento esterno.</p>'+yeAdmEntryFields(id,[['manual_credit','Rettifica positiva saldo interno']]),onOk:async form=>{await adminPostEntry({preventDefault(){},currentTarget:form});return false}});
  if(k==='dep')return yeAdmDialog({opener,wide:true,title:title('Registra deposito'),ok:'Registra deposito',html:'<p class="small">Il deposito interno aggiorna il saldo; la richiesta di deposito resta in attesa senza accredito.</p>'+yeAdmEntryFields(id,[['internal_deposit','Deposito interno sul conto (registra entrata e aggiorna saldo)'],['deposit_request','Richiesta deposito (senza accredito)']]),onOk:async form=>{await adminPostEntry({preventDefault(){},currentTarget:form});return false}});
  if(k==='iban')return yeAdmIbanDialog({clientId:id,label,email:u.email,opener,onDone:async()=>{yeAdmUserTab='iban';await reload()}});
  if(k==='dv2fa'&&window.YEDevice)return YEDevice.adminReset({userId:id,label,opener,dialog:o=>yeAdmDialog(o),toast});
  if(k==='wal')return yeAdmWalletDialog({clientId:id,label,email:u.email,opener,onDone:async()=>{yeAdmUserTab='wallet';await reload()}});
 };
 workspace.querySelector('[data-ye-users-back]').onclick=()=>{adminSelectedUser=null;adminSelectSection('users')};
 workspace.querySelectorAll('.yeadm-head-actions [data-act]').forEach(b=>b.onclick=()=>act(b.dataset.act,b));
 const tabBtns=[...workspace.querySelectorAll('[data-tab]')];
 tabBtns.forEach((b,i)=>{b.onclick=()=>show(b.dataset.tab);b.onkeydown=e=>{const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d){e.preventDefault();const n=tabBtns[(i+d+tabBtns.length)%tabBtns.length];n.focus();show(n.dataset.tab)}}});
 show(tabs[yeAdmUserTab]?yeAdmUserTab:'overview');
}
async function yeAdmUsersSection(workspace){
 const dir=await yeAdmDirectory(true);
 if(activeAdminSection!=='users'||!workspace.isConnected)return;
 const selected=adminSelectedUser?dir.byId.get(adminSelectedUser):null;
 if(adminSelectedUser&&!selected){workspace.innerHTML='<button type="button" class="yeadm-back" data-ye-users-back>‹ Torna a Utenti e conti</button><section class="card"><p class="yeadm-empty">Cliente non trovato.</p></section>';workspace.querySelector('[data-ye-users-back]').onclick=()=>{adminSelectedUser=null;adminSelectSection('users')};return}
 if(selected){const title=$('yeAdmTitle');if(title)title.textContent=selected.name||selected.email||'Scheda cliente';await yeAdmUserCard(workspace,dir,selected);return}
 yeAdmUsersList(workspace,dir);
}
// Richieste di coordinate di deposito (ye_deposit_requests): campanella, avviso Realtime ed elenco.
let yeAdmDepChannel=null,yeAdmDepPending=null;
function yeAdmDepBell(){
 const b=$('yeAdmBell');if(!b)return;
 const n=yeAdmDepPending||0,c=b.querySelector('.cnt');
 b.classList.toggle('on',n>0);c.hidden=!(n>0);c.textContent=n>99?'99+':String(n);
 b.setAttribute('aria-label','Richieste di deposito'+(n>0?' · '+n+' in attesa':''));
}
async function yeAdmDepLoad(){
 const rows=await adminRpc('ye_admin_deposit_requests');
 yeAdmDepPending=rows.filter(r=>r.status==='pending').length;yeAdmDepBell();
 return rows;
}
function yeAdmDepRealtime(on){
 if(yeAdmDepChannel){try{sb.removeChannel(yeAdmDepChannel)}catch(e){}yeAdmDepChannel=null}
 yeAdmDepPending=null;
 if(!on||!sb||!isAdmin)return;
 const refreshCard=()=>{const host=$('yeAdmDepHost');if(host&&host.isConnected)yeAdmDepCard(host);else yeAdmDepLoad().catch(()=>{})};
 yeAdmDepChannel=sb.channel('dep-admin')
  .on('postgres_changes',{event:'INSERT',schema:'public',table:'ye_deposit_requests'},async p=>{
   const r=p.new||{};
   yeAdmDepPending=(yeAdmDepPending||0)+1;yeAdmDepBell();
   let who=null;try{who=(await yeAdmDirectory()).byId.get(r.user_id)}catch(e){}
   toast('🔔 Nuova richiesta di deposito'+(who?' · '+(who.name||who.email):'')+(r.asset?' · '+r.asset:''));
   refreshCard();
  })
  .on('postgres_changes',{event:'UPDATE',schema:'public',table:'ye_deposit_requests'},refreshCard)
  .subscribe();
 yeAdmDepLoad().catch(e=>console.warn('[YoungExchange] Richieste di deposito non disponibili:',e));
}
async function yeAdmDepCard(host){
 let rows,dir=null;
 try{[rows,dir]=await Promise.all([yeAdmDepLoad(),yeAdmDirectory().catch(()=>null)])}
 catch(e){if(host.isConnected)host.innerHTML='<section class="card"><div class="yeadm-alert" role="alert"><strong>Richieste di coordinate non disponibili.</strong><br><span class="small">'+esc(e.message||e)+'</span></div></section>';return}
 if(!host.isConnected)return;
 const who=r=>{const u=dir?.byId.get(r.user_id);return {name:u?.name||r.display_name||null,email:u?.email||r.email||null}};
 const label=r=>{const w=who(r);return w.name||w.email||r.user_id};
 const asset=r=>String(r.asset||'').toUpperCase();
 const byDate=(a,b)=>(Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0);
 const pend=rows.filter(r=>r.status==='pending').sort(byDate),list=[...pend,...rows.filter(r=>r.status!=='pending').sort(byDate)].slice(0,50);
 const first=pend[0];
 host.innerHTML='<section class="card"><div class="yeadm-card-head"><h3>Richieste di coordinate di deposito</h3><span class="tag'+(pend.length?' yeadm-b-wr':'')+'">'+pend.length+' in attesa</span></div>'+
  (first?'<div class="yeadm-depnf" role="alert"><div style="font-size:22px" aria-hidden="true">🔔</div><div class="grow"><b>Nuova richiesta di deposito</b><small>'+esc(label(first))+' · '+esc(asset(first))+' · '+esc(adminDate(first.created_at))+'</small></div><button type="button" class="primary" data-dep-open="'+esc(first.id)+'">Apri</button></div>':'')+
  adminTable(list,[['Cliente',r=>{const w=who(r);return yeAdmWho(w.name,w.email,r.user_id)}],['Asset',r=>adminCell(asset(r))],['Ora',r=>adminCell(adminDate(r.created_at))],['Stato',r=>adminStatusTag(r.status)],['Azioni',r=>r.status==='pending'?'<button type="button" class="secondary-btn" data-dep-open="'+esc(r.id)+'">Apri</button>':'']])+
  '<p class="small yeadm-foot">Apri inserisce IBAN o wallet con le stesse schermate di assegnazione: al salvataggio la richiesta passa a "Inviata" e il cliente vede i dati senza ricaricare la pagina.</p></section>';
 host.querySelectorAll('[data-dep-open]').forEach(b=>b.onclick=()=>{
  const r=rows.find(x=>String(x.id)===b.dataset.depOpen);if(!r)return;
  const opts={clientId:r.user_id,label:label(r),email:who(r).email,opener:b,onDone:async()=>{toast('Dati inviati al cliente.');if(host.isConnected)await yeAdmDepCard(host)}};
  if(asset(r)==='EUR')yeAdmIbanDialog(opts);else yeAdmWalletDialog({...opts,asset:asset(r)});
 });
}
// Modalità prelievi (ye_get_settings / ye_admin_set_withdraw_mode).
const yeAdmWdModes={simulated:['Registrazione immediata','Il prelievo viene registrato subito e l\'importo è scalato dal saldo.'],confirm:['Con conferma','Il prelievo resta in attesa con l\'importo riservato finché non viene approvato e completato, oppure rifiutato.']};
// Sicurezza accessi (verifica del dispositivo): card in cima a Impostazioni sito, dati da ye-dispositivo.js.
function yeAdmDeviceCard(workspace){if(!window.YEDevice||!workspace.isConnected)return;const host=document.createElement('div');host.style.marginBottom='16px';workspace.prepend(host);YEDevice.adminCard(host,{dialog:o=>yeAdmDialog(o),toast}).catch(()=>{if(host.isConnected)host.remove()})}
async function yeAdmWdModeCard(host){
 let mode=null,err='';
 try{const {data,error}=await sb.rpc('ye_get_settings');if(error)throw error;const o=Array.isArray(data)?data[0]:data;mode=o?.withdraw_mode||null}catch(e){err=e.message||String(e)}
 if(!host.isConnected)return;
 host.innerHTML='<section class="card"><div class="yeadm-card-head"><h3>Modalità prelievi</h3><span class="tag">'+esc(yeAdmWdModes[mode]?.[0]||'—')+'</span></div>'+
  (err?'<div class="yeadm-alert" role="alert">Impostazione non disponibile: '+esc(err)+'</div>':'')+
  '<div class="tabs" role="group" aria-label="Modalità prelievi" style="max-width:420px;margin:10px 0">'+Object.entries(yeAdmWdModes).map(([k,[l]])=>'<button type="button" data-wd-mode="'+k+'" class="'+(mode===k?'active':'')+'" aria-pressed="'+(mode===k)+'">'+esc(l)+'</button>').join('')+'</div>'+
  '<p class="small">'+esc(yeAdmWdModes[mode]?.[1]||'Seleziona la modalità dei nuovi prelievi.')+'</p></section>';
 host.querySelectorAll('[data-wd-mode]').forEach(b=>b.onclick=()=>{
  const next=b.dataset.wdMode;if(next===mode)return;
  yeAdmDialog({opener:b,title:'Modalità prelievi: '+yeAdmWdModes[next][0],ok:'Conferma',html:'<p class="small">'+esc(yeAdmWdModes[next][1])+'</p><p class="small">Vale per i nuovi prelievi; quelli già registrati non cambiano.</p>',
   onOk:async()=>{try{const {error}=await sb.rpc('ye_admin_set_withdraw_mode',{p_mode:next});if(error)throw error}catch(e){toast('Modifica non riuscita: '+(e.message||e));return false}toast('Modalità prelievi aggiornata.');await yeAdmWdModeCard(host)}});
 });
}
async function adminSelectSection(section){
 const workspace=$('adminWorkspace');if(!workspace||!isAdmin||!adminSections.includes(section))return;
 yeAdmClearLayers();activeAdminSection=section;document.querySelectorAll('[data-admin-section]').forEach(b=>{if(!b.closest('.yeadm-nav'))return;const on=b.dataset.adminSection===section;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 const title=$('yeAdmTitle');if(title)title.textContent=adminSectionLabel(section);
 if(location.hash.startsWith('#admin'))window.history.replaceState(null,'','#admin?section='+section);
 const shell=$('yeAdmin');if(shell&&shell.getBoundingClientRect().top<0)shell.scrollIntoView({block:'start'});
 workspace.setAttribute('aria-busy','true');workspace.innerHTML='<section class="card yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento '+esc(adminSectionLabel(section))+'…</section>';
 const view=(title,body)=>{if(activeAdminSection===section&&workspace.isConnected)workspace.innerHTML='<section class="card"><h3>'+esc(title)+'</h3>'+body+'</section>'};
 try{
 if(section==='overview'){await yeAdmOverview(workspace,()=>activeAdminSection===section&&workspace.isConnected);return}
 if(section==='kyc'){if(window.YEKyc)await YEKyc.adminSection(workspace,()=>activeAdminSection===section&&workspace.isConnected);else view('Verifiche KYC','<p class="small">Modulo di verifica non caricato: ricarica la pagina.</p>');return}
 if(section==='iban'){
  const users=await adminRpc('admin_list_users');
  const emailOf=id=>{const u=users.find(x=>x.user_id===id);return u?.email||u?.display_name||id};
  const clientOptions=list=>'<option value="">— Seleziona cliente —</option>'+list.map(u=>'<option value="'+esc(u.user_id)+'">'+esc(u.email||u.display_name||u.user_id)+'</option>').join('');
  const tabsHtml='<div class="tabs" style="max-width:360px;margin:14px 0 20px"><button type="button" data-ye-iban-tab="iban" class="'+(yeIbanTab==='iban'?'active':'')+'">IBAN</button><button type="button" data-ye-iban-tab="crypto" class="'+(yeIbanTab==='crypto'?'active':'')+'">Wallet crypto</button></div>';
  const bindTabs=()=>workspace.querySelectorAll('[data-ye-iban-tab]').forEach(b=>b.onclick=()=>{if(yeIbanTab!==b.dataset.yeIbanTab){yeIbanTab=b.dataset.yeIbanTab;adminSelectSection('iban')}});
  const bindClientSearch=(searchBox,clientSel,after)=>{searchBox.oninput=()=>{const q=searchBox.value.trim().toLocaleLowerCase();const keep=clientSel.value;clientSel.innerHTML=clientOptions(q?users.filter(u=>String(u.email||'').toLocaleLowerCase().includes(q)||String(u.display_name||'').toLocaleLowerCase().includes(q)||String(u.user_id||'').toLocaleLowerCase().includes(q)):users);if(keep&&[...clientSel.options].some(o=>o.value===keep))clientSel.value=keep;if(after)after()}};
  if(yeIbanTab==='crypto'){
   const cw=await sb.from('client_crypto_wallets').select('id,client_id,asset,network,address,memo,note,active,created_at,updated_at').order('created_at',{ascending:false});
   if(cw.error){
    const code=cw.error.code||'';
    if(code==='42P01'||code==='PGRST205'||/does not exist|schema cache/i.test(cw.error.message||'')){
     view('Gestione wallet crypto clienti',tabsHtml+'<p class="small">⚠ Il database non è ancora pronto per i wallet crypto: va eseguito, una sola volta, lo script <strong>supabase/wallet_crypto_clienti.sql</strong> nel SQL Editor di Supabase. Al termine riapri questa scheda. La scheda IBAN continua a funzionare normalmente.</p>');
     bindTabs();
     return;
    }
    throw Error('client_crypto_wallets: '+cw.error.message);
   }
   const cwRows=cw.data||[];
   view('Gestione wallet crypto clienti',tabsHtml
    +'<p class="small">Assegna a ogni cliente l\'indirizzo del wallet da usare per i depositi crypto. Un nuovo indirizzo per la stessa valuta e rete disattiva automaticamente il precedente; nessun wallet viene cancellato: i sostituiti restano nello storico.</p>'
    +'<form id="yeCwForm"><label for="yeCwSearch">Cerca cliente (email o ID)</label><input id="yeCwSearch" placeholder="Filtra l\'elenco clienti…" autocomplete="off"><label for="yeCwClient">Cliente</label><select id="yeCwClient" required>'+clientOptions(users)+'</select>'
    +'<label for="yeCwAsset">Valuta</label><select id="yeCwAsset">'+yeCryptoWalletOptions()+'</select>'
    +'<label for="yeCwNetwork">Rete</label><select id="yeCwNetwork"></select>'
    +'<label for="yeCwAddress">Indirizzo</label><input id="yeCwAddress" required maxlength="100" placeholder="Indirizzo del wallet" autocomplete="off">'
    +'<label for="yeCwMemo">Memo / tag (facoltativo)</label><input id="yeCwMemo" maxlength="100" placeholder="Solo se la rete lo richiede" autocomplete="off">'
    +'<label for="yeCwNote">Note</label><input id="yeCwNote" maxlength="200" placeholder="Note interne (facoltative)" autocomplete="off">'
    +'<div class="mt"><button class="primary" type="submit">Salva wallet</button></div></form>'
    +'<div class="divider"></div><h3>Wallet del cliente selezionato</h3><div id="yeCwList"></div>');
   bindTabs();
   const form=workspace.querySelector('#yeCwForm'),clientSel=workspace.querySelector('#yeCwClient'),searchBox=workspace.querySelector('#yeCwSearch');
   const assetSel=workspace.querySelector('#yeCwAsset'),netSel=workspace.querySelector('#yeCwNetwork'),listEl=workspace.querySelector('#yeCwList');
   const syncNet=()=>{const nets=CRYPTO_NETWORKS[assetSel.value]||[];netSel.innerHTML=(nets.length>1?'<option value="">— Seleziona rete —</option>':'')+nets.map(n=>'<option>'+n+'</option>').join('');netSel.disabled=nets.length===1};
   assetSel.onchange=syncNet;syncNet();
   const renderList=()=>{
    const id=clientSel.value;
    if(!id){listEl.innerHTML='<p class="small">Seleziona un cliente per vedere i suoi wallet.</p>';return}
    listEl.innerHTML=adminTable(cwRows.filter(r=>r.client_id===id),[
     ['Valuta',r=>adminCell(r.asset)],
     ['Rete',r=>adminCell(r.network)],
     ['Indirizzo',r=>'<span title="'+esc(r.address)+'">'+esc(cryptoAbbr(r.address))+'</span>'],
     ['Memo / tag',r=>adminCell(r.memo)],
     ['Stato',r=>'<span class="tag">'+(r.active?'Attivo':'Storico')+'</span>'],
     ['Data',r=>adminCell(adminDate(r.updated_at||r.created_at))]
    ]);
   };
   clientSel.onchange=renderList;renderList();
   bindClientSearch(searchBox,clientSel,renderList);
   form.onsubmit=async e=>{
    e.preventDefault();
    const clientId=clientSel.value,submit=form.querySelector('[type=submit]');submit.disabled=true;
    if(await yeAdmAssignWallet(clientId,emailOf(clientId),{asset:assetSel.value,network:netSel.value,address:workspace.querySelector('#yeCwAddress').value,memo:workspace.querySelector('#yeCwMemo').value,note:workspace.querySelector('#yeCwNote').value}))await adminSelectSection('iban');else submit.disabled=false;
   };
   return;
  }
  const {data:ibanRows,error:ibanError}=await sb.from('client_ibans').select('id,client_id,iban,intestatario,banca,causale,active,created_at,updated_at').order('created_at',{ascending:false});
  if(ibanError)throw Error('client_ibans: '+ibanError.message+' — eseguire supabase/client_ibans_secure.sql nel database.');
  const rows=ibanRows||[];
  const ibanColumns=[
   ['Cliente',r=>adminCell(emailOf(r.client_id))],
   ['ID cliente',r=>adminCell(r.client_id)],
   ['IBAN',r=>adminCell(ibanGruppi(r.iban))],
   ['Intestatario',r=>adminCell(r.intestatario)],
   ['Banca',r=>adminCell(r.banca)],
   ['Causale',r=>adminCell(r.causale)],
   ['Stato',r=>'<span class="tag">'+(r.active?'Attivo':'Disattivato')+'</span>'],
   ['Aggiornato',r=>adminCell(adminDate(r.updated_at))],
   ['Azioni',r=>r.active?'<button type="button" class="secondary-btn" data-iban-edit="'+esc(r.id)+'">Modifica</button> <button type="button" class="secondary-btn" data-iban-off="'+esc(r.id)+'">Disattiva</button>':'—']
  ];
  view('Gestione IBAN clienti',tabsHtml
   +'<p class="small">Assegna a ogni cliente l\'IBAN da usare per i depositi. L\'IBAN deve appartenere a un conto intestato alla società o a un servizio di IBAN virtuali autorizzato. Ogni salvataggio disattiva automaticamente l\'IBAN precedente e viene tracciato nel registro modifiche; nessun IBAN viene cancellato da questa interfaccia.</p>'
   +'<form id="yeIbanForm"><label for="yeIbanSearch">Cerca cliente (email o ID)</label><input id="yeIbanSearch" placeholder="Filtra l\'elenco clienti…" autocomplete="off"><label for="yeIbanClient">Cliente</label><select id="yeIbanClient" required>'+clientOptions(users)+'</select>'
   +'<label for="yeIbanValue">IBAN</label><input id="yeIbanValue" name="iban" required maxlength="42" placeholder="IT60X0542811101000000123456" autocomplete="off">'
   +'<label for="yeIbanHolder">Intestatario</label><input id="yeIbanHolder" name="intestatario" required maxlength="140" placeholder="Intestatario del conto" autocomplete="off">'
   +'<label for="yeIbanBank">Banca</label><input id="yeIbanBank" name="banca" maxlength="140" placeholder="Nome banca (facoltativo)" autocomplete="off">'
   +'<label for="yeIbanRef">Causale / riferimento</label><input id="yeIbanRef" name="causale" maxlength="140" placeholder="Causale consigliata per il bonifico (facoltativa)" autocomplete="off">'
   +'<div class="mt"><button class="primary" type="submit">Salva IBAN</button></div></form>'
   +'<div class="divider"></div><h3>IBAN assegnati</h3>'+adminTable(rows,ibanColumns));
  const form=workspace.querySelector('#yeIbanForm'),clientSel=workspace.querySelector('#yeIbanClient'),searchBox=workspace.querySelector('#yeIbanSearch');
  bindTabs();
  bindClientSearch(searchBox,clientSel);
  form.onsubmit=async e=>{
   e.preventDefault();
   const clientId=clientSel.value,submit=form.querySelector('[type=submit]');submit.disabled=true;
   if(await yeAdmAssignIban(clientId,emailOf(clientId),{iban:workspace.querySelector('#yeIbanValue').value,intestatario:workspace.querySelector('#yeIbanHolder').value,banca:workspace.querySelector('#yeIbanBank').value,causale:workspace.querySelector('#yeIbanRef').value}))await adminSelectSection('iban');else submit.disabled=false;
  };
  workspace.querySelectorAll('[data-iban-off]').forEach(b=>b.onclick=async()=>{
   const row=rows.find(r=>r.id===b.dataset.ibanOff);if(!row)return;
   if(!confirm('Disattivare l\'IBAN '+ibanGruppi(row.iban)+' del cliente '+emailOf(row.client_id)+'?\nIl cliente non vedrà più coordinate per il deposito finché non ne assegni uno nuovo.'))return;
   b.disabled=true;
   try{
    const res=await sb.from('client_ibans').update({active:false}).eq('id',row.id);
    if(res.error)throw res.error;
    toast('IBAN disattivato.');
    await adminSelectSection('iban');
   }catch(err){adminErr(err);b.disabled=false}
  });
  workspace.querySelectorAll('[data-iban-edit]').forEach(b=>b.onclick=()=>{
   const row=rows.find(r=>r.id===b.dataset.ibanEdit);if(!row)return;
   if(![...clientSel.options].some(o=>o.value===row.client_id)){searchBox.value='';searchBox.oninput()}
   clientSel.value=row.client_id;
   workspace.querySelector('#yeIbanValue').value=row.iban;
   workspace.querySelector('#yeIbanHolder').value=row.intestatario||'';
   workspace.querySelector('#yeIbanBank').value=row.banca||'';
   workspace.querySelector('#yeIbanRef').value=row.causale||'';
   form.scrollIntoView({behavior:'smooth',block:'start'});
   toast('Dati caricati nel modulo: salva per sostituire l\'IBAN attivo.');
  });
  return;
}
if(section==='users'){await yeAdmUsersSection(workspace);return}
 if(section==='deposits'||section==='balances'){
  const users=await adminRpc('admin_list_users');
  const options=users.map(u=>'<option value="'+esc(u.user_id)+'">'+esc(u.email||u.display_name||u.user_id)+'</option>').join('');
  const form=`<div class="divider"></div><h3>Nuova operazione amministrativa</h3><p class="small">Puoi creare richieste di deposito oppure registrare accrediti e addebiti contabili interni. Gli accrediti interni modificano il saldo e sono tracciati, ma non certificano un pagamento esterno.</p><form id="yeEntryForm"><label>Utente</label><select name="user" required><option value="">Seleziona utente</option>${options}</select><label>Operazione</label><select name="kind" required><option value="deposit_request">Richiesta deposito (senza accredito)</option><option value="internal_deposit">Deposito interno sul conto (registra entrata e aggiorna saldo)</option><option value="manual_credit">Rettifica positiva saldo interno</option><option value="manual_debit">Addebito interno sul conto (aggiorna saldo)</option></select><label>Valuta</label><select name="currency">${yeAssetOptions()}</select><label>Importo</label><input name="amount" type="number" min="0.0000000001" step="any" required><div id="yeEntryTxHashWrap" hidden><label for="yeEntryTxHash">Hash della transazione (facoltativo)</label><input id="yeEntryTxHash" name="tx_hash" autocomplete="off" spellcheck="false" placeholder="Es. 0x… oppure hash della transazione on-chain"></div><label>Provenienza dichiarata (non verificata)</label><input name="source" maxlength="200" placeholder="Es. pratica interna, bonifico dichiarato, wallet dichiarato"><label>Data e ora dichiarate (solo riferimento, non data contabile)</label><input name="reported_at" type="datetime-local"><label>Riferimento esterno / pratica</label><input name="reference" maxlength="160" placeholder="Identificativo pratica o documento"><label>Motivazione e giustificativo</label><textarea name="reason" minlength="8" maxlength="500" required placeholder="Motivazione verificabile dell’operazione"></textarea><button class="primary" type="submit">Registra operazione</button></form><div class="divider"></div><h3>Registro delle operazioni amministrative</h3><div id="yeEntries">Caricamento registro…</div>`;
  let existing='';
  if(section==='balances')existing='<p class="small">I saldi aggiornati sono visibili nella sezione Utenti e conti.</p>';
  if(section==='balances')view('Saldi',existing+form);
  else{if(activeAdminSection!==section||!workspace.isConnected)return;workspace.innerHTML='<div id="yeAdmDepHost" style="margin-bottom:16px"><section class="card yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento richieste di coordinate…</section></div><div id="yeAdmReqHost"><section class="card yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento richieste…</section></div><section class="card mt">'+form.replace('<div class="divider"></div>','')+'</section>';yeAdmDepCard(workspace.querySelector('#yeAdmDepHost'))}
  const f=workspace.querySelector('#yeEntryForm');f.onsubmit=adminPostEntry;
  const syncTxHash=()=>{f.querySelector('#yeEntryTxHashWrap').hidden=!(f.elements.currency.value!=='EUR'&&['deposit_request','internal_deposit'].includes(f.elements.kind.value))};
  f.addEventListener('change',syncTxHash);syncTxHash();
  const target=workspace.querySelector('#yeEntries');
  if(section==='deposits'){await yeAdmRequestsCard(workspace.querySelector('#yeAdmReqHost'),section);if(activeAdminSection!==section||!target.isConnected)return}
  try {const rows=await adminRpc('ye_admin_list_entries');if(!target.isConnected)return;target.innerHTML=adminTable(rows,[['Data',r=>adminCell(adminDate(r.created_at))],['Utente',r=>adminCell(r.user_id)],['Tipo',r=>adminCell(r.kind)],['Importo',r=>adminAmount(r)],['Stato',r=>adminCell(r.status)],['Provenienza dichiarata',r=>adminCell(r.reported_source)],['Data dichiarata',r=>adminCell(r.reported_at?adminDate(r.reported_at):'—')],['Hash',r=>adminCell(r.tx_hash||'—')],['Motivazione',r=>adminCell(r.reason)]]);}catch(err){target.textContent='Registro non installato: esegui prima supabase/ADMIN_OPERATIONS.sql. '+(err.message||'')}
  return;
 }
 if(section==='settings'){
  const info='<p class="small">Configurazione operativa. Le chiavi e le credenziali non devono essere esposte nel browser.</p><p>Dominio: '+esc(location.hostname)+'</p><p>Autenticazione: Supabase Auth</p><p>Invio email: verificare Resend nelle impostazioni SMTP di Supabase.</p><p>Le modifiche sensibili devono essere eseguite dal pannello del servizio, non dal codice pubblico.</p>';
  const bs=await sb.from('site_badge_settings').select('*').eq('id',1).maybeSingle();
  if(bs.error){
   const code=bs.error.code||'';
   const msg=(code==='42P01'||code==='PGRST205'||/does not exist|schema cache/i.test(bs.error.message||''))
    ?'<p class="small">⚠ Riquadro messaggi dei Mercati: per attivare testo personalizzato, dati societari e soglia utenti va eseguito, una sola volta, lo script <strong>supabase/badge_mercati.sql</strong> nel SQL Editor di Supabase. Nel frattempo il riquadro mostra solo i messaggi di base.</p>'
    :'<p class="small">⚠ Impostazioni del riquadro non disponibili: '+esc(bs.error.message)+'</p>';
   view('Impostazioni sito',info+'<div class="divider"></div>'+msg);yeAdmDeviceCard(workspace);return;
  }
  const r=bs.data||{};
  const chk=(k,label)=>'<label class="ye-set-chk"><input type="checkbox" id="bs_'+k+'" '+(r[k]!==false?'checked':'')+'> '+label+'</label>';
  const txt=(k,label,ph)=>'<label for="bs_'+k+'">'+label+'</label><input id="bs_'+k+'" value="'+esc(r[k]||'')+'" maxlength="140" placeholder="'+esc(ph)+'" autocomplete="off">';
  view('Impostazioni sito',info+'<div class="divider"></div><h3>Riquadro messaggi del pannello Mercati</h3><p class="small">I messaggi con l\'interruttore spento o senza dati non compaiono. Nessun valore è inserito dal sistema.</p><form id="yeBadgeSettings">'
   +'<label for="bs_fixed_text">Testo del messaggio fisso</label><input id="bs_fixed_text" value="'+esc(r.fixed_text||'')+'" maxlength="90" autocomplete="off">'
   +'<div class="ye-set-grid">'+chk('fixed_enabled','Messaggio fisso')+chk('coins_enabled','Numero di monete')+chk('deposits_enabled','Depositi disponibili')+chk('phone_enabled','Verifica telefono')+chk('support_enabled','Assistenza via chat')+chk('users_enabled','Utenti attivi (soglia dal database)')+chk('company_enabled','Dati societari')+'</div>'
   +'<div class="divider"></div><h3>Dati societari del riquadro</h3><p class="small">Il messaggio compare solo se ragione sociale, partita IVA e sede sono tutti compilati.</p>'
   +txt('company_name','Ragione sociale','es. Società S.r.l.')+txt('company_vat','Partita IVA','solo cifre')+txt('company_seat','Sede','Città (Prov.)')+txt('company_reg','Numero di iscrizione o autorizzazione (facoltativo)','es. iscrizione OAM n. …')
   +'<div class="mt"><button class="primary" type="submit">Salva impostazioni</button></div></form>');
  yeAdmDeviceCard(workspace);
  const form=workspace.querySelector('#yeBadgeSettings');
  form.onsubmit=async e=>{
   e.preventDefault();const b=form.querySelector('[type=submit]');b.disabled=true;
   const g=id=>workspace.querySelector('#bs_'+id);
   try{
    const upd=await sb.from('site_badge_settings').update({
     fixed_text:g('fixed_text').value.trim()||'Servizio disponibile in tutta Italia',
     fixed_enabled:g('fixed_enabled').checked,coins_enabled:g('coins_enabled').checked,deposits_enabled:g('deposits_enabled').checked,
     phone_enabled:g('phone_enabled').checked,support_enabled:g('support_enabled').checked,users_enabled:g('users_enabled').checked,company_enabled:g('company_enabled').checked,
     company_name:g('company_name').value.trim()||null,company_vat:g('company_vat').value.trim()||null,company_seat:g('company_seat').value.trim()||null,company_reg:g('company_reg').value.trim()||null
    }).eq('id',1);
    if(upd.error)throw upd.error;
    toast('Impostazioni del riquadro salvate.');
    yeLoadBadgeData();
   }catch(err){adminErr(err)}finally{b.disabled=false}
  };
  return;
 }
 if(section==='history'){
  const data=await yeAdmHistory();
  if(activeAdminSection!==section||!workspace.isConnected)return;
  workspace.innerHTML='<section class="card"><div class="yeadm-card-head"><h3>Registro attività</h3><span class="small">Solo lettura · '+data.events.length+' eventi registrati</span></div><div id="yeAdmHist"></div></section>';
  yeAdmHistoryView(workspace.querySelector('#yeAdmHist'),data);return;
 }
 if(section==='crypto'){
  // Prezzi del server (ye_prices), aggiornati ogni minuto dal server: nessun aggiornamento dal browser.
  view('Crypto e cambi','<p class="small">Prezzi del server usati per conversioni e controvalori, aggiornati automaticamente ogni minuto. Nessuna conversione o ordine viene eseguito da questa pagina.</p><div id="yeAdmPrices">'+yeAdmPriceTable()+'</div>');yeAttachQueue(section);return;
 }
 const [users,operations]=await Promise.all([adminRpc('admin_list_users'),adminRpc('admin_list_all_operations',{p_status:null})]);
 const names=new Map(users.map(u=>[u.user_id,u.email||u.display_name||u.user_id]));
 const enriched=operations.map(r=>({...r,email:names.get(r.user_id)||r.user_id}));
 if(section==='deposits'){
  const rows=enriched.filter(r=>r.operation_type==='deposit');view('Depositi','<p class="small">Richieste di deposito registrate. Nessun accredito è confermato senza riconciliazione effettiva.</p>'+adminTools(rows,'depositi')+'<div data-admin-results="depositi">'+adminTable(rows,adminOperationColumns)+'</div>');adminBindTools(workspace,rows,'depositi',adminOperationColumns);return;
 }
 if(section==='withdrawals'){
  if(activeAdminSection!==section||!workspace.isConnected)return;
  workspace.innerHTML='<div id="yeAdmWdMode" style="margin-bottom:16px"></div><div id="yeAdmReqHost"><section class="card yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento richieste…</section></div><section class="card mt">'+`<h3>Crea richiesta di prelievo</h3><p class="small">La richiesta prenota il saldo, ma non invia fondi esterni.</p><form id="adminCreateForm"><label for="adminCreateUser">Utente</label><select id="adminCreateUser" required><option value="">— Seleziona —</option>${users.map(u=>`<option value="${esc(u.user_id)}">${esc(u.email||u.user_id)}</option>`).join('')}</select><label for="adminCurrency">Valuta</label><select id="adminCurrency">${yeAssetOptions({withdrawal:true})}</select><label for="adminAmount">Importo</label><input id="adminAmount" type="number" min="0.000000000001" step="any" required><label for="adminDestinationType">Destinazione</label><select id="adminDestinationType"><option value="bank">IBAN bancario</option><option value="crypto">Indirizzo crypto</option></select><label for="adminDestinationAddress">IBAN / indirizzo</label><input id="adminDestinationAddress" maxlength="256" required><label for="adminDestinationNetwork">Rete crypto (se applicabile)</label><input id="adminDestinationNetwork" maxlength="80"><label for="adminDestinationName">Destinatario</label><input id="adminDestinationName" maxlength="120"><label for="adminOperationDate">Data e ora</label><input id="adminOperationDate" type="datetime-local" required><label for="adminNotes">Note</label><textarea id="adminNotes" maxlength="2000"></textarea><div class="mt"><button class="primary" type="submit">Crea richiesta</button></div></form>`+'</section>';
  workspace.querySelector('#adminCreateForm').addEventListener('submit',adminCreate);workspace.querySelector('#adminOperationDate').value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
  yeAdmWdModeCard(workspace.querySelector('#yeAdmWdMode'));
  await yeAdmRequestsCard(workspace.querySelector('#yeAdmReqHost'),section);return;
 }
 if(section==='transactions'){
  const accountUsers=users.map(u=>'<option value="'+esc(u.user_id)+'">'+esc(u.email||u.user_id)+'</option>').join('');
  const transferForm=`<h3>Trasferimento interno tra conti esistenti</h3><p class="small">Trasferisce solo saldi interni, senza simulare un pagamento esterno. Entrambi i conti devono avere wallet nella stessa valuta. Operazione definitiva, registrata con audit.</p><form id="yeInternalTransfer"><label>Conto di origine</label><select name="from" required><option value="">Seleziona</option>${accountUsers}</select><label>Conto destinatario</label><select name="to" required><option value="">Seleziona</option>${accountUsers}</select><label>Asset</label><select name="currency">${yeAssetOptions()}</select><label>Importo</label><input name="amount" type="number" min="0.0000000001" step="any" required><label>Motivazione</label><textarea name="reason" minlength="8" maxlength="500" required></textarea><button class="primary" type="submit">Esegui trasferimento interno</button></form><div class="divider"></div>`;
  let internalRows=[];try{internalRows=await adminRpc('ye_admin_list_transfers')}catch(e){}
  view('Transazioni',transferForm+'<h3>Trasferimenti interni contabilizzati</h3>'+adminTable(internalRows,[['Data registrazione',r=>adminCell(adminDate(r.created_at))],['Da',r=>adminCell(r.from_user_id)],['A',r=>adminCell(r.to_user_id)],['Asset',r=>adminCell(r.currency)],['Importo',r=>adminAmount(r)],['Motivo',r=>adminCell(r.reason)]])+'<div class="divider"></div><h3>Richieste operative</h3><p class="small">I movimenti contabilizzati non sono modificabili: eventuali correzioni richiedono un nuovo movimento tracciato.</p><label for="adminStatus">Filtra per stato</label><select id="adminStatus"><option value="">Tutte</option>'+Object.entries(adminStatusLabels).map(([v,l])=>'<option value="'+v+'">'+esc(l)+'</option>').join('')+'</select><div id="adminTransactionTable" class="mt">'+adminTable(enriched,adminOperationColumns)+'</div>');
  workspace.querySelector('#yeInternalTransfer').onsubmit=adminInternalTransfer;
  workspace.querySelector('#adminStatus').onchange=e=>{const filtered=e.target.value?enriched.filter(r=>r.status===e.target.value):enriched;workspace.querySelector('#adminTransactionTable').innerHTML=adminTable(filtered,adminOperationColumns)};yeAttachQueue(section);return;
 }
 if(section==='transactions_disabled'){
  view('Transazioni','<p class="small">Elenco delle richieste operative registrate nel database.</p><label for="adminStatus">Filtra per stato</label><select id="adminStatus"><option value="">Tutte</option>'+Object.entries(adminStatusLabels).map(([v,l])=>'<option value="'+v+'">'+esc(l)+'</option>').join('')+'</select><div id="adminTransactionTable" class="mt">'+adminTable(enriched,adminOperationColumns)+'</div>');workspace.querySelector('#adminStatus').onchange=e=>{const filtered=e.target.value?enriched.filter(r=>r.status===e.target.value):enriched;workspace.querySelector('#adminTransactionTable').innerHTML=adminTable(filtered,adminOperationColumns)};return;
 }
 }catch(e){adminErr(e);view('Errore caricamento','<div class="yeadm-alert" role="alert"><strong>Impossibile caricare la sezione '+esc(adminSectionLabel(section))+'.</strong><br><span class="small">'+esc(e.message||String(e))+'</span></div><button type="button" class="secondary-btn" data-admin-retry="'+esc(section)+'">Riprova</button>')}
 finally{if(activeAdminSection===section){workspace.removeAttribute('aria-busy');if(section!=='overview')yeAdmRefreshCounts(true)}}
}
document.addEventListener('click',event=>{const button=event.target.closest('[data-admin-section]');if(button){if(button.closest('.yeadm-nav')&&button.dataset.adminSection==='users')adminSelectedUser=null;adminSelectSection(button.dataset.adminSection)}const retry=event.target.closest('[data-admin-retry]');if(retry)adminSelectSection(retry.dataset.adminRetry)});
async function loadAdmin(){if(!session||!isAdmin||location.hash.slice(1).split('?')[0]!=='admin')return;yeAdmDepBell();const requested=new URLSearchParams(location.hash.split('?')[1]||'').get('section');const workspace=$('adminWorkspace');if(workspace)await adminSelectSection(adminSections.includes(requested)?requested:activeAdminSection)}
window.adminSelectSection=adminSelectSection;
async function adminPostEntry(event){
 event.preventDefault();if(!isAdmin||!session)return;
 const f=event.currentTarget,button=f.querySelector('button[type="submit"]');
 const v=n=>f.elements[n].value.trim();const amount=Number(v('amount'));
 if(!Number.isFinite(amount)||amount<=0||amount>1e9){toast('Importo non valido');return}
 const kind=v('kind');
 if(kind!=='deposit_request'&&!confirm('Questa rettifica modificherà immediatamente il saldo interno. Hai verificato la documentazione e le autorizzazioni?'))return;
 if(kind==='deposit_request'&&!v('reference')){toast('Inserisci il riferimento della richiesta');return}
 const txEl=f.elements.tx_hash,txHash=txEl&&!txEl.closest('[hidden]')?txEl.value.trim():'';
 button.disabled=true;
 try{await adminRpc('ye_admin_create_entry',{p_user_id:v('user'),p_currency:v('currency'),p_amount:amount,p_kind:kind,p_reason:v('reason'),p_reference:v('reference')||null,p_idempotency_key:crypto.randomUUID(),p_source:v('source')||null,p_reported_at:v('reported_at')?new Date(v('reported_at')).toISOString():null,p_tx_hash:txHash||null});toast(kind==='deposit_request'?'Richiesta registrata in attesa; saldo invariato.':kind==='internal_deposit'?'Deposito interno registrato nello storico e saldo aggiornato.':'Movimento contabile interno registrato e saldo aggiornato.');await loadPrivate();await adminSelectSection(activeAdminSection)}catch(err){adminErr(err)}finally{button.disabled=false}
}
async function adminInternalTransfer(event){
 event.preventDefault();if(!isAdmin||!session)return;
 const f=event.currentTarget,v=n=>f.elements[n].value.trim(),amount=Number(v('amount'));
 if(v('from')===v('to')){toast('Origine e destinatario devono essere diversi');return}
 if(!Number.isFinite(amount)||amount<=0){toast('Importo non valido');return}
 if(!confirm('Confermi il trasferimento definitivo di saldo INTERNO tra i due conti? Non corrisponde a un pagamento esterno.'))return;
 const button=f.querySelector('button[type=submit]');button.disabled=true;
 try{await adminRpc('ye_admin_internal_transfer',{p_from:v('from'),p_to:v('to'),p_currency:v('currency'),p_amount:amount,p_reason:v('reason'),p_idempotency_key:crypto.randomUUID()});toast('Trasferimento interno registrato');await loadPrivate();await adminSelectSection('transactions')}catch(e){adminErr(e)}finally{button.disabled=false}
}
async function adminInviteUser(event){
 event.preventDefault();if(!isAdmin||!sb)return;
 const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
 const email=form.elements.email.value.trim().toLowerCase(),name=form.elements.name.value.trim(),phone=form.elements.phone.value.trim();
 if(!email||!name||phone&&!/^\+[1-9]\d{7,14}$/.test(phone)){toast('Controlla nome, email e telefono internazionale.');return}
 button.disabled=true;
 try{
  const {data:auth,error:sessionError}=await sb.auth.getSession();if(sessionError||!auth?.session?.access_token)throw new Error('Sessione scaduta: accedi di nuovo.');
  const {data,error}=await sb.functions.invoke('admin-invite-user',{body:{email,name,phone:phone||null},headers:{Authorization:'Bearer '+auth.session.access_token}});
  if(error)throw error;if(!data?.ok)throw new Error(data?.error||'Creazione non confermata');
  toast('Account creato, email non verificata. Il cliente deve usare Accesso OTP.');yeAdmDirCache=null;yeAdmAccountsCache=null;await adminSelectSection('users');
 }catch(err){adminErr(err)}finally{button.disabled=false}
}
async function adminCreate(e){
 e.preventDefault();if(!isAdmin)return;
 const form=e.currentTarget,button=form.querySelector('button[type=submit]'),val=id=>form.querySelector('#'+id).value.trim();
 const amount=Number(val('adminAmount')),currency=val('adminCurrency'),type=val('adminDestinationType');
 if(!Number.isFinite(amount)||amount<=0){toast('Importo non valido');return}
 if(currency!=='EUR'&&!['BTC','ETH','USDT'].includes(currency)){toast('Prelievo non configurato per questa valuta.');return}
 if(type==='bank'&&currency!=='EUR'){toast('Per IBAN seleziona EUR');return}
 if(type==='crypto'&&currency==='EUR'){toast('Per indirizzi crypto seleziona BTC, ETH o USDT');return}
 if(!confirm('Creare una richiesta in attesa e prenotare il saldo dell’utente? Non sarà inviato alcun pagamento esterno.'))return;
 button.disabled=true;
 try{await adminRpc('admin_create_withdrawal',{p_user_id:val('adminCreateUser'),p_currency:currency,p_amount:amount,p_destination_type:type,p_destination_address:val('adminDestinationAddress'),p_destination_network:val('adminDestinationNetwork')||null,p_destination_name:val('adminDestinationName')||null,p_operation_date:new Date(val('adminOperationDate')).toISOString(),p_idempotency_key:crypto.randomUUID(),p_admin_notes:val('adminNotes')||null});toast('Richiesta creata e saldo prenotato. Nessun invio esterno effettuato.');await loadPrivate();await loadAdmin()}
 catch(err){adminErr(err)}finally{button.disabled=false}
}
const pages={dashboard:['Panoramica',dashboard],markets:['Mercati',markets],wallet:['Portafoglio',()=>window.YEWallet?YEWallet.html():'<p class="yc-empty">—</p>'],activity:['Attività',activityPage],security:['Sicurezza e impostazioni',security],admin:['Amministrazione',adminPage],kyc:['Verifica identità',()=>window.YEKyc?YEKyc.html():'<p class="yc-empty">—</p>']};
function route(){if(!session||!yeAccountReady)return;if(window.YEDevice&&YEDevice.blocked())return;let page=location.hash.slice(1).split('?')[0];if(page==='admin'&&adminChecked&&!isAdmin)window.history.replaceState(null,'',location.pathname+location.search+'#dashboard');let openSupport=false;if(page==='support'){/* Assistenza: pannello laterale sopra la pagina corrente, che non viene ridisegnata. */const keep=ycPage&&$('pageContent').childElementCount;window.history.replaceState(null,'',location.pathname+location.search+(keep&&ycHash?ycHash:'#dashboard'));if(keep){ycOpenSupport();return}page='dashboard';openSupport=true}ycCloseDrawer();let key=pages[page]&&(page!=='admin'||isAdmin)?page:'dashboard';/* KYC obbligatorio non approvato: la verifica prende il posto della Panoramica operativa. */const kycSwap=key==='dashboard'&&!!window.YEKyc&&YEKyc.blocked();if(kycSwap)key='kyc';ycPage=key;ycHash=location.hash||'#'+key;$('pageTitle').textContent=pages[key][0];$('breadcrumb').textContent=pages[key][0].toUpperCase();ycNavMark(kycSwap?'dashboard':key);if(window.YEChart)YEChart.destroy();if(window.YEWallet)YEWallet.unmount();if(window.YESec)YESec.unmount();if(window.YEKyc)YEKyc.unmount();$('pageContent').innerHTML=pages[key][1]();bindPage();if(key==='activity')activity();if(key==='admin')loadAdmin();if(key==='dashboard'){if(window.YEChart)YEChart.show('yeTvMain',assets.find(a=>a.id===mainAsset)||assets.find(a=>a.ohlc&&a.kraken));yeTrendLoad();yeTickerInit()}if(key==='markets')ycMktAfter();if(key==='wallet'&&window.YEWallet)YEWallet.mount();if(key==='security'&&window.YESec)YESec.mount();if(window.YEKyc){if(key==='kyc')YEKyc.mount();YEKyc.applyLock()}if(openSupport)ycOpenSupport()}window.addEventListener('hashchange',route);
function bindPage(){yeBindMarkets();yeBindBadge();yeRenderHeat();document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',()=>action(b.dataset.action)));document.querySelectorAll('[data-trade]').forEach(b=>b.addEventListener('click',()=>{selected=b.dataset.trade;if(location.hash!=='#markets')location.hash='markets';else route()}));$('refreshMarkets')?.addEventListener('click',()=>fetchQuotes(true));$('yeOpenSupport')?.addEventListener('click',()=>yeOpenSupport());$('yeOpenSupportSecondary')?.addEventListener('click',()=>yeOpenSupport());document.querySelectorAll('[data-support-topic]').forEach(b=>b.addEventListener('click',()=>yeOpenSupport(b.dataset.supportTopic)));$('tradeAsset')?.addEventListener('change',e=>{selected=e.target.value;route()});ycBindMarkets();ycBindActivity()}
const YEOps_OPEN={swap:'openConvert',withdraw:'openWithdraw',deposit:'openDeposit'};
// Prezzo server per i moduli operativi; variazione 24h indicativa.
function yeMarketOf(sym){const a=assets.find(x=>x.symbol===sym),it=a&&q(a);if(!it)return null;const p=window.YEPrices?YEPrices.rate(sym):null,v=it.yeBaseline24h>0&&p>0?(p/it.yeBaseline24h-1)*100:it.price_change_percentage_24h==null?null:Number(it.price_change_percentage_24h);return{price:p>0?p:null,pct:Number.isFinite(v)?v:null}}
// Saldi per i moduli operativi: balance è il totale del wallet, locked_balance la parte riservata ai prelievi in attesa.
if(window.YEOps)YEOps.init({sb,toast,balance:s=>balance(s),locked:s=>Number(wallet(s)?.locked_balance||0),available:s=>balance(s)-Number(wallet(s)?.locked_balance||0),
 refresh:async()=>{await loadPrivate();if(session)route()},goActivity:()=>{if(location.hash==='#activity')route();else location.hash='activity'},
 profileName:()=>profile?.display_name||'',depositAssets:()=>['EUR',...assets.map(a=>a.symbol)],
 wallets:()=>wallets,coin:c=>assets.find(a=>a.symbol===c)||null,coinIcon,market:yeMarketOf});
// Pagina Portafoglio: ye-portafoglio.js (window.YEWallet), dati reali iniettati come per YEOps.
if(window.YEWallet)YEWallet.init({sb,toast,uid:()=>session?.user?.id||null,wallets:()=>wallets,assets,quote:a=>q(a),reloadWallets:loadPrivate,openOp:(t,c)=>ycOp(t,c),
 typeLabel:ycTypeLabel,status:ycStatus,date:ycDate,coinIcon,createdAt:()=>profile?.created_at||session?.user?.created_at||null,
 depositAssets:()=>['EUR',...assets.map(a=>a.symbol)]});
// Sicurezza e impostazioni: ye-sicurezza.js (window.YESec), solo funzioni Supabase Auth già disponibili.
const yeAccountPreferences=window.YEPreferences&&YEPreferences.create({sb,currentUser:()=>session?.user||null,setUser:u=>{if(session&&u)session={...session,user:u}}});
window.addEventListener('ye:languagechange',e=>{
 if(session&&yeAccountPreferences&&e.detail?.saveAccount!==false)yeAccountPreferences.update({language:e.detail.language}).catch(err=>{console.warn('Lingua non salvata',err);toast('Preferenze non salvate: '+(err.message||'riprova più tardi'))});
});
// Valuta scelta dal selettore in intestazione: stessa chiave ye_preferences della scheda Preferenze.
window.addEventListener('ye:currencychange',e=>{
 if(session&&yeAccountPreferences&&e.detail?.saveAccount)yeAccountPreferences.update({currency:e.detail.currency}).catch(err=>{console.warn('Valuta non salvata',err);toast('Preferenze non salvate: '+(err.message||'riprova più tardi'))});
});
if(window.YESec)YESec.init({sb,toast,user:()=>session?.user||null,setUser:u=>{if(session&&u)session={...session,user:u}},updatePreferences:(patch,extra)=>yeAccountPreferences.update(patch,extra),profileName:()=>profile?.display_name||'',
 passwordReset,phoneVerification:phone=>phoneVerification(phone),openSupport:()=>{location.hash='support'},openKyc:()=>{location.hash='kyc'}});
// YEPrices resta la fonte delle operazioni; YELivePrices è solo indicativo.
if(window.YEPrices){
 YEPrices.init({sb});
 if(window.YELivePrices){YELivePrices.init({server:YEPrices,assets});YELivePrices.onChange(changes=>{yeSyncQuotes(changes);yeMarketDirty=true});yeSyncQuotes()}
 else YEPrices.onChange(changes=>{yeSyncQuotes(changes);yeMarketDirty=true});
 YEPrices.onChange(()=>{const el=$('yeAdmPrices');if(el)el.innerHTML=yeAdmPriceTable()});
}
// Verifica dell'identità (KYC): ye-kyc.js (window.YEKyc); il blocco vero resta nel database.
if(window.YEKyc)YEKyc.init({sb,toast,isAdmin:()=>isAdmin,page:()=>ycPage,rerender:()=>route(),dialog:o=>yeAdmDialog(o)});
// Verifica del dispositivo: ye-dispositivo.js (window.YEDevice); il controllo vero è nel database e in ye-device-2fa.
if(window.YEDevice)YEDevice.init({sb,toast,email:()=>session?.user?.email||null,exit:()=>exit(),rerender:()=>route()});
function action(type){
 if(type==='password'){passwordReset();return}
 if(type==='phone'){phoneVerification();return}
 if(['deposit','withdraw','transfer','swap','buy','sell'].includes(type)){openOperation(type);return}
}
function openOperation(type,preset){
 // Converti, Preleva e Deposita: moduli automatici di ye-operazioni.js (funzioni del database).
 // Nessun ritorno al vecchio modulo: se ye-operazioni.js non è caricato si avvisa e basta.
 if(window.YEKyc&&YEKyc.guard())return;
 if(YEOps_OPEN[type]){if(window.YEOps)YEOps[YEOps_OPEN[type]](preset);else toast('Funzione non disponibile: ricarica la pagina.');return}
 const title={deposit:'Deposito',withdraw:'Prelievo',transfer:'Trasferimento interno',swap:'Conversione',buy:'Acquisto asset',sell:'Vendita asset'}[type];
 const overlay=document.createElement('div');overlay.className='modal-overlay';
 const currencies=yeAssetOptions();
 const field=(label,html)=>'<label>'+label+html+'</label>';
 const currency=field('Valuta','<select name="currency">'+currencies+'</select>')+(type==='transfer'?'<div class="yc-row" data-transfer-asset aria-live="polite"></div>':'');
 const amount=field('Importo','<input name="amount" type="number" min="0.00000001" step="any" required placeholder="0,00">');
 const common=field('Riferimento / causale','<input name="reference" maxlength="150" placeholder="Riferimento operazione">');
 const destination=type==='transfer'?field('ID destinatario YoungExchange','<input name="recipient" required placeholder="UUID del conto destinatario">'):type==='withdraw'?field('Destinazione del prelievo','<input name="destination" required placeholder="IBAN o indirizzo destinazione">'):'';
 const swap=type==='swap'||type==='buy'||type==='sell'?field('Asset desiderato','<select name="target">'+currencies+'</select>'):'';
 const disclaimer=type==='transfer'?'Il trasferimento tra conti YoungExchange viene registrato solo dopo la conferma del server.':type==='withdraw'?'Il prelievo viene inviato all’amministrazione per approvazione; l’approvazione non equivale all’invio esterno.':'Inserisci i dati per una richiesta di operazione. Il prezzo indicativo non costituisce un’esecuzione.';
 overlay.innerHTML='<div class="modal ye-operation" role="dialog" aria-modal="true" aria-label="'+esc(title)+'"><button class="modal-close" aria-label="Chiudi">×</button><div class="eyebrow">YOUNGEXCHANGE / OPERAZIONI</div><h3>'+esc(title)+'</h3><p id="yeOperationIntro">'+esc(disclaimer)+'</p><form id="yeOperationForm">'+currency+amount+destination+swap+common+'<div class="notice" id="yeOperationStatus" role="status">I dati saranno verificati prima della registrazione.</div><button class="primary full mt" type="submit">'+(type==='transfer'?'Conferma trasferimento interno':'Invia richiesta')+'</button></form></div>';
 document.body.append(overlay);overlay.querySelector('.modal-close').onclick=()=>overlay.remove();
overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove()});
 if(type==='transfer'){
  const select=overlay.querySelector('[name="currency"]'),preview=overlay.querySelector('[data-transfer-asset]');
  const update=()=>{preview.innerHTML=yeTransferAssetPreview(select.value)};
  select.addEventListener('change',update);update();
 }
 const form=overlay.querySelector('form');form.onsubmit=async e=>{e.preventDefault();const submit=form.querySelector('[type=submit]');const status=overlay.querySelector('#yeOperationStatus');const data=new FormData(form);const amount=Number(data.get('amount'));if(!Number.isFinite(amount)||amount<=0){status.textContent='Inserisci un importo valido.';return}if(!sb||!session){status.textContent='Accedi al tuo conto per procedere.';return}
 submit.disabled=true;status.textContent='Verifica e registrazione in corso…';try{
 let result;
 if(type==='transfer'){
 result=await sb.rpc('ye_client_transfer',{p_to:data.get('recipient').trim(),p_currency:data.get('currency'),p_amount:amount,p_reference:data.get('reference')||'',p_idempotency_key:crypto.randomUUID()});
 }else{
 result=await sb.rpc('ye_client_create_request',{p_kind:type,p_currency:data.get('currency'),p_amount:amount,p_destination:data.get('destination')||'',p_target:data.get('target')||'',p_reference:data.get('reference')||'',p_idempotency_key:crypto.randomUUID()});
 }
 if(result.error)throw result.error;
 status.textContent=type==='transfer'?'Trasferimento interno contabilizzato. Riferimento: '+result.data:'Richiesta registrata. Riferimento: '+result.data;
 await loadPrivate();setTimeout(()=>{overlay.remove();route()},1200);
 }catch(err){status.textContent='Operazione non registrata: '+(err.message||String(err));submit.disabled=false;if(window.YEKyc&&YEKyc.isKycError(err))YEKyc.onKycError();if(window.YEDevice&&YEDevice.isDeviceError(err)){if(window.YEI18N)status.textContent=YEI18N.t('dvRequired');YEDevice.onDeviceError()}}
 };
}
async function phoneVerification(initialPhone){
  if(!sb||!session){toast('Accedi al conto per verificare il telefono.');return}
  const overlay=document.createElement('div');overlay.className='modal-overlay';
  overlay.innerHTML=`<div class="modal" role="dialog" aria-modal="true" aria-labelledby="phoneTitle"><button class="modal-close" type="button" aria-label="Chiudi">×</button><div class="eyebrow">SICUREZZA ACCOUNT</div><h3 id="phoneTitle">Verifica telefonica</h3><p id="phoneHelp">Inserisci il numero in formato internazionale, ad esempio +39 seguito dal tuo numero.</p><form id="phoneStartForm"><label for="phoneNumber">Numero di telefono</label><input id="phoneNumber" type="tel" inputmode="tel" autocomplete="tel" placeholder="+39…" required maxlength="20"><div class="mt"><button class="primary full" type="submit">Invia codice SMS</button></div></form><form id="phoneOtpForm" hidden><label for="phoneOtp">Codice ricevuto via SMS</label><input id="phoneOtp" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="6 cifre" required><div class="mt"><button class="primary full" type="submit">Conferma codice</button></div><button class="secondary-btn" id="phoneRestart" type="button">Cambia numero</button></form><p id="phoneError" role="alert" class="small" aria-live="polite"></p></div>`;
  document.body.append(overlay);
  if(initialPhone)overlay.querySelector('#phoneNumber').value=initialPhone;
  const close=()=>overlay.remove();overlay.querySelector('.modal-close').onclick=close;overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
  const start=overlay.querySelector('#phoneStartForm'),otp=overlay.querySelector('#phoneOtpForm'),err=overlay.querySelector('#phoneError'),help=overlay.querySelector('#phoneHelp');
  const errorText=e=>{err.textContent=e?.message||'Operazione non riuscita. Riprova.'};
  start.addEventListener('submit',async e=>{e.preventDefault();err.textContent='';const phone=overlay.querySelector('#phoneNumber').value.replace(/[\s()-]/g,'');if(!/^\+[1-9]\d{7,14}$/.test(phone)){err.textContent='Usa il formato internazionale, ad esempio +39 seguito dal numero.';return}const btn=start.querySelector('button[type=submit]');btn.disabled=true;try{const {data:authData,error:sessionError}=await sb.auth.getSession();if(sessionError)throw sessionError;if(!authData?.session){throw new Error('Sessione Supabase scaduta o assente. Esci dal conto, accedi nuovamente e riprova.')}session=authData.session;const {error}=await sb.auth.updateUser({phone});if(error)throw error;start.hidden=true;otp.hidden=false;help.textContent='Inserisci il codice SMS ricevuto per confermare il numero '+phone.replace(/.(?=.{3})/g,'•')+'.';overlay.querySelector('#phoneOtp').focus()}catch(ex){errorText(ex)}finally{btn.disabled=false}});
  otp.addEventListener('submit',async e=>{e.preventDefault();err.textContent='';const token=overlay.querySelector('#phoneOtp').value.trim();if(!/^\d{6}$/.test(token)){err.textContent='Inserisci il codice di 6 cifre.';return}const btn=otp.querySelector('button[type=submit]');btn.disabled=true;try{const phone=overlay.querySelector('#phoneNumber').value.replace(/[\s()-]/g,'');const {data:authData,error:sessionError}=await sb.auth.getSession();if(sessionError)throw sessionError;if(!authData?.session)throw new Error('Sessione scaduta. Accedi nuovamente.');const {error}=await sb.auth.verifyOtp({phone,token,type:'phone_change'});if(error)throw error;const {data:{user},error:userError}=await sb.auth.getUser();if(userError)throw userError;if(session&&user)session={...session,user};close();toast('Numero di telefono verificato correttamente.');route()}catch(ex){errorText(ex)}finally{btn.disabled=false}});
  overlay.querySelector('#phoneRestart').onclick=()=>{err.textContent='';overlay.querySelector('#phoneOtp').value='';otp.hidden=true;start.hidden=false;help.textContent='Inserisci il numero in formato internazionale, ad esempio +39 seguito dal tuo numero.'};
}
async function passwordReset(){if(!sb||!session?.user.email)return;const {error}=await sb.auth.resetPasswordForEmail(session.user.email,{redirectTo:yeResetPasswordUrl()});toast(error?'Errore: '+error.message:'Se l’indirizzo è registrato, riceverai un’email con il link.')}
if(!document.getElementById('ye-chart-style')){const s=document.createElement('style');s.id='ye-chart-style';s.textContent="[data-ye-price],[data-ye-change]{transition:color .15s ease}.positive{color:#19e68c}.negative{color:#ff5c5c}\n/* YoungExchange | grafici professionali */\n.ye-chart-tooltip{position:absolute;z-index:4;pointer-events:none;padding:10px 13px;border:1px solid #326d50;border-radius:11px;background:#102b20;color:#eafff2;box-shadow:0 12px 30px #0008;font:600 12px 'DM Sans',sans-serif;white-space:nowrap}\n.ye-chart-tooltip[hidden]{display:none!important}\n.ye-candle-tip{position:absolute;z-index:5;pointer-events:none;max-width:calc(100% - 12px);padding:9px 12px;border:1px solid #357456;border-radius:8px;background:#0b2019ee;color:#e6fff1;box-shadow:0 8px 28px #0008;font:600 11px system-ui,sans-serif;white-space:normal}\n.ye-candle-tip[hidden]{display:none!important}\n.chart{height:285px;cursor:crosshair;touch-action:pan-y}\n.chart-tall{height:390px}\n@media(max-width:600px){.chart{height:240px}.chart-tall{height:300px}}\n";document.head.appendChild(s)}
// Grafici YoungExchange: serie storica reale CoinGecko (7 giorni) e ultimo prezzo live separato.
// Candlestick OHLC REALI da Kraken; nessuna candela sintetica.
const yeOhlcPair=id=>assets.find(a=>a.id===id)?.ohlc||null;
const yeOhlcCache=new Map();
const yeOhlcInFlight=new Map();
function yeCandlePrice(v){return yeMoney(v,{min:2,max:Math.abs(yeToDisp(v))<1?5:2})}
async function yeGetOhlc(assetId){
 const pair=yeOhlcPair(assetId);if(!pair)throw Error('Mercato OHLC non disponibile per questo asset');
 const saved=yeOhlcCache.get(assetId);if(saved&&Date.now()-saved.at<60000)return saved.data;
 if(yeOhlcInFlight.has(assetId))return yeOhlcInFlight.get(assetId);
 const job=(async()=>{
  const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),9000);
  try{
   const r=await fetch('https://api.kraken.com/0/public/OHLC?pair='+encodeURIComponent(pair)+'&interval=60',{signal:ctrl.signal,cache:'no-store'});
   if(!r.ok)throw Error('HTTP '+r.status);
   const json=await r.json();if(json.error?.length)throw Error(json.error.join('; '));
   const key=Object.keys(json.result||{}).find(k=>k!=='last');if(!key)throw Error('Serie OHLC assente');
   const rows=json.result[key].map(x=>({t:Number(x[0])*1000,o:Number(x[1]),h:Number(x[2]),l:Number(x[3]),c:Number(x[4]),v:Number(x[6])})).filter(x=>[x.t,x.o,x.h,x.l,x.c,x.v].every(Number.isFinite)&&x.o>0&&x.h>=Math.max(x.o,x.c)&&x.l<=Math.min(x.o,x.c));
   // Ultima candela Kraken in formazione: e' valida ma non chiusa, indicata nell'interfaccia.
   if(rows.length<10)throw Error('Dati insufficienti');
   const data=rows.slice(-96);yeOhlcCache.set(assetId,{at:Date.now(),data});return data;
  }finally{clearTimeout(timer)}
 })();yeOhlcInFlight.set(assetId,job);try{return await job}finally{yeOhlcInFlight.delete(assetId)}
}
function yeUpdateFooterLive(){const el=$('yeFooterQuotes');if(!el)return;const s=yeServerState(),live=!!(s&&s.live);el.textContent=!s||s.text==='Caricamento mercati'||s.text==='Dati di mercato in aggiornamento'?'Quotazioni in aggiornamento':live?'Quotazioni in tempo reale':'Quotazioni in ritardo';el.classList.toggle('ye-live',live)}
setInterval(yeUpdateFooterLive,2000);
function yeChartControls(id){return `<div class="ye-chart-controls" data-chart="${id}"><div class="ye-timeframes">${[['1','1m'],['5','5m'],['15','15m'],['30','30m'],['60','1H'],['240','4H'],['1440','1G']].map(([v,l])=>`<button type="button" data-interval="${v}" class="${v==='60'?'is-on':''}">${l}</button>`).join('')}</div><div class="ye-chart-tools"><button type="button" data-ma="toggle" class="is-on" title="Mostra/nascondi media mobile">MA20</button><button type="button" data-cross="1" class="is-on" title="Mirino e valori candela">⊕</button><button type="button" data-zoom="in" title="Ingrandisci">＋</button><button type="button" data-zoom="out" title="Riduci">－</button><button type="button" data-live="1">● LIVE</button><button type="button" data-fullscreen="1" title="Schermo intero">⛶</button></div></div>`}
function yeMarketTitle(){const el=$('yeMarketChartTitle');if(el)el.textContent=(assets.find(a=>a.id===selected)?.name||'Asset')+' · grafico a candele'}
const yeChartState=new Map();
async function yeLoadChartRows(assetId,interval){
 const pair=yeOhlcPair(assetId);if(!pair)throw Error('Candele non disponibili per questo asset');
 const key=assetId+':'+interval, saved=yeOhlcCache.get(key);
 if(saved&&Date.now()-saved.at<45000)return saved.data;
 const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),11000);
 try{
  const res=await fetch('https://api.kraken.com/0/public/OHLC?pair='+encodeURIComponent(pair)+'&interval='+interval,{signal:ctrl.signal,cache:'no-store'});
  if(!res.ok)throw Error('HTTP '+res.status);
  const json=await res.json();if(json.error?.length)throw Error(json.error.join(', '));
  const keyName=Object.keys(json.result||{}).find(k=>k!=='last');if(!keyName)throw Error('OHLC non disponibili');
  const data=json.result[keyName].map(x=>({t:Number(x[0])*1000,o:Number(x[1]),h:Number(x[2]),l:Number(x[3]),c:Number(x[4]),v:Number(x[6])})).filter(x=>[x.t,x.o,x.h,x.l,x.c,x.v].every(Number.isFinite)&&x.o>0&&x.h>=Math.max(x.o,x.c)&&x.l<=Math.min(x.o,x.c));
  if(data.length<10)throw Error('Storico insufficiente');yeOhlcCache.set(key,{at:Date.now(),data});return data;
 }finally{clearTimeout(timeout)}
}
function draw(id,assetId){
 const canvas=$(id);if(!canvas)return;
 if(canvas._yeChartCleanup)canvas._yeChartCleanup();
 const host=canvas.parentElement,bar=canvas.closest('.ye-pro-chart, .card')?.querySelector(`.ye-chart-controls[data-chart="${id}"]`);
 const old=yeChartState.get(id),state={assetId,interval:old?.interval||60,ma:old?.ma!==false,visible:old?.visible||80,end:0,hover:-1,cross:old?.cross!==false,rows:[],drag:null,serial:(old?.serial||0)+1};
 yeChartState.set(id,state);
 if(bar){bar.querySelectorAll('[data-interval]').forEach(b=>b.classList.toggle('is-on',Number(b.dataset.interval)===state.interval));bar.querySelector('[data-ma]')?.classList.toggle('is-on',state.ma)}
 host.style.position='relative';let tip=host.querySelector('.ye-candle-tip');if(!tip){tip=document.createElement('div');tip.className='ye-candle-tip';tip.hidden=true;host.appendChild(tip)}
 const L=16,R=96,T=22,B=32;
 const render=()=>{
  if(!canvas.isConnected)return;
  const W=canvas.clientWidth,H=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);if(W<150||H<120)return;
  const pixelW=Math.round(W*dpr),pixelH=Math.round(H*dpr);if(canvas.width!==pixelW)canvas.width=pixelW;if(canvas.height!==pixelH)canvas.height=pixelH;const c=canvas.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,W,H);
  if(!state.rows.length){c.fillStyle='#92b4a5';c.font='13px sans-serif';c.fillText('Caricamento candele reali…',18,35);return}
  const all=state.rows,amount=Math.min(state.visible,all.length),end=Math.max(amount,Math.min(all.length,state.end||all.length)),start=Math.max(0,end-amount),rows=all.slice(start,end),plotW=W-L-R,volH=Math.max(40,H*.19),priceBottom=H-B-volH-16,priceH=priceBottom-T;
  const low=Math.min(...rows.map(r=>r.l)),high=Math.max(...rows.map(r=>r.h)),pad=Math.max((high-low)*.09,high*.0005),lo=low-pad,hi=high+pad,py=v=>T+(hi-v)/(hi-lo)*priceH,cw=plotW/rows.length,bw=Math.max(1.5,Math.min(13,cw*.67));
  c.font='11px system-ui';c.textBaseline='middle';
  for(let i=0;i<5;i++){const y=T+priceH*i/4,value=hi-(hi-lo)*i/4;c.strokeStyle='#416a5748';c.setLineDash([2,5]);c.beginPath();c.moveTo(L,y);c.lineTo(W-R+6,y);c.stroke();c.setLineDash([]);c.fillStyle='#9ebbaa';c.textAlign='right';c.fillText(yeCandlePrice(value),W-4,y)}
  for(let i=0;i<=4;i++){const x=L+plotW*i/4;c.strokeStyle='#3a604a25';c.beginPath();c.moveTo(x,T);c.lineTo(x,H-B);c.stroke();const r=rows[Math.min(rows.length-1,Math.round((rows.length-1)*i/4))];c.fillStyle='#9ebbaa';c.textAlign='center';c.textBaseline='bottom';c.fillText(yeDate(r.t,{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}),x,H-4);c.textBaseline='middle'}
  const maxVol=Math.max(1,...rows.map(r=>r.v));rows.forEach((r,i)=>{const x=L+(i+.5)*cw,up=r.c>=r.o,color=up?'#31e5a4':'#ff7185';c.fillStyle=up?'#31e5a455':'#ff718555';const vh=r.v/maxVol*volH;c.fillRect(x-bw/2,H-B-vh,bw,Math.max(1,vh));c.strokeStyle=color;c.lineWidth=1.15;c.beginPath();c.moveTo(x,py(r.h));c.lineTo(x,py(r.l));c.stroke();c.fillStyle=color;c.fillRect(x-bw/2,py(Math.max(r.o,r.c)),bw,Math.max(1,py(Math.min(r.o,r.c))-py(Math.max(r.o,r.c))))});
  if(state.ma){c.beginPath();let first=true;for(let i=0;i<rows.length;i++){const globalIndex=start+i;if(globalIndex<19)continue;let sum=0;for(let j=globalIndex-19;j<=globalIndex;j++)sum+=all[j].c;const x=L+(i+.5)*cw,y=py(sum/20);if(first){c.moveTo(x,y);first=false}else c.lineTo(x,y)}c.strokeStyle='#f5c95f';c.lineWidth=1.8;c.stroke()}
  const current=Number(quotes[assetId]?.current_price);if(Number.isFinite(current)&&current>=lo&&current<=hi){c.strokeStyle='#33e5a57a';c.setLineDash([5,5]);c.beginPath();c.moveTo(L,py(current));c.lineTo(W-R,py(current));c.stroke();c.setLineDash([])}
  if(state.cross&&state.hover>=start&&state.hover<end){const i=state.hover-start,x=L+(i+.5)*cw,r=all[state.hover];c.strokeStyle='#d7f9e6a0';c.setLineDash([3,4]);c.beginPath();c.moveTo(x,T);c.lineTo(x,H-B);c.stroke();c.setLineDash([]);tip.hidden=false;tip.textContent=yeDate(r.t,{dateStyle:'short',timeStyle:'medium'})+' · O '+yeCandlePrice(r.o)+' · H '+yeCandlePrice(r.h)+' · L '+yeCandlePrice(r.l)+' · C '+yeCandlePrice(r.c)+' · Vol '+r.v.toLocaleString(window.YEI18N?.locale?.()||'it-IT',{maximumFractionDigits:3})}else tip.hidden=true;
  const summary=$(id==='mainChart'?'yeChartSummaryMain':'yeChartSummaryMarket');if(summary&&rows.length){const last=rows.at(-1),first=rows[0],delta=(last.c/first.o-1)*100;const fields=[['Apertura',yeCandlePrice(last.o)],['Massimo',yeCandlePrice(last.h)],['Minimo',yeCandlePrice(last.l)],['Chiusura',yeCandlePrice(last.c)],['Variazione intervallo',(delta>=0?'+':'')+delta.toFixed(2)+'%'],['Volume',last.v.toLocaleString(window.YEI18N?.locale?.()||'it-IT',{maximumFractionDigits:3})]];summary.innerHTML=fields.map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('');}const mainPrice=$('yeChartPriceMain');if(mainPrice&&id==='mainChart'){const q=Number(quotes[state.assetId]?.current_price);if(Number.isFinite(q)&&q>0)mainPrice.textContent=yeCandlePrice(q)}const info=host.querySelector('.ye-chart-info');if(info)info.textContent=state.end&&state.end<all.length?'Storico · trascina per navigare':'Ultime candele · trascina per esplorare';
 };
 const load=async()=>{const request=++state.serial;state.rows=[];render();try{const data=await yeLoadChartRows(assetId,state.interval);if(yeChartState.get(id)!==state||request!==state.serial)return;state.rows=data;state.end=data.length;state.visible=Math.min(state.visible,data.length);render()}catch(err){if(yeChartState.get(id)!==state||request!==state.serial)return;const c=canvas.getContext('2d');c.clearRect(0,0,canvas.width,canvas.height);c.fillStyle='#f4b7a9';c.font='13px sans-serif';c.fillText(('Dati OHLC non disponibili: '+err.message).slice(0,95),15,35)}};
 const locate=e=>{const rect=canvas.getBoundingClientRect(),n=Math.min(state.visible,state.rows.length),end=Math.max(n,Math.min(state.rows.length,state.end||state.rows.length));return Math.max(end-n,Math.min(end-1,end-n+Math.floor((e.clientX-rect.left-L)/Math.max(1,rect.width-L-R)*n)))};
 const down=e=>{if(!state.rows.length)return;state.drag={x:e.clientX,end:state.end};canvas.style.cursor='grabbing';canvas.setPointerCapture?.(e.pointerId)};
 let scheduled=false;const schedule=()=>{if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;render()})};
 const move=e=>{if(state.drag){const delta=Math.round((e.clientX-state.drag.x)/Math.max(1,(canvas.clientWidth-L-R)/state.visible));state.end=Math.max(Math.min(state.visible,state.rows.length),Math.min(state.rows.length,state.drag.end-delta));state.hover=-1}else state.hover=locate(e);schedule()};
 const up=()=>{state.drag=null;canvas.style.cursor='crosshair'};const leave=()=>{if(!state.drag){state.hover=-1;schedule()}};
 const wheel=e=>{if(!state.rows.length)return;e.preventDefault();state.visible=Math.max(12,Math.min(state.rows.length,state.visible+(e.deltaY>0?10:-10)));state.end=Math.max(state.visible,Math.min(state.rows.length,state.end));render()};
 const click=e=>{const b=e.target.closest('button');if(!b||!bar.contains(b))return;if(b.dataset.interval){const n=Number(b.dataset.interval);if(n!==state.interval){state.interval=n;bar.querySelectorAll('[data-interval]').forEach(x=>x.classList.toggle('is-on',x===b));load()}}else if(b.dataset.ma){state.ma=!state.ma;b.classList.toggle('is-on',state.ma);render()}else if(b.dataset.cross){state.cross=!state.cross;b.classList.toggle('is-on',state.cross);render()}else if(b.dataset.zoom){if(!state.rows.length)return;state.visible=Math.max(12,Math.min(state.rows.length,state.visible+(b.dataset.zoom==='in'?-12:12)));render()}else if(b.dataset.live){state.end=state.rows.length;load()}else if(b.dataset.fullscreen){const panel=canvas.closest('.card');if(document.fullscreenElement)document.exitFullscreen?.();else panel?.requestFullscreen?.()}};
 canvas.style.touchAction='pan-y';canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);canvas.addEventListener('pointerleave',leave);canvas.addEventListener('wheel',wheel,{passive:false});bar?.addEventListener('click',click);window.addEventListener('resize',render);
 canvas._yeChartCleanup=()=>{canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',up);canvas.removeEventListener('pointerleave',leave);canvas.removeEventListener('wheel',wheel);bar?.removeEventListener('click',click);window.removeEventListener('resize',render)};
 const refresh=setInterval(async()=>{if(!canvas.isConnected){clearInterval(refresh);return}if(document.hidden||state.drag)return;try{const data=await yeLoadChartRows(assetId,state.interval);if(yeChartState.get(id)!==state)return;const atEnd=state.end>=state.rows.length;state.rows=data;if(atEnd)state.end=data.length;schedule()}catch(e){}},15000);const previousCleanup=canvas._yeChartCleanup;canvas._yeChartCleanup=()=>{clearInterval(refresh);previousCleanup()};canvas._yeCandle={assetId,paint:render};load();
}
function drawSparkFallback(id,assetId){
 const canvas=$(id);if(!canvas)return;
 const item=quotes[assetId],raw=item?.sparkline_in_7d?.price;
 const values=Array.isArray(raw)?raw.map(Number).filter(Number.isFinite):[];
 const old=canvas._yeChartCleanup;if(old)old();
 const host=canvas.parentElement;
 let tip=host.querySelector('.ye-chart-tooltip');
 if(!tip){host.style.position='relative';tip=document.createElement('div');tip.className='ye-chart-tooltip';tip.hidden=true;host.appendChild(tip)}
 const priceFormat=n=>yeMoney(n,{min:2,max:Math.abs(yeToDisp(n))<1?5:2});
 if(values.length<2){const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#9ab3a5';ctx.font='13px sans-serif';ctx.fillText('Storico non disponibile: attendi i dati di mercato.',18,40);return}
 let hover=-1;
 const render=()=>{
  if(!canvas.isConnected)return;
  const dpr=Math.min(window.devicePixelRatio||1,3),w=canvas.clientWidth,h=canvas.clientHeight;
  if(w<50||h<80)return;
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);
  const left=14,right=84,top=23,bottom=32,pw=Math.max(10,w-left-right),ph=h-top-bottom;
  const current=Number(quotes[assetId]?.current_price);
  // L'ultimo tick live e' distinto dai punti storici; non inventare candele o intervalli.
  const live=Number.isFinite(current)&&current>0?current:values.at(-1);
  const min=Math.min(...values,live),max=Math.max(...values,live),margin=(max-min||max*.005||1)*.14;
  const lo=min-margin,hi=max+margin,scale=hi-lo||1;
  const xy=(v,i)=>[left+(i/(values.length-1))*pw,top+(hi-v)/scale*ph];
  const points=values.map(xy);const y=v=>top+(hi-v)/scale*ph;
  ctx.font='11px DM Sans, sans-serif';ctx.textBaseline='middle';
  for(let i=0;i<5;i++){
   const value=lo+(hi-lo)*(4-i)/4,yy=y(value);
   ctx.strokeStyle='rgba(113,160,137,.16)';ctx.lineWidth=1;ctx.setLineDash([3,5]);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(w-right+9,yy);ctx.stroke();ctx.setLineDash([]);
   ctx.fillStyle='#8eab9a';ctx.textAlign='right';ctx.fillText(priceFormat(value),w-5,yy);
  }
  const start=Date.now()-7*86400000;
  ctx.textAlign='center';ctx.fillStyle='#8eab9a';ctx.textBaseline='bottom';
  for(let i=0;i<=4;i++){const x=left+pw*i/4;const dt=new Date(start+7*86400000*i/4);ctx.fillText(yeDate(dt,{day:'2-digit',month:'short'}),x,h-4)}
  const up=values.at(-1)>=values[0],stroke=up?'#38e5a3':'#f37d87';
  const fill=ctx.createLinearGradient(0,top,0,h-bottom);fill.addColorStop(0,up?'rgba(56,229,163,.25)':'rgba(243,125,135,.20)');fill.addColorStop(1,'rgba(56,229,163,0)');
  ctx.beginPath();points.forEach(([x,yy],i)=>i?ctx.lineTo(x,yy):ctx.moveTo(x,yy));ctx.lineTo(points.at(-1)[0],h-bottom);ctx.lineTo(left,h-bottom);ctx.closePath();ctx.fillStyle=fill;ctx.fill();
  ctx.beginPath();points.forEach(([x,yy],i)=>i?ctx.lineTo(x,yy):ctx.moveTo(x,yy));ctx.lineWidth=2.6;ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle=stroke;ctx.shadowColor=stroke;ctx.shadowBlur=9;ctx.stroke();ctx.shadowBlur=0;
  // Prezzo live corrente: indicatore tratteggiato, non parte della serie storica.
  const ly=y(live);ctx.setLineDash([5,5]);ctx.strokeStyle='rgba(56,229,163,.5)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,ly);ctx.lineTo(w-right+9,ly);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle='#38e5a3';ctx.beginPath();ctx.arc(w-right+9,ly,4,0,Math.PI*2);ctx.fill();
  if(hover>=0){const i=Math.min(values.length-1,hover),[x,yy]=points[i];ctx.setLineDash([4,4]);ctx.strokeStyle='rgba(232,255,242,.45)';ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,h-bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=stroke;ctx.beginPath();ctx.arc(x,yy,5,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#0c2118';ctx.lineWidth=2;ctx.stroke()}
 };
 const move=e=>{const r=canvas.getBoundingClientRect(),x=e.clientX-r.left;hover=Math.max(0,Math.min(values.length-1,Math.round((x-14)/Math.max(1,r.width-98)*(values.length-1))));const date=new Date(Date.now()-7*86400000+hover/(values.length-1)*7*86400000);tip.textContent=yeDate(date,{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+priceFormat(values[hover]);tip.hidden=false;tip.style.left=Math.max(10,Math.min(r.width-170,x+12))+'px';tip.style.top='44px';render()};
 const leave=()=>{hover=-1;tip.hidden=true;render()};
 canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerleave',leave);
 window.addEventListener('resize',render);
 canvas._yeChartCleanup=()=>{canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerleave',leave);window.removeEventListener('resize',render)};
 requestAnimationFrame(render);
}

async function init(){if(yeRecoveryRedirect)return;const yeEntry=new URLSearchParams(location.search).get('ye');if(yeEntry==='forgot'||yeEntry==='password-updated'){const q=new URLSearchParams(location.search);q.delete('ye');window.history.replaceState(null,'',location.pathname+(q.toString()?'?'+q:'')+location.hash)}if(!sb){$('authNote').textContent='Per attivare l’accesso inserisci la Publishable Key nel file config.js.';if(window.YE_LOGIN)YE_LOGIN.show();return}const {data:{session:s},error}=await sb.auth.getSession();if(error)toast(error.message);if(s)await enter(s);else{if(window.YE_LOGIN)YE_LOGIN.show();if(yeEntry==='forgot')yeForgotOpen();else if(yeEntry==='password-updated'){authMode('login');authOk('errEmail','Password aggiornata: accedi con la nuova password.')}}sb.auth.onAuthStateChange((event,newSession)=>{if(event==='SIGNED_OUT'){if(mode!=='recovery')exit()}else if(event==='PASSWORD_RECOVERY'){session=null;$('appScreen').hidden=true;$('authScreen').hidden=false;if(window.YE_LOGIN)YE_LOGIN.show();authMode('recovery');toast('Inserisci una nuova password per completare il recupero.');}else if(event==='SIGNED_IN'&&newSession&&!session&&mode!=='recovery')setTimeout(()=>enter(newSession),0)});setInterval(()=>{if(session&&!document.hidden)fetchQuotes()},60000)}init();
})();
