import test from 'node:test';
import assert from 'node:assert/strict';
import {passData,validAuth,authToken,appleStatus,zipFiles} from '../netlify/functions/lib/fidelizacion-apple.mjs';
import {stampImage} from '../netlify/functions/lib/fidelizacion-stamp-image.mjs';
const c={origin:'https://deploy-preview-28--dulce-app.netlify.app',passType:'pass.com.example.test',team:'ABCDEFGHIJ',secret:'12345678901234567890123456789012'},p={goal:6,reward:'30% en postres',promotions:true},m={state:'registered',name:'Ejemplo',card:'DS-123',stamps:3,consent:true};
test('scope and stable auth',()=>{assert.equal(appleStatus('https://dulce-app.netlify.app').ready,false);assert.equal(validAuth(c,'abc','ApplePass '+authToken(c,'abc')),true);assert.equal(validAuth(c,'other','ApplePass '+authToken(c,'abc')),false);});
test('pass preserves stamps QR and location; retired pass has no QR',()=>{const a=passData(c,'abc',m,p,[{latitude:-33,longitude:-58}]);assert.equal(a.storeCard.headerFields[0].value,'3 / 6');assert.equal(a.barcodes[0].message,m.card);assert.equal(a.locations.length,1);const b=passData(c,'abc',{...m,state:'retired'},p);assert.equal(b.voided,true);assert.equal(b.barcodes,undefined);});
test('benefit requires consent and expiry',()=>{const b={...m,appleBenefit:{title:'2x1',message:'Hoy',expiresAt:200,kind:'promotion'}};assert.equal(passData(c,'abc',b,p,[],100).storeCard.secondaryFields.length,2);assert.equal(passData(c,'abc',b,p,[],300).storeCard.secondaryFields.length,1);assert.equal(passData(c,'abc',{...b,consent:false},p,[],100).storeCard.secondaryFields.length,1);});
test('strip and zip',()=>{const png=stampImage(6,3,'apple');assert.equal(png.readUInt32BE(16),1125);assert.equal(png.readUInt32BE(20),432);assert.equal(zipFiles({'pass.json':Buffer.from('{}')}).readUInt32LE(0),0x04034b50);});

test('strip resolutions',()=>{for(const [layout,w,h] of [['apple1x',375,144],['apple2x',750,288],['apple',1125,432]]){const p=stampImage(6,3,layout);assert.equal(p.readUInt32BE(16),w);assert.equal(p.readUInt32BE(20),h);}});
