// Prueba real de API y MongoDB. Solo utiliza cuenta y referencia DEMO; cancela al finalizar.
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import User from '../models/user.model.js';
import Product from '../models/product.model.js';
import Order from '../models/order.model.js';
import Movement from '../models/inventory-movement.model.js';
import Cart from '../models/cart.model.js';
const base=(process.env.DEMO_API_URL||'http://localhost:3000/api').replace(/\/$/,'');
let email, code;
let token, user, product, initialStock, started=false, order;
const note=`QA-STOCK-${randomUUID()}`;
async function request(path,method='GET',body,expected=200){
 const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const json=await r.json();assert.equal(r.status,expected,`${method} ${path}: ${r.status} ${json.msg||''}`);return json;
}
async function stock(expected,label){
 const db=await Product.findById(product._id);const api=(await request(`/products?search=${code}&limit=100`)).data.find(p=>String(p._id)===String(product._id));
 assert.ok(api,'La referencia DEMO no aparece en el catálogo autenticado');assert.equal(db.stock,expected,'MongoDB: stock incorrecto');assert.equal(api.stock,expected,'API catálogo: stock incorrecto');console.log(`${label}: MongoDB=${db.stock}, catálogo=${api.stock}`);
}
async function main(){
 if(!process.argv.includes('--apply'))throw Error('Ejecuta con --apply para autorizar la compra y cancelación DEMO.');
 if(!process.env.URI_MONGO||!process.env.DEMO_CLIENT_PASSWORD)throw Error('Faltan URI_MONGO o DEMO_CLIENT_PASSWORD.');
 await mongoose.connect(process.env.URI_MONGO,{autoIndex:false,autoCreate:false});
 assert.ok(await mongoose.connection.collection('demo_batches').findOne({_id:'FORTUNA-DEMO-2026-V1'}),'Ejecuta primero seed:demo -- --apply');
 user=await User.findOne({documentNumber:{$in:['DEMO-FI-QA','FI-QA']},role:'CLIENTE',status:true});product=await Product.findOne({code:{$in:['DEMO-FI-01','FI-01']},status:true,kind:'TERMINADO'});email=user?.email;code=product?.code;assert.ok(user&&product,'Faltan cuenta o producto DEMO');
 const existing=await Cart.findOne({user:user._id});assert.ok(!existing||!existing.items.length,'La cuenta de prueba tiene artículos en el carrito; vacíalo desde el frontend antes de continuar.');
 assert.ok(product.stock>=2,'La referencia DEMO necesita al menos 2 unidades');initialStock=product.stock;
 const auth=await request('/auth/login','POST',{email,password:process.env.DEMO_CLIENT_PASSWORD});token=auth.token;assert.ok(token);assert.equal(String(auth.data._id),String(user._id),'API y MongoDB no corresponden a la misma base');
 await stock(initialStock,'ANTES');
 started=true;
 await request('/cart/items','POST',{productId:String(product._id),quantity:2},201);
 await stock(initialStock,'CARRITO (no reserva stock)');
 const checkout=await request('/orders','POST',{shippingAddress:{receiverName:'Juliana Acosta',phone:'0000000000',address:'Dirección ficticia QA',city:'Bogotá',department:'Bogotá D.C.'},notes:note},201);
 order=await Order.findById(checkout.data._id);assert.ok(order&&order.notes===note&&String(order.user)===String(user._id),'Pedido no persistido en MongoDB');
 assert.equal(order.items[0].quantity,2);assert.equal(order.total,product.salePrice*2);
 await stock(initialStock-2,'DESPUÉS DE COMPRAR');
 const out=await Movement.findOne({referenceDocument:order.orderNumber,product:product._id,type:'SALIDA'});assert.ok(out);assert.equal(out.quantity,2);assert.equal(out.previousStock,initialStock);assert.equal(out.newStock,initialStock-2);assert.equal((await Cart.findOne({user:user._id})).items.length,0);
 console.log(`Pedido ${order.orderNumber}: guardado, Kardex SALIDA=2, carrito vacío.`);
 await request(`/orders/${order._id}/cancel`,'PATCH',{reason:'Cierre automático de prueba de stock DEMO'});
 await stock(initialStock,'DESPUÉS DE CANCELAR');
 const restored=await Movement.findOne({referenceDocument:order.orderNumber,product:product._id,type:'ENTRADA'});assert.ok(restored);assert.equal(restored.quantity,2);assert.equal(restored.newStock,initialStock);
 assert.equal((await Order.findById(order._id)).status,'CANCELADO');
 console.log('APROBADO: API, MongoDB, catálogo, Kardex, carrito y devolución de stock. El pedido cancelado queda como evidencia.');
}
try{await main();}catch(e){console.error('PRUEBA NO APROBADA:',e.message);process.exitCode=1;}
finally{
 if(started&&token&&user){try{const pending=await Order.findOne({user:user._id,notes:note,status:'PENDIENTE'});if(pending){await request(`/orders/${pending._id}/cancel`,'PATCH',{reason:'Limpieza de prueba DEMO'});console.log('Pedido de prueba cancelado tras incidencia.');}const cart=await Cart.findOne({user:user._id});if(cart?.items.length===1&&String(cart.items[0].product)===String(product._id)&&cart.items[0].quantity===2)await request(`/cart/items/${product._id}`,'DELETE');}catch(e){console.error('Revisar manualmente el pedido y carrito DEMO:',note,e.message);process.exitCode=1;}}
 await mongoose.disconnect();
}
