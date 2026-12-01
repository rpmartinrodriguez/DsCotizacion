import {eligibleReward,rewardDiscountCents} from '../../shared/loyalty-reward.mjs?v=1';
export function setupPOSLoyalty(auth){
 const $=id=>document.getElementById('pos-loyal-'+id),root=$('box'),dni=$('dni'),register=$('register'),msg=$('status'),result=$('result'),retry=$('retry');
 let clubAttempt=null,clubCaja=()=>null,clubAttemptBusy=false,resultLink=null,member=null,version=0,busy=false,registrationLink=null,lookupTimer=null,selectedProduct='',getItems=()=>[],getProducts=()=>[],onChange=()=>{};
 const fmt=n=>Number(n).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
 const rewardBox=$('reward'),rewardSelect=$('reward-product');
 async function api(action,data={}){
  const user=auth.currentUser;if(!user)throw Error('Iniciá sesión.');
  const r=await fetch('/.netlify/functions/fidelizacion',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action,...data})});
  const d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'No se pudo consultar fidelización.');return d;
 }
 const normalized=()=>dni.value.replace(/\D/g,'');
 function state(value,text=''){root.dataset.state=value;msg.textContent=text;}
 function clear(){clearTimeout(lookupTimer);lookupTimer=null;version++;busy=false;member=null;selectedProduct='';registrationLink=null;rewardBox.hidden=true;$('coupons').hidden=true;$('club').hidden=true;register.hidden=true;$('open-register').hidden=true;$('member-info').hidden=true;$('link-wrap').hidden=true;$('clear').hidden=!dni.value;state('idle');onChange();}
 function reset(){dni.value='';clear();for(const id of ['name','phone','birthdate'])$(id).value='';$('accept').checked=false;$('consent').checked=false;}
 function couponList(container,coupons,action){container.replaceChildren();container.hidden=!coupons?.length;for(const c of coupons||[]){const row=document.createElement('div'),title=document.createElement('strong'),desc=document.createElement('small');title.textContent=c.title;desc.textContent=c.message+' · vence '+new Date(c.expiresAt).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});row.append(title,desc);if(action){const btn=document.createElement('button');btn.type='button';btn.textContent='Registrar canje';btn.onclick=()=>action(c,btn);row.append(btn);}container.append(row);}}
 function renderClub(m){
  const root=$('club');root.replaceChildren();root.hidden=!m.club;if(!m.club)return;
  const title=document.createElement('strong');title.textContent=m.club.name+' · '+(m.club.status==='active'?'Activo':'No vigente');root.append(title);
  for(const b of m.club.benefits||[]){
   if(b.type&&b.type!=='product'){const info=document.createElement('div'),label=document.createElement('strong'),detail=document.createElement('small');label.textContent=b.label;detail.textContent=m.club.status==='active'?(b.conditions||'Beneficio comercial del plan; verificar condiciones.'):'Membresía no vigente';info.append(label,detail);root.append(info);continue;}
   const row=document.createElement('div'),label=document.createElement('small'),btn=document.createElement('button');
   label.textContent=b.label+' · '+b.remaining+'/'+b.limit+' disponibles';btn.type='button';btn.textContent=b.remaining?'Canjear beneficio':'Agotado';btn.disabled=!b.remaining||m.club.status!=='active'||clubAttemptBusy;
   btn.onclick=async()=>{
    if(clubAttemptBusy||member?.id!==m.id)return;
    const cajaId=clubCaja();if(!cajaId){alert('Abrí una caja para registrar el consumo.');return;}
    if(getItems().length){alert('Registrá el beneficio por separado, con el carrito vacío.');return;}
    if(!confirm('¿Entregar '+b.label+' a '+m.name+'? No genera cobro ni sellos.'))return;
    const signature=[m.id,b.id,cajaId].join('|');if(clubAttempt?.signature!==signature)clubAttempt={signature,id:crypto.randomUUID()};
    clubAttemptBusy=true;btn.disabled=true;const v=version;
    try{const r=await api('pos-club-use',{id:m.id,benefitId:b.id,cajaId,requestId:clubAttempt.id,confirm:true});clubAttempt=null;if(version===v&&member?.id===m.id){member={...m,club:r.club};state('found',r.simulated?'Canje de prueba registrado. Stock real intacto.':'Beneficio entregado. No se generó un cobro.');}}
    catch(e){if(version===v)state('error',e.message);}finally{clubAttemptBusy=false;if(version===v&&member?.id===m.id)renderClub(member);}
   };row.append(label,btn);root.append(row);
  }
 }
 function showMember(m){
  member=m;state('found');register.hidden=true;$('open-register').hidden=true;$('clear').hidden=false;$('member-info').hidden=false;
  $('name-display').textContent=m.name;$('balance').textContent=m.stamps+' / '+m.goal;
  const dots=$('dots');dots.replaceChildren();dots.hidden=m.goal>12;
  if(!dots.hidden)for(let i=0;i<m.goal;i++){const dot=document.createElement('span');if(i<m.stamps){dot.className='filled';dot.textContent='✓';}dots.append(dot);}
  renderClub(m);couponList($('coupons'),m.coupons);$('progress').textContent=m.stamps>=m.goal?'¡Objetivo alcanzado! '+(m.reward||''):'Le faltan '+(m.goal-m.stamps)+' sellos'+(m.reward?' para '+m.reward:'.');onChange();
 }
 async function copyPrivate(url,button){
  if(!url)return;
  try{await navigator.clipboard.writeText(url);const prev=button.textContent;button.textContent='Enlace copiado';setTimeout(()=>{button.textContent=prev;},1800);}
  catch{window.prompt('Copiá este enlace privado y compartilo únicamente con el cliente:',url);}
 }
 $('copy-link').onclick=()=>copyPrivate(registrationLink?.url,$('copy-link'));
 $('result-copy-link').onclick=()=>copyPrivate(resultLink,$('result-copy-link'));
 $('clear').onclick=()=>{reset();dni.focus();};
 $('open-register').onclick=()=>{register.hidden=false;$('open-register').hidden=true;$('name').focus();};
 dni.oninput=()=>{dni.value=normalized().slice(0,8);clear();if(dni.value.length>=7)lookupTimer=setTimeout(()=>{if(!dni.disabled)void lookup();},dni.value.length===8?300:850);};
 async function lookup(){
  clear();const v=++version,doc=normalized();
  if(!/^\d{7,8}$/.test(doc)){state('error','Ingresá un DNI de 7 u 8 dígitos.');return;}
  state('loading','Consultando…');busy=true;
  try{const d=await api('pos-lookup',{dni:doc});if(v!==version)return;if(d.found)showMember(d.member);else{state('missing','No encontramos ese DNI.');$('open-register').hidden=false;}}catch(e){if(v===version)state('error',e.message);}finally{if(v===version)busy=false;}
 }
 dni.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!busy&&!member&&dni.value.length>=7)void lookup();}};
 dni.onblur=()=>{if(lookupTimer&&dni.value.length>=7&&!dni.disabled&&!busy&&!member)void lookup();};
 $('create').onclick=async()=>{
  if(busy)return;const v=++version;busy=true;$('create').disabled=true;
  try{const d=await api('pos-register',{dni:normalized(),name:$('name').value,phone:$('phone').value,birthdate:$('birthdate').value,accept:$('accept').checked,consent:$('consent').checked});if(v!==version)return;showMember(d.member);registrationLink={id:d.member.id,url:d.url};$('link-wrap').hidden=false;state('found','Alta realizada. Compartí su enlace privado.');}catch(e){if(v===version)state('error',e.message);}finally{if(v===version)busy=false;$('create').disabled=false;}
 };
 function selected(){return member&&!busy?member.id:null;}
 function options(){
  if(!member||member.stamps<member.goal||!member.rewardPercent||!member.reward)return [];
  const products=getProducts();return getItems().filter(i=>Number(i.cantidad)>0&&eligibleReward(products.find(p=>p.id===i.id),i.modoVenta,member)&&rewardDiscountCents(Number(i.precio),member.rewardPercent)>0);
 }
 function quote(){
  const line=options().find(i=>i.id===selectedProduct);if(!line)return null;
  return {productId:line.id,discountCents:rewardDiscountCents(Number(line.precio),member.rewardPercent),goal:member.goal,percent:member.rewardPercent};
 }
 function renderReward(){
  const can=member&&member.stamps>=member.goal&&member.rewardPercent>0&&member.reward;
  rewardBox.hidden=!can;if(!can){selectedProduct='';return;}
  const list=options();if(!list.some(i=>i.id===selectedProduct))selectedProduct='';
  const empty=document.createElement('option');empty.value='';empty.textContent='Sin canjear premio';rewardSelect.replaceChildren(empty);
  for(const i of list){const o=document.createElement('option');o.value=i.id;o.textContent=i.nombre+' · −'+fmt(rewardDiscountCents(Number(i.precio),member.rewardPercent)/100);rewardSelect.append(o);}
  rewardSelect.value=selectedProduct;$('reward-label').textContent=member.reward;
  const q=quote();$('reward-note').textContent=q?'Se descuentan '+q.goal+' sellos al confirmar. Ahorro: '+fmt(q.discountCents/100):list.length?'Elegí un producto si el cliente quiere canjear.':'Agregá un producto incluido en el premio.';
 }
 rewardSelect.onchange=()=>{selectedProduct=rewardSelect.value;onChange();};
 function bindCart(items,products,change){getItems=items;getProducts=products;onChange=change;}
 function bindClubCaja(getter){clubCaja=getter;}
 async function redeem(data){const d=await api('pos-reward-checkout',data);showResult({...d,saleId:data.saleId});return d;}
 
 async function restore(id){
  reset();if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return;
  state('loading','Recuperando miembro de la venta en espera…');const v=++version;busy=true;
  try{const d=await api('pos-restore-member',{id});if(v!==version)return;if(d.found){dni.value=d.dni;showMember(d.member);}else state('missing','El miembro ya no está activo. Podés consultar otro DNI o cobrar sin fidelización.');}
  catch(e){if(v===version)state('error','No se pudo recuperar el miembro. Podés consultar el DNI o cobrar sin fidelización.');}finally{if(v===version)busy=false;}
 }
 function lock(value){for(const e of root.querySelectorAll('input,button,select'))e.disabled=value;}
 function freeze(){clearTimeout(lookupTimer);lookupTimer=null;version++;busy=false;}
 function showResult(d){
  couponList($('result-coupons'),d.coupons,async(c,btn)=>{if(!confirm('¿Registrar este cupón como utilizado en la venta ya guardada? No modifica el importe cobrado.'))return;btn.disabled=true;try{const r=await api('pos-coupon-use',{id:d.id,couponId:c.id,saleId:d.saleId,confirm:true});couponList($('result-coupons'),r.coupons,null);$('result-text').textContent+=' · Cupón registrado como utilizado.';}catch(e){alert(e.message);btn.disabled=false;}});
  result.hidden=false;$('result-title').textContent=d.name+' · '+d.stamps+' / '+d.goal+' sellos';$('result-text').textContent=(d.spent?'Premio canjeado · −'+d.spent+' sellos. ':'')+(d.added?'+'+d.added+' sello(s) acreditado(s). ':'Esta venta no suma sellos según la regla actual. ')+(d.stamps>=d.goal?'¡Objetivo alcanzado! '+(d.reward||''):'Le faltan '+(d.goal-d.stamps)+' sello(s).')+((d.wallet==='pending'||d.apple==='pending')?' Wallet pendiente de actualizar.':'');
  resultLink=registrationLink?.id===d.id?registrationLink.url:null;$('result-link-wrap').hidden=!resultLink;
 }
 async function credit(id){try{const d=await api('pos-credit',{saleId:id});showResult({...d,saleId:id});return true;}catch(e){result.hidden=false;$('result-coupons').hidden=true;$('result-link-wrap').hidden=true;$('result-title').textContent='Venta guardada · sellos pendientes';$('result-text').textContent=e.message+' No vuelvas a cobrar. Reintentá la acreditación desde Mostrador.';retry.hidden=false;return false;}}
 async function recover(){retry.disabled=true;try{const d=await api('pos-pending');if(!d.items.length){alert('No hay acreditaciones pendientes de tus ventas.');return;}let ok=0;for(const v of d.items)if(await credit(v.id))ok++;alert(ok+' de '+d.items.length+' acreditaciones recuperadas. No se cobraron ventas nuevas.');retry.hidden=ok===d.items.length&&!d.limited;}catch(e){alert(e.message);}finally{retry.disabled=false;}}
 retry.onclick=recover;$('result-close').onclick=()=>{result.hidden=true;resultLink=null;$('result-link-wrap').hidden=true;};
 async function checkPending(){try{const d=await api('pos-pending');retry.hidden=!d.items.length;}catch{}}
 reset();return {reset,selected,lock,freeze,restore,credit,checkPending,bindCart,bindClubCaja,renderReward,quote,redeem};
}
