export const normalizarFechaLote = (valor) => {
        if (!valor) return null;

        try {
            if (typeof valor.toDate === 'function') {
                const date = valor.toDate();
                return Number.isNaN(date.getTime()) ? null : date;
            }

            if (valor.seconds !== undefined) {
                const date = new Date(Number(valor.seconds) * 1000);
                return Number.isNaN(date.getTime()) ? null : date;
            }

            if (valor instanceof Date) {
                return Number.isNaN(valor.getTime()) ? null : valor;
            }

            if (typeof valor === 'string' || typeof valor === 'number') {
                const date = new Date(valor);
                return Number.isNaN(date.getTime()) ? null : date;
            }
        } catch (error) {
            console.warn('Fecha de lote legacy no interpretable:', valor, error);
        }

        return null;
    };

export const formatearFechaInput = (date) => {
        if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
        return local.toISOString().split('T')[0];
    };

