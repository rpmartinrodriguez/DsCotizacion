import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {stampImage,validStampCounts} from '../netlify/functions/lib/fidelizacion-stamp-image.mjs';
test('valid bounds',()=>{assert.equal(validStampCounts(6,3),true);assert.equal(validStampCounts(6,7),false);assert.equal(validStampCounts(101,1),false);assert.throws(()=>stampImage(0,0));});
test('PNG has expected dimensions and distinct progress',()=>{
 const a=stampImage(6,0),b=stampImage(6,3),c=stampImage(6,6);
 assert.equal(a.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(a.readUInt32BE(16),1032);assert.equal(a.readUInt32BE(20),812);assert.notDeepEqual(a,b);assert.notDeepEqual(b,c);
 const length=b.readUInt32BE(33);assert.equal(b.subarray(37,41).toString(),'IDAT');assert.equal(inflateSync(b.subarray(41,41+length)).length,(1032*4+1)*812);
});
