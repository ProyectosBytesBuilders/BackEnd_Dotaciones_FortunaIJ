import {ActiveSession} from '../src/models/enterprise.model.js';
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createPasswordResetControllers, hashResetToken } from '../src/controllers/password-reset.controllers.js';
import { resetMailConfig, resetLink } from '../src/services/mail.services.js';
import UserModel from '../src/models/user.model.js';
import { verifyPassword, generatePassword } from '../src/helpers/bcrypt.helpers.js';
import { generateToken } from '../src/helpers/jwt.helpers.js';
import { authMiddleware } from '../src/middlewares/authenticate.middleware.js';
import { loginUser } from '../src/controllers/auth.controllers.js';
import authRouter from '../src/routes/auth.routes.js';

process.env.JWT_SECRET = 'qa-secret-not-production-012345678901234567890';
let server, base, clock, account, outbox, failMail, failConfig, oldHash;
const matches = f => (!f.email || f.email === account.email) && (!f._id || String(f._id) === String(account._id)) && (f.status === undefined || f.status === account.status) && (!f.resetTokenHash || f.resetTokenHash === account.resetTokenHash) && (!f.resetTokenExpiresAt || account.resetTokenExpiresAt > f.resetTokenExpiresAt.$gt) && (!f.$or || !account.resetRequestedAt || account.resetRequestedAt <= f.$or[1].resetRequestedAt.$lte);
const apply = update => {Object.assign(account, update.$set); for(const k of Object.keys(update.$unset || {})) delete account[k]; for(const [k,v] of Object.entries(update.$inc || {})) account[k]=(account[k] || 0)+v;};
const users = {
    async findById(id) { return String(id)===String(account._id)?{_id:account._id,email:account.email,status:account.status}:null; },
    async findOneAndUpdate(filter, update) { if (!matches(filter)) return null; apply(update); return {_id:account._id,email:account.email,name:account.name,lastName:account.lastName}; },
    async exists(filter) { return matches(filter) ? {_id:account._id} : null; },
    async updateOne(filter, update) { if (!matches(filter)) return {modifiedCount:0}; apply(update); return {modifiedCount:1}; }
};
const originalFind = UserModel.findOne;
const originalSessionCreate=ActiveSession.create;
before(async()=>{ActiveSession.create=async data=>data;
    oldHash=await generatePassword('FortunaAnterior*123');
    UserModel.findOne = filter => ({select(){return this},then(resolve,reject){return Promise.resolve(matches(filter)?new UserModel(account):null).then(resolve,reject)}});
    const controller=createPasswordResetControllers({users,now:()=>new Date(clock),mailerFactory:async()=>{if(failConfig)throw Error('smtp config');return async (email,token,name)=>{if(failMail)throw Error('smtp failure');outbox.push({email,token,name});};},log:{warn(){},error(){}}});
    const app=express();app.use(express.json());app.post('/forgot',controller.forgotPassword);app.post('/reset',controller.resetPassword);app.post('/admin/:id',controller.adminRequestPassword);app.post('/login',loginUser);app.get('/private',authMiddleware,(req,res)=>res.json({ok:true}));app.use('/production',authRouter);
    await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve)});base=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{ActiveSession.create=originalSessionCreate;UserModel.findOne=originalFind;await new Promise(resolve=>server.close(resolve));});
