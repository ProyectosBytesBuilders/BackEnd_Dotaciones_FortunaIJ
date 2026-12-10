import test from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { createResetMailer, resetLink } from '../src/services/mail.services.js';
import { resetRecipientName, RESET_MAIL_MINUTES } from '../src/services/reset-mail-template.js';
const env={SMTP_HOST:'smtp.gmail.com',SMTP_PORT:'587',SMTP_USER:'qa@example.test',SMTP_PASS:'qa-only',FRONTEND_URL:'http://localhost:5173'};
test('correo personalizado: nombre escapado, enlace vigente, CID y texto alternativo',async()=>{
 let message, config;
 const send=await createResetMailer({env,transportFactory:opts=>{config=opts;return {sendMail:async m=>{message=m;}}}});
 const token='a'.repeat(64);await send('recipient@example.test',token,'Ana <script> & Rojas');
 assert.equal(message.to,'recipient@example.test');assert.equal(message.from.address,env.SMTP_USER);assert.match(message.html,/Ana &lt;script&gt; &amp; Rojas/);assert.ok(!message.html.includes('<script>'));assert.ok(message.html.includes(resetLink(env.FRONTEND_URL,token)));assert.ok(message.text.includes(resetLink(env.FRONTEND_URL,token)));assert.match(message.html,/15 minutos/);assert.equal(RESET_MAIL_MINUTES,15);assert.equal(message.attachments.length,1);assert.ok(message.html.includes('cid:'+message.attachments[0].cid));assert.equal(message.attachments[0].content.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(config.requireTLS,true);assert.equal(config.disableUrlAccess,true);assert.equal(config.disableFileAccess,true);
});
test('nombre usa lastName actual y admite registros sin nombre',()=>{assert.equal(resetRecipientName({name:'Ana',lastName:'Rojas'}),'Ana Rojas');assert.equal(resetRecipientName({name:'Ana',LastName:'Rojas'}),'Ana Rojas');assert.equal(resetRecipientName({}),'Usuario');});
test('Nodemailer genera un mensaje MIME local con HTML, texto y logo CID sin SMTP',async()=>{let raw;const transport=nodemailer.createTransport({streamTransport:true,buffer:true,newline:'unix'});const send=await createResetMailer({env,transportFactory:()=>({sendMail:async m=>{raw=(await transport.sendMail(m)).message.toString();}})});await send('recipient@example.test','b'.repeat(64),'Ana Rojas');assert.match(raw,/multipart\/alternative/i);assert.match(raw,/text\/plain/i);assert.match(raw,/text\/html/i);assert.match(raw,/Content-ID: <fortuna-logo@dotacionesfortuna.ij>/i);assert.match(raw,/image\/png/i);});
