import {randomBytes} from 'node:crypto';
import {Timestamp} from './firebase-rest.mjs';
import {calculateProductSalePrice,calculateWholeCakePricing} from '../../../shared/pricing-core.mjs';
import {makeCheckout,toCents} from '../../../shared/pos-checkout-core.mjs';
import {eligibleReward,rewardDiscountCents,balanceAfterReversal} from '../../../shared/loyalty-reward.mjs';
import {programSettings,earned,movementStamps} from './fidelizacion-program.mjs';
import {hash} from './push-admin.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s);
const memberKey=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const count=m=>Number.isSafeInteger(m?.purchaseCount)&&m.purchaseCount>=0?m.purchaseCount:0;
const stamps=m=>Number.isSafeInteger(m?.stamps)&&m.stamps>=0?m.stamps:0;
const money=n=>Number.isFinite(n)&&n>=0&&n<=100000000&&Math.abs(n*100-Math.round(n*100))<.001;
export async function rewardCheckout({db,origin,uid,profile,members,movements,settingsRef,body}){
 const {saleId,cajaId,memberId,productId,items,method,amountCash,amountMP,clientId=null,expectedDiscountCents}=body;
 if(!key(saleId)||saleId.length<10||!key(cajaId)||!memberKey(memberId)||!key(productId)||!Array.isArray(items)||items.length<1||items.length>40||!items.every(i=>i&&key(i.id)&&Number.isInteger(i.cantidad)&&i.cantidad>=1&&i.cantidad<=10000&&money(i.precio)&&['unidad','entera'].includes(i.modoVenta))||!['Efectivo','MercadoPago','Ambos','CuentaCorriente'].includes(method)||!money(amountCash)||!money(amountMP)||(method==='CuentaCorriente'?( !key(clientId)||amountCash!==0||amountMP!==0):clientId!==null)||!Number.isSafeInteger(expectedDiscountCents)||expectedDiscountCents<=0)fail(400,'Revisá los datos del canje.');
 const signature=hash(JSON.stringify({saleId,cajaId,memberId,productId,items:items.map(({id,cantidad,precio,modoVenta})=>({id,cantidad,precio,modoVenta})),method,amountCash,amountMP,clientId,expectedDiscountCents}));
 const saleRef=db.collection('ventasMostrador').doc(saleId),ref=members.doc(memberId),reference='POS-'+saleId.toUpperCase(),movement=movements.doc(hash(origin+'|'+reference));
 return db.runTransaction(async tx=>{
  const saved=(await tx.get(saleRef)).data(),m=(await tx.get(ref)).data(),old=(await tx.get(movement)).data(),p=programSettings((await tx.get(settingsRef)).data());
  if(saved){
   if(saved.loyaltyOrigin!==origin||saved.loyaltySeller!==uid||saved.loyaltyMemberId!==memberId||saved.loyaltyReward?.signature!==signature||saved.loyaltyStatus!=='credited'||!old||old.reversed)fail(409,'La operación ya corresponde a otra venta.');
   return {ventaId:saleId,id:memberId,name:m?.name||'Cliente',stamps:stamps(m),added:movementStamps(old),spent:old.stampsSpent||0,goal:p.goal,reward:p.reward,discount:saved.descuentoFidelizacion,alreadyRegistered:true};
  }
  if(old)fail(409,'Ya existe un movimiento para esa venta.');
  if(!m||m.origin!==origin||m.state!=='registered'||stamps(m)<p.goal||!p.reward||!p.rewardPercent)fail(409,'El premio ya no está disponible. Verificá el saldo y la configuración.');
  const caja=(await tx.get(db.collection('cajas').doc(cajaId))).data();
  if(!caja||caja.estado!=='abierta'||caja.eliminada===true)fail(409,'La caja no está abierta.');
  const config=(await tx.get(db.collection('config').doc('mostrador'))).data()||{};
  const recipes=[],ingredientIds=new Set();
  for(const id of new Set(items.map(i=>i.id))){const r=(await tx.get(db.collection('recetas').doc(id))).data();if(!r)fail(409,'Un producto ya no existe.');recipes.push({...r,id});for(const i of r.ingredientes||[])if(key(i.idMateriaPrima))ingredientIds.add(i.idMateriaPrima);}
  if(ingredientIds.size>180)fail(400,'Demasiados ingredientes para procesar este canje.');
  const ingredients=new Map();
  for(const id of ingredientIds){const raw=(await tx.get(db.collection('materiasPrimas').doc(id))).data();if(raw)ingredients.set(id,raw);}
  const products=recipes.map(r=>{const s=calculateProductSalePrice(r,ingredients,config.margenGlobal||0),w=calculateWholeCakePricing({unitPrice:s.price,portions:r.porcionesTortaEntera,manualPrice:r.precioTortaEnteraManual});return {...r,precioCalculado:s.price,costoBaseCalculado:s.cost,costoUnidadRendimiento:s.recipeUnitCost,unidadesPorVenta:s.unitsPerSale,porcentajeGananciaAplicado:s.marginPercent,porcionesTortaEntera:w.portions,precioTortaEnteraVigente:w.currentPrice};});
  const line=items.find(i=>i.id===productId),product=products.find(i=>i.id===productId);
  if(!line||!product||!eligibleReward(product,line.modoVenta,p))fail(409,'El producto no está incluido en el beneficio.');
  const discountCents=rewardDiscountCents(product.precioCalculado,p.rewardPercent);
  if(discountCents!==expectedDiscountCents)fail(409,'Cambió el importe del premio. Verificá el carrito.');
  const reward={productId,percent:p.rewardPercent,stampsSpent:p.goal,discountCents,label:p.reward,signature};
  // El motor compartido valida precios, stock, caja, cantidades y medio de pago.
  // La llamada anidada usa LA MISMA transacción REST; no abre una segunda.
  const adapter={get:async ref=>{const s=await tx.get(ref);return {...s,exists:()=>s.exists};},set:tx.set,update:tx.update};
  const checkout=makeCheckout({Timestamp,collection:(db,name)=>({name}),doc:(dbOrCollection,name,id)=>id!==undefined?db.collection(name).doc(id):db.collection(dbOrCollection.name).doc(randomBytes(15).toString('hex')),runTransaction:(_db,fn)=>fn(adapter)});
  let savedCheckout;
  try{savedCheckout=await checkout({db,cajaId,items:items.map(i=>({...i,nombre:products.find(p=>p.id===i.id)?.nombreTorta||''})),products,method,amountCash,amountMP,clientId,userId:uid,userName:String(profile.nombre||profile.email||'Mostrador'),operationId:saleId,loyaltyMemberId:memberId,origin,reward,loyaltyCredited:true});}catch(e){fail(409,e.message);}
  const added=earned(savedCheckout.ticket.total,p),balance=stamps(m)-p.goal+added;
  tx.set(movement,{origin,memberId,memberKey:hash(origin+'|'+memberId),reference,amount:savedCheckout.ticket.total,stampsAwarded:added,stampsSpent:p.goal,reward,at:Date.now(),uid,reversed:false,saleId,source:'pos'});
  tx.set(ref,{stamps:balance,purchaseCount:count(m)+1},{merge:true});
  return {ventaId:saleId,id:memberId,name:m.name,stamps:balance,added,spent:p.goal,goal:p.goal,reward:p.reward,discount:discountCents/100};
 });
}
export async function deleteLinkedSale({db,origin,uid,members,movements,body}){
 if(!key(body.saleId)||body.saleId.length<10||!key(body.cajaId)||body.confirm!==true)fail(400,'Confirmá la anulación de la venta.');
 const saleRef=db.collection('ventasMostrador').doc(body.saleId),movement=movements.doc(hash(origin+'|POS-'+body.saleId.toUpperCase())),audit=db.collection('dsLoyaltySaleVoids').doc(hash(origin+'|'+body.saleId));
 return db.runTransaction(async tx=>{
  const s=(await tx.get(saleRef)).data(),previous=(await tx.get(audit)).data();
  if(!s&&previous?.origin===origin&&previous.cajaId===body.cajaId)return {id:previous.memberId,alreadyReversed:true};
  if(!s||s.cajaId!==body.cajaId||s.loyaltyOrigin!==origin||!memberKey(s.loyaltyMemberId))fail(404,'Venta vinculada no encontrada en este entorno.');
  if(!['Efectivo','MercadoPago','Ambos'].includes(s.metodoPago))fail(409,'Los consumos de cuenta corriente requieren una reversión contable específica.');
  const cajaRef=db.collection('cajas').doc(s.cajaId),caja=(await tx.get(cajaRef)).data(),v=(await tx.get(movement)).data(),ref=members.doc(s.loyaltyMemberId),m=(await tx.get(ref)).data();
  if(!caja||!m||m.origin!==origin)fail(409,'Falta la caja o el registro del miembro.');
  if(v&&(v.origin!==origin||v.memberId!==ref.id||v.saleId!==body.saleId))fail(409,'Movimiento incompatible.');
  if(!v&&s.loyaltyStatus==='credited')fail(409,'No se encontró el movimiento acreditado.');
  const active=v&&!v.reversed,added=active?movementStamps(v):0,spent=active&&Number.isSafeInteger(v.stampsSpent)?v.stampsSpent:0;
  if(active&&m.state==='registered'){let balance;try{balance=balanceAfterReversal(stamps(m),added,spent);}catch(e){fail(409,e.message);}if(count(m)<1)fail(409,'Cantidad de compras inconsistente.');tx.set(ref,{stamps:balance,purchaseCount:count(m)-1},{merge:true});}
  if(active)tx.set(movement,{reversed:true,reversedAt:Date.now(),reversedBy:uid},{merge:true});
  const cash=s.metodoPago==='Efectivo'?s.total:s.metodoPago==='Ambos'?s.pagoEfectivo:0,mp=s.metodoPago==='MercadoPago'?s.total:s.metodoPago==='Ambos'?s.pagoMercadoPago:0;
  if(!money(cash)||!money(mp))fail(409,'Importes de caja inválidos.');
  tx.set(cajaRef,{totalEfectivo:(Number(caja.totalEfectivo)||0)-cash,totalMercadoPago:(Number(caja.totalMercadoPago)||0)-mp},{merge:true});
  tx.set(audit,{origin,cajaId:s.cajaId,memberId:ref.id,saleId:body.saleId,total:s.total,added,spent,uid,at:Date.now()});
  tx.delete(saleRef);
  return {id:ref.id,added,spent};
 });
}
