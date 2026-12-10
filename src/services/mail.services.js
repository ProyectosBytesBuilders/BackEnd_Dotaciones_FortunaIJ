import { buildResetMessage } from './reset-mail-template.js';

// Configuración SMTP exclusivamente del servidor. Nunca enviar estas variables a React.
export function resetMailConfig(env = process.env) {
    const host = env.SMTP_HOST?.trim();
    const port = Number(env.SMTP_PORT || 587);
    const user = env.SMTP_USER?.trim();
    const pass = env.SMTP_PASS;
    const from = env.SMTP_FROM?.trim() || user;
    if (!host || !user || !pass || !from || ![465, 587].includes(port)) throw new Error('Configuración SMTP incompleta');
    const url = new URL(env.FRONTEND_URL || 'http://localhost:5173');
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('FRONTEND_URL debe ser un origen válido');
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('FRONTEND_URL requiere HTTPS fuera del entorno local');
    return { host, port, user, pass, from, origin: url.origin };
}

export function resetLink(origin, token) {
    // El fragmento no viaja en la petición HTTP ni en Referer.
    return `${origin}/restablecer-contrasena#token=${encodeURIComponent(token)}`;
}

export async function createResetMailer({ env = process.env, transportFactory } = {}) {
    const config = resetMailConfig(env);
    const createTransport = transportFactory || (await import('nodemailer')).default.createTransport;
    const transport = createTransport({
        host: config.host, port: config.port, secure: config.port === 465,
        requireTLS: config.port === 587, auth: { user: config.user, pass: config.pass },
        connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
        disableFileAccess: true, disableUrlAccess: true
    });
    return async (email, token, name) => {
        const link = resetLink(config.origin, token);
        await transport.sendMail(await buildResetMessage({from:config.from,email,link,name}));
    };
}
