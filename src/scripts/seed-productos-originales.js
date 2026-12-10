// Importa exclusivamente las referencias del frontend original. Vista previa por defecto.
import mongoose from 'mongoose';
import { readFile } from 'node:fs/promises';
import ProductModel from '../models/product.model.js';
import InventoryMovementModel from '../models/inventory-movement.model.js';
import UserModel from '../models/user.model.js';
import conexion from '../config/mongo.config.js';
import { ROLES } from '../constants/roles.js';

const { products } = JSON.parse(await readFile(new URL('../data/productos-originales.json', import.meta.url), 'utf8'));
const apply = process.argv.includes('--apply');
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const duplicateFilter = p => ({ $or: [ { code: p.code }, ...[...new Set([p.name,p.legacyInventory?.nombre].filter(Boolean))].map(name=>({name:new RegExp(`^${escapeRegex(name)}$`,'i')})) ] });
async function run() {
    await conexion();
    const email = process.env.SEED_GERENTE_EMAIL?.trim().toLowerCase();
    if (!email) throw new Error('Define SEED_GERENTE_EMAIL en el .env.');
    const gerente = await UserModel.findOne({email,role:ROLES.GERENTE_GENERAL,status:true});
    if (!gerente) throw new Error('No existe un gerente activo con el correo configurado.');
    let created=0, skipped=0;
    if (apply) { await ProductModel.init(); await InventoryMovementModel.init(); }
    console.log(apply ? 'IMPORTACIÓN REAL: no modifica registros existentes.' : 'VISTA PREVIA: no escribe registros.');
    for (const p of products) {
        const existing=await ProductModel.findOne(duplicateFilter(p)).select('code name stock salePrice');
        if(existing){console.log(`OMITIR ${p.code}: coincide con ${existing.code} (${existing.name}); conserva sus datos actuales.`);skipped++;continue;}
        await new ProductModel({...p,createdBy:gerente._id}).validate();
        if(!apply){console.log(`CREAR ${p.code}: ${p.name} | stock ${p.stock} | precio ${p.salePrice}`);created++;continue;}
        const session=await mongoose.startSession();
        let inserted=false;
        try {
            await session.withTransaction(async()=>{
                inserted=false;
                if(await ProductModel.findOne(duplicateFilter(p)).session(session)) return;
                const [product]=await ProductModel.create([{...p,createdBy:gerente._id,lastEntryAt:p.stock>0?new Date():null}],{session});
                if(p.stock>0) await InventoryMovementModel.create([{product:product._id,type:'ENTRADA',quantity:p.stock,previousStock:0,newStock:p.stock,unitCost:0,referenceDocument:'IMPORTACION-FRONTEND-ORIGINAL',reason:'Importación de existencias iniciales de la versión original del frontend',performedBy:gerente._id}],{session});
                inserted=true;
            });
        } finally {await session.endSession();}
        if(inserted){created++;console.log(`CREADO ${p.code}: ${p.name}`);}else{skipped++;console.log(`OMITIR ${p.code}: coincidencia durante la importación.`);}
    }
    console.log(`${apply?'Creados':'Por crear'}: ${created}; omitidos: ${skipped}.`);
}
try {await run();}catch(e){console.error('Importación detenida:',e.message);process.exitCode=1;}finally{await mongoose.disconnect();}
