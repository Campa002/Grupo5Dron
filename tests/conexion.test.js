/**
 * Conexión con el Tello (TelloAdapter.conectar) con un plugin DronNative falso, sin navegador ni dron:
 * hasta 3 intentos de "command", la red se vuelve a pedir en cada uno, la telemetría se escucha antes de
 * "command" y, si no conecta, el mensaje dice la causa real (causaDeConexion).
 *
 * Ejecutar: node --test tests/conexion.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// La app usa el global Plataforma (plataforma.js) para encontrar el plugin
let pluginActual = null;
global.Plataforma = {
    pluginDron: () => pluginActual,
    faltaPlugin: false,
};
const DronAdaptadores = require('../backend/public/js/dron-adaptadores.js');
const { causaDeConexion, TelloAdapter } = DronAdaptadores;

const PERFIL = { id: 'tello-default', tipo_adaptador: 'tello', ip: '192.168.10.1', puerto_comando: 8889 };
const RED_OK = { vinculada: true, motivo: 'Red del Tello encontrada', red: 'wifi', causa: '', ipLocal: '192.168.10.2', esRedTello: true, vpn: false };

/** Plugin falso que anota cada llamada. responder(n) devuelve la respuesta al intento n de "command". */
function pluginFalso({ red = RED_OK, responder = () => ({ respuesta: 'ok' }), diag = {} } = {}) {
    const llamadas = [];
    let commands = 0;
    return {
        llamadas,
        vincularRedWifi: async () => { llamadas.push('vincular'); return typeof red === 'function' ? red() : red; },
        iniciarEscucha: async ({ puerto }) => { llamadas.push(`escucha ${puerto}`); return { activo: true }; },
        detenerEscucha: async ({ puerto }) => { llamadas.push(`cierra ${puerto}`); },
        enviarComando: async ({ mensaje }) => {
            llamadas.push(`tx ${mensaje}`);
            if (mensaje !== 'command') return { respuesta: 'ok' };
            commands++;
            return { puertoLocal: 8889, ...responder(commands) };
        },
        enviarSinRespuesta: async () => ({ enviado: true }),
        cancelarEsperas: async () => ({ canceladas: 0 }),
        diagnostico: async () => ({ version: '2.4.0', ipLocal: '192.168.10.2', esRedTello: true, socketComandos: { puertoLocal: 8889 }, errores: [], ...diag }),
        cerrarConexion: async () => { llamadas.push('cerrarConexion'); },
        addListener: (evento) => { llamadas.push(`oyente ${evento}`); return { remove: async () => {} }; },
    };
}

async function conectarCon(plugin) {
    pluginActual = plugin;
    const a = new TelloAdapter(PERFIL);
    let error = null;
    try { await a.conectar(); } catch (e) { error = e; }
    await a.desconectar(); // corta el bucle rc y el keep-alive
    return { a, error };
}

test('conecta al primer intento: red, oyentes y escucha de telemetría ANTES de "command"', async () => {
    const p = pluginFalso();
    const { error } = await conectarCon(p);
    assert.equal(error, null);
    const i = p.llamadas.indexOf('tx command');
    assert.ok(p.llamadas.indexOf('vincular') < i, 'la red se pide antes de command');
    assert.ok(p.llamadas.indexOf('escucha 8890') < i, 'la telemetría se escucha antes de command');
    assert.ok(p.llamadas.indexOf('oyente telemetria') < i, 'el oyente de telemetría está antes de command');
});

test('si el dron no contesta los dos primeros, conecta al tercer intento (y pide la red en cada uno)', async () => {
    const p = pluginFalso({ responder: n => (n < 3 ? { respuesta: 'timeout', causa: 'timeout', error: 'Sin respuesta en 3000 ms' } : { respuesta: 'ok' }) });
    const { error } = await conectarCon(p);
    assert.equal(error, null);
    assert.equal(p.llamadas.filter(l => l === 'tx command').length, 3);
    assert.equal(p.llamadas.filter(l => l === 'vincular').length, 3);
    assert.equal(p.llamadas.filter(l => l === 'escucha 8890').length, 1, 'la escucha se abre una sola vez');
});

