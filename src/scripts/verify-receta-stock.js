// Prueba REAL, solo cuenta QA, una unidad de la referencia Excel, revierte mediante cancelación.
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import User from '../models/user.model.js';
import Product from '../models/product.model.js';
import Order from '../models/order.model.js';
import Movement from '../models/inventory-movement.model.js';
import Cart from '../models/cart.model.js';
import {calculateConsumption,roundQuantity} from '../services/material-consumption.services.js';
const base=(process.env.DEMO_API_URL||'http://localhost:3000/api').replace(/\/$/,'');
let email;const note=`QA-RECETA-${randomUUID()}`;
let token,user,product,started=false;
async function request(path,method='GET',body,expected=200){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const json=await r.json();assert.equal(r.status,expected,`${method} ${path}: ${r.status} ${json.msg||''}`);return json;}
async function main(){
 if(!process.argv.includes('--apply'))throw Error('Usa --apply para autorizar pedido y cancelación de prueba.');
 if(!process.env.URI_MONGO||!process.env.DEMO_CLIENT_PASSWORD)throw Error('Faltan URI_MONGO o DEMO_CLIENT_PASSWORD.');
 await mongoose.connect(process.env.URI_MONGO,{autoIndex:false,autoCreate:false});
 user=await User.findOne({documentNumber:{$in:['DEMO-FI-QA','FI-QA']},role:'CLIENTE',status:true});assert.ok(user,'Falta la cuenta QA creada por seed-demo.js.');email=user.email;
 const code=process.env.BOM_QA_PRODUCT_CODE||'PT-EX-003';product=await Product.findOne({code,status:true,kind:'TERMINADO'});assert.ok(product?.productionRecipe&&!product.productionRecipe.pending,'Referencia sin ficha lista; comprueba el código y ejecuta seed-recetas-excel.js.');
 assert.ok(product.stock>=1,'No hay stock terminado.');const cart=await Cart.findOne({user:user._id});assert.ok(!cart||!cart.items.length,'El carrito de la cuenta QA debe estar vacío.');
 const auth=await request('/auth/login','POST',{email,password:process.env.DEMO_CLIENT_PASSWORD});token=auth.token;assert.ok(token);assert.equal(String(auth.data._id),String(user._id),'API y MongoDB no corresponden a la misma base.');
 const recipe=calculateConsumption([{product:product._id,quantity:1}],new Map([[String(product._id),product]]));const before=product.stock;
 const snapshots=[];for(const row of recipe){const mat=await Product.findById(row.product);assert.ok(mat&&mat.stock>=row.quantity,'Material insuficiente.');snapshots.push({...row,name:mat.name,before:mat.stock});}
 const stock=async(expected)=>{const db=await Product.findById(product._id);const api=(await request(`/products?kind=TERMINADO&search=${encodeURIComponent(product.code)}&limit=100`)).data.find(p=>String(p._id)===String(product._id));assert.ok(api);assert.equal(db.stock,expected);assert.equal(api.stock,expected);};
 await stock(before);started=true;await request('/cart/items','POST',{productId:String(product._id),quantity:1},201);await stock(before);
 const placed=await request('/orders','POST',{shippingAddress:{receiverName:'Juliana Acosta',phone:'0000000000',address:'Dirección ficticia QA',city:'Bogotá',department:'Bogotá D.C.'},notes:note},201);
 const order=await Order.findById(placed.data._id);assert.ok(order&&order.notes===note);await stock(before-1);
 assert.equal(order.materialConsumption.length,snapshots.length);assert.equal((await Cart.findOne({user:user._id})).items.length,0);
 for(const s of snapshots){const mat=await Product.findById(s.product);assert.equal(mat.stock,roundQuantity(s.before-s.quantity));const move=await Movement.findOne({referenceDocument:order.orderNumber,product:s.product,type:'PRODUCCION'});assert.ok(move);assert.equal(move.quantity,s.quantity);assert.equal(move.previousStock,s.before);assert.equal(move.newStock,mat.stock);console.log(`${s.name}: ${s.before} -> ${mat.stock} ${s.unit}; consumo ${s.quantity}`);}
 await request(`/orders/${order._id}/cancel`,'PATCH',{reason:'Cierre prueba de receta QA'});await stock(before);
 for(const s of snapshots){const mat=await Product.findById(s.product);assert.equal(mat.stock,s.before);const move=await Movement.findOne({referenceDocument:order.orderNumber,product:s.product,type:'ENTRADA'});assert.ok(move);assert.equal(move.quantity,s.quantity);}
 console.log(`APROBADO: ${order.orderNumber}; catálogo, MongoDB, Kardex, consumo y cancelación. Queda el pedido cancelado como evidencia.`);
}
try{await main();}catch(e){console.error('PRUEBA NO APROBADA:',e.message);process.exitCode=1;}finally{
 if(started&&token&&user){try{const pending=await Order.findOne({user:user._id,notes:note,status:'PENDIENTE'});if(pending)await request(`/orders/${pending._id}/cancel`,'PATCH',{reason:'Limpieza de prueba QA'});const cart=await Cart.findOne({user:user._id});if(cart?.items.length===1&&String(cart.items[0].product)===String(product._id)&&cart.items[0].quantity===1)await request(`/cart/items/${product._id}`,'DELETE');}catch(e){console.error('Revisar pedido/cart de prueba manualmente:',note,e.message);process.exitCode=1;}}
 await mongoose.disconnect();
}
