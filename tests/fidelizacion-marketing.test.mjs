import test from 'node:test';
import assert from 'node:assert/strict';
import {activeCoupons} from '../netlify/functions/lib/fidelizacion-marketing.mjs';
test('only unspent, unexpired personal coupons',()=>{const a={id:'a'.repeat(64),title:'2x1',message:'En porciones',expiresAt:2000},b={...a,id:'b'.repeat(64),expiresAt:999},c={...a,id:'c'.repeat(64),usedAt:900};assert.deepEqual(activeCoupons({coupons:[a,b,c]},1000),[a]);assert.deepEqual(activeCoupons(null,1000),[]);});
