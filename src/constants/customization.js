import HttpError from '../helpers/http-error.helper.js';

export const EMBROIDERY_TYPES = Object.freeze(['SIN_BORDADO', 'TEXTO', 'LOGO']);
const invalid = message => { throw new HttpError(400, message); };

// Solo se aceptan especificaciones textuales. La variante y el precio son del servidor.
export function normalizeCustomization(input) {
    if (input === undefined) input = {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Personalización inválida');
    const allowed = ['embroidery', 'embroideryDetail', 'embroideryLocation', 'sampleReference', 'toneNote'];
    if (Object.keys(input).some(key => !allowed.includes(key))) invalid('Campos de personalización no permitidos');
    const text = (key, max) => {
        const value = input[key] === undefined ? '' : input[key];
        if (typeof value !== 'string' || value.trim().length > max) invalid(`${key}: texto de máximo ${max} caracteres`);
        return value.trim();
    };
    const embroidery = input.embroidery === undefined ? 'SIN_BORDADO' : input.embroidery;
    if (!EMBROIDERY_TYPES.includes(embroidery)) invalid('Tipo de bordado inválido');
    const embroideryDetail = text('embroideryDetail', 200);
    const embroideryLocation = text('embroideryLocation', 80);
    const sampleReference = text('sampleReference', 150);
    const toneNote = text('toneNote', 100);
    if (embroidery !== 'SIN_BORDADO' && (!embroideryDetail || !embroideryLocation)) invalid('Indica el diseño y la ubicación del bordado');
    if (embroidery === 'SIN_BORDADO' && (embroideryDetail || embroideryLocation)) invalid('No ingreses detalles de bordado si no lo solicitas');
    return { embroidery, embroideryDetail, embroideryLocation, sampleReference, toneNote };
}
export function sameCustomization(a, b) {
    return JSON.stringify(normalizeCustomization(a)) === JSON.stringify(normalizeCustomization(b));
}
export function storedCustomization(value) {
    return normalizeCustomization(value?.toObject ? value.toObject() : value);
}
export const variantSnapshot = product => ({ code: product.code || '', material: product.material || '', color: product.color || '', size: product.size || 'N/A' });
