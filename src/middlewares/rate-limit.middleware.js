import { rateLimit } from 'express-rate-limit';

// Límites de peticiones por IP. Los valores se pueden ajustar desde el .env.
const toNumber = ( value, fallback ) => {
    const parsed = Number( value );
    return Number.isInteger( parsed ) && parsed > 0 ? parsed : fallback;
};

const buildLimiter = ({ windowMs, limit, msg }) => rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',     // Envía RateLimit-* para que el frontend sepa cuánto falta
    legacyHeaders: false,
    handler: ( req, res ) => res.status( 429 ).json({ msg })
});

// Límite general para toda la API (protege contra ráfagas de peticiones).
const globalLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    limit: toNumber( process.env.RATE_LIMIT_GLOBAL_MAX, 1000 ),
    msg: 'Demasiadas peticiones. Intenta de nuevo en unos minutos'
});

// Login y registro: frena la fuerza bruta de contraseñas y el registro masivo de cuentas.
const authLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    limit: toNumber( process.env.RATE_LIMIT_AUTH_MAX, 20 ),
    msg: 'Demasiados intentos de autenticación. Intenta de nuevo en 15 minutos'
});

// Radicación pública (y anónima) de PQRS: evita el spam.
const pqrsCreateLimiter = buildLimiter({
    windowMs: 60 * 60 * 1000,
    limit: toNumber( process.env.RATE_LIMIT_PQRS_MAX, 10 ),
    msg: 'Has radicado demasiadas PQRS en poco tiempo. Intenta de nuevo más tarde'
});

export {
    globalLimiter,
    authLimiter,
    pqrsCreateLimiter
};

export const forgotPasswordLimiter = buildLimiter({ windowMs: 15 * 60 * 1000, limit: 5, msg: 'Demasiadas solicitudes de recuperación. Intenta en 15 minutos' });
export const resetPasswordLimiter = buildLimiter({ windowMs: 15 * 60 * 1000, limit: 15, msg: 'Demasiados intentos de recuperación. Intenta en 15 minutos' });
