import {setupLoyaltyWorkspace} from './loyalty-workspace.js?v=3';
import {posterBlob,downloadPoster,openPoster} from './loyalty-poster.js?v=3';
import {setupClub} from './club.js?v=19';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-app.js';
import {getAuth,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-auth.js';
import {firebaseConfig} from './firebase-config.js';
const auth=getAuth(initializeApp(firebaseConfig)), $=id=>document.getElementById('loyal-'+id);
let appleReady=false,walletBulkPoll=null,walletBulkRequest=0,walletBulkStarting=false,walletBulkUiError='';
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
   const refresh=node('button','Consultar Wallet');refresh.onclick=()=>run(refresh,async()=>{const s=await api('refresh-google',{id:m.id});m.googleSaved=s.saved;m.googleIssued=s.issued;render();renderTargets();status(s.issued?'Wallet '+(s.saved?'guardada':'no guardada')+' · Código visible: '+(s.visibleCode?'sí, sincronizá':'no')+' · Plantilla: '+s.classId+' · Título: '+(s.programName||'sin título')+' · '+(s.titleConfirmed?'Título verificado en todos los idiomas':'Título aún no confirmado')+' · Imagen v'+s.stampDesignVersion+' · Cercanía: '+s.classLocations+' ubicación(es) en clase / '+s.objectLocations+' en pase · '+(s.reviewStatus||'sin estado'):'No hay pase emitido.');});refresh.classList.add('lw-secondary');el.append(refresh);
   if(program.promotions&&m.consent){const send=node('button','Preparar push');send.onclick=()=>{selected=m;$('recipient').textContent=m.name+' · DNI '+(m.dni||'pendiente');$('form').reset();switchTab('push');$('send').hidden=false;$('send').scrollIntoView({behavior:'smooth'});};send.classList.add('lw-secondary');el.append(send);}
  }
  $('members').append(el);
 }
 if(!$('members').children.length)$('members').append(node('p','No hay registros para mostrar.'));
}
async function loadBirthdays(){const d=await api('birthdays');$('birthdays').replaceChildren();if(!d.people.length)$('birthdays').append(node('p','No hay cumpleaños registrados para hoy.'));for(const p of d.people)$('birthdays').append(node('p',p.name+' · '+p.birthdate.split('-').reverse().join('/')));}
async function load(append=false){const d=await api('list',append?{after:next}:{});program=d.program||program;rows=append?[...rows,...d.rows]:d.rows;next=d.next;ready=d.googleReady;appleReady=d.appleReady===true;$('config').textContent=(d.production?'Producción':'Rama de prueba: datos separados')+' · Google Wallet: '+(ready?'credenciales de clase declaradas; validar conexión':'pendiente de configurar')+' · Apple Wallet: '+(appleReady?'credenciales declaradas':'pendiente de habilitación');$('next').hidden=!next;render();$('admin').hidden=false;$('birthday-test').hidden=d.production;$('reset-test-panel').hidden=d.production||location.hostname!=='deploy-preview-28--dulce-app.netlify.app';$('wallet-create').hidden=false;$('wallet-create').textContent=d.production?'Crear plantilla definitiva':'Crear plantilla de prueba';$('wallet-create').disabled=!ready;$('wallet-check').disabled=!ready;$('wallet-style').hidden=false;$('wallet-style').textContent=d.production?'Actualizar diseño de Wallet':'Actualizar diseño de prueba';$('wallet-style').disabled=!ready;status('');if(!append){fillProgram();if(!qrLoaded)await loadQR().catch(e=>{$('qr-note').textContent=e.message;});await loadBirthdays().catch(e=>{$('birthdays').textContent=e.message;});}renderKpis();renderTargets();if(!append)await loadBulkWallet().catch(showBulkError);}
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
 const output=action==='wallet-style'?$('design-result'):$('wallet-result');
 if(button.disabled)return;
 button.disabled=true;output.textContent='Consultando Google Wallet…';
 try{
  const d=await api(action,action==='wallet-create'||action==='wallet-style'?{confirm:true}:{});
  if(!d.exists){output.textContent='Conexión correcta. Falta crear la plantilla: '+d.classId;return;}
  const approved=String(d.reviewStatus||'').toUpperCase()==='APPROVED';
  output.textContent=(d.created?'Plantilla creada. ':'Plantilla encontrada. ')+d.classId+' · Título: '+(d.programName||'sin título')+' · Encabezado: '+(d.issuerName||'sin encabezado')+' · '+(d.titleConfirmed?'Todos los idiomas correctos':'Título pendiente de corrección')+' · Estado Google: '+(d.reviewStatus||'sin estado')+(approved?' · Clase aprobada. Verificá también el acceso de publicación del emisor.':' · Pendiente de revisión de Google; no confirma emisión pública.')+(action==='wallet-style'?(' · Título: '+(d.programName||'sin confirmar')+(d.titleConfirmed?' (confirmado por Google)':' (revisar título)'))+(d.noticeVisible?' · Google confirmó el campo Último aviso en el frente.':' · No se confirmó el campo Último aviso.')+(d.locationsPreserved?' · Ubicaciones conservadas: '+d.locationCount: ' · Atención: revisar las ubicaciones.'):'');
   if(action==='wallet-style')await loadBulkWallet();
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
$('design-action').insertBefore($('wallet-style'),$('design-result'));
 walletPanel.querySelector('.loyal-bulk-sync').after($('design-action'),$('settings').querySelector('.loyal-preview-section'));
 const appleNear=walletPanel.querySelector('#loyal-apple-locations')?.closest('details');if(appleNear)$('location').append(appleNear);
 const retired=$('retired-list').closest('details');walletPanel.append(retired);
 const pushPanel=$('push-center'),campaignPanel=node('section','');campaignPanel.className='loyal-panel';campaignPanel.append(node('h2','Crear campaña o cupón'));
 const campaignForm=$('campaign-form'),campaignStatus=$('campaign-status'),campaignResults=$('campaign-results');
 const composerHome=node('div','');composerHome.className='lw-composer-home';campaignForm.before(composerHome);composerHome.append(campaignForm,campaignStatus,campaignResults);
 const campaignHome=node('div','');campaignHome.className='lw-composer-home';campaignPanel.append(campaignHome);
 campaignPanel.append($('marketing-kind').closest('.loyal-subsection'),$('marketing-list').closest('.loyal-subsection'));
 const campaignHint=node('p','');campaignHint.className='loyal-muted';campaignHint.textContent='El borrador de destinatarios y mensaje se conserva al cambiar entre Notificaciones y Campañas.';campaignPanel.insertBefore(campaignHint,campaignHome);
 const notifyHint=node('p','Para programar un aviso o emitir un cupón, utilizá Campañas. El borrador se conserva.');notifyHint.className='loyal-muted';pushPanel.append(notifyHint);
 const club=setupClub(api,$('club'),{onMemberRetired:async id=>{if(detail?.id===id){detail=null;$('detail').hidden=true;}rows=rows.filter(x=>x.id!==id);await load();await loadRetired();}});
 const panes={club:[$('club')],summary:[$('overview')],clients:[clientPanel],purchases:[purchasePanel,$('detail')],wallet:[walletPanel,$('location')],qr:[qrPanel],push:[pushPanel,birthPanel,$('send')],campaigns:[campaignPanel],settings:[$('settings')]};
for(const [name,sections] of Object.entries(panes)){const div=node('div','');div.className='loyal-pane';div.dataset.loyalPane=name;for(const s of sections)div.append(s);adminRoot.append(div);}
const workspace=setupLoyaltyWorkspace(adminRoot,panes,name=>switchTab(name));
function switchTab(name){
 if(!panes[name])name='summary';tab=name;
 for(const p of adminRoot.querySelectorAll('[data-loyal-pane]'))p.hidden=p.dataset.loyalPane!==name;
 workspace.select(name);
 if(name==='push'||name==='campaigns'){const home=name==='campaigns'?campaignHome:composerHome;home.append(campaignForm,campaignStatus,campaignResults);campaignForm.querySelector('.loyal-confirm-section').hidden=name==='campaigns';}
 if((name==='clients'||name==='purchases')&&detail)document.querySelector('[data-loyal-pane="'+name+'"]').append($('detail'));
 if(name==='qr'&&!qrLoaded)loadQR().catch(e=>{$('qr-note').textContent=e.message;});
 if(name==='settings'){drawPreview();loadBulkWallet().catch(showBulkError);}
 if(name==='club')club.load();
 if(name==='clients'&&!retiredLoaded)loadRetired().catch(e=>{$('retired-list').textContent=e.message;});
 if(name==='push'){renderTargets();if(!pushHistoryLoaded)loadPushHistory().catch(e=>{$('push-history').textContent=e.message;});}
 if(name==='campaigns'){renderTargets();loadMarketing().catch(e=>{$('marketing-status').textContent=e.message;});}
 if(name==='summary'&&auth.currentUser)loadBulkWallet().catch(showBulkError);
 if(name==='wallet'){loadBulkWallet().catch(showBulkError);if(!retiredLoaded)loadRetired().catch(e=>{$('retired-list').textContent=e.message;});drawPreview();}
 if(name==='wallet'&&ready&&!locationsLoaded)loadLocations().catch(e=>{$('location-status').textContent=e.message;});
}
for(const b of adminRoot.querySelectorAll('[data-loyal-tab]'))b.onclick=()=>switchTab(b.dataset.loyalTab);
$('sync-summary-open').onclick=()=>switchTab('wallet');
switchTab('summary');
function renderKpis(){
 const active=rows.filter(m=>m.state==='registered');$('kpis').replaceChildren();
 for(const [name,value] of [['Clientes',active.length],['Tarjetas guardadas (consultadas)',active.filter(m=>m.googleSaved).length],['Sellos',active.reduce((s,m)=>s+(m.stamps||0),0)],['Compras',active.reduce((s,m)=>s+(m.purchaseCount||0),0)]]){const x=node('div','');x.append(node('strong',String(value)),node('span',name));$('kpis').append(x);}
 $('kpi-note').textContent=next?'Indicadores de los clientes cargados; hay más páginas.':'Indicadores de los registros cargados en este entorno.';
}
function fillProgram(){for(const [id,key] of [['goal','goal'],['reward','reward'],['mode','mode'],['minimum','minimum'],['per','perAmount'],['reward-percent','rewardPercent'],['reward-categories','rewardCategories']])$(id).value=program[key];$('program-birthdays').checked=program.birthdays;$('program-promotions').checked=program.promotions;drawPreview();updateEarned();}
function readProgram(){return {goal:Number($('goal').value),reward:$('reward').value.trim(),mode:$('mode').value,minimum:Number($('minimum').value),perAmount:Number($('per').value),birthdays:$('program-birthdays').checked,promotions:$('program-promotions').checked,rewardPercent:Number($('reward-percent').value),rewardCategories:$('reward-categories').value.trim()};}
function drawPreview(){const p=readProgram(),goal=Math.min(100,Math.max(1,p.goal||10)),n=Math.min(3,goal);$('per-label').hidden=p.mode!=='amount';$('preview-count').textContent=n+' / '+goal+' sellos';$('preview-dots').style.setProperty('--stamp-cols',String(goal<=6?goal:5));$('preview-dots').replaceChildren();for(let i=0;i<goal;i++){const x=node('span',i<n?'✓':'');x.className=i<n?'filled':'';$('preview-dots').append(x);}$('preview-text').textContent=n===goal?'Objetivo alcanzado':('Te faltan '+(goal-n)+' sellos'+(p.reward?' para '+p.reward:'.'));}
$('program-form').oninput=()=>{drawPreview();const dirty=JSON.stringify(readProgram())!==JSON.stringify(program);$('program-status').textContent=dirty?'Tenés cambios sin guardar. Guardalos antes de actualizar las tarjetas.':'';};
$('program-form').onsubmit=e=>{e.preventDefault();run(e.submitter||$('program-form').querySelector('button'),async()=>{const d=await api('program-save',{program:readProgram()});program=d.program;fillProgram();if(detail)setDetail(detail);else render();renderTargets();$('program-status').textContent='Ajustes guardados. Entrá a Tarjetas y sincronización para actualizar los pases emitidos.';await loadBulkWallet();});};
function updateEarned(){const a=Number($('amount').value);const n=a<=0||a<program.minimum?0:program.mode==='amount'?Math.min(1000,Math.floor(Math.round(a*100)/Math.round(program.perAmount*100))):1;$('earned').textContent='Sellos de esta compra: '+n;}
$('amount').oninput=updateEarned;
$('print').onclick=()=>{if(!qrData)return;const win=window.open('about:blank','_blank');if(win)try{win.opener=null;win.document.title='Preparando cartel Dulce Sall';win.document.body.textContent='Preparando PDF…';}catch{}run($('print'),async()=>{try{const format=$('poster-format').value,blob=await posterBlob(qrData,format);if(!openPoster(blob,win)){downloadPoster(blob,'dulce-sall-registro-'+format+(qrData.production?'':'-prueba')+'.pdf');$('qr-note').textContent='El navegador bloqueó la ventana. Abrí el PDF descargado para imprimir.';}else $('qr-note').textContent='PDF abierto. Usá Imprimir en el visor del navegador.';}catch(e){win?.close();throw e;}});};
$('wallet-style').onclick=()=>{if(confirm('¿Actualizar el diseño de la plantilla de este entorno? Google puede volver a revisarla. No se cambia el identificador.'))void walletSetup($('wallet-style'),'wallet-style');};

let pushSelected=new Set(),pushAll=false,pushExcluded=new Set(),pushHistoryLoaded=false,locationsLoaded=false,campaignBusy=false;
function eligible(){return rows.filter(m=>m.state==='registered'&&m.consent);}
function targets(){const q=$('push-search').value.trim().toLowerCase(),s=$('push-segment').value;return eligible().filter(m=>[m.name,m.phone,m.dni,m.card].join(' ').toLowerCase().includes(q)&&(s==='all'||s==='near'&&m.stamps===program.goal-1||s==='goal'&&m.stamps>=program.goal||s==='new'&&!m.purchaseCount));}
function renderTargets(){
 const available=new Set(eligible().map(m=>m.id));for(const id of pushSelected)if(!available.has(id))pushSelected.delete(id);
 const visible=targets();$('push-targets').replaceChildren();
 for(const m of visible){const label=node('label',''),c=document.createElement('input');c.type='checkbox';c.checked=pushAll?!pushExcluded.has(m.id):pushSelected.has(m.id);c.disabled=campaignBusy;c.onchange=()=>{if(pushAll){if(c.checked)pushExcluded.delete(m.id);else pushExcluded.add(m.id);}else if(c.checked)pushSelected.add(m.id);else pushSelected.delete(m.id);$('campaign-confirm').checked=false;updatePushCount();};label.append(c,node('span',m.name+' · '+m.stamps+' sellos · '+(m.googleSaved?'Google guardada':m.googleIssued?'Google por verificar':'Sin pase Google confirmado')+(m.appleIssued?' · Apple emitida':'')));$('push-targets').append(label);}
 if(!visible.length)$('push-targets').append(node('p','No hay miembros con consentimiento en este filtro. Revisá la búsqueda, las páginas restantes o la autorización del cliente.'));
 $('push-more').hidden=!next;$('push-more').disabled=campaignBusy;
 $('push-global').textContent=program.promotions?'Avisos comerciales habilitados.':'Avisos comerciales desactivados en Ajustes.';
 updatePushCount();
}
function audienceSelected(){return pushAll||pushSelected.size>0;}
function audienceLabel(){return pushAll?'todos los miembros autorizados del filtro'+(pushExcluded.size?' salvo '+pushExcluded.size+' excluidos':''):pushSelected.size+' cliente(s) seleccionados';}
function audiencePayload(){return pushAll?{ids:[],audience:{mode:'all',segment:$('push-segment').value,search:$('push-search').value.trim(),exclude:[...pushExcluded]}}:{ids:[...pushSelected]};}
function updatePushCount(){$('push-count').textContent=audienceLabel()+' · '+targets().length+' visibles'+(pushAll?' · incluye todas las páginas':next?' · hay más páginas':'');$('campaign-submit').disabled=campaignBusy||!ready||!program.promotions||!audienceSelected();$('marketing-create').disabled=campaignBusy||!program.promotions||!audienceSelected();}
function clearTargetFilter(){pushSelected.clear();pushAll=false;pushExcluded.clear();$('campaign-confirm').checked=false;renderTargets();}
$('push-search').oninput=clearTargetFilter;$('push-segment').onchange=clearTargetFilter;
$('push-select').onclick=()=>{if(campaignBusy)return;pushAll=true;pushSelected.clear();pushExcluded.clear();$('campaign-confirm').checked=false;renderTargets();$('campaign-status').textContent='Selección completa: se incluirán todos los clientes autorizados que coincidan con el filtro, aunque no estén cargados en pantalla.';};
$('push-clear').onclick=()=>{if(!campaignBusy)clearTargetFilter();};
$('push-more').onclick=()=>run($('push-more'),async()=>{if(next)await load(true);renderTargets();});
function noticePreview(){$('campaign-preview-title').textContent=$('campaign-title').value?'Dulce Sall · '+$('campaign-title').value:'Título de la notificación';$('campaign-preview-message').textContent=$('campaign-message').value||'Tu mensaje aparecerá en la tarjeta y podrá generar un aviso.';$('campaign-confirm').checked=false;}
$('campaign-title').oninput=noticePreview;$('campaign-message').oninput=noticePreview;
const templates={promo:['Novedades de Dulce Sall','Tenemos novedades y beneficios para vos. Consultá las condiciones en el local.'],reward:['Tu tarjeta Dulce Sall','Consultá tus sellos y beneficios disponibles en el local.'],birthday:['¡Feliz cumpleaños!','De parte de Dulce Sall, te deseamos un día muy especial.']};
for(const btn of document.querySelectorAll('[data-push-template]'))btn.onclick=()=>{const [title,message]=templates[btn.dataset.pushTemplate];$('campaign-title').value=title;$('campaign-message').value=message;noticePreview();};
async function loadPushHistory(){const d=await api('push-history');$('push-history').replaceChildren();if(!d.items.length)$('push-history').append(node('p','Todavía no hay envíos registrados.'));for(const [i,v] of d.items.entries()){const row=node('article','');row.className='loyal-history-item'+(i===0?' latest':'');if(i===0)row.append(node('small','Último intento registrado'));row.append(node('strong',v.title||'Aviso'),node('p',v.message||''),node('small',new Date(v.at).toLocaleString('es-AR')+' · '+(v.status||'sin estado')+' · '+v.card));$('push-history').append(row);}if(d.limited)$('push-history').append(node('p','Últimos 100 intentos del entorno, filtrados para este sitio.'));pushHistoryLoaded=true;}
$('push-history-reload').onclick=()=>run($('push-history-reload'),loadPushHistory);
$('campaign-form').onsubmit=async e=>{
 e.preventDefault();if(tab!=='push'||campaignBusy||!program.promotions||!ready||!audienceSelected()||!$('campaign-confirm').checked)return;
 await saveMarketing(true);
};
function locationValues(){const raw=$('locations').value.trim();if(!raw)return [];return raw.split(/\n+/).map(line=>{const s=line.split(',').map(v=>v.trim());if(s.length!==2||s.some(v=>!/^[-+]?\d+(?:\.\d+)?$/.test(v)))throw Error('Formato: latitud, longitud (usar punto decimal).');const [latitude,longitude]=s.map(Number);if(Math.abs(latitude)>90||Math.abs(longitude)>180)throw Error('Coordenadas fuera de rango.');return {latitude,longitude};});}
function showLocations(d){$('locations').value=d.locations.map(p=>p.latitude+', '+p.longitude).join('\n');$('location-form').hidden=false;locationsLoaded=true;$('location-status').textContent=(d.locations.length?d.locations.length+' ubicación(es) configurada(s) en Google Wallet.':'Sin ubicaciones configuradas.')+' Estado de clase: '+(d.reviewStatus||'sin estado')+(d.verified?' · Coordenadas verificadas por lectura de Google.':'')+(!d.locations.length&&d.legacyLocations?' · Hay coordenadas antiguas que no activan cercanía. Guardá las actuales.':'');}
async function loadLocations(){$('location-status').textContent='Consultando Google Wallet…';showLocations(await api('locations-get'));}
$('locations-load').onclick=()=>run($('locations-load'),async()=>{try{await loadLocations();}catch(e){$('location-status').textContent=e.message;}});
$('location-form').onsubmit=e=>{e.preventDefault();run(e.submitter||$('location-form').querySelector('button[type=submit]')||$('location-form').querySelector('button:last-child'),async()=>{try{const locations=locationValues();if(locations.length>10)throw Error('Máximo 10 ubicaciones.');if(!confirm(locations.length?'¿Guardar estas ubicaciones para todas las tarjetas de esta plantilla?':'¿Eliminar todas las ubicaciones de esta plantilla?'))return;showLocations(await api('locations-save',{locations,confirm:true}));}catch(e){$('location-status').textContent=e.message;}});};
$('local-position').onclick=()=>{const line='-33.01032428506713, -58.51843922126401';const current=$('locations').value.trim();if(current&&!confirm('¿Reemplazar las coordenadas actuales del formulario por las de Dulce Sall? Todavía no se guardará en Google.'))return;$('locations').value=line;$('location-status').textContent='Coordenadas del local cargadas. Revisá el punto y presioná Guardar ubicaciones en Wallet.';};
$('use-position').onclick=()=>{if(!navigator.geolocation){$('location-status').textContent='Ubicación no disponible en este navegador.';return;}if(!confirm('Usá esta opción únicamente si estás físicamente en el local. ¿Continuar?'))return;$('location-status').textContent='Obteniendo ubicación del dispositivo…';navigator.geolocation.getCurrentPosition(p=>{const line=p.coords.latitude.toFixed(6)+', '+p.coords.longitude.toFixed(6);$('locations').value=($('locations').value.trim()?$('locations').value.trim()+'\n':'')+line;$('location-status').textContent='Coordenadas obtenidas. Precisión aproximada: '+Math.round(p.coords.accuracy)+' m. Revisá el punto antes de guardar.';},()=>{$('location-status').textContent='No se pudo obtener la ubicación. Copiá las coordenadas de Google Maps.';},{enableHighAccuracy:true,timeout:12000,maximumAge:0});};
$('open-map').onclick=()=>{try{const p=locationValues()[0];if(!p)throw Error('Ingresá primero las coordenadas.');window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.latitude+','+p.longitude),'_blank','noopener,noreferrer');}catch(e){$('location-status').textContent=e.message;}};

