// Presentation only. Existing forms, handlers and IDs remain mounted.
const sections={
 summary:{name:'Resumen',description:'Indicadores y tareas pendientes del programa.',icon:'dashboard',group:'Gestión'},
 clients:{name:'Clientes',description:'Registro, datos, compras, historial y QR de clientes.',icon:'users',group:'Gestión'},
 purchases:{name:'Compras y sellos',description:'Registrá compras y consultá los movimientos por DNI.',icon:'stamp',group:'Gestión',parent:'clients'},
 qr:{name:'QR de registro',description:'Cartel permanente para registrar clientes nuevos.',icon:'qr',group:'Gestión',parent:'clients'},
 wallet:{name:'Wallets',description:'Tarjetas digitales, diseño, sincronización y cercanía.',icon:'wallet',group:'Gestión'},
 settings:{name:'Reglas y premios',description:'Objetivos de sellos y reglas del programa.',icon:'stamp',group:'Gestión',parent:'wallet'},
 club:{name:'Club Dulce Sall',description:'Planes, socios, suscripciones, finanzas y Mercado Pago.',icon:'crown',group:'Gestión'},
 push:{name:'Notificaciones',description:'Envíos inmediatos, avisos individuales e historial.',icon:'bell',group:'Comunicación'},
 campaigns:{name:'Campañas',description:'Promociones programadas, cupones y seguimiento.',icon:'bell',group:'Comunicación'}
};
const paths={
 dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
 stamp:'M7 13h10a4 4 0 0 1 4 4v2H3v-2a4 4 0 0 1 4-4 M5 22h14 M9 13c0-3-2-4-2-7a5 5 0 0 1 10 0c0 3-2 4-2 7',
 crown:'M2 7l5 5 5-8 5 8 5-5-3 12H5z M5 22h14',
 bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
 qr:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h3v3h-3z M21 14v3 M14 21h3 M21 21v-2',
 wallet:'M20 8V5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h15v-4 M3 8h17 M16 12h6v5h-6a2.5 2.5 0 0 1 0-5z',
 settings:'M4 7h16 M4 12h16 M4 17h16 M8 4v6 M16 9v6 M10 14v6',
 arrow:'M9 18l6-6-6-6',refresh:'M20 7v5h-5 M4 17v-5h5 M5 8a8 8 0 0 1 14-2l1 2 M19 16a8 8 0 0 1-14 2l-1-2',
 download:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',print:'M6 8V3h12v5 M6 17H3V8h18v9h-3 M6 14h12v7H6z',
 copy:'M8 8h13v13H8z M16 8V3H3v13h5',plus:'M12 5v14 M5 12h14',search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
 check:'M5 12l4 4L19 6',send:'M3 3l18 9-18 9 4-9z M7 12h14',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2'
};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
function icon(name){const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('fill','none');s.setAttribute('stroke','currentColor');s.setAttribute('stroke-width','1.65');s.setAttribute('stroke-linecap','round');s.setAttribute('stroke-linejoin','round');s.setAttribute('aria-hidden','true');s.classList.add('lw-icon');p.setAttribute('d',paths[name]||paths.arrow);s.append(p);return s;}
function fold(target,title,description,open=false){
 if(!target)return null;
 const d=el('details','lw-fold'),s=el('summary','lw-fold-summary'),t=el('span','lw-fold-text');t.append(el('strong','',title),el('small','',description));s.append(t,icon('arrow'));d.append(s);d.open=open;target.before(d);d.append(target);target.classList.add('lw-fold-content');return d;
}
export function setupLoyaltyWorkspace(root,panes,onNavigate){
 const nav=root.querySelector('.loyal-tabs'),buttons=new Map([...nav.querySelectorAll('[data-loyal-tab]')].map(b=>[b.dataset.loyalTab,b]));
 const side=el('aside','lw-sidebar');nav.before(side);side.append(nav);nav.replaceChildren();nav.append(el('div','lw-nav-caption','FIDELIZACIÓN'));
 for(const group of [...new Set(Object.values(sections).map(s=>s.group))]){
  const g=el('div','lw-nav-group');g.append(el('div','lw-nav-label',group));
  for(const [key,s] of Object.entries(sections)){if(s.group!==group||s.parent)continue;const b=buttons.get(key);if(!b)continue;b.replaceChildren(icon(s.icon),el('span','',s.name),icon('arrow'));b.onclick=()=>onNavigate(key);if(s.child)b.classList.add('lw-nav-child');g.append(b);}nav.append(g);
 }
 const mobile=el('div','lw-mobile-nav'),label=el('label','','Sección'),select=el('select','');select.id='loyal-workspace-section';label.htmlFor=select.id;for(const [key,s] of Object.entries(sections)){if(s.parent)continue;const option=el('option','',s.name);option.value=key;select.append(option);}select.onchange=()=>onNavigate(select.value);mobile.append(label,select);side.append(mobile);
 for(const [key,s] of Object.entries(sections)){const p=root.querySelector('[data-loyal-pane="'+key+'"]');if(!p)continue;const head=el('header','lw-pane-head'),mark=el('span','lw-pane-icon');mark.append(icon(s.icon));const text=el('div','');text.append(el('p','lw-breadcrumb',s.group),el('h2','',s.name),el('p','lw-pane-description',s.description));head.append(mark,text);p.prepend(head);}
 const overview=document.getElementById('loyal-overview'),shortcut=overview?.querySelector('.loyal-qr-shortcut');
 const actions=el('section','loyal-panel lw-quick-actions'),title=el('h2','','¿Qué querés hacer?');actions.append(title);
 const grid=el('div','lw-quick-grid');
 for(const [key,title,description] of [['clients','Buscar cliente','Consultar tarjeta y datos'],['purchases','Registrar compra','Sumar sellos por DNI'],['campaigns','Crear campaña','Promociones y cupones'],['qr','Imprimir QR','Cartel de inscripción']]){
  const b=key==='qr'&&shortcut?shortcut:el('button','');b.type='button';b.className='lw-quick-action';const text=el('span','lw-quick-text');text.append(el('strong','',title),el('small','',description));b.replaceChildren(icon(sections[key].icon),text,icon('arrow'));b.onclick=()=>onNavigate(key);grid.append(b);
 }
 actions.append(grid);overview?.after(actions);
 const wallet=panes.wallet[0],bulk=wallet.querySelector('.loyal-bulk-sync');
 const settings=panes.settings[0];wallet.querySelector('#loyal-config').after(bulk);
 fold(wallet.querySelector('.loyal-google-panel'),'Google Wallet','Conexión, plantilla y diseño de las tarjetas Android.');
 fold(wallet.querySelector('.loyal-apple-panel'),'Apple Wallet','Certificados y configuración de tarjetas iPhone.');
 const location=panes.wallet.find(p=>p.id==='loyal-location');fold(location,'Avisos por cercanía','Ubicación del comercio y comprobación de avisos.');
 const push=panes.push[0],campaign=push.querySelector('#loyal-campaign-form');
 const steps=[...campaign.querySelectorAll(':scope > .loyal-subsection')];steps.forEach((step,i)=>{step.classList.add('lw-campaign-step');const h=step.querySelector('h3');if(h){h.textContent=h.textContent.replace(/^\d+\.\s*/,'');const n=el('span','lw-step-number',String(i+1));h.prepend(n);}});
 const marketing=panes.campaigns[0].querySelector('#loyal-marketing-kind')?.closest('.loyal-subsection');
 fold(marketing,'Programar promoción o crear cupón','Usá la selección y el mensaje de los pasos anteriores.',true);
 const campaigns=panes.campaigns[0].querySelector('#loyal-marketing-list')?.closest('.loyal-subsection');
 const history=push.querySelector('#loyal-push-history')?.closest('.loyal-subsection');
 fold(campaigns,'Campañas y cupones','Consultá fechas, destinatarios y resultados.');
 fold(history,'Historial de envíos','Revisá los últimos intentos de notificación.');
 fold(settings.querySelector('.loyal-preview-section'),'Vista previa de tarjeta','Comprobá el diseño y las reglas de sellos.');
 const buttonIcons={'loyal-download':'download','loyal-print':'print','loyal-copy':'copy','loyal-invite':'refresh','loyal-wallet-bulk-start':'refresh','loyal-wallet-check':'check','loyal-campaign-submit':'send','loyal-marketing-create':'clock','loyal-push-select':'check','loyal-reload':'refresh'};
 for(const [id,name] of Object.entries(buttonIcons)){const b=document.getElementById(id);if(b)b.prepend(icon(name));}
 for(const [parent,keys] of [['clients',['clients','purchases','qr']],['wallet',['wallet','settings']]]){
  for(const key of keys){const pane=root.querySelector('[data-loyal-pane="'+key+'"]');const sub=el('nav','lw-section-tabs');
   sub.setAttribute('aria-label',parent==='clients'?'Gestión de clientes':'Gestión de Wallets');
   for(const k of keys){const b=el('button','',k==='clients'?'Listado de clientes':k==='wallet'?'Tarjetas y sincronización':sections[k].name);b.type='button';b.dataset.sectionTab=k;b.setAttribute('aria-pressed',String(k===key));b.onclick=()=>onNavigate(k);sub.append(b);}
   pane.querySelector('.lw-pane-head').after(sub);
  }
 }
 return {select(key){const main=sections[key]?.parent||key;select.value=main;for(const b of nav.querySelectorAll('[data-loyal-tab]')){b.classList.toggle('active',b.dataset.loyalTab===main);b.setAttribute('aria-pressed',String(b.dataset.loyalTab===main));}}};
}
