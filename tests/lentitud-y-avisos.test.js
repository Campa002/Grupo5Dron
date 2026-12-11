/**
 * Seguimiento con un celular lento y avisos de la app.
 * - Si el análisis se pone lento, el seguimiento NO se apaga: el dron queda quieto (rc 0 0 0 0) y, cuando la
 *   velocidad vuelve, lo sigue de nuevo (más despacio si el celular es lento).
 * - Los primeros segundos (WebGL compilando) no cuentan: mientras tanto el dron queda quieto.
 * - Avisos: uno solo a la vez y sin repetir el mismo mensaje.
 * - "Seguir persona": la cara se busca cada pocos cuadros y, entre medio, se mueve con el cuerpo.
 *
 * Ejecutar: node --test tests/lentitud-y-avisos.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Seguimiento = require('../backend/public/js/dron-seguimiento.js');
const Avisos = require('../backend/public/js/avisos.js');

const A = { ...Seguimiento.AJUSTES_POR_DEFECTO };
const L = Seguimiento.LIMITES_CONTROL_REAL;

/**
 * Lo que hace la cabina (dron.js, _onSeguimientoComando) en cada paso de control, sin DOM:
 * 'mandar' escribe los ejes; 'quieto' frena (ejes en 0) y deja de mandar; 'esperar' no toca nada (ya están en 0);
 * 'detener' apaga el seguimiento.
 */
function cabina() {
    const estado = { activo: true, mandando: false, ejes: { lr: 0, fb: 0, ud: 0, yaw: 0 }, acciones: [] };
    estado.paso = (cmd, condiciones) => {
        const d = Seguimiento.decidirSeguimiento({ enVuelo: true, conexionOk: true, maniobra: false, condiciones, mandando: estado.mandando });
        estado.acciones.push(d.accion);
        if (d.accion === 'detener') { estado.activo = false; estado.mandando = false; estado.ejes = { lr: 0, fb: 0, ud: 0, yaw: 0 }; }
        if (d.accion === 'quieto') { estado.mandando = false; estado.ejes = { lr: 0, fb: 0, ud: 0, yaw: 0 }; }
        if (d.accion === 'mandar') {
            estado.mandando = true;
            estado.ejes = Seguimiento.comandoControlReal(cmd, 'siguiendo', L, Seguimiento.factorVelocidad(condiciones.fps, A));
        }
        return d;
    };
    return estado;
}

const contexto = { enVuelo: true, alturaCm: 120, bateria: 80, telemetriaOk: true, backend: 'webgl' };
const cond = (fps, calentando = false) => ({ ...Seguimiento.condicionesControlReal({ ...contexto, fps, calentando }, A), fps });

test('lento en vuelo: el seguimiento sigue activo y manda rc 0 0 0 0; cuando vuelve la velocidad, lo sigue de nuevo', () => {
    const c = cabina();
    const cmd = { yaw: 0.3, ud: 0.1, fb: 0.2 };
    c.paso(cmd, cond(8));
    assert.ok(c.mandando);
    assert.notEqual(Seguimiento.textoRc(c.ejes), 'rc 0 0 0 0');
    // Se pone lento (2 detecciones por segundo) durante 5 s de pasos de control
    const rcLento = [];
    for (let i = 0; i < 75; i++) {
        const d = c.paso(cmd, cond(2));
        assert.ok(d.lento, 'la cabina muestra "Analizando…"');
        rcLento.push(Seguimiento.textoRc(c.ejes));
    }
    assert.ok(c.activo, 'el seguimiento no se apagó');
    assert.ok(!c.acciones.includes('detener'));
    assert.deepEqual([...new Set(rcLento)], ['rc 0 0 0 0']);
    assert.equal(c.acciones[1], 'quieto', 'frena en el primer paso lento');
    // Vuelve a 3,5 por segundo: lo sigue, más despacio que con 8
    c.paso(cmd, cond(3.5));
    assert.ok(c.mandando && c.activo);
    assert.ok(c.ejes.yaw > 0 && c.ejes.yaw < L.yaw, `giro ${c.ejes.yaw} (más despacio que ${L.yaw})`);
    c.paso(cmd, cond(8));
    assert.ok(Math.abs(c.ejes.yaw - L.yaw) < 1e-9, 'rápido otra vez: los límites de siempre');
});

test('con pocas detecciones por segundo nunca se mueve (de 0 a 2,9 por segundo, ningún eje distinto de 0)', () => {
    for (let fps = 0; fps < A.fpsMinReal; fps += 0.1) {
        const c = cabina();
        c.paso({ yaw: 0.9, ud: 0.9, fb: 0.9 }, cond(fps));
        assert.equal(Seguimiento.textoRc(c.ejes), 'rc 0 0 0 0', `fps ${fps.toFixed(1)}`);
    }
});

test('calentando: los primeros segundos el dron queda quieto aunque las detecciones vayan rápido', () => {
    const c = cabina();
    const d = c.paso({ yaw: 0.3, ud: 0, fb: 0.2 }, cond(9, true));
    assert.equal(d.accion, 'esperar');
    assert.ok(d.lento);
    assert.match(d.motivo, /preparando el análisis/);
    assert.equal(Seguimiento.textoRc(c.ejes), 'rc 0 0 0 0');
});

