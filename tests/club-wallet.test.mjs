import test from 'node:test';
import assert from 'node:assert/strict';
import {clubWalletInfo,clubWalletSignature} from '../shared/club-wallet.mjs';
import {syncClubWallet,clubWalletStatus,clubWalletOrigin} from '../netlify/functions/lib/club-wallet-sync.mjs';
const member=(at=Date.now())=>({origin:clubWalletOrigin,state:'registered',name:'Prueba',card:'DS-TEST',googleIssued:true,stamps:4,club:{status:'active',source:'mp-test',planId:'classic',planName:'Club Classic',startAt:at-60000,endAt:at+86400000,benefits:[{id:'coffee',type:'condition',label:'Café diario'}]},clubMp:{planId:'classic',status:'authorized'}});
test('Wallet shows paid plan and benefits, not merely authorized debit',()=>{
 const m=member(),now=Date.now();
 assert.equal(clubWalletInfo(m,now).summary.includes('Membresía activa'),true);
 assert.equal(clubWalletInfo(m,now).benefits,'Café diario');
 assert.equal(clubWalletInfo({...m,club:null},now),null);
 assert.equal(clubWalletInfo(m,m.club.endAt),null);
 assert.equal(clubWalletInfo({...m,club:{...m.club,status:'cancelled'}},now),null);
 assert.equal(clubWalletInfo({...m,clubMp:{...m.clubMp,status:'cancelled'}},now).summary.includes('Renovación cancelada'),true);
 assert.equal(clubWalletSignature({...m,stamps:9},now),clubWalletSignature(m,now));
 assert.notEqual(clubWalletSignature({...m,club:{...m.club,endAt:m.club.endAt+86400000}},now),clubWalletSignature(m,now));
});
function memoryDB(initial){
 let value=structuredClone(initial);
 const ref={id:'member',get:async()=>({data:()=>structuredClone(value)})};
 const db={collection:()=>({doc:()=>({get:async()=>({data:()=>({goal:10})})})}),runTransaction:async fn=>fn({get:r=>r.get(),update:(r,patch)=>{value={...value,...structuredClone(patch)};}})};
 return {db,ref,read:()=>value,mutate:patch=>{value={...value,...patch};}};
}
test('sync updates the same pass once, preserves stamps, and retries expiration and failures',async()=>{
 const store=memoryDB(member()),{db,ref}=store;let calls=0;
 const run=update=>syncClubWallet({db,ref,origin:clubWalletOrigin,update});
 const update=async(m,p)=>{calls++;assert.equal(m.card,'DS-TEST');assert.equal(m.stamps,4);assert.equal(p.goal,10);};
 assert.equal((await run(update)).status,'updated');
 assert.equal((await run(update)).unchanged,true);
 assert.equal(calls,1);
 assert.equal(store.read().stamps,4);
 assert.equal(clubWalletStatus(store.read()).status,'updated');
 store.mutate({club:{...store.read().club,endAt:Date.now()-1}});
 assert.equal(clubWalletStatus(store.read()).status,'pending');
 assert.equal((await run(async()=>{throw Error('test failure');})).status,'pending');
 assert.equal((await run(update)).status,'updated');
 assert.equal(calls,2);
 assert.equal(store.read().clubWalletSync.signature,'null');
 assert.equal((await syncClubWallet({db,ref,origin:'https://dulce-app.netlify.app',update})).status,'disabled');
 assert.equal(calls,2);
 store.mutate({googleIssued:false,googleSaved:false});
 assert.equal((await run(update)).status,'not-issued');
});
