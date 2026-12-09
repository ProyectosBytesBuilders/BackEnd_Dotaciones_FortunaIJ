
import nodemailer from 'nodemailer';


const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});


const sendResetPasswordEmail = async (toEmail, resetToken) => {
    const resetUrl = `${process.env.FRONT_URL}/reset-password?token=${resetToken}`;

    const mailOptions = {
    from: `"Dotaciones fortuna IJ" <${process.env.EMAIL_USER}`,
    to: toEmail,
    subject: 'Recuperacion de contraseña - Dotaciones Fortuna IJ ',
    text: `Recinimos una solicitud para restablecer tu contraeña. Tu codigo de verificacion (valido por 24 horas)
     es : ${resetToken} `,
    html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; border: 1px solid #222222;  
        boder-radius: 8px; overflow: hidden; background-color: #ffffff ">
        
        <div style="background-color #111111 padding: 20px 24px; border-bottom: 4px solid #D99B0;">
        <h2 style="color: #F5B800; margin: 0; font-size: 20px; letter-spacing: 0.5px;">
        DOTACIONES FORTUNA IJ
        </h2>         
        <P style="color: #e0e0e0; margin: 4px 0 0 0; font-size: 13px;">
        Restablecimiento de contraseña
        </p>
        </div>

        <div style="paddng: 24px>
        <p style="color: #111111; margin-top: 0; "> hola </p>
        <p style="color: #333333; line-height: 1,5;">
        Recibimos una solicitud de restablecimient de contraseña de tu cuenta en <strong>Dotaciones Fortuna IJ</strong>
        </p>
        <p style="color: #333333;>
        Usa el siguiente codigo de verificacion (valido por <strong>24hrs</strong>) 
        </p>

        div style="background-color: #FFF9E6; norder 1px dashed #D99B00; color: #111111; padding: 14px; font-family: monospace; font-size: 13px;
        word-break: break-all; border-radius: 4px; margin: 16px 0; font-weight: bold;">
        ${resetToken}
        </div>

        <p style="color: #333333; "> O haz click directamente en el siguiente boton:</p>


        <a href="${resetUrl}"style=display: inline-block; padding: 12px 24px; background-color: #D99B00; color: #111111; text-decoration none;
         border-radius: 5px; font-weight: bold; border: 1px solid #111111"> Restablecer contraseña
         <a/>

         <hr style="border: none; border-top: 1px solid #e0e0e0; margin: 24px 0; />

         <p style="font-size: 12px; color: #666666; margin-bottom: 0;">
         Si no solicitaste este cambio, puedes ignorar este mensaje, tu contraseña actual seguira siendo segura.
         </p>
         </div>
         </div>  
     `
};
await transporter.sendMail(mailOptions);
}




export {sendResetPasswordEmail};