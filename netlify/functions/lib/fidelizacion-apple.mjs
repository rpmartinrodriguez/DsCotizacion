import {clubView,clubBenefitLabel} from '../../../shared/club-core.mjs';
import {createHash,createHmac,timingSafeEqual,X509Certificate,createPrivateKey} from 'node:crypto';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {connect} from 'node:http2';
import {stampImage} from './fidelizacion-stamp-image.mjs';
import {programRef,programSettings,progress} from './fidelizacion-program.mjs';
import {hash} from './push-admin.mjs';
const exec=promisify(execFile),preview='https://deploy-preview-28--dulce-app.netlify.app';
const keys=['PASS_TYPE_ID','TEAM_ID','CERT_B64','KEY_B64','WWDR_B64','AUTH_SECRET','ICON_B64','LOGO_B64'];
const env=k=>process.env['DS_APPLE_TEST_'+k]||'';
const fail=(status,message)=>Object.assign(new Error(message),{status});
export const appleAllowed=origin=>origin===preview;
export function appleStatus(origin){
 const missing=keys.filter(k=>!env(k));
 return {ready:appleAllowed(origin)&&env('ENABLED')==='1'&&missing.length===0,missing:appleAllowed(origin)?missing:[],enabled:appleAllowed(origin)&&env('ENABLED')==='1',testOnly:true};
}
function png(k){const a=Buffer.from(env(k),'base64');if(a.length<33||a.length>500000||a.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw fail(503,'Imagen Apple Wallet inválida: '+k);return a;}
export function appleConfig(origin){
 if(!appleStatus(origin).ready)throw fail(503,'Apple Wallet todavía no está habilitada.');
 const passType=env('PASS_TYPE_ID'),team=env('TEAM_ID'),secret=env('AUTH_SECRET');
 if(!/^pass\.[A-Za-z0-9.-]+$/.test(passType)||!/^[A-Z0-9]{10}$/.test(team)||secret.length<32)throw fail(503,'Revisá identificador, equipo y secreto de Apple.');
 const cert=Buffer.from(env('CERT_B64'),'base64'),key=Buffer.from(env('KEY_B64'),'base64'),wwdr=Buffer.from(env('WWDR_B64'),'base64');
 try{const c=new X509Certificate(cert);if(!c.checkPrivateKey(createPrivateKey(key))||Date.parse(c.validTo)<=Date.now()||Date.parse(c.validFrom)>Date.now())throw Error();new X509Certificate(wwdr);}catch{throw fail(503,'Certificados Apple inválidos, vencidos o incompatibles.');}
 return {origin,passType,team,secret,cert,key,wwdr,icon:png('ICON_B64'),logo:png('LOGO_B64'),icon2:env('ICON_2X_B64')?png('ICON_2X_B64'):null,logo2:env('LOGO_2X_B64')?png('LOGO_2X_B64'):null};
}
export const serialFor=(origin,id)=>hash(origin+'|apple|'+id);
export const passRef=(db,origin,serial)=>db.collection('dsApplePassTest').doc(hash(origin+'|'+serial));
export const registrationRef=(db,origin,device,serial)=>db.collection('dsAppleDeviceTest').doc(hash(origin+'|'+device+'|'+serial));
export const deviceKey=(origin,device)=>hash(origin+'|'+device);
export const authToken=(c,serial)=>createHmac('sha256',c.secret).update(c.origin+'|'+c.passType+'|'+serial).digest('hex');
export function validAuth(c,serial,header){const actual=Buffer.from(header||''),expected=Buffer.from('ApplePass '+authToken(c,serial));return actual.length===expected.length&&timingSafeEqual(actual,expected);}
export const validSerial=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export async function readPass(db,c,serial){
 const ref=passRef(db,c.origin,serial),record=(await ref.get()).data();
 if(!record||record.origin!==c.origin||record.passType!==c.passType||!validSerial(record.memberId))throw fail(404,'Pase no encontrado.');
 const member=(await db.collection('dsLoyaltyMembersTest').doc(record.memberId).get()).data();
 if(!member||member.origin!==c.origin)throw fail(404,'Pase no encontrado.');
 return {ref,record,member};
}
export async function readProgram(db,origin){const raw=(await programRef(db,origin,false,hash).get()).data();return {program:programSettings(raw),locations:Array.isArray(raw?.appleLocations)?raw.appleLocations.filter(l=>l&&Number.isFinite(l.latitude)&&Number.isFinite(l.longitude)&&Math.abs(l.latitude)<=90&&Math.abs(l.longitude)<=180):[]};}
const fmtDate=n=>new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',dateStyle:'short',timeStyle:'short'}).format(new Date(n));
export function passData(c,serial,m,p,locations=[],now=Date.now()){
 const active=m.state==='registered',n=active&&Number.isSafeInteger(m.stamps)?Math.max(0,m.stamps):0;
 const benefit=active&&m.consent===true&&p.promotions&&m.appleBenefit?.expiresAt>now?m.appleBenefit:null;
 const latest=active&&m.consent===true&&p.promotions&&m.latestWalletNotice?.title?m.latestWalletNotice:null;
 const fields={headerFields:[{key:'stamps',label:'SELLOS',value:n+' / '+p.goal}],secondaryFields:[{key:'member',label:'CLIENTE',value:active?m.name:'Tarjeta dada de baja'}],auxiliaryFields:[{key:'progress',label:'TU PROGRESO',value:active?progress(n,p):'No válida'}],backFields:[{key:'reward',label:'Premio',value:p.reward||'Consultá en el local'},{key:'support',label:'Dulce Sall',value:'Consultas y baja de promociones en el local o desde tu tarjeta web privada.'}]};
 if(benefit){fields.secondaryFields.push({key:'benefit',label:benefit.kind==='birthday'?'CUMPLEAÑOS':'BENEFICIO ACTIVO',value:benefit.title});fields.backFields.unshift({key:'benefit-details',label:'Beneficio y condiciones',value:benefit.message+'\nVálido hasta '+fmtDate(benefit.expiresAt)});}
 if(active){for(const c of (Array.isArray(m.coupons)?m.coupons:[]).filter(c=>!c.usedAt&&c.expiresAt>now).slice(0,5))fields.backFields.push({key:'coupon-'+c.id,label:c.title,value:c.message+' · Válido hasta '+fmtDate(c.expiresAt)});}
 const club=clubView(m,now);if(club)fields.backFields.push({key:'club',label:'Club Dulce Sall',value:club.name+' · '+(club.status==='active'?'Vigente hasta '+fmtDate(club.endAt):'Membresía no vigente')});if(club?.status==='active'&&club.benefits.length)fields.backFields.push({key:'club-benefits',label:'Beneficios del Club',value:club.benefits.map(clubBenefitLabel).join('\n')});
 if(latest)fields.backFields.push({key:'latest',label:'Último aviso',value:latest.title+'\n'+latest.message+'\n'+fmtDate(latest.at)});
 return {formatVersion:1,passTypeIdentifier:c.passType,teamIdentifier:c.team,serialNumber:serial,organizationName:'Dulce Sall',description:'Tarjeta de fidelización Dulce Sall',logoText:'Dulce Sall',backgroundColor:'rgb(255,150,197)',foregroundColor:'rgb(84,36,59)',labelColor:'rgb(120,50,79)',suppressStripShine:true,webServiceURL:c.origin+'/apple-wallet',authenticationToken:authToken(c,serial),storeCard:fields,...(active?{locations:locations.slice(0,10).map(l=>({latitude:l.latitude,longitude:l.longitude,relevantText:'Tu tarjeta Dulce Sall está disponible'}))}:{voided:true,locations:[]})};
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(buf){let c=0xffffffff;for(const x of buf)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function zipFiles(files){
 const local=[],central=[];let offset=0;
 for(const [name,data] of Object.entries(files)){const filename=Buffer.from(name),crc=crc32(data),l=Buffer.alloc(30),c=Buffer.alloc(46);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(filename.length,26);
  c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(filename.length,28);c.writeUInt32LE(offset,42);
  local.push(l,filename,data);central.push(c,filename);offset+=l.length+filename.length+data.length;
 }
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(files).length,8);end.writeUInt16LE(Object.keys(files).length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...local,directory,end]);
}
export async function signedPass(c,serial,m,p,locations){
 const data=passData(c,serial,m,p,locations),n=m.state==='registered'?Math.max(0,Math.min(p.goal,m.stamps||0)):0;
 const files={'pass.json':Buffer.from(JSON.stringify(data)),'icon.png':c.icon,'logo.png':c.logo,'strip.png':stampImage(p.goal,n,'apple1x'),'strip@2x.png':stampImage(p.goal,n,'apple2x'),'strip@3x.png':stampImage(p.goal,n,'apple')};
 if(c.icon2)files['icon@2x.png']=c.icon2;if(c.logo2)files['logo@2x.png']=c.logo2;
 files['manifest.json']=Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,createHash('sha1').update(v).digest('hex')]))));
 const dir=await mkdtemp(join(tmpdir(),'ds-pass-'));
 try{await Promise.all([['cert.pem',c.cert],['key.pem',c.key],['wwdr.pem',c.wwdr],['manifest.json',files['manifest.json']]].map(([k,v])=>writeFile(join(dir,k),v,{mode:0o600})));
  await exec('openssl',['smime','-sign','-binary','-in','manifest.json','-signer','cert.pem','-inkey','key.pem','-certfile','wwdr.pem','-outform','DER','-out','signature'],{cwd:dir,timeout:5000});
  files.signature=await readFile(join(dir,'signature'));return zipFiles(files);
 }catch{throw fail(503,'No se pudo firmar el pase Apple. Revisá certificados y OpenSSL.');}finally{await rm(dir,{recursive:true,force:true});}
}
export function passResponse(buf){return new Response(buf,{headers:{'Content-Type':'application/vnd.apple.pkpass','Content-Disposition':'attachment; filename="Dulce-Sall.pkpass"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
export async function ensureMapping(db,c,id){const serial=serialFor(c.origin,id),ref=passRef(db,c.origin,serial);await db.runTransaction(async tx=>{const old=(await tx.get(ref)).data();if(old&&old.passType!==c.passType)throw fail(409,'El identificador del pase cambió.');if(!old)tx.set(ref,{origin:c.origin,passType:c.passType,memberId:id,serial,revision:Date.now()});});return serial;}
async function apns(c,tokens){
 if(!tokens.length)return [];
 return new Promise(resolve=>{
  const client=connect('https://api.push.apple.com',{cert:c.cert,key:c.key,ALPNProtocols:['h2']});let done=false;const results=[];
  const finish=()=>{if(done)return;done=true;clearTimeout(timer);client.destroy();resolve(results);};
  const timer=setTimeout(finish,4500);client.on('error',finish);
  client.once('connect',()=>{for(const token of tokens){const req=client.request({':method':'POST',':path':'/3/device/'+token,'apns-topic':c.passType});let status=0;req.on('response',h=>{status=Number(h[':status']);});req.on('data',()=>{});let finished=false;const end=()=>{if(finished)return;finished=true;results.push({token,status});if(results.length===tokens.length)finish();};req.on('end',end);req.on('error',end);req.end('{}');}});
 });
}
export async function syncApple(db,origin,id){
 if(!appleStatus(origin).ready)return 'not-configured';
 try{const c=appleConfig(origin),serial=serialFor(origin,id),ref=passRef(db,origin,serial);
  const exists=await db.runTransaction(async tx=>{const old=(await tx.get(ref)).data();if(!old||old.passType!==c.passType)return false;tx.set(ref,{revision:Math.max(Date.now(),old.revision+1)},{merge:true});return true;});
  if(!exists)return 'not-issued';
  const snap=await db.collection('dsAppleDeviceTest').where('passKey','==',hash(origin+'|'+serial)).limit(25).get();
  const regs=snap.docs.filter(d=>d.data().origin===origin&&d.data().active===true&&d.data().passType===c.passType),tokens=[...new Set(regs.map(d=>d.data().pushToken).filter(t=>/^[a-f0-9]{32,256}$/i.test(t)))];
  const results=await apns(c,tokens);
  for(const r of results.filter(r=>r.status===410))for(const d of regs.filter(d=>d.data().pushToken===r.token))await db.runTransaction(async tx=>{const current=(await tx.get(d.ref)).data();if(current?.pushToken===r.token)tx.set(d.ref,{active:false,pushToken:''},{merge:true});});
  return !tokens.length?'no-devices':results.length===tokens.length&&results.every(r=>r.status===200)?'accepted':'pending';
 }catch{return 'pending';}
}
