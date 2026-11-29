import {randomUUID} from 'node:crypto';
import {hash} from './push-admin.mjs';
import {programRef,programSettings} from './fidelizacion-program.mjs';
import {googleWallet} from './fidelizacion-google.mjs';
import {syncApple,appleStatus} from './fidelizacion-apple.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const clean=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const validId=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const cols=(db,prod)=>{const s=prod?'Live':'Test';return {campaigns:db.collection('dsLoyaltyCampaigns'+s),jobs:db.collection('dsLoyaltyCampaignJobs'+s),members:db.collection('dsLoyaltyMembers'+s),push:db.collection('dsLoyaltyPush'+s)};};
const queuePrefix=origin=>hash(origin)+'|';
const queueKey=(origin,at)=>queuePrefix(origin)+String(at).padStart(16,'0');
const dueQuery=(col,origin,now)=>col.where('queueKey','>=',queuePrefix(origin)).where('queueKey','<=',queueKey(origin,now)).orderBy('queueKey');
export function matchesAudience(m,origin,a,goal,createdAt){
 if(m?.origin!==origin||m.state!=='registered'||m.consent!==true||(m.registeredAt||0)>createdAt)return false;
 if(a.mode==='selected')return a.ids.includes(m.id);
 if((a.exclude||[]).includes(m.id))return false;
 const n=Number(m.stamps)||0,s=a.segment;
 return [m.name,m.phone,m.dni,m.card].join(' ').toLowerCase().includes(a.search||'')&&(s==='all'||s==='near'&&n===goal-1||s==='goal'&&n>=goal||s==='new'&&!m.purchaseCount);
}
const fmt=n=>new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',dateStyle:'short',timeStyle:'short'}).format(new Date(n));
export function activeCoupons(member,now=Date.now()){return (Array.isArray(member?.coupons)?member.coupons:[]).filter(c=>c&&validId(c.id)&&!c.usedAt&&c.expiresAt>now).map(({id,title,message,expiresAt})=>({id,title,message,expiresAt}));}
export async function marketingAction({db,origin,prod,uid,body}){
 const {campaigns,jobs,members}=cols(db,prod),a=body.action;
 if(a==='marketing-list'){
  const snap=await campaigns.where('origin','==',origin).limit(200).get();
  return {items:snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>b.createdAt-a.createdAt),limited:snap.size===200};
 }
 if(a==='marketing-detail'){
  if(!validId(body.id))fail(400,'Campaña inválida.');
  const c=(await campaigns.doc(body.id).get()).data();if(c?.origin!==origin)fail(404,'Campaña no encontrada.');
  const q=jobs.where('campaignKey','==',body.id).orderBy('__name__').limit(101),s=await (validId(body.after)?q.startAfter(body.after):q).get();
  return {items:s.docs.slice(0,100).map(d=>d.data()).filter(j=>j.origin===origin).map(({name,status,detail})=>({name,status,detail})),next:s.size>100?s.docs[99].id:null,total:c.total,expanded:c.expanded!==false};
 }
 if(a==='marketing-cancel'){
  if(!validId(body.id)||body.confirm!==true)fail(400,'Confirmación requerida.');
  const ref=campaigns.doc(body.id);await db.runTransaction(async tx=>{const c=(await tx.get(ref)).data();if(c?.origin!==origin)fail(404,'Campaña no encontrada.');tx.set(ref,{cancelled:true,cancelledAt:Date.now(),cancelledBy:uid},{merge:true});});return {};
 }
 if(a==='marketing-run-test'){
  if(prod||body.confirm!==true)fail(403,'Prueba manual disponible sólo en preview.');
  return processDue({db,origin,prod:false});
 }
 if(a!=='marketing-create')fail(400,'Acción inválida.');
 const title=clean(body.title,80),message=clean(body.message,240),ids=Array.isArray(body.ids)?[...new Set(body.ids)]:[],now=Date.now(),dueAt=body.dueAt||now,expiresAt=body.expiresAt||0,kind=body.kind;
 const all=body.audience?.mode==='all',exclude=Array.isArray(body.audience?.exclude)?[...new Set(body.audience.exclude)]:[],segment=body.audience?.segment||'all',search=clean(body.audience?.search,100).toLowerCase();
 if(all&&(!['all','near','goal','new'].includes(segment)||!exclude.every(validId)))fail(400,'Filtro inválido.');
 const audience=all?{mode:'all',segment,search,exclude}:{mode:'selected',ids};
 if(body.confirm!==true||!title||!message||!['notice','coupon'].includes(kind)||(!all&&!ids.length)||!ids.every(validId)||!Number.isSafeInteger(dueAt)||dueAt<now-120000||dueAt>now+366*86400000||!validId(body.requestId))fail(400,'Revisá destinatarios, mensaje y fecha.');
 if(kind==='notice'&&body.notify!==true)fail(400,'Activá el envío del aviso.');
 if(kind==='coupon'&&(!Number.isSafeInteger(expiresAt)||expiresAt<=dueAt||expiresAt>dueAt+366*86400000))fail(400,'El cupón requiere vencimiento posterior al envío.');
 const id=hash(origin+'|campaign|'+body.requestId),ref=campaigns.doc(id);
 const previous=(await ref.get()).data();if(previous){if(previous.origin!==origin||previous.uid!==uid)fail(409,'Identificador en uso.');return {id,total:previous.total,excluded:0,expanded:previous.expanded!==false,dueAt:previous.dueAt};}
 const p=programSettings((await programRef(db,origin,prod,hash).get()).data());
 if(!p.promotions)fail(403,'Activá promociones en Ajustes.');
 // Se guarda la selección, no una transacción gigante. La cola expande todas las páginas.
 const created=await db.runTransaction(async tx=>{
  const old=(await tx.get(ref)).data();if(old){if(old.origin!==origin||old.uid!==uid)fail(409,'Identificador en uso.');return old;}
  const record={origin,title,message,kind,dueAt,expiresAt,createdAt:now,uid,total:0,cancelled:false,notify:body.notify===true,audience,goal:p.goal,expanded:false,cursor:'',queueKey:queueKey(origin,dueAt)};
  tx.set(ref,record);return record;
 });
 return {id,total:created.total,excluded:0,expanded:created.expanded!==false,dueAt:created.dueAt};
}
async function expandOne({db,origin,prod}){
 const {campaigns,jobs,members}=cols(db,prod),s=await dueQuery(campaigns,origin,Date.now()).limit(1).get();
 if(!s.size)return 0;
 const d=s.docs[0],c=d.data(),ref=d.ref;
 if(c.cancelled||c.expanded!==false){await ref.set({queueKey:'',expanded:true},{merge:true});return 1;}
 const query=members.orderBy('__name__').limit(100),page=await (c.cursor?query.startAfter(c.cursor):query).get();
 const recipients=page.docs.map(x=>({id:x.id,...x.data()})).filter(x=>matchesAudience(x,origin,c.audience,c.goal,c.createdAt));
 await db.runTransaction(async tx=>{
  const cur=(await tx.get(ref)).data();if(cur?.expanded!==false||cur.cursor!==c.cursor)return;
  if(cur.cancelled){tx.set(ref,{queueKey:'',expanded:true},{merge:true});return;}
  for(const m of recipients)tx.set(jobs.doc(hash(d.id+'|'+m.id)),{origin,campaignKey:d.id,memberId:m.id,name:m.name,dueAt:c.dueAt,queueKey:queueKey(origin,c.dueAt),status:'queued',createdAt:c.createdAt});
  const done=page.size<100;
  tx.set(ref,{cursor:page.docs.at(-1)?.id||c.cursor,total:(cur.total||0)+recipients.length,expanded:done,queueKey:done?'':queueKey(origin,c.dueAt)},{merge:true});
 });
 return 1;
}
export async function processDue({db,origin,prod,batch=4}){
 const {campaigns,jobs,members,push}=cols(db,prod),now=Date.now();
 const expanded=await expandOne({db,origin,prod});
 const snap=await dueQuery(jobs,origin,now).limit(batch).get();
 let due=snap.docs.filter(d=>d.data().origin===origin&&d.data().status==='queued');
 if(!due.length&&!expanded){const legacy=await jobs.where('dueAt','<=',now).orderBy('dueAt').limit(100).get();due=legacy.docs.filter(d=>d.data().origin===origin&&d.data().status==='queued').slice(0,batch);}
 const result=await Promise.all(due.map(async d=>{
  const ref=d.ref,j=d.data(),campaign=campaigns.doc(j.campaignKey),member=members.doc(j.memberId),audit=push.doc(hash(origin+'|campaign-push|'+d.id));
  let reserved;
  try{
   reserved=await db.runTransaction(async tx=>{
    const job=(await tx.get(ref)).data(),c=(await tx.get(campaign)).data(),m=(await tx.get(member)).data(),p=programSettings((await tx.get(programRef(db,origin,prod,hash))).data()),old=(await tx.get(audit)).data();
    if(job?.status!=='queued'||job.dueAt>Date.now())return null;
    const finish=(status,detail)=>{tx.set(ref,{status,detail,dueAt:Number.MAX_SAFE_INTEGER,queueKey:'',finishedAt:Date.now()},{merge:true});return null;};
    if(c?.origin!==origin||c.cancelled)return finish('cancelled','Campaña cancelada');
    if(!p.promotions||m?.origin!==origin||m.state!=='registered'||m.consent!==true)return finish('skipped','Sin autorización vigente');
    if(c.kind==='coupon'&&c.expiresAt<=Date.now())return finish('skipped','Cupón vencido antes de emitir');
    const t=Date.now(),patch={},coupon=c.kind==='coupon'?{id:d.id,title:c.title,message:c.message,expiresAt:c.expiresAt,issuedAt:t}:null;
    if(coupon){
     const list=(Array.isArray(m.coupons)?m.coupons:[]).filter(x=>x.expiresAt>t&&!x.usedAt);
     if(list.length>=20)return finish('skipped','Máximo de 20 cupones activos');
     patch.coupons=[...list,coupon];
     // El cupón aparece incluso si no hay Wallet guardada.
     patch.latestWalletNotice={title:c.title,message:c.message+' · Válido hasta '+fmt(c.expiresAt),at:t,id:d.id};
    }
    const recent=(m.pushAttempts||[]).filter(t0=>t0>t-86400000),canPush=c.notify===true&&!old&&recent.length<3;
    if(canPush){patch.pushAttempts=[...recent,t];patch.lastPushAt=t;patch.lastPushStatus='intentado';tx.set(audit,{origin,card:m.card,title:c.title,message:c.message,uid:c.uid,at:t,status:'intentado'});}
    if(Object.keys(patch).length)tx.set(member,patch,{merge:true});
    // No reintentar automáticamente tras un resultado externo incierto.
    tx.set(ref,{status:'processing',detail:'Reservado; si se interrumpe, revisar antes de reenviar',dueAt:Number.MAX_SAFE_INTEGER,queueKey:'',startedAt:t},{merge:true});
    return {c,m,t,canPush,coupon};
   });
   if(!reserved)return 'skipped';
   const {c,m,t,canPush,coupon}=reserved;
   let state=coupon?'coupon-issued':'not-sent',detail=coupon?'Cupón disponible en tarjeta web':'Aviso sin enviar',accepted=false;
   if(canPush){
    try{
     const wallet=await googleWallet(prod),s=await wallet.status(m.card);
     if(!s.saved){detail+=' · Google: tarjeta no guardada';await audit.set({status:'no guardada'},{merge:true});}
     else{
      const current=(await member.get()).data(),cfg=programSettings((await programRef(db,origin,prod,hash).get()).data());
      if(current?.state!=='registered'||current.consent!==true||!cfg.promotions||(await campaign.get()).data()?.cancelled)throw Error('Autorización o campaña cancelada');
      const message=c.message+(coupon?' · Válido hasta '+fmt(c.expiresAt):'');
      // Preparar el campo destacado ANTES de disparar la alerta.
      await db.runTransaction(async tx=>{const current=(await tx.get(member)).data();if(current?.state!=='registered'||current.consent!==true)fail(403,'Sin autorización');if(!current.latestWalletNotice||current.latestWalletNotice.at<=t)tx.set(member,{latestWalletNotice:{title:c.title,message,at:t,id:audit.id},googleIssued:true,googleSaved:true},{merge:true});});
      const prepared=(await member.get()).data();await wallet.update(prepared,cfg);
      await wallet.notify(m.card,c.title,message,'ds_'+audit.id,t);accepted=true;state='accepted';detail='Google aceptó el aviso con destacado actualizado; entrega no confirmada';
      await audit.set({status:'aceptado por Google'},{merge:true});
      await db.runTransaction(async tx=>{const current=(await tx.get(member)).data();if(current?.state!=='registered'||current.consent!==true)return;const patch={};if(current.lastPushAt===t)patch.lastPushStatus='aceptado por Google';if(!current.latestWalletNotice||current.latestWalletNotice.at<=t)patch.latestWalletNotice={title:c.title,message,at:t,id:audit.id};if(Object.keys(patch).length)tx.set(member,patch,{merge:true});});
     }
    }catch(e){if(!accepted){state=coupon?'coupon-issued':'uncertain';detail+=' · Google no confirmado';await audit.set({status:'error o resultado incierto'},{merge:true}).catch(()=>{});}}
   }else if(c.notify)detail+=' · cupo push agotado';
   if(coupon&&!accepted){
    try{const current=(await member.get()).data(),p=programSettings((await programRef(db,origin,prod,hash).get()).data());if(current?.state==='registered'&&current.consent===true&&current.googleIssued){const w=await googleWallet(prod);await w.update(current,p);}}catch{detail+=' · Google sincronización pendiente';}
   }
   if(coupon&&appleStatus(origin).ready){const a=await syncApple(db,origin,j.memberId);detail+=' · Apple: '+a;}
   await ref.set({status:state,detail,finishedAt:Date.now()},{merge:true});return state;
  }catch(e){if(reserved)await ref.set({status:'uncertain',detail:'Resultado no confirmado. Revisar historial antes de reenviar.',finishedAt:Date.now()},{merge:true}).catch(()=>{});return 'error';}
 }));
 return {processed:due.length,expanded,result};
}
export async function redeemCoupon({db,origin,prod,uid,profile,body}){
 const {members}=cols(db,prod);if(!validId(body.id)||!validId(body.couponId)||body.confirm!==true||typeof body.saleId!=='string'||!/^[A-Za-z0-9_-]{10,80}$/.test(body.saleId))fail(400,'Confirmá el cupón y la venta.');
 const ref=members.doc(body.id),sale=db.collection('ventasMostrador').doc(body.saleId),audit=db.collection('dsLoyaltyCouponUses'+(prod?'Live':'Test')).doc(hash(origin+'|'+body.couponId));
 await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),s=(await tx.get(sale)).data(),old=(await tx.get(audit)).data();
  if(old){if(old.saleId===body.saleId&&old.memberId===body.id&&old.origin===origin)return;fail(409,'Cupón ya utilizado.');}
  if(m?.origin!==origin||m.state!=='registered'||s?.loyaltyOrigin!==origin||s.loyaltyMemberId!==body.id||s.loyaltyStatus!=='credited'||(profile.rol!=='master'&&s.loyaltySeller!==uid))fail(409,'Venta o cliente no válido.');
  const c=activeCoupons(m).find(c=>c.id===body.couponId);if(!c)fail(409,'Cupón utilizado o vencido.');
  if(s.loyaltyCouponUsed)fail(409,'Ya se registró un cupón para esta venta.');tx.set(sale,{loyaltyCouponUsed:c.id},{merge:true});tx.set(ref,{coupons:m.coupons.filter(x=>x.id!==c.id)},{merge:true});tx.set(audit,{origin,memberId:body.id,saleId:body.saleId,couponId:c.id,title:c.title,uid,at:Date.now()});
 });
 return {coupons:activeCoupons((await ref.get()).data())};
}