let retiredLoaded=false;
async function loadRetired(){const d=await api('retired-list');const list=$('retired-list');list.replaceChildren();if(!d.rows.length)list.append(node('p','Sin bajas pendientes en los registros consultados.'));for(const m of d.rows){const row=node('div','');row.className='loyal-row loyal-movement';row.append(node('span',m.card+' · Baja pendiente'));const btn=node('button','Reintentar baja en Wallet');btn.onclick=()=>run(btn,async()=>{const r=await api('retry-revocation',{id:m.id,confirm:true});await loadRetired();status(r.revocation==='revoked'?'Baja sincronizada con Google.':'Google todavía no confirmó la baja.');});row.append(btn);list.append(row);}if(d.limited)list.append(node('p','Consulta limitada a 100 bajas.'));retiredLoaded=true;}
$('retired-reload').onclick=()=>run($('retired-reload'),loadRetired);
async function retire(mode,button){
 if(!detail)return;const m=detail;
 if(!confirm((mode==='reset'?'¿Reiniciar el registro de ':'¿Eliminar los datos activos de ')+m.name+'? Perderá el saldo de sellos y su tarjeta dejará de ser válida.'))return;
 if(mode==='delete'&&prompt('Escribí ELIMINAR para confirmar la baja de los datos activos. Los comprobantes y auditoría se conservan.')!=='ELIMINAR')return;
 await run(button,async()=>{const d=await api('retire-member',{id:m.id,mode,confirm:true});if(detail?.id===m.id){detail=null;$('detail').hidden=true;}rows=rows.filter(r=>r.id!==m.id);await load();await loadRetired();status('Cliente dado de baja. Puede registrarse de nuevo. '+(d.revocation==='revoked'?'Baja de Wallet confirmada.':'Baja de Wallet pendiente: reintentá desde Wallets.'));});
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

let marketingDraft=null;
const marketingDate=n=>n?new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',dateStyle:'short',timeStyle:'short'}).format(new Date(n)):'Sin fecha';
const marketingLabels={queued:'En espera',processing:'En proceso / revisar si se interrumpió',accepted:'Aceptado por Google',skipped:'Omitido',cancelled:'Cancelado','coupon-issued':'Cupón emitido','not-sent':'Sin envío',uncertain:'Resultado incierto'};
function marketingTime(id){const value=$(id).value;return value?new Date(value+'-03:00').getTime():0;}
$('marketing-kind').onchange=()=>{$('marketing-expiry-wrap').hidden=$('marketing-kind').value!=='coupon';};
async function loadMarketing(){
 const d=await api('marketing-list'),list=$('marketing-list');list.replaceChildren();
 $('marketing-run').hidden=location.hostname==='dulce-app.netlify.app';
 if(!d.items.length)list.append(node('p','Todavía no hay campañas.'));
 for(const c of d.items){const row=node('article','');row.className='loyal-history-item';row.append(node('strong',c.title+' · '+(c.kind==='coupon'?'Cupón':'Promoción')),node('p',c.message),node('small',(c.cancelled?'Cancelada · ':'')+marketingDate(c.dueAt)+' · '+(c.expanded===false?'Preparando audiencia · ':'')+c.total+' destinatarios identificados'+(c.expiresAt?' · vence '+marketingDate(c.expiresAt):'')));
 const detail=node('div',''),btn=node('button','Ver destinatarios y estado');btn.type='button';btn.onclick=()=>run(btn,async()=>{detail.replaceChildren();let cursor=null;const counts={};let seen=0;const summary=node('strong','');detail.append(summary);const more=node('button','Ver más destinatarios');more.type='button';const loadPage=async()=>{const r=await api('marketing-detail',{id:c.id,after:cursor});for(const i of r.items){counts[i.status]=(counts[i.status]||0)+1;seen++;detail.insertBefore(node('p',i.name+' · '+(marketingLabels[i.status]||i.status)+' · '+(i.detail||'')),more);}cursor=r.next;summary.textContent=seen+' de '+r.total+' identificados'+(r.expanded?'':' (preparando audiencia)')+' · '+Object.entries(counts).map(([k,v])=>(marketingLabels[k]||k)+': '+v).join(' · ');more.hidden=!cursor;};more.onclick=()=>run(more,loadPage);detail.append(more);await loadPage();});row.append(btn);
 if(!c.cancelled){const cancel=node('button','Cancelar pendientes');cancel.type='button';cancel.onclick=()=>run(cancel,async()=>{if(!confirm('¿Cancelar envíos todavía no iniciados? No se retiran cupones ya emitidos.'))return;await api('marketing-cancel',{id:c.id,confirm:true});await loadMarketing();});cancel.classList.add('loyal-danger');row.append(cancel);}row.append(detail);list.append(row);}
 if(d.limited)list.append(node('small','Listado limitado a 200 campañas.'));
}
$('marketing-reload').onclick=()=>run($('marketing-reload'),loadMarketing);
$('marketing-run').onclick=()=>run($('marketing-run'),async()=>{if(!confirm('¿Procesar todas las campañas pendientes que ya llegaron a su fecha? Puede enviar avisos reales a pases de prueba.'))return;await startMarketingWorker();$('marketing-status').textContent='Procesamiento solicitado. Podés actualizar el historial sin mantener esta pantalla abierta.';await loadMarketing();});

async function startMarketingWorker(){
 const user=auth.currentUser;if(!user)throw Error('Sesión vencida.');
 const r=await fetch('/.netlify/functions/loyalty-marketing-background',{method:'POST',headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},body:'{}'});
 if(!r.ok)throw Error('La campaña quedó guardada, pero no se pudo iniciar el procesamiento. Revisá los pendientes.');
}
async function saveMarketing(immediate=false){
 if(campaignBusy||!audienceSelected())return;
 const title=$('campaign-title').value.trim(),message=$('campaign-message').value.trim(),kind=immediate?'notice':$('marketing-kind').value,notify=immediate||$('marketing-notify').checked,dueAt=immediate?0:marketingTime('marketing-date'),expiresAt=kind==='coupon'?marketingTime('marketing-expiry'):0;
 if(!title||!message||message.length>240){$('campaign-status').textContent='Completá título y mensaje (hasta 240 caracteres).';return;}
 if(kind==='notice'&&!notify){$('marketing-status').textContent='Activá el envío de aviso o elegí cupón.';return;}
 if(kind==='coupon'&&expiresAt<=Math.max(dueAt,Date.now())){$('marketing-status').textContent='El vencimiento debe ser posterior al envío.';return;}
 if(!confirm('¿'+(immediate?'Enviar ahora':'Guardar campaña de '+(kind==='coupon'?'cupones':'promoción'))+' a '+audienceLabel()+'? Los avisos pueden ser reales incluso en pruebas.'))return;
 campaignBusy=true;updatePushCount();
 try{
  const selection=audiencePayload(),signature=JSON.stringify({...selection,title,message,kind,notify,dueAt,expiresAt});
  if(marketingDraft?.signature!==signature)marketingDraft={signature,requestId:Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')};
  const r=await api('marketing-create',{...selection,title,message,kind,notify,dueAt,expiresAt,requestId:marketingDraft.requestId,confirm:true});
  marketingDraft=null;clearTargetFilter();
  const status='Campaña guardada. Se incluirá toda la audiencia seleccionada.';
  $('campaign-status').textContent=status;$('marketing-status').textContent=status;
  if(!dueAt||dueAt<=Date.now()){try{await startMarketingWorker();$('campaign-status').textContent=status+' Procesamiento solicitado al servidor. Consultá el historial.';}catch(e){$('campaign-status').textContent=e.message;}}
  else $('marketing-status').textContent=status+' '+(location.hostname==='dulce-app.netlify.app'?'Se procesa automáticamente con el programador habilitado.':'En preview, usá Procesar pendientes cuando llegue la fecha.');
  await loadMarketing();
 }catch(e){$('campaign-status').textContent=e.message;$('marketing-status').textContent=e.message;}
 finally{campaignBusy=false;renderTargets();}
}
$('marketing-create').onclick=()=>saveMarketing(false);

async function startWalletWorker(){
 let previous=null;
 for(;;){
  const d=await api('wallet-bulk-step',{confirm:true}),job=d.job;
  await loadBulkWallet(d);
  if(!job||!['queued','running','paused'].includes(job.state))return;
  if(job.workerError)throw Error(job.workerError);
  const progress=JSON.stringify([job.id,job.cursor,job.retryOffset,job.processed,job.scanned]);
  if(job.state==='running'||progress===previous)throw Error('Hay un lote en ejecución o sin respuesta. Consultá el progreso y continuá cuando se libere.');
  previous=progress;
  await new Promise(resolve=>setTimeout(resolve,150));
 }
}
async function loadBulkWallet(snapshot){
 if(!auth.currentUser)return;
 const seq=++walletBulkRequest;clearTimeout(walletBulkPoll);const d=snapshot||await api('wallet-bulk-status');if(seq!==walletBulkRequest)return;const job=d.job,out=$('wallet-bulk-status'),counts=$('wallet-bulk-counts'),err=$('wallet-bulk-errors'),resume=$('wallet-bulk-resume'),start=$('wallet-bulk-start');
 const sync=d.sync||{},retry=$('wallet-bulk-retry');
 const change=$('wallet-change-state'),summary=$('sync-summary-text');
 const msg=sync.changedDuringRun?'La configuración cambió durante una actualización. Los valores nuevos requieren otra sincronización.':sync.active?(walletBulkStarting?'Actualizando tarjetas por lotes.':'Proceso pendiente de continuación.'):sync.needsSync?(sync.lastSuccessGoal!==null&&sync.lastSuccessGoal!==undefined&&sync.lastSuccessGoal!==sync.goal?'Objetivo modificado de '+sync.lastSuccessGoal+' a '+sync.goal+' sellos. Tarjetas pendientes de actualización.':'Hay cambios pendientes o todavía no se verificó una actualización general.'):'Configuración sincronizada en la última actualización general.';
 change.textContent=summary.textContent=msg;change.dataset.state=sync.active?'running':sync.needsSync?'pending':'ok';$('sync-summary').dataset.state=change.dataset.state;
 $('wallet-last-sync').textContent=sync.lastSuccessAt?'Última actualización general completa: '+new Date(sync.lastSuccessAt).toLocaleString('es-AR'):'Todavía no hay una actualización general verificada con esta versión.';
 retry.hidden=!sync.canRetry;retry.disabled=walletBulkStarting;start.textContent=sync.needsSync?'Actualizar todas las tarjetas':'Forzar actualización general';
 if(!job){out.textContent='Sin procesos registrados.';counts.hidden=true;err.hidden=true;resume.hidden=true;start.disabled=walletBulkStarting;return;}
 const active=['queued','running','paused'].includes(job.state),canResume=active&&(!job.leaseUntil||job.leaseUntil<=Date.now());
 start.disabled=walletBulkStarting||(active&&!canResume);if(active&&canResume&&!sync.changedDuringRun)start.textContent='Continuar actualización de tarjetas';resume.hidden=true;counts.hidden=false;counts.replaceChildren();
 const labels={queued:'En cola',running:'Procesando',paused:'Pendiente de continuar',completed:'Finalizada',superseded:'Configuración modificada'};
 out.textContent=(walletBulkStarting&&active?'Actualizando':labels[job.state]||job.state)+' · '+job.processed+' clientes revisados'+(job.workerError?' · '+job.workerError:'')+(job.state==='completed'&&job.pending?' · Revisá los errores y repetí después de resolverlos.':'')+(walletBulkUiError?' · '+walletBulkUiError:'');
 for(const [label,value] of [['Clientes revisados',job.processed],['Google actualizado',job.googleUpdated],['Apple aceptado',job.appleUpdated],['Sin pase emitido',job.skipped],['Con pendientes',job.pending]]){const box=node('div','');box.append(node('strong',String(value||0)),node('span',label));counts.append(box);}
 err.hidden=!job.errors?.length;$('wallet-bulk-error-list').replaceChildren();for(const e of job.errors||[]){$('wallet-bulk-error-list').append(node('p',e.name+' · '+e.detail));}
 if(job.pending>(job.errors||[]).length)$('wallet-bulk-error-list').append(node('small','Se muestran los primeros 30 errores.'));
 if(active&&!walletBulkStarting&&['summary','settings','wallet'].includes(tab))walletBulkPoll=setTimeout(()=>loadBulkWallet().catch(showBulkError),3500);
}
function showBulkError(e){walletBulkUiError=e.message;$('wallet-bulk-status').textContent=e.message;$('sync-summary-text').textContent='No se pudo consultar el estado de las tarjetas.';}
async function beginBulk(retry=false){
 if(walletBulkStarting)return;
 if(JSON.stringify(readProgram())!==JSON.stringify(program)){switchTab('settings');$('program-status').textContent='Guardá los cambios del programa antes de actualizar las tarjetas.';return;}
 if(!confirm(retry?'¿Reintentar únicamente las tarjetas pendientes?':'¿Actualizar todas las tarjetas emitidas con los ajustes guardados? No se enviarán promociones.'))return;
 walletBulkStarting=true;walletBulkUiError='';$('wallet-bulk-status').textContent='Iniciando actualización por lotes…';$('wallet-bulk-start').disabled=true;$('wallet-bulk-retry').disabled=true;
 try{await api('wallet-bulk-start',{confirm:true,retry});await startWalletWorker();}catch(e){showBulkError(e);}finally{walletBulkStarting=false;try{await loadBulkWallet();}catch(e){showBulkError(e);}}
}
$('wallet-bulk-start').onclick=()=>beginBulk(false);
$('wallet-bulk-retry').onclick=()=>beginBulk(true);
$('wallet-bulk-resume').onclick=async()=>{if(walletBulkStarting)return;walletBulkStarting=true;walletBulkUiError='';$('wallet-bulk-resume').hidden=true;try{await startWalletWorker();}catch(e){showBulkError(e);}finally{walletBulkStarting=false;await loadBulkWallet().catch(showBulkError);}};
$('wallet-bulk-refresh').onclick=()=>run($('wallet-bulk-refresh'),loadBulkWallet);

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
