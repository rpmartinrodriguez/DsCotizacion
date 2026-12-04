import {admin,productionOrigin} from './lib/push-admin.mjs';
import {mpConfigFor} from './lib/club-mp.mjs';
import {runClubReconciliation,testOrigin} from './lib/club-mp-reconcile.mjs';
export const config={schedule:'*/5 * * * *'};
export default async function(){
 const origin=process.env.CONTEXT==='production'?productionOrigin:process.env.CONTEXT==='deploy-preview'&&process.env.DEPLOY_PRIME_URL===testOrigin?testOrigin:null;
 if(!origin||!mpConfigFor(origin).ready)return new Response('Disabled',{status:200});
 try{const result=await runClubReconciliation({db:admin().db,origin});return new Response(JSON.stringify(result),{status:200});}
 catch(e){console.warn('club scheduled reconciliation failed',{status:e.status||503});return new Response('Retry',{status:503});}
}
