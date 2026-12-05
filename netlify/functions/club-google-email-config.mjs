import {productionOrigin} from './lib/push-admin.mjs';
export default async function(request){
 const origin=new URL(request.url).origin;
 if(request.method!=='GET'||origin!==productionOrigin)return new Response(null,{status:404});
 const value=String(process.env.CLUB_GOOGLE_EMAIL_CLIENT_ID||'').trim();
 const clientId=/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(value)?value:'';
 return new Response(JSON.stringify({clientId}),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
}
