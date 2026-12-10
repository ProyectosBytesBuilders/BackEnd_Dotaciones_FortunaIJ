import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../src/models/user.model.js';
import Supplier from '../src/models/supplier.model.js';
import Product from '../src/models/product.model.js';
import Order from '../src/models/order.model.js';
import Movement from '../src/models/inventory-movement.model.js';
import Pqrs from '../src/models/pqrs.model.js';
import { BATCH, buildHistory, completeMonths, importHistory } from '../src/scripts/seed-demo-historico.js';
const now=new Date('2026-12-07T15:58:00Z');
const managerId=new mongoose.Types.ObjectId();
const models={users:User,suppliers:Supplier,products:Product,orders:Order,movements:Movement,pqrs:Pqrs};
const plan=()=>buildHistory({now,managerId,passwordHashes:Array(9).fill('test-hash')});
const eq=(a,b)=>String(a)===String(b);
test('historial: doce meses completos de Bogotá, sin incluir el mes actual',()=>{
    assert.deepEqual(completeMonths(now).map(d=>d.toISOString().slice(0,7)),['2025-12',...Array.from({length:11},(_,i)=>`2026-${String(i+1).padStart(2,'0')}`)]);
    assert.equal(completeMonths(new Date('2026-12-01T02:00:00Z')).at(-1).toISOString().slice(0,7),'2026-10');
});
test('historial: modelos reales, fechas, estados y ventas mensuales coherentes',async()=>{
    const {data,monthly}=plan();
    for(const [k,m] of Object.entries(models)) for(const d of data[k]) await new m(d).validate();
    assert.equal(data.orders.length,47);assert.equal(data.users.length,9);assert.equal(data.suppliers.length,2);assert.equal(data.pqrs.length,12);assert.equal(data.movements.length,63);
    assert.equal(data.users.filter(u=>u.role!=='CLIENTE'&&u.status).length,0);
    for(const month of monthly){const orders=data.orders.filter(o=>o.status==='ENTREGADO'&&o.deliveredAt.toISOString().startsWith(month.mes));assert.equal(orders.length,month.entregados);assert.equal(orders.reduce((n,o)=>n+o.total,0),month.totalCOP);assert.ok(month.totalCOP>0);}
    for(const o of data.orders){assert.ok(o.updatedAt<now);assert.ok(o.createdAt<=o.updatedAt);assert.ok(data.users.some(u=>eq(u._id,o.user)&&u.createdAt<=o.createdAt));assert.equal(o.total,o.items.reduce((s,i)=>s+i.price*i.quantity,0));assert.equal(o.statusHistory.at(-1).status,o.status);assert.equal(+o.statusHistory[0].date,+o.createdAt);for(let i=1;i<o.statusHistory.length;i++)assert.ok(o.statusHistory[i].date>o.statusHistory[i-1].date);if(o.status==='ENTREGADO'){assert.equal(+o.deliveredAt,+o.statusHistory.at(-1).date);assert.ok(o.shipping.shippedAt<o.deliveredAt);}else assert.equal(+o.cancelledAt,+o.statusHistory.at(-1).date);}
});
test('historial: stock final coincide con Kardex y las cancelaciones restituyen unidades',()=>{
    const {data}=plan();for(const p of data.products){let stock=0;for(const m of data.movements.filter(m=>eq(m.product,p._id)).sort((a,b)=>a.createdAt-b.createdAt)){assert.equal(m.previousStock,stock);stock+=m.type==='ENTRADA'?m.quantity:-m.quantity;assert.equal(m.newStock,stock);assert.ok(stock>=0);}assert.equal(p.stock,stock);assert.ok(p.code.startsWith('DEMO-HIST-'));}
    for(const o of data.orders){const m=data.movements.filter(m=>m.referenceDocument===o.orderNumber);assert.equal(m[0].type,'SALIDA');assert.equal(m[0].quantity,o.items[0].quantity);assert.equal(+m[0].createdAt,+o.createdAt);if(o.status==='CANCELADO'){assert.equal(m.length,2);assert.equal(m[1].type,'ENTRADA');assert.equal(m[1].quantity,m[0].quantity);}else assert.equal(m.length,1);}
});
test('historial: preview sin escrituras, solo inserciones, reejecución segura y reversión simulada',async t=>{
    const rows=Object.fromEntries(Object.keys(models).map(k=>[k,[]]));const existing={code:'ORIGINAL',stock:42};rows.products.push(existing);
    let marker=null,collision=false,fail=false,transactions=0;
    const mark={findOne:async()=>marker,insertOne:async(d,{session})=>{assert.ok(session);assert.equal(d._id,BATCH);assert.equal(marker,null);marker=d;}};
    t.mock.method(mongoose,'connect',async()=>mongoose);t.mock.method(mongoose,'disconnect',async()=>{});t.mock.method(mongoose.connection,'collection',()=>mark);
    t.mock.method(mongoose,'startSession',async()=>({endSession:async()=>{},withTransaction:async fn=>{transactions++;const snapshot=Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,[...v]]));const old=marker;try{return await fn();}catch(e){Object.assign(rows,snapshot);marker=old;throw e;}}}));
    t.mock.method(User,'findOne',async()=>({_id:managerId}));
    for(const [k,m] of Object.entries(models)){if(['users','products','suppliers','orders'].includes(k))t.mock.method(m,'exists',()=>({session:async()=>collision}));t.mock.method(m,'insertMany',async(docs,opts)=>{assert.ok(opts.session);assert.equal(opts.timestamps,false);if(fail&&k==='movements')throw Error('fallo simulado');for(const d of docs){await new m(d).validate();rows[k].push(d);}return docs;});}
    const old=process.env.URI_MONGO;process.env.URI_MONGO='mongodb://unused.example.test/demo';
    try{await importHistory({now});assert.equal(transactions,0);assert.equal(rows.products.length,1);assert.equal(marker,null);
        collision=true;await assert.rejects(importHistory({apply:true,now}),/Identificadores/);assert.equal(marker,null);assert.equal(rows.products.length,1);
        collision=false;fail=true;await assert.rejects(importHistory({apply:true,now}),/fallo simulado/);assert.equal(marker,null);assert.equal(rows.orders.length,0);assert.equal(rows.products.length,1);
        fail=false;const r=await importHistory({apply:true,now});assert.equal(r.entregados,43);assert.equal(r.cancelados,4);assert.equal(rows.orders.length,47);assert.equal(rows.products.length,5);assert.equal(existing.stock,42);const n=transactions;await importHistory({apply:true,now});assert.equal(transactions,n);assert.equal(rows.orders.length,47);
    }finally{if(old===undefined)delete process.env.URI_MONGO;else process.env.URI_MONGO=old;}
});
