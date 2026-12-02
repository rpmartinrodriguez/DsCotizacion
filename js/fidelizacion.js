import {setupLoyaltyMarketing} from './fidelizacion/marketing.js?v=1';
import {setupLoyaltyWalletTools} from './fidelizacion/wallet-tools.js?v=1';
import {setupLoyaltyWorkspace} from './loyalty-workspace.js?v=1';
import {posterBlob,downloadPoster,openPoster} from './loyalty-poster.js?v=1';
import {setupClub} from './club.js?v=3';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-app.js';
import {getAuth,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-auth.js';
import {firebaseConfig} from './firebase-config.js';
const auth=getAuth(initializeApp(firebaseConfig)), $=id=>document.getElementById('loyal-'+id);
let appleReady=false;
let qrData=null,rows=[],next=null,invite='',selected=null,ready=false,detail=null;
let program={goal:10,reward:'',mode:'purchase',minimum:0,perAmount:1000,birthdays:true,promotions:true,rewardPercent:0,rewardCategories:''},tab='summary',qrLoaded=false;
const status=t=>{$('status').textContent=t;};
async function api(action,fields={}){
 const user=auth.currentUser;if(!user)throw Error('Iniciá sesión.');
 const r=await fetch('/.netlify/functions/fidelizacion',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action,...fields})});
 const data=await r.json();if(!r.ok||!data.ok)throw Error(data.message||'Error de conexión');return data;
}
async function run(button,fn){if(button.disabled)return;button.disabled=true;try{await fn();}catch(e){status(e.message);}finally{button.disabled=false;}}
function node(tag,text){const e=document.createElement(tag);e.textContent=text;return e;}
function render(){
 const q=$('search').value.toLowerCase();$('members').replaceChildren();
 for(const m of rows.filter(m=>[m.name,m.email,m.phone,m.card,m.dni].join(' ').toLowerCase().includes(q))){
  const el=node('article','');el.className='loyal-panel loyal-client-card';
  const heading=node('div','');heading.className='loyal-client-heading';heading.append(node('h3',m.name||'Invitación pendiente'));const indicator=node('span',m.state==='registered'?'Activo':'Pendiente');indicator.className='loyal-client-state'+(m.state==='registered'?' is-active':'');heading.append(indicator);const contact=node('div','');contact.className='lw-client-contact';contact.append(node('p',m.dni?'DNI: '+m.dni:'DNI pendiente'),node('p',[m.email,m.phone].filter(Boolean).join(' · ')));const info=document.createElement('details'),infoTitle=node('summary','Más información');info.append(infoTitle,node('p',m.birthdate?'Nacimiento: '+m.birthdate.split('-').reverse().join('/')+' · Recordatorio '+(m.birthdayReminder?'activo':'inactivo'):'Sin fecha de nacimiento'),node('p',m.state==='registered'?(m.consent?'Promociones autorizadas':'Sin autorización comercial'):'Sin registrar'),node('p','Google: '+(m.googleSaved?'Guardada (última consulta)':m.googleIssued?'Emitida, sin guardar o sin confirmar':'Sin confirmar')),node('p',m.lastPushStatus?'Último envío: '+m.lastPushStatus:'Sin envíos'));el.append(heading,contact,info);
  if(m.state==='registered'){const balance=node('p',(m.stamps||0)+' / '+program.goal+' sellos · '+(m.purchaseCount||0)+' compras');balance.className='loyal-client-balance';el.append(balance);const manage=node('button','Gestionar');manage.onclick=()=>run(manage,()=>openDetail(m));el.append(manage);}
  if(m.state==='registered'&&ready){
   const refresh=node('button','Consultar Wallet');refresh.onclick=()=>run(refresh,async()=>{const s=await api('refresh-google',{id:m.id});m.googleSaved=s.saved;m.googleIssued=s.issued;render();renderTargets();status(s.issued?'Wallet '+(s.saved?'guardada':'no guardada')+' · Código visible: '+(s.visibleCode?'sí, sincronizá':'no')+' · Cercanía: '+s.classLocations+' ubicación(es) en clase / '+s.objectLocations+' en pase · '+(s.reviewStatus||'sin estado'):'No hay pase emitido.');});refresh.classList.add('lw-secondary');el.append(refresh);
   if(program.promotions&&m.consent){const send=node('button','Preparar push');send.onclick=()=>{selected=m;$('recipient').textContent=m.name+' · DNI '+(m.dni||'pendiente');$('form').reset();switchTab('push');$('send').hidden=false;$('send').scrollIntoView({behavior:'smooth'});};send.classList.add('lw-secondary');el.append(send);}
  }
  $('members').append(el);
 }
 if(!$('members').children.length)$('members').append(node('p','No hay registros para mostrar.'));
}
async function loadBirthdays(){const d=await api('birthdays');$('birthdays').replaceChildren();if(!d.people.length)$('birthdays').append(node('p','No hay cumpleaños registrados para hoy.'));for(const p of d.people)$('birthdays').append(node('p',p.name+' · '+p.birthdate.split('-').reverse().join('/')));}
async function load(append=false){const d=await api('list',append?{after:next}:{});program=d.program||program;rows=append?[...rows,...d.rows]:d.rows;next=d.next;ready=d.googleReady;appleReady=d.appleReady===true;$('config').textContent=(d.production?'Producción':'Rama de prueba: datos separados')+' · Google Wallet: '+(ready?'credenciales de clase declaradas; validar conexión':'pendiente de configurar')+' · Apple Wallet: '+(appleReady?'credenciales declaradas':'pendiente de habilitación');$('next').hidden=!next;render();$('admin').hidden=false;$('birthday-test').hidden=d.production;$('reset-test-panel').hidden=d.production||location.hostname!=='deploy-preview-28--dulce-app.netlify.app';$('wallet-create').hidden=false;$('wallet-create').textContent=d.production?'Crear plantilla definitiva':'Crear plantilla de prueba';$('wallet-create').disabled=!ready;$('wallet-check').disabled=!ready;$('wallet-style').hidden=false;$('wallet-style').textContent=d.production?'Actualizar diseño de Wallet':'Actualizar diseño de prueba';$('wallet-style').disabled=!ready;status('');if(!append){fillProgram();if(!qrLoaded)await loadQR().catch(e=>{$('qr-note').textContent=e.message;});await loadBirthdays().catch(e=>{$('birthdays').textContent=e.message;});}renderKpis();renderTargets();}
onAuthStateChanged(auth,user=>{if(user)load().catch(e=>status(e.message));else{$('admin').hidden=true;status('Iniciá sesión para continuar.');}});
$('birthday-test').onclick=()=>run($('birthday-test'),async()=>{const d=await api('birthday-test');status(d.count===0?'No hay cumpleaños de hoy para notificar.':d.duplicate?'El aviso de hoy ya fue registrado.':'Aviso de hoy registrado; '+(d.delivered||0)+' dispositivos aceptados por FCM.');});
$('search').oninput=render;
$('reload').onclick=()=>run($('reload'),()=>load());
$('next').onclick=()=>run($('next'),()=>load(true));
async function loadQR(){const d=await api('counter-qr');invite=d.url;qrData={matrix:d.matrix,url:d.url,production:d.production===true};$('qr').src=d.qr;$('qr-environment').textContent=qrData.production?'QR definitivo de producción. No vence.':'QR de prueba: el PDF estará marcado como prueba. No usar en el local.';$('invitation').hidden=false;qrLoaded=true;$('qr-note').textContent='QR permanente · listo para imprimir';}
$('invite').onclick=()=>run($('invite'),loadQR);
$('copy').onclick=()=>run($('copy'),async()=>{await navigator.clipboard.writeText(invite);status('Enlace copiado.');});
$('cancel').onclick=()=>{$('send').hidden=true;selected=null;};
$('form').onsubmit=e=>{e.preventDefault();if(!selected)return;const b=e.submitter||$('form').querySelector('button');run(b,async()=>{const d=await api('send-google',{id:selected.id,title:$('title').value,message:$('message').value,confirm:$('confirm').checked});$('send').hidden=true;selected=null;await load();status(d.message);});};

