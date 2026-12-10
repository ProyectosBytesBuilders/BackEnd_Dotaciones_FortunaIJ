import {queueNotice,sendEnterpriseMail} from '../services/enterprise-mail.js';
import { isValidObjectId } from 'mongoose';
import { generatePassword } from '../helpers/bcrypt.helpers.js';
import { randomBytes } from 'node:crypto';
import { requestForAccount } from './password-reset.controllers.js';
import handleMongooseError from '../helpers/handle-mongoose-error.helper.js';
import {
    dbCreateUser,
    dbGetUsers,
    dbGetUserByEmail,
    dbGetUserByIdIncludingInactive,
    dbUpdateUserById,
    dbUpdateUserStatus,
    dbCountActiveManagers,
    dbDeleteUserById,
    dbGetUserDependencies
} from '../services/users.services.js';
import { ROLES, ROLES_LIST } from '../constants/roles.js';
import { Document_Type } from '../constants/DocumentType.js';

// Valida el :id de la URL antes de consultar MongoDB (evita errores 500 por ids mal formados).
const invalidIdResponse = ( res ) =>
    res.status( 400 ).json({ msg: 'El id del usuario no tiene un formato válido' });

// Convierte los errores de Mongoose en 400 y deja lo demás como 500.
const handleError = ( error, res, fallbackMsg ) => {
    const validationErrors = handleMongooseError( error );

    if ( validationErrors ) {
        return res.status( 400 ).json( validationErrors );
    }

    console.error( error );
    return res.status( 500 ).json({ msg: fallbackMsg });
};

// GET /api/users?status=true|false|all&role=CLIENTE
// Por defecto lista solo usuarios activos. Con status=all o status=false el gerente puede ver los inactivos.
const getUsers = async ( req, res ) => {
    try {
        const { status = 'true', role } = req.query;

        if ( typeof status !== 'string' || ![ 'true', 'false', 'all' ].includes( status ) ) {
            return res.status( 400 ).json({ msg: 'El filtro status debe ser true, false o all' });
        }

        if ( role !== undefined && ( typeof role !== 'string' || ! ROLES_LIST.includes( role ) ) ) {
            return res.status( 400 ).json({ msg: `El filtro role debe ser uno de: ${ ROLES_LIST.join( ', ' ) }` });
        }

        const users = await dbGetUsers({
            status: status === 'all' ? 'all' : status === 'true',
            role
        });

        return res.status( 200 ).json({
            msg: 'Usuarios consultados correctamente',
            total: users.length,
            data: users
        });
    } catch ( error ) {
        return handleError( error, res, 'No se pudieron consultar los usuarios' );
    }
};

// GET /api/users/:id  (el gerente puede consultar también usuarios inactivos)
const getUserById = async ( req, res ) => {
    try {
        const { id } = req.params;

        if ( ! isValidObjectId( id ) ) return invalidIdResponse( res );

        const userFound = await dbGetUserByIdIncludingInactive( id );

        if ( ! userFound ) {
            return res.status( 404 ).json({ msg: 'Usuario no encontrado' });
        }

        return res.status( 200 ).json({
            msg: 'Usuario consultado correctamente',
            data: userFound
        });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo consultar el usuario' );
    }
};

// POST /api/users: cuenta administrativa con enlace de establecimiento de contraseña.
const createUser = async ( req, res ) => {
    try {
        if (Object.keys(req.body ?? {}).some(k => !['name','lastName','documentType','documentNumber','email','role'].includes(k))) return res.status(400).json({msg:'No se admite asignar contraseñas ni otros campos. El usuario establece su contraseña por correo.'});
        const {
            name,
            lastName = '',
            documentType,
            documentNumber,
            email,
            role
        } = req.body ?? {};

        if ( ! name || ! documentType || ! documentNumber || ! email || ! role ) {
            return res.status( 400 ).json({
                msg: 'Los campos name, documentType, documentNumber, email y role son obligatorios'
            });
        }

        // Evita inyección NoSQL: todos los valores deben ser texto real.
        const values = [ name, lastName, documentType, documentNumber, email, role ];

        if ( values.some( value => typeof value !== 'string' ) ) {
            return res.status( 400 ).json({ msg: 'Todos los campos deben contener texto' });
        }

        if ( ! ROLES_LIST.includes( role ) ) {
            return res.status( 400 ).json({
                msg: `Rol inválido. Los roles permitidos son: ${ ROLES_LIST.join( ', ' ) }`
            });
        }

        if ( ! Document_Type.includes( documentType.trim().toUpperCase() ) ) {
            return res.status( 400 ).json({
                msg: `Tipo de documento inválido. Los permitidos son: ${ Document_Type.join( ', ' ) }`
            });
        }

        // Se genera un secreto aleatorio no entregado ni registrado; solo el titular
        // puede establecer una contraseña utilizable mediante el enlace de correo.
        const hashPassword = await generatePassword(randomBytes(32).toString('base64url'));

        const newUser = await dbCreateUser({
            name: name.trim(),
            lastName: lastName.trim(),
            documentType: documentType.trim().toUpperCase(),
            documentNumber: documentNumber.trim(),
            email: email.trim().toLowerCase(),
            password: hashPassword,
            role,
            status: true,
            createdBy: req.userFound._id
        });

        const invitation = await requestForAccount(newUser._id);
        return res.status(201).json({
            msg: invitation.status === 202 ? 'Usuario creado. Solicitud de correo de activación aceptada por SMTP.' : 'Usuario creado, pero no se pudo enviar el enlace. Usa Enviar recuperación de contraseña cuando el correo esté disponible.',
            recoveryMailAccepted: invitation.status === 202,
            data: newUser
        });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo crear el usuario' );
    }
};

