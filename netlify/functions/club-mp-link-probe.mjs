import {admin,authorize,productionOrigin} from './lib/push-admin.mjs';
import {mpOriginAllowed,mpConfigFor,mpFor,requireSeller} from './lib/club-mp.mjs';
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const idValid=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const hosts=['www.mercadopago.com.ar','mercadopago.com.ar','www.mercadopago.com','mercadopago.com'];
export function planIdFromInput(value){
 if(typeof value!=='string'||value.length>2048)return '';
 const v=value.trim();if(idValid(v))return v;
 try{const u=new URL(v);if(u.protocol!=='https:'||!hosts.includes(u.hostname)||u.port||u.username||u.password||u.pathname!=='/subscriptions/checkout')return '';const ids=u.searchParams.getAll('preapproval_plan_id');return ids.length===1&&idValid(ids[0])?ids[0]:'';}catch{return '';}
}
export function describePlan(p,id,sellerId){
 if(p?.id!==id||String(p.collector_id)!==sellerId)fail(409,'El plan no corresponde a la cuenta vendedora configurada.');
 const amount=Number(p.auto_recurring?.transaction_amount),priceCents=Math.round(amount*100);
 if(!Number.isFinite(amount)||!Number.isSafeInteger(priceCents)||priceCents<=0||p.auto_recurring?.currency_id!=='ARS'||p.auto_recurring?.frequency!==1||p.auto_recurring?.frequency_type!=='months')fail(409,'El plan no tiene un importe fijo mensual en pesos argentinos.');
 if(planIdFromInput(p.init_point)!==id)fail(409,'Mercado Pago no devolvió un enlace de adhesión válido para este plan.');
 return {id,priceCents,name:String(p.reason||'').slice(0,120),status:String(p.status||''),checkoutUrl:p.init_point};
}
export async function inspectLinkPlan({origin,id,read=path=>mpFor(origin,path),sellerId}){
 const plan=describePlan(await read('/preapproval_plan/'+encodeURIComponent(id)),id,sellerId);
 const result=await read('/preapproval/search?preapproval_plan_id='+encodeURIComponent(id)+'&limit=10&offset=0');
 if(!Array.isArray(result?.results)||!Number.isSafeInteger(result.paging?.total)||result.paging.total<0)fail(503,'No se pudo verificar la búsqueda de suscripciones del plan.');
 const rows=[];
 for(const row of result.results.slice(0,10)){
  if(!idValid(row.id))fail(409,'La búsqueda devolvió un identificador inválido.');
  const d=await read('/preapproval/'+encodeURIComponent(row.id));
  if(d.id!==row.id||d.preapproval_plan_id!==id||String(d.collector_id)!==sellerId)fail(409,'Mercado Pago devolvió una suscripción que no coincide con el plan consultado.');
  rows.push({id:d.id,status:String(d.status||''),referenceReturned:typeof d.external_reference==='string'&&d.external_reference.length>0,planIdMatches:true});
 }
 return {plan,total:result.paging.total,verified:rows,partial:result.paging.total>rows.length};
}
export default async function(request){
 try{
  const origin=new URL(request.url).origin;
  if(request.method!=='POST'||origin!==productionOrigin||!mpOriginAllowed(origin)||request.headers.get('origin')!==origin)return json(403,{ok:false,message:'Origen no autorizado.'});
  const services=admin(),{profile}=await authorize({headers:{authorization:request.headers.get('authorization')||''}},services);
  if(profile.rol!=='master')return json(403,{ok:false,message:'Acceso reservado a administración.'});
  const raw=await request.text();if(raw.length>4000)return json(413,{ok:false,message:'Solicitud demasiado extensa.'});
  const id=planIdFromInput(JSON.parse(raw).plan);if(!id)fail(400,'Pegá el ID del plan o su enlace completo de Mercado Pago.');
  await requireSeller(origin);
  return json(200,{ok:true,...await inspectLinkPlan({origin,id,sellerId:mpConfigFor(origin).sellerId})});
 }catch(e){return json(e.status||503,{ok:false,message:e.status?e.message:'No se pudo consultar el plan.'});}
}
