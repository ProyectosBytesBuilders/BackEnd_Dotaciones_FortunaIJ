import jwt from 'jsonwebtoken';

const ALGORITHM = 'HS256';

// La duración sale de JWT_EXPIRES_IN (.env). Si no existe, se usa 1 hora.
const getExpiresIn = () => process.env.JWT_EXPIRES_IN || '1h';

// Crea el token. El payload es legible por cualquiera: NUNCA incluyas contraseñas ni datos sensibles.
const generateToken = ( payload ) => {
    return jwt.sign( payload, process.env.JWT_SECRET, {
        algorithm: ALGORITHM,
        expiresIn: getExpiresIn()
    });
}

// Devuelve el payload si el token es válido; null si es inválido, fue alterado o ya expiró.
const validateToken = ( token ) => {
    try {
        return jwt.verify( token, process.env.JWT_SECRET, { algorithms: [ ALGORITHM ] } );
    }
    catch ( error ) {
        return null;
    }
}

export {
    generateToken,
    validateToken
}
