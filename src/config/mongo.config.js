import mongoose from 'mongoose';

// La URI de MongoDB Atlas debe venir del archivo .env. Ya no hay un valor por defecto:
// así nunca se conecta en silencio a una base local que no era la esperada.
const conexion = async () => {
    const URI_MONGO = process.env.URI_MONGO;

    if ( ! URI_MONGO ) {
        console.error( 'URI_MONGO es obligatorio. Defínelo en el archivo .env (copia .env.example).' );
        process.exit( 1 );
    }

    try {
        await mongoose.connect( URI_MONGO );
        console.log( 'Conectado a la base de datos MongoDB' );
    }
    catch ( error ) {
        console.error( 'Error al conectar a la base de datos:', error.message );
        process.exit( 1 );      // Sin base de datos la API no sirve: se detiene
    }
}

export default conexion;
