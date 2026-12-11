/**
 * "Objeto en la mano" universal (11/12): cualquier objeto en la mano, encontrado por la pose de la persona o
 * tocándolo; nombre de COCO solo con 80 % y la misma clase varias veces; si no, "Objeto desconocido".
 * - Zonas de la mano desde la muñeca y el codo (MoveNet), recuadro de COCO de cualquier clase en la zona, o lo
 *   desconocido de la zona; la mano sola no elige nada.
 * - Un mouse que COCO ve como "celular" con 62 % se llama "Objeto desconocido", no "Celular".
 * - Persona lejos: COCO en un recorte ampliado de las manos.
 * - Seguidor por plantilla (NCC) y retomar un objeto parecido aunque COCO le dé otra clase (caso 4 del A06).
 * - Sin objetivo, perdido o "perdiendo": rc 0 0 0 0; nunca atrás ni de costado.
 * Sin navegador ni modelos: la pose, las detecciones, los píxeles y las huellas se inventan.
 *
 * Ejecutar: node --test tests/mano-universal.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Seguimiento = require('../backend/public/js/dron-seguimiento.js');
const Manos = require('../backend/public/js/dron-manos.js');

const A = { ...Seguimiento.AJUSTES_POR_DEFECTO };
const L = Seguimiento.LIMITES_CONTROL_REAL;
const FW = 720;
const FH = 960;

/** Pose de una persona parada con el brazo derecho (de la imagen) bajando: muñeca en (mx, my), codo arriba. */
function pose({ mx = 0.62, my = 0.62, cx = 0.6, cy = 0.48, pm = 0.8, pc = 0.8 } = {}) {
    const kp = Array.from({ length: 17 }, () => ({ x: 0.5, y: 0.5, p: 0.05 }));
    kp[Manos.P.hombroI] = { x: 0.42, y: 0.32, p: 0.9 };
    kp[Manos.P.hombroD] = { x: 0.58, y: 0.32, p: 0.9 };
    kp[Manos.P.codoD] = { x: cx, y: cy, p: pc };
    kp[Manos.P.munecaD] = { x: mx, y: my, p: pm };
    return kp;
}
const PERSONA = { clase: 'person', score: 0.9, x: 0.35, y: 0.1, w: 0.32, h: 0.85 };

/** Imagen RGBA de w × h de un color, con rectángulos pintados encima. */
function imagen(w, h, fondo, rects = []) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([...fondo, 255], i * 4);
    for (const { x, y, w: rw, h: rh, color } of rects) {
        for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) data.set([...color, 255], (j * w + i) * 4);
    }
    return { data, width: w, height: h };
}
const PIEL = [205, 150, 125];
const VERDE = [60, 140, 70];
const VIOLETA = [110, 40, 200];

/** Pasa candidatos ya armados por un selector, n veces (cada 125 ms). */
function pasar(sel, n, cands, t0 = 0, extra = () => {}) {
    let t = t0;
    for (let i = 0; i < n; i++) {
        const c = cands.map(x => ({ ...x }));
        extra(c);
        sel.actualizar(c, t);
        t += 125;
    }
    return t;
}
/** Candidato a objeto en la mano (como los arma candidatosDeMano). */
const enMano = (extra = {}) => ({ clase: 'objeto', score: 0.7, conf: 0.7, x: 0.58, y: 0.6, w: 0.08, h: 0.08, tipo: 'objeto', enMano: true, fuente: 'desconocido', ...extra });

// ----------------------------------------------------------------
// Zonas de la mano
// ----------------------------------------------------------------

