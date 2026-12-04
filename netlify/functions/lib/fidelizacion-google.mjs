import {walletClubLink} from './club-wallet-portal.mjs';
import {clubWalletInfo} from '../../../shared/club-wallet.mjs';
import {defaults,progress} from './fidelizacion-program.mjs';
import {createSign} from 'node:crypto';
import {readServiceAccount} from './push-admin.mjs';
const base='https://walletobjects.googleapis.com/walletobjects/v1';
const fail=(message,status=503)=>Object.assign(new Error(message),{status});
export const sameLocations=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every(p=>b.some(q=>Math.abs(p.latitude-q.latitude)<1e-7&&Math.abs(p.longitude-q.longitude)<1e-7));
const visibleCode=o=>Boolean(o?.accountId||o?.barcode||o?.rotatingBarcode);
export function cleanWalletObject(current,values){
 const {accountId,barcode,rotatingBarcode,hasUsers,hasLinkedDevice,classReference,version,notifyPreference,kind,...keep}=current;
 return {...keep,...values};
}
export function walletBrandTitle(before={}){
 const localized=(value,existing)=>{
  const languages=new Set(['es','es-AR','es-419','es-ES','en','en-US',...(existing?.translatedValues||[]).map(t=>t.language).filter(Boolean)]);
  languages.delete('es-AR');
  return {defaultValue:{language:'es-AR',value},translatedValues:[...languages].map(language=>({language,value}))};
 };
 return {programName:'DulceSall',issuerName:'Fidelización',localizedProgramName:localized('DulceSall',before.localizedProgramName),localizedIssuerName:localized('Fidelización',before.localizedIssuerName)};
}
export function walletTitleMatches(c){
 return c?.programName==='DulceSall'&&c?.issuerName==='Fidelización'&&[[c.localizedProgramName,'DulceSall'],[c.localizedIssuerName,'Fidelización']].every(([s,v])=>s?.defaultValue?.value===v&&(s.translatedValues||[]).every(t=>t.value===v));
}
function cardTemplate(){
 const row=path=>({oneItem:{item:{firstValue:{fields:[{fieldPath:path}]}}}});
 return {cardTemplateOverride:{cardRowTemplateInfos:[{twoItems:{startItem:{firstValue:{fields:[{fieldPath:'object.accountName'}]}},endItem:{firstValue:{fields:[{fieldPath:'object.loyaltyPoints.balance'}]}}}},row("object.textModulesData['ds_progress']"),row("object.textModulesData['ds_latest_notice']")]}};
}
const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function sign(claims,key){
 const s=encode({alg:'RS256',typ:'JWT'})+'.'+encode(claims);
 return s+'.'+createSign('RSA-SHA256').update(s).end().sign(key).toString('base64url');
}
export function googleClass(production){
 const id=process.env[production?'DS_WALLET_GOOGLE_CLASS_ID':'DS_WALLET_GOOGLE_TEST_CLASS_ID']||'';
 return /^\d+\.[A-Za-z0-9_.-]+$/.test(id)?id:null;
}
export async function googleWallet(production){
 const classId=googleClass(production);
 if(!classId)throw fail('Google Wallet pendiente de configurar.');
 if(classId===googleClass(!production))throw fail('Las clases de prueba y producción deben ser distintas.');
 const account=readServiceAccount(), now=Math.floor(Date.now()/1000);
 const assertion=sign({iss:account.clientEmail,scope:'https://www.googleapis.com/auth/wallet_object.issuer',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600},account.privateKey);
 const auth=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(7000)});
 const token=(await auth.json()).access_token;
 if(!auth.ok||!token)throw fail('Google no pudo autenticar la cuenta de servicio (HTTP '+auth.status+'). Revisá las credenciales de Firebase en Netlify.');
 async function request(path,method='GET',body,{locationDiagnostic=false}={}){
  const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(7000)});
  if(!r.ok){
   const advice=r.status===403?' Revisá que Google Wallet API esté habilitada y la cuenta de servicio tenga acceso Desarrollador en Wallet.':r.status===400?' Revisá el identificador de clase, logo y estado de revisión.':r.status===429?' Se alcanzó una cuota de Google; reintentá más tarde.':'';
   let diagnostic='';
   if(locationDiagnostic){
    try{const p=await r.json();const msg=String(p?.error?.message||'').replace(/https?:\/\/\S+/g,'[enlace]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[correo]').replace(/\b(?:Bearer\s+)?[A-Za-z0-9_-]{50,}(?:\.[A-Za-z0-9_-]+)*/g,'[dato protegido]').replace(/[\r\n]+/g,' ').slice(0,500);if(msg)diagnostic=' Detalle de Google: '+msg;}catch{}
   }
   throw Object.assign(fail('Google Wallet rechazó la operación (HTTP '+r.status+').'+(diagnostic||advice),r.status===404?404:503),{walletHttp:r.status});
  }
  return r.json();
 }
 const classPath='/loyaltyClass/'+encodeURIComponent(classId);
 const summary=c=>({classId:c.id,programName:c.programName,reviewStatus:c.reviewStatus,issuerName:c.issuerName,background:c.hexBackgroundColor||'',titleConfirmed:walletTitleMatches(c),localizedTitles:[c.localizedProgramName?.defaultValue,...(c.localizedProgramName?.translatedValues||[])].filter(Boolean).map(({language,value})=>({language,value}))});
 async function inspectClass(){try{return {exists:true,...summary(await request(classPath))};}catch(e){if(e.status===404)return {exists:false,classId};throw e;}}
 const objectId=card=>classId.split('.')[0]+'.ds_'+(production?'live_':'test_')+card;
 const values=(member,p=defaults)=>{
  const n=Number.isSafeInteger(member.stamps)?member.stamps:0,latest=member.latestWalletNotice;
  const club=clubWalletInfo(member),portal=!production?walletClubLink(member,account.privateKey,Boolean(club)):null;
  const modules=[{id:'ds_progress',header:club?'CLUB DULCE SALL · Tu progreso':'Tu progreso',body:(club?club.summary+'\n':'')+progress(n,p)}];
  if(latest?.title&&latest?.message&&Number.isFinite(latest.at)&&member.consent===true){
   const date=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(latest.at));
   modules.unshift({id:'ds_latest_notice',header:'🔔 ÚLTIMO AVISO · '+date,body:(latest.title+' — '+latest.message).slice(0,500)});
  }
  if(club){modules.push({id:'ds_club',header:'CLUB DULCE SALL',body:club.summary});if(club.benefits)modules.push({id:'ds_club_benefits',header:'Beneficios del Club',body:club.benefits});}
  const coupons=(Array.isArray(member.coupons)?member.coupons:[]).filter(c=>!c.usedAt&&c.expiresAt>Date.now()).slice(0,5);
  for(const c of coupons)modules.push({id:'coupon_'+c.id.slice(0,20),header:c.title,body:(c.message+' · Válido hasta '+new Date(c.expiresAt).toLocaleDateString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'})).slice(0,500)});
  const origin=member.origin;
  const imageOrigin=production?'https://dulce-app.netlify.app':typeof origin==='string'&&/^https:\/\/[a-z0-9-]+--dulce-app\.netlify\.app$/.test(origin)?origin:null;
  const filled=Math.max(0,Math.min(n,p.goal));
  const heroImage=imageOrigin?{sourceUri:{uri:imageOrigin+'/.netlify/functions/loyalty-stamps-image?goal='+p.goal+'&filled='+filled+'&v='+(!production&&imageOrigin==='https://deploy-preview-35--dulce-app.netlify.app'?'3':'2')},contentDescription:{defaultValue:{language:'es-AR',value:filled+' de '+p.goal+' sellos completados'}}}:null;
  return {accountName:member.name,loyaltyPoints:{label:'Sellos',balance:{string:n+' / '+p.goal}},textModulesData:modules,...(portal?{appLinkData:portal.appLinkData}:{}),...(heroImage?{heroImage}:{})};
 };
 const path=card=>'/loyaltyObject/'+encodeURIComponent(objectId(card));
 async function updateWithoutBarcode(member,program){
  const current=await request(path(member.card));
  if(current.classId!==classId)throw fail('La tarjeta pertenece a otra clase.',403);
  const fields=values(member,program);
    const opts={locationDiagnostic:true},resource=path(member.card);
  // PATCH primero: conserva los campos gestionados por Google y evita reenviar el historial.
  let result;
  try{result=await request(resource,'PATCH',{...fields,...(visibleCode(current)?{accountId:'',barcode:null,rotatingBarcode:null}:{})},opts);}
  catch(e){if(!visibleCode(current)||e.walletHttp!==400)throw e;}
  if(!result||visibleCode(result)){
   result=await request(resource,'PUT',cleanWalletObject(current,fields),opts);
  }
  if(visibleCode(result)){
   const checked=await request(resource);
   if(visibleCode(checked))throw fail('Google actualizó el pase pero conserva el código anterior. No se creó una tarjeta nueva.');
   result=checked;
  }
  if(fields.appLinkData){
   const expected=fields.appLinkData.webAppLinkInfo.appTarget.targetUri.uri;
   const uri=o=>o?.appLinkData?.webAppLinkInfo?.appTarget?.targetUri?.uri;
   if(uri(result)!==expected)result=await request(resource);
   if(uri(result)!==expected)throw fail('Google no confirmó el enlace del Club en la tarjeta. Podés reintentar.');
  }
  const matches=o=>o?.classId===classId&&o?.loyaltyPoints?.balance?.string===fields.loyaltyPoints?.balance?.string&&(!fields.heroImage||o?.heroImage?.sourceUri?.uri===fields.heroImage.sourceUri.uri);
  if(!matches(result))result=await request(resource);
  if(!matches(result))throw fail('Google no confirmó el saldo o la nueva imagen de sellos. Reintentá esta tarjeta.');
  return result;
 }
 return {
  inspectClass,
  async getLocations(){const c=await request(classPath);return {classId,reviewStatus:c.reviewStatus,locations:(c.merchantLocations||[]).map(({latitude,longitude})=>({latitude,longitude})),legacyLocations:(c.locations||[]).length};},
  async setLocations(locations){if(!production&&classId!=='3388000000023253659.dulcesall_fidelizacion_test')throw fail('Sólo se puede modificar la clase autorizada de pruebas.',403);const before=await this.getLocations();if(!sameLocations(before.locations,locations)){await request(classPath,'PATCH',{merchantLocations:locations,reviewStatus:'UNDER_REVIEW'},{locationDiagnostic:true});}const saved=await this.getLocations();if(!sameLocations(saved.locations,locations))throw fail('Google no confirmó las coordenadas solicitadas. Consultá nuevamente antes de probar.');return {...saved,verified:true};},
  async createClass(){
   const authorized=production?'3388000000023253659.dulcesall_fidelizacion':'3388000000023253659.dulcesall_fidelizacion_test';
   if(classId!==authorized)throw fail('El identificador de clase no corresponde al entorno autorizado.',403);
   const existing=await inspectClass();
   if(existing.exists)return {...existing,created:false};
   const data={id:classId,issuerName:'Dulce Sall',...walletBrandTitle(),programLogo:{sourceUri:{uri:'https://dulce-app.netlify.app/assets/logo.png'},contentDescription:{defaultValue:{language:'es-AR',value:'Logo original de Dulce Sall'}}},hexBackgroundColor:'#FF96C5',countryCode:'AR',accountNameLabel:'Cliente',classTemplateInfo:cardTemplate(),reviewStatus:'UNDER_REVIEW'};
   try{return {exists:true,created:true,...summary(await request('/loyaltyClass','POST',data,{locationDiagnostic:true}))};}
   catch(e){if(e.walletHttp===409)return {...await inspectClass(),created:false};throw e;}
  },
  async styleClass(){
   const authorized=production?'3388000000023253659.dulcesall_fidelizacion':'3388000000023253659.dulcesall_fidelizacion_test';
   if(classId!==authorized)throw fail('El identificador de clase no corresponde al entorno autorizado.',403);
   const before=await request(classPath);
   const style={...walletBrandTitle(before),hexBackgroundColor:'#FF96C5',classTemplateInfo:cardTemplate(),reviewStatus:'UNDER_REVIEW',...(Array.isArray(before.merchantLocations)?{merchantLocations:before.merchantLocations}:{})};
   const applied=await request(classPath,'PATCH',style,{locationDiagnostic:true});
   const confirmed=await request(classPath);
   const noticeVisible=confirmed.classTemplateInfo?.cardTemplateOverride?.cardRowTemplateInfos?.some(r=>r.oneItem?.item?.firstValue?.fields?.some(f=>f.fieldPath==="object.textModulesData['ds_latest_notice']"))===true;
   return {exists:true,...summary(confirmed),titleConfirmed:walletTitleMatches(confirmed),noticeVisible,locationsPreserved:sameLocations(before.merchantLocations||[],confirmed.merchantLocations||[]),locationCount:(confirmed.merchantLocations||[]).length};
  },
  async issue(member,origin,program){
   const id=objectId(member.card);
   const obj={id,classId,state:'ACTIVE',...values(member,program)};
   let existing;
   try{existing=await request(path(member.card));}catch(e){if(e.status!==404)throw e;}
   if(!existing)await request('/loyaltyObject','POST',obj);
   else if(existing.classId!==classId)throw fail('La tarjeta pertenece a otra clase.');
   else await updateWithoutBarcode(member,program);
   const jwt=sign({iss:account.clientEmail,aud:'google',typ:'savetowallet',iat:now,origins:[new URL(origin).hostname],payload:{loyaltyObjects:[{id}]}},account.privateKey);
   return 'https://pay.google.com/gp/v/save/'+jwt;
  },
  async expire(card){try{const current=await request(path(card));if(current.classId!==classId)throw fail('Clase de tarjeta incorrecta.',403);await request(path(card),'PATCH',{state:'EXPIRED',heroImage:{sourceUri:{uri:(production?'https://dulce-app.netlify.app':'https://deploy-preview-28--dulce-app.netlify.app')+'/.netlify/functions/loyalty-stamps-image?goal=1&filled=0&v=1'},contentDescription:{defaultValue:{language:'es-AR',value:'Tarjeta vencida'}}},accountName:'Tarjeta dada de baja',loyaltyPoints:{label:'Sellos',balance:{string:'0'}},textModulesData:[],messages:[]});}catch(e){if(e.status!==404)throw e;}},
  update:updateWithoutBarcode,
  status:async card=>{try{const o=await request(path(card));if(o.classId!==classId)throw fail('El pase pertenece a otra clase de Google Wallet.',403);const c=await request(classPath);return {issued:true,saved:o.hasUsers===true,visibleCode:visibleCode(o),objectLocations:(o.merchantLocations||[]).length,classId:o.classId,programName:c.programName,issuerName:c.issuerName,titleConfirmed:walletTitleMatches(c),localizedTitles:summary(c).localizedTitles,stampDesignVersion:new URL(o.heroImage?.sourceUri?.uri||'https://invalid.example').searchParams.get('v')||'anterior'};}catch(e){if(e.status===404)return {issued:false,saved:false};throw e;}},
  async notify(card,title,body,id,at){
   const date=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(at));
   const header='Dulce Sall · '+title;
   return request(path(card)+'/addMessage','POST',{message:{id,header,body:date+' · '+body,messageType:'TEXT_AND_NOTIFY'}});
  }
 };
}
