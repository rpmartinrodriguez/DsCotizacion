// Existing dashboard, extracted intact; receives live cash arrays via accessors.
import {formatCurrency as formatMoneda,formatTimestampDateTime,formatTimestampShortDate as formatearFechaCorta} from '../core/format.js';
import {escapeHtml} from '../core/html.js';
import {calculateRecipeUnitCost} from '../core/pricing.js';
export function setupCashStatistics({db,getDocs,collection,getDeletedBoxes,getBoxes}){
let chartVentasInstancia=null,chartBarHorasInstancia=null;
    async function generarDashboard() {
        const statsLoading = document.getElementById('stats-loading');
        const statsContent = document.getElementById('stats-content');
        
        if (statsLoading) statsLoading.style.display = 'block';
        if (statsContent) statsContent.style.display = 'none';

        try {
            const [ventasSnap, auditSnap, recetasSnap, materiasSnap] = await Promise.all([
                getDocs(collection(db, 'ventasMostrador')),
                getDocs(collection(db, 'auditoriaMostrador')),
                getDocs(collection(db, 'recetas')),
                getDocs(collection(db, 'materiasPrimas'))
            ]);

            // Filtrar ventas huérfanas (cuyas cajas fueron borradas)
            const cajasOcultasIDs = new Set(getDeletedBoxes().map(c => c.id));

            let ventasArray = [];
            ventasSnap.forEach(v => {
                const dataVenta = v.data();
                if (!cajasOcultasIDs.has(dataVenta.cajaId)) {
                    ventasArray.push(dataVenta);
                }
            });
            ventasArray.sort((a,b) => (a.fecha?.seconds || 0) - (b.fecha?.seconds || 0));

            let auditArray = [];
            auditSnap.forEach(a => auditArray.push(a.data()));

            const materiasMap = new Map();
            materiasSnap.forEach(m => materiasMap.set(m.id, m.data()));

            let recetasMap = new Map();
            recetasSnap.forEach(r => {
                let rd = r.data();
                const costoDinamico = calculateRecipeUnitCost(rd, materiasMap);
                const costoGuardado = parseFloat(rd.costoPorcion) || (parseFloat(rd.costoTotal) / parseFloat(rd.porcionesReceta)) || 0;
                const costoUnit = costoDinamico > 0 ? costoDinamico : costoGuardado;
                
                recetasMap.set(rd.nombreTorta, { 
                    categoria: rd.categoria || 'Otros', 
                    margen: parseFloat(rd.margenIndividual) || 0,
                    costoUnitario: costoUnit
                });

            });

            const timestampMillis = (value) => {
                if (!value) return 0;
                if (typeof value.toMillis === 'function') return value.toMillis();
                if (value.seconds !== undefined) return Number(value.seconds) * 1000;
                const date = new Date(value);
                return Number.isNaN(date.getTime()) ? 0 : date.getTime();
            };

            const renderizarFluctuacionesCostos = () => {
                const tbody = document.querySelector('#tabla-fluctuacion-costos tbody');
                const resumen = document.getElementById('resumen-fluctuacion-costos');
                if (!tbody) return;

                const ahora = Date.now();
                const hace30Dias = ahora - (30 * 24 * 60 * 60 * 1000);
                const filas = [];

                materiasSnap.forEach(snapshotMateria => {
                    const materia = snapshotMateria.data();
                    const historial = Array.isArray(materia.historialPreciosProveedor)
                        ? [...materia.historialPreciosProveedor]
                        : [];
                    const costoActual = Number(materia.proveedorCostoUnitarioActual)
                        || Number(materia.costoReferenciaProveedorUnitario)
                        || 0;

                    if (!historial.length && costoActual <= 0) return;

                    const cambios = historial
                        .filter(item => Math.abs(Number(item.variacionPct) || 0) > 0.001)
                        .sort((a, b) => timestampMillis(b.fecha) - timestampMillis(a.fecha));

                    const ultimoCambio = cambios[0] || historial[0] || null;
                    const ultimaVariacion = Number(ultimoCambio?.variacionPct);
                    const cambios30 = cambios.filter(item => timestampMillis(item.fecha) >= hace30Dias).length;

                    let promedioDias = null;
                    if (cambios.length >= 2) {
                        const intervalos = [];
                        for (let index = 0; index < cambios.length - 1; index += 1) {
                            const actual = timestampMillis(cambios[index].fecha);
                            const anterior = timestampMillis(cambios[index + 1].fecha);
                            if (actual > 0 && anterior > 0 && actual > anterior) {
                                intervalos.push((actual - anterior) / (24 * 60 * 60 * 1000));
                            }
                        }
                        if (intervalos.length) {
                            promedioDias = intervalos.reduce((sum, value) => sum + value, 0) / intervalos.length;
                        }
                    }

                    filas.push({
                        nombre: materia.nombre || 'Materia prima',
                        unidad: materia.unidad || 'unidad',
                        costoActual,
                        ultimaVariacion: Number.isFinite(ultimaVariacion) ? ultimaVariacion : null,
                        ultimoCambioFecha: ultimoCambio?.fecha || materia.proveedorUltimaConsulta || null,
                        cambios30,
                        promedioDias,
                        totalCambios: cambios.length
                    });
                });

                filas.sort((a, b) => {
                    const aSignificativa = Math.abs(Number(a.ultimaVariacion) || 0) >= 10 ? 1 : 0;
                    const bSignificativa = Math.abs(Number(b.ultimaVariacion) || 0) >= 10 ? 1 : 0;
                    if (aSignificativa !== bSignificativa) return bSignificativa - aSignificativa;
                    return timestampMillis(b.ultimoCambioFecha) - timestampMillis(a.ultimoCambioFecha);
                });

                if (!filas.length) {
                    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#94a3b8;">Sin historial de proveedores todavía.</td></tr>';
                    if (resumen) resumen.textContent = 'Sin datos todavía';
                    return;
                }

                const aumentosFuertes30 = filas.filter(fila =>
                    Number(fila.ultimaVariacion) >= 10
                    && timestampMillis(fila.ultimoCambioFecha) >= hace30Dias
                ).length;

                if (resumen) {
                    resumen.textContent = `${filas.length} materias monitoreadas · ${aumentosFuertes30} aumentos ≥10% en 30 días`;
                }

                tbody.innerHTML = filas.map(fila => {
                    const variacion = fila.ultimaVariacion;
                    const significativa = Number.isFinite(variacion) && Math.abs(variacion) >= 10;
                    const variacionClase = significativa
                        ? 'is-alert'
                        : Number(variacion) > 0
                            ? 'is-up'
                            : Number(variacion) < 0
                                ? 'is-down'
                                : 'is-same';
                    const variacionTexto = Number.isFinite(variacion)
                        ? `${significativa ? '⚠ ' : ''}${variacion > 0 ? '+' : ''}${variacion.toFixed(2)}%`
                        : 'Inicial';
                    const fechaTexto = fila.ultimoCambioFecha
                        ? formatTimestampDateTime(fila.ultimoCambioFecha, { shortYear: true })
                        : 'Sin cambio registrado';
                    const frecuenciaTexto = fila.totalCambios >= 2 && fila.promedioDias !== null
                        ? `${fila.cambios30} cambios / 30d · ~cada ${Math.max(1, Math.round(fila.promedioDias))} días`
                        : fila.totalCambios === 1
                            ? '1 cambio registrado'
                            : 'Sin cambios todavía';

                    return `
                        <tr>
                            <td><strong>${escapeHtml(fila.nombre)}</strong></td>
                            <td>${formatMoneda(fila.costoActual)} / ${escapeHtml(fila.unidad)}</td>
                            <td><span class="ds-cost-change ${variacionClase}">${variacionTexto}</span></td>
                            <td>${escapeHtml(fechaTexto)}</td>
                            <td>${escapeHtml(frecuenciaTexto)}</td>
                        </tr>
                    `;
                }).join('');
            };

            renderizarFluctuacionesCostos();

            // A. Procesar Distribución Horaria
            let horasDistribucion = Array(24).fill(0);
            ventasArray.forEach(v => {
                if(v.fecha) {
                    let hora = v.fecha.toDate().getHours();
                    horasDistribucion[hora] += (v.total || 0);
                }
            });

            let labelsHoras = [], dataHorasPlot = [];
            for(let h=9; h<=21; h++) {
                labelsHoras.push(`${h}:00 hs`);
                dataHorasPlot.push(horasDistribucion[h]);
            }

            // B. Procesar Ventas Diarias
            let ventasDiariasMap = {};
            let diasSemanaConteo = Array(7).fill(0);

            getBoxes().forEach(c => {
                if(c.fechaApertura) {
                    let diaCorta = formatearFechaCorta(c.fechaApertura);
                    let diaSemana = c.fechaApertura.toDate().getDay();
                    // La caja física incluye anticipos. En ventas se resta el
                    // ingreso diferido y se agrega el consumo de saldo.
                    let totalDia = (Number(c.totalEfectivo) || 0)
                        + (Number(c.totalMercadoPago) || 0)
                        - (Number(c.anticiposCC_Efectivo) || 0)
                        - (Number(c.anticiposCC_MercadoPago) || 0)
                        + (Number(c.ventasCuentaCorriente) || 0);
                    
                    ventasDiariasMap[diaCorta] = (ventasDiariasMap[diaCorta] || 0) + totalDia;
                    diasSemanaConteo[diaSemana]++;
                }
            });

            let valoresDiarios = Object.values(ventasDiariasMap);
            let labelsDiarios = Object.keys(ventasDiariasMap).slice(0, 15).reverse(); 
            let dataDiariaPlot = Object.values(ventasDiariasMap).slice(0, 15).reverse();

            // Matemática de Dispersión
            let media = 0, mediana = 0, max = 0, min = 0, rango = 0, varianza = 0, stdDev = 0;
            if(valoresDiarios.length > 0) {
                max = Math.max(...valoresDiarios);
                min = Math.min(...valoresDiarios);
                rango = max - min;
                media = valoresDiarios.reduce((a,b)=>a+b, 0) / valoresDiarios.length;
                
                let ordenados = [...valoresDiarios].sort((a,b)=>a-b);
                let mid = Math.floor(ordenados.length/2);
                mediana = ordenados.length % 2 !== 0 ? ordenados[mid] : (ordenados[mid-1]+ordenados[mid])/2;

                varianza = valoresDiarios.reduce((a,b) => a + Math.pow(b - media, 2), 0) / valoresDiarios.length;
                stdDev = Math.sqrt(varianza);
            }

            // C. Ticket Promedio
            let ticketPromedio = 0;
            let totalDineroTickets = ventasArray.reduce((acc, v) => acc + (v.total || 0), 0);
            if(ventasArray.length > 0) {
                ticketPromedio = totalDineroTickets / ventasArray.length;
            }

            // D. Productos, Finanzas Netas y Pronóstico
            let dataProductos = {};
            let rentabilidadCategoria = {};
            let totalUnidadesVendidas = 0;
            let totalPlataVendida = 0;
            let totalCostoHistoricoVentas = 0;
            let unidadesConSnapshot = 0;
            let unidadesLegacy = 0;
            
            let acumuladoDiasRetencion = 0;
            let qtyTicketsConLote = 0;
            let demandaPorDiaSemana = Array(7).fill(0).map(() => ({}));

            ventasArray.forEach(v => {
                let dSemana = v.fecha ? v.fecha.toDate().getDay() : null;

                (v.items || []).forEach(item => {
                    let qty = parseInt(item.cantidad) || 0;
                    let bruto = qty * (parseFloat(item.precio) || 0);
                    
                    totalUnidadesVendidas += qty;
                    totalPlataVendida += bruto;

                    if (!dataProductos[item.nombre]) {
                        dataProductos[item.nombre] = {
                            qty: 0,
                            bruto: 0,
                            costoTotalMatPrima: 0,
                            snapshotQty: 0,
                            legacyQty: 0
                        };
                    }
                    dataProductos[item.nombre].qty += qty;
                    dataProductos[item.nombre].bruto += bruto;

                    const infoReceta = recetasMap.get(item.nombre);
                    const costoSnapshot = Number(item.costoUnitarioVenta);
                    const tieneSnapshot =
                        Number(item.costoSnapshotVersion) >= 1
                        && Number.isFinite(costoSnapshot)
                        && costoSnapshot >= 0;
                    const costoUnitarioAplicado = tieneSnapshot
                        ? costoSnapshot
                        : Number(infoReceta?.costoUnitario) || 0;
                    const costoTotalItem = tieneSnapshot && Number.isFinite(Number(item.costoTotalVenta))
                        ? Number(item.costoTotalVenta)
                        : costoUnitarioAplicado * qty;

                    dataProductos[item.nombre].costoTotalMatPrima += costoTotalItem;
                    totalCostoHistoricoVentas += costoTotalItem;

                    if (tieneSnapshot) {
                        dataProductos[item.nombre].snapshotQty += qty;
                        unidadesConSnapshot += qty;
                    } else {
                        dataProductos[item.nombre].legacyQty += qty;
                        unidadesLegacy += qty;
                    }

                    if (infoReceta) {
                        rentabilidadCategoria[infoReceta.categoria] = (rentabilidadCategoria[infoReceta.categoria] || 0) + bruto;
                    } else {
                        rentabilidadCategoria['Otros'] = (rentabilidadCategoria['Otros'] || 0) + bruto;
                    }

                    if (dSemana !== null) {
                        demandaPorDiaSemana[dSemana][item.nombre] = (demandaPorDiaSemana[dSemana][item.nombre] || 0) + qty;
                    }
                });

                if (v.fecha && v.loteFechaElaboracion) {
                    let fVenta = v.fecha.toDate();
                    let fElab = new Date(v.loteFechaElaboracion); 
                    if (!isNaN(fElab.getTime())) {
                        let diferenciaTiempo = fVenta.getTime() - fElab.getTime();
                        let diasRetencion = diferenciaTiempo / (1000 * 60 * 60 * 24);
                        if (diasRetencion >= 0 && diasRetencion < 15) { 
                            acumuladoDiasRetencion += diasRetencion;
                            qtyTicketsConLote++;
                        }
                    }
                }
            });

            // RENDER TABLA MARGEN NETO POR PRODUCTO
            const tbodyMargen = document.querySelector('#tabla-margen-productos tbody');
            if (tbodyMargen) {
                tbodyMargen.innerHTML = '';
                let sortedByPlataABC = Object.entries(dataProductos).sort((a,b) => b[1].bruto - a[1].bruto);

                sortedByPlataABC.forEach(([nombre, p]) => {
                    let util = p.bruto - p.costoTotalMatPrima;
                    let porcMargen = p.bruto > 0 ? (util / p.bruto) * 100 : 0;
                    const baseCostoHtml = p.legacyQty > 0
                        ? `<small class="ds-margin-estimated">${p.legacyQty} u. anteriores estimadas</small>`
                        : '<small class="ds-margin-snapshot">Costo congelado en cada venta</small>';

                    tbodyMargen.innerHTML += `
                        <tr>
                            <td><strong>${escapeHtml(nombre)}</strong>${baseCostoHtml}</td>
                            <td>${p.qty} u.</td>
                            <td>${formatMoneda(p.bruto)}</td>
                            <td style="color:#64748b;">${formatMoneda(p.costoTotalMatPrima)}</td>
                            <td style="color:#15803d; font-weight:bold;">${formatMoneda(util)}</td>
                            <td><span style="background:#dcfce3; color:#15803d; padding:2px 6px; border-radius:4px; font-weight:bold;">${porcMargen.toFixed(1)}%</span></td>
                        </tr>
                    `;
                });
            }

            // RENDER TABLA PRODUCCIÓN ÓPTIMA
            const tbodyOptima = document.querySelector('#tabla-produccion-optima tbody');
            if (tbodyOptima) {
                tbodyOptima.innerHTML = '';
                let mananaSemanaIndex = (new Date().getDay() + 1) % 7; 
                const diasNombres = ["Domingos", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábados"];
                
                const txtDia = document.getElementById('txt-dia-semana');
                if(txtDia) txtDia.textContent = `Pronóstico predictivo optimizado para mañana (${diasNombres[mananaSemanaIndex]}):`;

                let demandaMananaHistorial = demandaPorDiaSemana[mananaSemanaIndex];
                let divisorDia = diasSemanaConteo[mananaSemanaIndex] || 1;

                let arrSugeridos = Object.entries(demandaMananaHistorial || {}).sort((a,b) => b[1] - a[1]);
                if (arrSugeridos.length > 0) {
                    arrSugeridos.slice(0, 5).forEach(([nombre, qtyAcumulada]) => {
                        let promedioVendidoEseDia = qtyAcumulada / divisorDia;
                        let sugerenciaOptima = Math.ceil(promedioVendidoEseDia * 1.15);
                        tbodyOptima.innerHTML += `
                            <tr>
                                <td><strong>${escapeHtml(nombre)}</strong></td>
                                <td>${promedioVendidoEseDia.toFixed(1)} unidades</td>
                                <td><span style="background:#fef08a; color:#854d0e; padding:4px 10px; border-radius:6px; font-weight:900; border:1px dashed #ca8a04;">Preparar ${sugerenciaOptima} unidades</span></td>
                            </tr>
                        `;
                    });
                } else {
                    tbodyOptima.innerHTML = `<tr><td colspan="3" style="text-align:center; color:#94a3b8;">Faltan registros históricos para este día de la semana.</td></tr>`;
                }
            }

            // TOP PRODUCTOS (MODA)
            let sortedByQty = Object.entries(dataProductos).sort((a,b)=>b[1].qty-a[1].qty);
            const ulTop = document.getElementById('lista-top-productos');
            const ulResto = document.getElementById('lista-resto-productos');
            const btnVerMas = document.getElementById('btn-ver-mas-productos');
            
            if (ulTop && ulResto && btnVerMas) {
                ulTop.innerHTML = '';
                ulResto.innerHTML = '';
                ulResto.style.display = 'none';

                if(sortedByQty.length > 0) {
                    sortedByQty.slice(0, 5).forEach((p, idx) => {
                        let participacion = ((p[1].qty / totalUnidadesVendidas) * 100).toFixed(1);
                        ulTop.innerHTML += `<li><span><strong>#${idx+1}</strong> ${escapeHtml(p[0])}</span> <span style="color:#ec4899; font-weight:bold;">${p[1].qty} u. <small>(${participacion}%)</small></span></li>`;
                    });
                    
                    if(sortedByQty.length > 5) {
                        sortedByQty.slice(5).forEach((p, idx) => {
                            let participacion = ((p[1].qty / totalUnidadesVendidas) * 100).toFixed(1);
                            ulResto.innerHTML += `<li><span>#${idx+6} ${escapeHtml(p[0])}</span> <span style="color:#ec4899; font-weight:bold;">${p[1].qty} u. <small>(${participacion}%)</small></span></li>`;
                        });
                        btnVerMas.style.display = 'block';
                        btnVerMas.onclick = () => {
                            if(ulResto.style.display === 'none') {
                                ulResto.style.display = 'block';
                                btnVerMas.innerHTML = 'Ocultar detalle ⬆';
                            } else {
                                ulResto.style.display = 'none';
                                btnVerMas.innerHTML = 'Ver detalle completo ⬇';
                            }
                        };
                    } else {
                        btnVerMas.style.display = 'none';
                    }
                } else {
                    ulTop.innerHTML = '<li>Sin registros de ventas.</li>';
                }
            }

            // Clasificación ABC
            let sortedByPlata = Object.entries(dataProductos).sort((a,b)=>b[1].bruto-a[1].bruto);
            let sumPlata = 0;
            let listA = [], listB = [], listC = [];

            sortedByPlata.forEach(p => {
                sumPlata += p[1].bruto;
                let porcentajeAcumulado = sumPlata / totalPlataVendida;
                
                if(porcentajeAcumulado <= 0.80) {
                    listA.push(p[0]);
                } else if(porcentajeAcumulado <= 0.95) {
                    listB.push(p[0]);
                } else {
                    listC.push(p[0]);
                }
            });

            if (document.getElementById('abc-a-text')) {
                document.getElementById('abc-a-text').textContent = listA.slice(0,4).join(', ') + (listA.length > 4 ? '...' : ' (Foco Alto)');
                document.getElementById('abc-b-text').textContent = listB.slice(0,4).join(', ') + (listB.length > 4 ? '...' : ' (Foco Medio)');
                document.getElementById('abc-c-text').textContent = listC.slice(0,4).join(', ') + (listC.length > 4 ? '...' : ' (Saldos)');
            }

            // Crecimiento
            let crecClientesText = "Faltan datos";
            let crecIngresosText = "Faltan datos";

            if (ventasArray.length > 10) {
                let mitad = Math.floor(ventasArray.length / 2);
                let primeraMitad = ventasArray.slice(0, mitad);
                let segundaMitad = ventasArray.slice(mitad);

                let clientesA = primeraMitad.length;
                let clientesB = segundaMitad.length;
                let varClientes = ((clientesB - clientesA) / clientesA) * 100;
                crecClientesText = (varClientes > 0 ? '📈 +' : '📉 ') + varClientes.toFixed(1) + "%";
                if(document.getElementById('stat-crecimiento-clientes')) document.getElementById('stat-crecimiento-clientes').style.color = varClientes > 0 ? '#15803d' : '#b91c1c';

                let ingresosA = primeraMitad.reduce((acc,b)=>acc+(b.total||0), 0);
                let ingresosB = segundaMitad.reduce((acc,b)=>acc+(b.total||0), 0);
                
                let varIngresos = ingresosA > 0 ? (((ingresosB - ingresosA) / ingresosA) * 100) : 0;
                
                crecIngresosText = (varIngresos > 0 ? '📈 +' : '📉 ') + varIngresos.toFixed(1) + "%";
                if(document.getElementById('stat-crecimiento-ingresos')) document.getElementById('stat-crecimiento-ingresos').style.color = varIngresos > 0 ? '#15803d' : '#b91c1c';
            }

            let mejorLinea = "-";
            let maxLineaPlata = 0;
            for(let cat in rentabilidadCategoria) {
                if(rentabilidadCategoria[cat] > maxLineaPlata) {
                    maxLineaPlata = rentabilidadCategoria[cat];
                    mejorLinea = cat;
                }
            }

            let totalDesperdicioQty = 0;
            auditArray.forEach(a => {
                if(a.tipo === 'RESTA' && a.motivo && a.motivo.toLowerCase().includes('descarte')) {
                    totalDesperdicioQty += parseInt(a.cantidad) || 0;
                }
            });
            let porcentajeDesperdicio = 0;
            if((totalUnidadesVendidas + totalDesperdicioQty) > 0) {
                porcentajeDesperdicio = (totalDesperdicioQty / (totalUnidadesVendidas + totalDesperdicioQty)) * 100;
            }

            let vidaUtilPromedio = qtyTicketsConLote > 0 ? (acumuladoDiasRetencion / qtyTicketsConLote) : 0;
            let indiceRotacion = totalUnidadesVendidas > 0 ? (totalUnidadesVendidas / (valoresDiarios.length || 1)).toFixed(1) + " piezas/día" : "Baja";

            // Actualizar DOM
            if(document.getElementById('stat-media')) document.getElementById('stat-media').textContent = formatMoneda(media);
            if(document.getElementById('stat-mediana')) document.getElementById('stat-mediana').textContent = formatMoneda(mediana);
            if(document.getElementById('stat-ticket-promedio')) document.getElementById('stat-ticket-promedio').textContent = formatMoneda(ticketPromedio);
            if(document.getElementById('stat-vida-util')) document.getElementById('stat-vida-util').textContent = vidaUtilPromedio > 0 ? `${vidaUtilPromedio.toFixed(1)} días` : "S/Datos PEPS";
            if(document.getElementById('stat-desperdicio')) document.getElementById('stat-desperdicio').textContent = porcentajeDesperdicio.toFixed(1) + '%';
            
            if(document.getElementById('stat-max')) document.getElementById('stat-max').textContent = formatMoneda(max);
            if(document.getElementById('stat-min')) document.getElementById('stat-min').textContent = formatMoneda(min);
            if(document.getElementById('stat-rango')) document.getElementById('stat-rango').textContent = formatMoneda(rango);
            if(document.getElementById('stat-varianza')) document.getElementById('stat-varianza').textContent = Math.round(varianza).toLocaleString('es-AR');
            if(document.getElementById('stat-stddev')) document.getElementById('stat-stddev').textContent = formatMoneda(stdDev);

            const promedioMargenGlobal = totalPlataVendida > 0
                ? (((totalPlataVendida - totalCostoHistoricoVentas) / totalPlataVendida) * 100).toFixed(1) + "%"
                : "Sin Datos";
            if(document.getElementById('stat-crecimiento-clientes')) document.getElementById('stat-crecimiento-clientes').textContent = crecClientesText;
            if(document.getElementById('stat-crecimiento-ingresos')) document.getElementById('stat-crecimiento-ingresos').textContent = crecIngresosText;
            if(document.getElementById('stat-rotacion-inventario')) document.getElementById('stat-rotacion-inventario').textContent = indiceRotacion;
            if(document.getElementById('stat-margen-promedio')) {
                const margenEl = document.getElementById('stat-margen-promedio');
                margenEl.textContent = promedioMargenGlobal + (unidadesLegacy > 0 ? ' *' : '');
                margenEl.title = unidadesLegacy > 0
                    ? `Incluye ${unidadesLegacy} unidades de ventas anteriores a esta actualización, estimadas con el costo disponible actualmente. ${unidadesConSnapshot} unidades ya tienen costo histórico congelado.`
                    : 'Calculado con el costo congelado en el momento de cada venta.';
            }
            if(document.getElementById('stat-linea-rentable')) document.getElementById('stat-linea-rentable').textContent = mejorLinea;

            // Render Gráfico Lineal 
            const elLine = document.getElementById('chartLineVentas');
            if (elLine) {
                const ctxLine = elLine.getContext('2d');
                if(chartVentasInstancia) chartVentasInstancia.destroy();
                chartVentasInstancia = new Chart(ctxLine, {
                    type: 'line',
                    data: {
                        labels: labelsDiarios,
                        datasets: [{
                            label: 'Facturación ($)',
                            data: dataDiariaPlot,
                            borderColor: '#ec4899',
                            backgroundColor: 'rgba(236, 72, 153, 0.2)',
                            fill: true,
                            tension: 0.4
                        }]
                    }
                });
            }

            // Render Gráfico de Barras 
            const elBar = document.getElementById('chartBarHoras');
            if (elBar) {
                const ctxBar = elBar.getContext('2d');
                if(chartBarHorasInstancia) chartBarHorasInstancia.destroy();
                chartBarHorasInstancia = new Chart(ctxBar, {
                    type: 'bar',
                    data: {
                        labels: labelsHoras,
                        datasets: [{
                            label: 'Ventas Acumuladas ($)',
                            data: dataHorasPlot,
                            backgroundColor: '#0ea5e9',
                            borderRadius: 6
                        }]
                    },
                    options: {
                        plugins: { legend: { display: false } }
                    }
                });
            }

            if (statsLoading) statsLoading.style.display = 'none';
            if (statsContent) statsContent.style.display = 'block';

        } catch(error) {
            console.error("Error calculando KPIs:", error);
            if (statsLoading) statsLoading.innerHTML = '<p style="color:red;">Error de conexión procesando los datos.</p>';
        }
    }
return {generarDashboard};
}