test('zona de la mano: desde la muñeca hacia donde apunta el antebrazo, de un tamaño razonable', () => {
    const zonas = Manos.zonasDeMano(pose(), PERSONA, FW, FH);
    assert.equal(zonas.length, 1, 'solo la muñeca con puntaje');
    const z = zonas[0];
    assert.equal(z.lado, 'derecha');
    const cy = z.y + z.h / 2;
    assert.ok(cy > 0.62, 'el centro queda más allá de la muñeca (abajo: el brazo baja)');
    const ladoPx = z.h * FH;
    assert.ok(ladoPx >= 0.14 * PERSONA.h * FH - 1e-6 && ladoPx <= 0.4 * PERSONA.h * FH + 1e-6, 'entre el 14 % y el 40 % del alto de la persona');
    assert.ok(Math.abs(z.w * FW - ladoPx) < 1e-6, 'cuadrada en píxeles');
    // Sin codo: centrada en la muñeca
    const sinCodo = Manos.zonasDeMano(pose({ pc: 0.05 }), PERSONA, FW, FH)[0];
    assert.ok(Math.abs(sinCodo.x + sinCodo.w / 2 - 0.62) < 1e-9 && Math.abs(sinCodo.y + sinCodo.h / 2 - 0.62) < 1e-9);
    // Muñeca poco segura: sin zona
    assert.equal(Manos.zonasDeMano(pose({ pm: 0.1 }), PERSONA, FW, FH).length, 0);
});

test('puntos de la pose: del recorte de la persona a la imagen original', () => {
    const rec = Manos.recortePersona(PERSONA, FW, FH);
    assert.ok(Math.abs(rec.lado - PERSONA.h * FH * 1.25) < 1e-6, 'cuadrado de 1,25 veces el lado mayor');
    const [p] = Manos.puntosEnFuente([[0.5, 0.5, 0.9]], rec, FW, FH);
    assert.ok(Math.abs(p.x - (PERSONA.x + PERSONA.w / 2)) < 1e-9 && Math.abs(p.y - (PERSONA.y + PERSONA.h / 2)) < 1e-9, 'el centro del recorte es el centro de la persona');
});

// ----------------------------------------------------------------
// Mano vacía o con algo
// ----------------------------------------------------------------

test('mano vacía: solo piel sobre el fondo → no hay objeto; con algo violeta en la mano → hay objeto y su recuadro', () => {
    const zona = { x: 20, y: 20, w: 40, h: 40 };
    const fondo = Manos.histogramaFondo(imagen(100, 100, VERDE), null);
    const refs = { manga: null, torso: null, fondo };
    const vacia = imagen(100, 100, VERDE, [{ x: 30, y: 30, w: 14, h: 18, color: PIEL }]);
    const r1 = Manos.analizarZona(vacia, zona, refs);
    assert.equal(Manos.manoVacia(r1), true, `mancha ${r1.mancha}`);
    // Puntos sueltos de otro color (ruido) tampoco forman un objeto
    const ruido = imagen(100, 100, VERDE, [0, 1, 2, 3, 4, 5].map(i => ({ x: 22 + i * 6, y: 22 + (i % 3) * 12, w: 1, h: 1, color: VIOLETA })));
    assert.equal(Manos.manoVacia(Manos.analizarZona(ruido, zona, refs)), true, 'puntos sueltos');
    const conObjeto = imagen(100, 100, VERDE, [{ x: 30, y: 30, w: 14, h: 18, color: PIEL }, { x: 40, y: 34, w: 10, h: 20, color: VIOLETA }]);
    const r2 = Manos.analizarZona(conObjeto, zona, refs);
    assert.equal(Manos.manoVacia(r2), false, `mancha ${r2.mancha}`);
    assert.ok(r2.caja.x >= 38 && r2.caja.x <= 42 && r2.caja.y >= 32 && r2.caja.y <= 36, JSON.stringify(r2.caja));
    // La manga y la ropa de la persona tampoco son un objeto
    const manga = imagen(100, 100, VERDE, [{ x: 20, y: 20, w: 40, h: 12, color: VIOLETA }]);
    assert.equal(Manos.manoVacia(Manos.analizarZona(manga, zona, { ...refs, manga: VIOLETA })), true, 'es la manga');
});