// PUT /api/users/:id: los administradores no pueden asignar contraseñas.
const updateUser = async ( req, res ) => {
    try {
        if (Object.keys(req.body ?? {}).some(k => !['name','lastName','documentType','documentNumber','email','role'].includes(k))) return res.status(400).json({msg:'No se admite modificar contraseñas ni campos de seguridad desde la administración. Usa la recuperación por correo.'});
        const { id } = req.params;

        if ( ! isValidObjectId( id ) ) return invalidIdResponse( res );

        const {
            name,
            lastName,
            documentType,
            documentNumber,
            email,
            role
        } = req.body ?? {};

        const userFound = await dbGetUserByIdIncludingInactive( id );

        if ( ! userFound ) {
            return res.status( 404 ).json({ msg: 'Usuario no encontrado' });
        }

        // Un gerente no puede quitarse su propio rol.
        if ( userFound._id.toString() === req.userFound._id.toString() &&
            role !== undefined && role !== ROLES.GERENTE_GENERAL ) {
            return res.status( 400 ).json({
                msg: 'No puedes quitarte tu propio rol de gerente general'
            });
        }

        const updates = {};

        if ( name !== undefined ) {
            if ( typeof name !== 'string' || name.trim().length < 3 ) {
                return res.status( 400 ).json({ msg: 'El nombre debe tener al menos 3 caracteres' });
            }
            updates.name = name.trim();
        }

        if ( lastName !== undefined ) {
            if ( typeof lastName !== 'string' ) {
                return res.status( 400 ).json({ msg: 'El apellido debe ser texto' });
            }
            updates.lastName = lastName.trim();
        }

        // El gerente puede enviar los valores anteriores por compatibilidad, pero nunca alterarlos.
        if ((documentType !== undefined && documentType !== userFound.documentType) ||
            (documentNumber !== undefined && documentNumber !== userFound.documentNumber)) {
            return res.status(400).json({msg:'El documento de identidad registrado no puede modificarse desde la administración'});
        }

        if ( email !== undefined ) {
            if ( typeof email !== 'string' || ! email.trim() ) {
                return res.status( 400 ).json({ msg: 'El correo electrónico no es válido' });
            }
            const normalized = email.trim().toLowerCase();
            if (normalized !== userFound.email) {
                if (![ROLES.EMPLEADO, ROLES.ADMIN_INVENTARIO].includes(userFound.role) ||
                    (role !== undefined && role !== userFound.role)) {
                    return res.status(400).json({msg:'Solo se permite cambiar el correo del personal sin cambiar su rol en la misma operación.'});
                }
                if (normalized.length > 254 || !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(normalized)) {
                    return res.status(400).json({msg:'El correo electrónico no es válido'});
                }
                const existing = await dbGetUserByEmail(normalized, {status: {$in: [true, false]}});
                if (existing) return res.status(400).json({msg:'El correo electrónico ya se encuentra registrado'});
                updates.email = normalized;
            }
        }

        if ( role !== undefined ) {
            if ( typeof role !== 'string' || ! ROLES_LIST.includes( role ) ) {
                return res.status( 400 ).json({
                    msg: `Rol inválido. Los roles permitidos son: ${ ROLES_LIST.join( ', ' ) }`
                });
            }

            // Evita dejar el sistema sin un gerente general activo.
            // Solo aplica si el usuario que pierde el rol es un gerente que está activo.
            if ( userFound.status && userFound.role === ROLES.GERENTE_GENERAL && role !== ROLES.GERENTE_GENERAL ) {
                const activeManagers = await dbCountActiveManagers();

                if ( activeManagers <= 1 ) {
                    return res.status( 400 ).json({
                        msg: 'No puedes cambiar el rol del último gerente general activo'
                    });
                }
            }

            if (role !== ROLES.CLIENTE && (!(updates.documentType || userFound.documentType) || !(updates.documentNumber || userFound.documentNumber))) return res.status(400).json({msg:'Completa el documento antes de asignar un rol de personal'});
            updates.role = role;
        }

        if ( Object.keys( updates ).length === 0 ) {
            return res.status( 400 ).json({ msg: 'No se proporcionaron campos válidos para actualizar' });
        }

        const updatedUser = await dbUpdateUserById( id, updates );
        if(process.env.ENTERPRISE_EMAIL_ENABLED==='true' && userFound.emailVerifiedAt && !userFound.sampleData && updates.email){
            await sendEnterpriseMail(userFound.email,'Aviso de seguridad | Fortuna IJ','El correo de acceso de tu cuenta fue cambiado por la administración. Si no reconoces la modificación, contacta a la empresa.').catch(()=>console.error('No se pudo enviar aviso de cambio de correo'));
        }else if(updates.role&&updates.role!==userFound.role){await queueNotice(id,'Aviso de seguridad | Fortuna IJ','Los permisos de tu cuenta fueron modificados por la administración.').catch(()=>console.error('No se pudo registrar aviso de seguridad'));}

        return res.status( 200 ).json({
            msg: 'Usuario actualizado correctamente',
            data: updatedUser
        });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo actualizar el usuario' );
    }
};

