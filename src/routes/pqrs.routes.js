import { Router } from 'express';
import { createPqrs, getMyPqrs, updateMyPqrs, deleteMyPqrs, getPqrs, getPqrsById, replacePqrs, patchPqrs, deletePqrs } from '../controllers/pqrs.controllers.js';
import { optionalAuthMiddleware } from '../middlewares/optional-auth.middleware.js';
import { authMiddleware } from '../middlewares/authenticate.middleware.js';
import { authorizationMiddleware } from '../middlewares/authorization.middleware.js';
import { pqrsCreateLimiter } from '../middlewares/rate-limit.middleware.js';
import { ROLES } from '../constants/roles.js';

const router = Router();
const pqrsStaff = [authMiddleware, authorizationMiddleware([ROLES.GERENTE_GENERAL, ROLES.EMPLEADO])];

// La radicación puede ser anónima; si se envía token, debe ser válido.
router.post('/', pqrsCreateLimiter, optionalAuthMiddleware, createPqrs);
// Consulta y administración restringidas al personal autorizado.
router.get('/', ...pqrsStaff, getPqrs);
router.get('/my', authMiddleware, authorizationMiddleware([ROLES.CLIENTE]), getMyPqrs);
router.patch('/my/:id', authMiddleware, authorizationMiddleware([ROLES.CLIENTE]), updateMyPqrs);
router.delete('/my/:id', authMiddleware, authorizationMiddleware([ROLES.CLIENTE]), deleteMyPqrs);
router.get('/:id', ...pqrsStaff, getPqrsById);
router.put('/:id', ...pqrsStaff, replacePqrs);
router.patch('/:id', ...pqrsStaff, patchPqrs);
router.delete('/:id', ...pqrsStaff, deletePqrs);

export default router;
