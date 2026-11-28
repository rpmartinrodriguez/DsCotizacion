
import test from 'node:test';import assert from 'node:assert/strict';import {defaults,earned,movementStamps,validProgram,programSettings,progress} from '../netlify/functions/lib/fidelizacion-program.mjs';
test('default preserves one stamp per purchase',()=>assert.equal(earned(100,defaults),1));
test('minimum and amount rules',()=>{const p={...defaults,minimum:500,mode:'amount',perAmount:1000};assert.equal(earned(499,p),0);assert.equal(earned(999,p),0);assert.equal(earned(2500,p),2);});
test('reversal uses stored original value including zero',()=>{assert.equal(movementStamps({}),1);assert.equal(movementStamps({stampsAwarded:0}),0);assert.equal(movementStamps({stampsAwarded:3}),3);});
test('valid config and safe defaults',()=>{assert.equal(validProgram(defaults),true);assert.equal(validProgram({...defaults,goal:0}),false);assert.equal(programSettings({goal:999}).goal,10);assert.equal(progress(3,{...defaults,reward:'un café'}),'Te faltan 7 sellos para un café');});
