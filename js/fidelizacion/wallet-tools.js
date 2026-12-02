// Administrative Google proximity and bulk synchronization controllers.
export function setupLoyaltyWalletTools({$,api,run,node,auth,getTab}){
let locationsLoaded=false;
function locationValues(){const raw=$('locations').value.trim();if(!raw)return [];return raw.split(/\n+/).map(line=>{const s=line.split(',').map(v=>v.trim());if(s.length!==2||s.some(v=>!/^[-+]?\d+(?:\.\d+)?$/.test(v)))throw Error('Formato: latitud, longitud (usar punto decimal).');const [latitude,longitude]=s.map(Number);if(Math.abs(latitude)>90||Math.abs(longitude)>180)throw Error('Coordenadas fuera de rango.');return {latitude,longitude};});}
function showLocations(d){$('locations').value=d.locations.map(p=>p.latitude+', '+p.longitude).join('\n');$('location-form').hidden=false;locationsLoaded=true;$('location-status').textContent=(d.locations.length?d.locations.length+' ubicación(es) configurada(s) en Google Wallet.':'Sin ubicaciones configuradas.')+' Estado de clase: '+(d.reviewStatus||'sin estado')+(d.verified?' · Coordenadas verificadas por lectura de Google.':'')+(!d.locations.length&&d.legacyLocations?' · Hay coordenadas antiguas que no activan cercanía. Guardá las actuales.':'');}
async function loadLocations(){$('location-status').textContent='Consultando Google Wallet…';showLocations(await api('locations-get'));}
$('locations-load').onclick=()=>run($('locations-load'),async()=>{try{await loadLocations();}catch(e){$('location-status').textContent=e.message;}});
$('location-form').onsubmit=e=>{e.preventDefault();run(e.submitter||$('location-form').querySelector('button[type=submit]')||$('location-form').querySelector('button:last-child'),async()=>{try{const locations=locationValues();if(locations.length>10)throw Error('Máximo 10 ubicaciones.');if(!confirm(locations.length?'¿Guardar estas ubicaciones para todas las tarjetas de esta plantilla?':'¿Eliminar todas las ubicaciones de esta plantilla?'))return;showLocations(await api('locations-save',{locations,confirm:true}));}catch(e){$('location-status').textContent=e.message;}});};
$('local-position').onclick=()=>{const line='-33.01032428506713, -58.51843922126401';const current=$('locations').value.trim();if(current&&!confirm('¿Reemplazar las coordenadas actuales del formulario por las de Dulce Sall? Todavía no se guardará en Google.'))return;$('locations').value=line;$('location-status').textContent='Coordenadas del local cargadas. Revisá el punto y presioná Guardar ubicaciones en Wallet.';};
$('use-position').onclick=()=>{if(!navigator.geolocation){$('location-status').textContent='Ubicación no disponible en este navegador.';return;}if(!confirm('Usá esta opción únicamente si estás físicamente en el local. ¿Continuar?'))return;$('location-status').textContent='Obteniendo ubicación del dispositivo…';navigator.geolocation.getCurrentPosition(p=>{const line=p.coords.latitude.toFixed(6)+', '+p.coords.longitude.toFixed(6);$('locations').value=($('locations').value.trim()?$('locations').value.trim()+'\n':'')+line;$('location-status').textContent='Coordenadas obtenidas. Precisión aproximada: '+Math.round(p.coords.accuracy)+' m. Revisá el punto antes de guardar.';},()=>{$('location-status').textContent='No se pudo obtener la ubicación. Copiá las coordenadas de Google Maps.';},{enableHighAccuracy:true,timeout:12000,maximumAge:0});};
$('open-map').onclick=()=>{try{const p=locationValues()[0];if(!p)throw Error('Ingresá primero las coordenadas.');window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.latitude+','+p.longitude),'_blank','noopener,noreferrer');}catch(e){$('location-status').textContent=e.message;}};


let walletBulkPoll=null;
async function startWalletWorker(){
 const user=auth.currentUser;if(!user)throw Error('Sesión vencida.');
 const r=await fetch('/.netlify/functions/loyalty-wallet-sync-background',{method:'POST',headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},body:'{}'});
 if(!r.ok)throw Error('No se pudo iniciar el proceso. Usá Continuar pendientes.');
}
async function loadBulkWallet(){
 clearTimeout(walletBulkPoll);const d=await api('wallet-bulk-status'),job=d.job,out=$('wallet-bulk-status'),counts=$('wallet-bulk-counts'),err=$('wallet-bulk-errors'),resume=$('wallet-bulk-resume'),start=$('wallet-bulk-start');
 if(!job){out.textContent='Todavía no hay sincronizaciones generales.';counts.hidden=true;err.hidden=true;resume.hidden=true;start.disabled=false;return;}
 const active=['queued','running','paused'].includes(job.state),canResume=active&&(!job.leaseUntil||job.leaseUntil<=Date.now());
 start.disabled=active;resume.hidden=!canResume;counts.hidden=false;counts.replaceChildren();
 const labels={queued:'En cola',running:'Procesando',paused:'Pausada',completed:'Finalizada'};
 out.textContent=(labels[job.state]||job.state)+' · '+job.processed+' clientes revisados'+(job.workerError?' · '+job.workerError:'')+(job.state==='completed'&&job.pending?' · Revisá los errores y repetí después de resolverlos.':'');
 for(const [label,value] of [['Clientes revisados',job.processed],['Google actualizado',job.googleUpdated],['Apple aceptado',job.appleUpdated],['Sin pase emitido',job.skipped],['Con pendientes',job.pending]]){const box=node('div','');box.append(node('strong',String(value||0)),node('span',label));counts.append(box);}
 err.hidden=!job.errors?.length;$('wallet-bulk-error-list').replaceChildren();for(const e of job.errors||[]){$('wallet-bulk-error-list').append(node('p',e.name+' · '+e.detail));}
 if(job.pending>(job.errors||[]).length)$('wallet-bulk-error-list').append(node('small','Se muestran los primeros 30 errores.'));
 if(active&&getTab()==='wallet')walletBulkPoll=setTimeout(()=>loadBulkWallet().catch(e=>{out.textContent=e.message;}),3500);
}
$('wallet-bulk-start').onclick=async()=>{if(!confirm('¿Sincronizar todas las tarjetas emitidas? No se enviarán promociones.'))return;const b=$('wallet-bulk-start');b.disabled=true;try{await api('wallet-bulk-start',{confirm:true});await startWalletWorker();await loadBulkWallet();}catch(e){$('wallet-bulk-status').textContent=e.message;try{await loadBulkWallet();}catch{} }};
$('wallet-bulk-resume').onclick=()=>run($('wallet-bulk-resume'),async()=>{await startWalletWorker();await loadBulkWallet();});
$('wallet-bulk-refresh').onclick=()=>run($('wallet-bulk-refresh'),loadBulkWallet);


return {loadLocations,loadBulkWallet,locationsLoaded:()=>locationsLoaded};
}
