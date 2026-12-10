// Integración HTTP con persistencia aislada en memoria. No conecta a MongoDB Atlas.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose, {Types} from 'mongoose';
import User from '../src/models/user.model.js';
import Product from '../src/models/product.model.js';
import Supplier from '../src/models/supplier.model.js';
import Movement from '../src/models/inventory-movement.model.js';
import Cart from '../src/models/cart.model.js';
import Order from '../src/models/order.model.js';
import Pqrs from '../src/models/pqrs.model.js';
import {generateToken} from '../src/helpers/jwt.helpers.js';
import auth from '../src/routes/auth.routes.js';
import users from '../src/routes/users.routes.js';
import products from '../src/routes/products.routes.js';
import inventory from '../src/routes/inventory.routes.js';
import suppliers from '../src/routes/suppliers.routes.js';
import cart from '../src/routes/cart.routes.js';
import orders from '../src/routes/orders.routes.js';
import pqrs from '../src/routes/pqrs.routes.js';
process.env.JWT_SECRET='isolated-test-secret-not-for-production-0123456789';
const G='GERENTE_GENERAL', I='ADMIN_INVENTARIO', E='EMPLEADO', C='CLIENTE';
const models=[User,Product,Supplier,Movement,Cart,Order,Pqrs];
const stores=new Map(models.map(m=>[m,new Map()]));
const records=m=>[...stores.get(m).values()];
const eq=(a,b)=>String(a)===String(b);
function matches(doc,filter={}) { return Object.entries(filter).every(([key,val])=> {
    if(key==='$or')return val.some(f=>matches(doc,f));
    const x=doc[key];
    if(val instanceof RegExp)return val.test(String(x??''));
    if(val && typeof val==='object' && !(val instanceof Types.ObjectId)) {
        if('$in' in val)return val.$in.some(v=>eq(x,v));
        if('$gt' in val)return x>val.$gt;
        if('$gte' in val)return x>=val.$gte;
        if('$ne' in val)return !eq(x,val.$ne);
    }
    return eq(x,val);
}); }
function query(get) { let skip=0,limit=Infinity; const q={session(){return q},select(){return q},populate(){return q},sort(){return q},skip(n){skip=n;return q},limit(n){limit=n;return q},then(ok,fail){return Promise.resolve().then(get).then(v=>Array.isArray(v)?v.slice(skip,skip+limit):v).then(ok,fail)}};return q; }
async function create(m,body) { const d=new m(body);await d.validate();stores.get(m).set(String(d._id),d);return d; }
function update(d,u){if(!d)return null; for(const [k,v] of Object.entries(u.$set||{}))d.set(k,v);for(const [k,v] of Object.entries(u.$inc||{}))d.set(k,(d.get(k)||0)+v);for(const [k,v] of Object.entries(u.$push||{}))d.get(k).push(v);for(const [k,v] of Object.entries(u.$pull||{}))d.set(k,d.get(k).filter(x=>!matches(x,v)));return d;}
function install(m){
    m.create=body=>Array.isArray(body)?Promise.all(body.map(b=>create(m,b))):create(m,body);m.find=(f={})=>query(()=>records(m).filter(d=>matches(d,f)));m.findOne=f=>query(()=>records(m).find(d=>matches(d,f))||null);m.findById=id=>m.findOne({_id:id});m.exists=f=>query(()=>records(m).find(d=>matches(d,f))?{_id:1}:null);m.countDocuments=f=>query(()=>records(m).filter(d=>matches(d,f)).length);
    m.findOneAndUpdate=(f,u,o={})=>query(async()=>{const d=records(m).find(d=>matches(d,f));if(!d)return null;const before=new m(d.toObject());update(d,u);if(o.runValidators)await d.validate();return o.new||o.returnDocument==='after'?d:before;});m.findByIdAndUpdate=(id,u,o)=>m.findOneAndUpdate({_id:id},u,o);
    m.findOneAndDelete=f=>query(()=>{const d=records(m).find(d=>matches(d,f));if(d)stores.get(m).delete(String(d._id));return d||null;});m.findByIdAndDelete=id=>m.findOneAndDelete({_id:id});m.updateOne=async(f,u)=>{const d=records(m).find(d=>matches(d,f));if(!d)return {modifiedCount:0};const old=JSON.stringify(d);update(d,u);return {modifiedCount:old===JSON.stringify(d)?0:1};};m.insertMany=async bodies=>Promise.all(bodies.map(b=>create(m,b)));
}
const actors={},tokens={};let server,base,supplierId,productId,orderId,employeeId;
before(async()=>{for(const m of models)install(m);
    // Simula rollback para probar el contrato transaccional sin tocar Atlas.
    mongoose.startSession=async()=>({async withTransaction(work){const snapshot=new Map(models.map(m=>[m,records(m).map(d=>d.toObject())]));try{return await work();}catch(e){for(const m of models){const store=stores.get(m);const keep=new Set(snapshot.get(m).map(d=>String(d._id)));for(const key of store.keys())if(!keep.has(key))store.delete(key);for(const data of snapshot.get(m)){const key=String(data._id);const d=store.get(key);if(d)d.overwrite(data);else store.set(key,new m(data));}}throw e;}},async endSession(){}});
for(const [i,role] of [G,I,E,C,'OTHER'].entries()){const doc=await create(User,{name:`Usuario QA ${i}`,documentType:'CC',documentNumber:`QA000${i}`,email:`qa${i}@example.test`,password:'hash',role:role==='OTHER'?C:role});actors[role]=doc;tokens[role]=generateToken({_id:doc._id,role:doc.role,version:0});}
    // Simula save y populate del carrito únicamente; se conserva el Schema real.
    Cart.prototype.save=async function(){await this.validate();stores.get(Cart).set(String(this._id),this);return this;};
    Cart.prototype.populate=async function(){for(const item of this.items){const p=stores.get(Product).get(String(item.product?._id||item.product));if(p)item.product=p;}return this;};
    // El servicio consulta el carrito sin poblarlo para escribir.
    Cart.findOne=f=>query(()=>{const d=records(Cart).find(x=>matches(x,f));if(!d)return null;for(const item of d.items){if(item.product?._id)item.product=item.product._id;}return d;});
    const app=express();app.use(express.json());for(const [name,router] of Object.entries({auth,users,products,inventory,suppliers,cart,orders,pqrs}))app.use(`/api/${name}`,router);await new Promise(r=>{server=app.listen(0,'127.0.0.1',r)});base=`http://127.0.0.1:${server.address().port}/api`;
});
after(async()=>{if(server)await new Promise(r=>server.close(r));});
async function req(path,role=G,method='GET',body){const headers={'Content-Type':'application/json'};if(role)headers.Authorization=`Bearer ${tokens[role]}`;const r=await fetch(base+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};}
const expect=async(status,...args)=>{const r=await req(...args);assert.equal(r.status,status,`${args[2]||'GET'} ${args[0]}: ${JSON.stringify(r.body)}`);return r.body.data;};
const productBody={code:'QA-001',name:'Camisa QA',category:'CAMISAS',material:'Dril',color:'Azul',kind:'TERMINADO',unit:'UNIDAD',stock:12,minStock:2,unitPrice:20000,salePrice:40000};
const address={receiverName:'Cliente QA',phone:'3001234567',address:'Calle de prueba',city:'Bogotá',department:'Bogotá'};
test('proveedores: crear, editar, desactivar y restaurar',async()=>{await expect(400,'/suppliers',G,'POST',{name:'QA',phone:'3001234567',suppliedMaterials:[]});const p=await expect(201,'/suppliers',G,'POST',{name:'Proveedor QA',nit:'900123456-1',phone:'3001234567',address:'Calle de prueba QA',suppliedMaterials:['Dril']});supplierId=p._id;assert.equal((await expect(200,`/suppliers/${supplierId}`,G)).name,'Proveedor QA');assert.equal((await expect(200,`/suppliers/${supplierId}`,I,'PUT',{name:'Proveedor editado'})).name,'Proveedor editado');assert.equal((await expect(200,`/suppliers/${supplierId}`,I,'DELETE')).status,false);assert.equal((await expect(200,`/suppliers/${supplierId}/restore`,I,'PATCH',{})).status,true);});
test('productos: creación, stock inicial y precio comercial',async()=>{await expect(400,'/products',G,'POST',{...productBody,salePrice:0});const p=await expect(201,'/products',G,'POST',{...productBody,supplier:supplierId});productId=p._id;assert.equal(p.stock,12);assert.equal(records(Movement).length,1);assert.equal(records(Movement)[0].newStock,12);await expect(400,'/products',G,'POST',productBody);assert.equal((await expect(200,`/products/${productId}`,G,'PUT',{salePrice:45000})).salePrice,45000);await expect(400,`/products/${productId}`,G,'PUT',{stock:99});});
test('entrada de inventario conserva proveedor y admite fracción positiva',async()=>{const r=await expect(201,'/inventory/movements/entry',I,'POST',{productId,quantity:0.5,reason:'Entrada de prueba',supplierId});assert.equal(r.product.stock,12.5);assert.equal(String(r.movement.supplier),supplierId);assert.equal(r.movement.previousStock,12);});
test('inventario: entradas inválidas no modifican stock',async()=>{const p=stores.get(Product).get(productId);const stock=p.stock;for(const body of [{quantity:1,reason:'x'},{quantity:1,reason:'a'.repeat(251)},{quantity:1,reason:'Entrada válida',referenceDocument:'x'.repeat(81)},{quantity:-1,reason:'Motivo válido'},{quantity:1,reason:'Motivo válido',supplierId:'incorrecto'}])await expect(400,'/inventory/movements/entry',I,'POST',{productId,...body});assert.equal(p.stock,stock);});
test('inventario: salida sin stock, salida válida y ajuste trazable',async()=>{await expect(400,'/inventory/movements/exit',I,'POST',{productId,quantity:100,reason:'Salida QA'});const r=await expect(201,'/inventory/movements/exit',I,'POST',{productId,quantity:2,reason:'Salida QA'});assert.equal(r.product.stock,10.5);const a=await expect(201,'/inventory/movements/adjustment',I,'POST',{productId,newStock:10,reason:'Ajuste físico QA'});assert.equal(a.movement.quantity,0.5);assert.equal(a.product.stock,10);const list=await req('/inventory/movements?page=1&limit=2',I);assert.equal(list.status,200);assert.equal(list.body.data.length,2);assert.ok(list.body.pagination.total>=4);});
test('inventario: disponibilidad acumula referencias repetidas',async()=>{const r=await expect(200,'/inventory/check-availability',I,'POST',{items:[{productId,quantity:6},{productId,quantity:6}]});assert.equal(r.canFulfillOrder,false);assert.equal(r.items[0].requestedQuantity,12);assert.equal(r.items[0].deficit,2);});
test('carrito: rechaza cantidades inválidas y stock insuficiente',async()=>{for(const q of [0,-1,1.5,101,'2'])await expect(400,'/cart/items',C,'POST',{productId,quantity:q});await expect(400,'/cart/items',C,'POST',{productId,quantity:11});assert.equal((await expect(200,'/cart',C)).items.length,0);});
test('carrito: agregar, cambiar cantidad, calcular precio real y aislar clientes',async()=>{const c=await expect(201,'/cart/items',C,'POST',{productId,quantity:2,price:1});assert.equal(c.total,90000);const u=await expect(200,`/cart/items/${productId}`,C,'PATCH',{quantity:3});assert.equal(u.total,135000);assert.equal((await expect(200,'/cart','OTHER')).items.length,0);});
test('checkout: usa precio del servidor, descuenta stock y vacía carrito',async()=>{const o=await expect(201,'/orders',C,'POST',{shippingAddress:address,total:1,status:'ENTREGADO'});orderId=o._id;assert.equal(o.total,135000);assert.equal(o.status,'PENDIENTE');assert.equal(stores.get(Product).get(productId).stock,7);assert.equal((await expect(200,'/cart',C)).items.length,0);await expect(400,'/orders',C,'POST',{shippingAddress:address});});
test('pedidos: propiedad, cambios no autorizados y estados inválidos',async()=>{await expect(403,`/orders/${orderId}`,'OTHER');await expect(403,`/orders/${orderId}/status`,C,'PATCH',{status:'CONFIRMADO'});await expect(400,`/orders/${orderId}/status`,E,'PATCH',{status:'ENTREGADO'});await expect(200,`/orders/${orderId}`,C);assert.equal((await expect(200,'/orders/my','OTHER')).length,0);});
test('pedidos: flujo completo hasta entrega y trazabilidad',async()=>{for(const status of ['CONFIRMADO','EN_PREPARACION'])assert.equal((await expect(200,`/orders/${orderId}/status`,E,'PATCH',{status})).status,status);await expect(400,`/orders/${orderId}/status`,E,'PATCH',{status:'ENVIADO'});await expect(200,`/orders/${orderId}/status`,E,'PATCH',{status:'ENVIADO',carrier:'Transportadora QA',trackingNumber:'GUIA-QA'});const o=await expect(200,`/orders/${orderId}/status`,E,'PATCH',{status:'ENTREGADO'});assert.equal(o.statusHistory.length,5);assert.ok(o.deliveredAt);await expect(400,`/orders/${orderId}/status`,E,'PATCH',{status:'CANCELADO',note:'Cancelación'});const l=await expect(200,'/orders?status=ENTREGADO',G);assert.equal(l.orders[0].total,135000);});
test('pedidos: cancelar pendiente devuelve stock una sola vez',async()=>{await expect(201,'/cart/items',C,'POST',{productId,quantity:1});const o=await expect(201,'/orders',C,'POST',{shippingAddress:address});assert.equal(stores.get(Product).get(productId).stock,6);await expect(404,`/orders/${o._id}/cancel`,'OTHER','PATCH',{reason:'Prueba'});await expect(200,`/orders/${o._id}/cancel`,C,'PATCH',{reason:'Cancelación QA'});assert.equal(stores.get(Product).get(productId).stock,7);await expect(400,`/orders/${o._id}/cancel`,C,'PATCH',{reason:'Repetida'});assert.equal(stores.get(Product).get(productId).stock,7);});
test('usuarios: gerente crea, edita, bloquea, reactiva y elimina cuenta sin dependencias',async()=>{const u=await expect(201,'/users',G,'POST',{name:'Empleado QA nuevo',documentType:'CC',documentNumber:'QA-NUEVO',email:'empleadoqa@example.test',role:E});employeeId=u._id;assert.equal('password' in u,false);assert.equal((await expect(200,`/users/${employeeId}`,G,'PUT',{name:'Empleado QA editado'})).name,'Empleado QA editado');assert.equal((await expect(200,`/users/${employeeId}/status`,G,'PATCH',{status:false})).status,false);assert.equal((await expect(200,`/users/${employeeId}/status`,G,'PATCH',{status:true})).status,true);await expect(200,`/users/${employeeId}`,G,'DELETE');await expect(404,`/users/${employeeId}`,G);await expect(400,`/users/${actors[G]._id}`,G,'DELETE');await expect(409,`/users/${actors[C]._id}`,G,'DELETE');});
test('PQRS: anónima sin datos personales y gestión propia abierta',async()=>{const p=await expect(201,'/pqrs',null,'POST',{tipo:'queja',asunto:'Prueba',descripcion:'Descripción suficiente de prueba',anonimo:true,contactoNombre:'Privado',contactoEmail:'qa@example.test'});assert.equal(p.usuario,null);assert.equal(p.contactoEmail,'');const q=await expect(201,'/pqrs',C,'POST',{tipo:'peticion',asunto:'Prueba',descripcion:'Descripción suficiente de prueba'});await expect(404,`/pqrs/my/${q._id}`,'OTHER','PATCH',{tipo:'peticion',asunto:'Prueba',descripcion:'Otro usuario no puede editar'});await expect(200,`/pqrs/my/${q._id}`,C,'PATCH',{tipo:'peticion',asunto:'Prueba',descripcion:'Descripción corregida de prueba'});await expect(200,`/pqrs/${q._id}`,E,'PATCH',{estado:'resuelto'});await expect(404,`/pqrs/my/${q._id}`,C,'DELETE');});
test('paginación inválida: productos, proveedores y Kardex devuelven 400',async()=>{for(const path of ['/products','/suppliers','/inventory/movements',`/inventory/movements/product/${productId}`])for(const q of ['page=1.5','limit=101','page=0','page=Infinity','limit=abc'])await expect(400,`${path}?${q}`,I);});
test('checkout inválido: datos de envío se rechazan antes de descontar existencias',async()=>{const p=stores.get(Product).get(productId),stock=p.stock;await expect(201,'/cart/items',C,'POST',{productId,quantity:1});for(const shippingAddress of [{...address,phone:'x'}, {...address,city:''}, {...address,address:'x'.repeat(151)}])await expect(400,'/orders',C,'POST',{shippingAddress});assert.equal(p.stock,stock);assert.equal((await expect(200,'/cart',C)).items.length,1);await expect(200,'/cart',C,'DELETE');});

