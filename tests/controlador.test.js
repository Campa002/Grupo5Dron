/**
 * Controlador del seguimiento con el dron real (puro, sin navegador ni dron):
 * a dónde gira, si avanza (nunca retrocede solo), el tamaño ideal de cada objeto, la seguridad cuando está muy cerca,
 * los límites del control real, el orden de los ejes en el rc y la velocidad con un celular lento.
 *
 * Ejecutar: node --test tests/controlador.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Seguimiento = require('../backend/public/js/dron-seguimiento.js');

global.Plataforma = { pluginDron: () => null, faltaPlugin: false };
const { TelloAdapter } = require('../backend/public/js/dron-adaptadores.js');

const A = Seguimiento.ajustesActuales();
const C = Seguimiento.Controlador;
const L = Seguimiento.LIMITES_CONTROL_REAL;
const cmd = ob => C.comandoDeseado(ob, A);
const real = (c, escala) => Seguimiento.comandoControlReal(c, 'siguiendo', L, escala);

// Recuadros (centro y alto en fracciones de la imagen)
const cuerpo = (cx, cy, h) => ({ cx, cy, h, w: h * 0.4, tipo: 'cuerpo', clase: 'person' });
const cara = (cx, cy, h) => ({ cx, cy, h, w: h, tipo: 'cara', clase: 'person' });
const objeto = (clase, cx, cy, h) => ({ cx, cy, h, w: h * 0.5, tipo: 'objeto', clase });

test('distancias: la cara a ~1,7 m y el cuerpo a ~2 m (dentro de 1,5 a 2,2 m)', () => {
    const distancia = (altoReal, fraccion) => altoReal / (1.055 * fraccion);
    const dCara = distancia(0.2, A.alturaObjetivoCara);
    const dCuerpo = distancia(1.7, A.alturaObjetivo);
    assert.ok(dCara >= 1.5 && dCara <= 2.0, `cara a ${dCara.toFixed(2)} m`);
    assert.ok(dCuerpo >= 1.8 && dCuerpo <= 2.3, `cuerpo a ${dCuerpo.toFixed(2)} m`);
});

test('recuadro chico y centrado → avanza (fb > 0), sin girar ni subir', () => {
    const c = cmd(cuerpo(0.5, 0.5, 0.3));
    assert.ok(c.fb > 0, `fb ${c.fb}`);
    assert.equal(c.yaw, 0);
    assert.equal(c.ud, 0);
    assert.ok(cmd(cara(0.5, 0.5, 0.05)).fb > 0, 'con la cara chica también avanza');
});

test('recuadro grande (más cerca que el ideal) → no retrocede: fb 0, pero sigue girando y subiendo/bajando', () => {
    assert.equal(cmd(cuerpo(0.5, 0.5, 0.84)).fb, 0);
    assert.equal(cmd(cara(0.5, 0.5, 0.2)).fb, 0);
    const c = cmd(cara(0.2, 0.3, 0.3));
    assert.equal(c.fb, 0);
    assert.ok(c.yaw < 0, 'gira hacia la cara');
    assert.ok(c.ud > 0, 'sube hacia la cara');
});

test('nunca retrocede solo, a ninguna distancia ni con ningún objetivo', () => {
    for (let h = 0.02; h <= 1; h += 0.02) {
        for (const ob of [cuerpo(0.5, 0.5, h), cara(0.5, 0.5, h), objeto('bottle', 0.5, 0.5, h), objeto('chair', 0.5, 0.5, h)]) {
            assert.ok(cmd(ob).fb >= 0, `${ob.tipo}/${ob.clase} h=${h.toFixed(2)} fb=${cmd(ob).fb}`);
        }
    }
});

test('a la distancia ideal no avanza ni retrocede', () => {
    assert.equal(cmd(cuerpo(0.5, 0.5, A.alturaObjetivo)).fb, 0);
    assert.equal(cmd(cara(0.5, 0.5, A.alturaObjetivoCara)).fb, 0);
});

test('recuadro a la izquierda → gira a la izquierda (yaw < 0); a la derecha → yaw > 0', () => {
    assert.ok(cmd(cara(0.2, 0.5, A.alturaObjetivoCara)).yaw < 0);
    assert.ok(cmd(cara(0.8, 0.5, A.alturaObjetivoCara)).yaw > 0);
});

test('objetivo arriba → sube; abajo → baja', () => {
    assert.ok(cmd(cara(0.5, 0.25, A.alturaObjetivoCara)).ud > 0);
    assert.ok(cmd(cara(0.5, 0.75, A.alturaObjetivoCara)).ud < 0);
});

test('objetivo perdido (o buscando, o confirmando) → todo en 0 (rc 0 0 0 0)', () => {
    const fuerte = { yaw: 0.3, ud: 0.3, fb: 0.3 };
    for (const estado of ['perdido', 'buscando', 'confirmando', 'apagado']) {
        assert.deepEqual(Seguimiento.comandoControlReal(fuerte, estado), { lr: 0, fb: 0, ud: 0, yaw: 0 }, estado);
    }
    assert.equal(Seguimiento.textoRc(Seguimiento.comandoControlReal(fuerte, 'perdido')), 'rc 0 0 0 0');
});

test('muy cerca (el recuadro ocupa casi toda la imagen) → ni avanza ni retrocede', () => {
    assert.equal(cmd(cuerpo(0.5, 0.5, 0.9)).fb, 0);
    // Una silla muy ancha aunque se vea baja (más chica que su ideal): está cerca, no avanza
    const ancho = cmd({ ...objeto('chair', 0.5, 0.5, 0.3), w: 0.9 });
    assert.equal(ancho.fb, 0, 'un recuadro muy ancho también es estar cerca');
});

test('recuadro cortado abajo (las piernas fuera) aunque se vea chico → no avanza', () => {
    // Persona cerca: se ve de la cintura para arriba y el recuadro toca el borde de abajo
    const c = cmd({ ...cuerpo(0.5, 0.75, 0.5) });
    assert.ok(c.fb <= 0, `fb ${c.fb}`);
    // La cara cortada arriba (el dron está muy bajo y cerca) tampoco hace avanzar
    assert.ok(cmd(cara(0.5, 0.04, 0.08)).fb <= 0);
});

test('objetos: el tamaño ideal depende del objeto (una botella chica, una silla grande)', () => {
    const botella = Seguimiento.alturaIdealObjeto('bottle', A);
    const silla = Seguimiento.alturaIdealObjeto('chair', A);
    const taza = Seguimiento.alturaIdealObjeto('cup', A);
    assert.ok(botella > 0.12 && botella < 0.2, `botella ${botella}`);
    assert.ok(silla > 0.45 && silla <= 0.6, `silla ${silla}`);
    assert.equal(taza, 0.08, 'los muy chicos tienen un mínimo: no se acerca de más');
    assert.equal(Seguimiento.alturaIdealObjeto('auto-desconocido', A) > 0, true);
    // Botella chica en la imagen → avanza; botella grande → queda en el lugar (no retrocede)
    assert.ok(cmd(objeto('bottle', 0.5, 0.5, 0.06)).fb > 0);
    assert.equal(cmd(objeto('bottle', 0.5, 0.5, 0.35)).fb, 0);
    // Una botella a su tamaño ideal no se mueve (con el ideal del cuerpo se habría acercado de más)
    assert.equal(cmd(objeto('bottle', 0.5, 0.5, botella)).fb, 0);
});

test('límites del control real: nunca de costado, giro hasta 20, altura y avance hasta 15', () => {
    const r = real({ yaw: 0.9, ud: -0.9, fb: 0.9 });
    assert.equal(r.lr, 0);
    assert.ok(Math.abs(r.yaw - L.yaw) < 1e-9);
    assert.ok(Math.abs(r.ud + L.ud) < 1e-9);
    assert.ok(Math.abs(r.fb - L.fb) < 1e-9);
    assert.equal(real({ yaw: 0.03, ud: 0, fb: 0 }).yaw, 0, 'zona muerta: por debajo de 4 no manda');
});

test('celular lento: de 3 a 4 detecciones por segundo se mueve más despacio; con menos, no se mueve', () => {
    assert.equal(Seguimiento.factorVelocidad(8, A), 1);
    assert.equal(Seguimiento.factorVelocidad(4, A), 1);
    assert.ok(Math.abs(Seguimiento.factorVelocidad(3, A) - 0.75) < 1e-9);
    assert.equal(Seguimiento.factorVelocidad(2.5, A), 0);
    const r = real({ yaw: 0.9, ud: 0, fb: 0.9 }, Seguimiento.factorVelocidad(3, A));
    assert.ok(Math.abs(r.fb - L.fb * 0.75) < 1e-9 && Math.abs(r.yaw - L.yaw * 0.75) < 1e-9);
    assert.ok(real({ yaw: 0.9, ud: 0, fb: 0.9 }, 5).fb <= L.fb + 1e-9, 'la escala nunca agranda los límites');
    assert.ok(Seguimiento.condicionesControlReal({ enVuelo: true, alturaCm: 120, bateria: 80, telemetriaOk: true, backend: 'webgl', fps: 3.2 }, A).ok);
    assert.ok(!Seguimiento.condicionesControlReal({ enVuelo: true, alturaCm: 120, bateria: 80, telemetriaOk: true, backend: 'webgl', fps: 2 }, A).ok);
});

test('ejes en el orden del Tello: rc lateral avance altura giro, y avanzar es pitch positivo', () => {
    const ejes = real({ yaw: 0.2, ud: -0.1, fb: 0.15 });
    assert.equal(Seguimiento.textoRc(ejes), 'rc 0 15 -10 20');
    // El adaptador manda lo mismo: lr → roll, fb → pitch, ud → throttle, yaw → yaw
    const a = new TelloAdapter({ tipo_adaptador: 'tello' });
    a.actualizarEjes(ejes);
    assert.deepEqual(a.valoresRC, { roll: 0, pitch: 15, throttle: -10, yaw: 20 });
});

test('"Invertir avance" es solo de la inclinación: el seguimiento no lo usa (siempre se acerca al objetivo chico)', () => {
    const fuente = require('fs').readFileSync(require('path').join(__dirname, '../backend/public/js/dron-seguimiento.js'), 'utf8');
    assert.ok(!/invertir/i.test(fuente), 'dron-seguimiento.js no lee "Invertir avance"');
    assert.ok(real(cmd(cuerpo(0.5, 0.5, 0.3))).fb > 0);
});

test('movimiento suave: el comando sube de a poco (sin tirones) y frena más rápido', () => {
    let v = 0;
    const pasos = [];
    for (let i = 0; i < 15; i++) { v = C.limitarCambio(v, 0.2, 1 / 15, A); pasos.push(v); }
    const saltos = pasos.map((x, i) => x - (pasos[i - 1] || 0));
    assert.ok(saltos.every(d => d <= A.aceleracionMax / 15 + 1e-9), 'cada paso de 1/15 s sube como mucho aceleracionMax/15');
    const frenado = C.limitarCambio(0.2, 0, 1 / 15, A);
    assert.ok(0.2 - frenado > saltos[0], 'frena más rápido de lo que acelera');
});

test('ajustes viejos guardados (seguía a ~3 m y pedía 4 por segundo) se reemplazan por los nuevos', () => {
    const almacen = {};
    global.localStorage = { getItem: k => almacen[k] ?? null, setItem: (k, v) => { almacen[k] = String(v); }, removeItem: k => { delete almacen[k]; } };
    try {
        Seguimiento.guardarAjustes({ alturaObjetivo: 0.55, alturaObjetivoCara: 0.075, fpsMinReal: 4, gananciaYaw: 0.8 });
        const a = Seguimiento.ajustesActuales();
        assert.equal(a.alturaObjetivo, A.alturaObjetivo);
        assert.equal(a.alturaObjetivoCara, A.alturaObjetivoCara);
        assert.equal(a.fpsMinReal, 3);
        assert.equal(a.gananciaYaw, 0.8, 'lo demás que se guardó se respeta');
    } finally {
        delete global.localStorage;
    }
});