test('mano vacía → candidatosDeMano no da nada y el selector sigue buscando (rc 0 0 0 0)', () => {
    const zonas = Manos.zonasDeMano(pose(), PERSONA, FW, FH);
    // COCO ve algo con 20 % en la mano (un "celular" que no está) pero la zona es solo piel
    const fantasma = { clase: 'cell phone', score: 0.2, x: zonas[0].x + 0.01, y: zonas[0].y + 0.01, w: 0.04, h: 0.04 };
    const porZona = Manos.objetosEnZonas([fantasma], zonas, PERSONA);
    assert.equal(porZona[0], fantasma, 'COCO lo ve en la zona');
    const cands = Manos.candidatosDeMano(zonas, porZona, [{ fraccion: 0.02, mancha: 0.01, caja: null }]);
    assert.equal(cands.length, 0, 'poca confianza y mano vacía: nada');
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    const seg = new Seguimiento.Seguidor(A, sel);
    let t = 0;
    for (let i = 0; i < 20; i++, t += 125) seg.procesarDeteccion([{ ...PERSONA, enMano: false }], t);
    assert.equal(sel.estado, 'buscando');
    const { comando } = seg.tickControl(t);
    assert.equal(Seguimiento.textoRc(Seguimiento.comandoControlReal(comando, sel.estado, L)), 'rc 0 0 0 0');
});

// ----------------------------------------------------------------
// Cualquier objeto: COCO de cualquier clase o desconocido
// ----------------------------------------------------------------

test('objeto desconocido en la mano (COCO no lo ve): "Objeto desconocido" y lo sigue', () => {
    const zonas = Manos.zonasDeMano(pose(), PERSONA, FW, FH);
    const z = zonas[0];
    const px = { fraccion: 0.3, mancha: 0.25, caja: { x: z.x + 0.02, y: z.y + 0.02, w: 0.05, h: 0.07 } };
    const cands = Manos.candidatosDeMano(zonas, [null], [px]);
    assert.equal(cands.length, 1);
    assert.equal(cands[0].fuente, 'desconocido');
    assert.equal(cands[0].x, px.caja.x, 'el recuadro es lo desconocido de la zona');
    assert.ok(cands[0].conf >= A.manoUmbral, `confianza ${cands[0].conf}`);
    assert.equal(Seguimiento.nombreEnMano(cands[0]), 'Objeto desconocido');
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    pasar(sel, A.manoVentana, [PERSONA, cands[0]]);
    assert.equal(sel.estado, 'siguiendo');
    assert.equal(sel.metodo, 'mano');
    assert.equal(sel.nombre, 'Objeto desconocido');
});

test('un mouse que COCO ve como "celular" con 62 %: se lo sigue, pero se llama "Objeto desconocido"', () => {
    const zonas = Manos.zonasDeMano(pose(), PERSONA, FW, FH);
    const z = zonas[0];
    const mouse = { clase: 'cell phone', score: 0.62, x: z.x + 0.02, y: z.y + 0.03, w: 0.05, h: 0.04 };
    const cands = Manos.candidatosDeMano(zonas, Manos.objetosEnZonas([PERSONA, mouse], zonas, PERSONA), [{ fraccion: 0.2, mancha: 0.12, caja: null }]);
    assert.equal(cands.length, 1);
    assert.equal(cands[0].cocoClase, 'cell phone');
    assert.equal(Seguimiento.nombreEnMano(cands[0]), 'Objeto desconocido', 'no "Celular" con 62 %');
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    pasar(sel, 12, [PERSONA, cands[0]]);
    assert.equal(sel.estado, 'siguiendo');
    assert.equal(sel.nombre, 'Objeto desconocido', 'muchas veces con 62 %: sigue sin nombre');
    assert.equal(sel.claseMano, null);
});

test('el nombre de COCO solo con 80 % o más y la misma clase 3 veces seguidas', () => {
    const h = (clase, score) => ({ clase, score });
    assert.equal(Manos.claseSegura([h('mouse', 0.85), h('mouse', 0.9), h('mouse', 0.82)]), 'mouse');
    assert.equal(Manos.claseSegura([h('mouse', 0.85), h('mouse', 0.9)]), null, 'con 2 todavía no');
    assert.equal(Manos.claseSegura([h('mouse', 0.85), h('cell phone', 0.9), h('mouse', 0.9)]), null, 'otra clase en el medio');
    assert.equal(Manos.claseSegura([h('mouse', 0.85), h('mouse', 0.79), h('mouse', 0.9)]), null, 'una con menos de 80 %');
    assert.equal(Manos.claseSegura([h('remote', 0.6), h('remote', 0.88), h('remote', 0.81), h('remote', 0.95)]), 'remote', 'cuentan las últimas 3');
    // En el selector: "Mouse en la mano" y "Control remoto en la mano" cuando está seguro
    for (const [clase, nombre] of [['mouse', 'Mouse en la mano'], ['remote', 'Control remoto en la mano']]) {
        const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
        const c = enMano({ clase, fuente: 'coco', cocoClase: clase, cocoScore: 0.9, conf: 0.9, score: 0.9 });
        pasar(sel, 2, [PERSONA, c]);
        assert.equal(sel.estado, 'siguiendo', 'con 2 de 85 % confirma');
        assert.equal(sel.nombre, 'Objeto desconocido', 'todavía no lo nombra');
        pasar(sel, 1, [PERSONA, { ...c, fuente: 'plantilla' }], 250);
        assert.equal(sel.nombre, nombre);
    }
});