test('personalización: normaliza bordados y rechaza campos de precio, valores inválidos y textos excesivos', async()=>{
    const invalid=[null,[],{embroidery:'OTRO'},{embroidery:'TEXTO'},{embroidery:'LOGO',embroideryDetail:'Logo QA'},{embroidery:'SIN_BORDADO',embroideryDetail:'No corresponde'},{embroidery:'TEXTO',embroideryDetail:42,embroideryLocation:'Pecho'},{sampleReference:'a'.repeat(151)},{toneNote:'a'.repeat(101)},{salePrice:1},{material:'Inventado'}];
    for(const customization of invalid) await expect(400,'/cart/items',C,'POST',{productId,quantity:1,customization});
    assert.equal((await expect(200,'/cart',C)).items.length,0);
});
test('personalización: variante del servidor, cantidad acumulada, conflicto y edición de bordado', async()=>{
    const customization={embroidery:'TEXTO',embroideryDetail:'  Fortuna QA  ',embroideryLocation:'Pecho',sampleReference:'Muestra 1',toneNote:'Azul oscuro'};
    const c=await expect(201,'/cart/items',C,'POST',{productId,quantity:1,customization,variant:{color:'Inventado'},price:1});
    assert.equal(c.items[0].variant.color,stores.get(Product).get(productId).color);assert.equal(c.items[0].customization.embroideryDetail,'Fortuna QA');assert.equal(c.total,45000);
    const merged=await expect(201,'/cart/items',C,'POST',{productId,quantity:1,customization});assert.equal(merged.items[0].quantity,2);
    await expect(409,'/cart/items',C,'POST',{productId,quantity:1,customization:{embroidery:'LOGO',embroideryDetail:'Logo 2',embroideryLocation:'Manga'}});
    const modified=await expect(200,`/cart/items/${productId}`,C,'PATCH',{quantity:2,customization:{embroidery:'LOGO',embroideryDetail:'Logo 2',embroideryLocation:'Manga'}});
    assert.equal(modified.items[0].customization.embroidery,'LOGO');assert.equal(modified.total,90000);
    const changedQuantity=await expect(200,`/cart/items/${productId}`,C,'PATCH',{quantity:1});assert.equal(changedQuantity.items[0].customization.embroideryDetail,'Logo 2');
    assert.equal((await expect(200,'/cart','OTHER')).items.length,0);
    await expect(403,'/cart/items',E,'POST',{productId,quantity:1,customization});
    await expect(200,'/cart',C,'DELETE');
});
test('personalización: el pedido conserva especificaciones y precio aunque cambie el catálogo',async()=>{
    const customization={embroidery:'LOGO',embroideryDetail:'Referencia empresa',embroideryLocation:'Manga',sampleReference:'Muestra 23',toneNote:'Tono comercial'};
    const old=stores.get(Product).get(productId), stock=old.stock,color=old.color;
    await expect(201,'/cart/items',C,'POST',{productId,quantity:1,customization});
    const o=await expect(201,'/orders',C,'POST',{shippingAddress:address});assert.equal(o.items[0].variant.color,color);assert.equal(o.items[0].variant.material,old.material);assert.equal(o.items[0].customization.sampleReference,'Muestra 23');assert.equal(o.total,45000);assert.equal(old.stock,stock-1);
    await expect(200,`/products/${productId}`,I,'PUT',{color:'Verde QA'});
    const detail=await expect(200,`/orders/${o._id}`,C);assert.equal(detail.items[0].variant.color,color);assert.equal(detail.items[0].customization.embroideryDetail,'Referencia empresa');
    const staff=await expect(200,`/orders/${o._id}`,E);assert.equal(staff.items[0].customization.embroideryLocation,'Manga');
    await expect(200,`/orders/${o._id}/cancel`,C,'PATCH',{reason:'Prueba personalizada'});assert.equal(old.stock,stock);await expect(200,`/products/${productId}`,I,'PUT',{color});
});
test('personalización: variante cambiada bloquea checkout y no descuenta existencias',async()=>{
    const p=stores.get(Product).get(productId),stock=p.stock,color=p.color;
    await expect(201,'/cart/items',C,'POST',{productId,quantity:1});await expect(200,`/products/${productId}`,I,'PUT',{color:'Gris QA'});
    const c=await expect(200,'/cart',C);assert.equal(c.items[0].variantChanged,true);assert.equal(c.items[0].available,false);
    await expect(409,'/orders',C,'POST',{shippingAddress:address});assert.equal(p.stock,stock);await expect(409,`/cart/items/${productId}`,C,'PATCH',{quantity:2});
    await expect(200,`/cart/items/${productId}`,C,'DELETE');await expect(200,`/products/${productId}`,I,'PUT',{color});
});

