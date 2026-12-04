import {clubWalletStatus} from './club-wallet-sync.mjs';
import {randomUUID} from 'node:crypto';
import {requestView} from './club-web.mjs';
import {subscriptionView,mpActivityRef} from './club-mp.mjs';
import {hash} from './push-admin.mjs';
import {Timestamp} from './firebase-rest.mjs';
import {clubDate,clubPeriod,clubView,deductLots,clubBenefitType} from '../../../shared/club-core.mjs';
import {calculateProductSalePrice} from '../../../shared/pricing-core.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s);
const memberId=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const text=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
const money=n=>Number.isSafeInteger(n)&&n>0&&n<=10000000000;
const refSettings=(db,origin,prod)=>db.collection('dsClubSettings'+(prod?'Live':'Test')).doc(hash(origin));
const ledger=(db,prod)=>db.collection('dsClubLedger'+(prod?'Live':'Test'));
const metrics=(db,origin,prod,month)=>db.collection('dsClubMetrics'+(prod?'Live':'Test')).doc(hash(origin+'|'+month));
const initial=[{id:'classic',name:'Club Classic',priceCents:1500000,active:false,benefits:[]},{id:'plus',name:'Club Plus',priceCents:2000000,active:false,benefits:[]},{id:'premium',name:'Club Premium',priceCents:2500000,active:false,benefits:[]}];
const plansOf=x=>Array.isArray(x?.plans)?x.plans:initial;
export function checkedPlan(p){
 if(!key(p?.id)||!text(p.name,60)||!money(p.priceCents)||typeof p.active!=='boolean'||!Array.isArray(p.benefits)||p.benefits.length>20)fail(400,'Revisá nombre, precio y beneficios del plan.');
 const benefits=p.benefits.map(b=>{
  const type=clubBenefitType(b);
  if(!key(b?.id)||!text(b.label,300)||!['product','condition','loyalty','promotion'].includes(type))fail(400,'Beneficio inválido.');
  if(type!=='product'||!b.productId)return {id:b.id,type:'condition',label:text(b.label,300),conditions:text(b.conditions,300)};
  if(!key(b.productId)||!['day','week','month'].includes(b.frequency)||!Number.isInteger(b.limit)||b.limit<1||b.limit>30)fail(400,'Configurá producto, frecuencia y cantidad del beneficio.');
  return {id:b.id,type,productId:b.productId,label:text(b.label,80),frequency:b.frequency,limit:b.limit};
 });
 const linked=benefits.filter(b=>b.type==='product');
 if(new Set(benefits.map(b=>b.id)).size!==benefits.length||new Set(linked.map(b=>b.productId)).size!==linked.length)fail(400,'No repitas beneficios o productos en el mismo plan.');
 return {id:p.id,name:text(p.name,60),priceCents:p.priceCents,active:p.active,benefits};
}
export async function clubAction({db,origin,prod,uid,profile,members,body}){
 const a=body.action,cfg=refSettings(db,origin,prod),month=clubDate().slice(0,7),metric=metrics(db,origin,prod,month);
 if(a==='club-list'){
  const settings=(await cfg.get()).data(),stats=(await metric.get()).data()||{},mpActivity=(await mpActivityRef(db,origin).get()).data()||null;
  const q=members.orderBy('__name__').limit(101),page=await (memberId(body.after)?q.startAfter(body.after):q).get();
  const pending=await members.where('clubRequest.status','==','pending').limit(101).get();
  const requests=pending.docs.filter(d=>d.data().origin===origin&&d.data().state==='registered').slice(0,100).map(d=>({id:d.id,name:d.data().name,dni:d.data().dni,phone:d.data().phone||'',club:clubView(d.data()),clubPlanId:d.data().club?.planId||null,clubWallet:clubWalletStatus(d.data()),clubRequest:requestView(d.data()),subscription:subscriptionView(d.data(),{admin:true})}));
  return {plans:plansOf(settings),mpActivity,requests,requestsLimited:pending.size>100,month,stats:{incomeCents:stats.incomeCents||0,refundedCents:stats.refundedCents||0,costCents:stats.costCents||0,uses:stats.uses||0,payments:stats.payments||0},rows:page.docs.slice(0,100).filter(d=>d.data().origin===origin&&d.data().state==='registered').map(d=>({id:d.id,name:d.data().name,dni:d.data().dni,club:clubView(d.data()),clubPlanId:d.data().club?.planId||null,clubWallet:clubWalletStatus(d.data()),clubRequest:requestView(d.data()),subscription:subscriptionView(d.data(),{admin:true})})),next:page.size>100?page.docs[99].id:null};
 }
 if(a==='club-products'){
  const q=db.collection('recetas').orderBy('__name__').limit(101),page=await (key(body.after)?q.startAfter(body.after):q).get();
  return {items:page.docs.slice(0,100).map(d=>({id:d.id,name:text(d.data().nombreTorta||d.data().nombre||d.id,100)})),next:page.size>100?page.docs[99].id:null};
 }
 if(a==='club-save-plan'){
  const p=checkedPlan(body.plan);
  for(const benefit of p.benefits.filter(b=>b.type==='product')){if(!(await db.collection('recetas').doc(benefit.productId).get()).exists)fail(409,'Un producto ya no existe.');}
  await db.runTransaction(async tx=>{const old=(await tx.get(cfg)).data();const plans=plansOf(old).filter(x=>x.id!==p.id);if(plans.length>=20)fail(409,'Máximo de 20 planes.');tx.set(cfg,{origin,plans:[...plans,p],updatedAt:Date.now(),updatedBy:uid});});return {};
 }
 if(!memberId(body.id))fail(400,'Cliente inválido.');
 const ref=members.doc(body.id),now=Date.now();
 if(a==='club-dismiss-request'){
  if(body.confirm!==true)fail(400,'Confirmá el cierre de la solicitud.');
  return db.runTransaction(async tx=>{const m=(await tx.get(ref)).data();if(m?.origin!==origin||m.state!=='registered')fail(404,'Cliente no encontrado.');const r=requestView(m);if(r)tx.update(ref,{clubRequest:{...m.clubRequest,status:'dismissed',closedAt:now,closedBy:uid}});return {club:clubView(m),clubRequest:null};});
 }
 if(a==='club-history'){
  const m=(await ref.get()).data();if(m?.origin!==origin||m.state!=='registered')fail(404,'Cliente no encontrado.');
  const s=await ledger(db,prod).where('memberId','==',body.id).limit(101).get();
  const items=s.docs.slice(0,100).map(d=>d.data()).filter(x=>x.origin===origin);let limited=s.size>100;
  {const invoices=await db.collection('dsClubMpInvoices'+(prod?'Live':'Test')).where('memberId','==',body.id).limit(101).get();limited=limited||invoices.size>100;for(const d of invoices.docs.slice(0,100)){const v=d.data();if(v.origin===origin&&v.simulated===!prod)items.push({type:'mp-payment',at:v.paidAt,amountCents:v.amountCents,status:v.status,paymentId:v.paymentId,simulated:!prod,refundedCents:v.refundedCents||0});}}
  return {items:items.sort((a,b)=>b.at-a.at),limited};
 }
 if(a==='club-activate'){
  if(!key(body.planId)||!key(body.requestId)||body.confirm!==true||!['Efectivo','MercadoPago','Transferencia','Otro'].includes(body.method)||!money(body.expectedCents))fail(400,'Confirmá el cobro y el plan.');
  const log=ledger(db,prod).doc(hash(origin+'|payment|'+body.requestId));
  return db.runTransaction(async tx=>{
   const m=(await tx.get(ref)).data(),settings=(await tx.get(cfg)).data(),old=(await tx.get(log)).data(),stats=(await tx.get(metric)).data()||{};
   if(!m||m.origin!==origin||m.state!=='registered')fail(404,'Cliente no encontrado.');
   if(m.clubMp&&!['cancelled','failed'].includes(m.clubMp.status))fail(409,'Gestioná esta suscripción desde Mercado Pago, no registres un cobro manual duplicado.');
   if(prod&&m.club?.source==='mp-live'&&clubView(m,now)?.status==='active')fail(409,'La membresía abonada por Mercado Pago todavía está vigente.');
   if(old){if(old.memberId!==body.id||old.planId!==body.planId||old.amountCents!==body.expectedCents||old.method!==body.method)fail(409,'La operación corresponde a otro cobro.');return {club:clubView(m),alreadyRegistered:true};}
   const p=plansOf(settings).find(p=>p.id===body.planId&&p.active);
   if(!p||p.priceCents!==body.expectedCents)fail(409,'El plan o el precio cambió. Actualizá la pantalla.');
   const previous=m.club,active=clubView(m,now)?.status==='active';
   if(active&&previous.planId!==p.id)fail(409,'No cambies un plan vigente: aguardá su vencimiento o cancelalo explícitamente.');
   // Se conserva la misma configuración durante toda la vigencia; nuevos socios reciben la última versión.
   const startAt=active?previous.startAt:now,endAt=(active?previous.endAt:now)+30*86400000;
   const c={status:'active',planId:p.id,planName:active?previous.planName:p.name,startAt,endAt,benefits:active?previous.benefits:p.benefits,usage:previous?.usage||{},updatedAt:now};
   tx.update(ref,{club:c,...(requestView(m)?.planId===p.id?{clubRequest:{...m.clubRequest,status:'fulfilled',closedAt:now,closedBy:uid}}:{})});tx.set(log,{origin,memberId:body.id,type:'payment',planId:p.id,amountCents:p.priceCents,method:body.method,at:now,uid,startAt,endAt});
   tx.set(metric,{origin,month,incomeCents:(stats.incomeCents||0)+p.priceCents,payments:(stats.payments||0)+1},{merge:true});
   return {club:clubView({...m,club:c},now)};
  });
 }
 if(a==='club-cancel'){
  if(body.confirm!==true)fail(400,'Confirmá la cancelación.');
  return db.runTransaction(async tx=>{const m=(await tx.get(ref)).data();if(m?.origin!==origin||m.state!=='registered'||!m.club)fail(404,'Membresía no encontrada.');if(prod&&m.club.source==='mp-live')fail(409,'Gestioná la renovación desde Mercado Pago; se conserva el período abonado.');const club={...m.club,status:'cancelled',cancelledAt:now,cancelledBy:uid};tx.set(ref,{club},{merge:true});return {club:clubView({...m,club},now)};});
 }
 if(a==='pos-club-use'){
  if(!key(body.benefitId)||!key(body.cajaId)||!key(body.requestId)||body.confirm!==true)fail(400,'Confirmá el consumo con una caja abierta.');
  const log=ledger(db,prod).doc(hash(origin+'|use|'+body.requestId));
  return db.runTransaction(async tx=>{
   const m=(await tx.get(ref)).data(),old=(await tx.get(log)).data();
   if(m?.origin!==origin||m.state!=='registered')fail(404,'Cliente no encontrado.');
   if(old){if(old.memberId!==body.id||old.benefitId!==body.benefitId||old.uid!==uid)fail(409,'Operación ya utilizada.');return {club:clubView(m),alreadyRegistered:true};}
   const c=m.club,visible=clubView(m,now),benefit=c?.benefits?.find(b=>b.id===body.benefitId),v=visible?.benefits.find(b=>b.id===body.benefitId);
   if(visible?.status!=='active'||!benefit||clubBenefitType(benefit)!=='product'||!v?.remaining)fail(409,'Beneficio agotado o membresía no vigente.');
   const caja=(await tx.get(db.collection('cajas').doc(body.cajaId))).data();
   if(caja?.estado!=='abierta'||caja.eliminada===true)fail(409,'La caja no está abierta.');
   const recipeRef=db.collection('recetas').doc(benefit.productId),recipe=(await tx.get(recipeRef)).data(),stats=(await tx.get(metric)).data()||{};
   if(!recipe)fail(409,'El producto ya no existe.');
   const ids=[...new Set((recipe.ingredientes||[]).map(i=>i.idMateriaPrima).filter(key))];if(ids.length>100)fail(409,'Receta demasiado extensa.');
   const ingredients=new Map();for(const id of ids){const item=(await tx.get(db.collection('materiasPrimas').doc(id))).data();if(!item)fail(409,'Falta un ingrediente de la receta.');ingredients.set(id,item);}
   const calc=calculateProductSalePrice(recipe,ingredients,0),qty=calc.unitsPerSale,costCents=Math.round(calc.cost*100);
   if(!Number.isInteger(qty)||qty<1||!Number.isSafeInteger(costCents)||costCents<0)fail(409,'Costo o presentación inválida.');
   const existing=Math.max(0,Number(recipe.stockMostrador)||0);
   if(prod&&existing<qty)fail(409,'No hay stock suficiente para entregar este beneficio.');
   const period=clubPeriod(benefit.frequency,now),counter=c.usage?.[benefit.id],usage={...(c.usage||{}),[benefit.id]:{period,count:(counter?.period===period?counter.count:0)+1}},club={...c,usage};
   tx.set(ref,{club},{merge:true});
   tx.set(log,{origin,memberId:body.id,type:'consumption',benefitId:benefit.id,productId:benefit.productId,label:benefit.label,costCents,quantity:qty,at:now,uid,cajaId:body.cajaId,simulated:!prod});
   tx.set(metric,{origin,month,costCents:(stats.costCents||0)+costCents,uses:(stats.uses||0)+1},{merge:true});
   if(prod){tx.update(recipeRef,{stockMostrador:existing-qty,lotes:deductLots(recipe.lotes,qty)});tx.set(db.collection('auditoriaMostrador').doc(hash(origin+'|club|'+body.requestId)),{productoId:benefit.productId,productoNombre:recipe.nombreTorta||benefit.label,tipo:'RESTA',cantidad:qty,cantidadVentas:1,stockResultante:existing-qty,motivo:'Consumo Club Dulce Sall',usuario:profile.nombre||'Mostrador',usuarioId:uid,fecha:Timestamp.now()});}
   return {club:clubView({...m,club},now),simulated:!prod};
  });
 }
 fail(400,'Acción del Club inválida.');
}
