import {queueNotice} from './enterprise-mail.js';
import UserModel from '../models/user.model.js';
import mongoose from 'mongoose';
import {reserveMaterials,releaseMaterials} from './material-consumption.services.js';
import { randomBytes } from 'node:crypto';
import OrderModel from '../models/order.model.js';
import ProductModel from '../models/product.model.js';
import CartModel from '../models/cart.model.js';
import InventoryMovementModel from '../models/inventory-movement.model.js';
import HttpError from '../helpers/http-error.helper.js';
import { storedCustomization, variantSnapshot } from '../constants/customization.js';
import { ORDER_STATUS, ORDER_TRANSITIONS } from '../constants/order-status.js';
import { MOVEMENT_TYPES } from '../constants/inventory.constants.js';

// Número legible del pedido. Ej: PED-20261113-4F9K2A
const generateOrderNumber = () => {
    const date = new Date().toISOString().slice( 0, 10 ).replaceAll( '-', '' );
    const code = randomBytes( 4 ).toString( 'hex' ).toUpperCase().slice( 0, 6 );

    return `PED-${ date }-${ code }`;
}

// Atlas: pedido, existencias, Kardex y carrito se confirman juntos.
// Una sesión externa permite reutilizar la misma transacción en el seeder.
async function atomic(work, existingSession) {
    if (existingSession) return work(existingSession);
    const session = await mongoose.startSession();
    try {
        return await session.withTransaction(() => work(session));
    } finally { await session.endSession(); }
}

const registerOrderMovements = async (movements, {type, orderNumber, performedBy, reason}, session) => {
    if (!movements.length) return;
    await InventoryMovementModel.insertMany(movements.map(movement => ({
        ...movement, type, unitCost: movement.unitCost ?? 0,
        referenceDocument: orderNumber, productionOrder: orderNumber, reason, performedBy
    })), {session});
};

const restoreStock = async (items, session, finishedOnly=false) => {
    const restored = [];
    for (const item of items) {
        const updated = await ProductModel.findOneAndUpdate({_id:item.product,...(finishedOnly?{kind:"TERMINADO"}:{})},
            {$inc:{stock:item.quantity}}, {returnDocument:'after',session});
        if (!updated) throw new HttpError(409, 'No se encontró un producto del pedido para devolver el stock');
        restored.push({product:item.product,quantity:item.quantity,previousStock:updated.stock-item.quantity,newStock:updated.stock,unitCost:updated.unitPrice});
    }
    return restored;
};

