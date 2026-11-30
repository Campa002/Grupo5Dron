// Los archivos que se suben al ESP32 y el simulador. Antes: node scripts/armar-web-esp32.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { crear } = require('./esp32-simulado.js');

const SKETCH = path.join(__dirname, '..', 'firmware-esp32', 'sketch_nov17a');

async function conServidor(fn) {
    const s = crear({ msAprender: 50 });
    await new Promise(ok => s.listen(0, ok));
    try { await fn(`http://127.0.0.1:${s.address().port}`); } finally { s.closeAllConnections(); s.close(); }
}

test('el simulador tiene los mismos endpoints que el sketch', () => {
    const ino = fs.readFileSync(path.join(SKETCH, 'sketch_nov17a.ino'), 'utf8');
    const sim = fs.readFileSync(path.join(__dirname, 'esp32-simulado.js'), 'utf8');
    const delSketch = [...ino.matchAll(/server\.on\("([^"]+)", HTTP_(GET|POST)/g)].map(m => `${m[2]} ${m[1]}`).filter(r => r !== 'GET /').sort();
    const delSimulador = [...sim.matchAll(/'((?:GET|POST) \/[^']*)':/g)].map(m => m[1]).sort();
    assert.deepEqual(delSimulador, delSketch);
});

test('portada, aula y dron se sirven, y lo que no existe da 404', () => conServidor(async base => {
    for (const [ruta, texto] of [['/', 'Grupo 5'], ['/aula/', 'Agregar dispositivo'], ['/dron/', 'js/dron.js'], ['/dron', 'js/dron.js'], ['/aula', 'Agregar dispositivo'], ['/dron/pages/inicio.php', 'Entrar a la cabina']]) {
        const r = await fetch(base + ruta);
        assert.equal(r.status, 200, ruta);
        assert.ok((await r.text()).includes(texto), ruta);
    }
    assert.equal((await fetch(base + '/no-existe')).status, 404);
}));

test('Descargar app lleva al hosting, desde la portada y desde el aula', () => conServidor(async base => {
    for (const ruta of ['/', '/aula/']) {
        const html = await (await fetch(base + ruta)).text();
        assert.match(html, /href="\/descargas"[^>]*>Descargar app/, ruta);
        assert.ok(html.includes('hace falta internet') && !html.includes('github.com'), ruta);
    }
    const r = await fetch(base + '/descargas', { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.match(r.headers.get('location'), /\/descargas\/$/);
}));

test('todo lo que pide la web del dron está, y sin los modelos', () => conServidor(async base => {
    const html = await (await fetch(base + '/dron/')).text();
    const rutas = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map(m => m[1]);
    assert.ok(rutas.length > 15);
    for (const r of rutas) assert.equal((await fetch(`${base}/dron/${r}`)).status, 200, r);
    assert.ok(!/tfjs|coco-ssd/.test(rutas.join()));
    assert.match(await (await fetch(`${base}/dron/js/plataforma.js`)).text(), /SEGUIMIENTO: false/);
}));

test('los archivos entran holgados en la partición', () => {
    const kb = d => fs.readdirSync(d, { withFileTypes: true }).reduce((t, e) => {
        const p = path.join(d, e.name);
        return t + (e.isDirectory() ? kb(p) + 8 : Math.ceil(fs.statSync(p).size / 4096) * 4);
    }, 0);
    const tamano = Number(/^spiffs,[^\n]*(0x[0-9A-F]+)\s*$/im.exec(fs.readFileSync(path.join(SKETCH, 'partitions.csv'), 'utf8'))[1]) / 1024;
    assert.ok(kb(path.join(SKETCH, 'data')) < tamano * 0.8, `${kb(path.join(SKETCH, 'data'))} KB de ${tamano} KB`);
});

test('las particiones no se pisan y entran en 4 MB', () => {
    const filas = fs.readFileSync(path.join(SKETCH, 'partitions.csv'), 'utf8').split('\n').filter(l => l && !l.startsWith('#'))
        .map(l => l.split(',').map(c => c.trim())).map(c => [c[0], Number(c[3]), Number(c[4])]);
    let fin = 0x9000;
    for (const [nombre, inicio, tamano] of filas) { assert.ok(inicio >= fin, nombre); fin = inicio + tamano; }
    assert.ok(fin <= 0x400000);
});
