import { Router } from 'express';
import { registerUser, loginUser, renewToken, updateProfile, changePassword } from '../controllers/auth.controllers.js';
import { authMiddleware } from '../middlewares/authenticate.middleware.js';
import { forgotPassword, resetPassword } from '../controllers/password-reset.controllers.js';
import { authLimiter, forgotPasswordLimiter, resetPasswordLimiter } from '../middlewares/rate-limit.middleware.js';

import { getProfileSettings, updateProfileSettings } from '../controllers/profile-settings.controllers.js';

const router = Router();

router.post( '/register', authLimiter, registerUser );                    // Público: registro de clientes
router.post( '/login', authLimiter, loginUser );                        // Público: inicio de sesión
router.post('/forgot-password', forgotPasswordLimiter, forgotPassword);
router.post('/reset-password', resetPasswordLimiter, resetPassword);
router.get( '/renew-token', authMiddleware, renewToken );    // Con sesión: renueva el token

router.patch('/profile', authMiddleware, updateProfile);
router.get('/profile-settings', authMiddleware, getProfileSettings);
router.patch('/profile-settings', authMiddleware, updateProfileSettings);
router.patch('/password', authMiddleware, authLimiter, changePassword);
export default router;