const createOrderTransaction = async (user, {shippingAddress, notes, directItems, performedBy=user._id, counterSaleKey, counterSaleFingerprint}, existingSession) => atomic(async session => {
    const direct=Array.isArray(directItems);
    if(direct){
        const prior=await OrderModel.findOne({counterSaleKey}).select('+counterSaleFingerprint').session(session);
        if(prior){if(prior.counterSaleFingerprint!==counterSaleFingerprint)throw new HttpError(409,'La clave de esta venta ya fue utilizada con otros datos');return prior;}
        if(!await UserModel.exists({_id:user._id,status:true,role:'CLIENTE'}).session(session))throw new HttpError(409,'El cliente no está activo');
    }
    const cart = direct ? {items:directItems} : await CartModel.findOne({user:user._id}).session(session);
    if (!cart || !cart.items.length) throw new HttpError(400, 'El carrito está vacío');

    // 1. Foto de los productos con el precio ACTUAL (el cliente nunca envía precios)
    const products = await ProductModel.find({ _id: { $in: cart.items.map( i => i.product ) }, status: true, kind: "TERMINADO", salePrice: { $gt: 0 } }).session(session);
    const productsMap = new Map( products.map( p => [ String( p._id ), p ] ) );

    const orderItems = cart.items.map( ( item ) => {
        const product = productsMap.get( String( item.product ) );

        if ( ! product ) throw new HttpError( 400, 'Hay productos en el carrito que ya no están disponibles. Retíralos e intenta de nuevo' );

        if(direct && item.expectedPrice!==product.salePrice)throw new HttpError(409, 'El precio de una referencia cambió. Vuelve a seleccionarla antes de registrar la venta.');
        const variant = variantSnapshot(product);
        if (item.variant && Object.keys(variant).some(key => item.variant[key] !== variant[key])) throw new HttpError(409, 'La variante cambió. Quita el producto y vuelve a seleccionarlo.');
        return {
            product: product._id,
            variant,
            customization: storedCustomization(item.customization),
            name: product.name,
            price: product.salePrice,
            quantity: item.quantity,
            subtotal: product.salePrice * item.quantity
        };
    });

    // Todos los cambios quedan dentro de la misma transacción.
    const movements = [];
    for (const item of orderItems) {
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) throw new HttpError(400, 'Cantidad inválida');
        const before = await ProductModel.findOneAndUpdate(
            {_id:item.product,status:true,kind:'TERMINADO',salePrice:item.price,code:item.variant.code,material:item.variant.material,color:item.variant.color,size:item.variant.size,stock:{$gte:item.quantity}},
            {$inc:{stock:-item.quantity}}, {returnDocument:'before',session});
        if (!before) throw new HttpError(400, `Stock insuficiente de '${item.name}'`);
        movements.push({product:item.product,quantity:item.quantity,previousStock:before.stock,newStock:before.stock-item.quantity,unitCost:before.unitPrice});
    }
    const materialMovements = await reserveMaterials(orderItems, productsMap, session);
    const [order] = await OrderModel.create([{
        orderNumber:generateOrderNumber(),user:user._id,items:orderItems,shippingAddress,notes,
        ...(user.sampleData?{sampleData:true}:{}),
        ...(direct?{channel:'PRESENCIAL',counterSaleKey,counterSaleFingerprint,status:ORDER_STATUS.ENTREGADO,deliveredAt:new Date()}:{}),
        materialConsumption:materialMovements.map(({product,unit,quantity})=>({product,unit,quantity})),
        total:orderItems.reduce((sum,item)=>sum+item.subtotal,0),
        statusHistory:[{status:direct?ORDER_STATUS.ENTREGADO:ORDER_STATUS.PENDIENTE,changedBy:performedBy,note:direct?'Venta presencial registrada y entregada':'Pedido creado'}]
    }], {session});
    await registerOrderMovements(movements, {type:MOVEMENT_TYPES.SALIDA,orderNumber:order.orderNumber,performedBy,reason:`Venta - pedido ${order.orderNumber}`}, session);
    await registerOrderMovements(materialMovements, {type:MOVEMENT_TYPES.PRODUCCION,orderNumber:order.orderNumber,performedBy,reason:`Reserva de materiales - pedido ${order.orderNumber}`}, session);
    if(!direct){
        const result = await CartModel.updateOne({_id:cart._id}, {$set:{items:[]}}, {session});
        if (!result.modifiedCount) throw new HttpError(409, 'El carrito cambió mientras se confirmaba el pedido');
    }
    await queueNotice(user._id,'Pedido registrado | Fortuna IJ',`Tu pedido ${order.orderNumber} fue registrado. Consulta el detalle en tu cuenta.`,session);
    return order;
}, existingSession);

const dbCreateOrderFromCart=(user,{shippingAddress,notes},session)=>createOrderTransaction(user,{shippingAddress,notes},session);
export const dbCreateCounterSale=async(customer,shippingAddress,directItems,performedBy,notes,counterSaleKey,counterSaleFingerprint,session)=>{
    try{return await createOrderTransaction(customer,{shippingAddress,directItems,performedBy,notes,counterSaleKey,counterSaleFingerprint},session);}
    catch(e){if(e.code!==11000||session)throw e;const prior=await OrderModel.findOne({counterSaleKey}).select('+counterSaleFingerprint');if(!prior||prior.counterSaleFingerprint!==counterSaleFingerprint)throw e;return prior;}
};
// Devuelve exclusivamente prendas aptas para reventa; nunca materias primas utilizadas.
export async function dbRestockReturnedOrder(order,performedBy,session){if(order.status!==ORDER_STATUS.ENTREGADO||order.sampleData)throw new HttpError(409,'Solo se reincorpora mercancía real entregada');const restored=await restoreStock(order.items,session,true);await registerOrderMovements(restored,{type:MOVEMENT_TYPES.ENTRADA,orderNumber:order.orderNumber,performedBy,reason:`Recepción física de devolución - ${order.orderNumber}`},session);}

