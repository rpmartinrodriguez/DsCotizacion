import {
    collection, doc, runTransaction, Timestamp
} from "https://www.gstatic.com/firebasejs/9.15.0/firebase-firestore.js";

const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
export const toCents = value => Math.round(number(value) * 100);
export const fromCents = cents => number(cents) / 100;

const sortedLotsAfterSale = (lots, quantity) => {
    let remaining = quantity;
    const sorted = (Array.isArray(lots) ? lots : [])
        .map(lot => ({ ...lot }))
        .sort((a, b) => {
            const aTime = new Date(a.fechaVto || '9999-12-31').getTime();
            const bTime = new Date(b.fechaVto || '9999-12-31').getTime();
            return (Number.isFinite(aTime) ? aTime : Infinity)
                - (Number.isFinite(bTime) ? bTime : Infinity);
        });

    const updated = [];
    for (const lot of sorted) {
        const existing = Math.max(0, number(lot.cantidad));
        const deducted = Math.min(existing, remaining);
        remaining -= deducted;
        if (existing - deducted > 0) updated.push({ ...lot, cantidad: existing - deducted });
    }
    return updated;
};

export const savePOSCheckout = async ({
    db,
    cajaId,
    items,
    products,
    method,
    amountCash = 0,
    amountMP = 0,
    clientId = null,
    userId,
    userName,
    operationId = null,
    loyaltyMemberId = null
}) => {
    if (!cajaId || !Array.isArray(items) || !items.length || !userId) {
        throw new Error('Faltan datos para guardar la venta.');
    }

    if(loyaltyMemberId!==null&&!/^[a-f0-9]{64}$/.test(loyaltyMemberId))throw new Error('Cliente de fidelización inválido.');
    const isPrepaid = method === 'CuentaCorriente';
    if (isPrepaid !== Boolean(clientId)) {
        throw new Error('La forma de pago no coincide con la cuenta del cliente.');
    }

    const productsById = new Map((products || []).map(product => [String(product.id), product]));
    const lines = items.map(item => {
        const quantity = Number(item.cantidad);
        const price = Number(item.precio);
        const product = productsById.get(String(item.id));
        if (!product || !Number.isInteger(quantity) || quantity < 1
            || !Number.isFinite(price) || price < 0) {
            throw new Error('El carrito contiene cantidades o precios inválidos.');
        }

        const mode = item.modoVenta === 'entera' ? 'entera' : 'unidad';
        const saleUnits = Math.max(1, Math.floor(number(product.unidadesPorVenta) || 1));
        const wholePortions = Number.isInteger(Number(product.porcionesTortaEntera))
            ? Number(product.porcionesTortaEntera)
            : null;
        const physicalUnitsPerSale = mode === 'entera'
            ? wholePortions
            : saleUnits;

        if (!Number.isInteger(physicalUnitsPerSale) || physicalUnitsPerSale < 1) {
            throw new Error('La presentación de venta no tiene una equivalencia física válida.');
        }
        if (mode === 'entera') {
            const wholePrice = Number(product.precioTortaEnteraVigente);
            if (!wholePortions || wholePortions < 2 || !Number.isFinite(wholePrice) || wholePrice <= 0) {
                throw new Error('La torta entera ya no está configurada. Volvé a cargar el producto.');
            }
            if (Math.abs(price - wholePrice) > 0.01) {
                throw new Error('Cambió el precio de la torta entera. Quitá el producto y volvé a agregarlo.');
            }
        } else if (Math.abs(price - Number(product.precioCalculado)) > 0.01) {
            throw new Error('Cambió el precio del producto. Quitalo y volvé a agregarlo.');
        }

        const recipePhysicalUnitCost = Math.max(
            0,
            number(product.costoUnidadRendimiento)
                || (number(product.costoBaseCalculado) / saleUnits)
        );
        const saleCost = recipePhysicalUnitCost * physicalUnitsPerSale;
        const physicalQuantity = physicalUnitsPerSale * quantity;
        const revenue = Math.round(price * quantity * 100) / 100;
        const totalCost = saleCost * quantity;
        const profit = revenue - totalCost;

        return {
            id: String(item.id),
            nombre: String(item.nombre || product.nombreTorta || ''),
            precio: price,
            cantidad: quantity,
            modoVenta: mode,
            presentacionVenta: String(product.presentacionVenta || ''),
            unidadesPorVenta: saleUnits,
            porcionesTortaEntera: wholePortions,
            unidadesFisicasPorVenta: physicalUnitsPerSale,
            cantidadFisica: physicalQuantity,
            costoUnidadFisica: recipePhysicalUnitCost,
            costoUnitarioVenta: saleCost,
            costoTotalVenta: totalCost,
            utilidadBrutaVenta: profit,
            margenBrutoVentaPct: revenue > 0 ? profit / revenue * 100 : 0,
            porcentajeGananciaAplicado: number(product.porcentajeGananciaAplicado),
            costoSnapshotVersion: 2
        };
    });

    const total = Math.round(lines.reduce((sum, line) => sum + line.precio * line.cantidad, 0) * 100) / 100;
    const cents = toCents(total);
    if (cents <= 0) throw new Error('El importe de la venta debe ser mayor a cero.');
    if (!isPrepaid && Math.abs(toCents(amountCash + amountMP) - cents) > 1) {
        throw new Error('Los medios de pago no suman el total de la venta.');
    }

    // Se mantiene el mismo ID ante reintentos por respuestas de red ambiguas.
    const saleRef = operationId
        ? doc(db, 'ventasMostrador', operationId)
        : doc(collection(db, 'ventasMostrador'));
    const movementRef = isPrepaid ? doc(db, 'ccMovimientos', saleRef.id) : null;
    const cajaRef = doc(db, 'cajas', cajaId);
    const clientRef = clientId ? doc(db, 'ccClientes', clientId) : null;
    const unique = [...new Set(lines.map(line => line.id))];
    if (unique.length !== lines.length) {
        throw new Error('El carrito tiene productos duplicados; volvé a cargarlo.');
    }
    const recipeRefs = unique.map(id => doc(db, 'recetas', id));
    const auditRefs = lines.map(() => doc(collection(db, 'auditoriaMostrador')));
    const totalCost = lines.reduce((sum, line) => sum + line.costoTotalVenta, 0);

    return runTransaction(db, async tx => {
        // Firestore exige todas las lecturas antes de cualquier escritura.
        const cajaSnap = await tx.get(cajaRef);
        const clientSnap = clientRef ? await tx.get(clientRef) : null;
        const existingSale = await tx.get(saleRef);
        const existingMovement = movementRef ? await tx.get(movementRef) : null;
        const recipeSnaps = [];
        for (const recipeRef of recipeRefs) recipeSnaps.push(await tx.get(recipeRef));

        if (existingSale.exists()) {
            const saved = existingSale.data();
            const sameItems = Array.isArray(saved.items)
                && saved.items.length === lines.length
                && saved.items.every((savedLine, index) =>
                    savedLine.id === lines[index].id
                    && savedLine.cantidad === lines[index].cantidad
                    && savedLine.precio === lines[index].precio
                    && (savedLine.modoVenta || 'unidad') === lines[index].modoVenta
                    && Number(savedLine.cantidadFisica || savedLine.cantidad) === lines[index].cantidadFisica
                );
            if (saved.cajaId !== cajaId
                || saved.metodoPago !== method
                || saved.total !== total
                || (saved.cuentaCorrienteClienteId || null) !== clientId
                || (saved.loyaltyMemberId || null) !== loyaltyMemberId
                || !sameItems) {
                throw new Error('El identificador de la operación ya corresponde a otra venta.');
            }

            return {
                ventaId: saleRef.id,
                movimientoId: saved.movimientoCuentaCorrienteId || null,
                saldoPosteriorCentavos: existingMovement?.exists()
                    ? existingMovement.data().saldoPosteriorCentavos : null,
                ticket: saved,
                alreadyRegistered: true
            };
        }
        if (existingMovement?.exists()) {
            throw new Error('Movimiento de saldo sin venta vinculada. Se requiere revisión administrativa.');
        }
        if (!cajaSnap.exists() || cajaSnap.data().estado !== 'abierta') {
            throw new Error('La caja ya no está abierta. Recargá el Mostrador.');
        }
        if (recipeSnaps.some(snapshot => !snapshot.exists())) {
            throw new Error('Uno de los productos ya no existe.');
        }

        let previousCents = 0;
        if (isPrepaid) {
            if (!clientSnap?.exists() || clientSnap.data().activo === false) {
                throw new Error('La cuenta corriente ya no está disponible.');
            }
            previousCents = Number(clientSnap.data().saldoCentavos);
            if (!Number.isSafeInteger(previousCents) || previousCents < 0) {
                throw new Error('El saldo registrado necesita revisión administrativa.');
            }
            if (previousCents < cents) {
                throw new Error('Saldo insuficiente. Cargá un anticipo antes de cerrar la venta.');
            }
        }

        const now = Timestamp.now();
        const caja = cajaSnap.data();
        const ticket = {
            cajaId,
            fecha: now,
            metodoPago: method,
            total,
            pagoEfectivo: isPrepaid ? 0 : amountCash,
            pagoMercadoPago: isPrepaid ? 0 : amountMP,
            items: lines,
            costoTotalVenta: totalCost,
            utilidadBrutaVenta: total - totalCost,
            margenBrutoVentaPct: (total - totalCost) / total * 100,
            costoSnapshotVersion: 2,
            vendedor: caja.usuarioNombre || userName,
            ...(loyaltyMemberId?{loyaltyMemberId,loyaltyOrigin:location.origin,loyaltyPendingOrigin:location.origin,loyaltySeller:userId,loyaltyStatus:'pending'}:{}),
            ...(isPrepaid ? {
                cuentaCorrienteClienteId: clientId,
                cuentaCorrienteNombre: clientSnap.data().nombre || '',
                movimientoCuentaCorrienteId: movementRef.id
            } : {})
        };

        // Receta + saldo + ticket + movimientos + caja se confirman juntos.
        recipeSnaps.forEach((snapshot, index) => {
            const line = lines[index];
            const old = snapshot.data();
            const existingStock = Math.max(0, number(old.stockMostrador));
            const quantityToDeduct = line.cantidadFisica;
            const nextStock = Math.max(0, existingStock - quantityToDeduct);
            tx.update(snapshot.ref, {
                stockMostrador: nextStock,
                lotes: sortedLotsAfterSale(old.lotes, quantityToDeduct)
            });
            const presentationDetail = line.modoVenta === 'entera'
                ? `${line.cantidad} torta(s) entera(s) = ${quantityToDeduct} porciones`
                : line.unidadesFisicasPorVenta > 1
                    ? `${line.cantidad} venta(s) x${line.unidadesFisicasPorVenta} = ${quantityToDeduct} unidades`
                    : `${quantityToDeduct} unidad(es)`;
            tx.set(auditRefs[index], {
                productoId: line.id,
                productoNombre: line.nombre,
                tipo: 'RESTA',
                cantidad: quantityToDeduct,
                cantidadVentas: line.cantidad,
                modoVenta: line.modoVenta,
                unidadesFisicasPorVenta: line.unidadesFisicasPorVenta,
                stockResultante: nextStock,
                motivo: quantityToDeduct > existingStock
                    ? `Venta (${method}) · ${presentationDetail} · stock informativo/no bloqueante`
                    : `Venta (${method}) · ${presentationDetail}`,
                usuario: userName,
                usuarioId: userId,
                fecha: now
            });
        });

        if (isPrepaid) {
            const nextCents = previousCents - cents;
            tx.update(clientRef, {
                saldoCentavos: nextCents,
                ultimoMovimientoId: movementRef.id,
                ultimoMovimientoAt: now,
                updatedAt: now
            });
            tx.set(movementRef, {
                clienteId: clientId,
                clienteNombre: clientSnap.data().nombre || '',
                tipo: 'consumo',
                montoCentavos: cents,
                saldoAnteriorCentavos: previousCents,
                saldoPosteriorCentavos: nextCents,
                cajaId,
                ventaId: saleRef.id,
                fecha: now,
                usuarioId: userId,
                usuarioNombre: userName
            });
            tx.update(cajaRef, {
                ventasCuentaCorriente: number(caja.ventasCuentaCorriente) + total
            });
        } else {
            tx.update(cajaRef, {
                totalEfectivo: number(caja.totalEfectivo) + amountCash,
                totalMercadoPago: number(caja.totalMercadoPago) + amountMP
            });
        }

        tx.set(saleRef, ticket);
        return {
            ventaId: saleRef.id,
            movimientoId: movementRef?.id || null,
            saldoPosteriorCentavos: isPrepaid ? previousCents - cents : null,
            ticket
        };
    });
};


