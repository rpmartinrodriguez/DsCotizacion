import {admin,productionOrigin} from './lib/push-admin.mjs';
import {clubSettingsRef,publicPlans,previewCatalog} from './lib/club-web.mjs';
const headers={'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers});
export default async function(request){
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(request.method!=='GET')return json(405,{ok:false,message:'Método no permitido.'});
 const origin=new URL(request.url).origin,prod=origin===productionOrigin;
 if(!prod&&!/^https:\/\/[a-z0-9-]+--dulce-app\.netlify\.app$/.test(origin))return json(403,{ok:false});
 try{
  const {db}=admin(),settings=(await clubSettingsRef(db,origin,prod).get()).data();
  return json(200,{ok:true,plans:publicPlans(settings,origin),...(origin==='https://deploy-preview-35--dulce-app.netlify.app'&&new URL(request.url).searchParams.get('catalog')==='1'?{catalog:previewCatalog(settings,origin)}:{})});
 }catch{ return json(503,{ok:false,message:'No pudimos consultar los planes. Intentá nuevamente.'}); }
}
