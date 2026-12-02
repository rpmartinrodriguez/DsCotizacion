// Local drafts and cross-sell suggestions. No checkout writes.
export function setupPOSParking({state,modalCobro,parkedPanel,recoverPending,parkBtn,resumeBtn,suggestion,formatMoneda,agregarProductoAlCarrito,renderizarCarrito,actualizarMobileBarVisibility,setMobilePOSPanel}){
let parkingKey='',parked=[],parkedStorageError=false;
    const parkingDialog=document.createElement('dialog');parkingDialog.className='ds-tools-dialog';
    parkingDialog.innerHTML='<div class="ds-tools-head"><h2>Ventas en espera</h2><button type="button" data-close aria-label="Cerrar">×</button></div><div class="ds-tools-body"><p class="ds-tools-muted">Borradores de esta caja y dispositivo. No descuentan stock ni registran cobros.</p><div data-list class="ds-tools-results"></div></div>';
    document.body.append(parkingDialog);parkingDialog.querySelector('[data-close]').onclick=()=>parkingDialog.close();
    const saveParked=next=>{if(!parkingKey||parkedStorageError)return false;try{localStorage.setItem(parkingKey,JSON.stringify(next));parked=next;return true;}catch{alert('No se pudo guardar el borrador. El carrito sigue intacto.');return false;}};
    const loadParked=()=>{
        const next=state.cajaActiva?.id&&state.currentUser?.uid?'ds-pos-parked:'+state.currentUser.uid+':'+state.cajaActiva.id:'';
        if(next===parkingKey)return;parkingKey=next;parked=[];parkedStorageError=false;
        if(next)try{const raw=JSON.parse(localStorage.getItem(next)||'[]');if(!Array.isArray(raw))throw Error('invalid');parked=raw.filter(x=>x&&Array.isArray(x.items)&&typeof x.id==='string');}catch{parkedStorageError=true;console.warn('No se pudo cargar la lista de ventas en espera.');}
    };
    const safeToPark=()=>Boolean(state.cajaActiva&&state.currentUser&&!state.checkoutInProgress&&!state.pendingCheckout&&!modalCobro?.classList.contains('visible'));
    const renderSmartTools=()=>{
        loadParked();parkedPanel.hidden=!state.cajaActiva;recoverPending.hidden=!state.pendingCheckout;parkBtn.disabled=!state.carritoActual.length||!safeToPark()||parkedStorageError||parked.length>=20;resumeBtn.disabled=!parked.length;resumeBtn.textContent='Ventas en espera ('+parked.length+')';
        suggestion.replaceChildren();suggestion.hidden=true;
        if(!state.carritoActual.length||!safeToPark())return;
        const coffee=p=>/\b(caf[eé]|espresso|cappuccino|latte|americano)\b/i.test(p||'');
        const pastry=p=>/torta|porci[oó]n|pasteler[ií]a|alfajor|brownie|cheesecake|rogel|medialuna|bud[ií]n|chocotorta/i.test(p||'');
        const hasCoffee=state.carritoActual.some(x=>coffee(x.nombre)),hasPastry=state.carritoActual.some(x=>pastry(x.nombre)||pastry(state.productosDisponibles.find(p=>p.id===x.id)?.categoria));
        if(hasCoffee===hasPastry)return;
        const suggested=state.productosDisponibles.find(p=>p.precioCalculado>0&&!state.carritoActual.some(x=>x.id===p.id)&&(hasPastry?coffee(p.nombreTorta):pastry(p.nombreTorta)||pastry(p.categoria)));
        if(!suggested)return;
        const label=document.createElement('span');label.textContent='Sugerencia: '+suggested.nombreTorta+' · '+formatMoneda(suggested.precioCalculado);
        const add=document.createElement('button');add.type='button';add.textContent='+ Agregar';add.className='btn-secondary';add.onclick=()=>{if(safeToPark())agregarProductoAlCarrito(suggested,1);};
        suggestion.append(label,add);suggestion.hidden=false;
    };
    const parkCurrent=()=>{
        if(!safeToPark()||!state.carritoActual.length||parked.length>=20)return;
        const record={id:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8),at:Date.now(),items:state.carritoActual.map(x=>({...x})),clientId:state.cuentaCorrienteClienteId||null,loyaltyMemberId:state.loyalty.selected()};
        if(!saveParked([...parked,record]))return;
        state.loyalty.reset();state.carritoActual=[];state.cuentaCorrienteClienteId=null;renderizarCarrito();actualizarMobileBarVisibility();setMobilePOSPanel('productos');
    };
    const renderParking=()=>{
        const list=parkingDialog.querySelector('[data-list]');list.replaceChildren();
        if(!parked.length){list.textContent='No hay ventas en espera.';return;}
        for(const draft of parked){
            const row=document.createElement('article');row.className='ds-tools-notice';
            const name=document.createElement('strong');name.textContent=new Date(draft.at).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})+' · '+draft.items.map(x=>x.cantidad+'× '+x.nombre).join(', ');
            const amount=document.createElement('p');amount.textContent='Importe al guardar: '+formatMoneda(draft.items.reduce((s,x)=>s+Number(x.precio)*Number(x.cantidad),0));
            const restore=document.createElement('button');restore.type='button';restore.className='btn-primary';restore.textContent='Recuperar venta';
            restore.onclick=()=>{
                if(!safeToPark()||state.carritoActual.length){alert('Finalizá o poné en espera el carrito actual antes de recuperar otro.');return;}
                if(draft.clientId&&!state.currentAccount.currentById(draft.clientId)){alert('La cuenta corriente ya no está disponible. Revisá antes de recuperar.');return;}
                const items=[];let changed=false;
                for(const old of draft.items){
                    const product=state.productosDisponibles.find(p=>p.id===old.id),whole=old.modoVenta==='entera';
                    if(!product||!(Number(old.cantidad)>0)||!(Number(whole?product.precioTortaEnteraVigente:product.precioCalculado)>0)){alert('Uno de los productos ya no está disponible. El borrador sigue guardado.');return;}
                    const price=Number(whole?product.precioTortaEnteraVigente:product.precioCalculado);
                    if(price!==Number(old.precio)||Number(old.unidadesPorVenta)!==Number(product.unidadesPorVenta)||Number(old.porcionesTortaEntera)!==Number(product.porcionesTortaEntera))changed=true;
                    items.push({...old,nombre:product.nombreTorta,precio:price,precioUnidadVenta:product.precioCalculado,precioTortaEntera:product.precioTortaEnteraVigente||null,unidadesPorVenta:product.unidadesPorVenta,porcionesTortaEntera:product.porcionesTortaEntera||null});
                }
                if(changed&&!confirm('Cambió un precio o presentación. ¿Recuperar con los valores vigentes?'))return;
                if(!saveParked(parked.filter(x=>x.id!==draft.id)))return;
                state.carritoActual=items;state.cuentaCorrienteClienteId=draft.clientId||null;void state.loyalty.restore(draft.loyaltyMemberId);parkingDialog.close();renderizarCarrito();actualizarMobileBarVisibility();
            };
            const discard=document.createElement('button');discard.type='button';discard.className='btn-secondary';discard.textContent='Descartar borrador';discard.onclick=()=>{if(confirm('¿Eliminar esta venta en espera? No afecta ventas registradas.')&&saveParked(parked.filter(x=>x.id!==draft.id))){renderParking();renderSmartTools();}};
            row.append(name,amount);if(draft.loyaltyMemberId){const memberHint=document.createElement('small');memberHint.textContent='Miembro de fidelización vinculado';row.append(memberHint);}row.append(restore,discard);list.append(row);
        }
    };
    parkBtn.onclick=parkCurrent;resumeBtn.onclick=()=>{if(safeToPark()){renderParking();parkingDialog.showModal();}};


return {renderSmartTools,safeToPark,parkCurrent,hasDrafts:()=>parked.length>0};
}
