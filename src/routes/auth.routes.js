import { Router } from 'express';
import {
     registerUser, 
    loginUser, 
    renewToken, 
    deleteUser, 
    forgotPassword, 
    resetPassword } from '../controllers/auth.controllers.js';
import { authMiddleware } from '../middlewares/authenticate.middleware.js';

const router = Router();

router.post('/register', registerUser);                    // Publico: registro de clientes
router.post('/login', loginUser);                          // Publico: inicio de sesion
router.post('/forgot-password', forgotPassword)              // Publico: Solicitar correo de recuperacion
router.post('/reset-password', resetPassword)               // Publico: restabelcer clave con el token del correo     
router.delete('/delete', authMiddleware, deleteUser);     // Protegida: requiere sesion valida
router.get('/renew-token', authMiddleware, renewToken);    // Con sesion: renueva el token

export default router;
