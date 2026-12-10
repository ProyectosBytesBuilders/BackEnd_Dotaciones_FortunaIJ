import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import User from '../models/user.model.js';
import Product from '../models/product.model.js';
import Supplier from '../models/supplier.model.js';
import Order from '../models/order.model.js';
import Cart from '../models/cart.model.js';
import Pqrs from '../models/pqrs.model.js';
import Movement from '../models/inventory-movement.model.js';

export const photos = Object.freeze(Object.fromEntries(Object.entries({
 '001':'camisa-empresarial','002':'pantalon-industrial','003':'chaqueta-reflectiva','005':'bata-medica','007':'camiseta-polo','008':'gorro-industrial','009':'delantal-impermeable','010':'uniforme-escolar','012':'sudadera-deportiva','013':'camisa-antifluido','014':'pijama-quirurgica'
}).map(([k,v])=>['PT-EX-'+k,`/assets/img/catalogo/${v}.webp`])));
const id = x => String(x?._id??x??'');
const slug = s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'');
const clean=s=>String(s??'').replace(/\s*\(DEMO(?: histórico)?\)/gi,'').replace(/\s+DEMO\b/gi,'').replace(/\s*Registro ficticio(?: histórico)?\.?/gi,'').trim();
const sample={sampleData:true};
const oldUser=r=>/^DEMO-(?:FI-(?:C\d+|QA|E\d+)|HIST-(?:C\d+|OPERADOR))$/.test(r.documentNumber??'')&&/@(?:historial\.)?fortuna-demo\.example$/i.test(r.email??'');
const normalizedUser=r=>r.sampleData===true&&/^FI-(?:H-)?(?:C\d+|QA|E\d+|OPERADOR)$/.test(r.documentNumber??'')&&/@clientes\.fortuna\.example$/i.test(r.email??'');
export function gmailMailbox(value){const email=String(value??'').trim().toLowerCase();if(!/^[a-z0-9.]+@gmail\.com$/.test(email))throw Error('Define PRESENTACION_GMAIL con un buzón Gmail propio, sin alias ni +.');return email.split('@')[0];}
const codeNew=s=>String(s??'').replace(/^DEMO-FI-(?=(?:\d{2}|M\d+|C\d+|QA|E\d+)$)/,'FI-').replace(/^DEMO-HIST-(?=(?:\d{2}|C\d+|OPERADOR)$)/,'FI-H-').replace(/^INS-DEMO-CORDONES$/,'INS-CORDONES');
const hash=s=>createHash('sha256').update(String(s)).digest('hex');
const notesByStatus={PENDIENTE:'Pedido recibido y registrado.',CONFIRMADO:'Disponibilidad y datos del pedido verificados.',EN_PREPARACION:'Preparación y revisión de los artículos.',ENVIADO:'Pedido preparado para despacho.',ENTREGADO:'Entrega registrada y pedido finalizado.',CANCELADO:'Cancelación registrada conforme a la solicitud.'};
const pqrsText={
 'cotizacion.de.uniformes':'Buen día. Solicito una cotización para dotar a nuestro equipo de trabajo. Agradezco información sobre tallas disponibles, precios por volumen y plazos de entrega.',
 'mas.tallas':'Me gustaría encontrar más opciones de tallas en las prendas del catálogo. Esto facilitaría la compra para equipos de trabajo con diferentes medidas.',
 'tiempo.de.respuesta':'Solicité información sobre una referencia y quisiera conocer el plazo estimado de respuesta. Agradezco su colaboración.',
 'revision.de.talla':'Solicito revisar la talla seleccionada y confirmar las medidas de la prenda antes de continuar con el pedido.',
 'personalizacion.de.bordado':'Quisiera consultar si ofrecen bordado de identificación empresarial y cuáles son las condiciones para solicitarlo.',
 'informacion.de.cuidado':'Sería útil incluir instrucciones de lavado y conservación para mantener las prendas en buenas condiciones.',
 'seguimiento.de.pedido':'Agradezco confirmar el estado actual de mi pedido y la fecha estimada de entrega.',
 'informacion.de.entrega':'Quisiera recibir información más clara acerca de los plazos de entrega y las condiciones del despacho.',
 'verificacion.de.referencia':'Solicito confirmar que la referencia y las características seleccionadas coincidan con las del pedido registrado.',
 'nuevos.colores':'Sugiero ampliar las opciones de color para facilitar la elección de dotaciones según la identidad de cada empresa.',
 'cotizacion.de.dotaciones':'Buenos días. Estamos interesados en adquirir dotaciones para nuestro personal. ¿Podrían orientarnos sobre referencias disponibles y condiciones de compra?',
 'seguimiento.de.entrega':'Por favor, agradecería una actualización sobre el despacho y la fecha estimada de recepción del pedido.',
 'consulta.de.tallas':'Necesito orientación para seleccionar la talla adecuada. ¿Disponen de una tabla de medidas para esta referencia?',
 'sugerencia.de.nuevos.colores':'Sería conveniente ampliar la variedad de colores disponibles en las prendas de trabajo.'
};
export function plan(rows,{gmail}={}){
 const mailbox=gmail?gmailMailbox(gmail):null;
 const result=[]; const add=(key,row,set,unset={})=>{const changes=Object.fromEntries(Object.entries(set).filter(([k,v])=>JSON.stringify(row[k])!==JSON.stringify(v)));if(Object.keys(changes).length||Object.keys(unset).length)result.push({key,id:row._id,set:changes,unset});};
 const users=new Map(), codes=new Map(), orders=new Map();
 const occupiedEmails=new Set(rows.users.map(r=>String(r.email).toLowerCase()));const occupiedDocs=new Set(rows.users.map(r=>r.documentNumber).filter(Boolean));
 for(const r of rows.users.filter(r=>oldUser(r)||(mailbox&&normalizedUser(r)))){
  const base=[slug(r.name),slug(r.lastName)].filter(Boolean).join('.')||'usuario';const address=n=>mailbox?`${mailbox}+fortuna.${base}${n>1?'.'+n:''}@gmail.com`:`${base}${n>1?'.'+n:''}@clientes.fortuna.example`;let email=address(1);let i=2;
  while(occupiedEmails.has(email))email=address(i++);
  occupiedEmails.add(email);const documentNumber=codeNew(r.documentNumber);if(documentNumber!==r.documentNumber&&occupiedDocs.has(documentNumber))throw Error(`Documento ocupado: ${documentNumber}`);occupiedDocs.add(documentNumber);
  users.set(id(r),{email,oldEmail:r.email,name:[r.name,r.lastName].filter(Boolean).join(' ')});
  add('users',r,{...sample,email,documentNumber,tokenVersion:(r.tokenVersion??0)+1},{resetTokenHash:'',resetTokenExpiresAt:'',resetRequestedAt:''});
 }
 const occupiedCodes=new Set(rows.products.map(r=>r.code));
 for(const r of rows.products){
  const set={};const code=codeNew(r.code);if(code!==r.code){if(occupiedCodes.has(code))throw Error(`Código ocupado: ${code}`);occupiedCodes.add(code);codes.set(r.code,code);Object.assign(set,sample,{code,name:clean(r.name),description:clean(r.description),location:'Bodega principal'});if(r.code==='INS-DEMO-CORDONES')set.description='Cordones textiles para calzado industrial.';if(r.kind==='MATERIAL'&&!set.description.replace(/Insumo ficticio de demostración/i,''))set.description='Insumo para confección y producción.';}
  const photo=r.kind==='TERMINADO'?(photos[r.code]||photos[r.productionRecipe?.sourceCode]):null;if(photo)set.image=photo;
  if(Object.keys(set).length)add('products',r,set);
 }
 const supplierNames=new Set(rows.suppliers.map(r=>r.name));
 for(const r of rows.suppliers){if(!/\bDEMO\b/i.test(r.name??'')&&!r.demoFields?.length)continue;const name=clean(r.name);if(name!==r.name&&supplierNames.has(name))throw Error(`Proveedor con nombre coincidente: ${name}`);supplierNames.add(name);const set={name,...(/\bDEMO\b/i.test(r.name??'')?sample:{})};if(r.demoFields?.includes('address')&&r.address)set.address=clean(r.address);if(r.demoFields?.includes('email')&&/@fortuna-demo\.example$/i.test(r.email??''))set.email=`${slug(name)}.${hash(id(r)).slice(0,6)}@proveedores.fortuna.example`;if(/^(Registro ficticio\. No contactar\.|FORTUNA-DEMO-HISTORICO-V1\. No contactar\.|Importado de Excel\. Datos de (?:contacto y NIT ficticios para demostración|identificación y contacto completados con información ficticia de demostración); no contactar\.)$/.test(r.notes??''))set.notes='Datos de contacto de práctica; no contactar sin verificar.';add('suppliers',r,set);}
 const occupiedOrders=new Set(rows.orders.map(r=>r.orderNumber));
 for(const r of rows.orders){const historical=/^DEMO-HIST-\d{6}-\d{3}$/.test(r.orderNumber??'');const seeded=historical||/^FORTUNA-DEMO-2026-V1\s*· pedido ficticio$/.test(r.notes??'');if(!seeded)continue;
  const number=historical?String(r.orderNumber).replace(/^DEMO-HIST-/,'PED-H-'):r.orderNumber;if(number!==r.orderNumber){if(occupiedOrders.has(number))throw Error(`Pedido ocupado: ${number}`);occupiedOrders.add(number);orders.set(r.orderNumber,number);}
  const customer=users.get(id(r.user));const address={...r.shippingAddress};const h=hash(id(r));if(/^0+$/.test(address.phone??''))address.phone=`000${h.slice(0,7).split('').map(c=>parseInt(c,16)%10).join('')}`;if(/fictici|DEMO/i.test(address.address??''))address.address=`Calle ${20+parseInt(h.slice(0,2),16)%70} # ${10+parseInt(h.slice(2,4),16)%70}-${10+parseInt(h.slice(4,6),16)%80}, Bogotá`;if(customer)address.receiverName=customer.name;address.details='Entrega de práctica; no despachar.';
  const shipping={...r.shipping};if(/DEMO/.test(shipping.carrier??''))shipping.carrier='Logística Horizonte';if(/DEMO/.test(shipping.trackingNumber??''))shipping.trackingNumber=`GH-${h.slice(0,10).toUpperCase()}`;
  const set={...sample,orderNumber:number,shippingAddress:address,notes:'Verificar las referencias y cantidades antes del despacho.',items:(r.items??[]).map(i=>({...i,name:clean(i.name),...(i.variant?{variant:{...i.variant,code:codeNew(i.variant.code)}}:{})})),statusHistory:(r.statusHistory??[]).map(i=>({...i,note: /fictici|simulaci[oó]n|DEMO/i.test(i.note??'')?(notesByStatus[i.status]??i.note):i.note}))};if(r.shipping)set.shipping=shipping;if(/fictici|DEMO/i.test(r.cancelReason??''))set.cancelReason='Solicitud de cancelación registrada.';add('orders',r,set);
 }
 for(const r of rows.pqrs){const old=/\bDEMO\b/i.test(r.asunto??'')&&/fictici|demostraci[oó]n/i.test(r.descripcion??'');const customer=users.get(id(r.usuario));const contact=customer&&!r.anonimo&&r.contactoEmail===customer.oldEmail?{contactoEmail:customer.email}:{};if(!old){if(r.sampleData&&Object.keys(contact).length)add('pqrs',r,contact);continue;}const asunto=clean(r.asunto);add('pqrs',r,{...sample,asunto,descripcion:pqrsText[slug(asunto)]??clean(r.descripcion),...contact});}
 for(const r of rows.carts){const items=(r.items??[]).map(i=>i.variant&&codes.has(i.variant.code)?{...i,variant:{...i.variant,code:codes.get(i.variant.code)}}:i);add('carts',r,{items});}
 for(const r of rows.movements){const ref=r.referenceDocument??'';const po=r.productionOrder??'';const next=orders.get(ref)??(/^DEMO-HIST-(?:APERTURA|REPOS-\d{4}-\d{2})$/.test(ref)?ref.replace(/^DEMO-HIST-/,'FI-H-'):ref==='FORTUNA-DEMO-2026-V1'?'FI-APERTURA-2026':ref==='DEMO-FICHAS-CORDONES-V1'?'FI-APERTURA-CORDONES':ref);const nextPo=orders.get(po)??po;if(next===ref&&nextPo===po)continue;let reason=r.reason??'';for(const [old,newValue] of orders)reason=reason.replaceAll(old,newValue);reason=reason.replace(/Abastecimiento ficticio/gi,'Abastecimiento de inventario').replace(/Venta ficticia histórica/gi,'Salida por pedido').replace(/Devolución ficticia por cancelación/gi,'Devolución por cancelación').replace(/Existencias ficticias de demostración/gi,'Registro de existencias iniciales').replace(/Existencias ficticias de cordones para la sustentación; no conteo físico\./gi,'Registro inicial de cordones.');add('movements',r,{...sample,referenceDocument:next,...(r.productionOrder?{productionOrder:nextPo}:{}),reason});}
 return result;
}
const models={users:User,products:Product,suppliers:Supplier,orders:Order,pqrs:Pqrs,carts:Cart,movements:Movement};
async function read(session){const rows={};for(const [k,m] of Object.entries(models))rows[k]=await m.collection.find({}, {session,projection:k==='users'?{name:1,lastName:1,email:1,documentNumber:1,tokenVersion:1,sampleData:1}:undefined}).toArray();return rows;}
async function main(){if(!process.env.URI_MONGO)throw Error('Falta URI_MONGO');const apply=process.argv.includes('--apply');const useGmail=process.argv.includes('--gmail');const gmail=useGmail?process.env.PRESENTACION_GMAIL:undefined;if(useGmail)gmailMailbox(gmail);await mongoose.connect(process.env.URI_MONGO,{autoIndex:false,autoCreate:false});console.log('Base de datos:',mongoose.connection.name);const session=await mongoose.startSession();try{let changes;await session.withTransaction(async()=>{changes=plan(await read(session),{gmail});if(!apply)return;for(const c of changes){const update={$set:c.set,...(Object.keys(c.unset).length?{$unset:c.unset}:{})};const r=await models[c.key].collection.updateOne({_id:c.id},update,{session});if(r.matchedCount!==1)throw Error('Registro no encontrado; operación revertida.');}});const counts={};for(const c of changes)counts[c.key]=(counts[c.key]??0)+1;console.log(apply?'ACTUALIZACIÓN CONFIRMADA':'VISTA PREVIA: sin modificaciones',counts);for(const c of changes.filter(c=>c.key==='users'))console.log('Cuenta ficticia:',c.set.email);console.log('Los datos de práctica siguen identificados internamente con sampleData. No se cambiaron contraseñas ni existencias.');}finally{await session.endSession();await mongoose.disconnect();}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
