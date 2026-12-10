import mongoose from 'mongoose';

import conexion from '../config/mongo.config.js';
import { generatePassword } from '../helpers/bcrypt.helpers.js';
import {
    isValidPassword,
    PASSWORD_MESSAGE
} from '../helpers/validators.helpers.js';
import { ROLES } from '../constants/roles.js';

const {
    SEED_GERENTE_EMAIL: email,
    SEED_GERENTE_PASSWORD: password
} = process.env;

const run = async () => {
    if (!email || !password) {
        throw new Error(
            'Define SEED_GERENTE_EMAIL y SEED_GERENTE_PASSWORD en el .env'
        );
    }

    if (!isValidPassword(password)) {
        throw new Error(PASSWORD_MESSAGE);
    }

    await conexion();

    const users = mongoose.connection.collection('users');

    const gerente = await users.findOne({
        email: email.trim().toLowerCase(),
        role: ROLES.GERENTE_GENERAL
    });

    if (!gerente) {
        throw new Error(
            'No se encontro un gerente general con ese correo.'
        );
    }

    if (gerente.status !== true) {
        throw new Error(
            'La cuenta del gerente general esta desactivada.'
        );
    }

    const result = await users.updateOne(
        {
            _id: gerente._id,
            role: ROLES.GERENTE_GENERAL,
            status: true
        },
        {
            $set: {
                password: await generatePassword(password),
                updatedAt: new Date()
            }
        }
    );

    if (result.modifiedCount !== 1) {
        throw new Error(
            'No se pudo actualizar la contraseña.'
        );
    }

    console.log('========================================');
    console.log('CONTRASEÑA ACTUALIZADA CORRECTAMENTE');
    console.log(`Usuario: ${gerente.email}`);
    console.log(`Rol: ${gerente.role}`);
    console.log('========================================');
};

run()
    .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect();
    });