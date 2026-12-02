import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {hash} from './push-admin.mjs';
import {clubSettingsRef,publicPlans} from './club-web.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const cents=v=>Math.round(Number(v)*100);
export function mpConfig(env=process.env){
 // This iteration deliberately cannot create real subscriptions.
 const token=String(env.CLUB_MP_TEST_ACCESS_TOKEN||'').trim(),secret=String(env.CLUB_MP_TEST_WEBHOOK_SECRET||'').trim();
 return {token,secret,ready:token.startsWith('TEST-')&&Boolean(secret)};
}
export async function mp(path,{method='GET',body,config=mpConfig()}={}){
 if(!config.ready)fail(503,'Configurá las credenciales de prueba de Mercado Pago.');
 let r;
 try{r=await fetch('https://api.mercadopago.com'+path,{method,headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});}catch{fail(503,'Mercado Pago no respondió. No repitas una contratación sin verificar su estado.');}
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d)fail(502,'Mercado Pago no confirmó la operación (HTTP '+r.status+').');
 return d;
}
export function verifySignature({id,requestId,signature,secret}){
 if(!validId(id)||!requestId||!signature||!secret)return false;
 const parts=Object.fromEntries(signature.split(',').map(s=>s.trim().split('=')));
 if(!/^\d{1,16}$/.test(parts.ts||'')||!(/^[a-f0-9]{64}$/i.test(parts.v1||'')))return false;
 const expected=createHmac('sha256',secret).update('id:'+id.toLowerCase()+';request-id:'+requestId+';ts:'+parts.ts+';').digest();
 return timingSafeEqual(expected,Buffer.from(parts.v1,'hex'));
}
export function subscriptionView(m){
 const s=m?.clubMp;
 return s?{planId:s.planId,planName:s.planName,priceCents:s.priceCents,status:s.status,nextPaymentAt:s.nextPaymentAt||null,lastPaymentStatus:s.lastPaymentStatus||null,hasCheckout:Boolean(s.checkoutUrl)}:null;
}
const attemptRef=(db,origin,reference)=>db.collection('dsClubMpAttemptsTest').doc(hash(origin+'|'+reference));
export function checkoutBody({plan,email,reference,origin}){
 return {reason:'Dulce Sall · '+plan.name,external_reference:reference,payer_email:email,auto_recurring:{frequency:1,frequency_type:'months',transaction_amount:plan.priceCents/100,currency_id:'ARS'},back_url:origin+'/mi-tarjeta.html?mpReturn=1',status:'pending'};
}
function checkoutUrl(v){
 let u;try{u=new URL(v);}catch{fail(502,'Mercado Pago no devolvió un enlace de contratación.');}
 if(u.protocol!=='https:'||!['www.mercadopago.com.ar','www.mercadopago.com','mercadopago.com.ar','mercadopago.com'].includes(u.hostname)||!u.pathname.startsWith('/subscriptions/checkout'))fail(502,'Enlace de contratación inválido.');
 return u.href;
}
export async function createSubscription({db,ref,origin,body}){
 const config=mpConfig();if(!config.ready)fail(503,'La conexión de prueba aún no está configurada.');
 const email=String(body.email||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||body.confirm!==true||!validId(body.planId)||!Number.isSafeInteger(body.expectedCents))fail(400,'Confirmá el plan, precio y correo electrónico.');
 const reference='dsclub-'+randomUUID();
 const result=await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),settings=(await tx.get(clubSettingsRef(db,origin,false))).data();
  if(m?.state!=='registered'||m.origin!==origin)fail(403,'Necesitás una tarjeta personal.');
  const p=publicPlans(settings,origin).find(p=>p.id===body.planId);
  if(!p||p.priceCents!==body.expectedCents)fail(409,'El plan o precio cambió.');
  if(m.club?.status==='active'&&m.club.endAt>Date.now())fail(409,'Ya tenés una membresía vigente.');
  const old=m.clubMp;
  if(old&&old.status!=='cancelled'){
   if(old.planId===p.id&&old.priceCents===p.priceCents&&old.status==='pending'&&old.checkoutUrl)return {existing:old.checkoutUrl};
   fail(409,'Ya existe una contratación o intento pendiente. Verificá su estado antes de iniciar otro.');
  }
  const state={reference,planId:p.id,planName:p.name,priceCents:p.priceCents,status:'creating',createdAt:Date.now()};
  tx.update(ref,{clubMp:state});
  tx.set(attemptRef(db,origin,reference),{origin,memberId:ref.id,...state});
  return {plan:p,state};
 });
 if(result.existing)return {checkoutUrl:result.existing};
 // On an ambiguous timeout the attempt stays locked for reconciliation, never automatically retried.
 const d=await mp('/preapproval',{method:'POST',body:checkoutBody({plan:result.plan,email,reference,origin}),config});
 if(!validId(d.id)||d.external_reference!==reference)fail(502,'No se pudo validar la suscripción creada.');
 const url=checkoutUrl(d.init_point);
 await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),a=attemptRef(db,origin,reference),old=(await tx.get(a)).data();
  if(m?.clubMp?.reference!==reference||!old)fail(409,'Intento de contratación no disponible.');
  const state={...m.clubMp,id:d.id,status:d.status==='authorized'?'authorized':'pending',checkoutUrl:url};
  tx.update(ref,{clubMp:state});tx.update(a,{id:d.id,status:state.status});
 });
 return {checkoutUrl:url};
}
export async function reconcileSubscription({db,origin,id}){
 if(!validId(id))fail(400,'Identificador inválido.');
 const d=await mp('/preapproval/'+encodeURIComponent(id));
 if(d.id!==id||!/^dsclub-[a-f0-9-]{36}$/.test(d.external_reference||''))return {ignored:true};
 const a=attemptRef(db,origin,d.external_reference);
 return db.runTransaction(async tx=>{
  const attempt=(await tx.get(a)).data();
  if(!attempt||attempt.origin!==origin)return {ignored:true};
  const ref=db.collection('dsLoyaltyMembersTest').doc(attempt.memberId),m=(await tx.get(ref)).data();
  if(!m||m.origin!==origin||m.state!=='registered'||m.clubMp?.reference!==d.external_reference||(m.clubMp.id&&m.clubMp.id!==id))return {ignored:true};
  if(d.auto_recurring?.currency_id!=='ARS'||cents(d.auto_recurring?.transaction_amount)!==attempt.priceCents)fail(409,'Importe o moneda no coinciden.');
  const status=['pending','authorized','paused','cancelled'].includes(d.status)?d.status:'review';
  const state={...m.clubMp,id,status,nextPaymentAt:Date.parse(d.next_payment_date)||null,updatedAt:Date.now()};
  tx.update(ref,{clubMp:state});tx.update(a,{id,status});
  return {status};
 });
}
export async function cancelSubscription({db,ref,origin}){
 const m=(await ref.get()).data(),s=m?.clubMp;
 if(m?.origin!==origin||m.state!=='registered'||!validId(s?.id))fail(409,'No hay suscripción vinculada.');
 if(s.status!=='cancelled')await mp('/preapproval/'+encodeURIComponent(s.id),{method:'PUT',body:{status:'cancelled'}});
 return reconcileSubscription({db,origin,id:s.id});
}
