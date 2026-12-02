
import {getAuth,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-auth.js';
import {getFirestore,doc,getDoc} from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-firestore.js';
const dayNames=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
export function setupSupplierSchedule(app){
    const trigger=document.getElementById('btn-supplier-schedule');
    if(!trigger)return;
    const auth=getAuth(app),db=getFirestore(app);
    let allowed=false;
    onAuthStateChanged(auth,async user=>{
        allowed=false;trigger.hidden=true;
        if(!user||user.isAnonymous)return;
        try{
            const snap=await getDoc(doc(db,'usuarios',user.uid));
            if(auth.currentUser?.uid!==user.uid)return;
            allowed=snap.exists()&&snap.data().estado==='activo'&&snap.data().rol==='master';
            trigger.hidden=!allowed;if(allowed&&/^\d{4}-\d{2}-\d{2}$/.test(new URLSearchParams(location.search).get('supplierReport')||''))trigger.click();
        }catch(error){console.warn('Permisos de consulta automática no disponibles.');}
    });
    const dialog=document.createElement('dialog');
    dialog.className='ds-supplier-schedule-dialog';
    dialog.setAttribute('aria-labelledby','supplier-schedule-title');
    dialog.innerHTML='<form class="ds-supplier-schedule-form"><div class="ds-supplier-schedule-head"><h2 id="supplier-schedule-title">Consulta automática de proveedores</h2><button type="button" data-close aria-label="Cerrar">×</button></div><p>Seleccioná los días en que se consultarán los precios de los insumos vinculados a páginas de proveedores.</p><label class="ds-supplier-schedule-toggle"><input type="checkbox" data-enabled> <strong>Consultas automáticas activadas</strong></label><fieldset data-days><legend>Días de consulta</legend><div class="ds-supplier-schedule-days">'+dayNames.map((name,i)=>'<label><input type="checkbox" value="'+(i+1)+'"> <span>'+name+'</span></label>').join('')+'</div></fieldset><div class="ds-supplier-schedule-info"><label>Horario de consulta (Argentina) <input type="time" data-time required value="11:00"></label><p>Todos los insumos vinculados se consultan en una ejecución continua. Sólo recibirás una push si hay aumentos. No se modifican costos ni precios de venta automáticamente.</p><div data-report hidden></div></div><p data-status role="status" aria-live="polite"></p><div class="ds-supplier-schedule-actions"><button type="button" data-cancel class="btn-secondary">Cancelar</button><button type="submit" data-save class="btn-primary">Guardar configuración</button></div></form>';
    document.body.append(dialog);
    const form=dialog.querySelector('form'),enabled=dialog.querySelector('[data-enabled]'),fieldset=dialog.querySelector('[data-days]'),checks=[...fieldset.querySelectorAll('input')],status=dialog.querySelector('[data-status]'),save=dialog.querySelector('[data-save]'),time=dialog.querySelector('[data-time]'),report=dialog.querySelector('[data-report]');
    let loaded=false,busy=false;
    const sync=()=>{enabled.disabled=busy||!loaded;fieldset.disabled=busy||!loaded||!enabled.checked;time.disabled=busy||!loaded||!enabled.checked;save.disabled=busy||!loaded||location.hostname!=='dulce-app.netlify.app';};
    const setStatus=(text,kind='')=>{status.textContent=text;status.dataset.kind=kind;};
    const api=async(action,schedule,day)=>{
        if(!allowed||!auth.currentUser)throw Error('No tenés permisos para configurar las consultas.');
        const response=await fetch('/.netlify/functions/supplier-settings',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await auth.currentUser.getIdToken()},body:JSON.stringify({action,...(schedule?{schedule}:{}),...(day?{day}:{})})});
        let result;try{result=await response.json();}catch{throw Error('No se pudo consultar la configuración (HTTP '+response.status+').');}
        if(!response.ok||!result.ok)throw Error(result.message||'No se pudo guardar la configuración.');
        return action==='report'?result.report:result.schedule;
    };
    const apply=value=>{enabled.checked=value.enabled;time.value=value.time||'11:00';checks.forEach(input=>{input.checked=value.days.includes(Number(input.value));});};
    const reportDay=new URLSearchParams(location.search).get('supplierReport');
    async function loadReport(day){report.hidden=false;report.replaceChildren();const title=document.createElement('h3');title.textContent='Aumentos de proveedores · '+day;report.append(title);const data=await api('report',null,day);if(!data){report.append(document.createTextNode('No hay informe disponible.'));return;}const info=document.createElement('p');info.textContent=(data.done?'Consulta finalizada':'Consulta en curso')+' · '+(data.increases||[]).length+' aumentos';report.append(info);const fmt=n=>Number(n).toLocaleString('es-AR',{style:'currency',currency:'ARS'});for(const item of data.increases||[]){const row=document.createElement('div');row.className='ds-supplier-increase';const name=document.createElement('strong');name.textContent=item.name;const price=document.createElement('span');price.textContent=fmt(item.before)+' → '+fmt(item.next)+' (+'+Number(item.variation).toFixed(2)+'%)';row.append(name,price);report.append(row);}if(!data.increases?.length)report.append(document.createTextNode('No hubo aumentos.'));if(data.errors){const p=document.createElement('small');p.textContent=data.errors+' consultas no se pudieron completar.';report.append(p);}if(data.finishedAt){const p=document.createElement('small');p.textContent='Consulta finalizada: '+new Date(data.finishedAt).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'})+(data.pushAt?' · Push solicitada: '+new Date(data.pushAt).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'}):'');report.append(p);}}
    trigger.addEventListener('click',async()=>{
        if(!allowed||busy)return;
        if(!dialog.open)dialog.showModal();loaded=false;busy=true;sync();setStatus('Cargando configuración…');
        try{apply(await api('get'));loaded=true;setStatus(location.hostname==='dulce-app.netlify.app'?'':'Vista previa: configuración de producción sólo lectura.');const day=reportDay||new Date().toLocaleDateString('en-CA',{timeZone:'America/Argentina/Buenos_Aires'});if(/^\d{4}-\d{2}-\d{2}$/.test(day))await loadReport(day);}catch(e){setStatus(e.message,'error');}
        finally{busy=false;sync();}
    });
    enabled.addEventListener('change',sync);
    for(const btn of dialog.querySelectorAll('[data-close],[data-cancel]'))btn.addEventListener('click',()=>{if(!busy)dialog.close();});
    dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    form.addEventListener('submit',async e=>{
        e.preventDefault();if(!loaded||busy)return;
        const value={enabled:enabled.checked,days:checks.filter(x=>x.checked).map(x=>Number(x.value)),time:time.value};
        if(value.enabled&&!value.days.length){setStatus('Seleccioná al menos un día o desactivá las consultas.','error');return;}
        busy=true;sync();setStatus('Guardando…');
        try{apply(await api('save',value));setStatus('Configuración guardada. Se aplicará a las próximas consultas automáticas.','success');}
        catch(e){setStatus(e.message,'error');}finally{busy=false;sync();}
    });
}
