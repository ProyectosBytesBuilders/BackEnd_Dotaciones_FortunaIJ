import { makeDemoSupplier, DEMO_FIELDS } from '../helpers/supplier-demo.helper.js';
// Importación de existencias de insumos y materias primas. Vista previa por defecto.
import mongoose from 'mongoose';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import Product from '../models/product.model.js';
import Supplier from '../models/supplier.model.js';
import Movement from '../models/inventory-movement.model.js';
import User from '../models/user.model.js';

export const source = JSON.parse(await readFile(new URL('../data/materiales-excel.json',import.meta.url),'utf8'));
const batch = 'IMPORT-MATERIALES-EXCEL-V2';
const normalize = s => String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
const at = d => d ? new Date(`${d}T12:00:00-05:00`) : null;
const create = async (Model, data, session) => (await Model.create([data],{session}))[0];
export function productData(row, actor, supplier=null) {
    return {code:row.code,name:row.name,description:row.description+(row.unitPrice===null?' | Excel: costo, proveedor y fecha sin registrar.':''),category:row.category,material:row.name,color:row.color,size:'N/A',unit:row.unit,stock:row.stock,unitPrice:row.unitPrice,kind:'MATERIAL',salePrice:0,image:'',supplier,createdBy:actor,lastEntryAt:at(row.sourceDate),status:true};
}
export function planImport(existing, suppliers) {
    const pending=[], skipped=[];
    for(const row of source.materials){
        const codeMatch=existing.find(p=>p.code===row.code);
        if(codeMatch&&(codeMatch.kind!=='MATERIAL'||normalize(codeMatch.name)!==normalize(row.name))) throw Error(`Colisión de código ${row.code}; no se modifica nada.`);
        const nameMatch=existing.find(p=>normalize(p.name)===normalize(row.name));
        if(nameMatch&&nameMatch.kind!=='MATERIAL') throw Error(`Existe un producto terminado con nombre ${row.name}; revisa la colisión antes de importar.`);
        if(codeMatch||nameMatch) skipped.push({row,existing:codeMatch||nameMatch}); else pending.push(row);
    }
    const groups=new Map();
    for(const row of pending) if(row.supplierName){const key=normalize(row.supplierName);if(!groups.has(key))groups.set(key,{name:row.supplierName,materials:[]});groups.get(key).materials.push(row.name);}
    return {pending,skipped,groups:[...groups.entries()].map(([key,g])=>({...g,key,existing:suppliers.find(s=>normalize(s.name)===key)}))};
}
export async function importMaterials({apply=false,actor,log=console.log}={}) {
    if(!actor)throw Error('Se requiere un gerente activo para registrar la auditoría.');
    const readPlan=async session=>{let p=Product.find({}),s=Supplier.find({});if(session){p=p.session(session);s=s.session(session);}return planImport(await p,await s);};
    const preview=await readPlan();
    for(const row of preview.pending) {await new Product(productData(row,actor)).validate();log(`CREAR ${row.code}: ${row.name} | ${row.stock} ${row.originalUnit} | costo: ${row.unitPrice??'SIN DATO'} | ${row.supplierName??'SIN PROVEEDOR'}`);}
    for(const {row,existing} of preview.skipped)log(`OMITIR ${row.code}: ya existe ${existing.code} (${existing.name}); se conserva stock ${existing.stock}.`);
    log(`Por crear: ${preview.pending.length}; omitidos: ${preview.skipped.length}; proveedores nuevos: ${preview.groups.filter(g=>!g.existing).length}.`);
    if(!apply||!preview.pending.length)return {created:0,skipped:preview.skipped.length,planned:preview.pending.length};
    // Garantizar colecciones e índices antes de la transacción; nunca borrar ni sobrescribir datos.
    for(const Model of [Product,Supplier,Movement]){await Model.createCollection();await Model.createIndexes();}
    const session=await mongoose.startSession();let report;
    try{await session.withTransaction(async()=>{
        const plan=await readPlan(session);const supplierIds=new Map();let supplierCount=0;
        for(const g of plan.groups){let supplier=g.existing;if(!supplier){supplier=await create(Supplier,{name:g.name,...makeDemoSupplier(`excel:${g.name}`),demoFields:DEMO_FIELDS,suppliedMaterials:g.materials,notes:'Importado de Excel. Datos de contacto y NIT ficticios para demostración; no contactar.',createdBy:actor},session);supplierCount++;}supplierIds.set(g.key,supplier._id);}
        for(const row of plan.pending){const supplier=supplierIds.get(normalize(row.supplierName))??null;const product=await create(Product,productData(row,actor,supplier),session);const date=at(row.sourceDate);await create(Movement,{product:product._id,type:'ENTRADA',quantity:row.stock,previousStock:0,newStock:row.stock,unitCost:row.unitPrice,supplier,referenceDocument:`${batch}-${row.code}`,reason:'Saldo inicial según Excel; '+(date?'fecha de ingreso/compra declarada en fuente.':'fecha original y costo no registrados; movimiento fechado al importar.'),performedBy:actor,...(date?{createdAt:date}:{})},session);}
        report={created:plan.pending.length,skipped:plan.skipped.length,suppliersCreated:supplierCount,movements:plan.pending.length};
    });}finally{await session.endSession();}
    log('IMPORTACIÓN CONFIRMADA: '+JSON.stringify(report));return report;
}
async function main(){try{if(!process.env.URI_MONGO)throw Error('Falta URI_MONGO.');await mongoose.connect(process.env.URI_MONGO,{autoCreate:false,autoIndex:false});console.log('Base de datos:',mongoose.connection.name);const email=process.env.SEED_GERENTE_EMAIL?.trim().toLowerCase();const manager=await User.findOne({email,role:'GERENTE_GENERAL',status:true});if(!manager)throw Error('Configura SEED_GERENTE_EMAIL con el correo de un gerente activo.');const apply=process.argv.includes('--apply');await importMaterials({apply,actor:manager._id});if(!apply)console.log('VISTA PREVIA: no se escribieron documentos.');}catch(e){console.error('Importación no confirmada:',e.message);process.exitCode=1;}finally{await mongoose.disconnect();}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
