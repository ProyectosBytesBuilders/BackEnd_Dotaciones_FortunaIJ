// Completa únicamente datos ausentes o inválidos; nunca elimina proveedores.
import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import Supplier from '../models/supplier.model.js';
import { planSupplierCompletion } from '../helpers/supplier-demo.helper.js';
import { supplierRequiredErrors } from '../helpers/supplier-validation.helper.js';
export async function completeSuppliers({apply=false,log=console.log}={}) {
    const read = async session => {let q=Supplier.find({}); if(session) q=q.session(session); return q.lean();};
    const preview = planSupplierCompletion(await read());
    for (const row of preview) log(`${row.name}: ${Object.keys(row.patch).filter(k=>k!=='demoFields').join(', ')} (DEMO)`);
    log(`Proveedores por completar: ${preview.length}. Los datos válidos se conservan.`);
    if (!apply || !preview.length) return {planned:preview.length,updated:0};
    const session=await mongoose.startSession(); let count=0;
    try { await session.withTransaction(async()=>{
        const rows=await read(session), plan=planSupplierCompletion(rows); count=0;
        for (const {id,patch} of plan) {
            const row=rows.find(r=>String(r._id)===String(id));
            if(Object.keys(supplierRequiredErrors({...row,...patch})).length) throw Error(`Datos inválidos: ${row.name}`);
            const result=await Supplier.updateOne({_id:id},{$set:patch},{session,runValidators:true});
            if(result.matchedCount!==1) throw Error(`Proveedor no encontrado: ${row.name}`);
            count++;
        }
    }); } finally {await session.endSession();}
    log(`ACTUALIZACIÓN CONFIRMADA. Proveedores completados: ${count}.`);
    return {planned:preview.length,updated:count};
}
async function main(){try{if(!process.env.URI_MONGO)throw Error('Falta URI_MONGO.');await mongoose.connect(process.env.URI_MONGO,{autoCreate:false,autoIndex:false});console.log('Base de datos:',mongoose.connection.name);await completeSuppliers({apply:process.argv.includes('--apply')});if(!process.argv.includes('--apply'))console.log('VISTA PREVIA: sin escrituras.');}catch(e){console.error('No se confirmó la actualización:',e.message);process.exitCode=1;}finally{await mongoose.disconnect();}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
