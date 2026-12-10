import PqrsModel from '../models/pqrs.model.js';

// Datos del usuario que se muestran junto a cada PQRS (no se expone nada sensible).
const USER_FIELDS = 'name lastName email';

// Registrar una nueva PQRS en la base de datos
const dbCreatePqrs = async ( newPqrs ) => {
    return await PqrsModel.create( newPqrs );
};

// Consultar todas las PQRS registradas, de la más reciente a la más antigua
const dbGetPqrs = async () => {
    return await PqrsModel.find().sort({ fecha: -1 }).populate( 'usuario', USER_FIELDS );
};

// Consultar una PQRS por su identificador
const dbGetPqrsById = async ( id ) => {
    return await PqrsModel.findById( id ).populate( 'usuario', USER_FIELDS );
};

// Actualizar uno o varios campos de una PQRS (lo usan PUT y PATCH)
const dbUpdatePqrs = async ( id, changes ) => {
    return await PqrsModel.findOneAndUpdate(
        { _id: id },
        { $set: changes },
        {
            returnDocument: 'after',
            runValidators: true
        }
    );
};

// Eliminar una PQRS por su identificador
const dbDeletePqrs = async ( id ) => {
    return await PqrsModel.findByIdAndDelete( id );
};

export {
    dbCreatePqrs,
    dbGetPqrs,
    dbGetPqrsById,
    dbUpdatePqrs,
    dbDeletePqrs
};
