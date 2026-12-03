import {admin,productionOrigin} from './lib/push-admin.mjs';
import {mpConfig,verifySignature,reconcileSubscription,reconcileInvoice,reconcilePaymentEvent} from './lib/club-mp.mjs';
export default async function(request){
 const url=new URL(request.url),origin=url.origin,config=mpConfig();
 if(origin===productionOrigin||!/^https:\/\/[a-z0-9-]+--dulce-app\.netlify\.app$/.test(origin)||process.env.CONTEXT==='production')return new Response('Test only',{status:403});
 if(request.method!=='POST')return new Response('Method',{status:405});
 if(!config.ready)return new Response('Configuration',{status:503});
 try{
  const id=url.searchParams.get('data.id')||'',signature=request.headers.get('x-signature'),requestId=request.headers.get('x-request-id');
  if(!verifySignature({id,requestId,signature,secret:config.secret})){console.warn('club-mp webhook: firma inválida');return new Response('Signature',{status:401});}
  const raw=await request.text();if(raw.length>32000)return new Response('Size',{status:413});
  const body=JSON.parse(raw);
  if(String(body.data?.id)!==id)return new Response('ID',{status:400});
  if(body.live_mode===true)return new Response('Live event blocked',{status:403});
  const {db}=admin();
  if(body.type==='subscription_preapproval')await reconcileSubscription({db,origin,id});
  else if(body.type==='subscription_authorized_payment')await reconcileInvoice({db,origin,id});
  else if(body.type==='payment')await reconcilePaymentEvent({db,origin,id});
  console.info('club-mp webhook: evento procesado',{type:body.type});
  return new Response('OK',{status:200});
 }catch(e){console.warn('club-mp webhook: conciliación pendiente',{status:e.status||503,providerStatus:e.providerStatus||null,stage:e.stage||'event-processing'});return new Response('Retry',{status:503});}
}
