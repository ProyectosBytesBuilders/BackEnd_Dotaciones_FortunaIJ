import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';
let server,base;
before(async()=>{process.env.CORS_ORIGIN='http://localhost:5173';const app=createApp();await new Promise(r=>{server=app.listen(0,'127.0.0.1',r)});base=`http://127.0.0.1:${server.address().port}`;});
after(async()=>{if(server)await new Promise(r=>server.close(r));});
test('health, Helmet y ocultación de X-Powered-By',async()=>{const res=await fetch(base+'/health');assert.equal(res.status,200);assert.match((await res.json()).msg,/funcionando/);assert.equal(res.headers.get('x-content-type-options'),'nosniff');assert.equal(res.headers.get('x-powered-by'),null);});
test('CORS: origen autorizado y preflight',async()=>{const headers={Origin:'http://localhost:5173','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'};const r=await fetch(base+'/api/auth/login',{method:'OPTIONS',headers});assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),headers.Origin);assert.match(r.headers.get('access-control-allow-headers'),/Authorization/i);});
test('CORS: origen ajeno rechazado',async()=>{const r=await fetch(base+'/health',{headers:{Origin:'https://otro.example'}});assert.equal(r.status,403);});
test('JSON mal formado y ruta inexistente devuelven errores JSON',async()=>{const a=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"bad":'});assert.equal(a.status,400);assert.ok((await a.json()).msg);const b=await fetch(base+'/api/no-existe');assert.equal(b.status,404);assert.ok((await b.json()).msg);});

test('HTTP 500: fallo de persistencia en autenticación no expone detalles internos', async () => {
    const {default: UserModel} = await import('../src/models/user.model.js');
    const {generateToken} = await import('../src/helpers/jwt.helpers.js');
    const original = UserModel.findOne;
    const originalSecret = process.env.JWT_SECRET;
    const originalLog = console.error;
    try {
        process.env.JWT_SECRET = 'secret-exclusivo-prueba-http-500-no-produccion';
        const token = generateToken({_id:'507f1f77bcf86cd799439011',version:0});
        UserModel.findOne = () => { throw new Error('fallo interno simulado de persistencia'); };
        console.error = () => {};
        const response = await fetch(base+'/api/auth/renew-token',{headers:{Authorization:`Bearer ${token}`}});
        assert.equal(response.status,500);
        assert.deepEqual(await response.json(),{msg:'No se pudo verificar la autenticación'});
    } finally {
        UserModel.findOne = original;
        console.error = originalLog;
        if (originalSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalSecret;
    }
});
