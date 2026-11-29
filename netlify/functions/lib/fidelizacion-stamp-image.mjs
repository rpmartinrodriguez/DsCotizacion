import {deflateSync} from 'node:zlib';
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
