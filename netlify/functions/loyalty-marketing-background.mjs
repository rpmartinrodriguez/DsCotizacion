import {admin,authorize,productionOrigin} from './lib/push-admin.mjs';
import {processDue} from './lib/fidelizacion-marketing.mjs';
export default async function(request){
 try{
  const origin=new URL(request.url).origin,prod=origin===productionOrigin;
  if(request.method!=='POST'||request.headers.get('origin')!==origin||(!prod&&!['https://deploy-preview-28--dulce-app.netlify.app','https://deploy-preview-35--dulce-app.netlify.app'].includes(origin)))return;
  const svc=admin(),{profile}=await authorize({headers:{authorization:request.headers.get('authorization')||''}},svc);
  if(profile?.rol!=='master')return;
  if(prod&&process.env.DS_MARKETING_ENABLED!=='1')return;
  const end=Date.now()+12*60*1000;
  while(Date.now()<end){const r=await processDue({db:svc.db,origin,prod,batch:6});if(!r.processed&&!r.expanded)break;if(r.processed&&r.result.every(x=>x==='error'))break;}
 }catch(e){console.error('marketing worker',e.status||e.code||'error');}
}
