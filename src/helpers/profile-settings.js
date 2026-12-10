// Los datos de envío son privados y se guardan como una dirección preferida.
const limits = {receiverName:80, phone:16, address:150, city:60, department:60, details:150};
export function normalizeShipping(value) {
    if (value === null) return null;
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!Object.hasOwn(limits,k))) throw new Error('Datos de envío inválidos');
    const result = {};
    for (const [key,max] of Object.entries(limits)) {
        const raw = value[key] ?? (key==='details'?'':undefined);
        if (typeof raw !== 'string' || raw.trim().length > max || (key!=='details' && !raw.trim())) throw new Error(`Datos de envío inválidos: ${key}`);
        result[key] = raw.trim();
    }
    if (!/^\+?\d{7,15}$/.test(result.phone) || !/[1-9]/.test(result.phone)) throw new Error('Teléfono inválido');
    return result;
}
// Solo JPEG rasterizado, nunca SVG, HTML, URL externa ni archivos arbitrarios.
// Validación de formato y dimensiones; el navegador genera un JPEG nuevo.
export function normalizePhoto(value) {
    if (value === null) return null;
    if (typeof value !== 'string' || value.length > 350000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error('Foto inválida: usa una imagen JPEG de hasta 256 KiB');
    const encoded=value.slice('data:image/jpeg;base64,'.length), bytes=Buffer.from(encoded,'base64');
    if (bytes.length>256*1024 || bytes.length<20 || bytes.toString('base64')!==encoded || bytes[0]!==255 || bytes[1]!==216 || bytes.at(-2)!==255 || bytes.at(-1)!==217) throw new Error('Imagen JPEG inválida');
    let p=2, frame=false, scan=false;
    while(p<bytes.length-2) {
        if(bytes[p++]!==255) break;
        while(bytes[p]===255) p++;
        const marker=bytes[p++];
        if(p+2>bytes.length) break;
        const length=bytes.readUInt16BE(p);
        if(length<2 || p+length>bytes.length-2) break;
        if([0xc0,0xc1,0xc2].includes(marker)) {
            if(length<11) break;
            const height=bytes.readUInt16BE(p+3), width=bytes.readUInt16BE(p+5);
            if(!height || !width || height>512 || width>512) throw new Error('La foto debe tener máximo 512 × 512 píxeles');
            frame=true;
        }
        if(marker===0xda) {scan=length>=6 && p+length<bytes.length-2;break;}
        p+=length;
    }
    if(!frame || !scan) throw new Error('Imagen JPEG inválida');
    return value;
}
export function parseProfileSettings(body) {
    if (!body || typeof body!=='object' || Array.isArray(body) || !Object.keys(body).length || Object.keys(body).some(k=>!['profilePhoto','preferredShipping'].includes(k))) throw new Error('Solo se admite foto y dirección de envío propia');
    const result={};
    if(Object.hasOwn(body,'profilePhoto')) result.profilePhoto=normalizePhoto(body.profilePhoto);
    if(Object.hasOwn(body,'preferredShipping')) result.preferredShipping=normalizeShipping(body.preferredShipping);
    return result;
}
