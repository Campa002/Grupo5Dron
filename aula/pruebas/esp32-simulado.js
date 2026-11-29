// ESP32 del aula simulado: los mismos endpoints que el sketch, para probar la web y la app sin la placa.
// Uso: node aula/pruebas/esp32-simulado.js [puerto] [ms hasta que "llega" la señal al aprender]
// Sirve la página del mismo archivo que usa el sketch (pagina_aula.h). Solo para pruebas.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const MAX_SIGNALS = 20;
const PAGINA = path.join(__dirname, '..', 'firmware-esp32', 'sketch_nov17a', 'pagina_aula.h');

function paginaAula() {
    return /R"PAGINA\(([\s\S]*)\)PAGINA"/.exec(fs.readFileSync(PAGINA, 'utf8'))[1];
}

function crear({ msAprender = 1500, senales = [] } = {}) {
    const slots = new Array(MAX_SIGNALS).fill(null);
    senales.forEach((s, i) => { slots[i] = { ...s }; });
    let luces = 'off', aprendiendo = null, estado = { status: 'idle', message: 'Sin aprendizaje activo.' };

    // Igual que en el sketch: los largos se cuentan en bytes
    const valido = (t, max) => t.length > 0 && Buffer.byteLength(t) < max;
    const igual = (a, b) => a.toLowerCase() === b.toLowerCase();
    const ranura = (d, a) => {
        const i = slots.findIndex(s => s && igual(s.device, d) && igual(s.action, a));
        return i !== -1 ? i : slots.indexOf(null);
    };

    function aprender(device, action) {
        if (aprendiendo) return 'Ya hay un aprendizaje en curso.';
        if (!valido(device, 32) || !valido(action, 16)) return 'Nombre o accion invalida.';
        if (ranura(device, action) === -1) return 'No hay espacio disponible.';
        estado = { status: 'learning', message: 'Esperando señal del control remoto.' };
        aprendiendo = setTimeout(() => {
            slots[ranura(device, action)] = { device, action };
            aprendiendo = null;
            estado = { status: 'success', message: 'Señal guardada correctamente.' };
        }, msAprender);
        return '';
    }

    const rutas = {
        'GET /': () => [200, paginaAula(), 'text/html; charset=utf-8'],
        'GET /aula/': () => [200, paginaAula(), 'text/html; charset=utf-8'],
        'GET /status': () => [200, 'IR UNIVERSAL OK', 'text/plain'],
        'GET /luces': () => [200, { estado: luces }],
        'POST /luces': a => {
            if (a.estado !== 'on' && a.estado !== 'off') return [400, { success: false, message: 'El estado tiene que ser on u off.' }];
            luces = a.estado;
            return [200, { success: true, estado: luces, message: `Luces ${luces === 'on' ? 'encendidas' : 'apagadas'}.` }];
        },
        'GET /signals': () => [200, { signals: slots.map((s, i) => s && { id: i + 1, ...s }).filter(Boolean) }],
        'POST /learn': a => {
            const error = aprender((a.device || '').trim(), (a.action || '').trim());
            return error ? [400, { success: false, message: error }] : [200, { success: true, message: 'Aprendizaje iniciado.' }];
        },
        'GET /learning': () => [200, { ...estado, learning: !!aprendiendo, device: '', action: '' }],
        'POST /cancel': () => {
            if (!aprendiendo) return [400, { success: false, message: 'No hay aprendizaje activo.' }];
            clearTimeout(aprendiendo); aprendiendo = null;
            estado = { status: 'cancelled', message: 'Aprendizaje cancelado.' };
            return [200, { success: true, message: 'Aprendizaje cancelado.' }];
        },
        'POST /delete': a => {
            if (aprendiendo) return [409, { success: false, message: 'No se pueden borrar señales durante el aprendizaje.' }];
            const id = parseInt(a.id, 10);
            if (!(id >= 1 && id <= MAX_SIGNALS)) return [400, { success: false, message: 'ID invalido.' }];
            if (!slots[id - 1]) return [404, { success: false, message: 'La señal no existe.' }];
            slots[id - 1] = null;
            return [200, { success: true, message: 'Señal eliminada correctamente.' }];
        },
        'POST /label': a => {
            const s = slots[parseInt(a.id, 10) - 1], d = (a.device || '').trim(), ac = (a.action || '').trim();
            if (!s || !valido(d, 32) || !valido(ac, 16)) return [400, { success: false, message: 'No se pudo actualizar la identificacion.' }];
            s.device = d; s.action = ac;
            return [200, { success: true, message: 'Identificacion actualizada.' }];
        },
        'POST /transmit': a => {
            if (aprendiendo) return [409, { success: false, message: 'No se puede transmitir durante el aprendizaje.' }];
            return slots[parseInt(a.id, 10) - 1] ? [200, { success: true, message: 'Transmision enviada.' }]
                : [400, { success: false, message: 'No se pudo transmitir la señal.' }];
        },
    };

    const servidor = http.createServer((req, res) => {
        let cuerpo = '';
        req.on('data', d => { cuerpo += d; });
        req.on('end', () => {
            const f = rutas[`${req.method} ${req.url.split('?')[0]}`];
            const [codigo, datos, tipo] = f ? f(Object.fromEntries(new URLSearchParams(cuerpo)))
                : [404, { success: false, message: 'Esa dirección no existe.' }];
            res.writeHead(codigo, { 'Content-Type': tipo || 'application/json; charset=utf-8', Connection: 'close' });
            res.end(typeof datos === 'string' ? datos : JSON.stringify(datos));
        });
    });
    servidor.on('close', () => clearTimeout(aprendiendo));
    return servidor;
}

if (require.main === module) {
    const puerto = Number(process.argv[2]) || 8092;
    crear({
        msAprender: Number(process.argv[3]) || 1500,
        senales: [{ device: 'Proyector', action: 'ON' }, { device: 'Proyector', action: 'OFF' }, { device: 'Aire del aula', action: 'ON' }],
    }).listen(puerto, () => console.log(`ESP32 simulado en http://localhost:${puerto}`));
}

module.exports = { crear };
