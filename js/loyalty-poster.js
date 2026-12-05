import {createLoyaltyPoster} from '../shared/loyalty-poster-pdf.mjs?v=2';
let logoPromise;
function loadLogo(){
 if(!logoPromise)logoPromise=new Promise((resolve,reject)=>{
  const img=new Image();img.onload=()=>{
   try{const ratio=Math.min(1,1000/img.naturalWidth,1000/img.naturalHeight),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);canvas.toBlob(async blob=>{try{if(!blob)throw Error('No se pudo preparar el logo.');resolve({bytes:new Uint8Array(await blob.arrayBuffer()),width:canvas.width,height:canvas.height});}catch(e){reject(e);}},'image/jpeg',.98);}catch(e){reject(e);}
  };img.onerror=()=>reject(Error('No se pudo cargar el logo original.'));img.src='/assets/logo.png';
 }).catch(e=>{logoPromise=null;throw e;});
 return logoPromise;
}
export async function posterBlob(qr,format){const logo=await loadLogo();return new Blob([createLoyaltyPoster({...qr,logo,format})],{type:'application/pdf'});}
export function downloadPoster(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);}
export function openPoster(blob,win){const url=URL.createObjectURL(blob);if(win&&!win.closed){win.location.replace(url);setTimeout(()=>URL.revokeObjectURL(url),300000);return true;}URL.revokeObjectURL(url);return false;}