test('personalización: selección de variante obsoleta se rechaza al agregar al carrito',async()=>{
    const p=stores.get(Product).get(productId),variant={code:p.code,material:p.material,color:p.color,size:p.size};
    await expect(400,'/cart/items',C,'POST',{productId,quantity:1,expectedVariant:{color:p.color}});
    await expect(409,'/cart/items',C,'POST',{productId,quantity:1,expectedVariant:{...variant,color:'Otro color'}});
    assert.equal((await expect(200,'/cart',C)).items.length,0);
    await expect(201,'/cart/items',C,'POST',{productId,quantity:1,expectedVariant:variant});
    await expect(200,'/cart',C,'DELETE');
});

test('stock: API catálogo, inventario, pedido y Kardex muestran el mismo descuento y devolución',async()=>{
    const p=stores.get(Product).get(productId), before=p.stock;
    const catalog=async()=> (await expect(200,'/products?limit=100',C)).find(x=>String(x._id)===productId);
    assert.equal((await catalog()).stock,before);
    await expect(201,'/cart/items',C,'POST',{productId,quantity:2});
    assert.equal((await catalog()).stock,before);
    const order=await expect(201,'/orders',C,'POST',{shippingAddress:address});
    assert.equal((await catalog()).stock,before-2);
    assert.equal((await expect(200,`/products/${productId}`,G)).stock,before-2);
    const exit=records(Movement).find(m=>m.referenceDocument===order.orderNumber&&m.type==='SALIDA');
    assert.equal(exit.previousStock,before);assert.equal(exit.newStock,before-2);assert.equal(exit.quantity,2);
    assert.equal((await expect(200,'/cart',C)).items.length,0);
    await expect(200,`/orders/${order._id}/cancel`,C,'PATCH',{reason:'Prueba de consistencia'});
    assert.equal((await catalog()).stock,before);
    const entry=records(Movement).find(m=>m.referenceDocument===order.orderNumber&&m.type==='ENTRADA');
    assert.equal(entry.previousStock,before-2);assert.equal(entry.newStock,before);
});
test('checkout: un fallo del Kardex revierte pedido, stock y carrito en la misma transacción simulada',async()=>{
    const before=stores.get(Product).get(productId).stock,ordersBefore=records(Order).length,movementsBefore=records(Movement).length;
    await expect(201,'/cart/items',C,'POST',{productId,quantity:1});
    const original=Movement.insertMany;Movement.insertMany=async()=>{throw Error('Fallo de Kardex simulado');};
    try{await expect(500,'/orders',C,'POST',{shippingAddress:address});}finally{Movement.insertMany=original;}
    assert.equal(stores.get(Product).get(productId).stock,before);assert.equal(records(Order).length,ordersBefore);assert.equal(records(Movement).length,movementsBefore);assert.equal((await expect(200,'/cart',C)).items.length,1);
    await expect(200,'/cart',C,'DELETE');
});
test('cancelación: fallo del Kardex no devuelve existencias ni cambia el estado hasta confirmar',async()=>{
    await expect(201,'/cart/items',C,'POST',{productId,quantity:1});
    const o=await expect(201,'/orders',C,'POST',{shippingAddress:address});const before=stores.get(Product).get(productId).stock;
    const original=Movement.insertMany;Movement.insertMany=async()=>{throw Error('Fallo de Kardex simulado');};
    try{await expect(500,`/orders/${o._id}/cancel`,C,'PATCH',{reason:'Prueba de cancelación'});}finally{Movement.insertMany=original;}
    assert.equal(stores.get(Product).get(productId).stock,before);assert.equal((await expect(200,`/orders/${o._id}`,C)).status,'PENDIENTE');
    await expect(200,`/orders/${o._id}/cancel`,C,'PATCH',{reason:'Prueba de cancelación'});assert.equal(stores.get(Product).get(productId).stock,before+1);
});
test('checkout: segunda referencia sin stock revierte el descuento de la primera',async()=>{
    const before=stores.get(Product).get(productId).stock,orderCount=records(Order).length;
    const other=await create(Product,{...productBody,code:'QA-SEGUNDA',name:'Segunda referencia QA',stock:1,createdBy:actors[G]._id});
    await expect(201,'/cart/items',C,'POST',{productId,quantity:1});
    await expect(201,'/cart/items',C,'POST',{productId:String(other._id),quantity:1});
    other.stock=0;
    await expect(400,'/orders',C,'POST',{shippingAddress:address});
    assert.equal(stores.get(Product).get(productId).stock,before);assert.equal(records(Order).length,orderCount);assert.equal((await expect(200,'/cart',C)).items.length,2);
    await expect(200,'/cart',C,'DELETE');
});

