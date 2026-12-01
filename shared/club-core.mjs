export const clubDate=(at=Date.now())=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at));const v=Object.fromEntries(parts.map(x=>[x.type,x.value]));return v.year+'-'+v.month+'-'+v.day;};
export function clubPeriod(frequency,at=Date.now()){
 const day=clubDate(at);
 if(frequency==='day')return day;
 if(frequency==='month')return day.slice(0,7);
 const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);
}
export const clubBenefitType=b=>b?.type||'product';
export function clubBenefitLabel(b){
 return clubBenefitType(b)==='product'?b.label+' · '+b.limit+' por '+({day:'día',week:'semana',month:'mes'}[b.frequency]||'período'):b.label+(b.conditions?' · '+b.conditions:'');
}
export function clubView(member,at=Date.now()){
 const c=member?.club;if(!c||member.state!=='registered')return null;
 const active=c.status==='active'&&c.startAt<=at&&c.endAt>at;
 return {name:c.planName,status:active?'active':c.status==='cancelled'?'cancelled':'expired',endAt:c.endAt,benefits:(c.benefits||[]).map(b=>{const type=clubBenefitType(b);if(type!=='product')return {id:b.id,type,label:b.label,conditions:b.conditions||'',available:active};const period=clubPeriod(b.frequency,at),counter=c.usage?.[b.id];return {id:b.id,type,label:b.label,frequency:b.frequency,limit:b.limit,remaining:active?Math.max(0,b.limit-(counter?.period===period?counter.count:0)):0};})};
}
export function deductLots(lots,qty){
 let left=qty;return (Array.isArray(lots)?lots:[]).map(x=>({...x})).sort((a,b)=>String(a.fechaVto||'9999').localeCompare(String(b.fechaVto||'9999'))).map(x=>{const take=Math.min(left,Math.max(0,Number(x.cantidad)||0));left-=take;return {...x,cantidad:(Number(x.cantidad)||0)-take};}).filter(x=>x.cantidad>0);
}
