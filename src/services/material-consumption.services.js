import Product from '../models/product.model.js';
import HttpError from '../helpers/http-error.helper.js';
// Quantities in the inventory's actual unit; 6 decimal places for fractional bags/metres.
export const roundQuantity = n => Math.round(n * 1e6) / 1e6;
export function calculateConsumption(items, productsMap) {
    const grouped = new Map();
    for (const item of items) {
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) throw new HttpError(400,'Cantidad inválida');
        const p = productsMap.get(String(item.product));
        const recipe = p?.productionRecipe;
        // Existing resale/legacy finished goods without an assigned manufacturing recipe remain stock-only.
        if (!recipe) continue;
        if (recipe.pending || recipe.size !== p.size || recipe.color !== p.color || recipe.material !== p.material || !recipe.ingredients?.length) {
            throw new HttpError(409, `La ficha de fabricación de '${p.name}' está pendiente de configuración. Contacta a la empresa.`);
        }
        for (const ingredient of recipe.ingredients) {
            const key = String(ingredient.product);
            const previous = grouped.get(key);
            if (!Number.isFinite(ingredient.quantity) || ingredient.quantity <= 0 || !Number.isFinite(ingredient.divisor) || ingredient.divisor <= 0 || (previous && (previous.unit !== ingredient.unit || previous.divisor !== ingredient.divisor))) throw new HttpError(409,'Ficha de materiales inconsistente.');
            grouped.set(key,{product:ingredient.product,unit:ingredient.unit,divisor:ingredient.divisor,raw:(previous?.raw||0)+ingredient.quantity*item.quantity});
        }
    }
    return [...grouped.values()].map(({raw,divisor,...row})=>({...row,quantity:roundQuantity(raw/divisor)}));
}
export async function reserveMaterials(items, productsMap, session) {
    const result=[];
    for (const row of calculateConsumption(items,productsMap)) {
        if (row.quantity<=0) throw new HttpError(409,'Cantidad de material fuera de la precisión admitida.');
        const material=await Product.findOne({_id:row.product,kind:'MATERIAL',status:true,unit:row.unit}).session(session);
        if (!material || material.stock < row.quantity) throw new HttpError(409,'No hay materia prima suficiente o la ficha requiere revisión.');
        const previousStock=material.stock;
        const next=roundQuantity(previousStock-row.quantity);
        const updated=await Product.findOneAndUpdate({_id:row.product,kind:'MATERIAL',status:true,unit:row.unit,stock:material.stock},{$set:{stock:next}},{returnDocument:'after',session});
        if(!updated)throw new HttpError(409,'El inventario cambió. Vuelve a confirmar el pedido.');
        result.push({product:row.product,unit:row.unit,quantity:row.quantity,previousStock,newStock:next,unitCost:material.unitPrice??0});
    }
    return result;
}
export async function releaseMaterials(snapshot, session) {
    const result=[];
    for (const row of snapshot || []) {
        const material=await Product.findOne({_id:row.product,kind:'MATERIAL',unit:row.unit}).session(session);
        if (!material) throw new HttpError(409,'No se encontró el material reservado o cambió su unidad.');
        const previousStock=material.stock;
        const next=roundQuantity(previousStock+row.quantity);
        const updated=await Product.findOneAndUpdate({_id:row.product,kind:'MATERIAL',unit:row.unit,stock:material.stock},{$set:{stock:next}},{returnDocument:'after',session});
        if(!updated)throw new HttpError(409,'El inventario cambió. Vuelve a intentar la cancelación.');
        result.push({product:row.product,quantity:row.quantity,previousStock,newStock:next,unitCost:material.unitPrice??0});
    }
    return result;
}
