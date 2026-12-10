import { Router } from 'express';
import { authMiddleware } from '../middlewares/authenticate.middleware.js';
import { authorizationMiddleware } from '../middlewares/authorization.middleware.js';
import { ROLES } from '../constants/roles.js';
import { adminRequestPassword } from '../controllers/password-reset.controllers.js';
import { forgotPasswordLimiter } from '../middlewares/rate-limit.middleware.js';

import {
    getUsers,
    getUserById,
    createUser,
    updateUser,
    updateUserStatus,
    deleteUser
} from '../controllers/users.controllers.js';

const router = Router();

// Solo el gerente general puede administrar usuarios: todas las rutas exigen sesión y ese rol.
router.use( authMiddleware, authorizationMiddleware([ ROLES.GERENTE_GENERAL ]) );

router.get( '/', getUsers );                         // ?status=true|false|all&role=CLIENTE
router.get( '/:id', getUserById );
router.post( '/', createUser );
router.put( '/:id', updateUser );
router.post('/:id/forgot-password', forgotPasswordLimiter, adminRequestPassword);
router.patch( '/:id/status', updateUserStatus );     // También reactiva usuarios inactivos
router.delete( '/:id', deleteUser );                 // Eliminación física con validación de referencias

export default router;
