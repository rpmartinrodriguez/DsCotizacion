import {clubBenefitType,clubBenefitLabel} from '../shared/club-core.mjs?v=2';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const money=n=>Number(n/100).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
const date=n=>new Date(n).toLocaleDateString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
const freq={day:'día',week:'semana',month:'mes'};
export function setupClub(api,root){
 const $=id=>root.querySelector('[data-club="'+id+'"]');
 let plans=[],rows=[],products=[],next=null,loading=false,selected=null,editing=null,paymentAttempt=null;
 const status=t=>{$('status').textContent=t;};
 const run=async(btn,fn)=>{if(btn.disabled)return;btn.disabled=true;try{await fn();}catch(e){status(e.message);}finally{btn.disabled=false;}};
 function option(value,label){const o=el('option',label);o.value=value;return o;}
 function renderPlans(){
  const out=$('plans');out.replaceChildren();
  for(const p of plans){
   const c=el('article',undefined,'club-plan');c.append(el('small',p.active?'HABILITADO':'BORRADOR / PAUSADO'),el('h3',p.name),el('strong',money(p.priceCents)+' / 30 días','club-price'));
   for(const b of p.benefits)c.append(el('p',clubBenefitLabel(b)));
   if(!p.benefits.length)c.append(el('p','Falta definir los beneficios.'));
   const button=el('button','Editar plan');button.type='button';button.onclick=()=>run(button,()=>editPlan(p));c.append(button);out.append(c);
  }
  const select=$('member-plan');select.replaceChildren(option('','Elegí un plan activo'));
  for(const p of plans.filter(p=>p.active))select.append(option(p.id,p.name+' · '+money(p.priceCents)));
 }
 function renderMembers(){
  const q=$('search').value.trim().toLowerCase(),mode=$('filter').value,out=$('members');out.replaceChildren();
  const matched=rows.filter(m=>[m.name,m.dni].join(' ').toLowerCase().includes(q)&&(mode==='all'||(mode==='active'?m.club?.status==='active':m.club?.status!=='active')));
  for(const m of matched){
   const c=el('article',undefined,'club-member'),title=el('div');
   title.append(el('strong',m.name||'Cliente'),el('small','DNI '+(m.dni||'—')),el('span',m.club?.status==='active'?m.club.name+' · Activo hasta '+date(m.club.endAt):m.club?'Membresía no vigente':'Sin membresía'));
   const button=el('button','Gestionar');button.type='button';button.onclick=()=>selectMember(m);c.append(title,button);out.append(c);
  }
  if(!matched.length)out.append(el('p','No hay clientes en este filtro.'));
  $('member-count').textContent=rows.filter(m=>m.club?.status==='active').length+' socios activos'+(next?' (páginas cargadas; hay más clientes)':'');
  $('more').hidden=!next;
 }
 function renderStats(d){
  const out=$('stats');out.replaceChildren();for(const [name,value] of [['Cobros del mes',money(d.stats.incomeCents)],['Costo de consumos',money(d.stats.costCents)],['Contribución directa',money(d.stats.incomeCents-d.stats.costCents)],['Beneficios entregados',String(d.stats.uses)]]){const c=el('div');c.append(el('strong',value),el('span',name));out.append(c);}
  $('month').textContent='Mes '+d.month+' · Sólo movimientos del Club. No incluye costos fijos ni impuestos.';
 }
 async function load(append=false){
  if(loading)return;loading=true;
  try{const d=await api('club-list',append?{after:next}:{});plans=d.plans;next=d.next;rows=append?[...rows,...d.rows]:d.rows;renderPlans();renderStats(d);renderMembers();}finally{loading=false;}
 }
 async function loadProducts(){
  if(products.length)return;let after=null;
  do{const d=await api('club-products',after?{after}:{});products.push(...d.items);after=d.next;}while(after);
  products.sort((a,b)=>a.name.localeCompare(b.name,'es'));
 }
 function benefitRow(b={}){
  const row=el('div',undefined,'club-benefit-edit');row.dataset.id=b.id||crypto.randomUUID();
  const type=el('select');type.dataset.field='type';for(const [value,label] of [['product','Producto incluido'],['condition','Condición comercial'],['loyalty','Fidelización'],['promotion','Promoción exclusiva']])type.append(option(value,label));type.value=clubBenefitType(b);
  const label=el('input');label.placeholder='Nombre del beneficio';label.maxLength=80;label.required=true;label.value=b.label||'';label.dataset.field='label';
  const product=el('select');product.dataset.field='productId';product.append(option('','Vincular producto de Mostrador'));for(const p of products)product.append(option(p.id,p.name));product.value=b.productId||'';
  const frequency=el('select');frequency.dataset.field='frequency';for(const [v,t] of Object.entries(freq))frequency.append(option(v,'Por '+t));frequency.value=b.frequency||'day';
  const limit=el('input');limit.type='number';limit.min=1;limit.max=30;limit.value=b.limit||1;limit.dataset.field='limit';
  const conditions=el('textarea');conditions.dataset.field='conditions';conditions.maxLength=300;conditions.rows=2;conditions.placeholder='Ej.: Acceso a descuentos especiales en pastelería. Consultar condiciones en el local.';conditions.value=b.conditions||'';
  const help=el('small','', 'club-benefit-help'),remove=el('button','Quitar');remove.type='button';remove.onclick=()=>row.remove();
  const sync=()=>{const isProduct=type.value==='product';for(const control of [product,frequency,limit]){control.hidden=!isProduct;control.disabled=!isProduct;}product.required=isProduct;limit.required=isProduct;conditions.hidden=isProduct;conditions.disabled=isProduct;help.textContent=isProduct?'Canje con control de cupo, costo y stock.':'Se muestra al socio y al vendedor. No aplica descuentos ni suma sellos adicionales automáticamente.';};
  type.onchange=()=>{if(!label.value.trim()){if(type.value==='loyalty')label.value='Fidelización';if(type.value==='promotion')label.value='Promociones exclusivas';}sync();};
  row.append(type,label,product,frequency,limit,conditions,remove,help);$('benefits').append(row);sync();
 }
 async function editPlan(p){
  await loadProducts();editing=p?.id||crypto.randomUUID();$('plan-editor').hidden=false;$('plan-name').value=p?.name||'';$('plan-price').value=p?p.priceCents/100:'';$('plan-active').checked=p?.active===true;$('benefits').replaceChildren();for(const b of p?.benefits||[])benefitRow(b);if(!p?.benefits?.length)benefitRow();$('plan-editor').scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 function selectMember(m){
  selected=m;paymentAttempt=null;$('member-editor').hidden=false;$('member-name').textContent=m.name+' · DNI '+m.dni;$('member-state').textContent=m.club?.status==='active'?m.club.name+' · Vigente hasta '+date(m.club.endAt):'Sin membresía vigente';$('member-cancel').hidden=m.club?.status!=='active';$('member-benefits').replaceChildren();$('ledger').replaceChildren();for(const b of m.club?.benefits||[])$('member-benefits').append(el('p',clubBenefitType(b)==='product'?b.label+' · '+b.remaining+'/'+b.limit+' por '+freq[b.frequency]:clubBenefitLabel(b)));$('member-editor').scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 async function updateSelected(result){const m={...selected,club:result.club};await load();selectMember(rows.find(x=>x.id===m.id)||m);}
 $('reload').onclick=()=>run($('reload'),()=>load());
 $('more').onclick=()=>run($('more'),()=>load(true));
 $('search').oninput=renderMembers;$('filter').onchange=renderMembers;
 $('new-plan').onclick=()=>run($('new-plan'),()=>editPlan(null));
 $('add-benefit').onclick=()=>{if($('benefits').children.length<10)benefitRow();};
 $('close-plan').onclick=()=>{$('plan-editor').hidden=true;};
 $('plan-editor').onsubmit=e=>{e.preventDefault();run($('save-plan'),async()=>{
  const benefits=[...$('benefits').children].map(r=>{const field=n=>r.querySelector('[data-field="'+n+'"]').value,type=field('type'),common={id:r.dataset.id,type,label:field('label')};return type==='product'?{...common,productId:field('productId'),frequency:field('frequency'),limit:Number(field('limit'))}:{...common,conditions:field('conditions')};});
  await api('club-save-plan',{plan:{id:editing,name:$('plan-name').value,priceCents:Math.round(Number($('plan-price').value)*100),active:$('plan-active').checked,benefits}});$('plan-editor').hidden=true;await load();status('Plan guardado. Las membresías vigentes conservan sus beneficios pactados.');
 });};
 $('member-plan').onchange=()=>{const p=plans.find(p=>p.id===$('member-plan').value);$('member-price').textContent=p?money(p.priceCents)+' / 30 días':'Seleccioná un plan';};
 $('member-activate').onclick=()=>run($('member-activate'),async()=>{
  const p=plans.find(p=>p.id===$('member-plan').value&&p.active),method=$('payment-method').value;if(!selected||!p)throw Error('Seleccioná un plan habilitado.');
  const signature=JSON.stringify([selected.id,p.id,p.priceCents,method]);if(paymentAttempt?.signature!==signature)paymentAttempt={signature,id:crypto.randomUUID()};
  if(!confirm('¿Confirmar que recibiste '+money(p.priceCents)+' por '+p.name+'? Registra el cobro del Club; no lo ingresa en Caja automáticamente.'))return;
  const d=await api('club-activate',{id:selected.id,planId:p.id,expectedCents:p.priceCents,method,requestId:paymentAttempt.id,confirm:true});paymentAttempt=null;await updateSelected(d);status('Membresía guardada. No se duplicó ningún cobro de Caja.');
 });
 $('member-cancel').onclick=()=>run($('member-cancel'),async()=>{if(!selected||!confirm('¿Cancelar el acceso a beneficios desde ahora? No reintegra el importe pagado.'))return;await updateSelected(await api('club-cancel',{id:selected.id,confirm:true}));status('Membresía cancelada.');});
 $('close-member').onclick=()=>{$('member-editor').hidden=true;selected=null;paymentAttempt=null;};
 $('member-history').onclick=()=>run($('member-history'),async()=>{if(!selected)return;const out=$('ledger');out.replaceChildren();const d=await api('club-history',{id:selected.id});for(const v of d.items)out.append(el('p',new Date(v.at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'})+' · '+(v.type==='payment'?'Cobro '+money(v.amountCents)+' · '+v.method:v.label+' · Costo '+money(v.costCents))));if(!d.items.length)out.append(el('p','Sin movimientos.'));if(d.limited)out.append(el('small','Consulta limitada a 100 registros.'));});
 return {load:()=>load().catch(e=>status(e.message))};
}