const detailStatus=t=>{$('detail-status').textContent=t;};
const money=v=>Number(v||0).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
function setDetail(m){
 detail=m;$('apple-benefit-fold').hidden=!(appleReady&&m.appleIssued&&m.consent);$('detail-name').textContent=m.name;$('detail-summary').textContent=(m.stamps||0)+' / '+program.goal+' sellos · '+(m.purchaseCount||0)+' compras · DNI '+(m.dni||'pendiente');
 $('edit-name').value=m.name;$('edit-phone').value=m.phone;$('edit-dni').value=m.dni||'';$('edit-birthdate').value=m.birthdate||'';
 $('edit-birthday').checked=m.birthdayReminder;$('edit-consent').checked=m.consent;$('edit-consent').disabled=!m.consent;
 $('detail').hidden=false;rows=rows.map(r=>r.id===m.id?m:r);render();renderKpis();
}
async function historyList(){
 if(!detail)return;const id=detail.id,d=await api('history',{id});
 if(detail?.id!==id)return;
 $('history').replaceChildren();
 if(!d.items.length)$('history').append(node('p','Sin compras registradas.'));
 if(d.limited)$('history').append(node('p','Se muestran hasta 500 movimientos.'));
 for(const v of d.items){
  const row=node('div','');row.className='loyal-row loyal-movement';
  row.append(node('span',new Date(v.at).toLocaleString('es-AR')+' · '+v.reference+' · '+money(v.amount)+(v.reversed?' · Anulada':' · +'+(v.stampsAwarded??1)+' sellos'+(v.stampsSpent?' · Canje −'+v.stampsSpent+' · '+v.reward:''))));
  if(!v.reversed&&v.source==='pos'&&v.stampsSpent){row.append(node('small','Anular desde Cajas'));}else if(!v.reversed){const btn=node('button','Anular');btn.onclick=()=>{if(!confirm('¿Anular esta compra y revertir los sellos que otorgó?'))return;run(btn,async()=>{const d=await api('reverse-purchase',{id,movementId:v.id});if(detail?.id===id){setDetail(d.member);await historyList();detailStatus(walletMessage(d.wallet,'Compra anulada.'));}});};row.append(btn);}
  $('history').append(row);
 }
}
function walletMessage(w,msg){return msg+(w==='pending'?' Google Wallet pendiente de sincronizar.':w==='updated'?' Google Wallet actualizado.':'');}
async function openDetail(m){if(tab!=='clients'&&tab!=='purchases')switchTab('purchases');const holder=document.querySelector('[data-loyal-pane="'+tab+'"]');holder.append($('detail'));setDetail(m);$('purchase-form').reset();updateEarned();$('purchase-fold').open=tab==='purchases';$('edit-fold').open=tab==='clients';$('history-fold').open=false;detailStatus('');await historyList();$('detail').scrollIntoView({behavior:'smooth',block:'start'});}
async function lookup(value){switchTab('purchases');$('lookup-status').textContent='Buscando…';try{const d=await api('lookup',{value});$('lookup-status').textContent='Cliente encontrado.';await openDetail(d.member);}catch(e){$('lookup-status').textContent=e.message;}}
$('lookup-form').onsubmit=e=>{e.preventDefault();run(e.submitter||$('lookup-form').querySelector('button'),()=>lookup($('lookup').value));};
$('close-detail').onclick=()=>{$('detail').hidden=true;detail=null;};
$('purchase-form').onsubmit=e=>{e.preventDefault();if(!detail)return;const id=detail.id;run(e.submitter||$('purchase-form').querySelector('button'),async()=>{const d=await api('purchase',{id,reference:$('reference').value,amount:Number($('amount').value)});if(detail?.id!==id)return;setDetail(d.member);$('purchase-form').reset();await historyList();detailStatus(walletMessage(d.wallet,'Compra registrada. Sellos actualizados.'));updateEarned();});};
$('edit-form').onsubmit=e=>{e.preventDefault();if(!detail)return;const id=detail.id;run(e.submitter||$('edit-form').querySelector('button'),async()=>{const d=await api('edit-member',{id,name:$('edit-name').value,phone:$('edit-phone').value,dni:$('edit-dni').value,birthdate:$('edit-birthdate').value,birthdayReminder:$('edit-birthday').checked,consent:$('edit-consent').checked});if(detail?.id!==id)return;setDetail(d.member);await loadBirthdays();detailStatus(walletMessage(d.wallet,'Datos guardados.'));});};
$('history-reload').onclick=()=>run($('history-reload'),historyList);
$('sync').onclick=()=>run($('sync'),async()=>{if(!detail)return;const d=await api('sync-wallet',{id:detail.id});detailStatus((d.wallet==='updated'?'Google Wallet actualizado.':d.wallet==='pending'?'Google Wallet: '+(d.detail||'actualización no confirmada.'):'Google Wallet no emitida.')+' '+appleMessage(d.apple));});
$('download').onclick=()=>run($('download'),async()=>{if(!qrData)throw Error('Cargá primero el QR de registro.');const format=$('poster-format').value;downloadPoster(await posterBlob(qrData,format),'dulce-sall-registro-'+format+(qrData.production?'':'-prueba')+'.pdf');$('qr-note').textContent='PDF preparado para descargar.';});


