import {eligibleMember} from '../netlify/functions/lib/club-mp-reconcile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mpConfig,isTestSeller,invoiceIdsForSubscription,invoiceIdsForPayment,storedInvoiceIds,paymentNotice,scanPage,verifySignature,checkoutBody,paidPeriod,validateInvoice,subscriptionView} from '../netlify/functions/lib/club-mp.mjs';
test('test mode accepts both credential formats but requires test seller for APP_USR',()=>{
 const c=mpConfig({CLUB_MP_TEST_ACCESS_TOKEN:'APP_USR-x',CLUB_MP_TEST_WEBHOOK_SECRET:'s'});assert.equal(c.ready,true);assert.equal(c.requiresTestSeller,true);
 assert.equal(isTestSeller({id:123,tags:['test_user']}),true);assert.equal(isTestSeller({id:123,tags:['normal']}),false);assert.equal(isTestSeller({id:123}),false);assert.equal(isTestSeller(null),false);
 assert.equal(mpConfig({CLUB_MP_TEST_ACCESS_TOKEN:'APP_USR-x'}).ready,false);
 assert.equal(mpConfig({CLUB_MP_TEST_ACCESS_TOKEN:'TEST-x'}).ready,false);
 assert.equal(mpConfig({CLUB_MP_TEST_ACCESS_TOKEN:'TEST-x',CLUB_MP_TEST_WEBHOOK_SECRET:'s'}).ready,true);
});
test('checkout uses server plan price and monthly recurrence',()=>{
 const b=checkoutBody({plan:{name:'Plus',priceCents:2000000},email:'test@example.org',reference:'dsclub-1',origin:'https://preview.example.org'});
 assert.equal(b.auto_recurring.transaction_amount,20000);assert.equal(b.auto_recurring.frequency_type,'months');assert.equal(b.auto_recurring.frequency,1);assert.equal(b.status,'pending');assert.equal(b.external_reference,'dsclub-1');assert.equal(b.back_url,'https://preview.example.org/mi-tarjeta.html?mpReturn=1');
});
test('signature verifies the resource id and rejects altered data',()=>{
 const secret='test-secret',id='abc123',requestId='req',ts='1700000000';
 const v1=createHmac('sha256',secret).update('id:'+id+';request-id:'+requestId+';ts:'+ts+';').digest('hex');
 const args={id,requestId,secret,signature:'ts='+ts+',v1='+v1};
 assert.equal(verifySignature(args),true);assert.equal(verifySignature({...args,id:'abc124'}),false);assert.equal(verifySignature({...args,secret:'wrong'}),false);
});
test('calendar month handles the end of February',()=>{
 const p=paidPeriod('2026-01-31T15:00:00Z');assert.equal(new Date(p.endAt).toISOString(),'2026-02-28T15:00:00.000Z');
});
test('only accredited matching ARS payment qualifies',()=>{
 const a={id:'sub',priceCents:2000000},i={preapproval_id:'sub',currency_id:'ARS',transaction_amount:20000,payment:{id:123}},p={id:123,currency_id:'ARS',transaction_amount:20000,status:'approved',status_detail:'accredited'};
 assert.equal(validateInvoice(i,p,a),true);assert.equal(validateInvoice(i,{...p,status:'pending'},a),false);assert.equal(validateInvoice(i,{...p,transaction_amount_refunded:20000},a),false);assert.throws(()=>validateInvoice(i,{...p,transaction_amount:100},a));assert.throws(()=>validateInvoice(i,{...p,id:124},a));
});
test('public view does not expose checkout URLs or external references',()=>{
 const v=subscriptionView({clubMp:{planId:'plus',planName:'Plus',priceCents:2000000,status:'pending',checkoutUrl:'https://example.org',reference:'private'}});
 assert.equal(v.hasCheckout,true);assert.equal('checkoutUrl' in v,false);assert.equal('reference' in v,false);
});

