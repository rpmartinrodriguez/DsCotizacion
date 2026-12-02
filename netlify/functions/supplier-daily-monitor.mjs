import {admin,productionOrigin} from './lib/push-admin.mjs';
import {argentinaDay,shouldCheck,scheduleRef} from './lib/supplier-schedule.mjs';
import {runSignature} from './lib/supplier-run-auth.mjs';
export const config={schedule:'* * * * *'};
export default async function(){
 if(process.env.CONTEXT!=='production')return new Response('Sin consultas fuera de producción.');
 try{
  const {db}=admin(),now=new Date(),day=argentinaDay(now).key,settings=(await scheduleRef(db).get()).data();
  if(!shouldCheck(settings,now))return new Response('Fuera del horario configurado.');
  const run=(await db.collection('dsSupplierChecks').doc('v2-'+day).get()).data();
  if(run?.done&&(run.pushStatus==='sent'||run.pushStatus==='none'))return new Response('Consulta completada.');
  if(run?.leaseUntil>Date.now())return new Response('Consulta en curso.');
  const at=Date.now(),r=await fetch(productionOrigin+'/.netlify/functions/supplier-run-background',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({day,at,sig:runSignature(day,at)}),signal:AbortSignal.timeout(8000)});
  return new Response(r.ok?'Consulta solicitada.':'No se pudo iniciar la consulta.',{status:r.ok?200:503});
 }catch(e){console.warn('supplier scheduler',e.code||e.status||'error');return new Response('Consulta pendiente de iniciar.',{status:503});}
}
