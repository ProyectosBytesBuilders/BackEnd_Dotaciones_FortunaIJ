import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {Types} from 'mongoose';
import ProductModel from '../src/models/product.model.js';
import InventoryMovementModel from '../src/models/inventory-movement.model.js';
const {catalog,inventory,inventoryPage,products}=JSON.parse(await readFile(new URL('../src/data/productos-originales.json',import.meta.url),'utf8'));
test('recuperación: ocho referencias de catálogo, seis de inventario y diez códigos únicos',()=>{
 assert.equal(catalog.length,8);assert.equal(inventory.length,6);assert.equal(products.length,10);assert.equal(new Set(products.map(p=>p.code)).size,10);
 for(const p of products){if(p.legacyCatalog){assert.deepEqual(p.legacyCatalog,catalog.find(c=>c.id===p.legacyCatalog.id));assert.equal(p.salePrice,p.legacyCatalog.precio);assert.equal(p.image,p.legacyCatalog.imagen);}if(p.legacyInventory){assert.deepEqual(p.legacyInventory,inventory.find(c=>c.id===p.legacyInventory.id));assert.equal(p.stock,p.legacyInventory.stock);assert.equal(p.stock,inventoryPage.find(c=>c.id===p.legacyInventory.id).stock);}else assert.equal(p.stock,0);}
 assert.equal(products.reduce((sum,p)=>sum+p.stock,0),63);
});
test('recuperación: documentos válidos, imágenes locales y movimientos iniciales válidos',async()=>{
 const user=new Types.ObjectId();for(const p of products){const doc=new ProductModel({...p,createdBy:user});await doc.validate();await access(new URL('../../Frontend/public'+p.image,import.meta.url));if(p.stock>0)await new InventoryMovementModel({product:doc._id,type:'ENTRADA',quantity:p.stock,previousStock:0,newStock:p.stock,performedBy:user,reason:'Importación original'}).validate();}
});