beforeEach(()=>{clock=Date.parse('2026-12-03T12:00:00Z');account={_id:'123456789012345678901234',email:'qa@example.test',password:oldHash,tokenVersion:0,status:true,name:'Cliente QA',lastName:'Rojas',role:'CLIENTE'};outbox=[];failMail=false;failConfig=false;});
async function post(path,body){const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:res.status,body:await res.json(),cache:res.headers.get('cache-control')};}
const forgot=(email=account.email)=>post('/forgot',{email});
const reset=(token,newPassword='FortunaNueva*123')=>post('/reset',{token,newPassword});
test('solicitud genérica: cuenta activa, inexistente, deshabilitada; hash, no token en respuesta',async()=>{const a=await forgot(' QA@example.test ');assert.equal(a.status,202);assert.equal(a.cache,'no-store');assert.equal(outbox.length,1);assert.equal(outbox[0].name,'Cliente QA Rojas');assert.match(outbox[0].token,/^[a-f0-9]{64}$/);assert.equal(account.resetTokenHash,hashResetToken(outbox[0].token));assert.notEqual(account.resetTokenHash,outbox[0].token);assert.equal(+account.resetTokenExpiresAt,clock+900000);assert.ok(!JSON.stringify(a.body).includes(outbox[0].token));const b=await forgot('ausente@example.test');account.status=false;const c=await forgot();assert.deepEqual(a.body,b.body);assert.deepEqual(a.body,c.body);assert.equal(outbox.length,1);});
test('rechaza correo inválido, inyección y campos extra',async()=>{for(const data of [{email:'incorrecto'},{email:{$ne:null}},{email:'qa@example.test',role:'GERENTE_GENERAL'},[]])assert.equal((await post('/forgot',data)).status,400);assert.equal(outbox.length,0);});
test('cooldown, reenvío invalida enlace anterior',async()=>{await forgot();const first=outbox[0].token;await forgot();assert.equal(outbox.length,1);clock+=61000;await forgot();assert.equal(outbox.length,2);assert.equal((await reset(first)).status,400);assert.equal((await reset(outbox[1].token)).status,200);});
test('restablecimiento atómico: solo una operación simultánea; revoca JWT anterior y permite login nuevo',async()=>{const jwt=generateToken({_id:account._id,role:account.role,version:0});assert.equal((await fetch(base+'/private',{headers:{Authorization:`Bearer ${jwt}`}})).status,200);await forgot();const token=outbox[0].token;const results=await Promise.all([reset(token),reset(token)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);assert.equal(account.tokenVersion,1);assert.equal(account.resetTokenHash,undefined);assert.equal(await verifyPassword('FortunaNueva*123',account.password),true);assert.equal((await reset(token)).status,400);assert.equal((await fetch(base+'/private',{headers:{Authorization:`Bearer ${jwt}`}})).status,401);assert.equal((await post('/login',{email:account.email,password:'FortunaAnterior*123'})).status,401);const login=await post('/login',{email:account.email,password:'FortunaNueva*123'});assert.equal(login.status,200);assert.ok(login.body.token);});
test('enlace vencido, cuenta bloqueada, contraseña débil y token manipulado',async()=>{await forgot();const token=outbox[0].token;assert.equal((await reset(token,'debil')).status,400);assert.equal((await reset('a'.repeat(64))).status,400);account.status=false;assert.equal((await reset(token)).status,400);account.status=true;clock+=900000;assert.equal((await reset(token)).status,400);assert.equal(account.password,oldHash);});
test('error SMTP no revela cuenta y elimina enlace fallido; configuración ausente devuelve 503',async()=>{failMail=true;const r=await forgot();assert.equal(r.status,202);assert.equal(account.resetTokenHash,undefined);assert.deepEqual(r.body,(await forgot('otro@example.test')).body);failConfig=true;assert.equal((await forgot()).status,503);assert.equal((await forgot('otro@example.test')).status,503);});
test('campos sensibles excluidos de JSON; índice no TTL',()=>{const u=new UserModel({...account,resetTokenHash:'hash',resetTokenExpiresAt:new Date(),resetRequestedAt:new Date()});const json=u.toJSON();for(const k of ['password','tokenVersion','resetTokenHash','resetTokenExpiresAt','resetRequestedAt'])assert.ok(!(k in json));assert.ok(UserModel.schema.indexes().some(([key,opts])=>key.resetTokenHash===1 && opts.expireAfterSeconds===undefined));});
test('config SMTP: TLS y origen confiable, fragmento no query',()=>{const env={SMTP_HOST:'smtp.example.test',SMTP_PORT:'587',SMTP_USER:'qa@example.test',SMTP_PASS:'qa-only',FRONTEND_URL:'http://localhost:5173'};const config=resetMailConfig(env);assert.equal(config.port,587);assert.equal(resetLink(config.origin,'a'.repeat(64)),`http://localhost:5173/restablecer-contrasena#token=${'a'.repeat(64)}`);assert.throws(()=>resetMailConfig({...env,FRONTEND_URL:'http://example.com'}));assert.throws(()=>resetMailConfig({...env,SMTP_PORT:'25'}));assert.throws(()=>resetMailConfig({...env,SMTP_PASS:''}));});
test('rutas reales registradas y limitador de recuperación',async()=>{for(let i=0;i<5;i++)assert.equal((await post('/production/forgot-password',{email:'x'})).status,400);assert.equal((await post('/production/forgot-password',{email:'x'})).status,429);assert.equal((await post('/production/reset-password',{token:'mal',newPassword:'FortunaNueva*123'})).status,400);});

const adminRequest=(body={},id=account._id)=>post(`/admin/${id}`,body);
test('recuperación administrativa: correo registrado, token privado y contraseña intacta hasta el restablecimiento',async()=>{
 account.email='qa@example.com';const before=account.password;
 const r=await adminRequest();assert.equal(r.status,202);assert.equal(r.cache,'no-store');assert.equal(outbox[0].email,account.email);assert.equal(outbox[0].name,'Cliente QA Rojas');assert.ok(!JSON.stringify(r.body).includes(outbox[0].token));assert.equal(account.password,before);assert.equal(account.tokenVersion,0);
 assert.equal((await adminRequest()).status,429);assert.equal(outbox.length,1);
 assert.equal((await reset(outbox[0].token)).status,200);assert.equal(account.tokenVersion,1);assert.equal((await reset(outbox[0].token)).status,400);
});
test('recuperación administrativa: rechaza destinatario alternativo, cuenta bloqueada, ficticia e inexistente',async()=>{
 account.email='qa@example.com';assert.equal((await adminRequest({email:'otra@example.com'})).status,400);assert.equal((await adminRequest({password:'Fortuna123*'})).status,400);assert.equal((await adminRequest({},'abc')).status,400);assert.equal((await adminRequest({},'123456789012345678901235')).status,404);account.status=false;assert.equal((await adminRequest()).status,409);account.status=true;account.email='demo@fortuna-demo.example';assert.equal((await adminRequest()).status,400);assert.equal(outbox.length,0);
});
test('recuperación administrativa: fallo SMTP no reporta éxito ni conserva token fallido',async()=>{
 account.email='qa@example.com';failMail=true;assert.equal((await adminRequest()).status,503);assert.equal(account.resetTokenHash,undefined);assert.equal(account.password,oldHash);assert.equal(outbox.length,0);clock+=61000;failMail=false;failConfig=true;assert.equal((await adminRequest()).status,503);
});
