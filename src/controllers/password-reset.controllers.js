import {queueNotice} from '../services/enterprise-mail.js';
import { createHash, randomBytes } from 'node:crypto';
import { isValidObjectId } from 'mongoose';
import UserModel from '../models/user.model.js';
import { generatePassword } from '../helpers/bcrypt.helpers.js';
import { isValidPassword, PASSWORD_MESSAGE } from '../helpers/validators.helpers.js';
import { createResetMailer } from '../services/mail.services.js';

import { RESET_MAIL_MINUTES, resetRecipientName } from '../services/reset-mail-template.js';

const TTL_MS = RESET_MAIL_MINUTES * 60 * 1000;
const COOLDOWN_MS = 60 * 1000;
const GENERIC = 'Si existe una cuenta activa con ese correo, recibirás instrucciones para recuperar tu contraseña.';
const INVALID = 'El enlace es inválido, venció o ya fue utilizado. Solicita uno nuevo.';
const emailPattern = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
export const hashResetToken = token => createHash('sha256').update(token).digest('hex');
const exactFields = (body, fields) => body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === fields.length && fields.every(field => Object.hasOwn(body, field));

// Inyección de dependencias para pruebas aisladas: no requiere Atlas ni SMTP real.
export function createPasswordResetControllers({ users = UserModel, mailerFactory = createResetMailer, now = () => new Date(), makeToken = () => randomBytes(32).toString('hex'), log = console } = {}) {
    const forgotPassword = async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const body = req.body;
        if (!exactFields(body, ['email']) || typeof body.email !== 'string' || body.email.length > 254 || !emailPattern.test(body.email.trim())) return res.status(400).json({msg: 'Ingresa un correo electrónico válido'});
        const email = body.email.trim().toLowerCase();
        let send;
        try { send = await mailerFactory(); }
        catch { return res.status(503).json({msg: 'La recuperación por correo no está disponible temporalmente. Intenta más tarde.'}); }
        try {
            const date = now();
            const token = makeToken();
            const digest = hashResetToken(token);
            // Una sola operación: no enviar varias solicitudes simultáneas a una cuenta.
            const user = await users.findOneAndUpdate({ email, status: true, $or: [{ resetRequestedAt: { $exists: false } }, { resetRequestedAt: { $lte: new Date(date.getTime() - COOLDOWN_MS) } }] }, {
                $set: { resetTokenHash: digest, resetTokenExpiresAt: new Date(date.getTime() + TTL_MS), resetRequestedAt: date }
            }, { returnDocument: 'after' });
            if (user) {
                try { await send(user.email, token, resetRecipientName(user)); }
                catch {
                    // No exponer errores SMTP ni distinguir cuentas existentes por la respuesta.
                    log.warn('No fue posible enviar un correo de recuperación. Revisa SMTP.');
                    await users.updateOne({ _id: user._id, resetTokenHash: digest }, { $unset: { resetTokenHash: 1, resetTokenExpiresAt: 1 } });
                }
            }
            return res.status(202).json({msg: GENERIC});
        } catch {
            log.error('Error interno al solicitar recuperación de contraseña.');
            return res.status(503).json({msg: 'La recuperación no está disponible temporalmente. Intenta más tarde.'});
        }
    };
    // Solo la ruta administrativa autorizada llama a este método. El destinatario
    // siempre se obtiene de MongoDB, nunca del cuerpo de la solicitud.
    const requestForAccount = async (id) => {
        if (!isValidObjectId(id)) return {status:400, msg:'El id del usuario no es válido'};
        try {
            const account = await users.findById(id);
            if (!account) return {status:404, msg:'Usuario no encontrado'};
            if (!account.status) return {status:409, msg:'La cuenta está bloqueada. Debe estar activa para recuperar su contraseña.'};
            if (!emailPattern.test(account.email) || /\.(example|test|invalid|localhost)$/i.test(account.email)) return {status:400, msg:'La cuenta no tiene un correo de entrega válido. Los correos de demostración no reciben mensajes.'};
            const send = await mailerFactory();
            const date = now();
            const token = makeToken();
            const digest = hashResetToken(token);
            const updated = await users.findOneAndUpdate({ _id: id, email: account.email, status: true, $or: [{resetRequestedAt: {$exists:false}}, {resetRequestedAt: {$lte:new Date(date.getTime()-COOLDOWN_MS)}}] }, {$set:{resetTokenHash:digest, resetTokenExpiresAt:new Date(date.getTime()+TTL_MS), resetRequestedAt:date}}, {returnDocument:'after'});
            if (!updated) return {status:429,msg:'No se pudo solicitar otro enlace. Espera un minuto y verifica que la cuenta siga activa.'};
            try { await send(updated.email, token, resetRecipientName(updated)); }
            catch {
                await users.updateOne({_id:updated._id,resetTokenHash:digest},{$unset:{resetTokenHash:1,resetTokenExpiresAt:1}});
                log.warn('No fue posible enviar un correo de recuperación administrativo. Revisa SMTP.');
                return {status:503,msg:'No se pudo enviar el correo. Revisa SMTP e intenta nuevamente después de un minuto.'};
            }
            return {status:202,msg:'Solicitud de correo aceptada por SMTP. El usuario debe revisar su bandeja de entrada y correo no deseado. El enlace vence en 15 minutos.'};
        } catch {
            log.error('Error en la solicitud administrativa de recuperación.');
            return {status:503,msg:'La recuperación por correo no está disponible temporalmente.'};
        }
    };
    const adminRequestPassword = async (req,res) => {
        res.set('Cache-Control','no-store');
        if (req.body !== undefined && !exactFields(req.body, [])) return res.status(400).json({msg:'No se admiten correos, contraseñas ni otros campos en esta solicitud.'});
        const {status,msg} = await requestForAccount(req.params.id);
        return res.status(status).json({msg});
    };
    const resetPassword = async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const body = req.body;
        if (!exactFields(body, ['token','newPassword']) || typeof body.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token)) return res.status(400).json({msg: INVALID});
        if (!isValidPassword(body.newPassword)) return res.status(400).json({msg: PASSWORD_MESSAGE});
        try {
            const digest = hashResetToken(body.token);
            const filter = () => ({ status: true, resetTokenHash: digest, resetTokenExpiresAt: { $gt: now() } });
            // Evitar bcrypt para tokens que no existen; la segunda consulta consume el token atómicamente.
            const account=await users.exists(filter());
            if (!account) return res.status(400).json({msg: INVALID});
            const hash = await generatePassword(body.newPassword);
            const result = await users.updateOne(filter(), {
                $set: { password: hash }, $unset: { resetTokenHash: 1, resetTokenExpiresAt: 1 }, $inc: { tokenVersion: 1 }
            });
            if (!result.modifiedCount) return res.status(400).json({msg: INVALID});
            if(account._id)await queueNotice(account._id,'Cambio de contraseña | Fortuna IJ','La contraseña de tu cuenta fue restablecida. Si no reconoces el cambio, contacta a la empresa.').catch(()=>console.error('No se pudo registrar aviso de seguridad'));
            return res.json({msg: 'Contraseña restablecida correctamente. Inicia sesión con tu nueva contraseña.'});
        } catch {
            log.error('Error interno al restablecer contraseña.');
            return res.status(500).json({msg: 'No se pudo restablecer la contraseña'});
        }
    };
    return { forgotPassword, resetPassword, adminRequestPassword, requestForAccount };
}
export const { forgotPassword, resetPassword, adminRequestPassword, requestForAccount } = createPasswordResetControllers();
