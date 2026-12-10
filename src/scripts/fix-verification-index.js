import mongoose from 'mongoose';
import { Verification } from '../models/enterprise.model.js';

const apply = process.argv.includes('--apply');
const run = async () => {
    if (!process.env.URI_MONGO) throw new Error('URI_MONGO no configurada');
    await mongoose.connect(process.env.URI_MONGO, { autoIndex: false, autoCreate: false });
    const collection = mongoose.connection.db.collection(Verification.collection.name);
    const exists = await mongoose.connection.db.listCollections({ name: collection.collectionName }).hasNext();
    if (!exists) { console.log('Coleccion aun no existe. El servidor creara los indices correctos.'); return; }
    const indexes = await collection.indexes();
    const index = indexes.find(i => i.name === 'user_1');
    if (index && (Object.keys(index.key).length !== 1 || index.key.user !== 1)) throw new Error('Indice user_1 inesperado; no se realizaron cambios');
    const duplicates = await collection.aggregate([{ $group: { _id: '$user', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $limit: 1 }]).toArray();
    if (duplicates.length) throw new Error('Hay verificaciones duplicadas por usuario. No se eliminaron registros ni indices.');
    if (index?.unique === true) { console.log('Indice unico user_1 ya correcto.'); return; }
    console.log(index ? 'Indice user_1 no unico detectado.' : 'Indice user_1 ausente.');
    if (!apply) { console.log('Vista previa: ejecuta nuevamente con --apply y todos los servidores detenidos.'); return; }
    if (index) await collection.dropIndex('user_1');
    await collection.createIndex({ user: 1 }, { unique: true, name: 'user_1' });
    console.log('Indice unico user_1 corregido. No se eliminaron documentos.');
};
run().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
