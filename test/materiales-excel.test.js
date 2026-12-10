import {test} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Product from '../src/models/product.model.js';
import Supplier from '../src/models/supplier.model.js';
import Movement from '../src/models/inventory-movement.model.js';
import {source,productData,planImport,importMaterials} from '../src/scripts/seed-materiales-excel.js';
const actor=new mongoose.Types.ObjectId();
test('Excel: 15 insumos y 15 materias primas; unidades y costos originales',async()=>{
 assert.equal(source.materials.length,30);assert.equal(source.materials.filter(r=>r.sourceTable==='Insumos').length,15);assert.equal(new Set(source.materials.map(r=>r.code)).size,30);
 assert.equal(source.materials.find(r=>r.name==='Botones').unit,'BOLSA');assert.equal(source.materials.filter(r=>r.unitPrice===null).length,2);assert.equal(source.materials.reduce((s,r)=>s+r.stock*(r.unitPrice??0),0),22654000);
 for(const r of source.materials){const p=new Product(productData(r,actor));await p.validate();assert.equal(p.kind,'MATERIAL');assert.equal(p.salePrice,0);assert.equal(p.stock,r.stock);assert.equal(p.unitPrice,r.unitPrice);}
});
test('Excel: no duplica nombres, conserva registros y detecta colisiones',()=>{
 const r=source.materials[0], existing={...productData(r,actor),code:'ANTERIOR',name:'hilo negro',stock:3};const p=planImport([existing],[]);assert.equal(p.pending.length,29);assert.equal(p.skipped[0].existing.stock,3);assert.throws(()=>planImport([{...existing,code:r.code,name:'Otro'}],[]),/Colisión/);assert.throws(()=>planImport([{...existing,kind:'TERMINADO'}],[]),/terminado/);
});
test('Excel: vista previa, transacción, Kardex, proveedores y repetición sin escrituras',async()=>{
 const models=[Product,Supplier,Movement],db=new Map(models.map(m=>[m,[]]));const all=m=>db.get(m);let fail=false;
 for(const m of models){m.find=()=>({session(){return this},then(resolve,reject){return Promise.resolve(all(m)).then(resolve,reject)}});m.createCollection=async()=>{};m.createIndexes=async()=>{};m.create=async docs=>{if(fail&&m===Movement)throw Error('Fallo QA');const result=[];for(const d of docs){const doc=new m(d);await doc.validate();all(m).push(doc);result.push(doc);}return result;};}
 mongoose.startSession=async()=>({async withTransaction(fn){const sizes=models.map(m=>all(m).length);try{await fn();}catch(e){models.forEach((m,i)=>all(m).splice(sizes[i]));throw e;}},async endSession(){}});
 const existing=new Product({...productData(source.materials[0],actor),code:'EXISTENTE',stock:7});all(Product).push(existing);
 const params={actor,log:()=>{}};await importMaterials(params);assert.equal(all(Product).length,1);assert.equal(all(Supplier).length,0);
 fail=true;await assert.rejects(importMaterials({...params,apply:true}),/Fallo QA/);assert.equal(all(Product).length,1);assert.equal(all(Supplier).length,0);fail=false;
 const report=await importMaterials({...params,apply:true});assert.equal(report.created,29);assert.equal(report.skipped,1);assert.equal(all(Movement).length,29);assert.equal(existing.stock,7);
 for(const p of all(Product).slice(1)){const movement=all(Movement).find(m=>String(m.product)===String(p._id));assert.equal(movement.newStock,p.stock);assert.equal(movement.previousStock,0);assert.equal(movement.unitCost,p.unitPrice);if(p.supplier)assert.ok(all(Supplier).some(s=>String(s._id)===String(p.supplier)));}
 await importMaterials({...params,apply:true});assert.equal(all(Product).length,30);assert.equal(all(Movement).length,29);
});
