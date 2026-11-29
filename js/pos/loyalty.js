export function setupPOSLoyalty(auth){
 const $=id=>document.getElementById('pos-loyal-'+id),root=$('box'),dni=$('dni'),register=$('register'),msg=$('status'),result=$('result'),retry=$('retry');
 let member=null,version=0,busy=false,registrationQr=null,lookupTimer=null;
 async function api(action,data={}){
  const user=auth.currentUser;if(!user)throw Error('Iniciá sesión.');
  const r=await fetch('/.netlify/functions/fidelizacion',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action,...data})});
  const d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'No se pudo consultar fidelización.');return d;
 }
 const normalized=()=>dni.value.replace(/\D/g,'');
 function state(value,text=''){root.dataset.state=value;msg.textContent=text;}
 function clear(){clearTimeout(lookupTimer);lookupTimer=null;version++;busy=false;member=null;registrationQr=null;register.hidden=true;$('open-register').hidden=true;$('member-info').hidden=true;$('qr-wrap').hidden=true;$('clear').hidden=!dni.value;state('idle');}
 function reset(){dni.value='';clear();for(const id of ['name','phone','birthdate'])$(id).value='';$('accept').checked=false;$('consent').checked=false;}
 function showMember(m){
  member=m;state('found');register.hidden=true;$('open-register').hidden=true;$('clear').hidden=false;$('member-info').hidden=false;
  $('name-display').textContent=m.name;$('balance').textContent=m.stamps+' / '+m.goal;
  const dots=$('dots');dots.replaceChildren();dots.hidden=m.goal>12;
  if(!dots.hidden)for(let i=0;i<m.goal;i++){const dot=document.createElement('span');if(i<m.stamps){dot.className='filled';dot.textContent='✓';}dots.append(dot);}
  $('progress').textContent=m.stamps>=m.goal?'¡Objetivo alcanzado! '+(m.reward||''):'Le faltan '+(m.goal-m.stamps)+' sellos'+(m.reward?' para '+m.reward:'.');
 }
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
  try{const d=await api('pos-register',{dni:normalized(),name:$('name').value,phone:$('phone').value,birthdate:$('birthdate').value,accept:$('accept').checked,consent:$('consent').checked});if(v!==version)return;showMember(d.member);registrationQr={id:d.member.id,src:d.qr};$('qr').src=d.qr;$('qr-wrap').hidden=false;state('found','Alta realizada. Mostrale el QR al cliente.');}catch(e){if(v===version)state('error',e.message);}finally{if(v===version)busy=false;$('create').disabled=false;}
 };
 function selected(){return member&&!busy?member.id:null;}
 async function restore(id){
  reset();if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return;
  state('loading','Recuperando miembro de la venta en espera…');const v=++version;busy=true;
  try{const d=await api('pos-restore-member',{id});if(v!==version)return;if(d.found){dni.value=d.dni;showMember(d.member);}else state('missing','El miembro ya no está activo. Podés consultar otro DNI o cobrar sin fidelización.');}
  catch(e){if(v===version)state('error','No se pudo recuperar el miembro. Podés consultar el DNI o cobrar sin fidelización.');}finally{if(v===version)busy=false;}
 }
 function lock(value){for(const e of root.querySelectorAll('input,button'))e.disabled=value;}
 function freeze(){clearTimeout(lookupTimer);lookupTimer=null;version++;busy=false;}
 function showResult(d){
  result.hidden=false;$('result-title').textContent=d.name+' · '+d.stamps+' / '+d.goal+' sellos';$('result-text').textContent=(d.added?'+'+d.added+' sello(s) acreditado(s). ':'Esta venta no suma sellos según la regla actual. ')+(d.stamps>=d.goal?'¡Objetivo alcanzado! '+(d.reward||''):'Le faltan '+(d.goal-d.stamps)+' sello(s).')+((d.wallet==='pending'||d.apple==='pending')?' Wallet pendiente de actualizar.':'');
  const ownQr=registrationQr?.id===d.id?registrationQr.src:null;$('result-qr-wrap').hidden=!ownQr;if(ownQr)$('result-qr').src=ownQr;
 }
 async function credit(id){try{const d=await api('pos-credit',{saleId:id});showResult(d);return true;}catch(e){result.hidden=false;$('result-qr-wrap').hidden=true;$('result-title').textContent='Venta guardada · sellos pendientes';$('result-text').textContent=e.message+' No vuelvas a cobrar. Reintentá la acreditación desde Mostrador.';retry.hidden=false;return false;}}
 async function recover(){retry.disabled=true;try{const d=await api('pos-pending');if(!d.items.length){alert('No hay acreditaciones pendientes de tus ventas.');return;}let ok=0;for(const v of d.items)if(await credit(v.id))ok++;alert(ok+' de '+d.items.length+' acreditaciones recuperadas. No se cobraron ventas nuevas.');retry.hidden=ok===d.items.length&&!d.limited;}catch(e){alert(e.message);}finally{retry.disabled=false;}}
 retry.onclick=recover;$('result-close').onclick=()=>{result.hidden=true;};
 async function checkPending(){try{const d=await api('pos-pending');retry.hidden=!d.items.length;}catch{}}
 reset();return {reset,selected,lock,freeze,restore,credit,checkPending};
}
