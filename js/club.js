import {getAuth} from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-auth.js';
import {clubBenefitType,clubBenefitLabel} from '../shared/club-core.mjs?v=2';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const money=n=>Number(n/100).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
const date=n=>new Date(n).toLocaleDateString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
const mpLabels={creating:'Intento sin confirmar',pending:'Pendiente de autorización',authorized:'Débito autorizado',paused:'Pausada',cancelled:'Cancelada',failed:'Intento rechazado',review:'Requiere revisión',approved:'Aprobado',rejected:'Rechazado',refunded:'Devuelto',partially_refunded:'Devolución parcial',charged_back:'Contracargo'};
const mpLabel=s=>mpLabels[s]||s;
const freq={day:'día',week:'semana',month:'mes'};
export function setupClub(api,root,{integrationRoot,onIntegrations,onMemberRetired}={}){
 const $=id=>root.querySelector('[data-club="'+id+'"]')||integrationRoot?.querySelector('[data-club="'+id+'"]');
 let plans=[],rows=[],requests=[],next=null,loading=false,selected=null,editing=null,paymentAttempt=null;
 const mpTest=location.hostname==='deploy-preview-35--dulce-app.netlify.app',mpLive=location.hostname==='dulce-app.netlify.app',mpAvailable=mpTest||mpLive;
 $('mp-settings').hidden=!mpAvailable;$('mp-test-push').hidden=!mpTest;
 if(mpLive){$('mp-settings').querySelector('h3').textContent='Mercado Pago · Producción';$('mp-settings').querySelector('p').textContent='Cobros reales. Verificá la conexión y el estado de nuevas contrataciones.';$('mp-last-payment').parentElement.querySelector('p.loyal-muted').textContent='Los eventos repetidos no duplican el ingreso. Actividad de producción.';for(const pill of root.querySelectorAll('.club-pill'))if(pill.textContent.includes('prueba'))pill.textContent='Producción';}
 let tab='summary';
 function setTab(t,filter){tab=t;for(const b of root.querySelectorAll('[data-club-tab]'))b.setAttribute('aria-pressed',String(b.dataset.clubTab===t));for(const p of root.querySelectorAll('[data-club-page]'))p.hidden=!p.dataset.clubPage.split(' ').includes(t);$('requests-panel').hidden=t==='subscriptions';if(t==='members'||t==='subscriptions'){$('filter').value=filter||(t==='subscriptions'?'mp':'all');$('member-editor').hidden=true;selected=null;renderMembers();}}
 for(const b of root.querySelectorAll('[data-club-tab]'))b.onclick=()=>b.dataset.clubTab==='settings'&&onIntegrations?onIntegrations():setTab(b.dataset.clubTab);
 $('goto-settings').onclick=()=>onIntegrations?onIntegrations():setTab('settings');
 const status=t=>{$('status').textContent=t;};
 const run=async(btn,fn)=>{if(btn.disabled)return;btn.disabled=true;try{await fn();}catch(e){status(e.message);}finally{btn.disabled=false;}};
 function option(value,label){const o=el('option',label);o.value=value;return o;}
 function renderPlans(){
  const out=$('plans');out.replaceChildren();
  for(const p of plans){
   const c=el('article',undefined,'club-plan');c.append(el('small',p.active?'HABILITADO':'BORRADOR / PAUSADO'),el('h3',p.name),el('strong',money(p.priceCents)+' / 30 días','club-price'));
   for(const b of p.benefits)c.append(el('p',clubBenefitLabel(b)));
   if(!p.benefits.length)c.append(el('p','Falta definir los beneficios.'));
   const button=el('button','Editar plan');button.type='button';button.onclick=()=>run(button,()=>editPlan(p));c.append(button);if(mpAvailable&&p.active){const link=el('a',mpTest?'Probar contratación':'Abrir contratación');link.href='/mi-tarjeta.html?plan='+encodeURIComponent(p.id);link.target='_blank';link.rel='noopener noreferrer';c.append(link);}out.append(c);
  }
  const select=$('member-plan');select.replaceChildren(option('','Elegí un plan activo'));
  for(const p of plans.filter(p=>p.active))select.append(option(p.id,p.name+' · '+money(p.priceCents)));
 }
 function renderMembers(){
  const q=$('search').value.trim().toLowerCase(),mode=$('filter').value,out=$('members');out.replaceChildren();
  const matches=m=>mode==='all'||mode==='active'&&m.club?.status==='active'||mode==='other'&&m.club?.status!=='active'||mode==='mp'&&Boolean(m.subscription)||mode==='authorized'&&m.subscription?.status==='authorized'||mode==='pending'&&['pending','creating','review','paused','failed'].includes(m.subscription?.status)||mode==='cancelled'&&m.subscription?.status==='cancelled'||mode==='rejected'&&m.subscription?.lastPaymentStatus==='rejected';
  const matched=rows.filter(m=>[m.name,m.dni,m.subscription?.payerEmail].join(' ').toLowerCase().includes(q)&&matches(m));
  for(const m of matched){
   const c=el('article',undefined,'club-member'),title=el('div');
   title.append(el('strong',m.name||'Cliente'),el('small','DNI '+(m.dni||'—')),el('span',m.club?.status==='active'?m.club.name+' · Activo hasta '+date(m.club.endAt):m.club?'Membresía no vigente':'Sin membresía'));
   if(m.subscription?.payerEmail)title.append(el('small','Correo: '+m.subscription.payerEmail));
   if(m.subscription)title.append(el('small','Mercado Pago · '+mpLabel(m.subscription.status)+(m.subscription.lastPaymentStatus?' · Pago: '+mpLabel(m.subscription.lastPaymentStatus):'')));
   const button=el('button','Gestionar');button.type='button';button.onclick=()=>selectMember(m);c.append(title,button);out.append(c);
  }
  if(!matched.length)out.append(el('p','No hay clientes en este filtro.'));
  $('member-count').textContent=rows.filter(m=>m.club?.status==='active').length+' socios activos'+(next?' (páginas cargadas; hay más clientes)':'');
  $('more').hidden=!next;
 }
 function renderRequests(d){
  requests=d.requests||[];
  const out=$('requests');out.replaceChildren();
  $('request-count').textContent=requests.length+(d.requestsLimited?'+':'')+' pendientes';
  if(!requests.length)out.append(el('p','No hay solicitudes pendientes.'));
  for(const m of requests){
   const c=el('article',undefined,'club-member'),v=el('div');
   v.append(el('strong',m.name||'Cliente'),el('small','DNI '+(m.dni||'—')+(m.phone?' · '+m.phone:'')),el('span',m.clubRequest.planName+' · '+money(m.clubRequest.priceCents)),el('small','Solicitado el '+date(m.clubRequest.requestedAt)));
   const b=el('button','Gestionar solicitud');b.type='button';b.onclick=()=>selectMember(m);c.append(v,b);out.append(c);
  }
  if(d.requestsLimited)out.append(el('small','Se muestran hasta 100 solicitudes. Cerrá o gestioná las primeras para ver las restantes.'));
 }
 function renderMpActivity(d){
  if(!mpAvailable)return;
  const e=d.mpActivity?.lastWebhook,n=d.mpActivity?.lastPayment;
  const time=at=>new Date(at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
  const labels={'new-payment':'Nuevo pago acreditado','already-recorded':'Pago ya registrado · No se duplicó el ingreso',ignored:'Evento sin coincidencia o no aplicable'};
  $('mp-last-event').textContent=e?'Último Webhook: '+(labels[e.outcome]||mpLabel(e.outcome))+' · '+time(e.at)+' · ID '+e.resourceId:'Sin notificaciones verificadas desde esta actualización.';
  $('mp-last-payment').textContent=n?(mpTest?'Último cobro nuevo de prueba: ':'Último cobro real: ')+money(n.amountCents)+' · '+n.planName+' · '+n.memberName+' · '+time(n.at):'Sin nuevos cobros registrados desde esta actualización.';
 }
 function renderOverview(d){
  const active=rows.filter(m=>m.club?.status==='active'),authorized=rows.filter(m=>m.subscription?.status==='authorized'),pending=rows.filter(m=>['pending','creating','review','paused','failed'].includes(m.subscription?.status)),out=$('overview');
  out.replaceChildren();
  for(const [label,value,target,filter,note] of [
   ['Socios activos',String(active.length),'members','active','Clientes cargados'],
   ['Cobros del mes',money(d.stats.incomeCents),'finance',null,'Brutos · incluye cobros manuales'],
   ['Débitos autorizados',String(authorized.length),'subscriptions','authorized','Clientes cargados'],
   ['Pendientes / revisión',String(pending.length),'subscriptions','pending','Clientes cargados'],
   ['Pagos registrados',String(d.stats.payments),'finance',null,'Durante el mes'],
   ['Contribución directa',money(d.stats.incomeCents-(d.stats.refundedCents||0)-d.stats.costCents),'finance',null,'Antes de comisiones e impuestos']
  ]){const b=el('button');b.type='button';b.append(el('span',label),el('strong',value),el('small',note));b.onclick=()=>setTab(target,filter);out.append(b);}
  const chart=$('distribution');chart.replaceChildren();for(const p of plans){const count=active.filter(m=>m.clubPlanId===p.id).length,row=el('div',undefined,'club-chart-row'),track=el('div',undefined,'club-chart-track'),bar=el('span');bar.style.width=(active.length?count/active.length*100:0)+'%';track.append(bar);row.append(el('span',p.name),track,el('strong',String(count)));chart.append(row);}
  $('overview-note').textContent=next?'Datos de las páginas cargadas. Cargá más clientes en Socios para completar el recuento.':'Datos de los clientes consultados en este entorno.';
  const n=d.mpActivity?.lastPayment,e=d.mpActivity?.lastWebhook;
  $('overview-activity').textContent=n?money(n.amountCents)+' · '+n.planName+' · '+n.memberName:e?'Último webhook: '+(e.outcome==='already-recorded'?'Pago ya registrado':e.outcome):'Sin actividad registrada desde la actualización.';
  const r=d.mpActivity?.lastReconcile;$('mp-last-reconcile').textContent=r?'Último lote: '+new Date(r.at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'})+' · '+r.checked+' consultados · '+r.errors+' errores':'Sin ejecución de conciliación de respaldo.';
 }
 function renderStats(d){
  const out=$('stats');out.replaceChildren();for(const [name,value] of [['Cobros brutos del mes',money(d.stats.incomeCents)],['Devoluciones y contracargos',money(d.stats.refundedCents||0)],['Cobros netos de devoluciones',money(d.stats.incomeCents-(d.stats.refundedCents||0))],['Costo de consumos',money(d.stats.costCents)],['Contribución directa',money(d.stats.incomeCents-(d.stats.refundedCents||0)-d.stats.costCents)],['Beneficios entregados',String(d.stats.uses)]]){const c=el('div');c.append(el('strong',value),el('span',name));out.append(c);}
  $('month').textContent='Mes '+d.month+' · Sólo movimientos del Club. No incluye costos fijos ni impuestos.';
 }
 async function load(append=false){
  if(loading)return;loading=true;
  try{const d=await api('club-list',append?{after:next}:{});plans=d.plans;next=d.next;rows=append?[...rows,...d.rows]:d.rows;renderPlans();renderStats(d);renderOverview(d);renderMpActivity(d);renderMembers();renderRequests(d);}finally{loading=false;}
 }
 function benefitRow(b={}){
  const row=el('div',undefined,'club-template-item');row.dataset.id=b.id||crypto.randomUUID();
  const label=el('input');label.type='text';label.placeholder='Ej. Un café diario';label.maxLength=300;label.value=b.label?clubBenefitLabel(b):'';label.setAttribute('aria-label','Texto del ítem de la plantilla');label.dataset.field='label';
  const remove=el('button','Quitar');remove.type='button';remove.onclick=()=>{row.remove();drawPlanPreview();};
  label.oninput=drawPlanPreview;row.append(label,remove);$('benefits').append(row);drawPlanPreview();
 }
 function readItems(){
  return [...$('benefits').children].map(r=>({id:r.dataset.id,type:'condition',label:r.querySelector('[data-field="label"]').value.trim()})).filter(b=>b.label);
 }
 function drawPlanPreview(){
  const out=$('plan-preview');out.replaceChildren(el('small','VISTA PREVIA DE LA PLANTILLA'),el('h3',$('plan-name').value.trim()||'Nombre del plan'),el('strong',money(Math.round((Number($('plan-price').value)||0)*100))+' / 30 días','club-price'));
  for(const b of readItems())out.append(el('p',b.label));
  if(!readItems().length)out.append(el('p','Agregá los ítems que quieras mostrar.'));
 }
 async function editPlan(p){
  editing=p?.id||crypto.randomUUID();$('plan-editor').hidden=false;$('plan-name').value=p?.name||'';$('plan-price').value=p?p.priceCents/100:'';$('plan-active').checked=p?.active===true;$('benefits').replaceChildren();for(const b of p?.benefits||[])benefitRow(b);if(!p?.benefits?.length)benefitRow();drawPlanPreview();$('plan-editor').scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 $('plan-name').oninput=drawPlanPreview;$('plan-price').oninput=drawPlanPreview;
 function selectMember(m){
  selected=m;paymentAttempt=null;const w=m.clubWallet;$('wallet-panel').hidden=!mpAvailable||!w;$('wallet-sync').hidden=!w||w.status==='not-issued';$('wallet-state').textContent=w?({'updated':'Tarjeta actualizada en Google Wallet.','pending':'Actualización pendiente o todavía no verificada.','not-issued':'El cliente todavía no tiene una tarjeta de Google Wallet emitida.'}[w.status]||w.status)+(w.at?' · '+date(w.at):''):'';const sub=m.subscription;$('mp-email-panel').hidden=!mpAvailable||!sub;$('mp-payer-email').textContent=sub?.payerEmail||'Correo aún no disponible. Sincronizá con Mercado Pago.';$('mp-copy-email').hidden=!sub?.payerEmail;$('mp-direct-note').hidden=sub?.checkoutMode!=='direct';$('mp-direct-note').textContent=sub?.checkoutMode==='direct'?'Plan individual: '+(sub.providerPlanId||'pendiente')+' · '+(sub.linkClosed?'Enlace cerrado':'Enlace todavía abierto o sin verificar')+(sub.duplicateReview?' · ATENCIÓN: adhesión adicional, revisar en Mercado Pago.':''):'';$('mp-email-copy-status').textContent=sub?.payerEmail?(sub.payerEmailSource==='provider'?'Recuperado de Mercado Pago.':'Correo ingresado al contratar.') : '';$('manual-fields').hidden=Boolean(sub&&!['cancelled','failed'].includes(sub.status)||mpLive&&sub&&m.club?.status==='active');$('mp-sync-member').hidden=!mpAvailable||!sub;const canCancel=mpAvailable&&['pending','authorized','paused'].includes(sub?.status);$('mp-cancel-renewal').hidden=!canCancel;$('mp-cancel-renewal').textContent=sub?.status==='pending'?'Cancelar contratación pendiente':'Cancelar renovación automática';$('mp-cancel-note').hidden=!canCancel;$('mp-sync-result').textContent='';$('mp-member-state').hidden=!sub;$('mp-member-state').textContent=sub?'Mercado Pago: '+mpLabel(sub.status)+' · '+money(sub.priceCents)+(sub.lastPaymentStatus?' · Último pago: '+mpLabel(sub.lastPaymentStatus):'')+(sub.nextPaymentAt?' · Próxima renovación: '+date(sub.nextPaymentAt):''):'';$('member-reset-note').textContent=m.club?.status==='active'?'El cliente tiene beneficios vigentes. No se debe reiniciar mientras conserve su período abonado.':sub&&!['cancelled','failed'].includes(sub.status)?'Primero sincronizá los pagos y cancelá la contratación pendiente o la renovación.':'Libera el DNI para volver a registrarse, invalida la tarjeta anterior y reinicia sus sellos. Los comprobantes se conservan.';$('member-reset').disabled=m.club?.status==='active'||Boolean(sub&&!['cancelled','failed'].includes(sub.status)||sub?.checkoutMode==='direct'&&(sub.duplicateReview||sub.providerPlanId&&!sub.linkClosed));if(sub?.checkoutMode==='direct'&&(sub.duplicateReview||sub.providerPlanId&&!sub.linkClosed))$('member-reset-note').textContent='Primero cerrá y verificá el enlace individual y revisá cualquier adhesión adicional en Mercado Pago.';$('member-reset-result').textContent='';$('member-editor').hidden=false;$('member-name').textContent=m.name+' · DNI '+m.dni;$('member-state').textContent=m.club?.status==='active'?m.club.name+' · Vigente hasta '+date(m.club.endAt):'Sin membresía vigente';$('member-cancel').hidden=m.club?.status!=='active'||(mpLive&&Boolean(sub));const pending=m.clubRequest;$('member-request').hidden=!pending;$('dismiss-request').hidden=!pending;$('member-request').textContent=pending?'Solicitud web: '+pending.planName+' · '+money(pending.priceCents)+' al solicitar. Verificá el precio vigente antes de cobrar.':'';const p=pending&&plans.find(p=>p.id===pending.planId&&p.active);$('member-plan').value=p?p.id:'';$('member-price').textContent=p?money(p.priceCents)+' / 30 días':'Seleccioná un plan';$('member-benefits').replaceChildren();$('ledger').replaceChildren();for(const b of m.club?.benefits||[])$('member-benefits').append(el('p',clubBenefitType(b)==='product'?b.label+' · '+b.remaining+'/'+b.limit+' por '+freq[b.frequency]:clubBenefitLabel(b)));$('member-editor').scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 async function updateSelected(result){const m={...selected,club:result.club,clubRequest:result.clubRequest??null};await load();selectMember(requests.find(x=>x.id===m.id)||rows.find(x=>x.id===m.id)||m);}
 async function mpAdmin(action,extra={}){
  const user=getAuth().currentUser;if(!user)throw Error('Iniciá sesión.');
  const r=await fetch('/.netlify/functions/club-mp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action,...extra})});
  const d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'No se pudo completar la operación.');return d;
 }
 $('mp-test-push').onclick=()=>run($('mp-test-push'),async()=>{try{$('mp-test-result').textContent=(await mpAdmin('admin-test-push')).message;}catch(e){$('mp-test-result').textContent=e.message;}});
 $('mp-run-reconcile').onclick=()=>run($('mp-run-reconcile'),async()=>{try{const d=await mpAdmin('admin-reconcile');$('mp-reconcile-result').textContent=d.message;await load();}catch(e){$('mp-reconcile-result').textContent=e.message;}});
 const probe=$('mp-link-probe');if(probe){probe.hidden=!mpLive;$('mp-link-inspect').onclick=()=>run($('mp-link-inspect'),async()=>{
  const output=$('mp-link-result'),link=$('mp-link-open');output.replaceChildren();link.hidden=true;link.removeAttribute('href');
  const user=getAuth().currentUser;if(!user){output.textContent='Iniciá sesión.';return;}
  output.textContent='Consultando plan en Mercado Pago…';
  try{
   const r=await fetch('/.netlify/functions/club-mp-link-probe',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({plan:$('mp-link-input').value.trim()})});
   const d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'No se pudo verificar el enlace.');
   output.replaceChildren(el('p',d.plan.name+' · '+money(d.plan.priceCents)+' / mes · '+d.plan.status),el('p','Plan verificado: '+d.plan.id),el('p','Suscripciones informadas: '+d.total+' · vinculaciones verificadas: '+d.verified.length));
   for(const row of d.verified)output.append(el('p','Suscripción '+row.id+' · '+mpLabel(row.status)+' · ID de plan coincidente'+(row.referenceReturned?' · referencia presente':' · sin referencia')));
   if(d.partial)output.append(el('p','Consulta parcial: no permite determinar todas las vinculaciones.'));
   if(d.plan.status==='active'){link.href=d.plan.checkoutUrl;link.hidden=false;}
  }catch(e){output.textContent=e.message;}
 });}
 $('mp-check').onclick=()=>run($('mp-check'),async()=>{
  if(!mpAvailable)return;
  const user=getAuth().currentUser;if(!user)throw Error('Iniciá sesión.');
  const r=await fetch('/.netlify/functions/club-mp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action:'connection'})});
  const d=await r.json();$('mp-result').textContent=d.message||'No se pudo verificar.';if(!r.ok||!d.ok)throw Error(d.message||'No se pudo verificar.');if(mpLive&&d.connected===true&&d.enabled===false)$('mp-result').textContent='Conexión correcta. Contrataciones deshabilitadas: en Netlify → Production, cambiá CLUB_MP_LIVE_ENABLED a 1 y redesplegá. No hace falta cambiar las credenciales.';
 });
 $('wallet-sync').onclick=()=>run($('wallet-sync'),async()=>{
  if(!mpAvailable||!selected)return;const id=selected.id;
  $('wallet-state').textContent='Actualizando tarjeta existente…';
  try{const d=await mpAdmin('admin-sync-wallet',{id});await load();const m=rows.find(x=>x.id===id)||requests.find(x=>x.id===id);if(selected?.id===id){if(m)selectMember(m);$('wallet-state').textContent=({'updated':d.titleConfirmed?'Google confirmó el título '+d.programName+' y la actualización del pase.':'Google confirmó la actualización de la tarjeta.','pending':'Actualización pendiente. Podés reintentar.','not-issued':'El cliente todavía no tiene una tarjeta emitida.'}[d.status]||d.status);}}
  catch(e){$('wallet-state').textContent=e.message;}
 });
 $('mp-cancel-renewal').onclick=()=>run($('mp-cancel-renewal'),async()=>{
  if(!mpAvailable||!selected)return;const id=selected.id,name=selected.name;
  if(!confirm('¿Cancelar los futuros débitos de '+name+' en Mercado Pago? Se conserva la vigencia abonada. No se realiza una devolución.'))return;
  $('mp-sync-result').textContent='Verificando cancelación con Mercado Pago…';
  try{const d=await mpAdmin('admin-cancel-renewal',{id,confirm:true});await load();const m=rows.find(x=>x.id===id)||requests.find(x=>x.id===id);if(selected?.id===id){if(m)selectMember(m);$('mp-sync-result').textContent=d.message;}window.dispatchEvent(new Event('ds-push-received'));}
  catch(e){$('mp-sync-result').textContent=e.message;}
 });
 $('mp-copy-email').onclick=()=>run($('mp-copy-email'),async()=>{
  const email=selected?.subscription?.payerEmail;if(!email)return;
  try{await navigator.clipboard.writeText(email);$('mp-email-copy-status').textContent='Correo copiado.';}catch{$('mp-email-copy-status').textContent='No se pudo copiar automáticamente. Seleccioná el correo y copialo.';}
 });
 $('mp-sync-member').onclick=()=>run($('mp-sync-member'),async()=>{
  if(!mpAvailable||!selected?.subscription)return;
  const id=selected.id,user=getAuth().currentUser;if(!user)throw Error('Iniciá sesión.');
  $('mp-sync-result').textContent='Consultando suscripción y pagos…';
  try{
   const r=await fetch('/.netlify/functions/club-mp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action:'admin-sync-member',id})});
   const d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'No se pudo sincronizar.');
   await load();const m=rows.find(x=>x.id===id)||requests.find(x=>x.id===id);
   if(selected?.id===id){if(m)selectMember(m);$('mp-sync-result').textContent=d.message+(d.limited?' Se consultó una página de facturas.':'');}
   status(d.message);
  }catch(e){$('mp-sync-result').textContent=e.message;throw e;}
 });
 $('reload').onclick=()=>run($('reload'),()=>load());
 $('more').onclick=()=>run($('more'),()=>load(true));
 $('search').oninput=renderMembers;$('filter').onchange=renderMembers;
 $('new-plan').onclick=()=>run($('new-plan'),()=>editPlan(null));
 $('add-benefit').onclick=()=>{if($('benefits').children.length<20)benefitRow();};
 $('close-plan').onclick=()=>{$('plan-editor').hidden=true;};
 $('plan-editor').onsubmit=e=>{e.preventDefault();run($('save-plan'),async()=>{
  const benefits=readItems();
  await api('club-save-plan',{plan:{id:editing,name:$('plan-name').value,priceCents:Math.round(Number($('plan-price').value)*100),active:$('plan-active').checked,benefits}});$('plan-editor').hidden=true;await load();status('Plantilla guardada. Los ítems son informativos; las membresías vigentes conservan sus beneficios pactados.');
 });};
 $('member-plan').onchange=()=>{const p=plans.find(p=>p.id===$('member-plan').value);$('member-price').textContent=p?money(p.priceCents)+' / 30 días':'Seleccioná un plan';};
 $('member-activate').onclick=()=>run($('member-activate'),async()=>{
  const p=plans.find(p=>p.id===$('member-plan').value&&p.active),method=$('payment-method').value;if(!selected||!p)throw Error('Seleccioná un plan habilitado.');
  const signature=JSON.stringify([selected.id,p.id,p.priceCents,method]);if(paymentAttempt?.signature!==signature)paymentAttempt={signature,id:crypto.randomUUID()};
  if(!confirm('¿Confirmar que recibiste '+money(p.priceCents)+' por '+p.name+'? Registra el cobro del Club; no lo ingresa en Caja automáticamente.'))return;
  const d=await api('club-activate',{id:selected.id,planId:p.id,expectedCents:p.priceCents,method,requestId:paymentAttempt.id,confirm:true});paymentAttempt=null;await updateSelected(d);status('Membresía guardada. No se duplicó ningún cobro de Caja.');
 });
 $('dismiss-request').onclick=()=>run($('dismiss-request'),async()=>{
  if(!selected||!confirm('¿Cerrar esta solicitud sin activar una membresía ni registrar un cobro?'))return;
  await updateSelected(await api('club-dismiss-request',{id:selected.id,confirm:true}));status('Solicitud cerrada.');
 });
 $('member-cancel').onclick=()=>run($('member-cancel'),async()=>{if(!selected||!confirm('¿Cancelar el acceso a beneficios desde ahora? No reintegra el importe pagado.'))return;await updateSelected(await api('club-cancel',{id:selected.id,confirm:true}));status('Membresía cancelada.');});
 $('member-reset').onclick=async()=>{
  const b=$('member-reset'),m=selected;if(!m||b.disabled)return;
  if(!confirm('¿Reiniciar el registro de '+m.name+'? Se liberará su DNI, perderá sus sellos y su tarjeta anterior dejará de ser válida. No se devuelve ni elimina ningún cobro.'))return;
  if(prompt('Escribí REINICIAR para confirmar la baja del registro:')!=='REINICIAR')return;
  b.disabled=true;$('member-reset-result').textContent='Verificando y reiniciando registro…';
  try{
   const d=await api('retire-member',{id:m.id,mode:'reset',confirm:true});
   rows=rows.filter(x=>x.id!==m.id);requests=requests.filter(x=>x.id!==m.id);
   if(selected?.id===m.id){selected=null;paymentAttempt=null;$('member-editor').hidden=true;}
   renderMembers();
   const message='Registro reiniciado. El DNI ya puede registrarse nuevamente. '+(d.revocation==='revoked'?'Baja de Wallet confirmada.':'Baja de Wallet pendiente; revisá Wallets.');
   try{await load();await onMemberRetired?.(m.id);}catch{status(message+' Recargá la página para actualizar el listado.');return;}
   status(message);
  }catch(e){$('member-reset-result').textContent=e.message;if(selected?.id===m.id)b.disabled=false;}
 };
 $('close-member').onclick=()=>{$('member-editor').hidden=true;selected=null;paymentAttempt=null;};
 $('member-history').onclick=()=>run($('member-history'),async()=>{if(!selected)return;const out=$('ledger');out.replaceChildren();const d=await api('club-history',{id:selected.id});for(const v of d.items)out.append(el('p',new Date(v.at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'})+' · '+(v.type==='mp-payment'?'Mercado Pago · '+money(v.amountCents)+' · '+mpLabel(v.status)+(v.refundedCents?' · Devuelto '+money(v.refundedCents):'')+' · ID '+v.paymentId:v.type==='payment'?'Cobro '+money(v.amountCents)+' · '+v.method:v.label+' · Costo '+money(v.costCents))));if(!d.items.length)out.append(el('p','Sin movimientos.'));if(d.limited)out.append(el('small','Consulta limitada a 100 registros.'));});
 return {load:()=>load().catch(e=>status(e.message))};
}
