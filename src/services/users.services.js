import UserModel from '../models/user.model.js';
import { ROLES } from '../constants/roles.js';
import CartModel from '../models/cart.model.js';
import OrderModel from '../models/order.model.js';
import PqrsModel from '../models/pqrs.model.js';
import InventoryMovementModel from '../models/inventory-movement.model.js';
import ProductModel from '../models/product.model.js';
import SupplierModel from '../models/supplier.model.js';

// Crear un usuario.
const dbCreateUser = async ( newUser ) => UserModel.create( newUser );

// Consultar usuarios con filtros opcionales.
//   status: true (solo activos, por defecto) | false (solo inactivos) | 'all' (todos)
//   role:   filtra por rol (opcional)
const dbGetUsers = async ({ status = true, role } = {}) => {
    const filter = {};

    if ( status !== 'all' ) filter.status = status;
    if ( role ) filter.role = role;

    return UserModel.find( filter ).sort({ createdAt: -1 });
};

// Consultar usuario por correo.
const dbGetUserByEmail = async ( email, { status = true, withPassword = false } = {} ) => {
    const query = UserModel.findOne({ email, status });

    if ( withPassword ) {
        query.select( '+password +tokenVersion' );
    }

    return query;
};

// Consultar usuario por ID, únicamente si está activo (lo usan los middlewares de autenticación).
const dbGetUserById = async ( id, status = true ) =>
    UserModel.findOne({ _id: id, status }).select('+tokenVersion');

// Consultar usuario por ID sin importar su estado (lo usa la administración de usuarios).
const dbGetUserByIdIncludingInactive = async ( id ) =>
    UserModel.findById( id );

// Actualizar información del usuario.
const dbUpdateUserById = async ( id, updates ) =>
    UserModel.findByIdAndUpdate( id, { $set: {...updates,...(updates.email?{emailVerifiedAt:null}:{})}, ...((updates.password || updates.email || updates.role) ? { $inc: { tokenVersion: 1 }, $unset: { resetTokenHash: 1, resetTokenExpiresAt: 1 } } : {}) }, {
        returnDocument: 'after',
        runValidators: true
    });

// Cambiar el estado de un usuario.
const dbUpdateUserStatus = async ( id, status ) =>
    UserModel.findByIdAndUpdate(
        id,
        { $set: { status }, ...(!status ? { $inc: { tokenVersion: 1 }, $unset: { resetTokenHash: 1, resetTokenExpiresAt: 1 } } : {}) },
        { returnDocument: 'after', runValidators: true }
    );

// Contar gerentes generales activos.
const dbCountActiveManagers = async () =>
    UserModel.countDocuments({
        role: ROLES.GERENTE_GENERAL,
        status: true
    });

// Consultar referencias antes de eliminar para conservar la integridad de los registros.
const dbGetUserDependencies = async ( id ) => {
    const checks = [
        [ 'carritos', CartModel.exists({ user: id }) ],
        [ 'pedidos', OrderModel.exists({ $or: [{ user: id }, { 'statusHistory.changedBy': id }] }) ],
        [ 'PQRS', PqrsModel.exists({ usuario: id }) ],
        [ 'movimientos de inventario', InventoryMovementModel.exists({ performedBy: id }) ],
        [ 'productos', ProductModel.exists({ $or: [{ createdBy: id }, { updatedBy: id }] }) ],
        [ 'proveedores', SupplierModel.exists({ $or: [{ createdBy: id }, { updatedBy: id }] }) ],
        [ 'usuarios creados', UserModel.exists({ createdBy: id, _id: { $ne: id } }) ]
    ];

    const results = await Promise.all( checks.map( ([, query]) => query ) );
    return checks.filter( (_, index) => results[index] ).map( ([name]) => name );
};

// Eliminar físicamente un usuario.
const dbDeleteUserById = async ( id ) =>
    UserModel.findByIdAndDelete( id );

export {
    dbCreateUser,
    dbGetUsers,
    dbGetUserByEmail,
    dbGetUserById,
    dbGetUserByIdIncludingInactive,
    dbUpdateUserById,
    dbUpdateUserStatus,
    dbCountActiveManagers,
    dbDeleteUserById,
    dbGetUserDependencies
};
