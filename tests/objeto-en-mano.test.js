/**
 * "Seguir objeto": el objeto que la persona tiene en la mano y los objetos propios.
 * - Se elige el objeto chico dentro del recuadro de la persona, a la altura de las manos.
 * - Se ignoran los muebles y los objetos lejos de la persona.
 * - Sin objeto en la mano, el dron queda quieto (rc 0 0 0 0).
 * - Ya confirmado, se lo reconoce por la clase y la huella y se lo sigue aunque se mueva.
 * - Un objeto propio se sigue aunque no esté en la mano de nadie.
 * Sin navegador ni modelos: las detecciones y las huellas se inventan.
 *
 * Ejecutar: node --test tests/objeto-en-mano.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Seguimiento = require('../backend/public/js/dron-seguimiento.js');

const A = { ...Seguimiento.AJUSTES_POR_DEFECTO };
const L = Seguimiento.LIMITES_CONTROL_REAL;

/** Persona de pie: recuadro de 0,3 de ancho y 0,8 de alto, con la esquina en (x, y). */
const persona = (x = 0.35, y = 0.1, w = 0.3, h = 0.8) => ({ clase: 'person', score: 0.92, x, y, w, h });
/** Objeto con centro en (cx, cy). */
const objeto = (clase, cx, cy, w = 0.06, h = 0.1, score = 0.86) => ({ clase, score, x: cx - w / 2, y: cy - h / 2, w, h });
const candidatos = dets => Seguimiento.combinarPersonas(dets, [], A);
const enMano = dets => Seguimiento.objetosEnMano(candidatos(dets).map(c => ({ ...c, cx: c.x + c.w / 2, cy: c.y + c.h / 2 })), A);

/** Pasa n cuadros por un selector (cada 125 ms). */
function cuadros(sel, n, dets, t0 = 0, extra = () => {}) {
    let t = t0;
    for (let i = 0; i < n; i++) {
        const c = candidatos(dets);
        extra(c);
        sel.actualizar(c, t);
        t += 125;
    }
    return t;
}

test('objetosEnMano: la botella a la altura de la mano, dentro del recuadro de la persona', () => {
    const p = persona();
    // Mano derecha, a la mitad del cuerpo y sobre el borde del recuadro
    const r = enMano([p, objeto('bottle', 0.64, 0.5)]);
    assert.equal(r.length, 1);
    assert.equal(r[0].objeto.clase, 'bottle');
});

test('objetosEnMano: un objeto que toca el borde de la persona (brazo estirado) también cuenta', () => {
    const r = enMano([persona(), objeto('cell phone', 0.69, 0.45, 0.05, 0.08)]);
    assert.equal(r.length, 1, 'tocando el borde de la persona, del lado de afuera');
});

test('objetosEnMano: se ignoran muebles, electrodomésticos y lo que se lleva puesto', () => {
    const p = persona();
    for (const clase of ['chair', 'couch', 'dining table', 'tv', 'refrigerator', 'backpack', 'tie', 'potted plant']) {
        assert.equal(enMano([p, objeto(clase, 0.62, 0.5)]).length, 0, clase);
    }
    assert.ok(Seguimiento.NO_EN_LA_MANO.has('chair') && !Seguimiento.NO_EN_LA_MANO.has('bottle'));
});

test('objetosEnMano: se ignoran los objetos lejos de la persona, a la altura de la cabeza o de los pies, y los grandes', () => {
    const p = persona();
    assert.equal(enMano([p, objeto('bottle', 0.9, 0.5)]).length, 0, 'lejos, al costado');
    assert.equal(enMano([p, objeto('bottle', 0.5, 0.13)]).length, 0, 'a la altura de la cabeza');
    assert.equal(enMano([p, objeto('bottle', 0.5, 0.86)]).length, 0, 'a la altura de los pies');
    assert.equal(enMano([p, objeto('suitcase', 0.55, 0.5, 0.25, 0.55)]).length, 0, 'casi tan grande como la persona');
    assert.equal(enMano([objeto('bottle', 0.5, 0.5)]).length, 0, 'sin persona no hay mano');
});

test('objetosEnMano: si la persona está cerca (cortada abajo), la mano puede estar hasta el borde de abajo', () => {
    const cerca = persona(0.3, 0.1, 0.4, 0.9); // llega al borde de abajo de la imagen
    assert.equal(enMano([cerca, objeto('cup', 0.6, 0.93, 0.06, 0.08)]).length, 1);
});

test('objeto en la mano: entre una botella en la mano y una silla y una taza sobre la mesa, se elige la botella', () => {
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    const escena = [persona(), objeto('bottle', 0.64, 0.5), objeto('chair', 0.12, 0.6, 0.2, 0.4), objeto('cup', 0.9, 0.7)];
    assert.equal(sel.nombre, 'Objeto en la mano');
    cuadros(sel, 7, escena);
    assert.equal(sel.estado, 'confirmando');
    cuadros(sel, 1, escena, 7 * 125);
    assert.equal(sel.estado, 'siguiendo', 'se confirma con 8 seguidas, como siempre');
    assert.equal(sel.objetivo.clase, 'bottle');
    assert.equal(sel.claseMano, 'bottle', 'recuerda qué objeto es');
    assert.equal(sel.nombre, 'Botella en la mano');
});

