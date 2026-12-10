import enterpriseRoute from './routes/enterprise.routes.js';
import {auditRequests} from './middlewares/enterprise-audit.middleware.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRoute from './routes/auth.routes.js';
import productsRoute from './routes/products.routes.js';
import suppliersRoute from './routes/suppliers.routes.js';
import inventoryRoute from './routes/inventory.routes.js';
import cartRoute from './routes/cart.routes.js';
import ordersRoute from './routes/orders.routes.js';
import usersRoute from './routes/users.routes.js';
import pqrsRoute from './routes/pqrs.routes.js';
import { globalLimiter } from './middlewares/rate-limit.middleware.js';


export function createApp() {
    const app = express();
    const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
        .split(',').map((origin) => origin.trim()).filter(Boolean);

    // Cabeceras HTTP de seguridad (oculta x-powered-by, evita sniffing de contenido, etc.).
    app.use(helmet());
    // Límite general de peticiones por IP (los límites estrictos de login y PQRS están en sus rutas).
    app.use(globalLimiter);

    app.use(cors({
        origin(origin, callback) {
            if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
            return callback(new Error('Origen no permitido por CORS'));
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
        credentials: true
    }));
    app.use(express.json({ limit: '1mb' }));

    app.get('/health', (req, res) => res.status(200).json({ msg: 'Servidor unificado de Dotaciones Fortuna IJ funcionando' }));
    app.use(auditRequests);
    app.use('/api/enterprise', enterpriseRoute);
    app.use('/api/auth', authRoute);
    app.use('/api/products', productsRoute);
    app.use('/api/suppliers', suppliersRoute);
    app.use('/api/inventory', inventoryRoute);
    app.use('/api/cart', cartRoute);
    app.use('/api/orders', ordersRoute);
    app.use('/api/pqrs', pqrsRoute);
    app.use('/api/users', usersRoute);

    app.use((req, res) => res.status(404).json({ msg: `Ruta ${req.method} ${req.originalUrl} no encontrada` }));
    app.use((error, req, res, next) => {
        if (error.type === 'entity.parse.failed') return res.status(400).json({ msg: 'El cuerpo de la petición no es un JSON válido' });
        if (error.message === 'Origen no permitido por CORS') return res.status(403).json({ msg: error.message });
        console.error(error);
        return res.status(500).json({ msg: 'Error interno del servidor' });
    });

    return app;
}
