import mongoose from 'mongoose';
import conexion from '../config/mongo.config.js';
import UserModel from '../models/user.model.js';
try {
    mongoose.set('autoIndex', false);
    await conexion();
    const col = UserModel.collection;
    try { await UserModel.createCollection(); } catch(e) { if (e.code !== 48) throw e; }
    const indexes = await col.indexes();
    await col.createIndex({documentNumber:1},{name:'documentNumber_real_unique',unique:true,partialFilterExpression:{documentNumber:{$type:'string'}}});
    for (const index of indexes) {
        if (index.name !== 'documentNumber_real_unique' && index.unique && Object.keys(index.key).length === 1 && index.key.documentNumber === 1 && !index.partialFilterExpression && !index.sparse) await col.dropIndex(index.name);
    }
    console.log('Índice de documentos actualizado; no se borraron usuarios.');
} catch(e) { console.error('Migración no completada:',e.message); process.exitCode=1; }
finally { await mongoose.disconnect(); }
