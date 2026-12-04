import {deflateSync,inflateSync} from 'node:zlib';
import {logoPngBase64} from './fidelizacion-logo-data.mjs';
const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function chunk(type,data){
 const name=Buffer.from(type),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);
 let c=0xffffffff;for(const b of name)c=table[(c^b)&255]^(c>>>8);for(const b of data)c=table[(c^b)&255]^(c>>>8);
 tail.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([head,name,data,tail]);
}
export function validStampCounts(goal,filled){return Number.isInteger(goal)&&goal>=1&&goal<=100&&Number.isInteger(filled)&&filled>=0&&filled<=goal;}
export function stampImage(goal,filled,layout='google'){
 const apple=['apple','apple1x','apple2x'].includes(layout),scale=layout==='apple1x'?1:layout==='apple2x'?2:3,W=apple?375*scale:1032,H=apple?144*scale:812;
 if(!validStampCounts(goal,filled))throw new RangeError('Invalid stamp counts');
 const stride=W*4+1,raw=Buffer.alloc(stride*H);
 const cols=apple?Math.min(goal,Math.max(6,Math.ceil(Math.sqrt(goal*W/H)))):goal<=6?Math.ceil(goal/2):goal<=12?4:goal<=20?5:Math.ceil(Math.sqrt(goal*W/H));
 const rows=Math.ceil(goal/cols),step=Math.min((W-(apple?24*scale:128))/cols,(H-(apple?16*scale:128))/rows),radius=step*.37;
 const ink=[165,53,105],pale=[255,245,249],border=[201,149,173],white=[255,255,255];
 const point=(x,y,color,alpha)=>{const i=y*stride+1+x*4;raw[i]=color[0];raw[i+1]=color[1];raw[i+2]=color[2];raw[i+3]=Math.round(255*alpha);};
 const coverage=d=>Math.max(0,Math.min(1,.5-d));
 function segmentDistance(x,y,ax,ay,bx,by){const t=Math.max(0,Math.min(1,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2)));return Math.hypot(x-ax-t*(bx-ax),y-ay-t*(by-ay));}
 for(let i=0;i<goal;i++){
  const row=Math.floor(i/cols),col=i%cols,rowCount=Math.min(cols,goal-row*cols),cx=W/2+(col-(rowCount-1)/2)*step,cy=H/2+(row-(rows-1)/2)*step,active=i<filled;
  for(let y=Math.max(0,Math.floor(cy-radius-2));y<Math.min(H,Math.ceil(cy+radius+2));y++)for(let x=Math.max(0,Math.floor(cx-radius-2));x<Math.min(W,Math.ceil(cx+radius+2));x++){
   const dx=x+.5-cx,dy=y+.5-cy,d=Math.hypot(dx,dy),a=coverage(d-radius);if(!a)continue;
   let color=active?ink:d>radius-Math.max(2,radius*.045)?border:pale;
   if(active){const r=radius,dist=Math.min(segmentDistance(dx,dy,-.43*r,.02*r,-.11*r,.34*r),segmentDistance(dx,dy,-.11*r,.34*r,.48*r,-.35*r));const q=coverage(dist-Math.max(2,r*.085));if(q>0)color=ink.map((v,j)=>Math.round(v*(1-q)+white[j]*q));}
   point(x,y,color,a);
  }
 }
 const header=Buffer.alloc(13);header.writeUInt32BE(W,0);header.writeUInt32BE(H,4);header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level:6})),chunk('IEND',Buffer.alloc(0))]);
}

