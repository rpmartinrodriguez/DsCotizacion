import {stampImage,validStampCounts} from './lib/fidelizacion-stamp-image.mjs';
export default async function(request){
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
 const url=new URL(request.url),g=url.searchParams.get('goal')||'',s=url.searchParams.get('filled')||'';
 if(!/^\d{1,3}$/.test(g)||!/^\d{1,3}$/.test(s)||!validStampCounts(Number(g),Number(s)))return new Response('Invalid stamp counts',{status:400});
 const headers={'Content-Type':'image/png','Cache-Control':'public, max-age=86400, immutable','X-Content-Type-Options':'nosniff'};
 return new Response(request.method==='HEAD'?null:stampImage(Number(g),Number(s)),{headers});
}
