import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPlans,buildRequest,requestView,submitClubRequest} from '../netlify/functions/lib/club-web.mjs';
const origin='https://dulce-app.netlify.app';
const active={id:'plus',name:'Club Plus',priceCents:2000000,active:true,benefits:[{id:'b',type:'condition',label:'Un café diario'}],updatedBy:'private',internalCost:100};
const paused={...active,id:'classic',active:false};
const settings={plans:[active,paused]};
const body={planId:'plus',expectedCents:2000000,confirm:true};
const member={origin,state:'registered'};
test('public catalog exposes only active plans and public fields',()=>{
 const p=publicPlans(settings,origin);assert.equal(p.length,1);assert.deepEqual(p[0],{id:'plus',name:'Club Plus',priceCents:2000000,currency:'ARS',periodDays:30,benefits:['Un café diario'],signupUrl:origin+'/mi-tarjeta.html?plan=plus'});assert.deepEqual(publicPlans(undefined,origin),[]);
});
test('reject paused plans, stale prices and requests without confirmation',()=>{
 const p=publicPlans(settings,origin);for(const b of [{...body,planId:'classic'},{...body,expectedCents:1},{...body,confirm:false}])assert.throws(()=>buildRequest(member,p,b,1000));
});
test('request is pending and repeated submissions preserve its original timestamp',()=>{
 const p=publicPlans(settings,origin),r=buildRequest(member,p,body,1000);assert.equal(r.status,'pending');assert.equal(r.requestedAt,1000);assert.equal(buildRequest({...member,clubRequest:r},p,body,2000).requestedAt,1000);assert.equal(requestView({clubRequest:{...r,status:'fulfilled'}}),null);
});
test('active member cannot request a different plan before expiration',()=>{
 assert.throws(()=>buildRequest({...member,club:{status:'active',planId:'classic',endAt:2000}},publicPlans(settings,origin),body,1000));
});
test('transaction writes only the pending request, not payment, membership or wallet',async()=>{
 const writes=[],ref={id:'member'},db={collection:()=>({doc:()=>({id:'settings'})}),runTransaction:fn=>fn({get:async r=>({data:()=>r===ref?member:settings}),update:(r,v)=>writes.push([r,v])})};
 const result=await submitClubRequest({db,ref,origin,prod:true,body});assert.equal(result.clubRequest.status,'pending');assert.deepEqual(Object.keys(writes[0][1]),['clubRequest']);
});
test('invalid or retired card cannot submit',async()=>{
 const ref={id:'member'},db={collection:()=>({doc:()=>({id:'settings'})}),runTransaction:fn=>fn({get:async()=>({data:()=>({...member,state:'retired'})}),update:()=>{throw Error('unexpected write')}})};
 await assert.rejects(()=>submitClubRequest({db,ref,origin,prod:true,body}),{status:403});
});
