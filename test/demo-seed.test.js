// Ejecuta el seeder real con modelos Mongoose y persistencia en memoria.
// No usa credenciales, ni hace conexiones de red.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../src/models/user.model.js';
import Supplier from '../src/models/supplier.model.js';
import Product from '../src/models/product.model.js';
import Movement from '../src/models/inventory-movement.model.js';
import Cart from '../src/models/cart.model.js';
import Order from '../src/models/order.model.js';
import Pqrs from '../src/models/pqrs.model.js';
const models=[User,Supplier,Product,Movement,Cart,Order,Pqrs];
const db=new Map(models.map(m=>[m,[]]));const all=m=>db.get(m);
const eq=(a,b)=>String(a)===String(b);
const matches=(doc,f={})=>Object.entries(f).every(([k,v])=>{const x=doc[k];if(v instanceof RegExp)return v.test(String(x));if(v&&typeof v==='object'&&!(v instanceof mongoose.Types.ObjectId)){if('$in'in v)return v.$in.some(y=>eq(x,y));if('$gte'in v)return x>=v.$gte;if('$gt'in v)return x>v.$gt;if('$regex'in v)return new RegExp(v.$regex).test(x);}return eq(x,v);});
const q=fn=>({session(){return this;},then(a,b){return Promise.resolve().then(fn).then(a,b);}});
const insert=async(m,data)=>{const d=new m(data);await d.validate();all(m).push(d);return d;};
const mutate=(d,u)=>{for(const [k,v]of Object.entries(u.$set||{}))d.set(k,v);for(const [k,v]of Object.entries(u.$inc||{}))d.set(k,d.get(k)+v);for(const [k,v]of Object.entries(u.$push||{}))d.get(k).push(v);};
test('lote ficticio: vista previa sin escrituras, alta coherente, kardex y reejecución sin duplicados',async()=>{
    const marks=new Map();const marker={findOne:async f=>marks.get(f._id),insertOne:async d=>{assert.ok(!marks.has(d._id));marks.set(d._id,d);},updateOne:async(f,u)=>Object.assign(marks.get(f._id),u.$set)};
    mongoose.connect=async()=>mongoose;mongoose.disconnect=async()=>{};mongoose.connection.collection=()=>marker;mongoose.connection.createCollection=async()=>{};mongoose.startSession=async()=>({withTransaction:async work=>work(),endSession:async()=>{}});
    for(const m of models){m.createCollection=async()=>{};m.createIndexes=async()=>{};m.findOne=f=>q(()=>all(m).find(d=>matches(d,f)));m.findById=id=>m.findOne({_id:id});m.find=f=>q(()=>all(m).filter(d=>matches(d,f)));m.exists=f=>m.findOne(f);m.create=async docs=>Promise.all(docs.map(d=>insert(m,d)));m.insertMany=m.create;m.findOneAndUpdate=(f,u,o)=>q(async()=>{const d=all(m).find(d=>matches(d,f));if(!d)return null;const before=new m(d.toObject());mutate(d,u);await d.validate();return o.returnDocument==='after'?d:before;});m.updateOne=async(f,u)=>{const d=all(m).find(d=>matches(d,f));if(!d)return {modifiedCount:0};mutate(d,u);await d.validate();return {modifiedCount:1};};}
    const manager=await insert(User,{name:'Gerente QA',email:'gerente@example.test',password:'hash',role:'GERENTE_GENERAL',documentType:'CC',documentNumber:'QA-000'});
    const existing=await insert(Product,{name:'Original QA',code:'ORIG-KEEP',category:'CAMISAS',material:'Algodón',color:'Azul',stock:42,kind:'TERMINADO',salePrice:10000,createdBy:manager._id});
    process.env.URI_MONGO='mongodb://unused.example.test/demo';process.env.SEED_GERENTE_EMAIL=manager.email;process.env.DEMO_CLIENT_PASSWORD='QaSynthetic*1234';
    await import('../src/scripts/seed-demo.js?preview');assert.equal(all(User).length,1);assert.equal(all(Product).length,1);assert.equal(marks.size,0);
    process.argv.push('--apply');
    try{
        await import('../src/scripts/seed-demo.js?apply');
        assert.equal(all(User).length,17);assert.equal(all(Supplier).length,5);assert.equal(all(Product).length,15);assert.equal(all(Order).length,12);assert.equal(all(Pqrs).length,10);assert.equal(all(Cart).filter(c=>c.items.length).length,3);assert.equal(existing.stock,42);assert.equal(all(Movement).length,28);
        assert.equal(all(Order).filter(o=>o.status==='ENTREGADO').length,2);assert.equal(all(Order).filter(o=>o.status==='CANCELADO').length,2);assert.equal(all(User).filter(u=>!u.status).length,3);
        for(const p of all(Product).filter(x=>x.code.startsWith('DEMO-FI-'))){const movements=all(Movement).filter(m=>eq(m.product,p._id));assert.equal(movements[0].previousStock,0);let balance=0;for(const m of movements){assert.equal(m.previousStock,balance);balance+=m.type==='ENTRADA'?m.quantity:-m.quantity;assert.equal(m.newStock,balance);}assert.equal(p.stock,balance);}
        for(const order of all(Order)){assert.equal(order.total,order.items.reduce((sum,i)=>sum+i.price*i.quantity,0));assert.ok(all(User).some(u=>eq(u._id,order.user)));assert.ok(all(Movement).some(m=>m.referenceDocument===order.orderNumber&&m.type==='SALIDA'));}
        assert.equal(all(Product).find(p=>p.code==='DEMO-FI-10').stock,0);
        await import('../src/scripts/seed-demo.js?repeat');assert.equal(all(Order).length,12);assert.equal(all(Movement).length,28);assert.equal(existing.stock,42);
    }finally{process.argv.pop();}
});
