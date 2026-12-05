import {createHmac,timingSafeEqual} from 'node:crypto';
import {readServiceAccount,productionOrigin} from './push-admin.mjs';
export const walletPortalOrigin='https://deploy-preview-35--dulce-app.netlify.app';
const allowedOrigin=origin=>origin===walletPortalOrigin||origin===productionOrigin;
const pattern=/^w\.(DS-[A-F0-9]{24})\.([a-f0-9]{64})$/;
export const isWalletPortalToken=v=>typeof v==='string'&&pattern.test(v);
function signature(origin,card,key){
 const scoped=createHmac('sha256',key).update('dulcesall-wallet-portal-v1').digest();
 return createHmac('sha256',scoped).update(origin+'|'+card).digest('hex');
}
export function walletPortalToken(member,key){
 if(!allowedOrigin(member?.origin)||member.state!=='registered'||!/^DS-[A-F0-9]{24}$/.test(member.card||''))return null;
 return 'w.'+member.card+'.'+signature(member.origin,member.card,key);
}
export function verifyWalletPortalToken(token,origin,key){
 if(!allowedOrigin(origin)||!isWalletPortalToken(token))return null;
 const [,card,sig]=pattern.exec(token);
 const expected=signature(origin,card,key);
 return timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(expected,'hex'))?card:null;
}
export async function resolveWalletPortalRef({db,origin,token}){
 if(!allowedOrigin(origin)||(origin===productionOrigin?process.env.CLUB_MP_LIVE_CONTEXT!=='production':process.env.CLUB_MP_LIVE_CONTEXT==='production'||process.env.CONTEXT==='production')||!isWalletPortalToken(token))return null;
 const card=verifyWalletPortalToken(token,origin,readServiceAccount().privateKey);
 if(!card)return null;
 const q=await db.collection('dsLoyaltyMembers'+(origin===productionOrigin?'Live':'Test')).where('card','==',card).limit(2).get();
 if(q.size!==1)return null;
 const d=q.docs[0],m=d.data();
 return m.origin===origin&&m.state==='registered'&&(m.googleIssued||m.googleSaved)?d.ref:null;
}
export function walletClubLink(member,key,active){
 const token=walletPortalToken(member,key);if(!token)return null;
 const uri=member.origin+'/mi-tarjeta.html?club=1#'+token;
 const label=active?'Gestionar mi membresía':'Descubrí el Club Dulce Sall';
 return {uri,label,appLinkData:{webAppLinkInfo:{appTarget:{targetUri:{uri,description:label}}},displayText:{defaultValue:{language:'es-AR',value:label}}}};
}
