import {randomUUID} from 'node:crypto';
import {hash} from './push-admin.mjs';
import {googleWallet,googleClass} from './fidelizacion-google.mjs';
import {appleStatus,syncApple} from './fidelizacion-apple.mjs';
import {programSettings,programRef} from './fidelizacion-program.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const refFor=(db,origin,prod)=>db.collection('dsLoyaltyWalletSync'+(prod?'Live':'Test')).doc(hash(origin));
// Version bump when the rendering or configuration of an existing pass changes.
export function walletProgramSignature(raw){return hash(JSON.stringify({version:3,program:programSettings(raw),appleLocations:raw?.appleLocations||[],designRevision:raw?.walletDesignRevision||0}));}
export function walletSyncState(raw,job){
 const signature=walletProgramSignature(raw),active=['queued','running','paused'].includes(job?.state);
 const synced=job?.state==='completed'&&job.signature===signature&&job.lastSuccessSignature===signature&&job.pending===0;
 return {signature,needsSync:!synced,active,changedDuringRun:active&&job.signature!==signature,lastSuccessAt:job?.lastSuccessAt||null,lastSuccessGoal:job?.lastSuccessGoal??null,goal:programSettings(raw).goal,canRetry:job?.state==='completed'&&job.signature===signature&&job.pending>0&&Array.isArray(job.failedIds)&&job.failedIds.length===job.pending};
}
export function googleSyncError(e){
 if(e?.walletHttp||e?.status===503||e?.status===403||e?.status===404)return String(e.message||'Google no confirmó la actualización.').slice(0,700);
 if(e?.name==='TimeoutError'||e?.name==='AbortError')return 'Google no respondió a tiempo. Reintentá la sincronización.';
 return 'No se pudo completar la actualización. Revisá la conexión y configuración de Wallet.';
}
export async function syncMemberWallet({db,origin,prod,ref,program,wallet,googleError}){
 const m=(await ref.get()).data();
 if(!m||m.origin!==origin||m.state!=='registered')return {google:'not-issued',apple:'not-issued'};
 let google='not-issued',detail='',apple='not-issued';
 if(m.googleIssued||m.googleSaved){
  try{if(googleError)throw googleError;const w=wallet||await googleWallet(prod);await w.update(m,program);google='updated';}
  catch(e){google='pending';detail=googleSyncError(e);}
 }
 if(m.appleIssued){apple=appleStatus(origin).ready?await syncApple(db,origin,ref.id):'not-configured';}
 else if(!appleStatus(origin).ready)apple='not-configured';
 return {google,apple,detail};
}
export async function walletSyncAction({db,origin,prod,uid,body}){
 const ref=refFor(db,origin,prod);
 const cfg=programRef(db,origin,prod,hash);
 if(body.action==='wallet-bulk-status'){const job=(await ref.get()).data()||null;return {job,sync:walletSyncState((await cfg.get()).data(),job)};}
 if(body.action==='wallet-bulk-step'){
  if(body.confirm!==true)throw fail(400,'Confirmá la continuación del proceso.');
  await processWalletSync({db,origin,prod,uid,pageSize:3,onePage:true});
  const job=(await ref.get()).data()||null;return {job,sync:walletSyncState((await cfg.get()).data(),job)};
 }
 if(body.action!=='wallet-bulk-start'||body.confirm!==true)throw fail(400,'Confirmá la sincronización general.');
 if(!googleClass(prod)&&!appleStatus(origin).ready)throw fail(409,'No hay Wallet habilitada.');
 return db.runTransaction(async tx=>{
  const old=(await tx.get(ref)).data(),raw=(await tx.get(cfg)).data(),now=Date.now(),signature=walletProgramSignature(raw);
  if(old&&['queued','running','paused'].includes(old.state)&&(old.signature===signature||(old.leaseUntil||0)>now))return {job:old};
  const retry=body.retry===true;
  if(retry&&!walletSyncState(raw,old).canRetry)throw fail(409,'La configuración cambió o no hay errores identificados. Iniciá una actualización general.');
  const job={id:randomUUID(),origin,uid,state:'queued',signature,programGoal:programSettings(raw).goal,cursor:'',retryIds:retry?old.failedIds:[],retryOffset:0,failedIds:[],lastSuccessSignature:old?.lastSuccessSignature||'',lastSuccessAt:old?.lastSuccessAt||null,lastSuccessGoal:old?.lastSuccessGoal??null,scanned:0,total:0,processed:0,googleUpdated:0,appleUpdated:0,pending:0,skipped:0,errors:[],createdAt:now,updatedAt:now,leaseUntil:0,lease:''};
  tx.set(ref,job);return {job};
 });
}
export async function processWalletSync({db,origin,prod,uid,maxMs=660000,pageSize=12,onePage=false}){
 const ref=refFor(db,origin,prod),lease=randomUUID(),start=Date.now(),leaseMs=180000;
 let job=await db.runTransaction(async tx=>{
  const j=(await tx.get(ref)).data(),now=Date.now();
  if(!j||!['queued','running','paused'].includes(j.state)||(j.leaseUntil||0)>now)return null;
  const next={...j,state:'running',lease,leaseUntil:now+(onePage?60000:leaseMs),updatedAt:now,workerError:'',workerStartedAt:now};tx.set(ref,next);return next;
 });
 if(!job)return;
 const finish=async(state,error='')=>db.runTransaction(async tx=>{const j=(await tx.get(ref)).data();if(j?.id===job.id&&j.lease===lease)tx.set(ref,{state,workerError:error,lease:'',leaseUntil:0,updatedAt:Date.now()},{merge:true});});
 try{
  let wallet,googleError;
  try{if(googleClass(prod)){wallet=await googleWallet(prod);}}catch(e){googleError=e;}
  const members=db.collection('dsLoyaltyMembers'+(prod?'Live':'Test'));
  while(Date.now()-start<maxMs){
   const raw=(await programRef(db,origin,prod,hash).get()).data();
   if(job.signature!==walletProgramSignature(raw)){await finish('superseded','La configuración cambió. Iniciá una actualización general con los valores nuevos.');return;}
   const retry=Boolean(job.retryIds?.length),offset=job.retryOffset||0;
   let page;
   if(retry){const docs=(await Promise.all(job.retryIds.slice(offset,offset+pageSize).map(id=>members.doc(id).get()))).filter(d=>d.exists);page={docs,size:docs.length};}
   else{const query=members.orderBy('__name__').limit(pageSize);page=await (job.cursor?query.startAfter(job.cursor):query).get();}
   const program=programSettings(raw);
   const eligible=page.docs.filter(d=>{const m=d.data();return m.origin===origin&&m.state==='registered'&&(m.registeredAt||0)<=job.createdAt;});
   const delta={scanned:page.size,total:eligible.length,processed:0,googleUpdated:0,appleUpdated:0,pending:0,skipped:0,errors:[],failedIds:[]};
   for(let i=0;i<eligible.length;i+=3){
    await Promise.all(eligible.slice(i,i+3).map(async d=>{
     let s;try{s=await syncMemberWallet({db,origin,prod,ref:d.ref,program,wallet,googleError});}catch(e){s={google:'pending',apple:'not-issued',detail:googleSyncError(e)};}
     delta.processed++;
     if(s.google==='updated')delta.googleUpdated++;
     if(s.apple==='accepted')delta.appleUpdated++;
     const pending=s.google==='pending'||s.apple==='pending'||s.apple==='no-devices'||(d.data().appleIssued&&s.apple==='not-configured');
     if(pending){delta.pending++;delta.failedIds.push(d.id);delta.errors.push({name:String(d.data().name||'Cliente').slice(0,100),detail:s.detail||'Apple Wallet: '+s.apple});}
     else if(s.google==='not-issued'&&s.apple!=='accepted')delta.skipped++;
    }));
   }
   const done=retry?offset+pageSize>=job.retryIds.length:page.size<pageSize;
   job=await db.runTransaction(async tx=>{
    const current=(await tx.get(ref)).data(),latestRaw=(await tx.get(programRef(db,origin,prod,hash))).data();if(current?.id!==job.id||current.lease!==lease)return null;
    const changed=walletProgramSignature(latestRaw)!==job.signature;
    const next={...current,cursor:page.docs.at(-1)?.id||current.cursor,retryOffset:retry?offset+pageSize:0,failedIds:[...(current.failedIds||[]),...delta.failedIds].slice(0,5000),errors:[...current.errors,...delta.errors].slice(0,30),updatedAt:Date.now(),leaseUntil:Date.now()+leaseMs};
    for(const key of ['scanned','total','processed','googleUpdated','appleUpdated','pending','skipped'])next[key]=(current[key]||0)+delta[key];
    if(changed)Object.assign(next,{state:'superseded',workerError:'La configuración cambió durante el proceso. Actualizá nuevamente.',lease:'',leaseUntil:0});
    else if(done){Object.assign(next,{state:'completed',lease:'',leaseUntil:0});if(!next.pending)Object.assign(next,{lastSuccessSignature:job.signature,lastSuccessAt:Date.now(),lastSuccessGoal:job.programGoal});}
    else if(onePage)Object.assign(next,{state:'paused',lease:'',leaseUntil:0});
    tx.set(ref,next);return next;
   });
   if(!job||done||job.state==='superseded'||onePage)return;
  }
  await finish('paused','Se alcanzó el tiempo de ejecución. Continuá desde el último grupo guardado.');
 }catch(e){if(job)await finish('paused',googleSyncError(e)).catch(()=>{});}
}
