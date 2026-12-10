import { makeDemoSupplier, DEMO_FIELDS } from '../helpers/supplier-demo.helper.js';
// Importación independiente: solo inserta datos ficticios, sin modificar registros existentes.
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import User from '../models/user.model.js';
import Supplier from '../models/supplier.model.js';
import Product from '../models/product.model.js';
import Movement from '../models/inventory-movement.model.js';
import Order from '../models/order.model.js';
import Pqrs from '../models/pqrs.model.js';
import { variantSnapshot } from '../constants/customization.js';

export const BATCH = 'FORTUNA-DEMO-HISTORICO-V1';
const prefix = 'DEMO-HIST-';
const domain = 'historial.fortuna-demo.example';
const names = [['Gabriela','Navarro'],['Julián','Méndez'],['Sofía','Cortés'],['Emilio','Rincón'],['Martina','Duarte'],['Felipe','Ospina'],['Natalia','Reyes'],['Tomás','Arias']];
const counts = [2,3,4,2,5,3,4,3,5,4,3,5];
const source = JSON.parse(await readFile(new URL('../data/productos-originales.json', import.meta.url), 'utf8')).products;
const models = { users: User, suppliers: Supplier, products: Product, orders: Order, movements: Movement, pqrs: Pqrs };
const id = () => new mongoose.Types.ObjectId();
// Bogotá UTC-5, sin horario de verano; fechas al mediodía local.
const date = (year, month, day) => new Date(Date.UTC(year, month, day, 17));
const key = d => d.toISOString().slice(0,7);
export function completeMonths(now = new Date()) {
    const local = new Date(now.getTime() - 5 * 3600000);
    return Array.from({length:12}, (_, i) => date(local.getUTCFullYear(), local.getUTCMonth()-12+i, 1));
}
export function buildHistory({ now = new Date(), managerId, passwordHashes }) {
    const months = completeMonths(now);
    const opening = months[0];
    const data = Object.fromEntries(Object.keys(models).map(k => [k, []]));
    const timestamp = (createdAt, updatedAt = createdAt) => ({createdAt, updatedAt});
    const at = (month, day) => date(month.getUTCFullYear(), month.getUTCMonth(), day);
    const actor = {_id:id(), name:'Esteban', lastName:'Molina', email:`operador@${domain}`, documentType:'CC', documentNumber:`${prefix}OPERADOR`, role:'ADMIN_INVENTARIO', status:false, createdBy:managerId, password:passwordHashes[8], ...timestamp(opening)};
    data.users.push(...names.map(([name,lastName],i) => ({_id:id(), name,lastName, email:`cliente${i+1}@${domain}`, documentType:'CC', documentNumber:`${prefix}C${i+1}`, role:'CLIENTE', status:true, password:passwordHashes[i], createdBy:managerId, ...timestamp(opening)})), actor);
    const supplierNames = ['Confecciones Brújula (DEMO histórico)','Protección Cenit (DEMO histórico)'];
    data.suppliers.push(...supplierNames.map((name,i) => ({_id:id(),name,...makeDemoSupplier(`historico:${name}`),contactName:['Claudia Vélez','Ricardo Peña'][i],demoFields:DEMO_FIELDS,suppliedMaterials:i===0?['Drill','Poliéster']:['Botas','Cascos'],notes:`${BATCH}. No contactar.`,createdBy:managerId,...timestamp(opening)})));
    for(let i=0;i<4;i++) {
        const original=source[i];
        data.products.push({_id:id(),code:`${prefix}${String(i+1).padStart(2,'0')}`,name:`${original.name} (DEMO histórico)`,description:`${original.description.slice(0,320)} Registro ficticio histórico.`,category:original.category,material:original.material,color:original.color,size:original.size,unit:original.unit,kind:'TERMINADO',salePrice:original.salePrice,unitPrice:Math.round(original.salePrice*.55),minStock:5,stock:0,image:original.image,location:'Bodega DEMO histórica',supplier:data.suppliers[i<2?0:1]._id,status:true,createdBy:managerId,...timestamp(opening)});
    }
    function movement(p,type,quantity,when,reference,reason,performedBy=actor._id) {
        const previousStock=p.stock;
        p.stock += type==='ENTRADA'?quantity:-quantity;
        if(p.stock<0) throw Error(`Stock histórico insuficiente: ${p.code}`);
        if(type==='ENTRADA' && reason==='Abastecimiento ficticio') p.lastEntryAt=when;
        p.updatedAt=when;
        data.movements.push({_id:id(),product:p._id,type,quantity,previousStock,newStock:p.stock,unitCost:p.unitPrice,supplier:type==='ENTRADA' && reason==='Abastecimiento ficticio'?p.supplier:null,referenceDocument:reference,reason,performedBy,...timestamp(when)});
    }
    for(const p of data.products) movement(p,'ENTRADA',40,opening,`${prefix}APERTURA`,'Abastecimiento ficticio');
    const monthly=[];
    let seq=0;
    for(const [m,month] of months.entries()) {
        const monthKey=key(month);
        if(m===4||m===8) for(const p of data.products) movement(p,'ENTRADA',20,month,`${prefix}REPOS-${monthKey}`,'Abastecimiento ficticio');
        let total=0;
        // Los pedidos se procesan cronológicamente; las entregas ocurren dentro del mismo mes.
        for(let j=0;j<counts[m]+(m%3===2?1:0);j++) {
            const cancelled=j===counts[m];
            const p=data.products[seq%data.products.length], client=data.users[seq%names.length];
            const quantity=1+(seq*7+m)%5;
            const createdAt=at(month,2+j*3), confirmed=at(month,3+j*3), prepared=at(month,4+j*3), shipped=at(month,5+j*3), delivered=at(month,7+j*3);
            const orderNumber=`${prefix}${monthKey.replace('-','')}-${String(++seq).padStart(3,'0')}`;
            const history=[{status:'PENDIENTE',changedBy:client._id,note:'Pedido ficticio histórico',date:createdAt},{status:'CONFIRMADO',changedBy:actor._id,note:'Confirmación ficticia',date:confirmed}];
            const status=cancelled?'CANCELADO':'ENTREGADO';
            if(cancelled) history.push({status,changedBy:actor._id,note:'Cancelación ficticia solicitada por cliente',date:prepared});
            else history.push({status:'EN_PREPARACION',changedBy:actor._id,note:'Preparación ficticia',date:prepared},{status:'ENVIADO',changedBy:actor._id,note:'Despacho ficticio',date:shipped},{status,changedBy:actor._id,note:'Entrega ficticia',date:delivered});
            const amount=p.salePrice*quantity;
            const order={_id:id(),orderNumber,user:client._id,items:[{product:p._id,variant:variantSnapshot(p),name:p.name,price:p.salePrice,quantity,subtotal:amount}],shippingAddress:{receiverName:`${client.name} ${client.lastName}`,phone:'0000000000',address:'Dirección ficticia de demostración',city:'Bogotá',department:'Bogotá D.C.',details:'No realizar envío real'},notes:`${BATCH}. Pedido ficticio, sin pago real.`,total:amount,status,statusHistory:history,...timestamp(createdAt,cancelled?prepared:delivered)};
            if(cancelled){order.cancelReason='Cancelación ficticia';order.cancelledAt=prepared;}
            else {order.shipping={carrier:'Transportadora DEMO',trackingNumber:`${prefix}GUIA-${seq}`,shippedAt:shipped};order.deliveredAt=delivered;total+=amount;}
            data.orders.push(order);
            movement(p,'SALIDA',quantity,createdAt,orderNumber,'Venta ficticia histórica',client._id);
            if(cancelled) movement(p,'ENTRADA',quantity,prepared,orderNumber,'Devolución ficticia por cancelación');
        }
        const c=data.users[m%names.length];
        const subjects=['Cotización de dotaciones','Seguimiento de entrega','Consulta de tallas','Sugerencia de nuevos colores'];
        const pqrsDate=at(month,23);
        data.pqrs.push({_id:id(),tipo:['peticion','reclamo','peticion','sugerencia'][m%4],asunto:`${subjects[m%4]} (DEMO histórico)`,descripcion:'Solicitud ficticia para ilustrar el historial de atención. No requiere gestión real.',usuario:c._id,contactoNombre:`${c.name} ${c.lastName}`,contactoEmail:c.email,area:'Servicio al cliente',anonimo:false,fecha:pqrsDate,estado:m%2?'cerrado':'resuelto',...timestamp(pqrsDate,at(month,25))});
        monthly.push({mes:monthKey,entregados:counts[m],totalCOP:total});
    }
    return {data,monthly};
}

