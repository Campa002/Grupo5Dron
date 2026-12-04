/**
 * Controlador del seguimiento con el dron real (puro, sin navegador ni dron):
 * a dónde gira, que avanza si está lejos y nunca retrocede solo, el tamaño ideal de cada objeto, la seguridad cuando está muy cerca,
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

test('recuadro más grande que el ideal (más cerca) → queda en el lugar (fb = 0), nunca retrocede', () => {
    assert.equal(cmd(cuerpo(0.5, 0.5, 0.84)).fb, 0);
    assert.equal(cmd(cara(0.5, 0.5, 0.2)).fb, 0);
    // Pero sigue girando y subiendo/bajando para mantenerlo centrado
    const c = cmd(cara(0.8, 0.3, 0.2));
    assert.equal(c.fb, 0);
    assert.ok(c.yaw > 0 && c.ud > 0, `yaw ${c.yaw}, ud ${c.ud}`);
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

test('muy cerca (el recuadro ocupa casi toda la imagen) → ni avanza ni retrocede (fb = 0)', () => {
    assert.equal(cmd(cuerpo(0.5, 0.5, 0.9)).fb, 0);
    // Un recuadro muy ancho también es estar cerca, aunque por el alto pareciera lejos: no avanza
    const ancho = { ...objeto('chair', 0.5, 0.5, 0.3), w: 0.9 };
    assert.ok(ancho.h < Seguimiento.alturaIdealObjeto('chair', A), 'por el alto avanzaría');
    assert.equal(cmd(ancho).fb, 0);
});

test('recuadro cortado abajo (las piernas fuera) aunque se vea chico → no avanza', () => {
    // Persona cerca: se ve de la cintura para arriba y el recuadro toca el borde de abajo
    assert.equal(cmd({ ...cuerpo(0.5, 0.75, 0.5) }).fb, 0);
    // La cara cortada arriba (el dron está muy bajo y cerca) tampoco hace avanzar (ni retroceder)
    assert.equal(cmd(cara(0.5, 0.04, 0.08)).fb, 0);
});

test('objetos: el tamaño ideal depende del objeto (una botella chica, una silla grande)', () => {
    const botella = Seguimiento.alturaIdealObjeto('bottle', A);
    const silla = Seguimiento.alturaIdealObjeto('chair', A);
    const taza = Seguimiento.alturaIdealObjeto('cup', A);
    assert.ok(botella > 0.12 && botella < 0.2, `botella ${botella}`);
    assert.ok(silla > 0.45 && silla <= 0.6, `silla ${silla}`);
    assert.equal(taza, 0.08, 'los muy chicos tienen un mínimo: no se acerca de más');
    assert.equal(Seguimiento.alturaIdealObjeto('auto-desconocido', A) > 0, true);
    // Botella chica en la imagen → avanza; botella grande (más cerca que el ideal) → queda en el lugar
    assert.ok(cmd(objeto('bottle', 0.5, 0.5, 0.06)).fb > 0);
    assert.equal(cmd(objeto('bottle', 0.5, 0.5, 0.35)).fb, 0);
    // Una botella a su tamaño ideal no se mueve (con el ideal del cuerpo se habría acercado de más)
    assert.equal(cmd(objeto('bottle', 0.5, 0.5, botella)).fb, 0);
});

test('nunca retrocede: recuadros de 0,02 a 1 de cara, cuerpo y objeto, en cualquier lugar y con ajustes guardados raros', () => {
    // Ajustes "raros" que podrían haber quedado guardados en un teléfono (incluidos los extremos de RANGOS)
    const variantes = [
        A,
        { ...A, alturaObjetivo: 0.15, alturaObjetivoCara: 0.03, distanciaObjetoM: 4 },
        { ...A, alturaObjetivo: 0.9, alturaObjetivoCara: 0.4, distanciaObjetoM: 1 },
        { ...A, alturaObjetivo: 0.55, alturaObjetivoCara: 0.075, gananciaDistancia: 2, velMaxAvance: 0.5, zonaMuertaTamano: 0 },
        { ...A, alturaMaxSegura: 2, margenBorde: 0 },  // sin la "seguridad" de muy cerca ni la de cortado
    ];
    const formas = [
        h => cara(0.5, 0.5, h), h => cuerpo(0.5, 0.5, h), h => objeto('bottle', 0.5, 0.5, h), h => objeto('chair', 0.5, 0.5, h),
        h => objeto('cosa-desconocida', 0.5, 0.5, h), h => cuerpo(0.2, 0.3, h), h => cara(0.9, 0.8, h), h => ({ cx: 0.5, cy: 0.5, h, w: h }),
    ];
    let avanzo = 0;
    let quieto = 0;
    for (const a of variantes) {
        for (const forma of formas) {
            for (let h = 0.02; h <= 1.0001; h += 0.01) {
                const ob = forma(Math.min(h, 1));
                const c = C.comandoDeseado(ob, a);
                assert.ok(c.fb >= 0 && Object.is(c.fb, -0) === false, `fb ${c.fb} con h ${ob.h.toFixed(2)} (${ob.tipo || 'sin tipo'})`);
                assert.ok(c.fb <= a.velMaxAvance + 1e-9);
                const r = real(c);
                assert.ok(r.fb >= 0, `rc fb ${r.fb}`);
                // Más grande que el ideal (más cerca) → quieto en el avance
                if (ob.h >= C.alturaIdeal(ob, a)) assert.equal(c.fb, 0, `h ${ob.h.toFixed(2)} ≥ ideal ${C.alturaIdeal(ob, a).toFixed(2)}`);
                if (c.fb > 0) avanzo++; else quieto++;
            }
        }
    }
    assert.ok(avanzo > 0 && quieto > 0, 'lejos avanza, cerca queda quieto');
});

test('nunca retrocede con ajustes guardados en el teléfono (localStorage), aunque sean viejos o raros', () => {
    const guardado = {};
    global.localStorage = { getItem: k => guardado[k] ?? null, setItem: (k, v) => { guardado[k] = v; }, removeItem: k => { delete guardado[k]; } };
    try {
        for (const raros of [{ alturaObjetivo: 0.15 }, { alturaObjetivo: 0.55, alturaObjetivoCara: 0.075 }, { alturaObjetivoCara: 0.4, gananciaDistancia: 2 }]) {
            Seguimiento.guardarAjustes(raros);
            const a = Seguimiento.ajustesActuales();
            for (let h = 0.02; h <= 1.0001; h += 0.02) {
                for (const ob of [cara(0.5, 0.5, h), cuerpo(0.5, 0.5, h), objeto('cup', 0.5, 0.5, h)]) {
                    assert.ok(C.comandoDeseado(ob, a).fb >= 0, `${JSON.stringify(raros)} h ${h.toFixed(2)}`);
                }
            }
        }
        // Con alturaObjetivo 0,15 (lo más chico permitido) una persona a 0,3 del alto queda quieta, no retrocede
        Seguimiento.guardarAjustes({ alturaObjetivo: 0.15 });
        assert.equal(C.comandoDeseado(cuerpo(0.5, 0.5, 0.3), Seguimiento.ajustesActuales()).fb, 0);
    } finally {
        delete global.localStorage;
    }
});

test('el control real tampoco deja salir un retroceso (por si algo lo calculara mal)', () => {
    assert.equal(real({ yaw: 0, ud: 0, fb: -0.9 }).fb, 0);
    assert.equal(Seguimiento.textoRc(real({ yaw: 0.1, ud: 0, fb: -0.5 })), 'rc 0 0 0 10');
});

test('seguidor completo: una persona que se acerca hasta tapar la imagen nunca hace retroceder al dron', () => {
    const seg = new Seguimiento.Seguidor(A);
    let t = 0;
    for (let i = 0; i < 120; i++) {
        const h = Math.min(1, 0.2 + i * 0.01);
        seg.procesarDeteccion([{ clase: 'person', score: 0.95, x: 0.5 - h * 0.2, y: Math.max(0, 0.5 - h / 2), w: h * 0.4, h }], (t += 125));
        for (let k = 0; k < 2; k++) {
            const { comando } = seg.tickControl((t += 33));
            assert.ok(comando.fb >= 0, `fb ${comando.fb} con h ${h.toFixed(2)}`);
        }
    }
    assert.equal(seg.estado, 'siguiendo');
    assert.equal(seg.comando.fb, 0, 'tapando la imagen queda en el lugar');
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
