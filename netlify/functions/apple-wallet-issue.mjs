import {admin,hash} from './lib/push-admin.mjs';
import {appleConfig,ensureMapping,signedPass,passResponse,readProgram} from './lib/fidelizacion-apple.mjs';
export default async function(request){
 try{
  const origin=new URL(request.url).origin;
  if(request.method!=='POST'||request.headers.get('origin')!==origin)return new Response('Solicitud inválida',{status:403});
  const raw=await request.text();if(raw.length>1024)return new Response('Solicitud inválida',{status:400});
  const token=new URLSearchParams(raw).get('token');if(!token||!/^[a-f0-9]{64}$/.test(token))return new Response('Tarjeta inválida',{status:404});
  const c=appleConfig(origin),{db}=admin(),id=hash(token),ref=db.collection('dsLoyaltyMembersTest').doc(id),m=(await ref.get()).data();
  if(!m||m.origin!==origin||m.state!=='registered')return new Response('Tarjeta no disponible',{status:410});
  const serial=await ensureMapping(db,c,id),{program,locations}=await readProgram(db,origin),pass=await signedPass(c,serial,m,program,locations);
  const active=await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.state!=='registered'||current.origin!==origin)return false;tx.set(ref,{appleIssued:true},{merge:true});return true;});
  return active?passResponse(pass):new Response('Tarjeta dada de baja',{status:410});
 }catch(e){return new Response(e.status?e.message:'No se pudo emitir la tarjeta Apple',{status:e.status||503,headers:{'Cache-Control':'no-store'}});}
}
