import {tryClubWallet} from './club-wallet-sync.mjs';
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {hash,admin,dispatchOnce,money,productionOrigin} from './push-admin.mjs';
import {clubDate} from '../../../shared/club-core.mjs';
import {clubSettingsRef,publicPlans} from './club-web.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const cents=v=>Math.round(Number(v)*100);
export const mpTestOrigin='https://deploy-preview-35--dulce-app.netlify.app';
export const mpLive=origin=>origin===productionOrigin;
export const mpSuffix=origin=>mpLive(origin)?'Live':'Test';
export const mpSource=origin=>mpLive(origin)?'mp-live':'mp-test';
export function mpOriginAllowed(origin,env=process.env){
 return mpLive(origin)?env.CLUB_MP_LIVE_CONTEXT==='production':origin===mpTestOrigin&&env.CLUB_MP_LIVE_CONTEXT!=='production'&&env.CONTEXT!=='production';
}
export function mpConfig(env=process.env,origin=mpTestOrigin){
 const live=mpLive(origin),token=String(env[live?'CLUB_MP_LIVE_ACCESS_TOKEN':'CLUB_MP_TEST_ACCESS_TOKEN']||'').trim(),secret=String(env[live?'CLUB_MP_LIVE_WEBHOOK_SECRET':'CLUB_MP_TEST_WEBHOOK_SECRET']||'').trim();
 const sellerId=String(env.CLUB_MP_LIVE_SELLER_ID||'').trim();
 const ready=live?mpOriginAllowed(origin,env)&&/^APP_USR-.+/.test(token)&&Boolean(secret)&&/^\d+$/.test(sellerId):/^(TEST-|APP_USR-).+/.test(token)&&Boolean(secret);
 return {token,secret,ready,live,sellerId,enabled:live?env.CLUB_MP_LIVE_ENABLED==='1':true,requiresTestSeller:!live&&token.startsWith('APP_USR-')};
}
export const mpConfigFor=origin=>mpConfig(process.env,origin);
export function providerRejectionHint(data,live=false){
 const raw=[data?.message,data?.error,...(Array.isArray(data?.cause)?data.cause.flatMap(c=>[c?.code,c?.description]):[])].filter(v=>typeof v==='string').join(' ').toLowerCase();
 if(/both payer and collector|payer.*collector.*(?:test|real)|collector.*payer.*(?:test|real)/.test(raw))return live?'Usá una cuenta real de Mercado Pago de Argentina, distinta de la vendedora.':'El comprador y el vendedor deben pertenecer al mismo entorno (ambos de prueba). Usá una cuenta compradora de prueba de Argentina.';
 if(/payer.*(?:email|e-mail)|(?:email|e-mail).*payer|payer.*(?:not found|invalid|does not exist)/.test(raw))return live?'Mercado Pago no reconoció el correo del comprador. Verificá el correo de su cuenta real.':'Mercado Pago informó un problema con la identificación o correo del comprador. Usá el correo de una cuenta compradora de prueba.';
 if(/back_url|back url/.test(raw))return 'Mercado Pago rechazó la URL de retorno. Requiere revisión de la integración.';
 if(/card_token|card token/.test(raw))return 'Mercado Pago informó un problema con el medio de pago requerido. Requiere revisión de la integración.';
 if(/auto_recurring|frequency|transaction_amount|currency_id/.test(raw))return 'Mercado Pago rechazó la configuración del importe, moneda o recurrencia. Requiere revisión de la integración.';
 if(/access.token|unauthorized|forbidden|permission/.test(raw))return 'Mercado Pago rechazó las credenciales o permisos de la integración.';
 return 'Mercado Pago no proporcionó un motivo reconocido. No podemos atribuir el rechazo al correo.';
}
export async function mp(path,{method='GET',body,config=mpConfig()}={}){
 if(!config.ready)fail(503,'Configurá las credenciales de Mercado Pago del entorno actual.');
 if(method!=='GET')await requireSellerConfig(config);
 let r;
 try{r=await fetch('https://api.mercadopago.com'+path,{method,headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});}catch{fail(503,'Mercado Pago no respondió. No repitas una contratación sin verificar su estado.');}
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d){const err=Object.assign(Error('Mercado Pago no confirmó la operación (HTTP '+r.status+').'),{status:502,providerStatus:r.status,providerHint:providerRejectionHint(d,config.live),definiteRejection:method==='POST'&&['/preapproval','/preapproval_plan'].includes(path)&&[400,401,403,422].includes(r.status)&&Boolean(d)&&!d.id});throw err;}
 return d;
}
export function isTestSeller(account){
 return Boolean(account?.id)&&Array.isArray(account.tags)&&account.tags.includes('test_user');
}
export async function requireTestSeller(config=mpConfig()){
 if(!config.ready)fail(503,'Configurá las credenciales de prueba y la clave Webhook.');
 if(!config.requiresTestSeller)return;
 // APP_USR is shared by real and test credentials. Fail closed if the provider cannot establish a test identity.
 const account=await mp('/users/me',{config});
 if(!isTestSeller(account))fail(409,'Credencial reconocida, pero Mercado Pago no confirmó una cuenta de vendedor de prueba. Contrataciones bloqueadas.');
}
export async function requireSellerConfig(config){
 if(!config.live)return requireTestSeller(config);
 if(!config.ready)fail(503,'Faltan credenciales productivas, firma Webhook o ID del vendedor.');
 const account=await mp('/users/me',{config});
 if(String(account?.id)!==config.sellerId||isTestSeller(account)||account.site_id!=='MLA')fail(409,'La cuenta real de Mercado Pago no coincide con el vendedor argentino configurado.');
}
export async function requireSeller(origin){if(!mpOriginAllowed(origin))fail(403,'Entorno de pagos no autorizado.');await requireSellerConfig(mpConfigFor(origin));}
export function mpFor(origin,path,opts={}){if(!mpOriginAllowed(origin))fail(403,'Entorno de pagos no autorizado.');return mp(path,{...opts,config:mpConfigFor(origin)});}
function verifyCollector(origin,resource){if(mpLive(origin)&&String(resource?.collector_id)!==mpConfigFor(origin).sellerId)fail(409,'El cobro no pertenece al vendedor configurado.');}
export function verifySignature({id,requestId,signature,secret}){
 if(!validId(id)||!requestId||!signature||!secret)return false;
 const parts=Object.fromEntries(signature.split(',').map(s=>s.trim().split('=')));
 if(!/^\d{1,16}$/.test(parts.ts||'')||!(/^[a-f0-9]{64}$/i.test(parts.v1||'')))return false;
 const expected=createHmac('sha256',secret).update('id:'+id.toLowerCase()+';request-id:'+requestId+';ts:'+parts.ts+';').digest();
 return timingSafeEqual(expected,Buffer.from(parts.v1,'hex'));
}
export function normalizedPayerEmail(value){
 if(typeof value!=='string')return '';
 const email=value.trim().toLowerCase();
 return email.length<=254&&/^[^\s@*]+@[^\s@*]+\.[^\s@*]+$/.test(email)?email:'';
}
export function subscriptionView(m,{admin=false}={}){
 const s=m?.clubMp;
 return s?{planId:s.planId,planName:s.planName,priceCents:s.priceCents,status:s.status,checkoutMode:s.checkoutMode||'email',nextPaymentAt:s.nextPaymentAt||null,lastPaymentStatus:s.lastPaymentStatus||null,hasCheckout:Boolean(s.checkoutUrl),...(admin?{providerPlanId:s.providerPlanId||null,linkClosed:s.linkClosed===true,duplicateReview:s.duplicateReview===true,payerEmail:normalizedPayerEmail(s.payerEmail),payerEmailSource:s.payerEmailSource==='provider'?'provider':normalizedPayerEmail(s.payerEmail)?'entered':null}:{})}:null;
}
const attemptRef=(db,origin,reference)=>db.collection('dsClubMpAttempts'+mpSuffix(origin)).doc(hash(origin+'|'+reference));
export function checkoutBody({plan,email,reference,origin}){
 return {reason:'Dulce Sall · '+plan.name,external_reference:reference,payer_email:email,auto_recurring:{frequency:1,frequency_type:'months',transaction_amount:plan.priceCents/100,currency_id:'ARS'},back_url:origin+'/mi-tarjeta.html?mpReturn=1',status:'pending'};
}
function checkoutUrl(v){
 let u;try{u=new URL(v);}catch{fail(502,'Mercado Pago no devolvió un enlace de contratación.');}
 if(u.protocol!=='https:'||!['www.mercadopago.com.ar','www.mercadopago.com','mercadopago.com.ar','mercadopago.com'].includes(u.hostname)||!u.pathname.startsWith('/subscriptions/checkout'))fail(502,'Enlace de contratación inválido.');
 return u.href;
}
const directPlanRef=(db,origin,id)=>db.collection('dsClubMpDirectPlans'+mpSuffix(origin)).doc(hash(origin+'|'+id));
export function directPlanBody({plan,reference,origin}){
 return {reason:('Dulce Sall · '+plan.name+' · '+reference.slice(-8)).slice(0,120),auto_recurring:{frequency:1,frequency_type:'months',transaction_amount:plan.priceCents/100,currency_id:'ARS'},back_url:origin+'/mi-tarjeta.html?mpReturn=1'};
}
export function validateDirectPlan(origin,d,plan,reference){
 verifyCollector(origin,d);
 if(!validId(d.id)||d.status!=='active'||d.reason!==directPlanBody({plan,reference,origin}).reason||d.auto_recurring?.currency_id!=='ARS'||cents(d.auto_recurring?.transaction_amount)!==plan.priceCents||d.auto_recurring?.frequency!==1||d.auto_recurring?.frequency_type!=='months'||Number(d.auto_recurring?.free_trial?.frequency||0)>0)fail(502,'Mercado Pago no confirmó el plan mensual solicitado.');
 const url=checkoutUrl(d.init_point),u=new URL(url);
 if(u.searchParams.getAll('preapproval_plan_id').length!==1||u.searchParams.get('preapproval_plan_id')!==d.id||u.searchParams.has('preapproval_id'))fail(502,'El enlace no corresponde al plan creado.');
 return url;
}
async function subscriptionReference(db,origin,d){
 if(validId(d.preapproval_plan_id)){
  const binding=(await directPlanRef(db,origin,d.preapproval_plan_id).get()).data();
  if(binding){
   if(binding.origin!==origin||binding.providerPlanId!==d.preapproval_plan_id||!/^dsclub-[a-f0-9-]{36}$/.test(binding.reference||''))fail(409,'Vinculación de plan inválida.');
   return {reference:binding.reference,direct:true,memberId:binding.memberId};
  }
 }
 return /^dsclub-[a-f0-9-]{36}$/.test(d.external_reference||'')?{reference:d.external_reference,direct:false}:null;
}
function verifySubscriptionBinding(d,a,binding){
 if(!a||a.reference!==binding.reference||(binding.direct?(a.checkoutMode!=='direct'||a.providerPlanId!==d.preapproval_plan_id||a.memberId!==binding.memberId):a.checkoutMode==='direct'))fail(409,'La suscripción no corresponde al intento registrado.');
 if(d.auto_recurring?.currency_id!=='ARS'||cents(d.auto_recurring?.transaction_amount)!==a.priceCents)fail(409,'Importe o moneda no coinciden.');
 if(binding.direct&&(d.auto_recurring?.frequency!==1||d.auto_recurring?.frequency_type!=='months'))fail(409,'Recurrencia no coincide.');
}
export async function createSubscription({db,ref,origin,body,checkoutOnly=false,checkoutSession=''}){
 const config=mpConfigFor(origin);if(!mpOriginAllowed(origin)||!config.ready)fail(503,'La conexión de Mercado Pago todavía no está configurada.');if(!config.enabled)fail(503,'Las nuevas contrataciones todavía están deshabilitadas.');
 await requireSeller(origin);
 const direct=mpLive(origin),email=direct?'':normalizedPayerEmail(body.email);
 if((!direct&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))||body.confirm!==true||!validId(body.planId)||!Number.isSafeInteger(body.expectedCents))fail(400,'Confirmá el plan y el importe mensual.');
 const reference='dsclub-'+randomUUID();
 const result=await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),settings=(await tx.get(clubSettingsRef(db,origin,mpLive(origin)))).data();
  if(m?.state!=='registered'||m.origin!==origin)fail(403,'Necesitás una tarjeta personal.');
  const p=publicPlans(settings,origin).find(p=>p.id===body.planId);
  if(!p||p.priceCents!==body.expectedCents)fail(409,'El plan o precio cambió.');
  if(m.club?.status==='active'&&m.club.endAt>Date.now())fail(409,'Ya tenés una membresía vigente.');
  const old=m.clubMp;
  if(old?.checkoutMode==='direct'&&(old.duplicateReview||old.providerPlanId&&['cancelled','failed'].includes(old.status)&&!old.linkClosed))fail(409,'El enlace anterior necesita revisión administrativa antes de iniciar otro.');
  if(old&&!['cancelled','failed'].includes(old.status)){
   if(checkoutOnly&&(!checkoutSession||old.checkoutSession!==checkoutSession))fail(409,'Ya hay una contratación vinculada. Gestioná su estado desde tu tarjeta Wallet o en el local.');
   if(old.planId===p.id&&old.priceCents===p.priceCents&&old.status==='pending'&&old.checkoutUrl){if(direct&&(old.checkoutMode!=='direct'||old.id||old.linkClosed))fail(409,'Hay una contratación anterior. Sincronizala y cancelá el intento pendiente antes de empezar de nuevo.');if(!direct&&old.payerEmail&&old.payerEmail!==email)fail(409,'El intento pendiente fue creado con otro correo. Consultá el estado o cancelalo antes de iniciar otro.');return {existing:old.checkoutUrl};}
   fail(409,'Ya existe una contratación o intento pendiente. Verificá su estado antes de iniciar otro.');
  }
  const planSnapshot=settings.plans.find(x=>x.id===p.id);
  const state={reference,planId:p.id,planName:p.name,priceCents:p.priceCents,benefits:planSnapshot.benefits||[],status:'creating',...(checkoutOnly&&checkoutSession?{checkoutSession}:{}),checkoutMode:direct?'direct':'email',...(direct?{}:{payerEmail:email,payerEmailSource:'entered'}),createdAt:Date.now()};
  tx.update(ref,{clubMp:state});
  tx.set(attemptRef(db,origin,reference),{origin,memberId:ref.id,...state});
  return {plan:p,state};
 });
 if(result.existing){
  if(direct){
   const m=(await ref.get()).data(),old=m?.clubMp;
   if(!old||!validId(old.providerPlanId)||old.checkoutUrl!==result.existing)fail(409,'No se encontró el enlace anterior.');
   const scan=await mpFor(origin,'/preapproval/search?preapproval_plan_id='+encodeURIComponent(old.providerPlanId)+'&limit=20&offset=0');
   if(!Array.isArray(scan.results)||scan.paging?.total!==0||scan.results.length!==0)fail(409,'Hay una adhesión iniciada o no se pudo verificar el estado. Sincronizá desde administración.');
   const plan=await mpFor(origin,'/preapproval_plan/'+encodeURIComponent(old.providerPlanId));
   if(validateDirectPlan(origin,plan,{name:old.planName,priceCents:old.priceCents},old.reference)!==result.existing)fail(409,'El enlace anterior cambió.');
  }
  return {checkoutUrl:result.existing};
 }
 // On an ambiguous timeout the attempt stays locked for reconciliation, never automatically retried.
 let d;
 try{d=await mpFor(origin,direct?'/preapproval_plan':'/preapproval',{method:'POST',body:direct?directPlanBody({plan:result.plan,reference,origin}):checkoutBody({plan:result.plan,email,reference,origin}),config});}
 catch(e){if(e.definiteRejection){await markAttemptFailed({db,ref,origin,reference,reason:'provider_rejected',providerStatus:e.providerStatus});fail(422,'Mercado Pago rechazó la creación (HTTP '+e.providerStatus+'). '+e.providerHint);}throw e;}
 if(direct){
  const url=validateDirectPlan(origin,d,result.plan,reference);
  await db.runTransaction(async tx=>{
   const a=attemptRef(db,origin,reference),link=directPlanRef(db,origin,d.id),m=(await tx.get(ref)).data(),old=(await tx.get(a)).data(),prior=(await tx.get(link)).data();
   if(m?.clubMp?.reference!==reference||m.clubMp.status!=='creating'||!old||prior)fail(409,'No se pudo reservar el enlace individual.');
   const state={...m.clubMp,providerPlanId:d.id,status:'pending',checkoutUrl:url};
   tx.update(ref,{clubMp:state});tx.update(a,{providerPlanId:d.id,status:'pending'});tx.set(link,{origin,providerPlanId:d.id,memberId:ref.id,reference,createdAt:Date.now()});
  });
  return {checkoutUrl:url};
 }
 verifyCollector(origin,d);
 if(!validId(d.id)||d.external_reference!==reference)fail(502,'No se pudo validar la suscripción creada.');
 const url=checkoutUrl(d.init_point);
 await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),a=attemptRef(db,origin,reference),old=(await tx.get(a)).data();
  if(m?.clubMp?.reference!==reference||!old)fail(409,'Intento de contratación no disponible.');
  const state={...m.clubMp,id:d.id,status:m.clubMp.status==='creating'?(d.status==='authorized'?'authorized':'pending'):m.clubMp.status,checkoutUrl:url};
  tx.update(ref,{clubMp:state});tx.update(a,{id:d.id,status:state.status});
 });
 return {checkoutUrl:url};
}
// Cancel the plan, not its subscriber: Mercado Pago documents that enrolled
// subscribers remain active. If the API does not accept closing it, flag review.
async function closeDirectLink({db,origin,ref,reference,providerPlanId}){
 const a=attemptRef(db,origin,reference),path='/preapproval_plan/'+encodeURIComponent(providerPlanId);
 const binding=(await directPlanRef(db,origin,providerPlanId).get()).data(),attempt=(await a.get()).data();
 if(binding?.origin!==origin||binding.reference!==reference||binding.memberId!==ref.id||attempt?.providerPlanId!==providerPlanId||attempt.memberId!==ref.id)fail(409,'No se pudo comprobar el plan que se intenta cerrar.');
 let closed=false;
 try{
  let d=await mpFor(origin,path);verifyCollector(origin,d);if(d.id!==providerPlanId)fail(409,'Plan incorrecto.');
  if(d.status!=='cancelled'){await mpFor(origin,path,{method:'PUT',body:{status:'cancelled'}});d=await mpFor(origin,path);verifyCollector(origin,d);}
  closed=d.id===providerPlanId&&d.status==='cancelled';
 }catch{/* Never infer that the link is closed from a failed request. */}
 await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),old=(await tx.get(a)).data();
  if(!old||old.providerPlanId!==providerPlanId)return;
  tx.update(a,{linkClosed:closed,linkCloseCheckedAt:Date.now()});
  if(m?.clubMp?.reference===reference)tx.update(ref,{clubMp:{...m.clubMp,linkClosed:closed}});
 });
 if(!closed)await sendClubNotice(db,origin,{kind:'direct-link-open',key:providerPlanId,title:'Cerrar enlace de adhesión',body:'Revisá el plan '+providerPlanId+' en Mercado Pago. El cierre automático no fue confirmado.'});
 return closed;
}
export async function reconcileSubscription({db,origin,id}){
 await requireSeller(origin);
 if(!validId(id))fail(400,'Identificador inválido.');
 const d=await mpFor(origin,'/preapproval/'+encodeURIComponent(id));
 verifyCollector(origin,d);
 if(d.id!==id)return {ignored:true};
 const binding=await subscriptionReference(db,origin,d);if(!binding)return {ignored:true};
 const a=attemptRef(db,origin,binding.reference);
 const result=await db.runTransaction(async tx=>{
  const attempt=(await tx.get(a)).data();
  if(!attempt||attempt.origin!==origin)return {ignored:true};
  const ref=db.collection('dsLoyaltyMembers'+mpSuffix(origin)).doc(attempt.memberId),m=(await tx.get(ref)).data();
  verifySubscriptionBinding(d,attempt,binding);
  if(binding.direct&&((attempt.id&&attempt.id!==id)||(!attempt.id&&(!m||m.state!=='registered'||m.clubMp?.reference!==binding.reference)))){
   const duplicate=db.collection('dsClubMpDirectReviews'+mpSuffix(origin)).doc(hash(origin+'|'+id));
   tx.set(duplicate,{origin,memberId:attempt.memberId,reference:binding.reference,providerPlanId:d.preapproval_plan_id,subscriptionId:id,status:String(d.status||''),updatedAt:Date.now()},{merge:true});
   if(m?.state==='registered'&&m.clubMp?.reference===binding.reference)tx.update(ref,{clubMp:{...m.clubMp,duplicateReview:true}});
   return {duplicate:true,status:'review',notification:{kind:'direct-review',key:id,title:'Adhesión adicional: revisar Mercado Pago',body:attempt.planName+' · '+id+' · No se activó otra membresía.'}};
  }
  if(!m||m.origin!==origin||m.state!=='registered'||m.clubMp?.reference!==binding.reference||(m.clubMp.id&&m.clubMp.id!==id))return {ignored:true};
  // An unfinished direct checkout cannot claim the plan ahead of an authorized buyer.
  if(binding.direct&&!attempt.id&&d.status!=='authorized')return {status:'pending',ignored:true};

  const status=['pending','authorized','paused','cancelled'].includes(d.status)?d.status:'review';
  const state={...m.clubMp,id,status,nextPaymentAt:status==='cancelled'?null:Date.parse(d.next_payment_date)||null,updatedAt:Date.now()};
  if(!binding.direct&&status==='pending'&&d.init_point){try{state.checkoutUrl=checkoutUrl(d.init_point);}catch{}}
  if(status==='cancelled')state.cancelNotice={kind:'cancelled',key:id,title:'Renovación cancelada',body:attempt.planName+' · '+String(m.name||'Socio').slice(0,100)};
  const returnedEmail=normalizedPayerEmail(d.payer_email);
  if(returnedEmail&&!state.payerEmail){state.payerEmail=returnedEmail;state.payerEmailSource='provider';}
  tx.update(ref,{clubMp:state});tx.update(a,{id,status,...(state.payerEmail?{payerEmail:state.payerEmail,payerEmailSource:state.payerEmailSource||'entered'}:{})});
  return {status,memberId:ref.id,closeLink:binding.direct&&!state.linkClosed&&['authorized','paused','cancelled'].includes(status),notification:status==='cancelled'?state.cancelNotice:null};
 });
 if(result.duplicate){
  // Stop future debits on a verified extra subscription; any payment needs
  // manual review/refund, never transfer it to another member automatically.
  if(['authorized','paused','pending'].includes(d.status)){
   try{
    await mpFor(origin,'/preapproval/'+encodeURIComponent(id),{method:'PUT',body:{status:'cancelled'}});
    const confirmed=await mpFor(origin,'/preapproval/'+encodeURIComponent(id));verifyCollector(origin,confirmed);
    if(confirmed.id===id&&confirmed.preapproval_plan_id===d.preapproval_plan_id&&confirmed.status==='cancelled')await db.collection('dsClubMpDirectReviews'+mpSuffix(origin)).doc(hash(origin+'|'+id)).set({status:'cancelled',renewalCancelled:true},{merge:true});
   }catch{/* Alert remains open; admin must review. */}
  }
 }
 if(result.closeLink)await closeDirectLink({db,origin,ref:db.collection('dsLoyaltyMembers'+mpSuffix(origin)).doc(result.memberId),reference:binding.reference,providerPlanId:d.preapproval_plan_id});
 if(result.status==='cancelled'&&result.memberId)await tryClubWallet({db,origin,ref:db.collection('dsLoyaltyMembers'+mpSuffix(origin)).doc(result.memberId)});
 await sendClubNotice(db,origin,result.notification);
 return result;
}
export async function cancelSubscription({db,ref,origin}){
 const m=(await ref.get()).data(),s=m?.clubMp;
 if(m?.origin!==origin||m.state!=='registered'||!s)fail(409,'No hay suscripción vinculada.');
 await requireSeller(origin);
 if(s.checkoutMode==='direct'&&!s.id){
  if(!validId(s.providerPlanId))fail(409,'La creación del enlace requiere revisión administrativa.');
  if(!await closeDirectLink({db,origin,ref,reference:s.reference,providerPlanId:s.providerPlanId}))fail(409,'Mercado Pago no confirmó el cierre del enlace. Cancelá el plan en su panel y sincronizá.');
  const page=await mpFor(origin,'/preapproval/search?preapproval_plan_id='+encodeURIComponent(s.providerPlanId)+'&limit=20&offset=0');
  if(!Array.isArray(page.results)||page.paging?.total!==0||page.results.length!==0)fail(409,'Hay adhesiones o la búsqueda no fue completa. Sincronizá antes de cancelar.');
  await db.runTransaction(async tx=>{const a=attemptRef(db,origin,s.reference),m=(await tx.get(ref)).data(),old=(await tx.get(a)).data();if(m?.clubMp?.reference!==s.reference||m.clubMp.id||old?.id||!m.clubMp.linkClosed)fail(409,'El intento cambió. Sincronizá.');tx.update(ref,{clubMp:{...m.clubMp,status:'cancelled',nextPaymentAt:null}});tx.update(a,{status:'cancelled'});});
  return {status:'cancelled'};
 }
 if(!validId(s.id))fail(409,'No hay suscripción vinculada.');
 const a=(await attemptRef(db,origin,s.reference).get()).data();
 if(!a||a.origin!==origin||a.memberId!==ref.id||a.id!==s.id)fail(409,'No se pudo verificar la titularidad de la suscripción.');
 const path='/preapproval/'+encodeURIComponent(s.id),provider=await mpFor(origin,path);
 verifyCollector(origin,provider);
 if(provider.id!==s.id)fail(409,'La suscripción informada por Mercado Pago no coincide.');
 const binding=await subscriptionReference(db,origin,provider);if(!binding||binding.reference!==s.reference)fail(409,'Referencia de suscripción incorrecta.');verifySubscriptionBinding(provider,a,binding);
 if(provider.status!=='cancelled'){
  if(!['pending','authorized','paused'].includes(provider.status))fail(409,'Estado de suscripción no apto para cancelación.');
  await mpFor(origin,path,{method:'PUT',body:{status:'cancelled'}});
 }
 const result=await reconcileSubscription({db,origin,id:s.id});
 if(result.ignored||result.status!=='cancelled')fail(409,'Mercado Pago aún no confirmó la cancelación. Sincronizá el estado antes de repetir.');
 return result;
}