test('sin respuesta en 3 intentos: "El dron no respondió a command", y cierra la conexión para empezar de cero', async () => {
    const p = pluginFalso({ responder: () => ({ respuesta: 'timeout', causa: 'timeout', error: 'Sin respuesta en 3000 ms' }) });
    const { a, error } = await conectarCon(p);
    assert.equal(error.causa, 'sin_respuesta');
    assert.match(error.message, /no respondió a "command"/);
    assert.match(error.detalle, /timeout/);
    assert.equal(a.ultimaCausa, 'sin_respuesta');
    assert.equal(p.llamadas.filter(l => l === 'tx command').length, 3);
    assert.ok(p.llamadas.includes('cerrarConexion'));
});

test('sin red WiFi: "No se encontró la red del Tello"', async () => {
    const p = pluginFalso({
        red: { vinculada: false, motivo: 'No apareció ninguna red WiFi en 5 s', red: 'datos', causa: 'sin_red', vpn: false },
        responder: () => ({ respuesta: 'timeout', causa: 'timeout' }),
    });
    const { error } = await conectarCon(p);
    assert.equal(error.causa, 'sin_red');
    assert.match(error.message, /No se encontró la red del Tello/);
});

test('puerto 8889 ocupado sin otro libre: lo dice y no reintenta en vano', async () => {
    const p = pluginFalso({ responder: () => ({ respuesta: 'error', causa: 'puerto', error: 'No se pudo abrir ningún puerto local' }) });
    const { error } = await conectarCon(p);
    assert.equal(error.causa, 'puerto');
    assert.match(error.message, /puerto 8889 está ocupado/);
    assert.equal(p.llamadas.filter(l => l === 'tx command').length, 1);
});

test('sin plugin en la app instalada: "Falta el plugin nativo"', async () => {
    global.Plataforma.faltaPlugin = true;
    try {
        const { error } = await conectarCon(null);
        assert.equal(error.causa, 'sin_plugin');
        assert.match(error.message, /Falta el plugin nativo/);
    } finally {
        global.Plataforma.faltaPlugin = false;
    }
});

test('causaDeConexion: VPN, otro WiFi, envío fallido y puerto ocupado con otro libre', () => {
    assert.equal(causaDeConexion({ red: { vinculada: false, causa: 'vpn', vpn: true } }).causa, 'vpn');
    assert.equal(causaDeConexion({ red: { vinculada: true, ipLocal: '192.168.10.2' }, comando: { causa: 'timeout' }, diag: { vpn: true } }).causa, 'vpn');
    const otra = causaDeConexion({ red: { vinculada: true, ipLocal: '192.168.0.15' }, comando: { causa: 'timeout' } });
    assert.equal(otra.causa, 'otra_red');
    assert.match(otra.mensaje, /otro WiFi \(192\.168\.0\.15\)/);
    assert.equal(causaDeConexion({ red: RED_OK, comando: { causa: 'envio' } }).causa, 'envio');
    const ocupado = causaDeConexion({ red: RED_OK, comando: { causa: 'timeout' }, diag: { socketComandos: { puertoPreferidoOcupado: true, puertoLocal: 40123 } } });
    assert.equal(ocupado.causa, 'sin_respuesta');
    assert.match(ocupado.mensaje, /8889 estaba ocupado: se usó el 40123/);
    assert.equal(causaDeConexion({ sinPlugin: true }).causa, 'navegador');
});

test('textoDiagnostico arma el informe del plugin (y avisa si el plugin es viejo)', () => {
    const t = DronAdaptadores.textoDiagnostico({
        version: '2.4.0', sdkAndroid: 36, modelo: 'samsung SM-A065M', nombreWifi: 'TELLO-FCD710', ipLocal: '192.168.10.2', esRedTello: true,
        redVinculada: true, bindProceso: true, pedidoDeRed: true, vpn: false,
        socketComandos: { abierto: true, puertoLocal: 8889, puertoPreferido: 8889, puertoPreferidoOcupado: false, vinculadoAlWifi: true },
        escuchas: [{ puerto: 8890 }], redes: [{ tipo: 'wifi', ip: '192.168.10.2', internet: false, primerPlano: true, elegida: true }, { tipo: 'datos', ip: '10.1.2.3', internet: true }],
        errores: ['[10:00:00] algo'], ultimoError: 'algo',
    }).join('\n');
    assert.match(t, /v2\.4\.0/);
    assert.match(t, /TELLO-FCD710/);
    assert.match(t, /abierto en el puerto 8889/);
    assert.match(t, /wifi 192\.168\.10\.2 · internet: no · primer plano: sí · ELEGIDA/);
    assert.match(t, /Último error del plugin: algo/);
    assert.match(DronAdaptadores.textoDiagnostico(null).join(''), /anterior a la 2\.4\.0/);
});
