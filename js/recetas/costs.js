import {getEffectiveUnitCost} from '../core/pricing.js';
export function setupRecipeCosts(getMaterials){
    const formatearCosto = (valor, decimales = 2) =>
        '$' + Number(valor || 0).toLocaleString('es-AR', {
            minimumFractionDigits: 2, maximumFractionDigits: decimales
        });

    const detalleCostoIngrediente = ingrediente => {
        const materia = getMaterials().find(mp => mp.id === ingrediente.idMateriaPrima);
        const costoUnitario = materia ? getEffectiveUnitCost(materia) : 0;
        return {
            costoUnitario,
            costoCantidad: costoUnitario * (Number(ingrediente.cantidad) || 0),
            tieneCosto: !!materia && Number.isFinite(costoUnitario) && costoUnitario > 0
        };
    };

    const calcularCostoTotalReceta = recetaData =>
        (recetaData.ingredientes || []).reduce(
            (total, ing) => total + detalleCostoIngrediente(ing).costoCantidad, 0
        );


return {formatearCosto,detalleCostoIngrediente,calcularCostoTotalReceta};
}
