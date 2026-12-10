// Completa fichas importadas del Excel. Vista previa por defecto. No toca existencias anteriores.
import mongoose from 'mongoose';
import {pathToFileURL} from 'node:url';
import Product from '../models/product.model.js';
import User from '../models/user.model.js';
import Movement from '../models/inventory-movement.model.js';
import {source,makeRecipe} from './seed-recetas-excel.js';

const norm=s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toUpperCase();
export const LACES_CODE='INS-DEMO-CORDONES';
export const DEFAULT_SIZES={'PT-EX-002':'34','PT-EX-006':'M','PT-EX-010':'14'};
export const images={
 'PT-EX-001':'demo-camisa-empresarial.svg','PT-EX-002':'demo-pantalon-industrial.svg','PT-EX-003':'demo-chaqueta-reflectiva.svg',
 'PT-EX-004':'overol-industrial-azul-real.png','PT-EX-005':'demo-bata-medica.svg','PT-EX-006':'chaleco-naranja.png',
 'PT-EX-007':'demo-camiseta-polo.svg','PT-EX-008':'demo-gorro-industrial.svg','PT-EX-009':'demo-delantal.svg',
 'PT-EX-010':'demo-uniforme-escolar.svg','PT-EX-011':'pantalon-jean-industrial.png','PT-EX-012':'demo-sudadera.svg',
 'PT-EX-013':'demo-camisa-antifluido.svg','PT-EX-014':'demo-pijama-quirurgica.svg','PT-EX-015':'botas-industriales-negras.png'
};
const placeholder=p=>!String(p.image??'').trim()||/^\/assets\/img\/(image-1|image-2)\.png$/i.test(p.image);
const isLaces=p=>p.kind==='MATERIAL'&&p.status===true&&p.unit==='UNIDAD'&&/CORDON/.test(norm(p.name));
export function makePlan(products, actor, opts={}) {
 const existing=products.map(p=>p.toObject?p.toObject():p);
 const sourceMap=new Map(source.products.map(r=>[r.code,r]));
 const targets=existing.filter(p=>p.kind==='TERMINADO'&&(p.productionRecipe?.pending||sourceMap.has(p.code)||sourceMap.has(p.productionRecipe?.sourceCode)));
 const needsLaces=targets.some(p=>{const row=sourceMap.get(p.productionRecipe?.sourceCode||p.code);return row&&(!p.productionRecipe||p.productionRecipe.pending)&&Object.values(row.recipes).some(items=>items.some(i=>i.sourceKey==='cordones_unidades'));});
 let newMaterial=null, lacesCode=opts.lacesCode;
 if(needsLaces){
   const candidates=existing.filter(isLaces);
   if(lacesCode){if(!candidates.some(p=>p.code===lacesCode))throw Error('BOM_LACES_CODE no corresponde a cordones activos por unidad.');}
   else if(candidates.length===1)lacesCode=candidates[0].code;
   else if(candidates.length>1)throw Error('Hay varios materiales de cordones. Define BOM_LACES_CODE para elegir uno.');
   else {
     if(existing.some(p=>p.code===LACES_CODE))throw Error('Código de cordones DEMO ocupado o inactivo. No se modifica nada.');
     if(existing.some(p=>p.kind==='MATERIAL'&&/CORDON/.test(norm(p.name))))throw Error('Hay cordones existentes inactivos o con unidad incompatible; revisa el inventario.');
     const stock=opts.lacesStock??200;
     if(!Number.isSafeInteger(stock)||stock<1)throw Error('BOM_DEMO_LACES_STOCK debe ser un entero positivo.');
     newMaterial={_id:new mongoose.Types.ObjectId(),code:LACES_CODE,name:'Cordones industriales (DEMO)',description:'Existencia ficticia para completar la ficha Excel de botas. No representa inventario físico verificado.',kind:'MATERIAL',category:'INSUMOS',material:'Cordones textiles',color:'Negro',size:'N/A',unit:'UNIDAD',stock,minStock:10,unitPrice:0,salePrice:0,status:true,location:'Bodega DEMO',createdBy:actor,lastEntryAt:new Date()};
     existing.push(newMaterial);lacesCode=LACES_CODE;
   }
 }
 // No mezclar conversiones de bolsas en pedidos con recetas ya listas.
 const buttonIds=new Set(existing.filter(p=>p.kind==='MATERIAL'&&p.unit==='BOLSA'&&(p.code==='INS-EX-002'||norm(p.name)==='BOTONES')).map(p=>String(p._id)));
 const usedDivisors=new Set(existing.filter(p=>p.productionRecipe&&!p.productionRecipe.pending).flatMap(p=>p.productionRecipe.ingredients||[]).filter(i=>buttonIds.has(String(i.product))).map(i=>i.divisor));
 if(usedDivisors.size>1)throw Error('Existen conversiones de botones incompatibles. Revisión manual necesaria.');
 const knownDivisor=[...usedDivisors][0];
 const buttonsPerBag=opts.buttonsPerBag??knownDivisor??100;
 if(!Number.isSafeInteger(buttonsPerBag)||buttonsPerBag<1||buttonsPerBag>100000||knownDivisor&&knownDivisor!==buttonsPerBag)throw Error('BOM_BUTTONS_PER_BAG inválido o incompatible con fichas listas.');
 const updates=[],blocked=[];let ready=0;
 for(const p of targets){
   const row=sourceMap.get(p.productionRecipe?.sourceCode||p.code);
   const set={};
   if(!row){blocked.push(`${p.code}: no existe fuente Excel identificada`);continue;}
   if(!p.productionRecipe||p.productionRecipe.pending){
     const sameSize=Object.keys(row.recipes).find(s=>norm(s)===norm(p.size));
     // Equivalencias solo para la talla originalmente declarada por Excel.
     const defaultOverride=norm(p.size)===norm(row.size)?DEFAULT_SIZES[row.code]:undefined;
     const sizeOverride=opts.sizeOverrides?.[row.code]??defaultOverride;
     const selected=sameSize||Object.keys(row.recipes).find(s=>norm(s)===norm(sizeOverride));
     const threadCode=opts.threadCode||(/BLANCO|CELESTE/.test(norm(p.color))?'INS-EX-011':'INS-EX-001');
     const cfg={threadCode,buttonsPerBag,lacesCode,sizeOverrides:{[row.code]:sizeOverride}};
     const recipe=makeRecipe(row,p,existing,cfg);
     if(recipe.pending){blocked.push(`${p.code}: ${recipe.issues.join('; ')}`);continue;}
     const assumptions=[];const keys=(row.recipes[selected]||[]).map(i=>i.sourceKey);
     if(!sameSize)assumptions.push(`Equivalencia DEMO de talla ${p.size} a ${selected}. Confirmar con producción.`);
     if(keys.includes('hilo_unidades'))assumptions.push(`Hilo asignado: ${threadCode}. Color estimado según prenda; confirmar.`);
     if(keys.includes('botones_unidades')&&recipe.ingredients.some(i=>i.unit==='BOLSA'))assumptions.push(`Conversión de botones: ${buttonsPerBag} unidades por bolsa. Confirmar empaque real.`);
     if(keys.includes('cordones_unidades')&&lacesCode===LACES_CODE)assumptions.push('Cordones de existencias ficticias DEMO, no conteo físico.');
     recipe.demoAssumptions=assumptions;recipe.recipeSize=selected;
     set.productionRecipe=recipe;
   }else ready++;
   if(placeholder(p)&&images[row.code])set.image='/assets/img/'+images[row.code];
   if(Object.keys(set).length)updates.push({id:p._id,code:p.code,name:p.name,set});
 }
 return {updates,blocked,newMaterial,ready,targets:targets.length,buttonsPerBag};
}
async function importCompleted({apply=false,actor,opts}){
 const read=async session=>{let q=Product.find({});if(session)q=q.session(session);return makePlan(await q,actor,opts);};
 const plan=await read();
 for(const u of plan.updates)console.log(`${u.code} ${u.name}: ${u.set.productionRecipe?'FICHA LISTA':''} ${u.set.image?'IMAGEN '+u.set.image:''}`,...(u.set.productionRecipe?.demoAssumptions||[]));
 for(const b of plan.blocked)console.log('PENDIENTE:',b);
 console.log(`Referencias revisadas: ${plan.targets}; fichas ya listas: ${plan.ready}; fichas a completar: ${plan.updates.filter(u=>u.set.productionRecipe).length}; imágenes a asociar: ${plan.updates.filter(u=>u.set.image).length}; pendientes: ${plan.blocked.length}.`);
 if(plan.newMaterial)console.log(`CREAR ${plan.newMaterial.code}: ${plan.newMaterial.stock} unidades ficticias + entrada Kardex.`);
 if(!apply){console.log('VISTA PREVIA: no se escribió ningún dato.');return;}
 if(plan.blocked.length)throw Error('Hay fichas sin resolver. No se aplicaron cambios; revisa la lista.');
 if(!plan.updates.length&&!plan.newMaterial){console.log('No hay cambios por aplicar.');return;}
 for(const M of [Product,Movement]){await M.createCollection();await M.createIndexes();}
 const session=await mongoose.startSession();
 try{await session.withTransaction(async()=>{
   const current=await read(session);
   if(current.blocked.length)throw Error(current.blocked.join('; '));
   if(current.newMaterial){const [p]=await Product.create([current.newMaterial],{session});await Movement.create([{product:p._id,type:'ENTRADA',quantity:p.stock,previousStock:0,newStock:p.stock,unitCost:0,referenceDocument:'DEMO-FICHAS-CORDONES-V1',reason:'Existencias ficticias de cordones para la sustentación; no conteo físico.',performedBy:actor}],{session});}
   for(const u of current.updates){const result=await Product.updateOne({_id:u.id,kind:'TERMINADO'},{$set:u.set},{session,runValidators:true});if(result.matchedCount!==1)throw Error(`No se encontró ${u.code}`);}
 });}finally{await session.endSession();}
 console.log('FICHAS E IMÁGENES ACTUALIZADAS. No se cambiaron precios, pedidos ni existencias anteriores.');
}
async function main(){try{
 if(!process.env.URI_MONGO||!process.env.SEED_GERENTE_EMAIL)throw Error('Faltan URI_MONGO o SEED_GERENTE_EMAIL.');
 const opts={threadCode:process.env.BOM_THREAD_CODE||undefined,buttonsPerBag:process.env.BOM_BUTTONS_PER_BAG?Number(process.env.BOM_BUTTONS_PER_BAG):undefined,lacesCode:process.env.BOM_LACES_CODE||undefined,lacesStock:process.env.BOM_DEMO_LACES_STOCK?Number(process.env.BOM_DEMO_LACES_STOCK):undefined,sizeOverrides:JSON.parse(process.env.BOM_SIZE_OVERRIDES||'{}')};
 await mongoose.connect(process.env.URI_MONGO,{autoCreate:false,autoIndex:false});console.log('Base de datos:',mongoose.connection.name);
 const manager=await User.findOne({email:process.env.SEED_GERENTE_EMAIL.trim().toLowerCase(),role:'GERENTE_GENERAL',status:true});if(!manager)throw Error('SEED_GERENTE_EMAIL debe corresponder al gerente activo.');
 await importCompleted({apply:process.argv.includes('--apply'),actor:manager._id,opts});
 }catch(e){console.error('NO CONFIRMADO:',e.message);process.exitCode=1;}finally{await mongoose.disconnect();}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