let cachedLogo;
function originalLogo(){
 if(cachedLogo)return cachedLogo;
 const png=Buffer.from(logoPngBase64,'base64'),w=png.readUInt32BE(16),h=png.readUInt32BE(20);
 if(png[24]!==8||png[25]!==6||png[28]!==0)throw Error('Unexpected original logo format');
 const pieces=[];for(let i=8;i+12<=png.length;){const n=png.readUInt32BE(i),type=png.toString('ascii',i+4,i+8);if(type==='IDAT')pieces.push(png.subarray(i+8,i+8+n));i+=n+12;}
 const data=inflateSync(Buffer.concat(pieces)),stride=w*4,out=Buffer.alloc(stride*h);
 const paeth=(a,b,c)=>{const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c;};
 for(let y=0;y<h;y++){const filter=data[y*(stride+1)];if(filter>4)throw Error('Invalid PNG filter');for(let x=0;x<stride;x++){const i=y*stride+x,a=x>=4?out[i-4]:0,b=y?out[i-stride]:0,c=x>=4&&y?out[i-stride-4]:0;out[i]=(data[y*(stride+1)+1+x]+[0,a,b,Math.floor((a+b)/2),paeth(a,b,c)][filter])&255;}}
 return cachedLogo={w,h,out};
}
export function brandedStampImage(goal,filled){
 if(!validStampCounts(goal,filled))throw new RangeError('Invalid stamp counts');
 const W=1032,H=812,stride=W*4+1,raw=Buffer.alloc(stride*H);
 const pink=[255,245,249],paper=[255,255,255],ink=[120,50,79],accent=[165,53,105],border=[216,162,188],muted=[177,137,156];
 const paint=(x,y,c)=>{if(x<0||y<0||x>=W||y>=H)return;const i=y*stride+1+x*4;raw[i]=c[0];raw[i+1]=c[1];raw[i+2]=c[2];raw[i+3]=255;};
 const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*Math.max(0,Math.min(1,t))));
 const round=(x,y,cx,cy,w,h,r)=>Math.hypot(Math.max(0,Math.abs(x-cx)-w/2+r),Math.max(0,Math.abs(y-cy)-h/2+r))-r;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){let c=pink;const d=round(x,y,W/2,406,944,724,36);if(d<=0)c=d>-2?border:paper;paint(x,y,c);}
 // Original artwork, unchanged in proportions; no replacement logo or generated product photos.
 const l=originalLogo(),lw=294,lh=Math.round(l.h*lw/l.w),lx=Math.round((W-lw)/2),ly=60;
 for(let y=0;y<lh;y++)for(let x=0;x<lw;x++){const i=(Math.min(l.h-1,Math.floor(y*l.h/lh))*l.w+Math.min(l.w-1,Math.floor(x*l.w/lw)))*4;paint(lx+x,ly+y,mix(paper,[l.out[i],l.out[i+1],l.out[i+2]],l.out[i+3]/255));}
 for(let x=112;x<W-112;x++)for(let y=277;y<280;y++)paint(x,y,border);
 const cols=goal<=5?goal:goal<=12?Math.ceil(goal/2):Math.ceil(Math.sqrt(goal*870/430)),rows=Math.ceil(goal/cols);
 const step=Math.min(870/cols,430/rows,190),radius=step*.41;
 const segment=(x,y,ax,ay,bx,by)=>{const t=Math.max(0,Math.min(1,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2)));return Math.hypot(x-ax-t*(bx-ax),y-ay-t*(by-ay));};
 // Cake slice icon: filled seals have a burgundy ground and white cake; empty seals have a pale ground and outline.
 const cake=[[-.48,.30,-.48,-.04],[-.48,-.04,.37,-.04],[.37,-.04,.37,.30],[.37,.30,-.48,.30],[-.48,.12,.37,.12],[-.48,-.04,-.14,-.42],[-.14,-.42,.37,-.04],[-.12,-.42,-.12,-.60],[-.12,-.60,.02,-.70]];
 for(let i=0;i<goal;i++){const row=Math.floor(i/cols),col=i%cols,n=Math.min(cols,goal-row*cols),cx=W/2+(col-(n-1)/2)*step,cy=512+(row-(rows-1)/2)*step,r=radius,active=i<filled;
  for(let y=Math.floor(cy-r-2);y<=Math.ceil(cy+r+2);y++)for(let x=Math.floor(cx-r-2);x<=Math.ceil(cx+r+2);x++){
   const dx=(x+.5-cx)/r,dy=(y+.5-cy)/r,d=Math.hypot(dx,dy);if(d>1+1/r)continue;
   let c=mix(paper,active?accent: pink,Math.min(1,(1-d)*r+.5));
   if(!active&&d>.91)c=mix(c,border,Math.min(1,(d-.91)*r+.5));
   if(active&&d>.91)c=mix(c,ink,Math.min(1,(d-.91)*r+.5));
   const dist=Math.min(...cake.map(a=>segment(dx,dy,...a))),coverage=Math.max(0,Math.min(1,(.055-dist)*r+.5));
   if(coverage)c=mix(c,active?paper:muted,coverage);
   paint(x,y,c);
  }
 }
 const header=Buffer.alloc(13);header.writeUInt32BE(W,0);header.writeUInt32BE(H,4);header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level:6})),chunk('IEND',Buffer.alloc(0))]);
}
