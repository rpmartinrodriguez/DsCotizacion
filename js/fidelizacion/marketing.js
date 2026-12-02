// Original campaign controller; read live state through explicit accessors.
export function setupLoyaltyMarketing({$,api,run,node,auth,load,getRows,getProgram,getNext,getReady}){
let pushSelected=new Set(),pushAll=false,pushExcluded=new Set(),pushHistoryLoaded=false,campaignBusy=false;
function eligible(){return getRows().filter(m=>m.state==='registered'&&m.consent);}
function targets(){const q=$('push-search').value.trim().toLowerCase(),s=$('push-segment').value;return eligible().filter(m=>[m.name,m.phone,m.dni,m.card].join(' ').toLowerCase().includes(q)&&(s==='all'||s==='near'&&m.stamps===getProgram().goal-1||s==='goal'&&m.stamps>=getProgram().goal||s==='new'&&!m.purchaseCount));}
function renderTargets(){
 const available=new Set(eligible().map(m=>m.id));for(const id of pushSelected)if(!available.has(id))pushSelected.delete(id);
 const visible=targets();$('push-targets').replaceChildren();
 for(const m of visible){const label=node('label',''),c=document.createElement('input');c.type='checkbox';c.checked=pushAll?!pushExcluded.has(m.id):pushSelected.has(m.id);c.disabled=campaignBusy;c.onchange=()=>{if(pushAll){if(c.checked)pushExcluded.delete(m.id);else pushExcluded.add(m.id);}else if(c.checked)pushSelected.add(m.id);else pushSelected.delete(m.id);$('campaign-confirm').checked=false;updatePushCount();};label.append(c,node('span',m.name+' · '+m.stamps+' sellos · '+(m.googleSaved?'Google guardada':m.googleIssued?'Google por verificar':'Sin pase Google confirmado')+(m.appleIssued?' · Apple emitida':'')));$('push-targets').append(label);}
 if(!visible.length)$('push-targets').append(node('p','No hay miembros con consentimiento en este filtro. Revisá la búsqueda, las páginas restantes o la autorización del cliente.'));
 $('push-more').hidden=!getNext();$('push-more').disabled=campaignBusy;
 $('push-global').textContent=getProgram().promotions?'Avisos comerciales habilitados.':'Avisos comerciales desactivados en Ajustes.';
 updatePushCount();
}
function audienceSelected(){return pushAll||pushSelected.size>0;}
function audienceLabel(){return pushAll?'todos los miembros autorizados del filtro'+(pushExcluded.size?' salvo '+pushExcluded.size+' excluidos':''):pushSelected.size+' cliente(s) seleccionados';}
function audiencePayload(){return pushAll?{ids:[],audience:{mode:'all',segment:$('push-segment').value,search:$('push-search').value.trim(),exclude:[...pushExcluded]}}:{ids:[...pushSelected]};}
function updatePushCount(){$('push-count').textContent=audienceLabel()+' · '+targets().length+' visibles'+(pushAll?' · incluye todas las páginas':getNext()?' · hay más páginas':'');$('campaign-submit').disabled=campaignBusy||!getReady()||!getProgram().promotions||!audienceSelected();$('marketing-create').disabled=campaignBusy||!getProgram().promotions||!audienceSelected();}
function clearTargetFilter(){pushSelected.clear();pushAll=false;pushExcluded.clear();$('campaign-confirm').checked=false;renderTargets();}
$('push-search').oninput=clearTargetFilter;$('push-segment').onchange=clearTargetFilter;
$('push-select').onclick=()=>{if(campaignBusy)return;pushAll=true;pushSelected.clear();pushExcluded.clear();$('campaign-confirm').checked=false;renderTargets();$('campaign-status').textContent='Selección completa: se incluirán todos los clientes autorizados que coincidan con el filtro, aunque no estén cargados en pantalla.';};
$('push-clear').onclick=()=>{if(!campaignBusy)clearTargetFilter();};
$('push-more').onclick=()=>run($('push-more'),async()=>{if(getNext())await load(true);renderTargets();});
function noticePreview(){$('campaign-preview-title').textContent=$('campaign-title').value?'Dulce Sall · '+$('campaign-title').value:'Título de la notificación';$('campaign-preview-message').textContent=$('campaign-message').value||'Tu mensaje aparecerá en la tarjeta y podrá generar un aviso.';$('campaign-confirm').checked=false;}
$('campaign-title').oninput=noticePreview;$('campaign-message').oninput=noticePreview;
const templates={promo:['Novedades de Dulce Sall','Tenemos novedades y beneficios para vos. Consultá las condiciones en el local.'],reward:['Tu tarjeta Dulce Sall','Consultá tus sellos y beneficios disponibles en el local.'],birthday:['¡Feliz cumpleaños!','De parte de Dulce Sall, te deseamos un día muy especial.']};
for(const btn of document.querySelectorAll('[data-push-template]'))btn.onclick=()=>{const [title,message]=templates[btn.dataset.pushTemplate];$('campaign-title').value=title;$('campaign-message').value=message;noticePreview();};
async function loadPushHistory(){const d=await api('push-history');$('push-history').replaceChildren();if(!d.items.length)$('push-history').append(node('p','Todavía no hay envíos registrados.'));for(const [i,v] of d.items.entries()){const row=node('article','');row.className='loyal-history-item'+(i===0?' latest':'');if(i===0)row.append(node('small','Último intento registrado'));row.append(node('strong',v.title||'Aviso'),node('p',v.message||''),node('small',new Date(v.at).toLocaleString('es-AR')+' · '+(v.status||'sin estado')+' · '+v.card));$('push-history').append(row);}if(d.limited)$('push-history').append(node('p','Últimos 100 intentos del entorno, filtrados para este sitio.'));pushHistoryLoaded=true;}
$('push-history-reload').onclick=()=>run($('push-history-reload'),loadPushHistory);
$('campaign-form').onsubmit=async e=>{
 e.preventDefault();if(campaignBusy||!getProgram().promotions||!getReady()||!audienceSelected()||!$('campaign-confirm').checked)return;
 await saveMarketing(true);
};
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


return {renderTargets,loadPushHistory,loadMarketing,historyLoaded:()=>pushHistoryLoaded};
}
