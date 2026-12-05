import {createLoyaltyPoster} from '../shared/loyalty-poster-pdf.mjs?v=3';
let logoPromise;
function loadLogo(){
 if(!logoPromise)logoPromise=new Promise((resolve,reject)=>{
  const img=new Image();img.onload=()=>{
   try{const ratio=Math.min(1,1000/img.naturalWidth,1000/img.naturalHeight),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
   // The current original has a light neutral border in its final rows.
   // Only whiten that strip if every pixel is light and neutral; never alter artwork.
   const w=canvas.width,h=canvas.height,strip=img.naturalWidth===372&&img.naturalHeight===253?10:0;
   let clean=strip>0;
   for(let i=(h-strip)*w*4;clean&&i<pixels.length;i+=4){const lo=Math.min(pixels[i],pixels[i+1],pixels[i+2]),hi=Math.max(pixels[i],pixels[i+1],pixels[i+2]);if(lo<220||hi-lo>18)clean=false;}
   const bytes=new Uint8Array(w*h*3);
   for(let i=0,j=0;i<pixels.length;i+=4,j+=3){const white=clean&&i>=(h-strip)*w*4;bytes[j]=white?255:pixels[i];bytes[j+1]=white?255:pixels[i+1];bytes[j+2]=white?255:pixels[i+2];}
   resolve({bytes,width:w,height:h,encoding:'rgb'});}catch(e){reject(e);}
  };img.onerror=()=>reject(Error('No se pudo cargar el logo original.'));img.src='/assets/logo.png';
 }).catch(e=>{logoPromise=null;throw e;});
 return logoPromise;
}
export async function posterBlob(qr,format){const logo=await loadLogo();return new Blob([createLoyaltyPoster({...qr,logo,format})],{type:'application/pdf'});}
export function downloadPoster(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);}
export function openPoster(blob,win){const url=URL.createObjectURL(blob);if(win&&!win.closed){win.location.replace(url);setTimeout(()=>URL.revokeObjectURL(url),300000);return true;}URL.revokeObjectURL(url);return false;}