// PATCH /api/users/:id/status  body: { status: true | false }
// Activa o desactiva. Como busca sin filtrar por estado, también sirve para REACTIVAR usuarios inactivos.
const updateUserStatus = async ( req, res ) => {
    try {
        const { id } = req.params;
        const { status } = req.body ?? {};

        if ( ! isValidObjectId( id ) ) return invalidIdResponse( res );

        if ( typeof status !== 'boolean' ) {
            return res.status( 400 ).json({ msg: 'El campo status debe ser true o false' });
        }

        if ( id === req.userFound._id.toString() && status === false ) {
            return res.status( 400 ).json({ msg: 'No puedes desactivar tu propia cuenta' });
        }

        const userFound = await dbGetUserByIdIncludingInactive( id );

        if ( ! userFound ) {
            return res.status( 404 ).json({ msg: 'Usuario no encontrado' });
        }

        // Si ya está en el estado pedido no hay nada que cambiar.
        if ( userFound.status === status ) {
            return res.status( 200 ).json({
                msg: status ? 'El usuario ya estaba activo' : 'El usuario ya estaba desactivado',
                data: userFound
            });
        }

        if ( userFound.role === ROLES.GERENTE_GENERAL && status === false ) {
            const activeManagers = await dbCountActiveManagers();

            if ( activeManagers <= 1 ) {
                return res.status( 400 ).json({
                    msg: 'No puedes desactivar al último gerente general activo'
                });
            }
        }

        const updatedUser = await dbUpdateUserStatus( id, status );

        return res.status( 200 ).json({
            msg: status ? 'Usuario activado correctamente' : 'Usuario desactivado correctamente',
            data: updatedUser
        });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo cambiar el estado del usuario' );
    }
};

// DELETE /api/users/:id (eliminación física, si no existen referencias).
const deleteUser = async ( req, res ) => {
    try {
        const { id } = req.params;

        if ( ! isValidObjectId( id ) ) return invalidIdResponse( res );

        const userFound = await dbGetUserByIdIncludingInactive( id );

        if ( ! userFound ) {
            return res.status( 404 ).json({ msg: 'Usuario no encontrado' });
        }

        if ( userFound._id.toString() === req.userFound._id.toString() ) {
            return res.status( 400 ).json({ msg: 'No puedes eliminar tu propia cuenta' });
        }

        if ( userFound.status && userFound.role === ROLES.GERENTE_GENERAL ) {
            const activeManagers = await dbCountActiveManagers();

            if ( activeManagers <= 1 ) {
                return res.status( 400 ).json({
                    msg: 'No puedes eliminar al último gerente general activo'
                });
            }
        }

        // No borrar usuarios con registros relacionados ni eliminar su historial en cascada.
        const dependencies = await dbGetUserDependencies( userFound._id );

        if ( dependencies.length > 0 ) {
            return res.status( 409 ).json({
                msg: `No se puede eliminar el usuario porque tiene registros relacionados: ${ dependencies.join( ', ' ) }. Puedes bloquear su cuenta.`,
                dependencies
            });
        }

        const deletedUser = await dbDeleteUserById( userFound._id );

        if ( ! deletedUser ) {
            return res.status( 404 ).json({ msg: 'Usuario no encontrado' });
        }

        return res.status( 200 ).json({
            msg: 'Usuario eliminado permanentemente',
            data: { _id: deletedUser._id }
        });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo eliminar el usuario' );
    }
};

export {
    getUsers,
    getUserById,
    createUser,
    updateUser,
    updateUserStatus,
    deleteUser
};
