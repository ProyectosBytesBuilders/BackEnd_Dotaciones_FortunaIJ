import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Order from '../src/models/order.model.js';
import {ReturnRequest} from '../src/models/enterprise.model.js';
import {buildHistory} from '../src/scripts/seed-historial-empresarial.js';
test('historial de muestra válido, reproducible y sin fechas futuras',async()=>{
 const id=()=>new mongoose.Types.ObjectId(),now=new Date('2026-12-10T16:00:00Z');
 const args={now,clients:[{_id:id(),name:'Cliente',lastName:'Práctica'}],products:[{_id:id(),name:'Camisa',salePrice:60000}],actor:{_id:id()}};
 const a=buildHistory(args),b=buildHistory(args);
 assert.deepEqual(a.orders.map(x=>String(x._id)),b.orders.map(x=>String(x._id)));
 assert.equal(a.orders.length,284);assert.equal(a.returns.length,15);
 for(const o of a.orders){assert(o.sampleData);assert(o.deliveredAt<=now);assert.equal(o.total,o.items[0].price*o.items[0].quantity);await new Order(o).validate();}
 for(const r of a.returns){assert(!r.restocked);assert(r.createdAt<=now);assert(a.orders.some(o=>String(o._id)===String(r.order)&&o.deliveredAt<r.createdAt));await new ReturnRequest(r).validate();}
});