async function walletSetup(button,action){
 const output=$('wallet-result');
 if(button.disabled)return;
 button.disabled=true;output.textContent='Consultando Google Wallet…';
 try{
  const d=await api(action,action==='wallet-create'||action==='wallet-style'?{confirm:true}:{});
  if(!d.exists){output.textContent='Conexión correcta. Falta crear la plantilla: '+d.classId;return;}
  const approved=String(d.reviewStatus||'').toUpperCase()==='APPROVED';
  output.textContent=(d.created?'Plantilla creada. ':'Plantilla encontrada. ')+d.classId+' · Estado Google: '+(d.reviewStatus||'sin estado')+(approved?' · Clase aprobada. Verificá también el acceso de publicación del emisor.':' · Pendiente de revisión de Google; no confirma emisión pública.')+(action==='wallet-style'?(d.noticeVisible?' · Google confirmó el campo Último aviso en el frente.':' · No se confirmó el campo Último aviso.')+(d.locationsPreserved?' · Ubicaciones conservadas: '+d.locationCount: ' · Atención: revisar las ubicaciones.'):'');
 }catch(e){output.textContent=e.message;}
 finally{button.disabled=false;}
}
$('wallet-check').onclick=()=>walletSetup($('wallet-check'),'wallet-check');
$('wallet-create').onclick=()=>{if(confirm(location.hostname==='dulce-app.netlify.app'?'¿Crear la plantilla definitiva de Dulce Sall en Google Wallet? No emite tarjetas ni cambia los clientes.':'¿Crear la plantilla de prueba de Dulce Sall en Google Wallet? No modifica producción.'))void walletSetup($('wallet-create'),'wallet-create');};