test('el modo técnico muestra las detecciones por segundo y el tiempo de cada modelo', () => {
    const texto = Seguimiento.textoRendimiento({ fps: 4.2, tiempos: { lienzo: 3, coco: 180, caras: 40, huella: null } });
    assert.equal(texto, '4,2 det/s · COCO 180 · caras 40 · lienzo 3 ms');
    assert.match(Seguimiento.textoRendimiento({ calentando: true }), /Calentando/);
});

test('ajustes guardados con la imagen grande de antes (480 px) pasan a la nueva (320 px)', () => {
    const almacen = {};
    global.localStorage = { getItem: k => almacen[k] ?? null, setItem: (k, v) => { almacen[k] = String(v); }, removeItem: k => { delete almacen[k]; } };
    try {
        Seguimiento.guardarAjustes({ anchoAnalisis: 480 });
        assert.equal(Seguimiento.ajustesActuales().anchoAnalisis, 320);
        Seguimiento.guardarAjustes({ anchoAnalisis: 640 });
        assert.equal(Seguimiento.ajustesActuales().anchoAnalisis, 640, 'uno elegido a mano se respeta');
    } finally {
        delete global.localStorage;
    }
});

test('Seguir persona: entre búsquedas de caras, la cara se mueve con su cuerpo (no salta de cara a cuerpo)', () => {
    const cuerpoAntes = { x: 0.4, y: 0.2, w: 0.2, h: 0.6 };
    const cara = { x: 0.46, y: 0.22, w: 0.08, h: 0.08, p: 0.95 };
    const cuerpoAhora = { x: 0.5, y: 0.25, w: 0.2, h: 0.6 };
    const [f] = Seguimiento.proyectarCaras([cara], [cuerpoAntes], [cuerpoAhora]);
    assert.ok(Math.abs(f.x - 0.56) < 1e-9 && Math.abs(f.y - 0.27) < 1e-9, JSON.stringify(f));
    assert.equal(f.p, 0.95);
    const [cand] = Seguimiento.combinarPersonas([{ clase: 'person', score: 0.9, ...cuerpoAhora }], [f], A);
    assert.equal(cand.tipo, 'cara', 'sigue siendo la cara');
    // Si el cuerpo ya no está, la cara se descarta; si era una cara sin cuerpo (muy cerca), queda donde estaba
    assert.equal(Seguimiento.proyectarCaras([cara], [cuerpoAntes], []).length, 0);
    assert.equal(Seguimiento.proyectarCaras([cara], [], []).length, 1);
});

test('la pérdida por tiempo espera más con un celular lento (no se "pierde" entre dos análisis)', () => {
    const sel = new Seguimiento.Selector(A);
    const p = { clase: 'person', score: 0.92, x: 0.4, y: 0.2, w: 0.2, h: 0.6 };
    for (let i = 0; i < 8; i++) sel.actualizar([p], i * 400);
    assert.equal(sel.estado, 'siguiendo');
    sel.toleranciaMinMs = 3000 / 1.5; // 1,5 análisis por segundo
    sel.revisarTiempo(7 * 400 + 1800);
    assert.equal(sel.estado, 'siguiendo', 'a los 1,8 s sin análisis nuevo todavía no');
    sel.revisarTiempo(7 * 400 + 2100);
    assert.equal(sel.estado, 'perdido');
});

test('avisos: el mismo mensaje no se repite (ni mientras se ve ni enseguida después)', () => {
    const c = new Avisos.ColaAvisos();
    assert.equal(c.pedir({ texto: 'Objetivo perdido', tipo: 'advertencia' }, 0).accion, 'mostrar');
    assert.equal(c.pedir({ texto: 'Objetivo perdido', tipo: 'advertencia' }, 500).accion, 'extender');
    assert.equal(c.terminar(4000), null);
    assert.equal(c.pedir({ texto: 'Objetivo perdido', tipo: 'advertencia' }, 5000).accion, 'ignorar');
    assert.equal(c.pedir({ texto: 'Objetivo perdido', tipo: 'advertencia' }, 4000 + c.repetirMs).accion, 'mostrar', 'mucho después, sí');
});

test('avisos: uno solo a la vez; uno nuevo reemplaza al actual, pero uno menos importante espera', () => {
    const c = new Avisos.ColaAvisos();
    c.pedir({ texto: 'Despegue completado.', tipo: 'exito' }, 0);
    assert.equal(c.pedir({ texto: 'Se cortó la conexión', tipo: 'error' }, 100).accion, 'mostrar');
    assert.equal(c.actual.texto, 'Se cortó la conexión');
    assert.equal(c.pedir({ texto: 'Inclinación apagada.', tipo: 'info' }, 200).accion, 'esperar');
    assert.equal(c.pedir({ texto: 'Inclinación apagada.', tipo: 'info' }, 300).accion, 'ignorar', 'no se encola dos veces');
    assert.equal(c.actual.texto, 'Se cortó la conexión', 'sigue el error');
    assert.equal(c.terminar(5000).texto, 'Inclinación apagada.');
    // El que fue reemplazado no vuelve a aparecer enseguida
    assert.equal(c.pedir({ texto: 'Despegue completado.', tipo: 'exito' }, 5100).accion, 'ignorar');
});
