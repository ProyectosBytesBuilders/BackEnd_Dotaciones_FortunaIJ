import {ActiveSession} from '../src/models/enterprise.model.js';
// Pruebas de integración HTTP sin acceso a la base de datos real.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { Types } from 'mongoose';
import UserModel from '../src/models/user.model.js';
import ProductModel from '../src/models/product.model.js';
import PqrsModel from '../src/models/pqrs.model.js';
import { generateToken } from '../src/helpers/jwt.helpers.js';
import { generatePassword } from '../src/helpers/bcrypt.helpers.js';
import auth from '../src/routes/auth.routes.js';
import users from '../src/routes/users.routes.js';
import products from '../src/routes/products.routes.js';
import inventory from '../src/routes/inventory.routes.js';
import suppliers from '../src/routes/suppliers.routes.js';
import pqrs from '../src/routes/pqrs.routes.js';
import orders from '../src/routes/orders.routes.js';
import cart from '../src/routes/cart.routes.js';

process.env.JWT_SECRET = 'test-secret-only-not-for-production-0123456789';
const roles = ['GERENTE_GENERAL','ADMIN_INVENTARIO','EMPLEADO','CLIENTE'];
const usersByRole = Object.fromEntries(roles.map(role=>[role,new UserModel({name:role,lastName:'Prueba',documentType:'CC',documentNumber:String(Math.random()).slice(2),email:`${role.toLowerCase()}@example.test`,password:'hash',role,status:true})]));
const tokens = Object.fromEntries(roles.map(role=>[role,generateToken({_id:usersByRole[role]._id,role,version:0})]));
const product = new ProductModel({code:'P1',name:'Camisa',category:'CAMISAS',material:'Dril',color:'Azul',kind:'TERMINADO',salePrice:85000,unitPrice:50000,stock:3,createdBy:usersByRole.GERENTE_GENERAL._id});
const query = value=>({select(){return this},populate(){return this},sort(){return this},skip(){return this},limit(){return this},then(resolve,reject){return Promise.resolve(value).then(resolve,reject)}});
let server, base, lastFilter, pqrsFilter;
const sessionCreate=ActiveSession.create;
const originals = {userFindOne:UserModel.findOne,userFind:UserModel.find,userUpdate:UserModel.findOneAndUpdate,productFind:ProductModel.find,productCount:ProductModel.countDocuments,pqrsFind:PqrsModel.find,userUpdateOne:UserModel.updateOne};
before(async()=>{
    ActiveSession.create=async data=>data;
    const client=usersByRole.CLIENTE;client.password=await generatePassword('FortunaPrueba*123');
    UserModel.findOne=filter=>query(Object.values(usersByRole).find(u=>filter._id?String(u._id)===String(filter._id):u.email===filter.email)||null);
    UserModel.find=()=>query(Object.values(usersByRole));
    UserModel.findOneAndUpdate=(filter,update)=>query(Object.assign(Object.values(usersByRole).find(u=>String(u._id)===String(filter._id)),update.$set));
    UserModel.updateOne=async(filter,update)=>{const user=Object.values(usersByRole).find(u=>String(u._id)===String(filter._id));if(!user||user.password!==filter.password)return {modifiedCount:0};Object.assign(user,update.$set);user.tokenVersion+=update.$inc.tokenVersion;return {modifiedCount:1};};
    ProductModel.find=filter=>{lastFilter=filter;return query([product]);};ProductModel.countDocuments=()=>query(1);
    PqrsModel.find=filter=>{pqrsFilter=filter;return query([]);};
    const app=express();app.use(express.json());for(const [path,router] of Object.entries({auth,users,products,inventory,suppliers,pqrs,orders,cart}))app.use(`/api/${path}`,router);
    await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve)});base=`http://127.0.0.1:${server.address().port}/api`;
});
after(async()=>{ActiveSession.create=sessionCreate;UserModel.findOne=originals.userFindOne;UserModel.find=originals.userFind;UserModel.findOneAndUpdate=originals.userUpdate;UserModel.updateOne=originals.userUpdateOne;ProductModel.find=originals.productFind;ProductModel.countDocuments=originals.productCount;PqrsModel.find=originals.pqrsFind;await new Promise(resolve=>server.close(resolve));});
async function request(path,role,method='GET',body){const headers={'Content-Type':'application/json'};if(role)headers.Authorization=`Bearer ${tokens[role]}`;const res=await fetch(base+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});return {status:res.status,body:await res.json()};}
test('rutas privadas sin sesión: 401',async()=>assert.equal((await request('/products')).status,401));
test('el empleado consulta productos sin permiso de modificación',async()=>{assert.equal((await request('/products?status=all','EMPLEADO')).status,200);assert.equal(lastFilter.status,true);assert.equal((await request('/products','EMPLEADO','POST',{})).status,403);assert.equal((await request('/inventory/movements/entry','EMPLEADO','POST',{})).status,403);});
test('el gerente administra usuarios, el empleado y cliente no',async()=>{assert.equal((await request('/users','GERENTE_GENERAL')).status,200);for(const role of ['EMPLEADO','ADMIN_INVENTARIO','CLIENTE'])assert.equal((await request('/users',role)).status,403)});
test('el cliente ve solo terminados con precio positivo, sin costos',async()=>{const r=await request('/products','CLIENTE');assert.equal(r.status,200);assert.equal(lastFilter.kind,'TERMINADO');assert.deepEqual(lastFilter.salePrice,{$gt:0});assert.equal(r.body.data[0].salePrice,85000);assert.equal('unitPrice' in r.body.data[0],false);});
test('catálogo privado muestra agotados y no expone los datos históricos internos de inventario',async()=>{
 const originalStock=product.stock;product.stock=0;product.legacyInventory={precio:37000};product.legacyCatalog={categoria:'Uniformes'};
 try{const r=await request('/products','CLIENTE');assert.equal(r.status,200);assert.equal(r.body.data[0].stock,0);assert.equal('stock' in lastFilter,false);assert.equal('legacyInventory' in r.body.data[0],false);assert.equal(r.body.data[0].legacyCatalog.categoria,'Uniformes');}finally{product.stock=originalStock;product.legacyInventory=undefined;product.legacyCatalog=undefined;}
});
test('catálogo público sin datos internos',async()=>{const r=await request('/products/catalog');assert.equal(r.status,200);assert.deepEqual(Object.keys(r.body.data[0]).sort(),['_id','category','color','description','image','material','name','salePrice','size'].sort());});
test('PQRS propias y acceso de personal restringido',async()=>{assert.equal((await request('/pqrs/my','CLIENTE')).status,200);assert.equal(String(pqrsFilter.usuario),String(usersByRole.CLIENTE._id));assert.equal((await request('/pqrs','CLIENTE')).status,403);assert.equal((await request('/pqrs','EMPLEADO')).status,200);assert.equal((await request('/pqrs','ADMIN_INVENTARIO')).status,403);});
test('perfil propio sin modificación de rol',async()=>{const r=await request('/auth/profile','CLIENTE','PATCH',{name:'Nombre nuevo',lastName:'Prueba',role:'GERENTE_GENERAL'});assert.equal(r.status,200);assert.equal(r.body.data.role,'CLIENTE');assert.equal(r.body.data.name,'Nombre nuevo');assert.equal('password' in r.body.data,false);});
test('cambio de contraseña revoca el JWT anterior y permite login nuevo',async()=>{let r=await request('/auth/password','CLIENTE','PATCH',{currentPassword:'incorrecta',newPassword:'FortunaNueva*123'});assert.equal(r.status,400);r=await request('/auth/password','CLIENTE','PATCH',{currentPassword:'FortunaPrueba*123',newPassword:'FortunaNueva*123'});assert.equal(r.status,200);assert.equal((await request('/auth/renew-token','CLIENTE')).status,401);r=await request('/auth/login',null,'POST',{email:usersByRole.CLIENTE.email,password:'FortunaNueva*123'});assert.equal(r.status,200);assert.ok(r.body.token);});
test('registro público mínimo: dos cuentas sin documento, sin privilegios ni contraseña expuesta',async()=>{
 const original=UserModel.create;const created=[];UserModel.create=async data=>{const doc=new UserModel(data);await doc.validate();created.push(doc);return doc;};
 try{for(const email of ['nuevo1@example.com','nuevo2@example.com']){const r=await request('/auth/register',null,'POST',{email,password:'Fortuna123*'});assert.equal(r.status,201);assert.equal(r.body.data.role,'CLIENTE');assert.equal(r.body.data.documentNumber,undefined);assert.equal('password' in r.body.data,false);assert.ok(r.body.token);}assert.equal(created.length,2);}finally{UserModel.create=original;}
});
test('registro rechaza campos extra y entradas inválidas',async()=>{for(const body of [{email:'test@example.com',password:'Fortuna123*',role:'GERENTE_GENERAL'},{email:'test@example.com',password:'debil'},{email:'bad',password:'Fortuna123*'},{email:'x@dotacionesfortuna.ij',password:'Fortuna123*'},{email:{$ne:null},password:'Fortuna123*'}])assert.equal((await request('/auth/register',null,'POST',body)).status,400);});
test('documento requerido para personal; opcional para cliente',async()=>{const props={name:'Prueba',email:'test@example.com',password:'hash'};await new UserModel({...props,role:'CLIENTE'}).validate();await assert.rejects(new UserModel({...props,role:'EMPLEADO'}).validate(),e=>Boolean(e.errors.documentNumber));assert.ok(UserModel.schema.indexes().some(([key,opt])=>key.documentNumber===1&&opt.unique&&opt.partialFilterExpression));});
test('PQRS propia abierta: valida propietario, campos y permisos',async()=>{
 tokens.CLIENTE=generateToken({_id:usersByRole.CLIENTE._id,role:'CLIENTE',version:usersByRole.CLIENTE.tokenVersion});
 const originalUpdate=PqrsModel.findOneAndUpdate,originalDelete=PqrsModel.findOneAndDelete;const id=new Types.ObjectId();let filter;
 PqrsModel.findOneAndUpdate=async(f,u)=>{filter=f;return {...u.$set,_id:id};};PqrsModel.findOneAndDelete=async f=>{filter=f;return null;};
 try{const path=`/pqrs/my/${id}`;const body={tipo:'peticion',asunto:'Consulta',descripcion:'Descripción de prueba'};assert.equal((await request(path,'EMPLEADO','PATCH',body)).status,403);assert.equal((await request(path,'CLIENTE','PATCH',{...body,estado:'cerrado'})).status,400);assert.equal((await request(path,'CLIENTE','PATCH',body)).status,200);assert.equal(String(filter.usuario),String(usersByRole.CLIENTE._id));assert.equal(filter.estado,'abierto');assert.equal(filter.anonimo,false);assert.equal((await request(path,'CLIENTE','DELETE')).status,404);}finally{PqrsModel.findOneAndUpdate=originalUpdate;PqrsModel.findOneAndDelete=originalDelete;}
});
test('matriz de autorización: rutas de escritura y administración rechazan roles no permitidos',async()=>{
 const checks=[['/products','POST',['CLIENTE','EMPLEADO']],['/inventory/movements/entry','POST',['CLIENTE','EMPLEADO']],['/suppliers','GET',['CLIENTE','EMPLEADO']],['/users','POST',['CLIENTE','EMPLEADO','ADMIN_INVENTARIO']],['/orders','POST',['GERENTE_GENERAL','ADMIN_INVENTARIO','EMPLEADO']],['/orders','GET',['CLIENTE']],['/pqrs','GET',['CLIENTE','ADMIN_INVENTARIO']],['/cart','GET',['GERENTE_GENERAL','ADMIN_INVENTARIO','EMPLEADO']]];
 for(const [path,method,denied] of checks){assert.equal((await request(path,null,method,method==='POST'?{}:undefined)).status,401,`${method} ${path} invitado`);for(const role of denied)assert.equal((await request(path,role,method,method==='POST'?{}:undefined)).status,403,`${role} ${method} ${path}`);}
});

test('login rechaza selección de rol y valores no textuales',async()=>{for(const body of [{email:'test@example.com',password:'Fortuna123*',role:'GERENTE_GENERAL'},{email:{$ne:null},password:'Fortuna123*'}])assert.equal((await request('/auth/login',null,'POST',body)).status,400);});
