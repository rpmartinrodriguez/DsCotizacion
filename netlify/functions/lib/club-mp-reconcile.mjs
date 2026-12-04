import {canSyncClubWallet,tryClubWallet,clubWalletStatus} from './club-wallet-sync.mjs';
import {randomUUID} from 'node:crypto';
import {hash} from './push-admin.mjs';
import {requireSeller,mpOriginAllowed,mpSuffix,mpLive,syncMemberPayments,mpActivityRef} from './club-mp.mjs';
export const testOrigin='https://deploy-preview-35--dulce-app.netlify.app';
export function eligibleMember(m,origin){
 return m?.origin===origin&&m.state==='registered'&&(['pending','authorized','paused','cancelled','creating'].includes(m.clubMp?.status)||(canSyncClubWallet(m,origin)&&clubWalletStatus(m).status==='pending'));
}
export async function runClubReconciliation({db,origin}){
 if(!mpOriginAllowed(origin))throw Object.assign(Error('Entorno de conciliación no autorizado.'),{status:403});
 await requireSeller(origin);
 const stateRef=db.collection('dsClubMpReconcile'+mpSuffix(origin)).doc(hash(origin)),lease=randomUUID(),now=Date.now();
 const claim=await db.runTransaction(async tx=>{
  const old=(await tx.get(stateRef)).data()||{};
  if(old.leaseUntil>now)return null;
  tx.set(stateRef,{lease,leaseUntil:now+120000,cursor:old.cursor||null},{merge:true});
  return {cursor:old.cursor||null};
 });
 if(!claim)return {busy:true,message:'Ya hay una conciliación en curso.'};
 let cursor=claim.cursor,scanned=0,checked=0,approved=0,errors=0,complete=false;
 try{
  let q=db.collection('dsLoyaltyMembers'+mpSuffix(origin)).where('origin','==',origin).orderBy('__name__').limit(15);
  if(cursor)q=q.startAfter(cursor);
  const page=await q.get();
  for(const d of page.docs){
   scanned++;cursor=d.id;
   if(eligibleMember(d.data(),origin)){
    try{if(['pending','authorized','paused','cancelled','creating'].includes(d.data().clubMp?.status)){const r=await syncMemberPayments({db,ref:d.ref,origin});approved+=r.approved||0;}checked++;}catch(e){errors++;console.warn('club reconciliation member error',{status:e.status||503,stage:e.stage||null});}
    const wallet=await tryClubWallet({db,ref:d.ref,origin});if(wallet.status==='pending')errors++;
    break; // bound execution to one subscriber per invocation
   }
  }
  complete=scanned===page.docs.length&&page.size<15;
  if(complete)cursor=null;
  return {checked,approved,errors,scanned,complete,message:(mpLive(origin)?'Conciliación productiva: ':'Conciliación de prueba: ')+checked+' clientes consultados, '+approved+' pagos aprobados verificados, '+errors+' errores.'+(complete?' Recorrido finalizado.':' Hay más registros; ejecutá otro lote.')};
 }finally{
  await db.runTransaction(async tx=>{
   const old=(await tx.get(stateRef)).data();
   if(old?.lease!==lease)return;
   const summary={at:Date.now(),checked,approved,errors,scanned,complete};
   tx.set(stateRef,{leaseUntil:0,cursor,lastRun:summary},{merge:true});
   tx.set(mpActivityRef(db,origin),{lastReconcile:summary},{merge:true});
  });
 }
}