/**
 * Registra un anticipo exactamente una vez. Actualiza, en una transacción,
 * el saldo del cliente, la caja física y el asiento inmutable.
 * NO crea una venta ni reconoce ingreso comercial.
 */
export const recordAccountDeposit = async ({
    db, cajaId, clienteId, cents, method, userId, userName, operationId = null
}) => {
    if (!cajaId || !clienteId || !userId
        || !Number.isSafeInteger(cents) || cents <= 0
        || !['Efectivo', 'MercadoPago'].includes(method)) {
        throw new Error('Los datos del anticipo son inválidos.');
    }

    const clientRef = doc(db, 'ccClientes', clienteId);
    const drawerRef = doc(db, 'cajas', cajaId);
    const movementRef = operationId
        ? doc(db, 'ccMovimientos', operationId)
        : doc(collection(db, 'ccMovimientos'));

    return runTransaction(db, async tx => {
        const client = await tx.get(clientRef);
        const drawer = await tx.get(drawerRef);
        const existing = await tx.get(movementRef);

        if (existing.exists()) {
            const saved = existing.data();
            if (saved.clienteId === clienteId && saved.cajaId === cajaId
                && saved.montoCentavos === cents && saved.medioPago === method
                && saved.tipo === 'anticipo') {
                return { movementId: movementRef.id, alreadyRegistered: true };
            }
            throw new Error('El identificador corresponde a otra operación.');
        }
        if (!client.exists() || client.data().activo === false) {
            throw new Error('El cliente ya no existe o está inactivo.');
        }
        if (!drawer.exists() || drawer.data().estado !== 'abierta') {
            throw new Error('La caja ya no está abierta.');
        }

        const before = Number(client.data().saldoCentavos);
        if (!Number.isSafeInteger(before) || before < 0) {
            throw new Error('El saldo registrado necesita revisión administrativa.');
        }

        const after = before + cents;
        if (!Number.isSafeInteger(after) || after > 1000000000000) {
            throw new Error('El importe supera el saldo máximo permitido.');
        }

        const cash = method === 'Efectivo' ? fromCents(cents) : 0;
        const mp = method === 'MercadoPago' ? fromCents(cents) : 0;
        const cajaData = drawer.data();
        const now = Timestamp.now();

        tx.update(clientRef, {
            saldoCentavos: after,
            ultimoMovimientoId: movementRef.id,
            ultimoMovimientoAt: now,
            updatedAt: now
        });
        tx.update(drawerRef, {
            totalEfectivo: number(cajaData.totalEfectivo) + cash,
            totalMercadoPago: number(cajaData.totalMercadoPago) + mp,
            anticiposCC_Efectivo: number(cajaData.anticiposCC_Efectivo) + cash,
            anticiposCC_MercadoPago: number(cajaData.anticiposCC_MercadoPago) + mp
        });
        tx.set(movementRef, {
            clienteId,
            clienteNombre: client.data().nombre || '',
            tipo: 'anticipo',
            montoCentavos: cents,
            saldoAnteriorCentavos: before,
            saldoPosteriorCentavos: after,
            cajaId,
            medioPago: method,
            fecha: now,
            usuarioId: userId,
            usuarioNombre: userName
        });
        return {
            movementId: movementRef.id,
            saldoPosteriorCentavos: after,
            alreadyRegistered: false
        };
    });
};
