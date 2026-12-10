// Crea productos de PRUEBA para probar catálogo, carrito y pedidos con Bruno.
// Requisito: haber creado antes el gerente con  npm run seed:gerente
// Uso:  npm run seed:productos     (es seguro repetirlo: no duplica productos con el mismo código)
import mongoose from 'mongoose';

import conexion from '../config/mongo.config.js';
import ProductModel from '../models/product.model.js';
import { dbGetUserByEmail } from '../services/users.services.js';

const { SEED_GERENTE_EMAIL: gerenteEmail } = process.env;

const PRODUCTOS_PRUEBA = [
    { code: 'CAM-AZ-M', name: 'Camisa Dril Azul', category: 'CAMISAS', material: 'Dril', color: 'Azul', size: 'M', unit: 'UNIDAD', stock: 40, minStock: 8, unitPrice: 55000 },
    { code: 'CAM-AZ-L', name: 'Camisa Dril Azul', category: 'CAMISAS', material: 'Dril', color: 'Azul', size: 'L', unit: 'UNIDAD', stock: 30, minStock: 8, unitPrice: 55000 },
    { code: 'JEA-NG-32', name: 'Jean Industrial Negro', category: 'JEANS', material: 'Denim', color: 'Negro', size: '32', unit: 'UNIDAD', stock: 25, minStock: 5, unitPrice: 89000 },
    { code: 'OVE-GR-L', name: 'Overol Gris Mecánico', category: 'OVEROLES', material: 'Gabardina', color: 'Gris', size: 'L', unit: 'UNIDAD', stock: 15, minStock: 4, unitPrice: 120000 },
    { code: 'BOT-NG-40', name: 'Bota de Seguridad Punta de Acero', category: 'BOTAS', material: 'Cuero', color: 'Negro', size: '40', unit: 'PAR', stock: 12, minStock: 3, unitPrice: 165000 },
    { code: 'CHA-AZ-M', name: 'Chaqueta Corporativa', category: 'CHAQUETAS', material: 'Poliéster', color: 'Azul', size: 'M', unit: 'UNIDAD', stock: 3, minStock: 5, unitPrice: 98000 },
    { code: 'TEL-DRIL-AZ', name: 'Rollo de Tela Dril Azul', category: 'TELAS', material: 'Dril', color: 'Azul', size: 'N/A', unit: 'ROLLO', stock: 10, minStock: 2, unitPrice: 450000 },
    { code: 'HIL-BL-500', name: 'Hilo Blanco 500 m', category: 'HILOS', material: 'Poliéster', color: 'Blanco', size: 'N/A', unit: 'UNIDAD', stock: 0, minStock: 10, unitPrice: 6500 }
];

const run = async () => {
    if ( ! gerenteEmail ) {
        console.error( 'Define SEED_GERENTE_EMAIL en el .env (el mismo correo usado en seed:gerente)' );
        process.exit( 1 );
    }

    await conexion();

    const gerente = await dbGetUserByEmail( gerenteEmail.toLowerCase() );

    if ( ! gerente ) {
        console.error( 'No existe el gerente. Ejecuta primero:  npm run seed:gerente' );
        await mongoose.disconnect();
        process.exit( 1 );
    }

    let creados = 0;

    for ( const producto of PRODUCTOS_PRUEBA ) {
        const existe = await ProductModel.findOne({ code: producto.code });

        if ( existe ) continue;

        const terminado = !['TELAS','HILOS','INSUMOS'].includes(producto.category);
        await ProductModel.create({ ...producto, kind: terminado ? 'TERMINADO' : 'MATERIAL', salePrice: terminado ? producto.unitPrice : 0, createdBy: gerente._id });
        creados++;
    }

    console.log( `Productos de prueba creados: ${ creados } (ya existían: ${ PRODUCTOS_PRUEBA.length - creados })` );

    await mongoose.disconnect();
}

run().catch( ( error ) => {
    console.error( error );
    process.exit( 1 );
});
