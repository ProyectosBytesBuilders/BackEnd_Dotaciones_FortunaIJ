import { readFile } from 'node:fs/promises';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const RESET_MAIL_MINUTES = 15;
export const resetRecipientName = user => [user?.name, user?.lastName || user?.LastName].filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()).join(' ') || 'Usuario';

export async function buildResetMessage({ from, email, link, name = 'Usuario' }) {
    const safeName = escapeHtml(name);
    const safeLink = escapeHtml(link);
    const logo = await readFile(new URL('../assets/logo-fortuna.png', import.meta.url));
    const cid = 'fortuna-logo@dotacionesfortuna.ij';
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Recuperación de contraseña</title></head>
<body style="margin:0;background:#f1f2f4;font-family:Arial,Helvetica,sans-serif;color:#171717">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f1f2f4"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #dedede;border-radius:12px">
<tr><td align="center" bgcolor="#111111" style="padding:26px 20px;border-radius:12px 12px 0 0;border-bottom:4px solid #d4af37">
<img src="cid:${cid}" width="116" height="116" alt="Logo de Dotaciones Fortuna IJ" style="display:block;border:0;width:116px;height:116px;background:#ffffff;border-radius:10px">
<p style="margin:16px 0 0;color:#e6c65e;font-size:18px;font-weight:bold;letter-spacing:1px">DOTACIONES FORTUNA IJ</p>
<p style="margin:8px 0 0;color:#cccccc;font-size:12px">Seguridad de tu cuenta</p></td></tr>
<tr><td style="padding:30px 24px;font-size:15px;line-height:1.65">
<h1 style="margin:0 0 20px;font-size:25px;line-height:1.25;color:#171717">Restablece tu contraseña</h1>
<p>Hola, <strong>${safeName}</strong>:</p>
<p>Recibimos una solicitud para establecer o restablecer la contraseña de tu cuenta en <strong>Dotaciones Fortuna IJ</strong>.</p>
<p>Para continuar, selecciona el siguiente botón y crea una nueva contraseña.</p>
<table role="presentation" cellspacing="0" cellpadding="0" width="100%"><tr><td align="center" style="padding:18px 0 24px"><a href="${safeLink}" style="display:inline-block;padding:15px 24px;background:#d4af37;color:#111111;font-size:16px;font-weight:bold;text-decoration:none;border-radius:8px">Restablecer contraseña</a></td></tr></table>
<table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="#faf6e9"><tr><td style="padding:16px;border-left:4px solid #d4af37;color:#47391a;font-size:14px"><strong>Vigencia: ${RESET_MAIL_MINUTES} minutos</strong><br>El enlace es de un solo uso. No lo compartas con nadie.</td></tr></table>
<p style="font-size:13px;color:#555555">Si el botón no funciona, copia este enlace en tu navegador:</p><p style="font-size:12px;word-break:break-all;overflow-wrap:anywhere"><a href="${safeLink}" style="color:#75570e">${safeLink}</a></p>
<hr style="border:0;border-top:1px solid #e5e5e5;margin:24px 0">
<p><strong>¿No solicitaste este cambio?</strong><br>Puedes ignorar este mensaje. Tu contraseña actual seguirá vigente mientras no se restablezca.</p>
<p style="margin-bottom:0">Atentamente,<br><strong>Equipo de Dotaciones Fortuna IJ</strong></p></td></tr>
<tr><td align="center" bgcolor="#111111" style="padding:22px;color:#cccccc;font-size:12px;line-height:1.6;border-radius:0 0 12px 12px"><strong style="color:#e6c65e">DOTACIONES FORTUNA IJ</strong><br>Bogotá D.C., Colombia<br>Mensaje automático de seguridad.</td></tr>
</table></td></tr></table></body></html>`;
    return {from: {name:'Dotaciones Fortuna IJ', address:from}, to:email, subject:'Recuperación de contraseña | Dotaciones Fortuna IJ', html,
        text:`Hola, ${name}:\n\nRecibimos una solicitud para establecer o restablecer tu contraseña de Dotaciones Fortuna IJ.\n\n${link}\n\nEl enlace es de un solo uso y vence en ${RESET_MAIL_MINUTES} minutos. No lo compartas. Si no solicitaste este cambio, ignora este mensaje.\n\nEquipo de Dotaciones Fortuna IJ.`,
        attachments:[{filename:'logo-fortuna.png',content:logo,contentType:'image/png',contentDisposition:'inline',cid}]};
}