export function paidPeriod(debitDate){
 const start=Date.parse(debitDate);
 if(!Number.isFinite(start))fail(409,'Fecha del período no válida.');
 const d=new Date(start),day=d.getUTCDate();
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
 d.setUTCDate(Math.min(day,last));return {startAt:start,endAt:d.getTime()};
}
export function validateInvoice(invoice,payment,attempt){
 if(invoice.currency_id!=='ARS'||cents(invoice.transaction_amount)!==attempt.priceCents||payment.currency_id!=='ARS'||cents(payment.transaction_amount)!==attempt.priceCents||String(invoice.payment?.id)!==String(payment.id)||invoice.preapproval_id!==attempt.id)fail(409,'La factura y el pago no coinciden con la suscripción.');
 return payment.status==='approved'&&payment.status_detail==='accredited'&&Number(payment.transaction_amount_refunded||0)===0;
}
export const mpActivityRef=(db,origin)=>db.collection('dsClubMpActivity'+mpSuffix(origin)).doc(hash(origin));
export async function sendClubNotice(db,origin,n){
 if(!n)return;
 try{await dispatchOnce({...admin(),db},origin,{id:'club-mp-'+mpSuffix(origin)+'-'+n.kind+'-'+n.key,path:'/fidelizacion.html',title:'Club Dulce Sall · '+n.title+(mpLive(origin)?'':' (prueba)'),body:n.body});}catch{console.warn('club-mp: push pendiente o no entregado');}
}
export function paymentNotice({approved,counted,paymentId,amountCents,planName,memberName,at,simulated=true}){
 if(!approved||counted)return null;
 return {paymentId,amountCents,planName,memberName,at,simulated};
}
export async function reconcileInvoice({db,origin,id,expectedSubscriptionId,expectedPaymentId}){
 await requireSeller(origin);
 if(!/^\d{1,30}$/.test(id))fail(400,'Factura inválida.');
 const invoice=await mpFor(origin,'/authorized_payments/'+id);
 if(expectedSubscriptionId&&invoice.preapproval_id!==expectedSubscriptionId)fail(409,'La factura no pertenece a la suscripción consultada.');
 if(String(invoice.id)!==id||!validId(invoice.preapproval_id))fail(409,'Factura no válida.');
 const sub=await mpFor(origin,'/preapproval/'+encodeURIComponent(invoice.preapproval_id));
 verifyCollector(origin,sub);
 const binding=await subscriptionReference(db,origin,sub);if(!binding)return {ignored:true};
 const a=attemptRef(db,origin,binding.reference);
 const attempt=(await a.get()).data();
 if(!attempt||attempt.origin!==origin)return {ignored:true};
 const reconciled=await reconcileSubscription({db,origin,id:invoice.preapproval_id});
 if(reconciled.duplicate){await db.collection('dsClubMpDirectReviews'+mpSuffix(origin)).doc(hash(origin+'|'+invoice.preapproval_id)).set({invoiceId:id,paymentId:String(invoice.payment?.id||''),paymentReview:true},{merge:true});return {status:'review',duplicate:true};}
 const pid=String(invoice.payment?.id||'');
 if(expectedPaymentId&&pid!==expectedPaymentId)fail(409,'La factura no corresponde al pago notificado.');
 const payment=/^\d{1,30}$/.test(pid)?await mpFor(origin,'/v1/payments/'+pid):null;
 if(payment){verifyCollector(origin,payment);if(mpLive(origin)&&payment.live_mode!==true)fail(409,'Pago no productivo.');}
 const ref=db.collection('dsLoyaltyMembers'+mpSuffix(origin)).doc(attempt.memberId);
 const log=db.collection('dsClubMpInvoices'+mpSuffix(origin)).doc(hash(origin+'|'+id));
 const result=await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),latest=(await tx.get(a)).data(),prior=(await tx.get(log)).data();
  if(!m||m.origin!==origin||!latest||latest.origin!==origin||latest.memberId!==ref.id||latest.id!==invoice.preapproval_id)return {ignored:true};
  const current=m.state==='registered'&&m.clubMp?.reference===binding.reference;
  if(!mpLive(origin)&&!current)return {ignored:true};
  const approved=payment?validateInvoice(invoice,payment,latest):false;
  const state=payment?.status||invoice.payment?.status||invoice.status||'pending';
  const paidAt=prior?.counted?prior.paidAt:Date.parse(payment?.date_approved)||Date.now(),period=paidPeriod(invoice.debit_date);
  const refundAmount=payment?Math.max(0,Math.min(latest.priceCents,cents(payment.transaction_amount_refunded||0)||0)):0;
  const reversed=state==='refunded'||state==='charged_back'||refundAmount>=latest.priceCents;
  const status=approved?'approved':state==='approved'&&refundAmount>0?'partially_refunded':state==='approved'?'review':state;
  const updated=Date.parse(payment?.date_last_updated||invoice.last_modified)||0;
  if(prior?.updatedAt>updated)return {ignored:true};
  const month=clubDate(paidAt).slice(0,7);
  const metric=db.collection('dsClubMetrics'+mpSuffix(origin)).doc(hash(origin+'|'+month));
  const stats=(await tx.get(metric)).data()||{};
  const firstApproval=approved&&!prior?.counted;
  const refundedCents=mpLive(origin)&&prior?.counted&&payment?Math.max(prior.refundedCents||0,reversed?latest.priceCents:refundAmount):prior?.refundedCents||0;
  const refundDelta=refundedCents-(prior?.refundedCents||0);
  const club=m.club,mpState={...m.clubMp,lastPaymentStatus:status,lastPaymentAt:paidAt};
  let patch=current&&(!m.clubMp.lastPaymentAt||m.clubMp.lastPaymentAt<=paidAt)?{clubMp:mpState}:{};
  if(current&&approved&&(!club||club.endAt<=period.endAt)&&(!club||club.source===mpSource(origin)||club.endAt<=Date.now())){
   patch.club={status:'active',source:mpSource(origin),invoiceId:id,planId:latest.planId,planName:latest.planName,startAt:period.startAt,endAt:period.endAt,benefits:latest.benefits||[],usage:club?.planId===latest.planId?club.usage||{}:{},updatedAt:Date.now()};
   if(m.clubRequest?.planId===latest.planId)patch.clubRequest={...m.clubRequest,status:'fulfilled',closedAt:Date.now()};
  }
  // A reversed payment must not leave the corresponding simulated membership active.
  if(current&&(mpLive(origin)?reversed:!approved)&&prior?.counted&&club?.source===mpSource(origin)&&club.invoiceId===id)patch.club={...club,status:'cancelled',updatedAt:Date.now()};
  if(Object.keys(patch).length)tx.update(ref,patch);
  const notifications={...(prior?.notifications||{})};
  if(firstApproval)notifications.approved={kind:'payment',key:pid,title:club?.source===mpSource(origin)&&club.invoiceId!==id?'Renovación acreditada':'Pago aprobado',body:money(latest.priceCents/100)+' · '+latest.planName+' · '+String(m.name||'Socio').slice(0,100)};
  if(['rejected','refunded','charged_back','partially_refunded'].includes(status)&&pid&&!notifications[status])notifications[status]={kind:status,key:pid,title:({rejected:'Pago rechazado',refunded:'Pago devuelto',charged_back:'Contracargo',partially_refunded:'Devolución parcial'})[status],body:latest.planName+' · '+String(m.name||'Socio').slice(0,100)};
  tx.set(log,{origin,memberId:ref.id,subscriptionId:latest.id,invoiceId:id,paymentId:pid,status,amountCents:latest.priceCents,paidAt,updatedAt:updated,counted:Boolean(prior?.counted||approved),refundedCents,simulated:!mpLive(origin),notifications});
  const notice=paymentNotice({approved,counted:prior?.counted,paymentId:pid,amountCents:latest.priceCents,planName:latest.planName,memberName:String(m.name||'Socio').slice(0,100),at:Date.now(),simulated:!mpLive(origin)});
  if(firstApproval||refundDelta)tx.set(metric,{origin,month,incomeCents:(stats.incomeCents||0)+(firstApproval?latest.priceCents:0),payments:(stats.payments||0)+(firstApproval?1:0),refundedCents:(stats.refundedCents||0)+refundDelta},{merge:true});
  if(firstApproval)tx.set(mpActivityRef(db,origin),{lastPayment:notice},{merge:true});
  return {status,simulated:!mpLive(origin),firstApproval,notice,notification:notifications[status]||null};
 });
 if(!result.ignored)await tryClubWallet({db,origin,ref}); // Does not update a retired or foreign pass.
 await sendClubNotice(db,origin,result.notification);
 return result;
}