test('objeto en la mano: las reglas de siempre (menos de 75 % no confirma; perdido con 3 de 5)', () => {
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    cuadros(sel, 10, [persona(), objeto('bottle', 0.64, 0.5, 0.06, 0.1, 0.7)]);
    assert.notEqual(sel.estado, 'siguiendo', 'con 70 % no se confirma');
    let t = cuadros(sel, 8, [persona(), objeto('bottle', 0.64, 0.5)], 2000);
    assert.equal(sel.estado, 'siguiendo');
    t = cuadros(sel, 2, [persona()], t);
    assert.equal(sel.estado, 'perdiendo');
    cuadros(sel, 1, [persona()], t);
    assert.equal(sel.estado, 'perdido');
});

test('sin objeto en la mano: "Buscando un objeto en la mano de la persona" y el dron queda quieto (rc 0 0 0 0)', () => {
    const seg = new Seguimiento.Seguidor(A, new Seguimiento.Selector(A, { tipo: 'mano' }));
    const escena = [persona(), objeto('chair', 0.12, 0.6, 0.2, 0.4), objeto('bottle', 0.92, 0.75)];
    const rcs = [];
    for (let t = 0, tDet = 0; t <= 3000; t += 1000 / 15) {
        while (tDet <= t) { seg.procesarDeteccion(candidatos(escena), tDet); tDet += 125; }
        const { comando, estado } = seg.tickControl(t);
        assert.equal(estado, 'buscando');
        rcs.push(Seguimiento.textoRc(Seguimiento.comandoControlReal(comando, estado, L)));
    }
    assert.ok(rcs.every(r => r === 'rc 0 0 0 0'), [...new Set(rcs)].join(', '));
    const tarjeta = Seguimiento.estadoTarjeta({ estado: 'buscando', mano: true });
    assert.equal(tarjeta.titulo, 'Buscando un objeto en la mano de la persona');
    assert.match(tarjeta.texto, /queda quieto/);
});

test('ya confirmado, lo sigue aunque la persona lo mueva (por la clase, sin pedir que siga en la mano)', () => {
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    let t = cuadros(sel, 8, [persona(), objeto('bottle', 0.64, 0.5)]);
    assert.equal(sel.estado, 'siguiendo');
    // La levanta por arriba de la cabeza, de a poco (fuera de la "altura de las manos")
    for (let i = 1; i <= 12; i++) t = cuadros(sel, 1, [persona(), objeto('bottle', 0.64 + i * 0.005, 0.5 - i * 0.035)], t);
    assert.equal(sel.estado, 'siguiendo');
    assert.ok(sel.objetivo.cy < 0.15, `cy ${sel.objetivo.cy}`);
});

test('ya confirmado y con huella: no lo confunde con otro parecido (otra botella que no se le parece)', () => {
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    let t = cuadros(sel, 8, [persona(), objeto('bottle', 0.64, 0.5)]);
    sel.recordarHuella([1, 0, 0]);
    // Se pierde (la persona la esconde)
    t = cuadros(sel, 3, [persona()], t);
    assert.equal(sel.estado, 'perdido');
    // Aparece OTRA botella en la mano de otra persona: misma clase pero no se parece → no la toma
    const otra = [persona(0.05, 0.1, 0.25, 0.8), objeto('bottle', 0.3, 0.5)];
    t = cuadros(sel, 10, otra, t, c => c.forEach(x => { if (x.clase === 'bottle') x.sim = 0.4; }));
    assert.equal(sel.estado, 'perdido');
    // La suya vuelve, en cualquier lugar: se le parece → la confirma de nuevo
    t = cuadros(sel, 8, [persona(), objeto('bottle', 0.2, 0.3)], t, c => c.forEach(x => { if (x.clase === 'bottle') x.sim = 0.9; }));
    assert.equal(sel.estado, 'siguiendo');
    assert.equal(sel.claseMano, 'bottle');
});

test('objeto propio: se sigue aunque no esté en la mano de nadie', () => {
    const sel = new Seguimiento.Selector(A, { tipo: 'mio', nombre: 'Mi taza' });
    // Sobre una mesa, lejos de la persona (y sin persona también)
    const escena = [persona(0.05, 0.1, 0.25, 0.8), objeto('cup', 0.85, 0.75), objeto('dining table', 0.7, 0.85, 0.5, 0.3)];
    let t = cuadros(sel, 8, escena, 0, c => c.forEach(x => { if (x.clase === 'cup') x.sim = 0.88; }));
    assert.equal(sel.estado, 'siguiendo');
    assert.equal(sel.objetivo.clase, 'cup');
    assert.equal(sel.nombre, 'Mi taza');
    t = cuadros(sel, 3, [objeto('cup', 0.8, 0.7)], t);
    assert.equal(sel.estado, 'siguiendo', 'sin ninguna persona en la imagen, lo sigue igual');
});

test('el movimiento hacia el objeto es el de siempre: se acerca si está lejos, nunca retrocede ni va de costado', () => {
    const ob = { cx: 0.7, cy: 0.5, h: 0.03, w: 0.02, tipo: 'objeto', clase: 'bottle' };
    const lejos = Seguimiento.comandoControlReal(Seguimiento.Controlador.comandoDeseado(ob, A), 'siguiendo', L);
    assert.ok(lejos.fb > 0 && lejos.yaw > 0 && lejos.lr === 0);
    const cerca = Seguimiento.comandoControlReal(Seguimiento.Controlador.comandoDeseado({ ...ob, h: 0.4, w: 0.2, cy: 0.3 }, A), 'siguiendo', L);
    assert.equal(cerca.fb, 0, 'cerca: no avanza ni retrocede');
    assert.ok(cerca.yaw > 0 && cerca.ud > 0, 'pero sigue girando y subiendo para centrarlo');
    assert.equal(cerca.lr, 0);
});
