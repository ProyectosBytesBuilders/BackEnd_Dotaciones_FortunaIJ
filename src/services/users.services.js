import UserModel from '../models/user.model.js';

// Registrar un usuario en la BD (Mongoose valida contra el Schema)
const dbCreateUser = async ( newUser ) => {
    return await UserModel.create( newUser );
}

const dbDeleteUserById = async(id) => {
    return await User.findByIdAndDelete(id);
}

// Buscar por correo. withPassword: true solo para el login (necesita el hash para comparar).
const dbGetUserByEmail = async ( email, { status = true, withPassword = false } = {} ) => {
    const filter = {email};

    if(status !== null && status !== undefined){
        filter.status = status;
    }
        const query = UserModel.findOne(filter);

    if ( withPassword ) query.select( '+password' );

    return await query;
}

// Buscar por id (solo usuarios activos por defecto)
const dbGetUserById = async ( id, status = true ) => {
    return await UserModel.findOne({ _id: id, status });
}


const dbGetUserByResetToken = async(hashedToken) => {
    return await UserModel.findOne({
        resetPasswordToken: hashedToken,
        resetPasswordExpires: {$gt: Date.now()},
        status: true
    }).select('+password +resetPasswordToken +resetPasswordExpires');
}

export {
    dbCreateUser,
    dbGetUserByEmail,
    dbGetUserById,
    dbDeleteUserById,
    dbGetUserByResetToken
}
