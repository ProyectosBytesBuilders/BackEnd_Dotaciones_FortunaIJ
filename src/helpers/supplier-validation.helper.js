// Formato del proyecto, no certifica identidad fiscal ni titularidad telefónica.
export const NIT_PATTERN = /^(?!0+(?:-\d)?$)\d{6,12}(?:-\d)?$/;
export const PHONE_PATTERN = /^(?:\+57[ -]?)?[1-9]\d{6}(?:\d{3})?$/;
export const validNit = value => typeof value === 'string' && NIT_PATTERN.test(value.trim()) && !/^0+$/.test(value.trim().split('-')[0]);
export const validPhone = value => typeof value === 'string' && PHONE_PATTERN.test(value.trim());
export const validAddress = value => typeof value === 'string' && value.trim().length >= 5 && value.trim().length <= 150 && /^(?=.*[A-Za-zÀ-ÿ]).{5,150}$/.test(value.trim());
export const supplierRequiredErrors = data => {
    const errors = {};
    if (!validNit(data.nit)) errors.nit = 'NIT obligatorio: 6 a 12 dígitos, con dígito de verificación opcional separado por guion.';
    if (!validPhone(data.phone)) errors.phone = 'Teléfono obligatorio: 7 o 10 dígitos, sin ceros iniciales; prefijo +57 opcional.';
    if (!validAddress(data.address)) errors.address = 'Dirección obligatoria: 5 a 150 caracteres e incluir letras.';
    return errors;
};
