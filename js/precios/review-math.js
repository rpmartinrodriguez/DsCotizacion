import {calculateRoundedSalePrice} from '../core/pricing.js';
export const normalizarTexto = (value) =>
        String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();

export const timestampMillis = (value) => {
        if (!value) return 0;
        if (typeof value.toMillis === 'function') return value.toMillis();
        if (value.seconds !== undefined) return Number(value.seconds) * 1000;
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? 0 : date.getTime();
    };

export const formatPercent = (value, digits = 1) =>
        Number.isFinite(Number(value))
            ? `${Number(value).toLocaleString('es-AR', {
                minimumFractionDigits: digits,
                maximumFractionDigits: digits
            })}%`
            : '—';

export const formatPoints = (value) => {
        if (!Number.isFinite(Number(value))) return '—';
        const numeric = Number(value);
        return `${numeric > 0 ? '+' : ''}${numeric.toLocaleString('es-AR', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
        })} pts`;
    };

export const parseLocalizedPrice = (value) => {
        const raw = String(value ?? '')
            .trim()
            .replace(/[^0-9,.-]/g, '');

        if (!raw) return NaN;

        const lastComma = raw.lastIndexOf(',');
        const lastDot = raw.lastIndexOf('.');

        if (lastComma >= 0 && lastDot >= 0) {
            const decimalSeparator = lastComma > lastDot ? ',' : '.';
            const thousandsSeparator = decimalSeparator === ',' ? /\./g : /,/g;
            const normalized = raw
                .replace(thousandsSeparator, '')
                .replace(decimalSeparator, '.');
            return Number(normalized);
        }

        if (lastComma >= 0) {
            const decimals = raw.length - lastComma - 1;
            return Number(
                decimals === 3
                    ? raw.replace(/,/g, '')
                    : raw.replace(',', '.')
            );
        }

        if (lastDot >= 0) {
            const decimals = raw.length - lastDot - 1;
            return Number(
                decimals === 3
                    ? raw.replace(/\./g, '')
                    : raw
            );
        }

        return Number(raw);
    };

export const roundRetailPrice = (rawPrice) =>
        calculateRoundedSalePrice(rawPrice, 0, { roundTo: 100, midpointDown: true });

export const grossMarginPercent = (price, cost) => {
        const salePrice = Number(price) || 0;
        const unitCost = Number(cost) || 0;
        return salePrice > 0 ? ((salePrice - unitCost) / salePrice) * 100 : null;
    };

export const targetPriceForMargin = (cost, targetMargin) => {
        const unitCost = Number(cost) || 0;
        const target = Number(targetMargin) || 0;
        if (unitCost <= 0 || target <= 0 || target >= 100) return 0;

        return roundRetailPrice(unitCost / (1 - target / 100));
    };

export const markupForPrice = (cost, price) => {
        const unitCost = Number(cost) || 0;
        const salePrice = Number(price) || 0;
        if (unitCost <= 0 || salePrice <= 0) return 0;
        return ((salePrice / unitCost) - 1) * 100;
    };