const adminRoot=$('admin');
const walletPanel=$('config').closest('section'),birthPanel=$('birthdays').closest('section'),purchasePanel=$('lookup').closest('section'),clientPanel=$('members').closest('section');
const qrPanel=node('section','');qrPanel.className='loyal-panel loyal-fixed-qr';const qrTitle=node('h2','Registro · QR del mostrador');qrPanel.append(qrTitle);const qrNote=node('p','Cargando QR permanente…');qrNote.id='loyal-qr-note';qrNote.className='loyal-muted';qrPanel.append(qrNote,$('invitation'),$('invite'));
const qrShortcut=node('button','QR de registro y cartel PDF');qrShortcut.type='button';qrShortcut.className='loyal-qr-shortcut';qrShortcut.onclick=()=>switchTab('qr');$('overview').append(qrShortcut);
walletPanel.classList.add('loyal-wallet-panel');birthPanel.classList.add('loyal-birthday-panel');purchasePanel.classList.add('loyal-purchase-panel');clientPanel.classList.add('loyal-clients-panel');
const club=setupClub(api,$('club'));
const panes={club:[$('club')],summary:[$('overview'),birthPanel],clients:[clientPanel],purchases:[purchasePanel,$('detail')],wallet:[walletPanel,$('location')],qr:[qrPanel],push:[$('push-center'),$('send')],settings:[$('settings')]};
for(const [name,sections] of Object.entries(panes)){const div=node('div','');div.className='loyal-pane';div.dataset.loyalPane=name;for(const s of sections)div.append(s);adminRoot.append(div);}
const workspace=setupLoyaltyWorkspace(adminRoot,panes,name=>switchTab(name));
function switchTab(name){
 if(!panes[name])name='summary';tab=name;workspace.select(name);
 for(const p of adminRoot.querySelectorAll('[data-loyal-pane]'))p.hidden=p.dataset.loyalPane!==name;
 for(const b of adminRoot.querySelectorAll('[data-loyal-tab]')){b.classList.toggle('active',b.dataset.loyalTab===name);b.setAttribute('aria-pressed',String(b.dataset.loyalTab===name));}
 if((name==='clients'||name==='purchases')&&detail)document.querySelector('[data-loyal-pane="'+name+'"]').append($('detail'));
 if(name==='qr'&&!qrLoaded)loadQR().catch(e=>{$('qr-note').textContent=e.message;});
 if(name==='settings')drawPreview();
 if(name==='club')club.load();
 if(name==='clients'&&!retiredLoaded)loadRetired().catch(e=>{$('retired-list').textContent=e.message;});
 if(name==='push'){renderTargets();loadMarketing().catch(e=>{$('marketing-status').textContent=e.message;});if(!marketing.historyLoaded())loadPushHistory().catch(e=>{$('push-history').textContent=e.message;});}
 if(name==='wallet')loadBulkWallet().catch(e=>{$('wallet-bulk-status').textContent=e.message;});
 if(name==='wallet'&&ready&&!walletTools.locationsLoaded())loadLocations().catch(e=>{$('location-status').textContent=e.message;});
}
for(const b of adminRoot.querySelectorAll('[data-loyal-tab]'))b.onclick=()=>switchTab(b.dataset.loyalTab);
switchTab('summary');
function renderKpis(){
 const active=rows.filter(m=>m.state==='registered');$('kpis').replaceChildren();
 for(const [name,value] of [['Clientes',active.length],['Tarjetas guardadas (consultadas)',active.filter(m=>m.googleSaved).length],['Sellos',active.reduce((s,m)=>s+(m.stamps||0),0)],['Compras',active.reduce((s,m)=>s+(m.purchaseCount||0),0)]]){const x=node('div','');x.append(node('strong',String(value)),node('span',name));$('kpis').append(x);}
 $('kpi-note').textContent=next?'Indicadores de los clientes cargados; hay más páginas.':'Indicadores de los registros cargados en este entorno.';
}
function fillProgram(){for(const [id,key] of [['goal','goal'],['reward','reward'],['mode','mode'],['minimum','minimum'],['per','perAmount'],['reward-percent','rewardPercent'],['reward-categories','rewardCategories']])$(id).value=program[key];$('program-birthdays').checked=program.birthdays;$('program-promotions').checked=program.promotions;drawPreview();updateEarned();}
function readProgram(){return {goal:Number($('goal').value),reward:$('reward').value.trim(),mode:$('mode').value,minimum:Number($('minimum').value),perAmount:Number($('per').value),birthdays:$('program-birthdays').checked,promotions:$('program-promotions').checked,rewardPercent:Number($('reward-percent').value),rewardCategories:$('reward-categories').value.trim()};}
function drawPreview(){const p=readProgram(),goal=Math.min(100,Math.max(1,p.goal||10)),n=Math.min(3,goal);$('per-label').hidden=p.mode!=='amount';$('preview-count').textContent=n+' / '+goal+' sellos';$('preview-dots').style.setProperty('--stamp-cols',String(goal<=6?goal:5));$('preview-dots').replaceChildren();for(let i=0;i<goal;i++){const x=node('span',i<n?'✓':'');x.className=i<n?'filled':'';$('preview-dots').append(x);}$('preview-text').textContent=n===goal?'Objetivo alcanzado':('Te faltan '+(goal-n)+' sellos'+(p.reward?' para '+p.reward:'.'));}
$('program-form').oninput=drawPreview;
$('program-form').onsubmit=e=>{e.preventDefault();run(e.submitter||$('program-form').querySelector('button'),async()=>{const d=await api('program-save',{program:readProgram()});program=d.program;fillProgram();if(detail)setDetail(detail);else render();renderTargets();$('program-status').textContent='Ajustes guardados. Los pases ya emitidos se actualizan al sincronizar cada cliente o registrar su próxima compra.';});};
function updateEarned(){const a=Number($('amount').value);const n=a<=0||a<program.minimum?0:program.mode==='amount'?Math.min(1000,Math.floor(Math.round(a*100)/Math.round(program.perAmount*100))):1;$('earned').textContent='Sellos de esta compra: '+n;}
$('amount').oninput=updateEarned;
$('print').onclick=()=>{if(!qrData)return;const win=window.open('about:blank','_blank');if(win)try{win.opener=null;win.document.title='Preparando cartel Dulce Sall';win.document.body.textContent='Preparando PDF…';}catch{}run($('print'),async()=>{try{const format=$('poster-format').value,blob=await posterBlob(qrData,format);if(!openPoster(blob,win)){downloadPoster(blob,'dulce-sall-registro-'+format+(qrData.production?'':'-prueba')+'.pdf');$('qr-note').textContent='El navegador bloqueó la ventana. Abrí el PDF descargado para imprimir.';}else $('qr-note').textContent='PDF abierto. Usá Imprimir en el visor del navegador.';}catch(e){win?.close();throw e;}});};
$('wallet-style').onclick=()=>{if(confirm('¿Actualizar el diseño de la plantilla de este entorno? Google puede volver a revisarla. No se cambia el identificador.'))void walletSetup($('wallet-style'),'wallet-style');};

