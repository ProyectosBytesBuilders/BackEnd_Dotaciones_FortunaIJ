/**
 * Convierte los errores de Mongoose en una respuesta con el formato unificado de la API:
 *   { msg: 'texto general', errors: { campo: 'mensaje' } }
 * Devuelve null si el error no es de Mongoose (en ese caso es un error 500).
 *
 * Uso en un controlador:
 *   const validationErrors = handleMongooseError( error );
 *   if ( validationErrors ) return res.status( 400 ).json( validationErrors );
 */
const handleMongooseError = ( error ) => {
    // 1. Validación del Schema (required, minlength, match, enum, ...)
    if ( error.name === 'ValidationError' ) {
        const errors = {};

        for ( const field in error.errors ) {
            errors[ field ] = error.errors[ field ].message;
        }

        return { msg: 'Los datos enviados no son válidos', errors };
    }

    // 2. Valor único duplicado (ej: correo ya registrado)
    if ( error.code === 11000 ) {
        const field = Object.keys( error.keyValue ?? {} )[ 0 ] ?? 'campo';
        const message = `El ${ field } '${ error.keyValue?.[ field ] }' ya se encuentra registrado`;

        return { msg: message, errors: { [ field ]: message } };
    }

    // 3. Id con formato inválido
    if ( error.name === 'CastError' ) {
        const message = `El valor '${ error.value }' no es válido para el campo ${ error.path }`;

        return { msg: message, errors: { [ error.path ]: message } };
    }

    return null;
};

export default handleMongooseError;
