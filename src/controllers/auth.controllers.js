import {issueSession,renewSession} from '../services/enterprise-sessions.js';
import {queueNotice} from '../services/enterprise-mail.js';
import { generatePassword, verifyPassword } from '../helpers/bcrypt.helpers.js';
import { generateToken } from '../helpers/jwt.helpers.js';
import { isValidPassword, PASSWORD_MESSAGE } from '../helpers/validators.helpers.js';
import handleMongooseError from '../helpers/handle-mongoose-error.helper.js';
import { dbCreateUser, dbGetUserByEmail } from '../services/users.services.js';
import UserModel from '../models/user.model.js';
import { Document_Type } from '../constants/DocumentType.js';
import { ROLES } from '../constants/roles.js';

// Datos que viajan dentro del token (nada sensible)
const buildPayload = ( user ) => ({
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    version: user.tokenVersion ?? 0
});

// POST /api/auth/register  -> Registro público: SIEMPRE crea un CLIENTE
const registerUser = async ( req, res ) => {
    try {
        const { email, password } = req.body ?? {};
        if (typeof email !== 'string' || typeof password !== 'string') return res.status(400).json({msg:'Correo y contraseña son obligatorios'});
        if (Object.keys(req.body ?? {}).some(key => !['email','password'].includes(key))) return res.status(400).json({msg:'El registro público solo admite correo y contraseña'});
        const normalizedEmail = email.trim().toLowerCase();
        if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(normalizedEmail) || normalizedEmail.length > 254) return res.status(400).json({msg:'Correo inválido'});
        if (normalizedEmail.endsWith('@dotacionesfortuna.ij')) return res.status(400).json({msg:'Correo reservado para el personal'});
        if (!isValidPassword(password)) return res.status(400).json({msg:PASSWORD_MESSAGE});
        const newUser = await dbCreateUser({name:'Cliente', email:normalizedEmail, password:await generatePassword(password), role:ROLES.CLIENTE});

        // Se genera token para que el cliente quede con sesión iniciada al registrarse
        const token = await issueSession(buildPayload(newUser),req);

        return res.status( 201 ).json({
            msg: 'Usuario registrado con éxito',
            token,
            data: newUser       // El toJSON del modelo elimina el password
        });
    }
    catch ( error ) {
        const validationErrors = handleMongooseError( error );

        if ( validationErrors ) {
            return res.status( 400 ).json( validationErrors );
        }

        console.error( error );
        return res.status( 500 ).json({ msg: 'No se pudo registrar el usuario' });
    }
}

// POST /api/auth/login
const loginUser = async ( req, res ) => {
    try {
        const { email, password } = req.body ?? {};

        if ( ! email || ! password ) {
            return res.status( 400 ).json({ msg: 'Los campos email y password son obligatorios' });
        }

        if ( typeof email !== 'string' || typeof password !== 'string' ) {
            return res.status( 400 ).json({ msg: 'Los campos email y password deben ser texto' });
        }

        if (Object.keys(req.body ?? {}).some(k => !['email','password'].includes(k)) || !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email.trim()) || email.length > 254 || password.length > 50 || Buffer.byteLength(password,'utf8') > 72) return res.status(400).json({msg:'Datos de acceso inválidos; solo se admite correo y contraseña'});

        const userFound = await dbGetUserByEmail( email.trim().toLowerCase(), { withPassword: true } );

        // Mismo mensaje si el correo no existe o la contraseña es incorrecta:
        // así no se revela qué correos están registrados.
        const isValid = userFound
            ? await verifyPassword( password, userFound.password )
            : false;

        if ( ! isValid ) {
            return res.status( 401 ).json({ msg: 'Credenciales inválidas' });
        }

        const token = await issueSession(buildPayload(userFound),req);

        return res.json({
            msg: 'Inicio de sesión exitoso',
            token,
            data: userFound     // El toJSON del modelo elimina el password
        });
    }
    catch ( error ) {
        console.error( error );
        return res.status( 500 ).json({ msg: 'No se pudo iniciar sesión' });
    }
}

