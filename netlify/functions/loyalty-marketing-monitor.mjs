import {admin,productionOrigin} from './lib/push-admin.mjs';
import {processDue} from './lib/fidelizacion-marketing.mjs';
export const config={schedule:'* * * * *'};
export default async function(){if(process.env.CONTEXT!=='production'||process.env.DS_MARKETING_ENABLED!=='1')return new Response('Programación desactivada.');try{return Response.json(await processDue({db:admin().db,origin:productionOrigin,prod:true}));}catch{return new Response('No se pudo procesar la cola.',{status:503});}}
