import test from 'node:test';
import assert from 'node:assert/strict';
import {walletClubLink,walletPortalToken,verifyWalletPortalToken,walletPortalOrigin,isWalletPortalToken} from '../netlify/functions/lib/club-wallet-portal.mjs';
const key='test-only-secret',m={origin:walletPortalOrigin,state:'registered',card:'DS-1234567890ABCDEF12345678'};
test('Wallet links are scoped to the exact test origin and personal card',()=>{
 const t=walletPortalToken(m,key);
 assert.equal(isWalletPortalToken(t),true);
 assert.equal(verifyWalletPortalToken(t,walletPortalOrigin,key),m.card);
 assert.equal(verifyWalletPortalToken(t,'https://dulce-app.netlify.app',key),null);
 assert.equal(verifyWalletPortalToken(t,walletPortalOrigin,'wrong-key'),null);
 assert.equal(verifyWalletPortalToken(t.replace('1234567890ABCDEF12345678','FFFFFFFFFFFFFFFFFFFFFFFF'),walletPortalOrigin,key),null);
 assert.equal(walletPortalToken({...m,state:'retired'},key),null);
 assert.equal(walletPortalToken({...m,origin:'https://dulce-app.netlify.app'},key),null);
});
test('Google native link keeps the capability in a fragment and uses dynamic text',()=>{
 const guest=walletClubLink(m,key,false),member=walletClubLink(m,key,true);
 assert.equal(guest.label,'Descubrí el Club Dulce Sall');
 assert.equal(member.label,'Gestionar mi membresía');
 assert.equal(guest.uri,member.uri);
 const u=new URL(guest.uri);
 assert.equal(u.origin,walletPortalOrigin);
 assert.equal(u.searchParams.get('club'),'1');
 assert.equal(u.hash.slice(1),walletPortalToken(m,key));
 assert.equal(guest.appLinkData.webAppLinkInfo.appTarget.targetUri.uri,guest.uri);
 assert.equal(guest.appLinkData.displayText.defaultValue.value,guest.label);
 assert.equal(guest.label.length<=30&&member.label.length<=30,true);
});
