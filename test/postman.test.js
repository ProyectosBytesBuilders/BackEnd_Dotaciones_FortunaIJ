import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const load = name => JSON.parse(readFileSync(new URL(`../postman/${name}`, import.meta.url), 'utf8'));
const collection = load('Fortuna_IJ.postman_collection.json');
const env = load('Fortuna_IJ.postman_environment.json');
const requests = collection.item.flatMap(folder => folder.item);
const normalized = url => url.split('?')[0].replace('{{baseUrl}}','').replace(/\{\{\w+\}\}/g, ':param');
test('Postman documenta todos los métodos y rutas reales de Express', () => {
    const known = new Set(requests.map(({request:r}) => `${r.method} ${normalized(r.url)}`));
    const files = readdirSync(new URL('../src/routes/', import.meta.url)).filter(x => x.endsWith('.routes.js'));
    assert.ok(known.has('GET /health'));
    for (const file of files) {
        const code = readFileSync(new URL(`../src/routes/${file}`,import.meta.url),'utf8');
        for (const [, method, route] of code.matchAll(/router\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/g)) {
            const path = `/api/${file.split('.')[0]}${route==='/'?'':route}`.replace(/:\w+/g,':param');
            assert.ok(known.has(`${method.toUpperCase()} ${path}`), `${method} ${path}`);
        }
    }
});
test('Postman: variables declaradas, secretos vacíos y pruebas HTTP documentadas', () => {
    const variables = new Map(env.values.map(v=>[v.key,v]));
    for (const v of env.values) if (/password|token/i.test(v.key)) assert.equal(v.value,'');
    for (const {request,event} of requests) {
        for (const [, key] of JSON.stringify(request).matchAll(/\{\{(\w+)\}\}/g)) assert.ok(variables.has(key),key);
        if(request.body) assert.doesNotThrow(()=>JSON.parse(request.body.raw));
        assert.ok(event.some(e=>e.listen==='test' && e.script.exec.join('\n').includes('pm.response.to.have.status')));
    }
});
