import mongoose from 'mongoose';
import Product from '../models/product.model.js';
import {buildPriceSamples,sampleCollection} from '../services/price-history.services.js';
const apply=process.argv.includes('--apply');
try {
    if (!process.env.URI_MONGO) throw Error('URI_MONGO no configurada');
    await mongoose.connect(process.env.URI_MONGO,{autoIndex:false,autoCreate:false});
    const products=await Product.collection.find({kind:'TERMINADO',status:true,salePrice:{$gt:0}},{projection:{salePrice:1,priceHistory:1,code:1}}).toArray();
    const rows=buildPriceSamples(products);
    console.log(`Referencias: ${products.length}. Registros de muestra previstos: ${rows.length}.`);
    if(apply && rows.length){
        const result=await mongoose.connection.collection(sampleCollection).bulkWrite(rows.map(row=>({updateOne:{filter:{_id:row._id},update:{$setOnInsert:row},upsert:true}})),{ordered:false});
        console.log(`Insertados: ${result.upsertedCount}. Existentes: ${result.matchedCount}.`);
    }else console.log('Sin escrituras. Utiliza --apply para importar.');
} catch(e){console.error('No se completó la importación:',e.message);process.exitCode=1;} finally {await mongoose.disconnect();}