test('materia prima: visible en inventario, ausente de catálogo y no comprable',async()=>{
 const p=await expect(201,'/products',G,'POST',{...productBody,code:'QA-MP-EXCEL',name:'Botones QA Excel',category:'INSUMOS',kind:'MATERIAL',unit:'BOLSA',salePrice:0,stock:100});
 const inv=await req('/products?search=QA-MP-EXCEL',I);assert.equal(inv.status,200);assert.equal(inv.body.data[0]._id,p._id);
 const client=await req('/products?search=QA-MP-EXCEL',C);assert.equal(client.status,200);assert.equal(client.body.data.length,0);
 const publicCatalog=await req('/products/catalog',null);assert.equal(publicCatalog.status,200);assert.ok(publicCatalog.body.data.every(x=>x._id!==p._id));
 await expect(404,`/products/${p._id}`,C);const attempt=await req('/cart/items',C,'POST',{productId:p._id,quantity:1});assert.ok([400,404].includes(attempt.status));assert.equal(stores.get(Product).get(p._id).stock,100);
});

test('separación de listados: inventario solo MATERIAL, productos solo TERMINADO y cliente no puede cambiar filtro',async()=>{
    const materials=await expect(200,'/products?kind=MATERIAL&limit=100',I);
    assert.ok(materials.length>0);assert.ok(materials.every(p=>p.kind==='MATERIAL'));
    const finished=await expect(200,'/products?kind=TERMINADO&limit=100',I);
    assert.ok(finished.length>0);assert.ok(finished.every(p=>p.kind==='TERMINADO'));
    const client=await expect(200,'/products?kind=MATERIAL&limit=100',C);
    assert.ok(client.every(p=>p.kind==='TERMINADO'&&!('productionRecipe' in p)));
    const moves=await expect(200,'/inventory/movements?kind=MATERIAL&limit=100',I);
    const ids=new Set(materials.map(p=>String(p._id)));assert.ok(moves.every(m=>ids.has(String(m.product?._id??m.product))));
    await expect(400,'/products?kind=incorrecto',I);
});
let recipeMaterial,recipeFinished;
test('pedido con ficha: descuenta terminado y materia prima, registra consumo y devuelve cantidades exactas al cancelar',async()=>{
    recipeMaterial=await create(Product,{...productBody,code:'QA-BOM-MP',name:'Tela QA',kind:'MATERIAL',unit:'METRO',stock:20,salePrice:0,createdBy:actors[G]._id});
    recipeFinished=await create(Product,{...productBody,code:'QA-BOM-PT',name:'Chaqueta QA',size:'XL',stock:10,createdBy:actors[G]._id,productionRecipe:{sourceCode:'PT-EX-003',size:'XL',color:productBody.color,material:productBody.material,pending:false,ingredients:[{product:recipeMaterial._id,unit:'METRO',quantity:2.3,divisor:1}]}});
    await expect(201,'/cart/items',C,'POST',{productId:String(recipeFinished._id),quantity:2});
    assert.equal(recipeMaterial.stock,20);assert.equal(recipeFinished.stock,10);
    const o=await expect(201,'/orders',C,'POST',{shippingAddress:address});
    assert.equal(recipeMaterial.stock,15.4);assert.equal(recipeFinished.stock,8);assert.equal(o.materialConsumption[0].quantity,4.6);
    const movement=records(Movement).find(m=>m.referenceDocument===o.orderNumber&&m.type==='PRODUCCION');assert.equal(movement.quantity,4.6);assert.equal(movement.previousStock,20);assert.equal(movement.newStock,15.4);
    await expect(409,'/inventory/movements/production',I,'POST',{productId:String(recipeMaterial._id),quantity:1,colorUsed:'Azul',productionOrder:o.orderNumber,reason:'Duplicado de consumo'});
    await expect(200,`/orders/${o._id}/cancel`,C,'PATCH',{reason:'Cancelar reserva'});assert.equal(recipeMaterial.stock,20);assert.equal(recipeFinished.stock,10);
    const restored=records(Movement).find(m=>m.referenceDocument===o.orderNumber&&m.type==='ENTRADA'&&String(m.product)===String(recipeMaterial._id));assert.equal(restored.quantity,4.6);
});
test('materia prima insuficiente: rollback del producto terminado, pedido y carrito intactos',async()=>{
    recipeMaterial.stock=1;
    const before=recipeFinished.stock,orders=records(Order).length,moves=records(Movement).length;
    await expect(201,'/cart/items',C,'POST',{productId:String(recipeFinished._id),quantity:2});
    await expect(409,'/orders',C,'POST',{shippingAddress:address});assert.equal(recipeFinished.stock,before);assert.equal(recipeMaterial.stock,1);assert.equal(records(Order).length,orders);assert.equal(records(Movement).length,moves);assert.equal((await expect(200,'/cart',C)).items.length,1);
    await expect(200,'/cart',C,'DELETE');recipeMaterial.stock=20;
});
test('ficha pendiente no puede agregarse al carrito ni generar un pedido incorrecto',async()=>{
    recipeFinished.productionRecipe.pending=true;
    await expect(409,'/cart/items',C,'POST',{productId:String(recipeFinished._id),quantity:1});
    assert.equal((await expect(200,'/cart',C)).items.length,0);recipeFinished.productionRecipe.pending=false;
});