async function markAttemptFailed({db,ref,origin,reference,reason,providerStatus=null}){
 const a=attemptRef(db,origin,reference);
 return db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data(),old=(await tx.get(a)).data();
  if(m?.origin!==origin||m.state!=='registered'||m.clubMp?.reference!==reference||m.clubMp.status!=='creating'||m.clubMp.id||!old||old.id)return false;
  const patch={status:'failed',failureReason:reason,providerStatus,updatedAt:Date.now()};
  tx.update(ref,{clubMp:{...m.clubMp,...patch}});tx.update(a,patch);return true;
 });
}
export function scanPage(response,reference,offset,limit){
 const rows=response?.results,p=response?.paging;
 if(!Array.isArray(rows)||!Number.isSafeInteger(p?.total)||p.total<0||Number(p.offset)!==offset||rows.length>limit)fail(503,'Mercado Pago no devolvió una búsqueda completa. No se habilitó otro intento.');
 const matches=rows.filter(x=>x.external_reference===reference);
 if(matches.length>1)fail(409,'Hay más de una suscripción para este intento. Requiere revisión.');
 const done=offset+rows.length>=p.total;
 if(!done&&rows.length!==limit)fail(503,'No se pudo completar la búsqueda de suscripciones.');
 return {match:matches[0]||null,done,next:offset+rows.length,total:p.total};
}
export async function recoverSubscription({db,ref,origin,confirm=false}){
 await requireSeller(origin);
 const m=(await ref.get()).data(),s=m?.clubMp;
 if(m?.origin!==origin||m.state!=='registered')fail(403,'Tarjeta inválida.');
 if(!s)return {status:'none'};
 if(s.id)return reconcileSubscription({db,origin,id:s.id});
 if(s.status==='failed')return {status:'failed'};
 if(s.checkoutMode==='direct'){
  if(!validId(s.providerPlanId))fail(409,'La creación del enlace requiere revisión en Mercado Pago. No generes otro intento.');
  const data=await mpFor(origin,'/preapproval/search?preapproval_plan_id='+encodeURIComponent(s.providerPlanId)+'&limit=20&offset=0');
  if(!Array.isArray(data.results)||!Number.isSafeInteger(data.paging?.total)||data.paging.total!==data.results.length||data.results.length>=20)fail(409,'No se pudo verificar la totalidad de adhesiones. Revisá el plan en Mercado Pago.');
  for(const row of data.results){if(!validId(row.id))fail(409,'Adhesión inválida.');await reconcileSubscription({db,origin,id:row.id});}
  const updated=(await ref.get()).data()?.clubMp;return {status:updated?.status||'pending',notFound:!data.results.length};
 }
 if(s.status!=='creating'||!/^dsclub-[a-f0-9-]{36}$/.test(s.reference||''))fail(409,'El intento requiere revisión.');
 if(Date.now()-Number(s.createdAt||Date.now())<120000)fail(409,'El intento es reciente. Consultá nuevamente después de dos minutos.');
 // Search the test seller's subscriptions, matching our unique reference exactly.
 // Never use an email match or a partial scan to unlock a checkout.
 const limit=50;let offset=0,total=null,found=null,complete=false;
 for(let i=0;i<10;i++){
  const data=await mpFor(origin,'/preapproval/search?limit='+limit+'&offset='+offset);
  const page=scanPage(data,s.reference,offset,limit);
  if(total!==null&&total!==page.total)fail(503,'La búsqueda cambió durante la consulta. Reintentá.');
  total=page.total;
  if(page.match){if(found)fail(409,'Se detectaron varias suscripciones. Requiere revisión.');found=page.match;}
  if(page.done){complete=true;break;}offset=page.next;
 }
 if(!complete)fail(503,'La búsqueda excede el límite de prueba. Requiere revisión administrativa.');
 if(found){if(!validId(found.id))fail(409,'Identificador no válido.');return reconcileSubscription({db,origin,id:found.id});}
 if(!confirm)return {status:'creating',notFound:true};
 if(!await markAttemptFailed({db,ref,origin,reference:s.reference,reason:'not_found_after_test_scan'}))fail(409,'El intento cambió. Consultá nuevamente.');
 return {status:'failed'};
}