const marketing=setupLoyaltyMarketing({$,api,run,node,auth,load,getRows:()=>rows,getProgram:()=>program,getNext:()=>next,getReady:()=>ready});
const {renderTargets,loadPushHistory,loadMarketing}=marketing;
const walletTools=setupLoyaltyWalletTools({$,api,run,node,auth,getTab:()=>tab});
const {loadLocations,loadBulkWallet}=walletTools;
let retiredLoaded=false;
async function loadRetired(){const d=await api('retired-list');const list=$('retired-list');list.replaceChildren();if(!d.rows.length)list.append(node('p','Sin bajas pendientes en los registros consultados.'));for(const m of d.rows){const row=node('div','');row.className='loyal-row loyal-movement';row.append(node('span',m.card+' · Baja pendiente'));const btn=node('button','Reintentar baja en Wallet');btn.onclick=()=>run(btn,async()=>{const r=await api('retry-revocation',{id:m.id,confirm:true});await loadRetired();status(r.revocation==='revoked'?'Baja sincronizada con Google.':'Google todavía no confirmó la baja.');});row.append(btn);list.append(row);}if(d.limited)list.append(node('p','Consulta limitada a 100 bajas.'));retiredLoaded=true;}
$('retired-reload').onclick=()=>run($('retired-reload'),loadRetired);
async function retire(mode,button){
 if(!detail)return;const m=detail;
 if(!confirm((mode==='reset'?'¿Reiniciar el registro de ':'¿Eliminar los datos activos de ')+m.name+'? Perderá el saldo de sellos y su tarjeta dejará de ser válida.'))return;
 if(mode==='delete'&&prompt('Escribí ELIMINAR para confirmar la baja de los datos activos. Los comprobantes y auditoría se conservan.')!=='ELIMINAR')return;
 await run(button,async()=>{const d=await api('retire-member',{id:m.id,mode,confirm:true});if(detail?.id===m.id){detail=null;$('detail').hidden=true;}rows=rows.filter(r=>r.id!==m.id);await load();await loadRetired();status('Cliente dado de baja. Puede registrarse de nuevo. '+(d.revocation==='revoked'?'Baja de Wallet confirmada.':'Baja de Wallet pendiente: reintentá desde Clientes.'));});
}
$('reset-member').onclick=()=>retire('reset',$('reset-member'));
$('delete-member').onclick=()=>retire('delete',$('delete-member'));