// Comprueba lo que consultan las tres pantallas, no solo las variables del servicio.
test('stock visible: catálogo, productos y materias primas coinciden durante todo el ciclo de venta',async()=>{
    const finishedId=String(recipeFinished._id),materialId=String(recipeMaterial._id);
    const initialFinished=recipeFinished.stock,initialMaterial=recipeMaterial.stock;
    const read=async(path,role,id)=>{const rows=await expect(200,path,role);const row=rows.find(p=>String(p._id)===id);assert.ok(row);return row.stock;};
    const check=async(finished,material)=>{
        assert.equal(await read('/products?kind=TERMINADO&limit=100',C,finishedId),finished);
        assert.equal(await read('/products?kind=TERMINADO&status=all&limit=100',G,finishedId),finished);
        assert.equal(await read('/products?kind=MATERIAL&status=all&limit=100',I,materialId),material);
    };
    await check(initialFinished,initialMaterial);
    await expect(201,'/cart/items',C,'POST',{productId:finishedId,quantity:2});
    await check(initialFinished,initialMaterial);
    const order=await expect(201,'/orders',C,'POST',{shippingAddress:address});
    const expectedMaterial=Math.round((initialMaterial-4.6)*1e6)/1e6;
    await check(initialFinished-2,expectedMaterial);
    const movementCount=records(Movement).filter(m=>m.referenceDocument===order.orderNumber).length;
    assert.equal(movementCount,2);
    for(const status of ['CONFIRMADO','EN_PREPARACION','ENVIADO','ENTREGADO']){
        await expect(200,`/orders/${order._id}/status`,G,'PATCH',{status,...(status==='ENVIADO'?{carrier:'Transportadora QA',trackingNumber:'QA-001'}:{})});
        await check(initialFinished-2,expectedMaterial);
        assert.equal(records(Movement).filter(m=>m.referenceDocument===order.orderNumber).length,movementCount);
    }
});

