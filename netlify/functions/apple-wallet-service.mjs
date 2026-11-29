import {admin,hash} from './lib/push-admin.mjs';
import {appleConfig,readPass,readProgram,passRef,registrationRef,deviceKey,validAuth,validSerial,signedPass,passResponse} from './lib/fidelizacion-apple.mjs';
const reply=(status,body)=>new Response(body===undefined?null:JSON.stringify(body),{status,headers:{'Cache-Control':'no-store','Content-Type':'application/json'}});
const validDevice=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{16,200}$/.test(s);
export default async function(request){
 try{
  const url=new URL(request.url),origin=url.origin,c=appleConfig(origin),{db}=admin();
  const parts=url.pathname.replace(/^\/(?:apple-wallet|\.netlify\/functions\/apple-wallet-service)(?:\/v1)?\/?/,'').split('/').filter(Boolean);
  const method=request.method;
  if(parts[0]==='devices'&&parts[2]==='registrations'&&validDevice(parts[1])&&parts[3]===c.passType){
   const device=parts[1],serial=parts[4];
   if(parts.length===4&&method==='GET'){
    const since=Number(url.searchParams.get('passesUpdatedSince')||0);if(!Number.isSafeInteger(since)||since<0)return reply(400);
    const snap=await db.collection('dsAppleDeviceTest').where('deviceKey','==',deviceKey(origin,device)).limit(100).get();
    const serialNumbers=[];let lastUpdated=since;
    for(const d of snap.docs){const r=d.data();if(!r.active||r.origin!==origin||r.passType!==c.passType)continue;const p=(await passRef(db,origin,r.serial).get()).data();if(p?.revision>since){serialNumbers.push(r.serial);lastUpdated=Math.max(lastUpdated,p.revision);}}
    return serialNumbers.length?reply(200,{serialNumbers,lastUpdated:String(lastUpdated)}):reply(204);
   }
   if(parts.length===5&&validSerial(serial)&&['POST','DELETE'].includes(method)){
    if(!validAuth(c,serial,request.headers.get('authorization')))return reply(401);
    const p=await readPass(db,c,serial),ref=registrationRef(db,origin,device,serial);
    if(method==='DELETE'){await ref.delete();return reply(200);}
    if(p.member.state!=='registered')return reply(410);
    const raw=await request.text();if(raw.length>1024)return reply(400);const token=JSON.parse(raw).pushToken;
    if(typeof token!=='string'||!/^[a-f0-9]{32,256}$/i.test(token))return reply(400);
    const existing=await db.runTransaction(async tx=>{const old=(await tx.get(ref)).data();tx.set(ref,{origin,passType:c.passType,serial,deviceKey:deviceKey(origin,device),passKey:hash(origin+'|'+serial),pushToken:token,active:true});return old?.active===true;});return reply(existing?200:201);
   }
  }
  if(parts[0]==='passes'&&parts.length===3&&parts[1]===c.passType&&validSerial(parts[2])&&method==='GET'){
   const serial=parts[2];if(!validAuth(c,serial,request.headers.get('authorization')))return reply(401);
   const {member}=await readPass(db,c,serial),{program,locations}=await readProgram(db,origin);
   return passResponse(await signedPass(c,serial,member,program,locations));
  }
  // Apple puede enviar diagnósticos; no almacenamos contenido ni datos de dispositivos.
  if(parts[0]==='log'&&parts.length===1&&method==='POST')return reply(200);
  return reply(404);
 }catch(e){return reply(e.status||503);}
}
