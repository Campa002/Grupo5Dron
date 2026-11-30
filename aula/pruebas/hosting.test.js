// El aviso de la IP y la redirección del hosting, con PHP de verdad y el ESP32 simulado.
// Uso: node --test aula/pruebas/hosting.test.js   (PHP=C:\xampp\php\php.exe si php no está en el PATH)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { crear } = require('./esp32-simulado.js');

const TOKEN = 'a1b2c3d4'.repeat(4);
const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'hosting-'));
const ipJson = path.join(carpeta, 'aula', 'ip.json');
let php, base;

const puertoLibre = () => new Promise(ok => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});
const avisar = datos => fetch(`${base}/aula/ip.php`, { method: 'POST', body: new URLSearchParams(datos) });
const entrar = () => fetch(`${base}/aula/`, { redirect: 'manual' });
const envejecer = s => fs.writeFileSync(ipJson, JSON.stringify({ ...JSON.parse(fs.readFileSync(ipJson)), hora: Math.floor(Date.now() / 1000) - s }));

test.before(async () => {
    fs.cpSync(path.join(__dirname, '..', '..', 'hosting'), carpeta, { recursive: true });
    for (const f of ['ip.json', 'config.php']) fs.rmSync(path.join(carpeta, 'aula', f), { force: true });
    const puerto = await puertoLibre();
    base = `http://127.0.0.1:${puerto}`;
    php = spawn(process.env.PHP || 'php', ['-S', `127.0.0.1:${puerto}`, '-t', carpeta], { stdio: 'ignore' });
    await new Promise((ok, mal) => { php.on('error', mal); php.on('spawn', ok); });
    for (let i = 0; ; i++) {
        try { await fetch(`${base}/aula/ip.php`); break; } catch (e) { if (i > 50) throw e; await new Promise(ok => setTimeout(ok, 200)); }
    }
});
test.after(() => { php?.kill(); fs.rmSync(carpeta, { recursive: true, force: true }); });

test('sin avisos: cartel claro, y la app recibe un 404', async () => {
    const r = await entrar();
    assert.equal(r.status, 503);
    assert.match(await r.text(), /El equipo del aula no est&aacute; conectado/);
    assert.equal((await fetch(`${base}/aula/ip.php`)).status, 404);
});

test('sin token configurado no acepta avisos', async () => {
    assert.equal((await avisar({ token: '', ip: '10.0.0.5' })).status, 503);
    fs.copyFileSync(path.join(carpeta, 'aula', 'config.example.php'), path.join(carpeta, 'aula', 'config.php'));
    assert.equal((await avisar({ token: '', ip: '10.0.0.5' })).status, 503);
    fs.writeFileSync(path.join(carpeta, 'aula', 'config.php'), `<?php return ['token' => '${TOKEN}'];`);
});

test('rechaza el token malo y las direcciones que no son de una red local', async () => {
    assert.equal((await avisar({ token: 'x', ip: '10.0.0.5' })).status, 403);
    assert.equal((await avisar({ ip: '10.0.0.5' })).status, 403);
    assert.equal((await avisar({ 'token[]': TOKEN, ip: '10.0.0.5' })).status, 403);
    for (const ip of ['8.8.8.8', '172.32.0.1', '127.0.0.1', '10.0.0.5/x', '10.0.0.5\r\nX: y', 'sitio.com', '']) {
        assert.equal((await avisar({ token: TOKEN, ip })).status, 400, ip);
    }
    assert.ok(!fs.existsSync(ipJson));
});

test('el ESP32 avisa y el link lleva a su web del aula; guarda solo la última IP y la hora', async () => {
    const esp = crear();
    await new Promise(ok => esp.listen(0, ok));
    try {
        for (const ip of ['192.168.1.40', '10.20.30.40']) assert.equal((await avisar({ token: TOKEN, ip })).status, 200);
        assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(ipJson))).sort(), ['hora', 'ip']);
        assert.deepEqual(fs.readdirSync(path.join(carpeta, 'aula')).filter(f => f.startsWith('ip.json')), ['ip.json']);
        const r = await entrar(), destino = r.headers.get('location');
        assert.equal(r.status, 302);
        assert.equal(destino, 'http://10.20.30.40/aula/');
        assert.match(r.headers.get('cache-control'), /no-store/);
        const enEsp = await fetch(destino.replace('10.20.30.40', `127.0.0.1:${esp.address().port}`));
        assert.match(await enEsp.text(), /Agregar dispositivo/);
        const app = await (await fetch(`${base}/aula/ip.php`)).json();
        assert.equal(app.ip, '10.20.30.40');
        assert.ok(app.hace < 10);
    } finally { esp.closeAllConnections(); esp.close(); }
});

test('a los 30 minutos sin avisos se considera desconectado, y vuelve con el aviso siguiente', async () => {
    envejecer(29 * 60);
    assert.equal((await entrar()).status, 302);
    envejecer(31 * 60);
    assert.equal((await entrar()).status, 503);
    assert.equal((await fetch(`${base}/aula/ip.php`)).status, 404);
    await avisar({ token: TOKEN, ip: '10.20.30.41' });
    assert.equal((await entrar()).headers.get('location'), 'http://10.20.30.41/aula/');
});

test('un ip.json roto o manipulado no redirige a cualquier lado', async () => {
    for (const t of ['', '{', '[]', '"x"', JSON.stringify({ ip: 'sitio.com', hora: 9e9 }), JSON.stringify({ ip: ['10.0.0.1'], hora: 9e9 })]) {
        fs.writeFileSync(ipJson, t);
        assert.equal((await entrar()).status, 503, t);
    }
});