test('proveedores: API rechaza NIT, teléfono y dirección ausentes o inválidos al crear y editar',async()=>{
 const body={name:'Proveedor QA completo',nit:'901234567-2',phone:'6010001234',address:'Calle 12 # 34-56, Bogotá (DEMO)',suppliedMaterials:['Dril']};
 for(const [field,invalid] of [['nit',[undefined,'','   ','DEMO-FI-P1','000000000-0',123]],['phone',[undefined,'','0000000','0000000003','abc1234',1234567]],['address',[undefined,'','   ','12345','a',12345]]]){
   for(const value of invalid){const r=await req('/suppliers',G,'POST',{...body,[field]:value});assert.equal(r.status,400);assert.ok(r.body.errors[field]);}
 }
 const created=await expect(201,'/suppliers',I,'POST',body);
 for(const field of ['nit','phone','address']) {const r=await req(`/suppliers/${created._id}`,I,'PUT',{[field]:''});assert.equal(r.status,400);assert.ok(r.body.errors[field]);}
 assert.equal((await expect(200,`/suppliers/${created._id}`,G)).nit,body.nit);
 await expect(403,'/suppliers',C,'POST',body);
});

test('administración: rechaza contraseñas directas y cambio de correo de recuperación; conserva contraseña y correo',async()=>{
 const id=String(actors['OTHER']._id),old=actors['OTHER'].password,email=actors['OTHER'].email;
 await expect(400,`/users/${id}`,G,'PUT',{password:'FortunaNueva*123'});
 await expect(400,`/users/${id}`,G,'PUT',{email:'otro@example.com'});
 await expect(400,`/users/${id}`,G,'PUT',{resetTokenHash:'x'});
 await expect(400,'/users',G,'POST',{name:'Prueba QA',documentType:'CC',documentNumber:'NO-ADMIN-CLAVE',email:'new@example.test',password:'FortunaNueva*123',role:E});
 assert.equal(actors['OTHER'].password,old);assert.equal(actors['OTHER'].email,email);
});
test('recuperación administrativa: ruta protegida y sin permiso de cambiar destinatario',async()=>{
 const path=`/users/${actors['OTHER']._id}/forgot-password`;
 await expect(401,path,null,'POST',{});for(const role of [I,E,C]) await expect(403,path,role,'POST',{});
 await expect(400,path,G,'POST',{email:'otro@example.com'});await expect(400,path,G,'POST',{}); // .test no admite correo real
});