// ───────────── CONSULTAS ─────────────
const dbGetOrdersByUser = async ( userId ) => {
    return await OrderModel.find({ user: userId }).sort({ createdAt: -1 });
}

// Listado general para el personal, con filtro por estado y paginación
const dbGetAllOrders = async ({ status, page = 1, limit = 10 } = {}) => {
    const filter = status ? { status } : {};

    const [ orders, total ] = await Promise.all([
        OrderModel.find( filter )
            .sort({ createdAt: -1 })
            .skip( ( page - 1 ) * limit )
            .limit( limit )
            .populate( 'user', 'name email' ),
        OrderModel.countDocuments( filter )
    ]);

    return { orders, total, page, pages: Math.ceil( total / limit ) };
}

const dbGetOrderById = async ( id ) => {
    return await OrderModel.findById( id ).populate( 'user', 'name email' );
}

// ───────────── CAMBIO DE ESTADO ─────────────
// extra: { note, carrier, trackingNumber }
const dbChangeOrderStatus = async ( orderId, newStatus, changedBy, extra = {}, existingSession ) => atomic(async session => {
    const order = await OrderModel.findById( orderId ).session(session);

    if ( ! order ) throw new HttpError( 404, 'Pedido no encontrado' );

    // Opcional: exigir que el pedido siga en un estado concreto (lo usa el cliente al cancelar,
    // para no cancelar un pedido que el personal acaba de confirmar)
    if ( extra.onlyFrom && order.status !== extra.onlyFrom ) {
        throw new HttpError( 409, `El pedido ya no está ${ extra.onlyFrom }, ahora está ${ order.status }` );
    }

    const allowed = ORDER_TRANSITIONS[ order.status ];

    if ( ! allowed.includes( newStatus ) ) {
        const detail = allowed.length
            ? `Desde ${ order.status } solo se puede pasar a: ${ allowed.join( ', ' ) }`
            : `El pedido está ${ order.status } y ya no admite más cambios`;

        throw new HttpError( 400, `No se puede pasar de ${ order.status } a ${ newStatus }. ${ detail }` );
    }

    const now = new Date();
    const changes = { status: newStatus };

    if ( newStatus === ORDER_STATUS.ENVIADO ) {
        changes[ 'shipping.carrier' ] = extra.carrier;
        changes[ 'shipping.trackingNumber' ] = extra.trackingNumber;
        changes[ 'shipping.shippedAt' ] = now;
    }

    if ( newStatus === ORDER_STATUS.ENTREGADO ) changes.deliveredAt = now;

    if ( newStatus === ORDER_STATUS.CANCELADO ) {
        changes.cancelReason = extra.note;
        changes.cancelledAt = now;
    }

    // Se filtra también por el estado actual: si otra persona lo cambió en el mismo instante,
    // este cambio no se aplica (evita saltarse la máquina de estados por concurrencia).
    const updated = await OrderModel.findOneAndUpdate(
        { _id: orderId, status: order.status },
        {
            $set: changes,
            $push: { statusHistory: { status: newStatus, changedBy, note: extra.note ?? '', date: now } }
        },
        { returnDocument: 'after', runValidators: true, session }
    );

    if ( ! updated ) throw new HttpError( 409, 'El pedido cambió de estado mientras lo procesabas. Vuelve a consultarlo' );

    // Cancelar devuelve las unidades al inventario
    if ( newStatus === ORDER_STATUS.CANCELADO ) {
        const restored = await restoreStock( updated.items, session );
        const materialsRestored = await releaseMaterials(updated.materialConsumption,session);

        await registerOrderMovements( [...restored,...materialsRestored], {
            type: MOVEMENT_TYPES.ENTRADA,
            orderNumber: updated.orderNumber,
            performedBy: changedBy,
            reason: `Devolución por cancelación del pedido ${ updated.orderNumber }`
        }, session);
    }

    await queueNotice(updated.user,'Actualización de pedido | Fortuna IJ',`Tu pedido ${updated.orderNumber} ahora está ${newStatus.replaceAll('_',' ')}. Consulta tu cuenta.`,session);
    return updated;
}, existingSession);

export {
    dbCreateOrderFromCart,
    dbGetOrdersByUser,
    dbGetAllOrders,
    dbGetOrderById,
    dbChangeOrderStatus
}
