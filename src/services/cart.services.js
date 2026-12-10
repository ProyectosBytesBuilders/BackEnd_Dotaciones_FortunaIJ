import CartModel from '../models/cart.model.js';
import ProductModel from '../models/product.model.js';
import HttpError from '../helpers/http-error.helper.js';
import { normalizeCustomization, sameCustomization, storedCustomization, variantSnapshot } from '../constants/customization.js';

// Devuelve el carrito del usuario (lo crea vacío si no existe)
const dbGetOrCreateCart = async ( userId ) => {
    const cart = await CartModel.findOne({ user: userId });
    if ( cart ) return cart;

    try {
        return await CartModel.create({ user: userId, items: [] });
    }
    catch ( error ) {
        // Dos peticiones simultáneas intentaron crearlo: el índice único frena a la segunda, se usa el que ya existe
        if ( error.code === 11000 ) return await CartModel.findOne({ user: userId });
        throw error;
    }
}

// Carrito listo para mostrar: con nombre y precio actuales y los totales calculados
const dbGetCartDetail = async ( userId ) => {
    const cart = await dbGetOrCreateCart( userId );
    await cart.populate( 'items.product', 'name salePrice kind image stock status code material color size productionRecipe.pending' );

    let total = 0;
    const items = [];

    for ( const item of cart.items ) {
        const product = item.product;

        // Producto borrado o desactivado por el inventario: se avisa, no se cobra
        const available = !! product && product.status === true && product.kind === "TERMINADO" && product.salePrice > 0 && !product.productionRecipe?.pending;
        const variant = product ? variantSnapshot(product) : item.variant;
        const variantChanged = !!item.variant && !!product && Object.keys(variant).some(key => item.variant[key] !== variant[key]);
        const subtotal = available ? product.salePrice * item.quantity : 0;
        total += subtotal;

        items.push({
            product: product?._id ?? null,
            image: product?.image ?? "",
            name: product?.name ?? 'Producto no disponible',
            price: product?.salePrice ?? 0,
            variant: item.variant || variant,
            customization: storedCustomization(item.customization),
            variantChanged,
            quantity: item.quantity,
            subtotal,
            stock: product?.stock ?? 0,
            available: available && !variantChanged && product.stock >= item.quantity
        });
    }

    return { _id: cart._id, items, total };
}

// Agrega un producto (o suma cantidad si ya estaba). Valida existencia y stock.
const dbAddItemToCart = async ( userId, productId, quantity, customization, expectedVariant ) => {
    const specifications = normalizeCustomization(customization);
    const product = await ProductModel.findOne({ _id: productId, status: true, kind: "TERMINADO", salePrice: { $gt: 0 } });

    if ( ! product ) throw new HttpError( 404, 'El producto no existe o no está disponible' );

    if (product.productionRecipe?.pending) throw new HttpError(409,"Ficha técnica pendiente de configuración.");
    const variant = variantSnapshot(product);
    if (expectedVariant !== undefined) {
        if (!expectedVariant || typeof expectedVariant !== 'object' || Array.isArray(expectedVariant) || Object.keys(expectedVariant).length !== Object.keys(variant).length || Object.keys(variant).some(key => typeof expectedVariant[key] !== 'string')) throw new HttpError(400, 'La variante seleccionada no es válida');
        if (Object.keys(variant).some(key => expectedVariant[key] !== variant[key])) throw new HttpError(409, 'La variante cambió desde la consulta del catálogo. Actualiza el catálogo y vuelve a seleccionarla.');
    }
    const cart = await dbGetOrCreateCart( userId );
    const existing = cart.items.find( item => String( item.product ) === String( productId ) );
    if (existing && !sameCustomization(storedCustomization(existing.customization), specifications)) throw new HttpError(409, 'Este producto ya tiene otra personalización en tu carrito. Edítala o quítalo antes de agregarlo de nuevo.');
    if (existing?.variant && Object.keys(variant).some(key => existing.variant[key] !== variant[key])) throw new HttpError(409, 'La variante cambió. Quita el producto y selecciónalo nuevamente.');
    const newQuantity = ( existing?.quantity ?? 0 ) + quantity;

    if ( newQuantity > 100 ) throw new HttpError(400, 'La cantidad máxima por producto es 100');
    if ( newQuantity > product.stock ) {
        throw new HttpError( 400, `Stock insuficiente de '${ product.name }'. Disponible: ${ product.stock }` );
    }

    if ( existing ) { existing.quantity = newQuantity; existing.variant = variant; }
    else cart.items.push({ product: productId, quantity, variant, customization: specifications });

    await cart.save();
}

// Cambia la cantidad de un producto que ya está en el carrito
const dbSetItemQuantity = async ( userId, productId, quantity, customization ) => {
    const specifications = customization === undefined ? undefined : normalizeCustomization(customization);
    const cart = await dbGetOrCreateCart( userId );
    const existing = cart.items.find( item => String( item.product ) === String( productId ) );

    if ( ! existing ) throw new HttpError( 404, 'El producto no está en el carrito' );

    const product = await ProductModel.findOne({ _id: productId, status: true, kind: "TERMINADO", salePrice: { $gt: 0 } });

    if ( ! product ) throw new HttpError( 404, 'El producto ya no está disponible' );
    if (product.productionRecipe?.pending) throw new HttpError(409,'Ficha técnica pendiente de configuración.');

    if ( quantity > product.stock ) {
        throw new HttpError( 400, `Stock insuficiente de '${ product.name }'. Disponible: ${ product.stock }` );
    }

    const variant = variantSnapshot(product);
    if (existing.variant && Object.keys(variant).some(key => existing.variant[key] !== variant[key])) throw new HttpError(409, 'La variante cambió. Quita el producto y selecciónalo nuevamente.');
    existing.variant = variant;
    if (specifications !== undefined) existing.customization = specifications;
    existing.quantity = quantity;
    await cart.save();
}

const dbRemoveItemFromCart = async ( userId, productId ) => {
    const result = await CartModel.updateOne(
        { user: userId },
        { $pull: { items: { product: productId } } }
    );

    if ( result.modifiedCount === 0 ) throw new HttpError( 404, 'El producto no está en el carrito' );
}

const dbClearCart = async ( userId ) => {
    await CartModel.updateOne({ user: userId }, { $set: { items: [] } });
}

export {
    dbGetOrCreateCart,
    dbGetCartDetail,
    dbAddItemToCart,
    dbSetItemQuantity,
    dbRemoveItemFromCart,
    dbClearCart
}