// GET /api/auth/renew-token  -> (requiere authMiddleware) devuelve un token nuevo y los datos del usuario
const renewToken = async ( req, res ) => {
    const userFound = req.userFound;        // Lo dejó authMiddleware

    const token=req.authPayload?.sid ? await renewSession(buildPayload(userFound),req.authPayload.sid) : await issueSession(buildPayload(userFound),req);
    if(!token)return res.status(401).json({msg:'Sesión revocada'});
    return res.json({
        msg: 'Sesión válida',
        token,
        data: userFound
    });
}

export {
    registerUser,
    loginUser,
    renewToken
}

// Perfil propio: no acepta rol, estado ni campos de auditoría.
export const updateProfile = async (req, res) => {
    try {
        const { name, lastName, documentType, documentNumber } = req.body ?? {};
        if (typeof name !== 'string' || typeof lastName !== 'string') return res.status(400).json({ msg: 'Nombre y apellido deben ser texto' });
        const updates = {name:name.trim(), lastName:lastName.trim()};
        const filter={_id:req.userFound._id,status:true};
        if (documentType !== undefined || documentNumber !== undefined) {
            const existing=req.userFound;
            const same=documentType===existing.documentType && documentNumber===existing.documentNumber;
            if(!same) {
                if(existing.documentType || existing.documentNumber || existing.role!==ROLES.CLIENTE) return res.status(400).json({msg:'El documento de identidad registrado no puede modificarse'});
                if (!Document_Type.includes(documentType) || typeof documentNumber !== 'string' || documentNumber.trim().length < 3 || documentNumber.trim().length > 30) return res.status(400).json({msg:'Documento inválido; completa ambos campos'});
                // Solo una vez, incluso con dos solicitudes concurrentes.
                filter.role=ROLES.CLIENTE; filter.documentType={$in:[null,'']}; filter.documentNumber={$in:[null,'']};
                Object.assign(updates,{documentType,documentNumber:documentNumber.trim()});
            }
        }
        const user = await UserModel.findOneAndUpdate(filter, {$set: updates}, {returnDocument: 'after', runValidators: true}).select('+tokenVersion');
        if(!user && filter.documentNumber) return res.status(409).json({msg:'El documento ya fue registrado; recarga el perfil'});
        if (!user) return res.status(401).json({msg: 'Sesión inválida'});
        const token=req.authPayload?.sid ? await renewSession(buildPayload(user),req.authPayload.sid) : await issueSession(buildPayload(user),req);
        if(!token)return res.status(401).json({msg:'Sesión revocada'});
        return res.json({data: user, token, msg: 'Perfil actualizado'});
    } catch (error) { return res.status(error.code === 11000 ? 409 : error.name === 'ValidationError' ? 400 : 500).json({msg: error.code === 11000 ? 'Documento ya registrado' : error.name === 'ValidationError' ? error.message : 'No se pudo actualizar el perfil'}); }
};
export const changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body ?? {};
        if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !isValidPassword(newPassword)) return res.status(400).json({msg: PASSWORD_MESSAGE});
        const user = await UserModel.findOne({_id: req.userFound._id, status: true}).select('+password +tokenVersion');
        if (!user || !await verifyPassword(currentPassword, user.password)) return res.status(400).json({msg: 'Contraseña actual incorrecta'});
        const hash = await generatePassword(newPassword);
        const result = await UserModel.updateOne({_id:user._id, password:user.password, status:true}, {$set:{password:hash},$unset:{resetTokenHash:1,resetTokenExpiresAt:1},$inc:{tokenVersion:1}});
        if (!result.modifiedCount) return res.status(409).json({msg:'La cuenta cambió; vuelve a iniciar sesión'});
        await queueNotice(user._id,'Cambio de contraseña | Fortuna IJ','La contraseña de tu cuenta fue actualizada. Si no reconoces el cambio, contacta a la empresa.').catch(()=>console.error('No se pudo registrar aviso de seguridad'));
        return res.json({msg: 'Contraseña actualizada'});
    } catch (error) { return res.status(500).json({msg: 'No se pudo actualizar la contraseña'}); }
};