function appleMessage(a){return a==='accepted'?'Apple aceptó la actualización (entrega no confirmada).':a==='pending'?'Apple Wallet pendiente de sincronizar.':a==='no-devices'?'Apple Wallet sin dispositivos registrados.':a==='not-issued'?'Apple Wallet aún no emitida.':'Apple Wallet pendiente de habilitación.';}
$('apple-check').onclick=()=>run($('apple-check'),async()=>{try{const d=await api('apple-check');$('apple-status').textContent=d.ready?'Credenciales declaradas y certificado válido. Falta prueba de firma e iPhone.':(d.enabled?'Faltan credenciales: ':'Emisión desactivada. Faltan: ')+(d.missing.join(', ')||'ninguna');}catch(e){$('apple-status').textContent=e.message;}});
function showAppleLocations(d){$('apple-locations').value=d.locations.map(p=>p.latitude+', '+p.longitude).join('\n');$('apple-location-status').textContent=d.locations.length+' ubicación(es) guardadas. Sincronizá los pases existentes.';}
$('apple-location-load').onclick=()=>run($('apple-location-load'),async()=>showAppleLocations(await api('apple-locations')));
$('apple-location-local').onclick=()=>{$('apple-locations').value='-33.01032428506713, -58.51843922126401';};
$('apple-location-save').onclick=()=>run($('apple-location-save'),async()=>{const raw=$('apple-locations').value.trim();const locations=raw?raw.split(/\n+/).map(line=>{const parts=line.split(',').map(x=>x.trim());if(parts.length!==2||parts.some(x=>!/^[-+]?\d+(?:\.\d+)?$/.test(x)))throw Error('Ingresá latitud, longitud.');return {latitude:Number(parts[0]),longitude:Number(parts[1])};}):[];if(!confirm('¿Guardar ubicaciones de Apple Wallet en pruebas?'))return;showAppleLocations(await api('apple-locations',{locations,confirm:true}));});
$('apple-benefit-form').onsubmit=e=>{e.preventDefault();if(!detail)return;const id=detail.id,expiry=$('apple-expiry').value;if(!expiry||!confirm('¿Actualizar este beneficio real en la tarjeta de este cliente?'))return;run(e.submitter||$('apple-benefit-form').querySelector('button'),async()=>{const d=await api('apple-benefit',{id,kind:$('apple-kind').value,title:$('apple-title').value,message:$('apple-message').value,expiresAt:new Date(expiry+'-03:00').getTime(),confirm:true});detailStatus(appleMessage(d.apple));});};

