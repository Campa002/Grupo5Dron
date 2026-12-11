/**
 * Pruebas del Tello simulado (scripts/tello-simulado.js): contesta como el dron y manda telemetría al 8890
 * de quien le habló. Así se pueden probar la conexión y el plugin sin el dron.
 * Ejecutar: node --test tests/tello-simulado.test.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('dgram');
const { crearTelloSimulado } = require('../scripts/tello-simulado.js');

/** Cliente UDP: manda y espera la respuesta (o "timeout"). */
function cliente() {
    const s = dgram.createSocket('udp4');
    const pendientes = [];
    s.on('message', m => { const p = pendientes.shift(); if (p) p(m.toString()); });
    return new Promise(res => s.bind(0, '127.0.0.1', () => res({
        socket: s,
        puerto: s.address().port,
        pedir: (puerto, msg, ms = 1500) => new Promise(r => {
            const t = setTimeout(() => { pendientes.splice(pendientes.indexOf(fin), 1); r('timeout'); }, ms);
            const fin = v => { clearTimeout(t); r(v); };
            pendientes.push(fin);
            s.send(Buffer.from(msg), puerto, '127.0.0.1');
        }),
        mandar: (puerto, msg) => s.send(Buffer.from(msg), puerto, '127.0.0.1'),
        cerrar: () => new Promise(r => s.close(r)),
    })));
}

/** Escucha la telemetría en un puerto y junta los paquetes. */
function escucharTelemetria() {
    const s = dgram.createSocket('udp4');
    const paquetes = [];
    s.on('message', m => paquetes.push(m.toString()));
    return new Promise(res => s.bind(0, '127.0.0.1', () => res({ puerto: s.address().port, paquetes, cerrar: () => new Promise(r => s.close(r)) })));
}

test('contesta ok a command y la batería a battery?; el rc no tiene respuesta', async () => {
    const tel = await escucharTelemetria();
    const tello = await crearTelloSimulado({ puerto: 0, host: '127.0.0.1', puertoTelemetria: tel.puerto });
    const c = await cliente();
    try {
        assert.equal(await c.pedir(tello.puerto, 'command'), 'ok');
        assert.equal(await c.pedir(tello.puerto, 'battery?'), '87');
        assert.equal(await c.pedir(tello.puerto, 'rc 0 0 0 0', 300), 'timeout');
        assert.equal(await c.pedir(tello.puerto, 'streamon'), 'ok');
    } finally {
        await c.cerrar(); await tello.cerrar(); await tel.cerrar();
    }
});

test('después de command manda telemetría con h, bat y time', async () => {
    const tel = await escucharTelemetria();
    const tello = await crearTelloSimulado({ puerto: 0, host: '127.0.0.1', puertoTelemetria: tel.puerto });
    const c = await cliente();
    try {
        await new Promise(r => setTimeout(r, 250));
        assert.equal(tel.paquetes.length, 0, 'antes de command no manda nada');
        await c.pedir(tello.puerto, 'command');
        await new Promise(r => setTimeout(r, 350));
        assert.ok(tel.paquetes.length >= 2, `llegaron ${tel.paquetes.length} paquetes`);
        assert.match(tel.paquetes[0], /h:0;bat:87;.*time:/);
    } finally {
        await c.cerrar(); await tello.cerrar(); await tel.cerrar();
    }
});

test('despega (ok a los 2 s, 80 cm), el rc sube y aterriza', async () => {
    const tel = await escucharTelemetria();
    const tello = await crearTelloSimulado({ puerto: 0, host: '127.0.0.1', puertoTelemetria: tel.puerto });
    const c = await cliente();
    try {
        await c.pedir(tello.puerto, 'command');
        assert.equal(await c.pedir(tello.puerto, 'takeoff', 3000), 'ok');
        assert.equal(tello.estado.altura, 80);
        c.mandar(tello.puerto, 'rc 0 0 50 0');
        await new Promise(r => setTimeout(r, 100));
        assert.ok(tello.estado.altura > 80, 'el rc con altura positiva lo sube');
        assert.equal(await c.pedir(tello.puerto, 'land', 2000), 'ok');
        assert.equal(tello.estado.altura, 0);
    } finally {
        await c.cerrar(); await tello.cerrar(); await tel.cerrar();
    }
});

test('mudo: no contesta (para ver qué dice la app cuando el dron no responde)', async () => {
    const tello = await crearTelloSimulado({ puerto: 0, host: '127.0.0.1', mudo: true });
    const c = await cliente();
    try {
        assert.equal(await c.pedir(tello.puerto, 'command', 300), 'timeout');
        assert.deepEqual(tello.recibidos, ['command']);
    } finally {
        await c.cerrar(); await tello.cerrar();
    }
});