test('COCO de cualquier clase en la zona: una cámara de fotos que COCO llama "auto" sí; un perro al lado y un colectivo de fondo, no', () => {
    const z = Manos.zonasDeMano(pose(), PERSONA, FW, FH)[0];
    const camara = { clase: 'car', score: 0.45, x: z.x + 0.01, y: z.y + 0.01, w: z.w * 0.6, h: z.h * 0.5 };
    const perro = { clase: 'dog', score: 0.8, x: z.x - 0.3, y: z.y + z.h * 0.5, w: 0.35, h: 0.2 };
    const colectivo = { clase: 'bus', score: 0.7, x: 0, y: 0.2, w: 1, h: 0.6 };
    const NO = Seguimiento.NO_EN_LA_MANO;
    assert.equal(Manos.objetosEnZonas([camara], [z], PERSONA, NO)[0], camara);
    assert.equal(Manos.objetosEnZonas([perro], [z], PERSONA, NO)[0], null, 'casi todo afuera de la zona');
    assert.equal(Manos.objetosEnZonas([colectivo], [z], PERSONA, NO)[0], null, 'más grande que la persona');
    assert.equal(Manos.objetosEnZonas([{ ...camara, score: 0.1 }], [z], PERSONA, NO)[0], null, 'menos de 15 %');
});

// ----------------------------------------------------------------
// Tocar el objeto
// ----------------------------------------------------------------

test('tocar: el recuadro de COCO más chico que contiene el toque o, si no hay, una zona alrededor; queda elegido en el acto', () => {
    const taza = { clase: 'cup', score: 0.3, x: 0.55, y: 0.55, w: 0.08, h: 0.08 };
    const mesa = { clase: 'dining table', score: 0.7, x: 0.3, y: 0.5, w: 0.6, h: 0.4 };
    const b = Manos.eleccionEnPunto([PERSONA, mesa, taza], 0.58, 0.58, FW, FH, Seguimiento.NO_EN_LA_MANO);
    assert.equal(b.fuente, 'coco');
    assert.equal(b.clase, 'cup', 'la taza (aunque tenga 30 %), no la mesa');
    const z = Manos.eleccionEnPunto([PERSONA], 0.5, 0.5, FW, FH, Seguimiento.NO_EN_LA_MANO);
    assert.equal(z.fuente, 'zona');
    assert.ok(Math.abs(z.h * FH - 0.25 * PERSONA.h * FH) < 1e-6, 'un cuarto del alto de la persona tocada');
    assert.ok(Math.abs(z.x + z.w / 2 - 0.5) < 1e-9 && Math.abs(z.y + z.h / 2 - 0.5) < 1e-9, 'centrada en el toque');
    const afuera = Manos.eleccionEnPunto([], 0.99, 0.99, FW, FH, Seguimiento.NO_EN_LA_MANO);
    assert.ok(afuera.x + afuera.w <= 1 + 1e-9 && afuera.y + afuera.h <= 1 + 1e-9, 'adentro de la imagen');
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    sel.fijarTocado(z, 1000);
    assert.equal(sel.estado, 'siguiendo');
    assert.equal(sel.metodo, 'tocado');
    assert.equal(sel.nombre, 'Objeto desconocido');
    assert.equal(sel.confirmadas, 1);
});

// ----------------------------------------------------------------
// Lejos: recorte ampliado
// ----------------------------------------------------------------