$('reward-load-categories').onclick=()=>run($('reward-load-categories'),async()=>{const d=await api('reward-categories'),list=$('reward-category-list');list.replaceChildren();for(const category of d.categories){const button=node('button',category);button.type='button';button.onclick=()=>{const values=$('reward-categories').value.split(',').map(s=>s.trim()).filter(Boolean);if(!values.includes(category))values.push(category);$('reward-categories').value=values.join(', ');};list.append(button);}if(!d.categories.length)list.append(node('small','No se encontraron categorías.'));if(d.limited)list.append(node('small','Listado limitado a 500 recetas.'));});

$('reset-test').onclick=()=>run($('reset-test'),async()=>{
 const out=$('reset-test-status');
 if(prompt('Esta acción da de baja TODOS los clientes de prueba y elimina campañas e historial push. No modifica ventas ni caja. Escribí BORRAR PRUEBAS para confirmar.')!=='BORRAR PRUEBAS')return;
 let clients=0,push=0,pending=0;
 try{
  for(const phase of ['sync','campaigns','members','jobs','campaign-history','push']){
   let after=null;
   do{
    out.textContent='Limpiando '+phase+'… '+clients+' clientes dados de baja.';
    const d=await api('reset-test-fidelity',{phase,after,confirm:'BORRAR PRUEBAS'});
    if(phase==='members'){clients+=d.removed||0;pending+=d.pending||0;}
    if(phase==='push')push+=d.removed||0;
    after=d.done?null:d.next;
   }while(after);
  }
  await load();await loadRetired();await loadPushHistory();await loadMarketing();await loadBulkWallet();
  out.textContent='Limpieza finalizada: '+clients+' clientes dados de baja y '+push+' registros push eliminados. '+(pending?pending+' bajas pendientes en Google.':'Sin bajas nuevas pendientes.');
 }catch(e){out.textContent='Limpieza interrumpida: '+e.message+' Podés repetirla para completar los datos restantes.';}
});