export function invoiceIdsForSubscription(response,subscriptionId){
 if(!Array.isArray(response?.results))fail(503,'Mercado Pago no devolvió un listado de facturas válido.');
 const ids=new Set();
 for(const item of response.results){
  if(item.preapproval_id!==subscriptionId)continue;
  const id=String(item.id||'');
  if(!/^\d{1,30}$/.test(id))fail(409,'Identificador de factura inválido.');
  ids.add(id);
 }
 return [...ids];
}
export async function syncMemberPayments({db,ref,origin}){
 await requireSeller(origin);
 const before=(await ref.get()).data();
 if(before?.origin!==origin||before.state!=='registered')fail(404,'Cliente no encontrado.');
 if(!before.clubMp)return {status:'none',checked:0,approved:0,message:'El cliente no tiene una contratación vinculada.'};
 const recovered=await recoverSubscription({db,ref,origin});
 const m=(await ref.get()).data(),sub=m?.clubMp;
 if(m?.origin!==origin||m.state!=='registered'||sub?.reference!==before.clubMp.reference)fail(409,'La contratación cambió durante la consulta.');
 if(!validId(sub?.id)||recovered.ignored)return {status:sub?.status||'none',checked:0,approved:0,message:'No se encontró una suscripción verificable para este cliente. No se registró ningún cobro.'};
 const result=await mpFor(origin,'/authorized_payments/search?preapproval_id='+encodeURIComponent(sub.id)+'&limit=5&offset=0');
 const ids=invoiceIdsForSubscription(result,sub.id);
 let approved=0,checked=0;
 for(const id of ids){
  const r=await reconcileInvoice({db,origin,id,expectedSubscriptionId:sub.id});
  if(!r.ignored){checked++;if(r.status==='approved')approved++;}
 }
 const latest=(await ref.get()).data();
 const limited=Number(result.paging?.total)>result.results.length;
 return {status:latest?.clubMp?.status||sub.status,checked,approved,limited,message:approved?'Se verificaron '+approved+' pagos aprobados. Los ingresos ya registrados no se duplican.':checked?'Se consultaron '+checked+' facturas, sin pagos acreditados verificables.':'Suscripción consultada. Mercado Pago aún no devolvió facturas vinculadas.'};
}