test('persona lejos (chica) con un objeto: el recorte ampliado de las manos lo encuentra', () => {
    const chica = { clase: 'person', score: 0.8, x: 0.45, y: 0.4, w: 0.1, h: 0.3 };
    const kp = pose({ mx: 0.535, my: 0.58, cx: 0.53, cy: 0.52 });
    const zonas = Manos.zonasDeMano(kp, chica, FW, FH);
    assert.equal(zonas.length, 1);
    // En la imagen completa COCO no ve nada en la mano; en el recorte ampliado (320 px) ve una botella con 35 %
    assert.equal(Manos.objetosEnZonas([chica], zonas, chica)[0], null);
    const rz = Manos.recorteDeZonas(zonas, FW, FH);
    assert.ok(rz.lado < 0.3 * FH, 'el recorte es mucho más chico que la imagen: los objetos se ven más grandes');
    const z = zonas[0];
    const enLienzo = v => [((z.x + v * z.w) * FW - rz.x) * 320 / rz.lado, ((z.y + v * z.h) * FH - rz.y) * 320 / rz.lado];
    const [bx, by] = enLienzo(0.2);
    const preds = [{ class: 'bottle', score: 0.35, bbox: [bx, by, 40, 60] }, { class: 'person', score: 0.9, bbox: [0, 0, 320, 320] }];
    const dets = Manos.deRecorte(preds, rz, 320, FW, FH);
    assert.equal(dets.length, 1, 'la persona del recorte no cuenta');
    assert.ok(Math.abs(dets[0].x - (z.x + 0.2 * z.w)) < 1e-9, 'vuelve a coordenadas de la imagen');
    const porZona = Manos.objetosEnZonas(dets, zonas, chica);
    assert.equal(porZona[0]?.clase, 'bottle');
    const cands = Manos.candidatosDeMano(zonas, porZona, [{ fraccion: 0.1, mancha: 0.06, caja: null }]);
    assert.equal(cands.length, 1);
    assert.equal(Seguimiento.nombreEnMano(cands[0]), 'Objeto desconocido', 'con 35 % no se lo nombra');
    assert.equal(Manos.distanciaAproximada(chica.h), 5, '~5 m');
});

// ----------------------------------------------------------------
// Seguir, perder y retomar
// ----------------------------------------------------------------

test('plantilla: lo encuentra cuando se mueve cerca y, perdido, en toda la imagen; sin textura no hay plantilla', () => {
    const W = 120; const H = 90;
    // Grises con un objeto como uno real (una tapa clara arriba, un cuerpo oscuro y una etiqueta) sobre un fondo con un degradé suave
    const escena = (ox, oy) => {
        const g = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let v = 80 + x * 0.3;
            const u = x - ox; const w = y - oy;
            if (u >= 0 && u < 16 && w >= 0 && w < 20) {
                v = w < 5 ? 210 - u * 4 : 40 + w * 3;
                if (w >= 9 && w < 14 && u >= 3 && u < 13) v = 180 + (u - 8) * (w - 11) * 3;
            }
            g[y * W + x] = v;
        }
        return { g, w: W, h: H };
    };
    const g0 = escena(30, 30);
    const caja = { x: 30, y: 30, w: 16, h: 20 };
    const tpl = Manos.plantilla(g0, caja);
    assert.ok(tpl);
    const cerca = Manos.buscarPlantilla(escena(36, 33), [tpl], caja);
    assert.ok(cerca.ncc > 0.9, `ncc ${cerca.ncc}`);
    assert.ok(Math.abs(cerca.caja.x - 36) <= 1.5 && Math.abs(cerca.caja.y - 33) <= 1.5, JSON.stringify(cerca.caja));
    const lejos = Manos.buscarPlantilla(escena(90, 60), [tpl], caja, { global: true });
    assert.ok(lejos.ncc > 0.85 && Math.abs(lejos.caja.x - 90) <= 3 && Math.abs(lejos.caja.y - 60) <= 3, JSON.stringify(lejos));
    const plano = { g: new Float32Array(W * H).fill(100), w: W, h: H };
    assert.equal(Manos.plantilla(plano, caja), null);
    const mezcla = Manos.mezclarPlantilla(tpl, Manos.plantilla(escena(30, 30), caja));
    assert.ok(Math.abs(mezcla[0] - tpl[0]) < 1e-5, 'mezclar con lo mismo no cambia');
});

