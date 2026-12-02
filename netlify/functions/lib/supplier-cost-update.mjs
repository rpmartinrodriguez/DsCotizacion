import {calculateProductSalePrice, getEffectiveUnitCost, normalizeManualSalePrice} from '../../../shared/pricing-core.mjs';

const units = {
  gr: ['mass',1], kg: ['mass',1000], ml: ['volume',1], cc: ['volume',1], l: ['volume',1000], unidad: ['unit',1]
};
export function normalizeUnit(value) {
  const u = String(value || '').toLowerCase().trim();
  if (['g','gr','grs','gramo','gramos'].includes(u)) return 'gr';
  if (['kg','kilo','kilos','kilogramo','kilogramos'].includes(u)) return 'kg';
  if (['l','lt','lts','litro','litros'].includes(u)) return 'l';
  if (['u','un','uni','unidad','unidades'].includes(u)) return 'unidad';
  return ['ml','cc'].includes(u) ? u : '';
}
const positive = n => Number.isFinite(Number(n)) && Number(n)>0 ? Number(n) : 0;
const equal = (a,b) => Math.abs(a-b) <= Math.max(1e-9, Math.abs(a)*1e-9, Math.abs(b)*1e-9);
function convert(q, from, to) {
  const a=units[normalizeUnit(from)], b=units[normalizeUnit(to)];
  if(!positive(q)||!a||!b||a[0]!==b[0]) throw Error('Presentación incompatible con la unidad de costeo.');
  return Number(q)*a[1]/b[1];
}
export function buildSupplierCostUpdate(data, observed, at) {
  const next=positive(observed.price);
  if(!next||next>=1e9) throw Error('Precio de proveedor inválido.');
  const configuredQty=positive(data.proveedorPresentacionCantidad), configuredUnit=normalizeUnit(data.proveedorPresentacionUnidad);
  const detectedQty=positive(observed.packageQuantity), detectedUnit=normalizeUnit(observed.packageUnit);
  const legacyQty=positive(data.proveedorCantidad), base=normalizeUnit(data.unidad);
  if(Boolean(configuredQty)!==Boolean(configuredUnit)||Boolean(detectedQty)!==Boolean(detectedUnit)) throw Error('Presentación incompleta.');
  if(configuredQty&&detectedQty&&!equal(convert(detectedQty,detectedUnit,configuredUnit),configuredQty)) throw Error('La presentación detectada difiere de la configurada.');
  const qty=configuredQty||detectedQty||legacyQty, unit=configuredUnit||detectedUnit||base;
  const providerQuantity=convert(qty,unit,base), cost=next/providerQuantity;
  if(!positive(cost)) throw Error('Costo unitario inválido.');
  const before=positive(data.proveedorPrecioActual), oldUnit=positive(data.proveedorCostoUnitarioActual)||positive(data.costoReferenciaProveedorUnitario);
  const variation=oldUnit?(cost-oldUnit)/oldUnit*100:null;
  const changed=!equal(before,next)||!equal(oldUnit,cost)||!positive(data.proveedorCostoUnitarioActual)||!positive(data.costoReferenciaProveedorUnitario)||!equal(positive(data.costoReferenciaProveedorUnitario),cost);
  const kind=before&&next-before>=.01?'increase':before&&before-next>=.01?'decrease':'same';
  const source=data.proveedorPresentacionFuente==='manual'&&configuredQty?'manual':detectedQty?'detectada':configuredQty?'guardada':'legacy';
  const metadata={proveedorPresentacionCantidad:qty,proveedorPresentacionUnidad:unit,proveedorPresentacionFuente:source,proveedorCantidadBase:providerQuantity,proveedorUltimaConsulta:at,proveedorUltimaFuente:observed.source||'',proveedorUltimoHost:observed.host||'',proveedorTituloDetectado:observed.title||''};
  const history=Array.isArray(data.historialPreciosProveedor)?data.historialPreciosProveedor:[];
  const entry={precioAnterior:before||null,precioNuevo:next,variacionPct:variation,presentacionCantidad:qty,presentacionUnidad:unit,cantidadProveedorBase:providerQuantity,unidad:data.unidad||'',costoUnitarioAnterior:oldUnit||null,costoUnitarioDetectado:cost,proveedorHost:observed.host||'',fuente:observed.source||'',fecha:at,origen:'consulta_automatica'};
  const fields={...metadata,proveedorPrecioActual:next,proveedorCostoUnitarioActual:cost,costoReferenciaProveedorUnitario:cost,...(changed?{proveedorPrecioAnterior:before||null,proveedorCostoUnitarioAnterior:oldUnit||null,proveedorVariacionPct:variation,historialPreciosProveedor:[entry,...history].slice(0,60)}:{})};
  return {fields,before,next,kind,variation:kind==='increase'?(next-before)/before*100:null,changed,qty,unit};
}

export function planPricePins(recipes, materials, materialId, fields, globalMargin) {
  const original=materials.get(materialId);
  if(!original) throw Error('Materia prima inexistente.');
  const updated=new Map(materials);
  updated.set(materialId,{...original,...fields});
  const pins=[];
  if(equal(getEffectiveUnitCost(original),getEffectiveUnitCost(updated.get(materialId)))) return pins;
  for(const {id,data} of recipes) {
    if(normalizeManualSalePrice(data.precioVentaManual)!==null) continue;
    if(!Array.isArray(data.ingredientes)||!data.ingredientes.some(i=>i.idMateriaPrima===materialId)) continue;
    const previous=calculateProductSalePrice(data,materials,globalMargin).price;
    const next=calculateProductSalePrice(data,updated,globalMargin).price;
    if(equal(previous,next)) continue;
    if(!normalizeManualSalePrice(previous)) throw Error('Una receta vinculada no tiene precio comercial previo válido.');
    pins.push({id,fields:{precioVentaManual:previous}});
  }
  return pins;
}

// All reads happen before writes; cost, price pins and checkpoint commit together.
export async function prepareSupplierUpdate(tx,db,materialId,data,observed,at) {
  const update=buildSupplierCostUpdate(data,observed,at);
  const pins=[];
  if(!equal(getEffectiveUnitCost(data),getEffectiveUnitCost({...data,...update.fields}))) {
    const recipeSnap=await tx.get(db.collection('recetas'));
    const recipes=recipeSnap.docs.map(d=>({id:d.id,data:d.data()})).filter(r=>Array.isArray(r.data.ingredientes)&&r.data.ingredientes.some(i=>i.idMateriaPrima===materialId)&&normalizeManualSalePrice(r.data.precioVentaManual)===null);
    if(recipes.length) {
      const config=(await tx.get(db.collection('config').doc('mostrador'))).data()||{};
      const materialIds=[...new Set(recipes.flatMap(r=>r.data.ingredientes.map(i=>i.idMateriaPrima)).filter(id=>id&&id!==materialId))];
      const materials=new Map([[materialId,data]]);
      // Bound parallel reads within one transaction; never infer missing costs.
      for(let i=0;i<materialIds.length;i+=10) {
        const docs=await Promise.all(materialIds.slice(i,i+10).map(id=>tx.get(db.collection('materiasPrimas').doc(id))));
        for(const d of docs) {
          if(!d.exists) throw Error('Una receta vinculada contiene una materia prima inexistente.');
          materials.set(d.id,d.data());
        }
      }
      pins.push(...planPricePins(recipes,materials,materialId,update.fields,Number(config.margenGlobal)||0));
    }
  }
  return {...update,pins};
}
