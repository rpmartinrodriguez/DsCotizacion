import supplier from './lib/supplier-price.cjs';
import {randomUUID} from 'node:crypto';
import {admin,dispatchOnce,productionOrigin,money,hash} from './lib/push-admin.mjs';
import {Timestamp} from './lib/firebase-rest.mjs';
import {argentinaDay,shouldCheck,scheduleRef} from './lib/supplier-schedule.mjs';
import {validRunSignature} from './lib/supplier-run-auth.mjs';
const normal=s=>String(s||'').toLowerCase().trim().replace(/^(g|grs|gramo|gramos)$/,'gr').replace(/^(kilo|kilos)$/,'kg').replace(/^(un|u|unidades)$/,'unidad').replace(/^(lt|litro|litros)$/,'l');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function observe(db,d,day){
 const v=d.data(),url=String(v.proveedorUrl||'').trim();
 if(!url)return {kind:'skip'};
 const state=db.collection('dsSupplierObservations').doc(d.id),name=String(v.nombre||'Insumo').slice(0,150);
 const old=(await state.get()).data()||{};
 if(old.runDayV2===day&&old.runResultV2)return old.runResultV2;
 let observed,error;
 for(let attempt=0;attempt<2;attempt++){
  try{observed=await supplier.detectSupplierPrice(url);break;}catch(e){error=e;if(attempt===0)await wait(1000);}
 }
 if(!observed){await state.set({lastError:String(error?.message||'Consulta fallida').slice(0,250),lastAttempt:Timestamp.now()},{merge:true});return {kind:'error',id:d.id,name};}
 const qty=Number(v.proveedorPresentacionCantidad)||0,unit=normal(v.proveedorPresentacionUnidad),detectedQty=Number(observed.packageQuantity)||0,detectedUnit=normal(observed.packageUnit);
 if(qty&&unit&&detectedQty&&detectedUnit&&(qty!==detectedQty||unit!==detectedUnit)){await state.set({lastError:'La presentación detectada difiere de la configurada.',lastAttempt:Timestamp.now()},{merge:true});return {kind:'error',id:d.id,name};}
 const key=hash(url+'|'+qty+'|'+unit),next=Number(observed.price);
 if(!Number.isFinite(next)||next<=0)return {kind:'error',id:d.id,name};
 return db.runTransaction(async tx=>{
  const current=(await tx.get(state)).data()||{};
  if(current.runDayV2===day&&current.runResultV2)return current.runResultV2;
  const before=current.key===key?Number(current.price)||0:Number(v.proveedorPrecioActual)||0;
  const kind=before>0&&next-before>=.01?'increase':before>0&&before-next>=.01?'decrease':'same';
  const result={kind,id:d.id,name,before,next,...(kind==='increase'?{variation:(next-before)/before*100}:{})};
  const checkedAt=Timestamp.now(),history=current.key===key&&Array.isArray(current.history)?current.history:[];
  const recorded=history.length&&Number(history[0].price)===next?history:[{price:next,previous:before||null,at:checkedAt},...history].slice(0,30);
  tx.set(state,{key,price:next,checkedAt,source:observed.source||'',host:observed.host||'',name,day,history:recorded,configuredQty:qty,configuredUnit:unit,url,runDayV2:day,runResultV2:result,lastError:''});
  return result;
 });
}
export default async function(request){
 if(process.env.CONTEXT!=='production'||new URL(request.url).origin!==productionOrigin||request.method!=='POST')return;
 let day,at,sig;try{({day,at,sig}=await request.json());if(!validRunSignature(day,at,sig)||argentinaDay().key!==day)return;}catch{return;}
 const svc=admin(),{db}=svc,ref=db.collection('dsSupplierChecks').doc('v2-'+day),lease=randomUUID(),start=Date.now(),leaseMs=180000;
 const settings=(await scheduleRef(db).get()).data();if(!shouldCheck(settings))return;
 let job=await db.runTransaction(async tx=>{
  const old=(await tx.get(ref)).data()||{};
  if(old.leaseUntil>Date.now()||(old.done&&['sent','none'].includes(old.pushStatus)))return null;
  const record={day,startedAt:Date.now(),cursor:'',checked:0,errors:0,increases:[],done:false,pushStatus:'pending',...old,lease,leaseUntil:Date.now()+leaseMs};tx.set(ref,record);return record;
 });
 if(!job)return;
 async function patch(fields){return db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.lease!==lease)return null;const n={...current,...fields};tx.set(ref,n);return n;});}
 try{
  while(!job.done&&Date.now()-start<600000){
   const q=db.collection('materiasPrimas').orderBy('__name__').limit(12),page=await (job.cursor?q.startAfter(job.cursor):q).get();
   const linked=page.docs.filter(d=>String(d.data().proveedorUrl||'').trim());
   const results=[];
   for(let i=0;i<linked.length;i+=3){
    const batch=await Promise.all(linked.slice(i,i+3).map(async d=>{try{return await observe(db,d,day);}catch(e){console.warn('supplier item',e.code||'error');return {kind:'error',id:d.id,name:String(d.data().nombre||'Insumo').slice(0,150)};}}));
    results.push(...batch);
   }
   const increases=[...job.increases,...results.filter(r=>r.kind==='increase')];
   const done=page.size<12;
   job=await patch({cursor:page.docs.at(-1)?.id||job.cursor,checked:job.checked+results.filter(r=>!['error','skip'].includes(r.kind)).length,errors:job.errors+results.filter(r=>r.kind==='error').length,increases,done,leaseUntil:Date.now()+leaseMs,...(done?{finishedAt:Date.now()}: {})});
   if(!job)return;
  }
  if(!job.done){await patch({lease:'',leaseUntil:0});return;}
  if(!job.increases.length){await patch({pushStatus:'none',lease:'',leaseUntil:0});return;}
  const names=job.increases.map(r=>r.name),short=names.slice(0,5).join(', '),body=short+(names.length>5?' y '+(names.length-5)+' más':'');
  // Report is saved before dispatch; the event ID stays stable on a resume.
  const result=await dispatchOnce(svc,productionOrigin,{id:'supplier-v2-'+day,title:names.length===1?'Aumento de precio de proveedor':names.length+' insumos aumentaron de precio',body,path:'/stock.html?supplierReport='+day});
  await patch({pushStatus:'sent',pushAt:Date.now(),pushAccepted:result.delivered??null,lease:'',leaseUntil:0});
 }catch(e){console.warn('supplier run',e.code||e.status||'error');await patch({lease:'',leaseUntil:0,lastError:'Consulta o aviso pendiente de continuar.'}).catch(()=>{});}
}
