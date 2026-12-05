import {isWalletPortalToken,resolveWalletPortalRef} from './lib/club-wallet-portal.mjs';
import {clubAction} from './lib/fidelizacion-club.mjs';
import {submitClubRequest,requestView} from './lib/club-web.mjs';
import {clubView} from '../../shared/club-core.mjs';
import {syncMemberWallet,walletSyncAction} from './lib/fidelizacion-wallet-sync.mjs';
import {marketingAction,activeCoupons,redeemCoupon} from './lib/fidelizacion-marketing.mjs';
import {rewardCheckout,deleteLinkedSale} from './lib/fidelizacion-pos-reward.mjs';
import {appleStatus,appleConfig,syncApple} from './lib/fidelizacion-apple.mjs';
import {randomBytes} from 'node:crypto';
import QRCode from 'qrcode';
import {admin,authorize,hash,productionOrigin} from './lib/push-admin.mjs';
import {googleClass,googleWallet} from './lib/fidelizacion-google.mjs';
import {programRef,programSettings,validProgram,earned,movementStamps} from './lib/fidelizacion-program.mjs';
import {validBirthdate,birthdays,remindBirthdays} from './lib/fidelizacion-birthdays.mjs';
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const validId=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const publicActions=['invite-status','register','public-register','google-link','opt-out','club-request'];
const policyVersion='2026-11-27-stamps';
const dniOf=v=>typeof v==='string'?v.trim().replace(/[.\s]/g,''):'';
const validDni=v=>/^\d{7,8}$/.test(v);
const stamps=m=>Number.isSafeInteger(m?.stamps)&&m.stamps>=0?m.stamps:0;
const count=m=>Number.isSafeInteger(m?.purchaseCount)&&m.purchaseCount>=0?m.purchaseCount:0;
const view=(id,m)=>({id,card:m.card,name:m.name||'',phone:m.phone||'',email:m.email||'',dni:m.dni||'',birthdate:m.birthdate||'',birthdayReminder:m.birthdayReminder===true,state:m.state,consent:m.consent===true,registeredAt:m.registeredAt||0,googleSaved:m.googleSaved===true,googleIssued:m.googleIssued===true,appleIssued:m.appleIssued===true,lastPushStatus:m.lastPushStatus||'',stamps:stamps(m),purchaseCount:count(m)});
const notice=m=>m?.consent===true&&m.latestWalletNotice?.title?{title:m.latestWalletNotice.title,message:m.latestWalletNotice.message,at:m.latestWalletNotice.at}:null;
const retired=m=>m?.state==='retired';
async function revokeGoogle(card,prod){
 if(!googleClass(prod))return 'pending';
 try{const wallet=await googleWallet(prod);await wallet.expire(card);return 'revoked';}catch{return 'pending';}
}
const validContact=(name,phone,birthdate)=>name.split(/\s+/).length>=2&&/^\+?[\d\s().-]+$/.test(phone)&&phone.replace(/\D/g,'').length>=7&&phone.replace(/\D/g,'').length<=15&&validBirthdate(birthdate);
async function claimDni(tx,index,origin,dni,id,old=''){
 if(dni===old)return;
 const next=dni?index.doc(hash(origin+'|'+dni)):null,prev=old?index.doc(hash(origin+'|'+old)):null;
 const n=next?(await tx.get(next)).data():null,p=prev?(await tx.get(prev)).data():null;
 if(n?.memberId&&n.memberId!==id)fail(409,'No se pudo asignar ese documento. Revisá los datos con administración.');
 if(prev&&p?.memberId===id)tx.set(prev,{memberId:''});
 if(next)tx.set(next,{memberId:id});
}
async function syncGoogle(ref,prod,program){
 const m=(await ref.get()).data();
 if(m?.state!=='registered'||!m.googleIssued)return 'not-issued';
 try{const wallet=await googleWallet(prod);await wallet.update(m,program);return 'updated';}catch{return 'pending';}
}
export default async function(request,context){
 try{
  if(request.method!=='POST')return json(405,{ok:false});
  const origin=new URL(request.url).origin,prod=origin===productionOrigin;
  if(!prod&&!/^https:\/\/[a-z0-9-]+--dulce-app\.netlify\.app$/.test(origin))fail(403,'Origen no autorizado.');
  if(request.headers.get('origin')!==origin)fail(403,'Origen no autorizado.');
  const raw=await request.text();
  if(raw.length>200000)fail(413,'Solicitud demasiado extensa.');
  const body=JSON.parse(raw), action=body?.action;
  const svc=admin(),db=svc.db;
  const suffix=prod?'Live':'Test', members=db.collection('dsLoyaltyMembers'+suffix);
  const index=db.collection('dsLoyaltyDni'+suffix),movements=db.collection('dsLoyaltyMovements'+suffix);
  const ready=Boolean(googleClass(prod))&&googleClass(false)!==googleClass(true);
  const settingsRef=programRef(db,origin,prod,hash);
  const program=programSettings((await settingsRef.get()).data());
  if(publicActions.includes(action)){
   const walletPortal=isWalletPortalToken(body.token);
   if(walletPortal&&action!=='invite-status')fail(403,'Este enlace permite consultar tu tarjeta y gestionar el Club.');
   if(!walletPortal&&!validId(body.token))fail(404,'Invitación inválida.');
   const ref=walletPortal?await resolveWalletPortalRef({db,origin,token:body.token}):members.doc(hash(body.token));
   if(!ref)fail(404,'Enlace de tarjeta inválido o vencido.');
   if(action==='public-register'){
    const name=clean(body.name,100),phone=clean(body.phone,35),birthdate=body.birthdate,dni=dniOf(body.dni);
    if(!validContact(name,phone,birthdate)||!validDni(dni)||body.accept!==true)fail(400,'Revisá los datos y aceptá el aviso de privacidad.');
    const ip=context?.ip;
    if(!ip)fail(503,'No se pudo validar la conexión. Solicitá asistencia en el local.');
    const bucket=Math.floor(Date.now()/3600000);
    const rate=db.collection('dsLoyaltyRegistrationRate'+suffix).doc(hash(origin+'|'+ip+'|'+bucket));
    const proposed='DS-'+randomBytes(12).toString('hex').toUpperCase();
    const card=await db.runTransaction(async tx=>{
     const existing=(await tx.get(ref)).data();
     if(existing){if(existing.origin===origin&&existing.state==='registered')return existing.card;fail(409,'Registro no disponible.');}
     const r=(await tx.get(rate)).data()||{};
     if((r.count||0)>=30)fail(429,'Demasiados registros desde esta conexión. Intentá más tarde o consultá en el local.');
     await claimDni(tx,index,origin,dni,ref.id);
     tx.set(rate,{count:(r.count||0)+1,expiresAt:Date.now()+7200000});
     tx.set(ref,{origin,card:proposed,state:'registered',name,phone,dni,birthdate,birthdayKey:birthdate.slice(5),birthdayReminder:true,stamps:0,purchaseCount:0,consent:body.consent===true,consentAt:Date.now(),policyVersion,registeredAt:Date.now()});
     return proposed;
    });
    const m=(await ref.get()).data();
    return json(200,{ok:true,state:'registered',card,name:m.name,latestNotice:notice(m),coupons:activeCoupons(m),club:clubView(m),clubRequest:requestView(m),stamps:stamps(m),purchaseCount:count(m),consent:m.consent===true,googleReady:ready,appleReady:appleStatus(origin).ready,program:{goal:program.goal,reward:program.reward,mode:program.mode,minimum:program.minimum,perAmount:program.perAmount}});
   }
   const snap=await ref.get(), m=snap.data();
   if(!snap.exists||m.origin!==origin)fail(404,'Invitación inválida.');
   if(m.state==='pending'&&m.expiresAt<Date.now())fail(410,'La invitación venció. Solicitá una nueva en el local.');
   if(action==='club-request')return json(200,{ok:true,...await submitClubRequest({db,ref,origin,prod,body})});
   if(action==='invite-status'){
    if(retired(m))fail(410,'Esta tarjeta fue dada de baja. Volvé a registrarte desde el QR del mostrador.');
    const registered=m.state==='registered';
    return json(200,{ok:true,state:m.state,card:registered?m.card:null,name:registered?m.name:'',latestNotice:registered?notice(m):null,coupons:registered?activeCoupons(m):[],club:registered?clubView(m):null,clubRequest:registered?requestView(m):null,stamps:stamps(m),purchaseCount:count(m),consent:m.consent===true,googleReady:ready,appleReady:appleStatus(origin).ready,program:{goal:program.goal,reward:program.reward,mode:program.mode,minimum:program.minimum,perAmount:program.perAmount}});
   }
   if(action==='register'){
    const name=clean(body.name,100),phone=clean(body.phone,35),birthdate=body.birthdate,dni=dniOf(body.dni);
    if(!validContact(name,phone,birthdate)||!validDni(dni)||body.accept!==true)fail(400,'Completá nombre y apellido, un celular válido, la fecha de nacimiento y aceptá el aviso de privacidad.');
    await db.runTransaction(async tx=>{
     const current=(await tx.get(ref)).data();
     if(!current||current.state!=='pending'||current.expiresAt<Date.now())fail(409,'Invitación usada o vencida.');
     await claimDni(tx,index,origin,dni,ref.id);
     tx.set(ref,{state:'registered',name,phone,dni,birthdate,stamps:0,purchaseCount:0,birthdayKey:birthdate.slice(5),birthdayReminder:true,consent:body.consent===true,consentAt:Date.now(),policyVersion,registeredAt:Date.now()},{merge:true});
    });
    return json(200,{ok:true,state:'registered',card:m.card,name,latestNotice:null,stamps:0,purchaseCount:0,consent:body.consent===true,googleReady:ready,appleReady:appleStatus(origin).ready,program:{goal:program.goal,reward:program.reward,mode:program.mode,minimum:program.minimum,perAmount:program.perAmount}});
   }
   if(m.state!=='registered')fail(409,'Completá primero tu registro.');
   if(action==='opt-out'){
    await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.state!=='registered'||current.origin!==origin)fail(410,'Tarjeta dada de baja.');tx.set(ref,{consent:false,consentAt:Date.now(),latestWalletNotice:null},{merge:true});});
    await syncGoogle(ref,prod,program);await syncApple(db,origin,ref.id);return json(200,{ok:true});
   }
   if(action==='google-link'){
    const wallet=await googleWallet(prod),url=await wallet.issue(m,origin,program);
    const active=await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.state!=='registered'||current.origin!==origin)return false;tx.set(ref,{googleIssued:true},{merge:true});return true;});
    if(!active){const result=await revokeGoogle(m.card,prod);await ref.set({revocation:result},{merge:true});fail(410,'Esta tarjeta fue dada de baja.');}
    return json(200,{ok:true,url});
   }
  }
  const {uid,profile}=await authorize({headers:{authorization:request.headers.get('authorization')||''}},svc);
  if(typeof action==='string'&&(action.startsWith('club-')||action==='pos-club-use')){
   if(profile.rol!=='master'&&(action!=='pos-club-use'||profile.permisos?.mostrador!==true))fail(403,'Sin permiso para gestionar el Club.');
   const result=await clubAction({db,origin,prod,uid,profile,members,body});
   if(['club-activate','club-cancel','pos-club-use'].includes(action)&&!result.alreadyRegistered)await Promise.all([syncGoogle(members.doc(body.id),prod,program),syncApple(db,origin,body.id)]);
   return json(200,{ok:true,...result});
  }
  if(typeof action==='string'&&action.startsWith('marketing-')){if(profile.rol!=='master')fail(403,'Sólo administradores.');return json(200,{ok:true,...await marketingAction({db,origin,prod,uid,body})});}
  if(action==='pos-coupon-use'){
   if(profile.rol!=='master'&&profile.permisos?.mostrador!==true)fail(403,'Sin permiso de Mostrador.');
   const result=await redeemCoupon({db,origin,prod,uid,profile,body});await Promise.all([syncGoogle(members.doc(body.id),prod,program),syncApple(db,origin,body.id)]);return json(200,{ok:true,...result});
  }
  if(action==='reward-categories'){
   if(profile.rol!=='master')fail(403,'Sólo administradores.');const snap=await db.collection('recetas').limit(500).get();return json(200,{ok:true,categories:[...new Set(snap.docs.map(d=>d.data().categoria).filter(c=>typeof c==='string'&&c.trim()))].sort(),limited:snap.size===500});
  }
  if(action==='pos-reward-checkout'||action==='pos-delete-linked'){
   const deleting=action==='pos-delete-linked';if(profile.rol!=='master'&&profile.permisos?.[deleting?'cajas':'mostrador']!==true)fail(403,'Sin permiso para esta operación.');
   const args={db,origin,uid,profile,members,movements,settingsRef,body};const result=deleting?await deleteLinkedSale(args):await rewardCheckout(args);const ref=members.doc(result.id);
   const [wallet,apple]=await Promise.all([syncGoogle(ref,prod,program),syncApple(db,origin,result.id)]);return json(200,{ok:true,...result,wallet,apple,coupons:activeCoupons((await ref.get()).data())});
  }
  if(['pos-lookup','pos-register','pos-credit','pos-pending','pos-restore-member'].includes(action)){
   if(profile.rol!=='master'&&profile.permisos?.mostrador!==true)fail(403,'Sin permiso de Mostrador.');
   const small=(id,m)=>({id,name:m.name,stamps:stamps(m),goal:program.goal,reward:program.reward,rewardPercent:program.rewardPercent,rewardCategories:program.rewardCategories,coupons:activeCoupons(m),club:clubView(m)});
   if(action==='pos-restore-member'){
    if(!validId(body.id))fail(400,'Cliente inválido.');
    const m=(await members.doc(body.id).get()).data();
    if(m?.origin!==origin||m.state!=='registered'||!validDni(m.dni||''))return json(200,{ok:true,found:false});
    return json(200,{ok:true,found:true,member:small(body.id,m),dni:m.dni});
   }
   if(action==='pos-lookup'||action==='pos-register'){
    const dni=dniOf(body.dni);if(!validDni(dni))fail(400,'Ingresá un DNI de 7 u 8 dígitos.');
    if(action==='pos-lookup'){
     const link=(await index.doc(hash(origin+'|'+dni)).get()).data();
     if(!link?.memberId)return json(200,{ok:true,found:false});
     const m=(await members.doc(link.memberId).get()).data();
     if(m?.origin!==origin||m.state!=='registered'||m.dni!==dni)return json(200,{ok:true,found:false});
     return json(200,{ok:true,found:true,member:small(link.memberId,m)});
    }
    const name=clean(body.name,100),phone=clean(body.phone,35),birthdate=body.birthdate;
    if(!validContact(name,phone,birthdate)||body.accept!==true)fail(400,'Completá los datos y confirmá la autorización del cliente.');
    const token=randomBytes(32).toString('hex'),id=hash(token),card='DS-'+randomBytes(12).toString('hex').toUpperCase(),ref=members.doc(id);
    const m={origin,card,state:'registered',name,phone,dni,birthdate,birthdayKey:birthdate.slice(5),birthdayReminder:true,stamps:0,purchaseCount:0,consent:body.consent===true,consentAt:Date.now(),policyVersion,registeredAt:Date.now(),createdBy:uid};
    await db.runTransaction(async tx=>{await claimDni(tx,index,origin,dni,id);tx.set(ref,m);});
    const url=origin+'/mi-tarjeta.html#'+token;
    return json(200,{ok:true,member:small(id,m),url});
   }
   if(action==='pos-pending'){
    const snap=await db.collection('ventasMostrador').where('loyaltyPendingOrigin','==',origin).limit(100).get();
    return json(200,{ok:true,items:snap.docs.filter(d=>profile.rol==='master'||d.data().loyaltySeller===uid).map(d=>({id:d.id,total:d.data().total})),limited:snap.size===100});
   }
   if(typeof body.saleId!=='string'||!/^[A-Za-z0-9_-]{10,80}$/.test(body.saleId))fail(400,'Venta inválida.');
   const saleRef=db.collection('ventasMostrador').doc(body.saleId),reference='POS-'+body.saleId.toUpperCase(),movement=movements.doc(hash(origin+'|'+reference));
   const result=await db.runTransaction(async tx=>{
    const sale=(await tx.get(saleRef)).data();
    if(!sale||sale.loyaltyOrigin!==origin||!validId(sale.loyaltyMemberId)||(profile.rol!=='master'&&sale.loyaltySeller!==uid))fail(404,'Venta vinculada no encontrada.');
    const ref=members.doc(sale.loyaltyMemberId),m=(await tx.get(ref)).data(),old=(await tx.get(movement)).data(),p=programSettings((await tx.get(settingsRef)).data());
    if(!m||m.origin!==origin||m.state!=='registered')fail(409,'El cliente ya no está activo. Requiere revisión administrativa.');
    if(old){if(old.origin!==origin||old.memberId!==ref.id||old.saleId!==body.saleId||old.reversed)fail(409,'Movimiento de fidelización incompatible o anulado.');tx.set(saleRef,{loyaltyPendingOrigin:'',loyaltyStatus:'credited'},{merge:true});return {id:ref.id,name:m.name,stamps:stamps(m),added:old.stampsAwarded,spent:old.stampsSpent||0,goal:p.goal,reward:p.reward};}
    if(!Number.isFinite(sale.total)||sale.total<=0||sale.total>100000000)fail(400,'Importe de venta inválido.');
    const added=earned(sale.total,p),balance=stamps(m)+added;
    tx.set(movement,{origin,memberId:ref.id,memberKey:hash(origin+'|'+ref.id),reference,amount:sale.total,stampsAwarded:added,at:Date.now(),uid,reversed:false,saleId:body.saleId,source:'pos'});
    tx.set(ref,{stamps:balance,purchaseCount:count(m)+1},{merge:true});
    tx.set(saleRef,{loyaltyPendingOrigin:'',loyaltyStatus:'credited',loyaltyStamps:added},{merge:true});
    return {id:ref.id,name:m.name,stamps:balance,added,goal:p.goal,reward:p.reward};
   });
   const ref=members.doc(result.id);
   const [wallet,apple]=await Promise.all([syncGoogle(ref,prod,program),syncApple(db,origin,result.id)]);
   return json(200,{ok:true,...result,wallet,apple,coupons:activeCoupons((await ref.get()).data())});
  }
  if(profile.rol!=='master')fail(403,'Sólo administradores.');
  if(action==='retire-member'||action==='retry-revocation'){
   if(!validId(body.id)||body.confirm!==true)fail(400,'Confirmación requerida.');
   const ref=members.doc(body.id),mode=body.mode;
   if(action==='retire-member'&&!['reset','delete'].includes(mode))fail(400,'Acción inválida.');
   const record=await db.runTransaction(async tx=>{
    const m=(await tx.get(ref)).data();
    if(!m||m.origin!==origin)fail(404,'Cliente no encontrado.');
    if(retired(m)){if(action!=='retry-revocation')fail(409,'El registro ya fue dado de baja.');return m;}
    if(action!=='retire-member'||m.state!=='registered')fail(409,'Registro no activo.');
    if(prod&&m.clubMp?.checkoutMode==='direct'&&(m.clubMp.duplicateReview||m.clubMp.providerPlanId&&!m.clubMp.linkClosed))fail(409,'El enlace directo todavía no está cerrado o tiene adhesiones adicionales por revisar.');
    if(prod&&m.clubMp&&!['cancelled','failed'].includes(m.clubMp.status))fail(409,'Cancelá y verificá primero la renovación de Mercado Pago antes de dar de baja este cliente.');
    if(prod&&m.club?.source==='mp-live'&&clubView(m)?.status==='active')fail(409,'El cliente todavía tiene un período abonado vigente. No se puede eliminar su registro.');
    await claimDni(tx,index,origin,'',body.id,m.dni||'');
    const tombstone={origin,card:m.card,state:'retired',mode,retiredAt:Date.now(),retiredBy:uid,revocation:'pending',consent:false,birthdayReminder:false,...(mode==='reset'?{previousStamps:stamps(m),previousPurchases:count(m)}:{})};
    tx.set(ref,tombstone);return tombstone;
   });
   const revocation=record.revocation==='revoked'?'revoked':await revokeGoogle(record.card,prod);
   await ref.set({revocation},{merge:true});
   const apple=await syncApple(db,origin,body.id);
   return json(200,{ok:true,revocation,apple});
  }
  if(action==='reset-test-fidelity'){
   if(prod||origin!=='https://deploy-preview-28--dulce-app.netlify.app'||body.confirm!=='BORRAR PRUEBAS')fail(403,'Limpieza exclusiva del entorno de prueba, con confirmación.');
   const phase=body.phase;
   if(!['campaigns','members','push','jobs','campaign-history','sync'].includes(phase))fail(400,'Etapa inválida.');
   if(phase==='sync'){
    const ref=db.collection('dsLoyaltyWalletSyncTest').doc(hash(origin)),j=(await ref.get()).data();
    if(j?.leaseUntil>Date.now())fail(409,'Hay una sincronización activa. Terminá ese proceso antes de limpiar.');
    if(j)await ref.delete();return json(200,{ok:true,done:true,removed:j?1:0});
   }
   if(phase==='members'){
    const q=members.orderBy('__name__').limit(1),page=await ((typeof body.after==='string'&&/^[a-f0-9]{40,64}$/.test(body.after))?q.startAfter(body.after):q).get();
    let removed=0,pending=0;
    for(const d of page.docs){
     const m=d.data();if(m.origin!==origin)continue;
     if(m.state==='retired')continue;
     const record=await db.runTransaction(async tx=>{
      const current=(await tx.get(d.ref)).data();if(!current||current.origin!==origin||retired(current))return null;
      await claimDni(tx,index,origin,'',d.id,current.dni||'');
      const tombstone={origin,card:current.card,state:'retired',mode:'delete',retiredAt:Date.now(),retiredBy:uid,revocation:'pending',consent:false,birthdayReminder:false};
      tx.set(d.ref,tombstone);return {card:current.card,issued:current.googleIssued===true||current.googleSaved===true,appleIssued:current.appleIssued===true};
     });
     if(!record)continue;
     removed++;
     const revocation=record.issued?await revokeGoogle(record.card,false):'revoked';await d.ref.set({revocation},{merge:true});
     if(revocation!=='revoked')pending++;
     if(record.appleIssued)await syncApple(db,origin,d.id);
    }
    return json(200,{ok:true,removed,pending,done:page.size<1,next:page.docs.at(-1)?.id||null});
   }
   const col=db.collection(({campaigns:'dsLoyaltyCampaignsTest','campaign-history':'dsLoyaltyCampaignsTest',push:'dsLoyaltyPushTest',jobs:'dsLoyaltyCampaignJobsTest'})[phase]);
   const q=col.orderBy('__name__').limit(50),page=await ((typeof body.after==='string'&&/^[a-f0-9]{40,64}$/.test(body.after))?q.startAfter(body.after):q).get();
   const docs=page.docs.filter(d=>d.data().origin===origin);
   await db.runTransaction(async tx=>{for(const d of docs){if(phase==='campaigns')tx.set(d.ref,{cancelled:true,cancelledAt:Date.now(),queueKey:''},{merge:true});else tx.delete(d.ref);}});
   return json(200,{ok:true,removed:docs.length,done:page.size<50,next:page.docs.at(-1)?.id||null});
  }
  if(action==='retired-list'){
   const snap=await members.where('state','==','retired').limit(100).get();
   return json(200,{ok:true,rows:snap.docs.map(d=>({id:d.id,...d.data()})).filter(m=>m.origin===origin&&m.revocation!=='revoked').map(({id,card,mode,retiredAt})=>({id,card,mode,retiredAt})),limited:snap.size===100});
  }
  if(action==='apple-check'){
   const result=appleStatus(origin);if(result.ready)appleConfig(origin);return json(200,{ok:true,...result});
  }
  if(action==='apple-locations'){
   const raw=(await settingsRef.get()).data()||{};
   if(body.locations===undefined)return json(200,{ok:true,locations:raw.appleLocations||[]});
   if(prod||body.confirm!==true||!Array.isArray(body.locations)||body.locations.length>10||body.locations.some(p=>!p||!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude)||Math.abs(p.latitude)>90||Math.abs(p.longitude)>180))fail(400,'Revisá las coordenadas de Apple.');
   await settingsRef.set({appleLocations:body.locations.map(({latitude,longitude})=>({latitude,longitude}))},{merge:true});
   return json(200,{ok:true,locations:body.locations});
  }
  if(action==='apple-benefit'){
   if(prod||!validId(body.id)||body.confirm!==true)fail(403,'Disponible sólo en pruebas con confirmación.');
   if(!appleStatus(origin).ready)fail(503,'Apple Wallet pendiente de habilitación.');
   const title=clean(body.title,80),message=clean(body.message,300),expiresAt=body.expiresAt,kind=body.kind;
   if(!title||!message||!['promotion','birthday'].includes(kind)||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt>Date.now()+366*86400000)fail(400,'Ingresá un beneficio real y un vencimiento futuro.');
   const ref=members.doc(body.id);
   await db.runTransaction(async tx=>{const m=(await tx.get(ref)).data(),p=programSettings((await tx.get(settingsRef)).data());if(!m||m.origin!==origin||m.state!=='registered'||m.consent!==true||!m.appleIssued||!p.promotions)fail(403,'Cliente no habilitado para beneficios Apple.');tx.set(ref,{appleBenefit:{title,message,expiresAt,kind,at:Date.now()}},{merge:true});});
   return json(200,{ok:true,apple:await syncApple(db,origin,body.id)});
  }
  if(action==='program-save'){
   const p=body.program;if(!p||!validProgram(p))fail(400,'Revisá los valores del programa.');
   const config=programSettings(p);
   await settingsRef.set({...config,updatedAt:Date.now(),updatedBy:uid},{merge:true});
   return json(200,{ok:true,program:config});
  }
  if(['wallet-bulk-start','wallet-bulk-status','wallet-bulk-step'].includes(action))return json(200,{ok:true,...await walletSyncAction({db,origin,prod,uid,body})});
  if(action==='locations-get'||action==='locations-save'){
   const wallet=await googleWallet(prod);
   if(action==='locations-get')return json(200,{ok:true,...await wallet.getLocations()});
   if(body.confirm!==true||!Array.isArray(body.locations)||body.locations.length>10||body.locations.some(p=>!p||!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude)||Math.abs(p.latitude)>90||Math.abs(p.longitude)>180))fail(400,'Confirmá y revisá las coordenadas (hasta 10 ubicaciones).');
   const locations=body.locations.map(p=>({latitude:p.latitude,longitude:p.longitude}));
   const result=await wallet.setLocations(locations);
   return json(200,{ok:true,...result});
  }
  if(action==='push-history'){
   const snap=await db.collection('dsLoyaltyPush'+suffix).orderBy('at','desc').limit(100).get();
   return json(200,{ok:true,items:snap.docs.map(d=>d.data()).filter(d=>d.origin===origin).map(({card,title,message,at,status})=>({card,title,message,at,status})),limited:snap.size===100});
  }
  if(['wallet-style','wallet-style-test'].includes(action)){
   if(body.confirm!==true||(prod&&action==='wallet-style-test'))fail(403,'Confirmá la actualización de la plantilla del entorno actual.');
   const wallet=await googleWallet(prod),result=await wallet.styleClass();
   if(result.titleConfirmed)await settingsRef.set({walletDesignRevision:Date.now()},{merge:true});
   return json(200,{ok:true,...result});
  }
  if(['wallet-check','wallet-create','wallet-create-test'].includes(action)){
   if(action!=='wallet-check'&&(body.confirm!==true||(prod&&action==='wallet-create-test')))fail(403,'Confirmá la creación de la plantilla del entorno actual.');
   const wallet=await googleWallet(prod);
   const result=action==='wallet-check'?await wallet.inspectClass():await wallet.createClass();
   return json(200,{ok:true,...result});
  }
  if(action==='counter-qr'){
   const url=origin+'/mi-tarjeta.html';
   const code=QRCode.create(url,{errorCorrectionLevel:'M'}),size=code.modules.size,matrix=Array.from({length:size},(_,r)=>Array.from({length:size},(_,c)=>code.modules.get(r,c)?'1':'0').join(''));
   return json(200,{ok:true,url,production:prod,matrix,qr:await QRCode.toDataURL(url,{width:600,margin:4,errorCorrectionLevel:'M'})});
  }
  if(action==='lookup'){
   const value=clean(body.value,100),dni=dniOf(value);
   let docs=[];
   if(validDni(dni)){
    const link=(await index.doc(hash(origin+'|'+dni)).get()).data();
    if(link?.memberId){const s=await members.doc(link.memberId).get();if(s.exists&&s.data().dni===dni)docs=[s];}
   }else fail(400,'Ingresá un DNI válido de 7 u 8 dígitos.');
   const d=docs.find(d=>d.data().origin===origin&&d.data().state==='registered');
   if(!d)fail(404,'No encontramos un cliente registrado con ese DNI.');
   return json(200,{ok:true,member:view(d.id,d.data())});
  }
  if(['edit-member','purchase','reverse-purchase','history','sync-wallet'].includes(action)){
   if(!validId(body.id))fail(400,'Cliente inválido.');
   const ref=members.doc(body.id),old=(await ref.get()).data();
   if(!old||old.origin!==origin||old.state!=='registered')fail(404,'Cliente no encontrado.');
   if(action==='history'){
    const data=await movements.where('memberKey','==',hash(origin+'|'+body.id)).limit(500).get();
    return json(200,{ok:true,items:data.docs.map(d=>({id:d.id,...d.data()})).filter(v=>v.origin===origin&&v.memberId===body.id).sort((a,b)=>b.at-a.at).map(({id,reference,amount,at,reversed,reversedAt,stampsAwarded,stampsSpent,source,reward})=>({id,reference,amount,at,reversed:reversed===true,reversedAt:reversedAt||0,stampsAwarded:movementStamps({stampsAwarded}),stampsSpent:stampsSpent||0,source:source||'',reward:reward?.label||''})),limited:data.size===500});
   }
   if(action==='sync-wallet'){const s=await syncMemberWallet({db,origin,prod,ref,program});return json(200,{ok:true,wallet:s.google,apple:s.apple,detail:s.detail});}
   if(action==='edit-member'){
    const name=clean(body.name,100),phone=clean(body.phone,35),birthdate=body.birthdate,dni=dniOf(body.dni);
    if(!validContact(name,phone,birthdate)||!validDni(dni))fail(400,'Revisá nombre, celular, nacimiento y documento.');
    await db.runTransaction(async tx=>{
     const m=(await tx.get(ref)).data();if(!m||m.origin!==origin||m.state!=='registered')fail(404,'Cliente no encontrado.');
     await claimDni(tx,index,origin,dni,body.id,m.dni||'');
     tx.set(ref,{name,phone,birthdate,birthdayKey:birthdate.slice(5),dni,birthdayReminder:body.birthdayReminder===true,consent:m.consent===true&&body.consent!==false,updatedAt:Date.now(),updatedBy:uid,...(m.consent&&body.consent===false?{consentAt:Date.now()}: {})},{merge:true});
    });
   }
   if(action==='purchase'){
    const reference=clean(body.reference,80).toUpperCase(),amount=body.amount;
    if(reference.startsWith('POS-'))fail(400,'La referencia POS- está reservada para ventas de Mostrador.');
    if(!reference||!Number.isFinite(amount)||amount<=0||amount>100000000||Math.abs(amount*100-Math.round(amount*100))>0.0001)fail(400,'Ingresá un comprobante único y un importe válido.');
    const movement=movements.doc(hash(origin+'|'+reference));
    await db.runTransaction(async tx=>{
     const m=(await tx.get(ref)).data(),existing=await tx.get(movement),p=programSettings((await tx.get(settingsRef)).data());
     const added=earned(amount,p);
     if(!m||m.origin!==origin||m.state!=='registered')fail(404,'Cliente no encontrado.');
     if(existing.exists)fail(409,'Ese comprobante ya fue registrado. No se duplicaron sellos.');
     tx.set(movement,{origin,memberId:body.id,memberKey:hash(origin+'|'+body.id),reference,amount,stampsAwarded:added,at:Date.now(),uid,reversed:false});
     tx.set(ref,{stamps:stamps(m)+added,purchaseCount:count(m)+1},{merge:true});
    });
   }
   if(action==='reverse-purchase'){
    if(!validId(body.movementId))fail(400,'Movimiento inválido.');
    const movement=movements.doc(body.movementId);
    await db.runTransaction(async tx=>{
     const m=(await tx.get(ref)).data(),v=(await tx.get(movement)).data();
     if(!m||m.origin!==origin||m.state!=='registered'||!v||v.origin!==origin||v.memberId!==body.id)fail(404,'Compra no encontrada.');
     const saleRef=v.source==='pos'&&v.saleId?db.collection('ventasMostrador').doc(v.saleId):null;
     const linkedSale=saleRef?(await tx.get(saleRef)).data():null;
     if(v.source==='pos'&&v.stampsSpent>0)fail(409,'Anulá el ticket desde Cajas para devolver el premio y revertir la venta juntos.');
     const removed=movementStamps(v);
     if(v.reversed||stamps(m)<removed||count(m)<1)fail(409,'La compra ya está anulada o el saldo no permite revertirla.');
     tx.set(movement,{reversed:true,reversedAt:Date.now(),reversedBy:uid},{merge:true});
     if(linkedSale?.loyaltyOrigin===origin&&linkedSale.loyaltyMemberId===body.id)tx.set(saleRef,{loyaltyStatus:'reversed',loyaltyPendingOrigin:''},{merge:true});
     tx.set(ref,{stamps:stamps(m)-removed,purchaseCount:count(m)-1},{merge:true});
    });
   }
   const member=view(body.id,(await ref.get()).data());
   const wallet=await syncGoogle(ref,prod,program);
   return json(200,{ok:true,member,wallet,apple:await syncApple(db,origin,body.id)});
  }
  if(action==='birthdays')return json(200,{ok:true,people:await birthdays(svc,origin,prod)});
  if(action==='birthday-test'){
   if(prod)fail(403,'La prueba manual sólo está disponible en vistas previas.');
   return json(200,{ok:true,...await remindBirthdays(svc,origin,false)});
  }
  if(action==='list'){
   const query=members.orderBy('__name__').limit(101);
   const snap=await (validId(body.after)?query.startAfter(body.after):query).get();
   const rows=snap.docs.slice(0,100).map(d=>({id:d.id,...d.data()})).filter(m=>m.origin===origin&&!retired(m)).map(m=>view(m.id,m));
   return json(200,{ok:true,rows,next:snap.size>100?snap.docs[99].id:null,googleReady:ready,appleReady:appleStatus(origin).ready,production:prod,program});
  }
  if(action==='invite'){
   const token=randomBytes(32).toString('hex'),card='DS-'+randomBytes(12).toString('hex').toUpperCase();
   const url=origin+'/mi-tarjeta.html#'+token;
   await members.doc(hash(token)).set({origin,card,state:'pending',createdAt:Date.now(),expiresAt:Date.now()+86400000,createdBy:uid,consent:false});
   return json(200,{ok:true,url});
  }
  if(!['refresh-google','send-google'].includes(action)||!validId(body.id))fail(400,'Acción inválida.');
  const ref=members.doc(body.id),m=(await ref.get()).data();
  if(!m||m.origin!==origin||m.state!=='registered')fail(404,'Cliente no encontrado.');
  const wallet=await googleWallet(prod);
  const status=await wallet.status(m.card);
  await ref.set({googleIssued:status.issued,googleSaved:status.saved,googleCheckedAt:Date.now()},{merge:true});
  if(action==='refresh-google'){const loc=await wallet.getLocations();return json(200,{ok:true,...status,classLocations:loc.locations.length,reviewStatus:loc.reviewStatus});}
  if(!program.promotions)fail(403,'Los avisos comerciales están desactivados en Ajustes.');
  if(!status.saved)fail(409,'La tarjeta no figura guardada en Google Wallet.');
  const title=clean(body.title,80),message=clean(body.message,300);
  if(!title||!message||body.confirm!==true)fail(400,'Ingresá y confirmá el mensaje.');
  const requestId=typeof body.requestId==='string'&&/^[a-f0-9-]{36}$/i.test(body.requestId)?body.requestId:null;
  const audit=db.collection('dsLoyaltyPush'+suffix).doc(requestId?hash(origin+'|'+body.id+'|'+requestId):randomBytes(20).toString('hex'));
  // Reservar el cupo y registrar el intento en una sola transacción; no reintentar automáticamente.
  const sentAt=await db.runTransaction(async tx=>{
   const current=(await tx.get(ref)).data();
   const p=programSettings((await tx.get(settingsRef)).data());
   const previous=await tx.get(audit);
   if(previous.exists)fail(409,'Este intento ya fue registrado. Consultá el historial antes de repetirlo.');
   if(!p.promotions)fail(403,'Los avisos comerciales están desactivados.');
   if(current?.origin!==origin||current?.state!=='registered'||current?.consent!==true)fail(403,'El cliente no autorizó promociones.');
   const now=Date.now(),recent=(current.pushAttempts||[]).filter(t=>t>now-86400000);
   if(recent.length>=3)fail(429,'Límite de tres intentos en 24 horas.');
   tx.set(ref,{pushAttempts:[...recent,now],lastPushAt:now,lastPushStatus:'intentado'},{merge:true});
   tx.set(audit,{origin,card:m.card,title,message,uid,at:now,status:'intentado'});
   return now;
  });
  try{await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.state!=='registered'||current.consent!==true)fail(403,'Sin autorización vigente.');if(!current.latestWalletNotice||current.latestWalletNotice.at<=sentAt)tx.set(ref,{latestWalletNotice:{title,message,at:sentAt,id:audit.id}},{merge:true});});await wallet.update((await ref.get()).data(),programSettings((await settingsRef.get()).data()));await wallet.notify(m.card,title,message,'ds_'+audit.id,sentAt);}
  catch(e){await audit.set({status:'error o resultado incierto'},{merge:true});await ref.set({lastPushStatus:'error o resultado incierto'},{merge:true});throw e;}
  // No repetir addMessage si falla el destacado: la aceptación del aviso ya es independiente.
  let highlighted=false;
  try{
   await audit.set({status:'aceptado por Google'},{merge:true});
   await db.runTransaction(async tx=>{
    const current=(await tx.get(ref)).data();
    if(!current||current.origin!==origin||current.state!=='registered')return;
    const patch={};
    if(current.lastPushAt===sentAt)patch.lastPushStatus='aceptado por Google';
    if(current.state==='registered'&&current.consent===true&&(!current.latestWalletNotice||current.latestWalletNotice.at<=sentAt))patch.latestWalletNotice={title,message,at:sentAt,id:audit.id};
    if(Object.keys(patch).length)tx.set(ref,patch,{merge:true});
   });
   const current=(await ref.get()).data(),p=programSettings((await settingsRef.get()).data());
   if(current?.state==='registered'&&current.consent===true&&current.latestWalletNotice){await wallet.update(current,p);highlighted=true;}
  }catch(e){console.warn('wallet latest notice sync',e.walletHttp||e.status||'error');}
  return json(200,{ok:true,highlighted,message:'Google aceptó el mensaje. '+(highlighted?'Último aviso actualizado en la tarjeta. ':'Destacado pendiente; sincronizá la tarjeta sin reenviar. ')+'La entrega al dispositivo no está confirmada.'});
 }catch(e){console.error('fidelizacion',{status:e.status||500});return json(e.status||503,{ok:false,message:e.status?e.message:'No se pudo completar la operación. Revisá la conexión o configuración.'});}
}