export function invoiceIdsForPayment(response,paymentId){
 if(!/^\d{1,30}$/.test(paymentId)||!Array.isArray(response?.results))fail(503,'Mercado Pago no devolvió una búsqueda de pagos válida.');
 const ids=new Set();
 for(const item of response.results){
  if(String(item.payment?.id||'')!==paymentId)continue;
  const id=String(item.id||'');
  if(!/^\d{1,30}$/.test(id)||!validId(item.preapproval_id))fail(409,'Factura de suscripción inválida.');
  ids.add(id);
 }
 if(ids.size>1)fail(409,'Hay más de una factura asociada al pago. Requiere revisión.');
 return [...ids];
}
export function storedInvoiceIds(rows,origin,paymentId){
 const ids=new Set();
 for(const row of rows){
  if(row.origin!==origin||row.paymentId!==paymentId||row.simulated!==!mpLive(origin))continue;
  if(!/^\d{1,30}$/.test(String(row.invoiceId||''))||!validId(row.subscriptionId))fail(409,'Registro de factura inválido.');
  ids.add(String(row.invoiceId));
 }
 if(ids.size>1)fail(409,'Varias facturas locales coinciden con el pago.');
 return [...ids];
}
async function withStage(stage,fn){
 try{return await fn();}catch(e){e.stage=e.stage||stage;throw e;}
}
export async function reconcilePaymentEvent({db,origin,id}){
 await withStage('seller-verification',()=>requireSeller(origin));
 if(!/^\d{1,30}$/.test(id))fail(400,'Identificador de pago inválido.');
 // The existing invoice is only a lookup hint. Always re-read its provider data.
 const known=await withStage('local-invoice-lookup',async()=>{
  const snap=await db.collection('dsClubMpInvoices'+mpSuffix(origin)).where('paymentId','==',id).limit(20).get();
  if(snap.size===20)fail(409,'Demasiadas coincidencias locales; requiere revisión.');
  return storedInvoiceIds(snap.docs.map(d=>d.data()),origin,id);
 });
 if(known.length)return withStage('known-invoice-reconcile',()=>reconcileInvoice({db,origin,id:known[0],expectedPaymentId:id}));
 const result=await withStage('provider-invoice-search',()=>mpFor(origin,'/authorized_payments/search?payment_id='+encodeURIComponent(id)+'&limit=20&offset=0'));
 const ids=await withStage('provider-invoice-match',async()=>{
  const matches=invoiceIdsForPayment(result,id);
  if(!matches.length)fail(503,'Factura recurrente aún no localizada.');
  return matches;
 });
 return withStage('provider-invoice-reconcile',()=>reconcileInvoice({db,origin,id:ids[0],expectedPaymentId:id}));
}
