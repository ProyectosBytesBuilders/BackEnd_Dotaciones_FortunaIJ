import { createHash } from 'node:crypto';
import { validNit, validPhone, validAddress } from './supplier-validation.helper.js';
const hash = key => createHash('sha256').update(String(key)).digest().readUInt32BE();
const people = ['Andrea Rojas','Felipe Salazar','Natalia Torres','Jorge Vargas','Sofía Mendoza','Camila Herrera','Daniel Castro','Lucía Morales','Mariana Reyes','Santiago Duarte','Valentina Méndez','Andrés Navarro'];
const emailValid = s => typeof s === 'string' && /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(s.trim());
const nitBase = s => String(s??'').split('-')[0];
const phoneKey = s => String(s??'').replace(/^\+57[ -]?/,'');
export function makeDemoSupplier(key, usedNits = new Set(), usedPhones = new Set()) {
    const h = hash(key); let base = 900000000 + h % 90000000;
    while (usedNits.has(String(base))) base = 900000000 + (base-900000000+1)%90000000;
    usedNits.add(String(base));
    const weights = [41,37,29,23,19,17,13,7,3];
    const rem = String(base).split('').reduce((sum,n,i)=>sum+Number(n)*weights[i],0)%11;
    let suffix = h % 10000, phone = `601000${String(suffix).padStart(4,'0')}`;
    while (usedPhones.has(phone)) { suffix = (suffix+1)%10000; if(suffix===h%10000) throw Error('Sin teléfonos de demostración disponibles'); phone=`601000${String(suffix).padStart(4,'0')}`; }
    usedPhones.add(phone);
    return {nit:`${base}-${rem<2?rem:11-rem}`,phone,address:`Calle ${10+h%80} # ${10+(h>>>8)%80}-${10+(h>>>16)%80}, Bogotá (DEMO)`,contactName:people[h%people.length],email:`proveedor-${createHash('sha256').update(String(key)).digest('hex').slice(0,16)}@fortuna-demo.example`};
}
export const DEMO_FIELDS = ['nit','phone','address','contactName','email'];
const placeholderAddress = s => !validAddress(s) || /^direcci[oó]n ficticia(?: de demostraci[oó]n)?[,]?\s*bogot[aá]$/i.test(s.trim());
export function planSupplierCompletion(rows) {
    const nits = new Set(rows.filter(r=>validNit(r.nit)).map(r=>nitBase(r.nit)));
    const phones = new Set(rows.filter(r=>validPhone(r.phone)).map(r=>phoneKey(r.phone)));
    return [...rows].sort((a,b)=>String(a._id).localeCompare(String(b._id))).flatMap(row=>{
        const fields = DEMO_FIELDS.filter(k => ({nit:()=>!validNit(row.nit),phone:()=>!validPhone(row.phone),address:()=>placeholderAddress(row.address),contactName:()=>typeof row.contactName!=='string'||row.contactName.trim().length<2,email:()=>!emailValid(row.email)})[k]());
        if (!fields.length) return [];
        const demo = makeDemoSupplier(`completion:${row._id}`,nits,phones);
        const patch = Object.fromEntries(fields.map(k=>[k,demo[k]]));
        if (row.notes === 'Importado de Excel. Teléfono 0000000 es marcador sin dato; no contactar. NIT y correo no suministrados.') patch.notes = 'Importado de Excel. Datos de identificación y contacto completados con información ficticia de demostración; no contactar.';
        patch.demoFields = [...new Set([...(row.demoFields||[]),...fields])];
        return [{id:row._id,name:row.name,patch}];
    });
}
