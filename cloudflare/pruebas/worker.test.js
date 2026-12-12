// Pruebas del Worker (mismo contrato que el ip.php del servidor viejo), con un KV falso y el ESP32 simulado.
// Uso: node --test cloudflare/pruebas/
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import worker from '../src/worker.js';
import { CLAVE_IP, VIGENCIA_S, esIpLocal } from '../src/logica.js';
import { armar } from '../armar.js';

const require = createRequire(import.meta.url);
const { crear } = require('../../aula/pruebas/esp32-simulado.js');

const TOKEN = 'a1b2c3d4'.repeat(4);
const BASE = 'https://grupo5.ejemplo.workers.dev';

/** KV falso: guarda texto y cuenta las escrituras (el plan gratis permite 1000 por día). */
function kvFalso() {
    const datos = new Map();
    return {
        datos, escrituras: 0, opciones: null,
        async get(clave) { return datos.has(clave) ? datos.get(clave) : null; },
        async put(clave, valor, opciones) { this.escrituras++; this.opciones = opciones; datos.set(clave, String(valor)); },
    };
}

/** Archivos estáticos falsos: lo que hay en el Map, o 404. */
function archivosFalsos(archivos = {}) {
    return {
        pedidos: [],
        async fetch(pedido) {
            const ruta = new URL(pedido.url).pathname;
            this.pedidos.push(ruta);
            const cuerpo = archivos[ruta];
            if (cuerpo === undefined) return new Response('No encontrado', { status: 404 });
            return new Response(cuerpo, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(cuerpo.length) } });
        },
    };
}

function entorno({ token = TOKEN, archivos } = {}) {
    return { AULA: kvFalso(), ASSETS: archivosFalsos(archivos), HOSTING_TOKEN: token };
}

const pedir = (env, ruta, opciones) => worker.fetch(new Request(BASE + ruta, { redirect: 'manual', ...opciones }), env);
// Como el ESP32: "token=...&ip=..." sin codificar, con Content-Type de formulario
const avisar = (env, cuerpo) => pedir(env, '/aula/ip.php', {
    method: 'POST', body: cuerpo, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
});
const envejecer = (env, s) => {
    const d = JSON.parse(env.AULA.datos.get(CLAVE_IP));
    env.AULA.datos.set(CLAVE_IP, JSON.stringify({ ...d, hora: Math.floor(Date.now() / 1000) - s }));
};

test('guarda la IP con el token bueno: la app la lee y el link lleva al aula', async () => {
    const env = entorno();
    const r = await avisar(env, `token=${TOKEN}&ip=10.20.30.40`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { success: true });
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.equal(env.AULA.escrituras, 1);
    assert.deepEqual(Object.keys(JSON.parse(env.AULA.datos.get(CLAVE_IP))).sort(), ['hora', 'ip']);
    assert.ok(env.AULA.opciones.expirationTtl >= VIGENCIA_S, 'KV la borra sola después de vencida');

    const app = await pedir(env, '/aula/ip.php');
    assert.equal(app.status, 200);
    assert.match(app.headers.get('cache-control'), /no-store/);
    const datos = await app.json();
    assert.equal(datos.ip, '10.20.30.40');
    assert.ok(datos.hace >= 0 && datos.hace < 10);

    const link = await pedir(env, '/aula/');
    assert.equal(link.status, 302);
    assert.equal(link.headers.get('location'), 'http://10.20.30.40/aula/');
    assert.match(link.headers.get('cache-control'), /no-store/);
    assert.equal((await pedir(env, '/aula')).headers.get('location'), '/aula/');
});

test('rechaza el token malo, sin token o con otro nombre, y no escribe nada', async () => {
    const env = entorno();
    for (const cuerpo of ['token=x&ip=10.0.0.5', 'ip=10.0.0.5', `token[]=${TOKEN}&ip=10.0.0.5`, `token=${TOKEN.slice(0, -1)}&ip=10.0.0.5`]) {
        const r = await avisar(env, cuerpo);
        assert.equal(r.status, 403, cuerpo);
        assert.equal((await r.json()).message, 'Token incorrecto.');
    }
    assert.equal(env.AULA.escrituras, 0);
});

test('sin token configurado (o de menos de 32 letras) no acepta avisos', async () => {
    for (const token of ['', 'corto', undefined]) {
        const env = { ...entorno(), HOSTING_TOKEN: token };
        assert.equal((await avisar(env, `token=${token || ''}&ip=10.0.0.5`)).status, 503, String(token));
        assert.equal(env.AULA.escrituras, 0);
    }
});

test('rechaza las IP públicas y todo lo que no es una IP de red local', async () => {
    const env = entorno();
    for (const ip of ['8.8.8.8', '172.32.0.1', '127.0.0.1', '10.0.0.5/x', '10.0.0.5\r\nX: y', 'sitio.com', '', '10.0.0.256', '010.0.0.1', '192.168.1']) {
        assert.equal((await avisar(env, `token=${TOKEN}&ip=${encodeURIComponent(ip)}`)).status, 400, ip);
    }
    assert.equal(env.AULA.escrituras, 0);
    for (const ip of ['10.0.0.1', '172.16.5.4', '172.31.255.255', '192.168.0.10']) assert.ok(esIpLocal(ip), ip);
});

test('otros métodos: 405, como antes', async () => {
    const env = entorno();
    for (const method of ['PUT', 'DELETE', 'PATCH']) assert.equal((await pedir(env, '/aula/ip.php', { method })).status, 405, method);
});

