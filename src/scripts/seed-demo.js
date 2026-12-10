import { makeDemoSupplier, DEMO_FIELDS } from '../helpers/supplier-demo.helper.js';
// Datos 100% ficticios, separados por código y correo. Sin --apply no se escribe.
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import User from '../models/user.model.js';
import Supplier from '../models/supplier.model.js';
import Product from '../models/product.model.js';
import Movement from '../models/inventory-movement.model.js';
import Cart from '../models/cart.model.js';
import Order from '../models/order.model.js';
import Pqrs from '../models/pqrs.model.js';
import {dbCreateOrderFromCart,dbChangeOrderStatus} from '../services/orders.services.js';
import {variantSnapshot} from '../constants/customization.js';
const batch='FORTUNA-DEMO-2026-V1';
const domain='fortuna-demo.example'; // Dominio reservado; no se envía correo.
const names=[['Valentina','Rojas'],['Mateo','Salazar'],['Camila','Torres'],['Santiago','Vargas'],['Isabella','Mendoza'],['Daniel','Castro'],['Mariana','Herrera'],['Sebastián','Morales'],['Lucía','Ramírez'],['Nicolás','Cárdenas'],['Paula','Jiménez'],['Andrés','Beltrán']];
const staff=[['Diana','Paredes','ADMIN_INVENTARIO'],['Carlos','Mejía','EMPLEADO'],['Laura','Quintero','EMPLEADO']];
const supplierData=[['Textiles Horizonte DEMO','Andrea','Drill,Algodón'],['Hilos Andinos DEMO','Felipe','Hilo poliéster,Bordados'],['Seguridad Prisma DEMO','Natalia','Cascos,Gafas'],['Calzado Roble DEMO','Jorge','Botas,Cuero'],['Insumos Aurora DEMO','Sofía','Cremalleras,Reflectivos']];
const materialData=[['Drill azul','TELAS','Drill','Azul','METRO',90,12000],['Hilo poliéster blanco','HILOS','Poliéster','Blanco','ROLLO',25,6000],['Cinta reflectiva','INSUMOS','Poliéster reflectivo','Gris','METRO',45,4500],['Cremallera industrial','INSUMOS','Nylon','Negro','UNIDAD',60,2200]];
const tickets=[['peticion','Cotización de uniformes','Solicito una cotización de uniformes para el equipo de trabajo.'],['sugerencia','Más tallas','Sería útil incluir más tallas en el catálogo de dotaciones.'],['queja','Tiempo de respuesta','Quisiera conocer el tiempo estimado de respuesta a mi solicitud.'],['reclamo','Revisión de talla','Solicito revisar la talla indicada en el pedido de demostración.'],['peticion','Personalización de bordado','Necesito conocer las opciones de bordado de texto para una dotación.'],['sugerencia','Información de cuidado','Sugiero incluir recomendaciones de lavado y cuidado de las prendas.'],['peticion','Seguimiento de pedido','Solicito información del estado de preparación de mi pedido.'],['queja','Información de entrega','La fecha estimada de entrega no estaba clara al realizar el pedido.'],['reclamo','Verificación de referencia','Solicito verificar la referencia de producto indicada en mi pedido.'],['sugerencia','Nuevos colores','Sugiero ampliar las referencias de color de las dotaciones.']];
const originals=JSON.parse(await readFile(new URL('../data/productos-originales.json',import.meta.url),'utf8')).products;
const apply=process.argv.includes('--apply');
const models=[User,Supplier,Product,Movement,Cart,Order,Pqrs];
async function create(Model, data, session){return (await Model.create([data],{session}))[0];}
async function main(){
 if(!process.env.URI_MONGO)throw Error('Falta URI_MONGO en .env');
 await mongoose.connect(process.env.URI_MONGO,{autoCreate:false,autoIndex:false});
 const manager=await User.findOne({email:process.env.SEED_GERENTE_EMAIL?.trim().toLowerCase(),role:'GERENTE_GENERAL',status:true});
 if(!manager)throw Error('Configura SEED_GERENTE_EMAIL con el correo de un gerente activo.');
 const marker=mongoose.connection.collection('demo_batches');
 console.log(`Base de datos: ${mongoose.connection.name}`);
 if(await marker.findOne({_id:batch})){console.log('Este lote DEMO ya fue aplicado. No se cambia ningún dato ni stock.');return;}
 console.log('Lote: 13 clientes (incluye cuenta de prueba), 3 empleados de demostración inactivos, 5 proveedores, 10 terminados, 4 materiales, 12 pedidos, 10 PQRS, 3 carritos con artículos.');
 if(!apply){console.log('VISTA PREVIA: no se escribieron documentos. Usa --apply después de revisar la base de datos.');return;}
 const password=process.env.DEMO_CLIENT_PASSWORD;
 if(!password||password.length<12||password.length>50||Buffer.byteLength(password)>72||!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S+$/.test(password))throw Error('Define DEMO_CLIENT_PASSWORD (12–50 caracteres, mayúscula, minúscula, número y símbolo, sin espacios).');
 // Colisiones abortan; no se reutilizan cuentas ni referencias existentes.
 if(await User.exists({email:{$regex:'@fortuna-demo\\.example$'}})||await Product.exists({code:/^DEMO-FI-/})||await Supplier.exists({nit:/^DEMO-FI-/})||await Supplier.exists({name:{$in:supplierData.map(s=>s[0])}}))throw Error('Ya existen identificadores DEMO sin marcador de lote. No se modifica nada; revisa los registros.');
 // Garantizar colecciones e índices antes de abrir transacción (sin borrar datos).
 for(const Model of models){await Model.createCollection();await Model.createIndexes();}
 try {await mongoose.connection.createCollection('demo_batches');} catch(e) {if(e.code!==48)throw e;}
 const hashes=await Promise.all([...Array(names.length+staff.length)].map(()=>bcrypt.hash(randomBytes(32).toString('base64url'),10)));
 const qaHash=await bcrypt.hash(password,10);
 const session=await mongoose.startSession();
 let report;
 try{await session.withTransaction(async()=>{
  await marker.insertOne({_id:batch,createdAt:new Date(),description:'Datos ficticios para sustentación'}, {session});
  const clients=[];const suppliers=[];const products=[];
  for(let i=0;i<names.length;i++){const [name,lastName]=names[i];clients.push(await create(User,{name,lastName,email:`cliente${String(i+1).padStart(2,'0')}@${domain}`,documentType:'CC',documentNumber:`DEMO-FI-C${i+1}`,password:hashes[i],role:'CLIENTE',createdBy:manager._id},session));}
  const qa=await create(User,{name:'Juliana',lastName:'Acosta',email:`prueba.stock@${domain}`,documentType:'CC',documentNumber:'DEMO-FI-QA',password:qaHash,role:'CLIENTE',createdBy:manager._id},session);
  for(let i=0;i<staff.length;i++){const [name,lastName,role]=staff[i];await create(User,{name,lastName,email:`personal${i+1}@${domain}`,documentType:'CC',documentNumber:`DEMO-FI-E${i+1}`,password:hashes[names.length+i],role,status:false,createdBy:manager._id},session);}
  for(let i=0;i<supplierData.length;i++){const [name,contactName,materials]=supplierData[i];suppliers.push(await create(Supplier,{name,...makeDemoSupplier(`seed-demo:${name}`),contactName,demoFields:DEMO_FIELDS,suppliedMaterials:materials.split(','),notes:'Registro ficticio. No contactar.',createdBy:manager._id},session));}
  const initial=async(data,stock,i)=>{const supplier=suppliers[i%suppliers.length];const p=await create(Product,{...data,stock,supplier:supplier._id,createdBy:manager._id,lastEntryAt:new Date(),location:'Bodega DEMO'},session);await create(Movement,{product:p._id,type:'ENTRADA',quantity:stock,previousStock:0,newStock:stock,unitCost:p.unitPrice,supplier:supplier._id,referenceDocument:batch,reason:'Existencias ficticias de demostración',performedBy:manager._id},session);return p;};
  for(let i=0;i<originals.length;i++){const o=originals[i];products.push(await initial({code:`DEMO-FI-${String(i+1).padStart(2,'0')}`,name:`${o.name} (DEMO)`,description:`${o.description.slice(0,345)} Registro ficticio.`,category:o.category,material:o.material,color:o.color,size:o.size,unit:o.unit,kind:'TERMINADO',salePrice:o.salePrice,unitPrice:Math.round(o.salePrice*.55),minStock:5,image:o.image},i===9?2:i===7?5:25+i*2,i));}
  for(let i=0;i<materialData.length;i++){const [name,category,material,color,unit,stock,unitPrice]=materialData[i];await initial({code:`DEMO-FI-M${i+1}`,name:`${name} (DEMO)`,description:'Insumo ficticio de demostración',category,material,color,unit,kind:'MATERIAL',salePrice:0,unitPrice,minStock:8},stock,i);}
  const statusPaths=[[],['CONFIRMADO'],['CONFIRMADO','EN_PREPARACION'],['CONFIRMADO','EN_PREPARACION','ENVIADO'],['CONFIRMADO','EN_PREPARACION','ENVIADO','ENTREGADO'],['CANCELADO']];
  let orderCount=0;
  for(let i=0;i<clients.length;i++){
   const client=clients[i],p=products[i%products.length],quantity=i===9?2:1+i%3;
   await create(Cart,{user:client._id,items:[{product:p._id,quantity,variant:variantSnapshot(p)}]},session);
   const order=await dbCreateOrderFromCart(client,{shippingAddress:{receiverName:`${client.name} ${client.lastName}`,phone:'0000000000',address:`Dirección ficticia DEMO ${i+1}`,city:'Bogotá',department:'Bogotá D.C.',details:'No realizar envío real'},notes:`${batch} · pedido ficticio`},session);
   for(const status of statusPaths[i%6]) await dbChangeOrderStatus(order._id,status,manager._id,{note:'Simulación de estado para sustentación',carrier:'Transportadora DEMO',trackingNumber:`DEMO-GUIA-${i+1}`},session);
   orderCount++;
  }
  // Carritos de clientes de demostración, sin afectar stock hasta comprar.
  for(let i=0;i<3;i++){const p=products[i+3];await Cart.updateOne({user:clients[i]._id},{$set:{items:[{product:p._id,quantity:1,variant:variantSnapshot(p)}]}},{session,runValidators:true});}
  for(let i=0;i<tickets.length;i++){const [tipo,asunto,descripcion]=tickets[i],c=clients[i];await create(Pqrs,{tipo,asunto:`${asunto} (DEMO)`,descripcion:`${descripcion} Registro ficticio.`,estado:['abierto','en_revision','resuelto','cerrado'][i%4],anonimo:i===9,usuario:i===9?null:c._id,contactoNombre:i===9?'':`${c.name} ${c.lastName}`,contactoEmail:i===9?'':c.email,area:'Servicio al cliente'},session);}
  report={clientes:clients.length+1,personalInactivo:staff.length,proveedores:suppliers.length,terminados:products.length,materiales:materialData.length,pedidos:orderCount,pqrs:tickets.length,carritosConArticulos:3,cuentaPrueba:qa.email};
  await marker.updateOne({_id:batch},{$set:{report}},{session});
 });}finally{await session.endSession();}
 console.log('LOTE DEMO CONFIRMADO',JSON.stringify(report,null,2));
}
try{await main();}catch(e){console.error('Importación no confirmada:',e.message);process.exitCode=1;}finally{await mongoose.disconnect();}