test('recovery only matches exact reference and requires complete valid pagination',()=>{
 const rows=[{id:'one',external_reference:'other'},{id:'two',external_reference:'wanted'}];
 const r=scanPage({results:rows,paging:{total:3,offset:0}},'wanted',0,2);
 assert.equal(r.match.id,'two');assert.equal(r.done,false);assert.equal(r.next,2);
 assert.equal(scanPage({results:[],paging:{total:0,offset:0}},'wanted',0,50).done,true);
 assert.throws(()=>scanPage({results:[],paging:{total:10,offset:0}},'wanted',0,50));
 assert.throws(()=>scanPage({results:rows,paging:{total:3,offset:2}},'wanted',0,2));
 assert.throws(()=>scanPage({results:[rows[1],rows[1]],paging:{total:2,offset:0}},'wanted',0,2));
});

test('invoice search only returns unique IDs of the exact subscription',()=>{
 const data={results:[{id:123,preapproval_id:'sub1'},{id:456,preapproval_id:'sub2'},{id:123,preapproval_id:'sub1'}]};
 assert.equal(JSON.stringify(invoiceIdsForSubscription(data,'sub1')),JSON.stringify(['123']));
 assert.equal(invoiceIdsForSubscription({results:[]},'sub1').length,0);
 assert.throws(()=>invoiceIdsForSubscription({},'sub1'));
 assert.throws(()=>invoiceIdsForSubscription({results:[{id:'bad',preapproval_id:'sub1'}]},'sub1'));
});

test('payment webhook only selects invoice tied to exact payment',()=>{
 const rows=[{id:111,preapproval_id:'sub1',payment:{id:42}},{id:222,preapproval_id:'sub2',payment:{id:43}},{id:111,preapproval_id:'sub1',payment:{id:42}}];
 assert.equal(JSON.stringify(invoiceIdsForPayment({results:rows},'42')),JSON.stringify(['111']));
 assert.equal(invoiceIdsForPayment({results:rows},'99').length,0);
 assert.throws(()=>invoiceIdsForPayment({results:[...rows,{id:333,preapproval_id:'sub3',payment:{id:42}}]},'42'));
 assert.throws(()=>invoiceIdsForPayment({results:[{id:111,payment:{id:42}}]},'42'));
 assert.throws(()=>invoiceIdsForPayment({},'42'));
});

test('stored invoice lookup is isolated by origin, payment and simulated mode',()=>{
 const row={origin:'preview',paymentId:'42',invoiceId:'111',subscriptionId:'sub1',simulated:true};
 const rows=[row,{...row,origin:'other',invoiceId:'222'},{...row,paymentId:'43',invoiceId:'333'},{...row,simulated:false,invoiceId:'444'},row];
 assert.equal(JSON.stringify(storedInvoiceIds(rows,'preview','42')),JSON.stringify(['111']));
 assert.equal(storedInvoiceIds(rows,'preview','99').length,0);
 assert.throws(()=>storedInvoiceIds([row,{...row,invoiceId:'222'}],'preview','42'));
 assert.throws(()=>storedInvoiceIds([{...row,subscriptionId:null}],'preview','42'));
});

test('new payment notification only for approved and uncounted payment',()=>{
 const p={approved:true,counted:false,paymentId:'42',amountCents:1500000,planName:'Classic',memberName:'Prueba',at:1};
 assert.equal(paymentNotice(p).amountCents,1500000);
 assert.equal(paymentNotice({...p,counted:true}),null);
 assert.equal(paymentNotice({...p,approved:false}),null);
});

test('backup only selects registered members of the exact preview and known subscription states',()=>{
 const m={origin:'test',state:'registered',clubMp:{status:'authorized'}};
 assert.equal(eligibleMember(m,'test'),true);
 assert.equal(eligibleMember({...m,clubMp:{status:'pending'}},'test'),true);
 assert.equal(eligibleMember({...m,clubMp:{status:'failed'}},'test'),false);
 assert.equal(eligibleMember({...m,state:'retired'},'test'),false);
 assert.equal(eligibleMember(m,'other'),false);
});