test('cliente: no cancela después de confirmar, preparar, enviar o entregar; no cambia stock ni Kardex', async()=>{
    await expect(201,'/cart/items',C,'POST',{productId,quantity:1});
    const o=await expect(201,'/orders',C,'POST',{shippingAddress:address});
    const stock=stores.get(Product).get(productId).stock;
    const movementCount=records(Movement).length;
    for(const status of ['CONFIRMADO','EN_PREPARACION','ENVIADO','ENTREGADO']){
        await expect(200,`/orders/${o._id}/status`,E,'PATCH',{status,...(status==='ENVIADO'?{carrier:'QA',trackingNumber:'QA-2026'}:{})});
        await expect(400,`/orders/${o._id}/cancel`,C,'PATCH',{reason:'Intento tardío'});
        assert.equal(stores.get(Order).get(o._id).status,status);
        assert.equal(stores.get(Product).get(productId).stock,stock);
        assert.equal(records(Movement).length,movementCount);
    }
});

 test('gerente cambia correo de personal, rechaza duplicados y revoca sesiones',async()=>{
 const employee=actors[E],id=String(employee._id),old=employee.password,version=employee.tokenVersion||0;
 for(const role of [I,E,C]) await expect(403,`/users/${id}`,role,'PUT',{email:'nuevo@example.test'});
 await expect(400,`/users/${id}`,G,'PUT',{email:'invalido'});
 await expect(400,`/users/${id}`,G,'PUT',{email:actors[C].email});
 await expect(400,`/users/${id}`,G,'PUT',{email:'nuevo@example.test',role:I});
 const updated=await expect(200,`/users/${id}`,G,'PUT',{email:' NUEVO@EXAMPLE.TEST '});
 assert.equal(updated.email,'nuevo@example.test');assert.equal(employee.password,old);assert.equal(employee.tokenVersion,version+1);
 await expect(401,'/auth/renew-token',E);
 });
