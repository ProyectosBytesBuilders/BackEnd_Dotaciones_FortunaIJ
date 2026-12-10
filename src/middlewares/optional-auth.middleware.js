import {checkSession} from '../services/enterprise-sessions.js';
import { validateToken } from '../helpers/jwt.helpers.js';
import { dbGetUserById } from '../services/users.services.js';

// Permite solicitudes anónimas; si llega un token, debe ser válido.
const optionalAuthMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.header('Authorization');
        if (!authHeader) return next();
        if (!authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ msg: 'Formato de autorización inválido' });
        }
        const payload = validateToken(authHeader.slice(7));
        if (!payload) return res.status(401).json({ msg: 'Token inválido o expirado' });
        const userFound = await dbGetUserById(payload._id);
        if (!userFound || (payload.version ?? 0) !== (userFound.tokenVersion ?? 0)) return res.status(401).json({ msg: 'Usuario no registrado o deshabilitado' });
        if(!await checkSession(payload))return res.status(401).json({msg:'Sesión revocada'});
        req.authPayload=payload;
        req.userFound = userFound;
        return next();
    } catch (error) {
        return res.status(500).json({ msg: 'No se pudo verificar la autenticación' });
    }
};

export { optionalAuthMiddleware };