test('vence a los 30 minutos sin avisos y vuelve con el aviso siguiente', async () => {
    const env = entorno();
    await avisar(env, `token=${TOKEN}&ip=10.20.30.40`);
    envejecer(env, 29 * 60);
    assert.equal((await pedir(env, '/aula/')).status, 302);
    envejecer(env, 31 * 60);
    const r = await pedir(env, '/aula/');
    assert.equal(r.status, 503);
    assert.match(await r.text(), /El equipo del aula no est&aacute; conectado/);
    const app = await pedir(env, '/aula/ip.php');
    assert.equal(app.status, 404);
    assert.equal((await app.json()).message, 'El equipo del aula no está conectado.');
    await avisar(env, `token=${TOKEN}&ip=10.20.30.41`);
    assert.equal((await pedir(env, '/aula/')).headers.get('location'), 'http://10.20.30.41/aula/');
});

test('sin avisos: cartel claro y la app recibe un 404', async () => {
    const env = entorno();
    assert.equal((await pedir(env, '/aula/')).status, 503);
    assert.equal((await pedir(env, '/aula/ip.php')).status, 404);
});

test('lo guardado roto o manipulado no redirige a cualquier lado', async () => {
    const env = entorno();
    for (const t of ['', '{', '[]', '"x"', JSON.stringify({ ip: 'sitio.com', hora: 9e9 }), JSON.stringify({ ip: ['10.0.0.1'], hora: 9e9 }),
        JSON.stringify({ ip: '8.8.8.8', hora: Math.floor(Date.now() / 1000) }), JSON.stringify({ ip: '10.0.0.1' })]) {
        env.AULA.datos.set(CLAVE_IP, t);
        assert.equal((await pedir(env, '/aula/')).status, 503, t);
    }
});

test('el ESP32 simulado avisa y el link lleva a su web del aula', async () => {
    const esp = crear();
    await new Promise(ok => esp.listen(0, ok));
    try {
        const env = entorno();
        assert.equal((await avisar(env, `token=${TOKEN}&ip=192.168.1.40`)).status, 200);
        const destino = (await pedir(env, '/aula/')).headers.get('location');
        assert.equal(destino, 'http://192.168.1.40/aula/');
        const enEsp = await fetch(destino.replace('192.168.1.40', `127.0.0.1:${esp.address().port}`));
        assert.match(await enEsp.text(), /Agregar dispositivo/);
    } finally { esp.closeAllConnections(); esp.close(); }
});

test('aviso cada 10 minutos: 144 escrituras por día, lejos de las 1000 del plan gratis', async () => {
    const AVISO_IP_MS = Number(fs.readFileSync(new URL('../../aula/firmware-esp32/sketch_nov17a/sketch_nov17a.ino', import.meta.url), 'utf8')
        .match(/#define AVISO_IP_MS (\d+)UL/)[1]);
    const porDia = 24 * 60 * 60 * 1000 / AVISO_IP_MS;
    assert.equal(porDia, 144);
    assert.ok(porDia * 3 < 1000, 'margen para reinicios y cambios de IP');
});

test('descargas: el APK del Worker con su tipo; si no está, el de Releases; links viejos', async () => {
    const apk = new Uint8Array(1234).fill(7);
    const env = entorno({ archivos: { '/descargas/grupo5-dron.apk': apk } });
    for (const ruta of ['/descargas/grupo5-dron.apk', '/apk/grupo5-dron.apk']) {
        const r = await pedir(env, ruta);
        assert.equal(r.status, 200, ruta);
        assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
        assert.equal(r.headers.get('cache-control'), 'no-cache');
        assert.equal((await r.arrayBuffer()).byteLength, 1234);
    }
    const falta = await pedir(env, '/descargas/grupo5-aula.apk');
    assert.equal(falta.status, 302);
    assert.equal(falta.headers.get('location'), 'https://github.com/Campa002/Grupo5Dron/releases/latest/download/grupo5-aula.apk');
    // Solo los dos APK: cualquier otro nombre va a los archivos (y da 404)
    assert.equal((await pedir(env, '/descargas/otro.apk')).status, 404);
    // La página de descargas ahora es la portada (el ESP32 manda a /descargas/)
    for (const ruta of ['/descargas', '/descargas/']) assert.equal((await pedir(env, ruta)).headers.get('location'), '/');
});

test('armar: portada con la versión, web del dron, APK de hasta 25 MiB y nada prohibido', () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-'));
    try {
        fs.writeFileSync(path.join(carpeta, 'grupo5-aula.apk'), Buffer.alloc(2048, 1));
        // Más de 25 MiB: no se sube y el Worker manda a Releases
        const grande = path.join(carpeta, 'grupo5-dron.apk');
        fs.writeFileSync(grande, '');
        fs.truncateSync(grande, 26 * 1024 * 1024);
        const destino = path.join(carpeta, 'publico');
        const r = armar({ carpetaApk: carpeta, version: 'v80 · abc1234 · 12/12/2026', destino });
        const publico = new URL(`file://${destino}/`);
        assert.match(r.apks['grupo5-dron.apk'], /GitHub Releases/);
        assert.match(r.apks['grupo5-aula.apk'], /en el Worker/);
        assert.ok(fs.existsSync(new URL('descargas/grupo5-aula.apk', publico)));
        assert.ok(!fs.existsSync(new URL('descargas/grupo5-dron.apk', publico)));
        const portada = fs.readFileSync(new URL('index.html', publico), 'utf8');
        assert.match(portada, /Versi&oacute;n: v80 · abc1234 · 12\/12\/2026/);
        assert.match(portada, /href="descargas\/grupo5-dron\.apk"/);
        assert.match(portada, /href="descargas\/grupo5-aula\.apk"/);
        assert.ok(fs.existsSync(new URL('dron/index.html', publico)), 'la web del dron');
        assert.ok(fs.existsSync(new URL('estilo.css', publico)));
    } finally {
        fs.rmSync(carpeta, { recursive: true, force: true });
    }
});
