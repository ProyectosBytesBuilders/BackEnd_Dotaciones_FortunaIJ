import { Types } from 'mongoose';
import Product from '../models/product.model.js';
import User from '../models/user.model.js';
import HttpError from '../helpers/http-error.helper.js';

export const sampleCollection = 'enterprise_price_samples';
const validId = v => /^[a-f0-9]{24}$/i.test(String(v ?? ''));
export async function readPriceHistory(id, includeSamples = false, deps = { Product, User }) {
    if (!validId(id)) throw new HttpError(400, 'Identificador inválido');
    const productId = new Types.ObjectId(String(id));
    // Explicit projection avoids select:false / nested populate interactions.
    const product = await deps.Product.collection.findOne({_id:productId}, {projection:{name:1,salePrice:1,priceHistory:1}});
    if (!product) throw new HttpError(404, 'Producto no encontrado');
    const real = (Array.isArray(product.priceHistory) ? product.priceHistory : []).filter(r=>r && Number.isFinite(r.previous) && Number.isFinite(r.next) && Number.isFinite(+new Date(r.date)));
    const ids = [...new Set(real.map(r=>String(r.by?._id ?? r.by ?? '')).filter(validId))];
    const users = ids.length ? await deps.User.find({_id:{$in:ids}}).select('name lastName').lean() : [];
    const names = new Map(users.map(u=>[String(u._id), {name:[u.name,u.lastName].filter(Boolean).join(' ')}]));
    const history = real.map(r=>({previous:r.previous,next:r.next,date:r.date,by:names.get(String(r.by?._id ?? r.by))||null,sampleData:false}));
    if (includeSamples) {
        const samples = await deps.Product.db.collection(sampleCollection).find({product:productId,sampleData:true}).sort({date:1}).limit(120).toArray();
        history.push(...samples.map(r=>({previous:r.previous,next:r.next,date:r.date,by:null,sampleData:true,note:r.note})));
    }
    history.sort((a,b)=>+new Date(a.date)-+new Date(b.date));
    return {name:product.name,salePrice:product.salePrice,history};
}

export function buildPriceSamples(products, now = new Date()) {
    const rows=[];
    const end = new Date(now); end.setUTCDate(1); end.setUTCHours(12,0,0,0);
    // Six completed months; prices are illustrative and converge to today's reference.
    for (const p of products) {
        if (!validId(p._id) || !Number.isFinite(p.salePrice) || p.salePrice<=0) continue;
        const base = p.salePrice;
        const prices = [0.86,0.89,0.89,0.93,0.95,0.98,1].map(f=>Math.max(1,Math.round(base*f/100)*100));
        prices[6]=base;
        const earliest=(Array.isArray(p.priceHistory)?p.priceHistory:[]).map(r=>+new Date(r?.date)).filter(Number.isFinite).reduce((a,b)=>Math.min(a,b),Infinity);
        for(let i=0;i<6;i++) {
            const date=new Date(end);date.setUTCMonth(date.getUTCMonth()-6+i);date.setUTCDate(12);
            if (+date>=earliest || prices[i]===prices[i+1]) continue;
            rows.push({_id:`price-sample-v1:${p._id}:${date.toISOString().slice(0,7)}`,product:new Types.ObjectId(String(p._id)),previous:prices[i],next:prices[i+1],date,sampleData:true,note:'Simulación histórica para demostración; no corresponde a una modificación comercial real.'});
        }
    }
    return rows;
}