test('retomar un objeto parecido aunque COCO le dé otra clase y poca confianza (control remoto como "celular" 64 %)', () => {
    const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
    const control = enMano({ fuente: 'coco', clase: 'remote', cocoClase: 'remote', cocoScore: 0.55 });
    let t = pasar(sel, A.manoVentana, [PERSONA, control]);
    assert.equal(sel.estado, 'siguiendo');
    sel.recordarHuella([1, 0, 0]);
    // Desaparece: perdiendo y, a los 2 s, perdido
    t = pasar(sel, 20, [PERSONA], t);
    assert.equal(sel.estado, 'perdido');
    // Vuelve en otro lugar: COCO lo ve como "celular" con 64 % y se parece (huella 0,7)
    const celular = { clase: 'cell phone', score: 0.64, conf: 0.64, x: 0.2, y: 0.5, w: 0.06, h: 0.05, tipo: 'objeto', fuente: 'coco', cocoClase: 'cell phone', cocoScore: 0.64 };
    const otro = { ...celular, clase: 'book', cocoClase: 'book', x: 0.7 };
    t = pasar(sel, 1, [PERSONA, celular, otro], t, c => { c[1].sim = 0.7; c[2].sim = 0.3; });
    assert.equal(sel.estado, 'confirmando');
    pasar(sel, 1, [PERSONA, celular, otro], t, c => { c[1].sim = 0.72; c[2].sim = 0.3; });
    assert.equal(sel.estado, 'siguiendo', 'lo retomó con 2');
    assert.equal(sel.retomadas, 1);
    assert.ok(Math.abs(sel.objetivo.cx - 0.23) < 1e-9, 'el parecido, no el libro');
});

test('objeto en la mano: sin objetivo, perdido o "perdiendo", rc 0 0 0 0; siguiendo, nunca atrás ni de costado', () => {
    let semilla = 7;
    const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
    for (let corrida = 0; corrida < 20; corrida++) {
        const sel = new Seguimiento.Selector(A, { tipo: 'mano' });
        const seg = new Seguimiento.Seguidor(A, sel);
        let t = 0;
        for (let i = 0; i < 120; i++, t += 125) {
            const visible = azar() > 0.3;
            const w = 0.03 + azar() * 0.3;
            const c = enMano({ x: azar() * (1 - w), y: azar() * 0.8, w, h: w * 1.3, conf: 0.5 + azar() * 0.5, fuente: i > 10 && azar() > 0.5 ? 'plantilla' : 'desconocido' });
            seg.procesarDeteccion(visible ? [PERSONA, c] : [PERSONA], t);
            const { comando, estado } = seg.tickControl(t + 60);
            const rc = Seguimiento.comandoControlReal(comando, estado, L);
            if (estado !== 'siguiendo') assert.equal(Seguimiento.textoRc(rc), 'rc 0 0 0 0', `${estado}: ${Seguimiento.textoRc(rc)}`);
            assert.equal(rc.lr, 0, 'nunca de costado');
            assert.ok(rc.fb >= 0, `nunca atrás (${rc.fb})`);
        }
    }
});

// ----------------------------------------------------------------
// Equipo
// ----------------------------------------------------------------

test('perfil del equipo: rápido con más calidad; medio y lento dejan "Seguir persona" como estaba', () => {
    assert.deepEqual(Manos.perfilEquipo(80), { nombre: 'rápido', carasCada: 2, carasCadaSiguiendo: 3, recorte: 'siempre' });
    const medio = Manos.perfilEquipo(180);
    assert.equal(medio.nombre, 'medio');
    assert.equal(medio.carasCada, null, 'sin cambios en las caras');
    const lento = Manos.perfilEquipo(283); // el A06
    assert.equal(lento.nombre, 'lento');
    assert.equal(lento.carasCada, null);
    assert.equal(lento.recorte, 'alternado');
    assert.equal(Manos.perfilEquipo(null).nombre, 'lento', 'sin medir: lo más liviano');
});
