import {isCheckoutToken,identifyForCheckout,resolveCheckout,checkoutBlocked} from './lib/club-checkout-access.mjs';
import {googleWallet} from './lib/fidelizacion-google.mjs';
import {isWalletPortalToken,resolveWalletPortalRef} from './lib/club-wallet-portal.mjs';
import {tryClubWallet} from './lib/club-wallet-sync.mjs';
import {randomUUID} from 'node:crypto';
import {runClubReconciliation} from './lib/club-mp-reconcile.mjs';
import {admin,authorize,hash,productionOrigin,dispatchOnce} from './lib/push-admin.mjs';
import {mpConfigFor,mpFor,requireSeller,mpOriginAllowed,mpLive,mpSuffix,recoverSubscription,syncMemberPayments,createSubscription,cancelSubscription,reconcileSubscription,subscriptionView} from './lib/club-mp.mjs';
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
export default async function(request,context){
 try{
  const origin=new URL(request.url).origin;
  if(!mpOriginAllowed(origin))return json(403,{ok:false,message:'Entorno de pagos no autorizado.'});
  const prod=mpLive(origin),config=mpConfigFor(origin);
  if(request.method!=='POST'||request.headers.get('origin')!==origin)return json(403,{ok:false,message:'Origen no autorizado.'});
  const raw=await request.text();if(raw.length>8000)return json(413,{ok:false});
  const body=JSON.parse(raw),svc=admin(),db=svc.db;
  if(body.action==='connection'){
   const {profile}=await authorize({headers:{authorization:request.headers.get('authorization')||''}},svc);
   if(profile.rol!=='master')return json(403,{ok:false});
   if(!config.ready)return json(200,{ok:true,connected:false,enabled:false,mode:prod?'live':'test',message:'Faltan credenciales, firma Webhook o ID del vendedor del entorno.'});
   await requireSeller(origin);
   await mpFor(origin,'/preapproval/search?limit=1');
   return json(200,{ok:true,connected:true,enabled:config.enabled,mode:prod?'live':'test',message:'Mercado Pago respondió correctamente. '+(config.enabled?'Nuevas contrataciones habilitadas.':'Nuevas contrataciones bloqueadas.')});
  }
  if(body.action==='admin-test-push'||body.action==='admin-reconcile'){
   const {profile,uid}=await authorize({headers:{authorization:request.headers.get('authorization')||''}},svc);
   if(profile.rol!=='master')return json(403,{ok:false});
   if(body.action==='admin-reconcile')return json(200,{ok:true,...await runClubReconciliation({db,origin})});
   if(prod)return json(403,{ok:false,message:'El aviso de prueba se limita al entorno de pruebas.'});
   const lock=db.collection('dsClubMpPushTest').doc(hash(origin+'|'+uid)),now=Date.now();
   await db.runTransaction(async tx=>{const old=(await tx.get(lock)).data();if(old?.at>now-30000)throw Object.assign(Error('Esperá 30 segundos entre pruebas push.'),{status:429});tx.set(lock,{at:now});});
   const result=await dispatchOnce(svc,origin,{id:'club-push-test-'+randomUUID(),path:'/fidelizacion.html',title:'Club Dulce Sall · Prueba de aviso',body:'Notificación de prueba. No se generó ningún pago ni membresía.'},{uid});
   return json(200,{ok:true,...result,message:result.delivered?'Aviso guardado en la campanita. FCM aceptó '+result.delivered+' envíos; falta confirmar la recepción.':'Aviso guardado en la campanita. No se encontró un dispositivo habilitado para este usuario en este entorno.'});
  }
  if(body.action==='admin-sync-member'||body.action==='admin-sync-wallet'||body.action==='admin-cancel-renewal'){
   const {profile}=await authorize({headers:{authorization:request.headers.get('authorization')||''}},svc);
   if(profile.rol!=='master'||typeof body.id!=='string'||!(/^[a-f0-9]{64}$/.test(body.id)))return json(403,{ok:false});
   const ref=db.collection('dsLoyaltyMembers'+mpSuffix(origin)).doc(body.id);
   if(body.action==='admin-cancel-renewal'){
    if(body.confirm!==true)return json(400,{ok:false,message:'Confirmá la cancelación de futuros débitos.'});
    const result=await cancelSubscription({db,ref,origin});
    const m=(await ref.get()).data();
    return json(200,{ok:true,status:result.status,subscription:subscriptionView(m),message:'Mercado Pago confirmó la cancelación de futuros débitos. Se conserva el período abonado y los ingresos registrados.'});
   }
   if(body.action==='admin-sync-wallet'){
    const m=(await ref.get()).data();if(m?.origin!==origin||m.state!=='registered')return json(404,{ok:false,message:'Cliente no encontrado.'});
    if(!mpOriginAllowed(origin))return json(403,{ok:false,message:'Entorno no autorizado.'});
    if(!m.googleIssued&&!m.googleSaved)return json(200,{ok:true,status:'not-issued'});
    const w=await googleWallet(prod);
    let style=await w.inspectClass();
    if(!style.titleConfirmed)style=await w.styleClass();
    if(!style.titleConfirmed)return json(409,{ok:false,message:'Google no confirmó todavía DulceSall como título en todos los idiomas. Consultá la plantilla antes de continuar.'});
    const result=await tryClubWallet({db,ref,origin,force:true,update:async(member,program)=>w.update(member,program)});
    return json(200,{ok:true,...result,titleConfirmed:true,programName:style.programName,classId:style.classId});
   }
   return json(200,{ok:true,...await syncMemberPayments({db,ref,origin})});
  }
  if(body.action==='identify')return json(200,{ok:true,...await identifyForCheckout({db,origin,body,ip:context?.ip})});
  const checkoutOnly=isCheckoutToken(body.token);
  if(checkoutOnly){
   if(!['status','create'].includes(body.action))return json(403,{ok:false,message:'Este acceso sólo permite contratar. Gestioná tu membresía desde Wallet o en el local.'});
   const ref=await resolveCheckout({db,origin,token:body.token});if(!ref)return json(403,{ok:false,message:'La identificación venció. Volvé a ingresar tus datos.'});
   if(body.action==='create')return json(200,{ok:true,...await createSubscription({db,ref,origin,body,checkoutOnly:true,checkoutSession:hash(body.token)})});
   let connected=false;try{await requireSeller(origin);connected=true;}catch{}
   const m=(await ref.get()).data();return json(200,{ok:true,configured:connected&&config.enabled,connected,enabled:config.enabled,checkoutBlocked:checkoutBlocked(m,Date.now(),hash(body.token))||Boolean(prod&&m.clubMp&&m.clubMp.status==='pending'&&m.clubMp.checkoutMode!=='direct'),checkoutMode:prod?'direct':'email',mode:prod?'live':'test'});
  }
  const walletPortal=isWalletPortalToken(body.token);
  if(typeof body.token!=='string'||(!walletPortal&&!(/^[a-f0-9]{64}$/.test(body.token))))return json(403,{ok:false,message:'Tarjeta inválida.'});
  const ref=walletPortal?await resolveWalletPortalRef({db,origin,token:body.token}):db.collection('dsLoyaltyMembers'+mpSuffix(origin)).doc(hash(body.token));
  if(!ref)return json(403,{ok:false,message:'Tarjeta inválida.'});
  const m=(await ref.get()).data();
  if(m?.origin!==origin||m.state!=='registered')return json(403,{ok:false,message:'Tarjeta inválida.'});
  if(body.action==='status'){
   let connected=false;try{await requireSeller(origin);connected=true;}catch{}
   const configured=connected&&config.enabled;
   return json(200,{ok:true,configured,connected,enabled:config.enabled,checkoutMode:prod?'direct':'email',mode:prod?'live':'test',subscription:subscriptionView(m)});
  }
  if(body.action==='create')return json(200,{ok:true,...await createSubscription({db,ref,origin,body})});
  if(body.action==='sync'){
   const result=await syncMemberPayments({db,ref,origin});
   return json(200,{ok:true,...result,subscription:subscriptionView((await ref.get()).data())});
  }
  if(body.action==='recover'&&body.confirm===true){const result=await recoverSubscription({db,ref,origin,confirm:true});return json(200,{ok:true,...result,subscription:subscriptionView((await ref.get()).data())});}
  if(body.action==='cancel'&&body.confirm===true)return json(200,{ok:true,...await cancelSubscription({db,ref,origin})});
  return json(400,{ok:false,message:'Acción inválida.'});
 }catch(e){return json(e.status||503,{ok:false,message:e.status?e.message:'No se pudo completar la operación.'});}
}
