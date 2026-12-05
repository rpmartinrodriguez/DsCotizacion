const $=id=>document.getElementById('p-'+id);
const validPortalToken=t=>/^[a-f0-9]{64}$/.test(t||'')||/^w\.DS-[A-F0-9]{24}\.[a-f0-9]{64}$/.test(t||'');
const isCheckoutToken=t=>/^c\.[a-f0-9]{64}$/.test(t||'');
let checkoutOnly=false,token=location.hash.slice(1);const mpTest=location.hostname==='deploy-preview-35--dulce-app.netlify.app',mpLive=location.hostname==='dulce-app.netlify.app',mpAvailable=mpTest||mpLive;if(mpAvailable&&!token&&new URLSearchParams(location.search).has('mpReturn')){try{const saved=sessionStorage.getItem('ds-club-mp-card');if(isCheckoutToken(saved)){const plan=sessionStorage.getItem('ds-club-mp-plan');if(plan&&/^[A-Za-z0-9_-]{1,100}$/.test(plan)){token=saved;checkoutOnly=true;history.replaceState(null,'',location.pathname+'?plan='+encodeURIComponent(plan)+'&mpReturn=1');}}else if(validPortalToken(saved)){token=saved;history.replaceState(null,'',location.pathname+(token.startsWith('w.')?'?club=1':'')+'#'+token);}}catch{}}const publicEntry=!token,walletEntry=token.startsWith('w.');
const params=new URLSearchParams(location.search);const selectedPlan=params.get('plan');const catalogEntry=params.get('club')==='1'&&!selectedPlan;let offer=null,registeredCard=false,currentRequest=null,mpState=null,mpError='',mpChecking=false,offerError='',mpSubmitting=false;
if(mpTest){$('test-banner').hidden=false;$('back-web').hidden=true;}if(mpAvailable&&selectedPlan)$('register-submit').textContent='Continuar a la contratación';
if(mpLive){$('mp-test').querySelector('h3').textContent='Contratación mensual';$('mp-test').querySelector('p').textContent='Débito mensual automático. Podés cancelar la renovación cuando quieras; conservás el período abonado.';$('mp-email').parentElement.firstChild.textContent='Correo electrónico del comprador';$('mp-consent').parentElement.lastChild.textContent=' Confirmo el plan, su importe y el débito mensual automático.';}
const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const status=t=>{$('status').textContent=t;};
const dateParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
$('birthdate').max=dateParts.year+'-'+dateParts.month+'-'+dateParts.day;
let walletUrl='',walletReady=false,preparing=false,catalog=null,catalogBusy=false,activeClub=false;
async function api(action,data={}){
 const r=await fetch('/.netlify/functions/fidelizacion',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,...data})});
 const j=await r.json();if(!r.ok||!j.ok)throw Object.assign(Error(j.message||'No se pudo completar.'),{status:r.status});return j;
}
function error(e){status(e.message);if(e.status===410){$('card').hidden=true;$('register').hidden=true;$('new').hidden=false;walletUrl='';walletReady=false;}}
function show(d){
 registeredCard=d.state==='registered';activeClub=d.club?.status==='active';currentRequest=d.clubRequest||null;renderOffer();if(mpAvailable&&registeredCard)loadMp().catch(()=>{});
 const club=$('club');club.replaceChildren();club.hidden=!d.club;if(d.club){const add=(tag,t)=>{const n=document.createElement(tag);n.textContent=t;club.append(n);};add('small','CLUB DULCE SALL');add('strong',d.club.name);add('p',d.club.status==='active'?'Membresía vigente hasta '+new Date(d.club.endAt).toLocaleDateString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'}):'Membresía no vigente');for(const b of d.club.benefits||[])add('p',b.type&&b.type!=='product'?b.label+(b.conditions?' · '+b.conditions:''):b.label+' · '+b.remaining+'/'+b.limit+' disponibles');}
 const p=d.program||{goal:10,reward:'',mode:'purchase',minimum:0,perAmount:1000},n=d.stamps||0;
 $('client').textContent=d.name||'';$('stamps').textContent=n+' / '+p.goal+' sellos';$('purchases').textContent=(d.purchaseCount||0)+' compras';
 $('dots').style.setProperty('--stamp-cols',String(p.goal<=6?p.goal:5));$('dots').replaceChildren();for(let i=0;i<p.goal;i++){const x=document.createElement('span');x.textContent=i<n?'✓':'';x.className=i<n?'filled':'';$('dots').append(x);}
 $('progress').textContent=n>=p.goal?'¡Objetivo alcanzado!'+(p.reward?' · '+p.reward:''):'Te faltan '+(p.goal-n)+' sellos'+(p.reward?' para '+p.reward:'.');
 $('rule').textContent=(p.mode==='amount'?'Un sello cada $'+p.perAmount.toLocaleString('es-AR'):'Un sello por compra')+(p.minimum?' · mínimo $'+p.minimum.toLocaleString('es-AR'):'');
 const latest=d.latestNotice;$('latest').hidden=!latest;if(latest){$('latest-title').textContent=latest.title;$('latest-message').textContent=latest.message;$('latest-date').textContent=new Date(latest.at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});}
 const coupons=$('coupons');coupons.replaceChildren();coupons.hidden=!(d.coupons||[]).length;for(const c of d.coupons||[]){const a=document.createElement('article');a.className='loyal-coupon';for(const [tag,value] of [['small','CUPÓN PERSONAL · UN CANJE'],['strong',c.title],['p',c.message],['small','Válido hasta '+new Date(c.expiresAt).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'})]]){const el=document.createElement(tag);el.textContent=value;a.append(el);}coupons.append(a);}
 const registered=d.state==='registered';document.body.classList.toggle('loyal-registered',registered);$('register').hidden=registered;$('card').hidden=!registered;walletReady=d.googleReady===true;$('apple').hidden=d.appleReady!==true;$('apple-status').textContent=d.appleReady?'Apple Wallet disponible para iPhone.':'Apple Wallet: pendiente de habilitación.';$('google').hidden=walletEntry||!walletReady;$('optout').hidden=walletEntry||!d.consent;if(walletEntry){$('apple').hidden=true;$('apple-status').hidden=true;$('wallet-status').hidden=true;$('private-note').textContent='Accediste desde tu tarjeta de Google Wallet. Este enlace es personal: no lo compartas.';}renderCatalog();status(registered?(mpAvailable&&selectedPlan&&d.club?.status!=='active'?'Datos registrados. Falta autorizar tu suscripción.':'¡Tu tarjeta está lista!'):'Completá tus datos para obtener tu tarjeta.');if(registered&&!walletReady)$('wallet-status').textContent='Tu tarjeta digital ya está generada. Google Wallet todavía no está habilitada.';
}
async function prepareWallet(){
 if(walletEntry||!walletReady||walletUrl||preparing)return;
 preparing=true;$('google').disabled=true;$('wallet-status').textContent='Preparando tu tarjeta para Google Wallet…';
 try{const d=await api('google-link'),u=new URL(d.url);if(u.origin!=='https://pay.google.com'||!u.pathname.startsWith('/gp/v/save/'))throw Error('Enlace inválido.');walletUrl=u.href;$('wallet-status').textContent='Ya podés guardar tu tarjeta en Google Wallet.';}
 catch(e){if(e.status===410){error(e);return;}$('wallet-status').textContent='Tu registro está guardado. '+e.message+' Podés reintentar con el botón.';}
 finally{preparing=false;$('google').disabled=false;}
}
async function load(){show(await api('invite-status'));if(!$('card').hidden)await prepareWallet();}
async function run(b,fn){if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){error(e);}finally{b.disabled=false;}}
$('register').onsubmit=e=>{e.preventDefault();run(e.submitter||$('register').querySelector('button'),async()=>{if(publicEntry&&!token)token=randomToken();const d=await api(publicEntry?'public-register':'register',{name:$('name').value,phone:$('phone').value,birthdate:$('birthdate').value,dni:$('dni').value,accept:$('accept').checked,consent:$('consent').checked});if(publicEntry)history.replaceState(null,'',location.pathname+location.search+'#'+token);show(d);await prepareWallet();});};
$('google').onclick=async()=>{try{show(await api('invite-status'));if($('card').hidden)return;if(!walletUrl)await prepareWallet();if(walletUrl)location.assign(walletUrl);}catch(e){error(e);}};
$('optout').onclick=()=>run($('optout'),async()=>{await api('opt-out');await load();status('Ya no recibirás promociones desde nuestro sistema.');});
$('apple').onclick=()=>{if($('apple').hidden||!token)return;const form=document.createElement('form');form.method='POST';form.action='/.netlify/functions/apple-wallet-issue';const field=document.createElement('input');field.type='hidden';field.name='token';field.value=token;form.append(field);document.body.append(form);form.submit();};
$('refresh').onclick=()=>run($('refresh'),load);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('card').hidden)load().catch(error);});
if(checkoutOnly){registeredCard=true;$('register').hidden=true;status('Consultando la contratación…');}else if(publicEntry&&!selectedPlan&&new URLSearchParams(location.search).has('club')){status('No se encontró el acceso personal. Volvé a abrir el enlace desde tu tarjeta de Google Wallet.');}else if(publicEntry){$('register').hidden=Boolean(mpAvailable&&selectedPlan);status(mpAvailable&&selectedPlan?'Ingresá tu DNI para continuar.':selectedPlan?'Completá tus datos para solicitar la membresía.':'Completá tus datos para obtener tu tarjeta.');}else if(validPortalToken(token))load().catch(error);else status('Enlace privado inválido.');

function renderCatalog(){
 const panel=$('club-catalog');panel.hidden=!mpAvailable||!registeredCard;if(panel.hidden)return;document.body.classList.toggle('club-catalog-entry',catalogEntry&&!activeClub);
 $('catalog-title').textContent=activeClub?'Tu membresía Club Dulce Sall':'Descubrí el Club Dulce Sall';
 $('catalog-intro').textContent=activeClub?'Consultá tu vigencia y gestioná la renovación desde esta misma página.':'Elegí un plan y conservá tu tarjeta y todos tus sellos.';
 $('catalog-back').hidden=!selectedPlan;$('catalog-back').href=location.pathname+'?club=1#'+token;
 const list=$('catalog-list');list.replaceChildren();$('catalog-retry').hidden=true;
 if(activeClub){$('catalog-status').textContent='Los beneficios y el estado de tu suscripción se muestran en esta página.';return;}
 if(!catalog){if(!catalogBusy)void loadCatalog();return;}
 $('catalog-status').textContent=!catalog.length?'No hay planes configurados por el momento.':catalog.some(p=>p.active===false)?'Los planes pausados se muestran como no disponibles; administración puede habilitarlos.':'';
 for(const p of catalog){
  const card=document.createElement('article');card.className='club-plan';
  const title=document.createElement('h3');title.textContent=p.name;
  const price=document.createElement('strong');price.className='club-price';price.textContent=(p.priceCents/100).toLocaleString('es-AR',{style:'currency',currency:'ARS'})+' / mes';
  const benefits=document.createElement('ul');for(const b of p.benefits||[]){const li=document.createElement('li');li.textContent=b;benefits.append(li);}
  const link=document.createElement('a');link.className='action';link.textContent='Elegir '+p.name;link.href=location.pathname+'?club=1&plan='+encodeURIComponent(p.id)+'#'+token;
  if(p.active===false){const unavailable=document.createElement('p');unavailable.className='loyal-muted';unavailable.textContent='Próximamente · Plan no habilitado';card.append(title,price,benefits,unavailable);}else{card.append(title,price,benefits,link);}list.append(card);
 }
}
async function loadCatalog(){
 if(catalogBusy)return;catalogBusy=true;$('catalog-status').textContent='Consultando planes…';
 try{const r=await fetch('/.netlify/functions/club-plans?catalog=1',{cache:'no-store'}),d=await r.json();if(!r.ok||!d.ok||!Array.isArray(d.plans))throw Error('No se pudieron consultar los planes.');catalog=Array.isArray(d.catalog)?d.catalog:d.plans;renderCatalog();}
 catch(e){$('catalog-status').textContent=e.message;$('catalog-retry').hidden=false;}
 finally{catalogBusy=false;}
}
$('catalog-retry').onclick=()=>loadCatalog();
function renderOffer(){
 if(!selectedPlan)return;
 $('offer').hidden=false;
 $('existing').hidden=registeredCard||!publicEntry||!mpAvailable||!offer;
 $('request').hidden=mpAvailable||!registeredCard||!offer;
 if(mpAvailable){$('offer-note').textContent='Débito mensual automático mediante Mercado Pago. Los beneficios se activan únicamente después de confirmar el pago'+(mpTest?' de prueba.':'.');}
 if(!offer){$('mp-test').hidden=true;$('request-status').textContent=offerError||'Consultando plan…';return;}
 $('offer-name').textContent=offer.name;
 $('offer-price').textContent=(offer.priceCents/100).toLocaleString('es-AR',{style:'currency',currency:'ARS'})+(mpAvailable?' / mes':' / '+offer.periodDays+' días');
 $('offer-benefits').replaceChildren();
 for(const b of offer.benefits||[]){const li=document.createElement('li');li.textContent=b;$('offer-benefits').append(li);}
 const pending=currentRequest?.planId===offer.id&&currentRequest?.priceCents===offer.priceCents;
 if(mpAvailable){renderMpOffer();return;}
 $('request').hidden=!registeredCard||pending;
 $('request-status').textContent=pending?'Solicitud recibida. Acercate al local para confirmar el pago. Tus beneficios todavía no están activos.':registeredCard?'Confirmá tu solicitud para que podamos gestionarla en el local.':'Registrate o usá tu tarjeta existente para continuar.';
}
async function loadOffer(){
 if(!selectedPlan)return;
 $('offer').hidden=false;$('request-status').textContent='Consultando plan…';
 try{
  const r=await fetch('/.netlify/functions/club-plans',{cache:'no-store'}),d=await r.json();
  if(!r.ok||!d.ok)throw Error('No pudimos consultar el plan.');
  offer=d.plans.find(p=>p.id===selectedPlan)||null;
  if(!offer)throw Error('Este plan ya no está disponible. Podés volver a la web y elegir otro.');
  offerError='';renderOffer();
 }catch(e){offer=null;offerError=e.message;renderOffer();}
}
$('request').onclick=()=>run($('request'),async()=>{
 if(mpAvailable||!registeredCard||!offer)return;
 try{const d=await api('club-request',{planId:offer.id,expectedCents:offer.priceCents,confirm:true});currentRequest=d.clubRequest;renderOffer();}
 catch(e){await loadOffer();$('request-status').textContent=e.message;}
});
let pendingIdentity=null;
function resetIdentity(){
 pendingIdentity=null;token='';$('existing-form').hidden=false;$('existing-confirm').hidden=true;$('existing-change').hidden=true;$('register').hidden=true;$('dni').readOnly=false;$('existing-result').textContent='';$('existing-name').textContent='';$('existing-dni').focus();
}
$('existing-back').onclick=resetIdentity;
$('existing-change').onclick=resetIdentity;
$('existing-form').onsubmit=async e=>{
 e.preventDefault();const b=$('existing-open');if(b.disabled||!offer)return;b.disabled=true;pendingIdentity=null;$('existing-result').textContent='Buscando tu tarjeta…';
 try{
  const dni=$('existing-dni').value.trim(),d=await mpApi('identify',{dni});
  $('existing-result').textContent='';$('existing-form').hidden=true;
  if(d.found===false){$('dni').value=dni;$('dni').readOnly=true;$('register').hidden=false;$('existing-change').hidden=false;$('existing-result').textContent='Todavía no tenés tarjeta. Completá tu registro una sola vez.';status('Creá tu tarjeta para continuar con el Club.');$('name').focus();return;}
  if(d.found!==true||!isCheckoutToken(d.token))throw Error('No se pudo identificar la tarjeta.');
  pendingIdentity=d.token;$('existing-name').textContent=d.displayName||'Cliente registrado';$('existing-confirm').hidden=false;$('existing-yes').focus();
 }catch(e){$('existing-form').hidden=false;$('existing-result').textContent=e.message;}finally{b.disabled=false;}
};
$('existing-yes').onclick=async()=>{
 if(!pendingIdentity)return;
 token=pendingIdentity;pendingIdentity=null;checkoutOnly=true;registeredCard=true;$('register').hidden=true;$('existing-form').reset();$('existing').hidden=true;$('existing-name').textContent='';
 status('¡Listo! Conservás tu tarjeta y tus sellos.');renderOffer();await loadMp();if(!$('mp-test').hidden)$('mp-email').focus();
};
if(selectedPlan){renderOffer();loadOffer();if(checkoutOnly)loadMp();}

async function mpApi(action,data={}){
 const r=await fetch('/.netlify/functions/club-mp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,...data})});
 const d=await r.json();if(!r.ok||!d.ok)throw Object.assign(Error(d.message||'No se pudo consultar Mercado Pago.'),{status:r.status});return d;
}
function renderMpOffer(){
 if(!mpAvailable||!selectedPlan||!offer)return;
 const sub=mpState?.subscription;
 const allowed=mpState?.configured===true&&!mpState?.checkoutBlocked&&(!sub||['cancelled','failed'].includes(sub.status)||(sub.status==='pending'&&sub.planId===offer.id));
 $('request').hidden=true;
 $('mp-test').hidden=!registeredCard||!allowed||mpChecking;
 updateMpButton();
 $('mp-recover').hidden=!registeredCard||mpChecking||mpState?.connected!==true||sub?.status!=='creating';
 $('mp-retry').hidden=!registeredCard||mpChecking||(!mpError&&mpState?.configured!==false);
 $('request-status').textContent=!registeredCard?'Ingresá tu DNI para continuar.':mpChecking||!mpState&&!mpError?'Verificando conexión con Mercado Pago…':mpError|| (mpState?.configured===false?(mpState.connected===true&&mpState.enabled===false?'Las contrataciones todavía están deshabilitadas. No es un error de conexión.':'No se pudo verificar la conexión con Mercado Pago. Reintentá o consultá en el local.'):allowed?'Confirmá el débito mensual para continuar a Mercado Pago.':mpState?.checkoutBlocked?(params.has('mpReturn')?'Si completaste la contratación, la membresía se activará cuando Mercado Pago confirme el pago. Consultá tu tarjeta para ver el estado.':'Ya existe una membresía o contratación vinculada a ese DNI. Gestionala desde tu tarjeta Wallet o en el local.'):sub?.status==='creating'?'Hay un intento sin confirmar. Recuperalo antes de volver a contratar. No implica que hayas pagado.':'Ya tenés una contratación registrada. Consultá el estado de tu suscripción debajo.');
}
async function loadMp(sync=false){
 if(!mpAvailable||!registeredCard||mpChecking)return;
 mpChecking=true;mpError='';$('mp-status').hidden=checkoutOnly;$('checkout-result').hidden=true;renderMpOffer();
 try{
  if(sync&&!checkoutOnly)await mpApi('sync');
  mpState=await mpApi('status');const s=mpState.subscription;
  const names={failed:'Intento no completado · Podés volver a contratar',creating:'Intento sin confirmar',pending:'Pendiente de autorización',authorized:'Débito autorizado',paused:'Pausada',cancelled:'Cancelada',review:'Requiere revisión'};
  $('mp-state').textContent=s?s.planName+' · '+(names[s.status]||s.status)+(s.lastPaymentStatus?' · Último pago: '+s.lastPaymentStatus:''):'Sin suscripción vinculada.';
  $('mp-cancel').hidden=checkoutOnly||!s||!['pending','authorized','paused'].includes(s.status);
 }catch(e){mpError=e.message;$('mp-state').textContent=e.message;if(checkoutOnly){$('checkout-result').hidden=false;$('checkout-result').textContent=e.message;if(e.status===403){const a=document.createElement('a');a.textContent=' Volver a identificarme';a.href=location.pathname+'?plan='+encodeURIComponent(selectedPlan||'');$('checkout-result').append(a);}}}
 finally{mpChecking=false;renderMpOffer();}
}
$('mp-recover').onclick=()=>run($('mp-recover'),async()=>{
 if(!confirm('¿Buscar el intento anterior en Mercado Pago? Si no se encuentra tras una búsqueda completa, se habilitará un nuevo intento.'))return;
 try{const result=await mpApi('recover',{confirm:true});await loadMp();if(result.status==='failed')$('request-status').textContent='Intento anterior cerrado. Ya podés volver a contratar con el correo del comprador.';}
 catch(e){await loadMp();$('request-status').textContent=e.message;}
});
$('mp-retry').onclick=()=>run($('mp-retry'),()=>loadMp());
// Optional email chooser, not an authentication or membership management mechanism.
let googleEmailInit=null,googleEmailClient=null,googleEmailBusy=false;
function googleEmailMessage(value){const el=$('mp-google-email-status');if(el)el.textContent=value;}
function googleEmailReset(message=''){
 googleEmailBusy=false;const button=$('mp-google-email');if(button)button.disabled=false;
 googleEmailMessage(message);
}
async function receiveGoogleEmail(response){
 try{
  if(response.error||!response.access_token)throw Error('No se seleccionó una cuenta.');
  const r=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+response.access_token},cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
  const data=await r.json();
  if(!r.ok||data.email_verified!==true||typeof data.email!=='string'||!/^\S+@\S+\.\S+$/.test(data.email))throw Error('No se pudo obtener un correo confirmado.');
  if($('mp-test').hidden||!registeredCard){googleEmailReset();return;}
  $('mp-email').value=data.email;updateMpButton();
  googleEmailReset('Correo seleccionado. Confirmá que coincida con tu cuenta de Mercado Pago.');
 }catch{googleEmailReset('No pudimos obtener el correo de Google. Podés ingresarlo manualmente.');}
}
function prepareGoogleEmail(){
 if(!mpLive||googleEmailInit||!$('mp-google-email'))return;
 googleEmailInit=(async()=>{
  try{
   const r=await fetch('/.netlify/functions/club-google-email-config',{cache:'no-store'}),data=await r.json();
   if(!r.ok||!data.clientId)return;
   if(!window.google?.accounts?.oauth2)await new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=resolve;script.onerror=reject;document.head.append(script);
   });
   googleEmailClient=window.google.accounts.oauth2.initTokenClient({client_id:data.clientId,scope:'openid email',include_granted_scopes:false,callback:receiveGoogleEmail,error_callback:()=>googleEmailReset('No se completó la selección. Podés escribir tu correo.')});
   $('mp-google-email-wrap').hidden=false;
  }catch{/* Keep normal checkout available if Google is unavailable. */}
 })();
}
if($('mp-google-email'))$('mp-google-email').onclick=()=>{
 if(!googleEmailClient||googleEmailBusy||!registeredCard||$('mp-test').hidden)return;
 googleEmailBusy=true;$('mp-google-email').disabled=true;googleEmailMessage('Elegí tu cuenta de Google.');
 try{googleEmailClient.requestAccessToken({prompt:'select_account'});}catch{googleEmailReset('No se pudo abrir Google. Ingresá tu correo manualmente.');}
};
function updateMpButton(){
 if(mpLive&&registeredCard&&!$('mp-test').hidden)prepareGoogleEmail();
 const email=$('mp-email'),accepted=$('mp-consent').checked;
 const validEmail=email.value.trim().length>0&&email.validity.valid;
 const enabled=mpAvailable&&registeredCard&&Boolean(offer)&&!$('mp-test').hidden&&!mpChecking&&!mpSubmitting&&accepted&&validEmail;
 $('mp-start').disabled=!enabled;
 $('mp-start').style.opacity=enabled?'1':'.45';
 $('mp-start').style.cursor=enabled?'pointer':'not-allowed';
 $('mp-hint').textContent=mpSubmitting?'Preparando el pago seguro…':!validEmail?'Ingresá el correo electrónico del comprador.':!accepted?'Aceptá la renovación mensual para habilitar el botón.':'Continuarás en la plataforma segura de Mercado Pago.';
}
$('mp-consent').addEventListener('change',updateMpButton);
$('mp-email').addEventListener('input',updateMpButton);
$('mp-email').addEventListener('change',updateMpButton);
$('mp-start').onclick=async()=>{
 updateMpButton();if($('mp-start').disabled)return;
 mpSubmitting=true;updateMpButton();
 try{
  const d=await mpApi('create',{planId:offer.id,expectedCents:offer.priceCents,email:$('mp-email').value.trim(),confirm:true});
  try{sessionStorage.setItem('ds-club-mp-card',token);sessionStorage.setItem('ds-club-mp-plan',offer.id);}catch{}
  location.assign(d.checkoutUrl);
 }catch(e){$('mp-hint').textContent=e.message;mpSubmitting=false;await loadMp();updateMpButton();$('mp-hint').textContent=e.message;if($('mp-test').hidden)$('request-status').textContent=e.message;}
};
updateMpButton();
$('mp-sync').onclick=()=>run($('mp-sync'),()=>loadMp(true));
if(mpLive)$('mp-status').querySelector('h3').textContent='Suscripción Mercado Pago';
$('mp-cancel').onclick=()=>run($('mp-cancel'),async()=>{if(checkoutOnly)return;
 if(!confirm('¿Cancelar futuros débitos? El período pagado no se elimina.'))return;
 await mpApi('cancel',{confirm:true});await loadMp();
});
