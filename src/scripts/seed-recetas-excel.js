// Vista previa por defecto. Crea solo referencias nuevas y vincula fichas sin sobrescribir stock/precios.
import mongoose from 'mongoose';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import Product from '../models/product.model.js';
import User from '../models/user.model.js';
import Movement from '../models/inventory-movement.model.js';
export const source=JSON.parse(await readFile(new URL('../data/recetas-excel.json',import.meta.url),'utf8'));
const materialSource=JSON.parse(await readFile(new URL('../data/materiales-excel.json',import.meta.url),'utf8')).materials;
const norm=s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toUpperCase();
const keys={tela_oxford_metros:'MP-EX-001',dril_metros:'MP-EX-002',dril_industrial_metros:'MP-EX-002',tela_reflectiva_metros:'MP-EX-003',tela_antifluido_metros:'MP-EX-004',algodon_premium_metros:'MP-EX-005',poliester_metros:'MP-EX-006',cuero_industrial_metros:'MP-EX-007',denim_azul_metros:'MP-EX-008',licra_deportiva_metros:'MP-EX-009',goma_antideslizante_unidades:'MP-EX-010',lona_industrial_metros:'MP-EX-012',tela_gabardina_metros:'MP-EX-013',botones_unidades:'INS-EX-002',cremallera_unidades:'INS-EX-003',velcro_metros:'INS-EX-004',elastico_metros:'INS-EX-005',cinta_reflectiva_metros:'INS-EX-008'};
const config=()=>({threadCode:process.env.BOM_THREAD_CODE,buttonsPerBag:Number(process.env.BOM_BUTTONS_PER_BAG||0),lacesCode:process.env.BOM_LACES_CODE,sizeOverrides:JSON.parse(process.env.BOM_SIZE_OVERRIDES||'{}'),links:JSON.parse(process.env.BOM_LINKS||'{}')});
function materialFor(key, products, cfg) {
    const code=key==='hilo_unidades'?cfg.threadCode:key==='cordones_unidades'?cfg.lacesCode:keys[key];
    if(!code)return {issue:`${key}: falta seleccionar código real de inventario`};
    const sourceRow=materialSource.find(r=>r.code===code);
    const exact=products.filter(p=>p.kind==='MATERIAL'&&p.code===code);
    const candidates=exact.length?exact:sourceRow?products.filter(p=>p.kind==='MATERIAL'&&norm(p.name)===norm(sourceRow.name)):[];
    if(candidates.length!==1||!candidates[0].status)return {issue:`${key}: material ${code} ausente, inactivo o ambiguo`};
    const p=candidates[0];
    if(sourceRow&&norm(p.name)!==norm(sourceRow.name))return {issue:`${key}: código ${code} corresponde a otro material`};
    if(key==='hilo_unidades'&&!norm(p.name).includes('HILO'))return {issue:'El código de hilo no corresponde a hilo'};
    if(key==='cordones_unidades'&&!norm(p.name).includes('CORDON')&&!norm(p.name).includes('CORDONES'))return {issue:'El código de cordones no corresponde a cordones'};
    let divisor=1;
    if(key==='botones_unidades'&&p.unit==='BOLSA'){
        if(!Number.isSafeInteger(cfg.buttonsPerBag)||cfg.buttonsPerBag<1||cfg.buttonsPerBag>100000)return {issue:'Botones: configura BOM_BUTTONS_PER_BAG según unidades reales por bolsa'};
        divisor=cfg.buttonsPerBag;
    }else if(p.unit!==(key.endsWith('_metros')?'METRO':'UNIDAD'))return {issue:`${key}: unidad de inventario ${p.unit} incompatible`};
    return {product:p._id,unit:p.unit,divisor};
}
export function makeRecipe(row, target, products, cfg={}){
    const size=norm(target.size);const actual=Object.keys(row.recipes).find(k=>norm(k)===size);
    // Unidades y tallas que no coinciden requieren una equivalencia explícita, nunca automática.
    const override=cfg.sizeOverrides?.[row.code];
    const selected=actual||Object.keys(row.recipes).find(k=>norm(k)===norm(override));
    const issues=[],ingredients=[];
    if(!selected)issues.push(`Talla ${target.size} sin receta; disponibles: ${Object.keys(row.recipes).join(', ')}`);
    for(const ingredient of row.recipes[selected]||[]){const mapped=materialFor(ingredient.sourceKey,products,cfg);if(mapped.issue)issues.push(mapped.issue);else ingredients.push({...mapped,quantity:ingredient.quantity});}
    return {sourceCode:row.code,size:target.size,color:target.color,material:target.material,pending:issues.length>0,issues,ingredients};
}
const initialMaterial=row=>{const key=(row.recipes[row.size]||Object.values(row.recipes)[0])[0].sourceKey;return materialSource.find(r=>r.code===keys[key])?.name||'Según ficha Excel';};
export function planRecipes(products,actor,cfg={}) {
    const out=[];const used=new Set();
    for(const row of source.products){
        const byCode=products.find(p=>p.code===row.code);
        const same=products.filter(p=>p.kind==='TERMINADO'&&norm(p.name)===norm(row.name)&&norm(p.color)===norm(row.color)&&norm(p.size)===norm(row.size));
        if(byCode&&(byCode.kind!=='TERMINADO'||norm(byCode.name)!==norm(row.name)||norm(byCode.size)!==norm(row.size)||norm(byCode.color)!==norm(row.color)))throw Error(`Colisión ${row.code}; no se modifica nada.`);
        if(!byCode&&same.length>1)throw Error(`Referencia ambigua ${row.name}; resuelve duplicados antes de importar.`);
        const existing=byCode||same[0];
        const target=existing||{code:row.code,name:row.name,description:row.description,category:row.category,material:initialMaterial(row),size:row.size,color:row.color,unit:'UNIDAD',stock:row.stock,unitPrice:0,salePrice:row.salePrice,kind:'TERMINADO',status:true,createdBy:actor};
        const recipe=makeRecipe(row,target,products,cfg);
        if(existing)used.add(String(existing._id));
        out.push({row,existing,target,recipe});
    }
    // Opcional: vincular por código exacto los productos originales, tras confirmar equivalencia.
    for(const [code,sourceCode] of Object.entries(cfg.links||{})){
        const row=source.products.find(r=>r.code===sourceCode);const existing=products.find(p=>p.code===code&&p.kind==='TERMINADO');
        if(!row||!existing||used.has(String(existing._id)))throw Error(`Vínculo no válido o duplicado: ${code} => ${sourceCode}`);
        used.add(String(existing._id));out.push({row,existing,target:existing,recipe:makeRecipe(row,existing,products,cfg)});
    }
    return out;
}
export async function importRecipes({apply=false,actor,cfg=config(),log=console.log}={}){
    const preview=planRecipes(await Product.find({}),actor,cfg);
    for(const p of preview)log(`${p.existing?'VINCULAR':'CREAR'} ${p.target.code}: ${p.target.name} (${p.target.size}) | ${p.recipe.pending?'PENDIENTE: '+p.recipe.issues.join('; '):'LISTA'}`);
    log(`Fichas listas: ${preview.filter(p=>!p.recipe.pending).length}; pendientes: ${preview.filter(p=>p.recipe.pending).length}; nuevas: ${preview.filter(p=>!p.existing).length}`);
    if(!apply)return preview;
    for(const M of [Product,Movement]){await M.createCollection();await M.createIndexes();}
    const session=await mongoose.startSession();
    try{await session.withTransaction(async()=>{
        const plan=planRecipes(await Product.find({}).session(session),actor,cfg);
        for(const p of plan){
            if(p.existing){await Product.updateOne({_id:p.existing._id,kind:'TERMINADO'},{$set:{productionRecipe:p.recipe}},{session,runValidators:true});continue;}
            const [created]=await Product.create([{...p.target,productionRecipe:p.recipe}],{session});
            if(created.stock>0)await Movement.create([{product:created._id,type:'ENTRADA',quantity:created.stock,previousStock:0,newStock:created.stock,unitCost:0,referenceDocument:'IMPORT-PRODUCTOS-EXCEL',reason:'Stock inicial de producto terminado según Excel',performedBy:actor}],{session});
        }
    });}finally{await session.endSession();}
    log('IMPORTACIÓN DE FICHAS CONFIRMADA. No se modificaron stocks anteriores.');return preview;
}
async function main(){try{if(!process.env.URI_MONGO)throw Error('Falta URI_MONGO.');await mongoose.connect(process.env.URI_MONGO,{autoCreate:false,autoIndex:false});console.log('Base de datos:',mongoose.connection.name);const manager=await User.findOne({email:process.env.SEED_GERENTE_EMAIL?.trim().toLowerCase(),role:'GERENTE_GENERAL',status:true});if(!manager)throw Error('Configura SEED_GERENTE_EMAIL con el gerente activo.');await importRecipes({apply:process.argv.includes('--apply'),actor:manager._id});}catch(e){console.error('Importación no confirmada:',e.message);process.exitCode=1;}finally{await mongoose.disconnect();}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
