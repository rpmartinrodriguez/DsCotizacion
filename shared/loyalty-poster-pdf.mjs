// Minimal PDF writer: vector QR, standard PDF fonts, lossless RGB or legacy JPEG logo XObject.
// No remote libraries, no private client data.
const ascii=s=>new TextEncoder().encode(s);
const concat=parts=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let pos=0;for(const p of parts){out.set(p,pos);pos+=p.length;}return out;};
const num=n=>Number(n.toFixed(4)).toString();
const esc=s=>Array.from(String(s),c=>{const n=c.charCodeAt(0);return n>255?'?':n>126||n<32?'\\'+n.toString(8).padStart(3,'0'):(/[\\()]/.test(c)?'\\'+c:c);}).join('');
export function createLoyaltyPoster({matrix,logo,url,format='a4',production=false}){
 if(!['a4','a5'].includes(format))throw Error('Formato inválido.');
 if(!Array.isArray(matrix)||matrix.length<21||matrix.length>177||matrix.some(r=>typeof r!=='string'||r.length!==matrix.length||!/^[01]+$/.test(r)))throw Error('QR inválido.');
 if(!(logo?.bytes instanceof Uint8Array)||!logo.bytes.length||!Number.isInteger(logo.width)||!Number.isInteger(logo.height)||logo.width<1||logo.height<1)throw Error('No se pudo cargar el logo original.');
 if(logo.encoding==='rgb'&&logo.bytes.length!==logo.width*logo.height*3)throw Error('Logo RGB inválido.');
 const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.pathname!=='/mi-tarjeta.html'||parsed.search||parsed.hash)throw Error('Enlace de registro inválido.');
 const W=format==='a4'?595.28:419.53,H=format==='a4'?841.89:595.28;
 const scale=W/420,sy=H/594,cmd=[];
 const rect=(x,y,w,h,color)=>cmd.push(color+' rg '+[x,594-y-h,w,h].map(num).join(' ')+' re f');
 const line=(x,y,w,color)=>rect(x,y,w,.65,color);
 const text=(s,x,y,size,bold=false,color='0.29 0.12 0.21')=>cmd.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg 1 0 0 1 '+x+' '+(594-y)+' Tm ('+esc(s)+') Tj ET');
 const white='1 1 1',rose='0.647 0.208 0.412',pale='0.984 0.949 0.965',pink='0.98 0.83 0.90',dark='0.29 0.12 0.21';
 cmd.push('q '+num(scale)+' 0 0 '+num(sy)+' 0 0 cm');
 rect(0,0,420,594,white);rect(19,19,382,556,pink);rect(22,22,376,550,white);rect(22,22,376,6,rose);
 const lw=Math.min(148,logo.width/ logo.height*58),lh=lw*logo.height/logo.width;
 cmd.push('q '+[lw,0,0,lh,(420-lw)/2,594-43-lh].map(num).join(' ')+' cm /Logo Do Q');
 line(45,115,330,pink);
 text('UNITE A NUESTRA COMUNIDAD',131.95,138,10,true,rose);
 text('Unite a Dulce Sall',88.316,174,29,true,dark);
 text('Escaneá el código y registrate gratis.',103.426,199,13,false,dark);
 const qSize=238,qX=(420-qSize)/2,qY=218,n=matrix.length,m=qSize/(n+8);
 rect(qX-5,qY-5,qSize+10,qSize+10,pale);rect(qX,qY,qSize,qSize,white);
 cmd.push('0 0 0 rg');
 for(let r=0;r<n;r++){let c=0;while(c<n){if(matrix[r][c]==='0'){c++;continue;}const start=c;while(c<n&&matrix[r][c]==='1')c++;cmd.push([qX+(start+4)*m,594-qY-(r+5)*m,(c-start)*m,m].map(num).join(' ')+' re');}}
 cmd.push('f');
 text('Sumá sellos. Disfrutá beneficios.',92.46,487,15,true,rose);
 text('Promociones y novedades en tu tarjeta digital.',97.195,508,11,false,dark);
 line(45,525,330,pink);
 // Helvetica 10 pt: centered using the standard font's text widths.
 text('Solo con tu DNI, ya registramos tu compra.',114.41,546,10,false,dark);
 if(!production)text('PRUEBA - NO USAR EN MOSTRADOR',118.89,563,10,true,rose);
 else text('¡Gracias por ser parte!',159.985,563,10,false,dark);
 cmd.push('Q');
 const content=ascii(cmd.join('\n')+'\n');
 const stream=(dict,data)=>concat([ascii('<< '+dict+' /Length '+data.length+' >>\nstream\n'),data,ascii('\nendstream')]);
 const objs=[ascii('<< /Type /Catalog /Pages 2 0 R >>'),ascii('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),ascii('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+num(W)+' '+num(H)+'] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Logo 6 0 R >> >> /Contents 7 0 R >>'),ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),stream('/Type /XObject /Subtype /Image /Width '+logo.width+' /Height '+logo.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8'+(logo.encoding==='rgb'?'':' /Filter /DCTDecode'),logo.bytes),stream('',content)];
 const parts=[ascii('%PDF-1.4\n')],offsets=[0];let cursor=parts[0].length;
 objs.forEach((data,i)=>{const part=concat([ascii((i+1)+' 0 obj\n'),data,ascii('\nendobj\n')]);offsets.push(cursor);parts.push(part);cursor+=part.length;});
 parts.push(ascii('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+cursor+'\n%%EOF\n'));
 return concat(parts);
}
