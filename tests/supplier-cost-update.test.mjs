import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSupplierCostUpdate,planPricePins,prepareSupplierUpdate} from '../netlify/functions/lib/supplier-cost-update.mjs';
import {calculateProductSalePrice,getEffectiveUnitCost,calculateWholeCakePricing} from '../shared/pricing-core.mjs';
const at=new Date('2026-12-02T15:00:00Z');
const material={unidad:'gr',proveedorPresentacionCantidad:1,proveedorPresentacionUnidad:'kg',proveedorPresentacionFuente:'manual',proveedorPrecioActual:10000,proveedorCostoUnitarioActual:10,costoReferenciaProveedorUnitario:10,lotes:[{costoUnitario:8}],historialPreciosProveedor:[{precioNuevo:10000}]};
const observe=price=>({price,packageQuantity:1000,packageUnit:'gr',source:'json-ld',host:'example.org'});
test('increase and decrease update the effective unit cost and preserve lots',()=>{
 for(const [price,kind] of [[12000,'increase'],[8000,'decrease']]){
  const u=buildSupplierCostUpdate(material,observe(price),at);
  assert.equal(u.kind,kind);assert.equal(getEffectiveUnitCost({...material,...u.fields}),price/1000);
  assert.equal(u.fields.historialPreciosProveedor.length,2);
  assert.equal(u.fields.historialPreciosProveedor[0].origen,'consulta_automatica');
  assert.equal(u.fields.proveedorPresentacionFuente,'manual');
  assert.ok(!('lotes' in u.fields));
 }
});
test('unchanged price does not append history',()=>{
 const u=buildSupplierCostUpdate(material,observe(10000),at);
 assert.equal(u.changed,false);assert.ok(!('historialPreciosProveedor' in u.fields));
});
test('reject wrong package, invalid price and incompatible units',()=>{
 for(const detection of [{...observe(12000),packageQuantity:500},{...observe(12000),packageUnit:'ml'},observe(0),observe(NaN)])assert.throws(()=>buildSupplierCostUpdate(material,detection,at));
});
test('manual sale prices remain untouched; previous suggested price is pinned when it would change',()=>{
 const recipe={ingredientes:[{idMateriaPrima:'a',cantidad:100}],rendimiento:1,porcionesTortaEntera:4};
 const materials=new Map([['a',material]]);
 const fields=buildSupplierCostUpdate(material,observe(12000),at).fields;
 const pins=planPricePins([{id:'auto',data:recipe},{id:'manual',data:{...recipe,precioVentaManual:2000}}],materials,'a',fields,100);
 assert.deepEqual(pins,[{id:'auto',fields:{precioVentaManual:2000}}]);
 const previous=calculateProductSalePrice(recipe,materials,100);
 const next=calculateProductSalePrice({...recipe,...pins[0].fields},new Map([['a',{...material,...fields}]]),100);
 assert.equal(next.price,previous.price);assert.equal(next.suggestedPrice,2400);
 assert.equal(calculateWholeCakePricing({unitPrice:next.price,portions:4}).currentPrice,6000);
});
test('an unpriced recipe is not automatically assigned a new sale price',()=>{
 const empty={unidad:'gr',proveedorPresentacionCantidad:1,proveedorPresentacionUnidad:'kg'};
 const fields=buildSupplierCostUpdate(empty,observe(12000),at).fields;
 assert.throws(()=>planPricePins([{id:'r',data:{ingredientes:[{idMateriaPrima:'a',cantidad:100}]}}],new Map([['a',empty]]),'a',fields,100));
});
test('preparation reads related recipes and configuration before returning write plan',async()=>{
 const recipe={ingredientes:[{idMateriaPrima:'a',cantidad:100},{idMateriaPrima:'b',cantidad:1}],rendimiento:1};
 const db={collection:name=>({name,doc:id=>({name,id})})};
 const tx={get:async ref=>ref.name==='recetas'?{docs:[{id:'r',data:()=>recipe}]}:ref.name==='config'?{data:()=>({margenGlobal:100})}:{exists:true,id:'b',data:()=>({lotes:[{costoUnitario:100}]})}};
 const update=await prepareSupplierUpdate(tx,db,'a',material,observe(12000),at);
 assert.deepEqual(update.pins,[{id:'r',fields:{precioVentaManual:2200}}]);
});
