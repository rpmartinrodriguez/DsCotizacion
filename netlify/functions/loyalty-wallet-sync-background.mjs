import {admin,authorize,productionOrigin} from './lib/push-admin.mjs';
import {processWalletSync} from './lib/fidelizacion-wallet-sync.mjs';
export default async function(request){
 try{
  const origin=new URL(request.url).origin,prod=origin===productionOrigin;
  if(request.method!=='POST'||request.headers.get('origin')!==origin||(!prod&&!['https://deploy-preview-28--dulce-app.netlify.app','https://deploy-preview-35--dulce-app.netlify.app'].includes(origin)))return;
  const svc=admin(),{uid,profile}=await authorize({headers:{authorization:request.headers.get('authorization')||''}},svc);
  if(profile?.rol!=='master')return;
  await processWalletSync({db:svc.db,origin,prod,uid});
 }catch(e){console.error('wallet bulk sync',e.status||e.code||'error');}
}
