import {formatCurrency} from '../core/format.js';
export function setupPricePdf({getRecipes,btnPdfCosto,btnPdfMayorista,btnPdfMinorista}){
let logoDataUrlCache=null;
    const cargarLogoDataUrl = async () => {
        if (logoDataUrlCache) return logoDataUrlCache;

        try {
            const response = await fetch('assets/logo.png', { cache: 'force-cache' });
            if (!response.ok) throw new Error(`No se pudo cargar el logo: ${response.status}`);

            const blob = await response.blob();
            logoDataUrlCache = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });

            return logoDataUrlCache;
        } catch (error) {
            console.warn("El PDF se generará sin marca de agua:", error);
            return null;
        }
    };

    const generarPDF = async (titulo, porcentajeGanancia) => {
        if (getRecipes().length === 0) {
            alert("No hay recetas para generar la lista.");
            return;
        }

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF();
        const logoDataUrl = await cargarLogoDataUrl();

        if (logoDataUrl) {
            try {
                pdf.saveGraphicsState();
                pdf.setGState(new pdf.GState({ opacity: 0.08 }));
                pdf.addImage(logoDataUrl, 'PNG', 55, 90, 100, 100, 'dulce-sall-logo', 'FAST');
                pdf.restoreGraphicsState();
            } catch (error) {
                console.warn("No se pudo agregar la marca de agua al PDF:", error);
            }
        }

        pdf.setFontSize(21);
        pdf.text(titulo, 105, 20, { align: 'center' });
        pdf.setFontSize(10);
        pdf.setTextColor(110, 102, 110);
        pdf.text(
            `Dulce Sall · Generado el ${new Date().toLocaleDateString('es-AR')}`,
            105,
            28,
            { align: 'center' }
        );
        pdf.setTextColor(0, 0, 0);

        const filas = [];
        const porCategoria = {};

        getRecipes().forEach((receta) => {
            const categoria = receta.categoria || 'Sin categoría';
            if (!porCategoria[categoria]) porCategoria[categoria] = [];
            porCategoria[categoria].push(receta);
        });

        Object.keys(porCategoria).sort().forEach((categoria) => {
            porCategoria[categoria]
                .sort((a, b) => String(a.nombreTorta || '').localeCompare(String(b.nombreTorta || ''), 'es'))
                .forEach((receta) => {
                    const precioFinal = receta.costoCalculado * (1 + porcentajeGanancia / 100);

                    filas.push([
                        categoria,
                        receta.nombreTorta,
                        formatCurrency(precioFinal)
                    ]);
                });
        });

        pdf.autoTable({
            head: [['Categoría', 'Producto', 'Precio por unidad']],
            body: filas,
            startY: 36,
            theme: 'grid',
            headStyles: { fillColor: [217, 86, 145] },
            styles: { fontSize: 9, cellPadding: 3 }
        });

        pdf.save(`${titulo.replace(/\s+/g, '_')}.pdf`);
    };

    const setPdfButtonsDisabled = (disabled) => {
        [btnPdfCosto, btnPdfMayorista, btnPdfMinorista].forEach((button) => {
            if (button) button.disabled = disabled;
        });
    };

    const ejecutarGeneracion = async (button, titulo, porcentaje) => {
        const originalText = button.textContent;

        try {
            setPdfButtonsDisabled(true);
            button.textContent = 'Generando…';
            await generarPDF(titulo, porcentaje);
        } finally {
            setPdfButtonsDisabled(false);
            button.textContent = originalText;
        }
    };


return {ejecutarGeneracion};
}
