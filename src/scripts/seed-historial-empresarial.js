// Datos de práctica aislados: no simula movimientos físicos, pagos ni correos.
import mongoose from 'mongoose';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import User from '../models/user.model.js';
import Product from '../models/product.model.js';
import Order from '../models/order.model.js';
import {ReturnRequest} from '../models/enterprise.model.js';
const prefix='PED-HE-';
const oid=key=>new mongoose.Types.ObjectId(createHash('sha256').update('fortuna-historial-v1:'+key).digest('hex').slice(0,24));
const day=86400000;
const reasons=['La talla recibida no se ajusta a las medidas requeridas.','Se solicitó una referencia diferente para el equipo de trabajo.','La prenda presenta una inconsistencia en sus acabados.','El color no corresponde a las necesidades del área.','Se requiere revisar el ajuste de la dotación entregada.'];
const notes={SOLICITADA:'Pendiente de revisión de la solicitud.',APROBADA:'Solicitud aprobada; pendiente de recepción.',RECHAZADA:'La revisión no acreditó el motivo informado.',RECIBIDA:'Recepción histórica simulada; sin reintegro de inventario.'};
export function buildHistory({now=new Date(),clients,products,actor}) {
 if(!clients.length||!products.length||!actor)throw Error('Se requieren clientes de muestra, productos terminados y un operador ficticio.');
 const local=new Date(+now-5*3600000), orders=[], returns=[];
 for(let m=0;m<12;m++){
  const month=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()-11+m,1));
  const ym=month.toISOString().slice(0,7).replace('-','');
  for(let j=0;j<25;j++){
   const deliveredAt=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth(),1+Math.floor(j*27/25),15+(j%5)));
   if(+deliveredAt>+now)continue;
   const n=m*25+j, orderNumber=`${prefix}${ym}-${String(j+1).padStart(3,'0')}`, channel=j%5===0?'PRESENCIAL':'WEB';
   const client=clients[(Number(ym)+j)%clients.length], product=products[(Number(ym)+j*7)%products.length];
   const quantity=1+(n%5), price=product.salePrice, total=price*quantity;
   const createdAt=new Date(+deliveredAt-(channel==='WEB'?4*day:3600000));
   const stages=channel==='WEB'?['PENDIENTE','CONFIRMADO','EN_PREPARACION','ENVIADO','ENTREGADO']:['PENDIENTE','CONFIRMADO','ENTREGADO'];
   const history=stages.map((status,i)=>({status,changedBy:i===0?client._id:actor._id,date:new Date(+createdAt+(+deliveredAt-+createdAt)*i/(stages.length-1)),note:'Registro histórico de práctica.'}));
   const row={_id:oid(orderNumber),orderNumber,sampleData:true,channel,user:client._id,items:[{product:product._id,name:product.name,price,quantity,subtotal:total}],shippingAddress:{receiverName:[client.name,client.lastName].filter(Boolean).join(' ').slice(0,80),phone:'0000000000',address:channel==='WEB'?'Dirección de práctica; no despachar':'Entrega presencial de práctica',city:'Bogotá',department:'Bogotá D.C.',details:'Datos ficticios de muestra.'},notes:'Registro histórico de práctica; sin pago ni despacho real.',total,status:'ENTREGADO',statusHistory:history,deliveredAt,createdAt,updatedAt:deliveredAt,...(channel==='WEB'?{shipping:{carrier:'Logística de práctica',trackingNumber:`HE-${ym}-${j+1}`,shippedAt:history[3].date}}:{})};
   orders.push(row);
   // Una solicitud por pedido, fechas posteriores a la entrega. 15 casos máximos por ventana.
   if((j===0|| (m>=9&&j===1)) && +deliveredAt+day<=+now){
    const created=new Date(+deliveredAt+day), options=['RECIBIDA','RECHAZADA','APROBADA','SOLICITADA'], status=options[(m+j)%4];
    const updated=new Date(Math.min(+now,+created+2*day));
    returns.push({_id:oid('return:'+orderNumber),order:row._id,user:client._id,reason:reasons[(m+j)%reasons.length],status,note:'[Muestra] '+notes[status],restocked:false,createdAt:created,updatedAt:status==='SOLICITADA'?created:updated,...(status!=='SOLICITADA'?{reviewedBy:actor._id}:{}),...(status==='RECIBIDA'?{receivedAt:updated}:{})});
   }
  }
 }
 return {orders,returns};
}
async function main(){
 if(!process.env.URI_MONGO)throw Error('Falta URI_MONGO en .env');
 const apply=process.argv.includes('--apply');
 await mongoose.connect(process.env.URI_MONGO,{autoIndex:false,autoCreate:false});
 const session=await mongoose.startSession();
 try{
  let result;
  await session.withTransaction(async()=>{
   const clients=await User.find({role:'CLIENTE',sampleData:true,status:true}).select('name lastName').sort({_id:1}).session(session).lean();
   const actor=await User.findOne({role:{$in:['EMPLEADO','ADMIN_INVENTARIO']},sampleData:true}).select('_id').sort({_id:1}).session(session).lean();
   const products=await Product.find({kind:'TERMINADO',status:true,salePrice:{$gt:0}}).select('name salePrice').sort({_id:1}).session(session).lean();
   const {orders,returns}=buildHistory({clients,products,actor});
   const existing=await Order.find({$or:[{orderNumber:{$in:orders.map(x=>x.orderNumber)}},{_id:{$in:orders.map(x=>x._id)}}]}).session(session).lean();
   const known=new Map(existing.map(x=>[x.orderNumber,x]));
   for(const x of existing)if(!x.sampleData||String(x._id)!==String(oid(x.orderNumber)))throw Error('Conflicto con pedido existente: '+x.orderNumber);
   const fresh=orders.filter(x=>!known.has(x.orderNumber));
   const originals=new Map(existing.map(x=>[String(x._id),x]));
   const already=await ReturnRequest.find({order:{$in:returns.map(x=>x.order)}}).select('order').session(session).lean();
   const seen=new Set(already.map(x=>String(x.order)));
   const newReturns=returns.filter(x=>!seen.has(String(x.order))).map(x=>({...x,user:originals.get(String(x.order))?.user??x.user}));
   for(const x of fresh)await new Order(x).validate();
   for(const x of newReturns)await new ReturnRequest(x).validate();
   if(apply){if(fresh.length)await Order.collection.insertMany(fresh,{session});if(newReturns.length)await ReturnRequest.collection.insertMany(newReturns,{session});}
   result={pedidosNuevos:fresh.length,devolucionesNuevas:newReturns.length,pedidosExistentes:existing.length,devolucionesExistentes:already.length,ventasPresenciales:fresh.filter(x=>x.channel==='PRESENCIAL').length,valorMuestra:fresh.reduce((n,x)=>n+x.total,0)};
  });
  console.log(apply?'IMPORTACIÓN CONFIRMADA':'VISTA PREVIA: sin modificaciones',result);
  console.log('Sin cambios de stock, Kardex, usuarios, precios ni correos. Activa Incluir datos de muestra en Reportes.');
 }finally{await session.endSession();await mongoose.disconnect();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
