export const normalizarTextoPOS = (value) =>
        String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();

export const claveProductoPOS = (prod) => {
        if (prod?.id) return `id:${prod.id}`;
        return `name:${normalizarTextoPOS(prod?.nombreTorta)}`;
    };

export const obtenerCategoriaPOS = (prod) =>
        String(prod?.categoria || 'Otros').trim() || 'Otros';

export const coincideBusquedaPOS = (prod, termino) => {
        if (!termino) return true;

        const aliases = Array.isArray(prod?.aliases)
            ? prod.aliases.join(' ')
            : String(prod?.aliases || prod?.alias || '');

        const haystack = normalizarTextoPOS([
            prod?.nombreTorta,
            prod?.codigoBarras,
            prod?.categoria,
            aliases
        ].filter(Boolean).join(' '));

        return haystack.includes(termino);
    };

