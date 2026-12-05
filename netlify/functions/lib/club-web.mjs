import {clubBenefitLabel} from '../../../shared/club-core.mjs';
import {hash} from './push-admin.mjs';
export const clubSettingsRef=(db,origin,prod)=>db.collection('dsClubSettings'+(prod?'Live':'Test')).doc(hash(origin));
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
export function publicPlans(settings,origin){
 const plans=Array.isArray(settings?.plans)?settings.plans:[];
 return plans.filter(p=>p.active===true&&key(p.id)&&typeof p.name==='string'&&Number.isSafeInteger(p.priceCents)&&p.priceCents>0).map(p=>({
  id:p.id,name:p.name,priceCents:p.priceCents,currency:'ARS',periodDays:30,
  benefits:(Array.isArray(p.benefits)?p.benefits:[]).map(b=>clubBenefitLabel(b)),
  signupUrl:origin+'/mi-tarjeta.html?plan='+encodeURIComponent(p.id)
 }));
}
export function requestView(m){
 const r=m?.clubRequest;
 return r?.status==='pending'?{planId:r.planId,planName:r.planName,priceCents:r.priceCents,requestedAt:r.requestedAt,status:'pending'}:null;
}
export function buildRequest(m,plans,body,now){
 if(!key(body.planId)||!Number.isSafeInteger(body.expectedCents)||body.confirm!==true)fail(400,'Confirmá el plan y el precio.');
 const p=plans.find(p=>p.id===body.planId);
 if(!p||p.priceCents!==body.expectedCents)fail(409,'El plan ya no está disponible o cambió su precio. Volvé a consultar los planes.');
 if(m.club?.status==='active'&&m.club.endAt>now&&m.club.planId!==p.id)fail(409,'Tenés otro plan vigente. Consultá en el local antes de cambiarlo.');
 const prev=requestView(m);
 if(prev?.planId===p.id&&prev.priceCents===p.priceCents)return prev;
 return {planId:p.id,planName:p.name,priceCents:p.priceCents,requestedAt:now,status:'pending',source:'web'};
}
export async function submitClubRequest({db,ref,origin,prod,body}){
 return db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data();
  if(!m||m.origin!==origin||m.state!=='registered')fail(403,'Necesitás tu tarjeta personal para solicitar una membresía.');
  const cfg=(await tx.get(clubSettingsRef(db,origin,prod))).data();
  const request=buildRequest(m,publicPlans(cfg,origin),body,Date.now());
  const prev=requestView(m);
  if(!prev||prev.planId!==request.planId||prev.priceCents!==request.priceCents)tx.update(ref,{clubRequest:request});
  return {clubRequest:requestView({clubRequest:request})};
 });
}

// Preview catalog: keep unpublished offers visible as unavailable, never sell them.
export function previewCatalog(settings,origin){
 const plans=Array.isArray(settings?.plans)?settings.plans:[];
 return plans.filter(p=>key(p.id)&&typeof p.name==='string'&&Number.isSafeInteger(p.priceCents)&&p.priceCents>0).map(p=>({id:p.id,name:p.name,priceCents:p.priceCents,currency:'ARS',periodDays:30,active:p.active===true,benefits:(Array.isArray(p.benefits)?p.benefits:[]).map(clubBenefitLabel)})).sort((a,b)=>a.priceCents-b.priceCents||a.name.localeCompare(b.name));
}
