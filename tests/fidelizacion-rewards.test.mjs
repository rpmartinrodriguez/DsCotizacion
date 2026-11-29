import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleReward,rewardDiscountCents,balanceAfterReversal} from '../shared/loyalty-reward.mjs';
import {programSettings,validProgram,earned} from '../netlify/functions/lib/fidelizacion-program.mjs';
const p=programSettings({goal:6,reward:'30% en postres',rewardPercent:30,rewardCategories:'Postres, Tortas'});
test('discount is for one eligible unit, not whole cake',()=>{assert.equal(eligibleReward({categoria:'POSTRES'},'unidad',p),true);assert.equal(eligibleReward({categoria:'Bebidas'},'unidad',p),false);assert.equal(eligibleReward({categoria:'Postres'},'entera',p),false);assert.equal(rewardDiscountCents(6500,30),195000);assert.equal(rewardDiscountCents(6500,100),0);});
test('old configs keep redemption disabled',()=>{assert.equal(programSettings({}).rewardPercent,0);assert.equal(validProgram({...p,rewardCategories:''}),false);assert.equal(validProgram(p),true);});
test('excess and redemption reversal',()=>{const remaining=8-p.goal+earned(4550,p);assert.equal(remaining,3);assert.equal(balanceAfterReversal(remaining,1,6),8);assert.throws(()=>balanceAfterReversal(0,1,0));});
