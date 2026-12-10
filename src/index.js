import OrderModel from './models/order.model.js';
import {Favorite,NotificationRead,ReturnRequest,AuditEvent,Verification,ActiveSession,MailOutbox} from './models/enterprise.model.js';
import {processMail} from './services/enterprise-mail.js';
import conexion from './config/mongo.config.js';
import { createApp } from './app.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    console.error('JWT_SECRET es obligatorio y debe tener al menos 32 caracteres.');
    process.exit(1);
}

const port = Number(process.env.PORT) || 3000;
const app = createApp();

const start = async () => {
    try {
        await conexion();
        // Los índices únicos de sesiones, devoluciones y venta presencial deben estar listos antes de aceptar escrituras.
        await Promise.all([OrderModel,Favorite,NotificationRead,ReturnRequest,AuditEvent,Verification,ActiveSession,MailOutbox].map(model=>model.init()));
        if(process.env.ENTERPRISE_EMAIL_ENABLED==='true'){const work=()=>processMail().catch(()=>console.error('No se pudo procesar la cola de correo'));work();setInterval(work,60000).unref();}
        app.listen(port, () => console.log(`Servidor corriendo en http://localhost:${port}`));
    } catch (error) {
        console.error('No fue posible iniciar el servidor:', error.message);
        process.exit(1);
    }
};

start();
