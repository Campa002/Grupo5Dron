#!/usr/bin/env node
/**
 * Tello simulado para la computadora — Grupo 5: Control de Sistemas y Dron
 *
 * Escucha UDP como el DJI Tello y contesta como él, para probar la conexión sin el dron:
 *  - "command" → "ok" y desde ahí manda telemetría falsa (10 por segundo) al puerto 8890 de quien le habló;
 *  - "battery?" → la batería; "height?", "time?", "speed?" → un número;
 *  - "takeoff" → "ok" a los 2 s (sube a 80 cm); "land" → "ok" a 1 s; "emergency" → apaga los motores;
 *  - "rc a b c d" → no contesta (como el de verdad) y mueve la altura con el tercer valor;
 *  - "streamon" / "streamoff" → "ok" (no manda video);
 *  - cualquier otro → "ok".
 * El Tello contesta al IP:puerto desde el que le hablaron: el simulador hace lo mismo.
 *
 * Uso:
 *   node scripts/tello-simulado.js                  (escucha en el puerto 8889)
 *   node scripts/tello-simulado.js --puerto 9889    (otro puerto)
 *   node scripts/tello-simulado.js --mudo           (no contesta nunca: para ver los mensajes de error)
 *   node scripts/tello-simulado.js --silencioso     (sin mostrar cada mensaje)
 *
 * Con el celular: conectá la computadora y el celular al mismo WiFi, corré el simulador en la computadora
 * y, en la app, Prueba Tello (modo técnico) → Destino: poné la IP de la computadora y el puerto 8889 →
 * "command" (modo SDK). La cabina siempre le habla a 192.168.10.1 (la IP del Tello de verdad).
 *
 * También lo usa tests/tello-simulado.test.js (crearTelloSimulado, sin abrir la consola).
 */
'use strict';

const dgram = require('dgram');

/**
 * Crea un Tello simulado.
 * @param {{puerto?:number, host?:string, mudo?:boolean, puertoTelemetria?:number, log?:Function}} op
 * @returns {Promise<{puerto:number, cerrar:Function, estado:Object, recibidos:string[]}>}
 */
function crearTelloSimulado(op = {}) {
    const puertoTelemetria = op.puertoTelemetria ?? 8890;
    const log = op.log || (() => {});
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const estado = { sdk: false, bateria: 87, altura: 0, motores: false, time: 0, vgx: 0, vgy: 0 };
    const recibidos = [];
    let cliente = null;
    let intervaloTelemetria = null;
    const temporizadores = new Set();

    const despues = (ms, fn) => {
        const t = setTimeout(() => { temporizadores.delete(t); fn(); }, ms);
        temporizadores.add(t);
    };

    const responder = (texto, rinfo) => {
        if (op.mudo) return;
        socket.send(Buffer.from(texto), rinfo.port, rinfo.address);
        log(`  -> ${rinfo.address}:${rinfo.port}  ${texto}`);
    };

    const telemetria = () =>
        `pitch:0;roll:0;yaw:0;vgx:${estado.vgx};vgy:${estado.vgy};vgz:0;templ:60;temph:63;tof:${estado.altura + 10};` +
        `h:${estado.altura};bat:${estado.bateria};baro:0.00;time:${estado.time};agx:0.00;agy:0.00;agz:-1000.00;\r\n`;

    const empezarTelemetria = () => {
        if (intervaloTelemetria || op.mudo) return;
        intervaloTelemetria = setInterval(() => {
            if (!cliente) return;
            if (estado.motores) estado.time += 0.1;
            socket.send(Buffer.from(telemetria()), puertoTelemetria, cliente.address);
        }, 100);
    };

    socket.on('message', (buf, rinfo) => {
        const msg = buf.toString('utf8').trim();
        recibidos.push(msg);
        if (!msg.startsWith('rc ')) log(`<- ${rinfo.address}:${rinfo.port}  ${msg}`);
        cliente = { address: rinfo.address, port: rinfo.port };
        if (msg === 'command') { estado.sdk = true; empezarTelemetria(); responder('ok', rinfo); return; }
        if (msg === 'battery?') { responder(String(estado.bateria), rinfo); return; }
        if (msg === 'height?') { responder(`${Math.round(estado.altura / 10)}dm`, rinfo); return; }
        if (msg === 'time?') { responder(`${Math.round(estado.time)}s`, rinfo); return; }
        if (msg === 'speed?') { responder('10.0', rinfo); return; }
        if (msg.startsWith('rc ')) {
            const [, , pitch, throttle] = msg.split(/\s+/).map(Number);
            if (estado.motores) {
                estado.altura = Math.max(30, Math.min(300, estado.altura + Math.round((throttle || 0) / 10)));
                estado.vgx = Math.round((pitch || 0) / 10);
            }
            return; // el rc no tiene respuesta
        }
        if (msg === 'takeoff') {
            estado.motores = true;
            despues(2000, () => { estado.altura = 80; responder('ok', rinfo); });
            return;
        }
        if (msg === 'land') {
            despues(1000, () => { estado.altura = 0; estado.motores = false; estado.vgx = 0; responder('ok', rinfo); });
            return;
        }
        if (msg === 'emergency') { estado.motores = false; estado.altura = 0; responder('ok', rinfo); return; }
        responder('ok', rinfo);
    });

    return new Promise((resolve, reject) => {
        socket.once('error', reject);
        socket.bind(op.puerto ?? 8889, op.host ?? '0.0.0.0', () => {
            resolve({
                puerto: socket.address().port,
                estado,
                recibidos,
                cerrar: () => new Promise(r => {
                    clearInterval(intervaloTelemetria);
                    for (const t of temporizadores) clearTimeout(t);
                    socket.close(() => r());
                }),
            });
        });
    });
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const valor = (nombre, def) => { const i = args.indexOf(nombre); return i >= 0 ? Number(args[i + 1]) : def; };
    crearTelloSimulado({
        puerto: valor('--puerto', 8889),
        mudo: args.includes('--mudo'),
        log: args.includes('--silencioso') ? () => {} : (t) => console.log(t),
    }).then(t => {
        console.log(`Tello simulado escuchando en el puerto UDP ${t.puerto}${args.includes('--mudo') ? ' (mudo: no contesta)' : ''}. Ctrl+C para terminar.`);
    }).catch(e => {
        console.error(`No se pudo abrir el puerto: ${e.message}`);
        process.exit(1);
    });
}

module.exports = { crearTelloSimulado };
