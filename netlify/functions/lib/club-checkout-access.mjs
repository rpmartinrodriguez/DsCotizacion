import {randomBytes} from 'node:crypto';
import {hash} from './push-admin.mjs';
import {mpSuffix} from './club-mp.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const mismatch=()=>fail(403,'No pudimos verificar esos datos. Revisalos o consultá en el local.');
const dniOf=v=>typeof v==='string'?v.trim().replace(/[.\s]/g,''):'';
const phoneOf=v=>typeof v==='string'?v.replace(/\D/g,''):'';
export const isCheckoutToken=t=>typeof t==='string'&&/^c\.[a-f0-9]{64}$/.test(t);
export function matchesCheckoutIdentity(member,origin,dni,phone,birthdate){
 const stored=phoneOf(member?.phone);
 return member?.origin===origin&&member.state==='registered'&&member.dni===dni&&stored.length>=7&&stored===phone&&member.birthdate===birthdate;
}
export async function identifyForCheckout({db,origin,body,ip,now=Date.now()}){
 const dni=dniOf(body.dni),phone=phoneOf(body.phone),birthdate=body.birthdate;
 if(!/^\d{7,8}$/.test(dni)||!/^\d{7,15}$/.test(phone)||typeof birthdate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(birthdate))fail(400,'Completá DNI, celular y fecha de nacimiento tal como los registraste.');
 if(!ip)fail(503,'No se pudo verificar la conexión. Consultá en el local.');
 const suffix=mpSuffix(origin),bucket=Math.floor(now/3600000),rate=db.collection('dsClubCheckoutRate'+suffix);
 const a=rate.doc(hash(origin+'|ip|'+ip+'|'+bucket)),b=rate.doc(hash(origin+'|dni|'+dni+'|'+bucket));
 await db.runTransaction(async tx=>{
  const x=(await tx.get(a)).data()||{},y=(await tx.get(b)).data()||{};
  if((x.count||0)>=30||(y.count||0)>=8)fail(429,'Demasiados intentos. Intentá más tarde o consultá en el local.');
  tx.set(a,{count:(x.count||0)+1,expiresAt:now+7200000});
  tx.set(b,{count:(y.count||0)+1,expiresAt:now+7200000});
 });
 const idx=(await db.collection('dsLoyaltyDni'+suffix).doc(hash(origin+'|'+dni)).get()).data();
 if(!/^[a-f0-9]{64}$/.test(idx?.memberId||''))mismatch();
 const ref=db.collection('dsLoyaltyMembers'+suffix).doc(idx.memberId),member=(await ref.get()).data();
 if(!matchesCheckoutIdentity(member,origin,dni,phone,birthdate))mismatch();
 const token='c.'+randomBytes(32).toString('hex');
 await db.collection('dsClubCheckoutSessions'+suffix).doc(hash(token)).set({origin,memberId:ref.id,card:member.card,identity:hash([member.dni,phoneOf(member.phone),member.birthdate].join('|')),expiresAt:now+3600000});
 return {token};
}
export async function resolveCheckout({db,origin,token,now=Date.now()}){
 if(!isCheckoutToken(token))return null;
 const suffix=mpSuffix(origin),s=(await db.collection('dsClubCheckoutSessions'+suffix).doc(hash(token)).get()).data();
 if(s?.origin!==origin||!Number.isFinite(s.expiresAt)||s.expiresAt<=now||!(/^[a-f0-9]{64}$/.test(s.memberId||'')))return null;
 const ref=db.collection('dsLoyaltyMembers'+suffix).doc(s.memberId),m=(await ref.get()).data();
 if(m?.origin!==origin||m.state!=='registered'||m.card!==s.card||hash([m.dni,phoneOf(m.phone),m.birthdate].join('|'))!==s.identity)return null;
 return ref;
}
export function checkoutBlocked(m,now=Date.now()){return Boolean(m?.club?.status==='active'&&m.club.endAt>now||m?.clubMp&&!['cancelled','failed'].includes(m.clubMp.status));}
