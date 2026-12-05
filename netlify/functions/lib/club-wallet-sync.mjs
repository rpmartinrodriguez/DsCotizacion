import {randomUUID} from 'node:crypto';
import {hash,productionOrigin} from './push-admin.mjs';
import {googleWallet} from './fidelizacion-google.mjs';
import {programSettings,programRef} from './fidelizacion-program.mjs';
import {clubWalletSignature} from '../../../shared/club-wallet.mjs';
export const clubWalletOrigin='https://deploy-preview-35--dulce-app.netlify.app';
export function canSyncClubWallet(m,origin){
 return m?.origin===origin&&m.state==='registered'&&Boolean(m.googleIssued||m.googleSaved);
}
export function clubWalletStatus(m,at=Date.now()){
 if(!m?.googleIssued&&!m?.googleSaved)return {status:'not-issued'};
 const s=m.clubWalletSync;
 if(!s||s.version!==3||s.signature!==clubWalletSignature(m,at))return {status:'pending',at:s?.at||null};
 return {status:s.status,at:s.at||null};
}
export async function syncClubWallet({db,ref,origin,force=false,update=async(m,p)=>{const w=await googleWallet(origin===productionOrigin);await w.update(m,p);}}){
 if(origin===productionOrigin?process.env.CLUB_MP_LIVE_CONTEXT!=='production':origin!==clubWalletOrigin||process.env.CLUB_MP_LIVE_CONTEXT==='production'||process.env.CONTEXT==='production')return {status:'disabled'};
 const now=Date.now(),lease=randomUUID();
 const claim=await db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data();
  if(!canSyncClubWallet(m,origin))return {status:'not-issued'};
  const signature=clubWalletSignature(m,now),old=m.clubWalletSync||{};
  if(old.leaseUntil>now)return {status:'pending'};
  if(!force&&old.version===3&&old.status==='updated'&&old.signature===signature)return {status:'updated',unchanged:true};
  tx.update(ref,{clubWalletSync:{version:3,signature,status:'pending',at:now,lease,leaseUntil:now+90000}});
  return {status:'claimed',signature};
 });
 if(claim.status!=='claimed')return claim;
 let status='pending';
 try{
  const m=(await ref.get()).data();
  if(canSyncClubWallet(m,origin)&&clubWalletSignature(m)===claim.signature){
   const p=programSettings((await programRef(db,origin,origin===productionOrigin,hash).get()).data());
   await update(m,p);status='updated';
  }
 }catch{console.warn('club wallet: actualización pendiente');}
 return db.runTransaction(async tx=>{
  const m=(await tx.get(ref)).data();
  if(!canSyncClubWallet(m,origin)||m.clubWalletSync?.lease!==lease)return {status:'pending'};
  if(clubWalletSignature(m)!==claim.signature)status='pending';
  tx.update(ref,{clubWalletSync:{version:3,signature:claim.signature,status,at:Date.now(),leaseUntil:0}});
  return {status};
 });
}
export async function tryClubWallet(args){
 try{return await syncClubWallet(args);}catch{console.warn('club wallet: sincronización pendiente');return {status:'pending'};}
}
