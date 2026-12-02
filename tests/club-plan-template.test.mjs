import test from 'node:test';import assert from 'node:assert/strict';import {checkedPlan} from '../netlify/functions/lib/fidelizacion-club.mjs';
const plan={id:'classic',name:'Club Classic',priceCents:1500000,active:true};
test('free text plan without products',()=>{const p=checkedPlan({...plan,benefits:['Un café diario','Fidelización','Promociones exclusivas'].map((label,i)=>({id:'item'+i,type:'condition',label}))});assert.equal(p.benefits.length,3);assert.ok(p.benefits.every(b=>!b.productId&&b.type==='condition'));});
test('plan can be saved without any items or linked product',()=>{assert.deepEqual(checkedPlan({...plan,benefits:[]}).benefits,[]);assert.equal(checkedPlan({...plan,benefits:[{id:'coffee',type:'product',label:'Café diario'}]}).benefits[0].type,'condition');});
