import {randomBytes} from 'node:crypto';
import {hash} from './push-admin.mjs';
import {mpSuffix} from './club-mp.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const dniOf=v=>typeof v==='string'?v.trim().replace(/[.\s]/g,''):'';
export const isCheckoutToken=t=>typeof t==='string'&&/^c\.[a-f0-9]{64}$/.test(t);
export function matchesCheckoutIdentity(member,origin,dni){
 return member?.origin===origin&&member.state==='registered'&&member.dni===dni;
}
export function checkoutDisplayName(name){
 const words=String(name||'').trim().split(/\s+/).filter(Boolean);
 return words.length>1?words[0]+' '+words.at(-1).slice(0,1)+'.':words[0]||'Cliente registrado';
}
export async function identifyForCheckout({db,origin,body,ip,now=Date.now()}){
 const dni=dniOf(body.dni);
 if(!/^\d{7,8}$/.test(dni))fail(400,'Ingresá un DNI de 7 u 8 dígitos.');
 if(!ip)fail(503,'No se pudo verificar la conexión. Consultá en el local.');
 const suffix=mpSuffix(origin),bucket=Math.floor(now/3600000),rate=db.collection('dsClubCheckoutRate'+suffix);
 const a=rate.doc(hash(origin+'|ip|'+ip+'|'+bucket)),b=rate.doc(hash(origin+'|dni|'+dni+'|'+bucket));
 await db.runTransaction(async tx=>{
  const x=(await tx.get(a)).data()||{},y=(await tx.get(b)).data()||{};
  if((x.count||0)>=20||(y.count||0)>=8)fail(429,'Demasiados intentos. Intentá más tarde o consultá en el local.');
  tx.set(a,{count:(x.count||0)+1,expiresAt:now+7200000});
  tx.set(b,{count:(y.count||0)+1,expiresAt:now+7200000});
 });
 const idx=(await db.collection('dsLoyaltyDni'+suffix).doc(hash(origin+'|'+dni)).get()).data();
 if(!idx?.memberId)return {found:false};
 if(!/^[a-f0-9]{64}$/.test(idx.memberId))fail(409,'No pudimos verificar el registro. Consultá en el local.');
 const ref=db.collection('dsLoyaltyMembers'+suffix).doc(idx.memberId),member=(await ref.get()).data();
 if(!matchesCheckoutIdentity(member,origin,dni))fail(409,'No pudimos verificar el registro. Consultá en el local.');
 const token='c.'+randomBytes(32).toString('hex');
 await db.collection('dsClubCheckoutSessions'+suffix).doc(hash(token)).set({version:2,origin,memberId:ref.id,card:member.card,identity:hash(dni),expiresAt:now+3600000});
 return {found:true,displayName:checkoutDisplayName(member.name),token};
}
export async function resolveCheckout({db,origin,token,now=Date.now()}){
 if(!isCheckoutToken(token))return null;
 const suffix=mpSuffix(origin),s=(await db.collection('dsClubCheckoutSessions'+suffix).doc(hash(token)).get()).data();
 if(s?.version!==2||s.origin!==origin||!Number.isFinite(s.expiresAt)||s.expiresAt<=now||!(/^[a-f0-9]{64}$/.test(s.memberId||'')))return null;
 const ref=db.collection('dsLoyaltyMembers'+suffix).doc(s.memberId),m=(await ref.get()).data();
 if(m?.origin!==origin||m.state!=='registered'||m.card!==s.card||hash(m.dni)!==s.identity)return null;
 const idx=(await db.collection('dsLoyaltyDni'+suffix).doc(hash(origin+'|'+m.dni)).get()).data();
 return idx?.memberId===ref.id?ref:null;
}
export function checkoutBlocked(m,now=Date.now(),session=''){
 const sub=m?.clubMp,ownPending=Boolean(session&&sub?.checkoutSession===session&&sub.status==='pending'&&sub.checkoutUrl&&(sub.checkoutMode!=='direct'||!sub.id&&!sub.linkClosed));
 return Boolean(sub?.checkoutMode==='direct'&&(sub.duplicateReview||sub.providerPlanId&&['cancelled','failed'].includes(sub.status)&&!sub.linkClosed)||m?.club?.status==='active'&&m.club.endAt>now||sub&&!['cancelled','failed'].includes(sub.status)&&!ownPending);
}