export async function importHistory({apply=false, now=new Date()}={}) {
    if(!process.env.URI_MONGO) throw Error('Falta URI_MONGO en .env');
    await mongoose.connect(process.env.URI_MONGO,{autoCreate:false,autoIndex:false});
    try {
        const manager=await User.findOne({email:process.env.SEED_GERENTE_EMAIL?.trim().toLowerCase(),role:'GERENTE_GENERAL',status:true});
        if(!manager) throw Error('Configura SEED_GERENTE_EMAIL con un gerente activo.');
        const marker=mongoose.connection.collection('demo_batches');
        console.log(`Base de datos: ${mongoose.connection.name}`);
        const already=await marker.findOne({_id:BATCH});
        if(already){console.log('Lote histórico ya aplicado. No se modificó nada.');return already.report;}
        const passwordHashes=apply?await Promise.all(Array.from({length:9},()=>bcrypt.hash(randomBytes(32).toString('base64url'),10))):Array(9).fill('PREVIEW-NO-PERSISTIR');
        const {data,monthly}=buildHistory({now,managerId:manager._id,passwordHashes});
        // Validar todos los documentos antes de abrir una transacción.
        for(const [group,Model] of Object.entries(models)) for(const doc of data[group]) await new Model(doc).validate();
        const report={...Object.fromEntries(Object.entries(data).map(([k,v])=>[k,v.length])),entregados:data.orders.filter(o=>o.status==='ENTREGADO').length,cancelados:data.orders.filter(o=>o.status==='CANCELADO').length,totalCOP:monthly.reduce((s,m)=>s+m.totalCOP,0),monthly};
        console.table(monthly); console.log(JSON.stringify(report,null,2));
        if(!apply){console.log('VISTA PREVIA: no se escribieron documentos.');return report;}
        // Este parche se aplica después del lote DEMO anterior; sus colecciones e índices ya existen.
        const session=await mongoose.startSession();
        try {
            await session.withTransaction(async()=>{
                await marker.insertOne({_id:BATCH,createdAt:new Date(),description:'Historial ficticio; no corresponde a ventas ni pagos reales',report},{session});
                // Si hay identificadores previos sin marcador, se aborta todo. No se sobrescribe nada.
                for(const [Model,filter] of [[User,{email:{$regex:'@historial\\.fortuna-demo\\.example$'}}],[Supplier,{nit:/^DEMO-HIST-/}],[Supplier,{name:{$in:['Confecciones Brújula (DEMO histórico)','Protección Cenit (DEMO histórico)']}}],[Product,{code:/^DEMO-HIST-/}],[Order,{orderNumber:/^DEMO-HIST-/}]]) {
                    if(await Model.exists(filter).session(session)) throw Error('Identificadores históricos ya existentes sin marcador. No se modifica nada.');
                }
                for(const [group,Model] of Object.entries(models)) await Model.insertMany(data[group],{session,ordered:true,timestamps:false});
            });
        } finally {await session.endSession();}
        console.log('LOTE HISTÓRICO CONFIRMADO. No se modificaron los registros anteriores.');
        return report;
    } finally {await mongoose.disconnect();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
    try {await importHistory({apply:process.argv.includes('--apply')});}
    catch(error){console.error('Importación no completada:',error.message);process.exitCode=1;}
}
