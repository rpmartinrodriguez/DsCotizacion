import {clubView,clubBenefitLabel} from './club-core.mjs';
export function clubWalletInfo(member,at=Date.now()){
 const view=clubView(member,at);
 if(view?.status!=='active')return null;
 const end=new Date(view.endAt).toLocaleDateString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
 const cancelled=['mp-test','mp-live'].includes(member.club?.source)&&member.clubMp?.planId===member.club.planId&&member.clubMp?.status==='cancelled';
 const summary=view.name+' · '+(cancelled?'Renovación cancelada · ':'Membresía activa · ')+'Vigente hasta '+end;
 return {summary,benefits:view.benefits.map(clubBenefitLabel).join('\n').slice(0,500)};
}
export function clubWalletSignature(member,at=Date.now()){
 return JSON.stringify(clubWalletInfo(member,at));
}
