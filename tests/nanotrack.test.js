/**
 * Pruebas de "Seguir objeto" > "Mostrar un objeto" (seguidor NanoTrack, js/dron-nanotrack.js):
 *  - el posprocesamiento da lo mismo que el seguidor de Python del autor con los ONNX originales
 *    (tests/fixtures/nanotrack-referencia.json, de scripts/referencia_nanotrack.py);
 *  - el cuadro guía: cuenta 3, 2, 1 con el objeto quieto, vuelve a empezar si se mueve y no aprende una pared lisa;
 *  - estados: confirmando → siguiendo → perdiendo → perdido → vuelve a aprender o lo retoma solo con la huella;
 *  - la huella evita quedarse pegado al fondo;
 *  - sin objetivo, aprendiendo, perdiendo o perdido: rc 0 0 0 0; nunca atrás ni de costado.
 * Sin navegador ni modelos: las salidas de la red vienen del archivo de referencia o se inventan.
 *
 * Ejecutar: node --test tests/
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const NT = require('../backend/public/js/dron-nanotrack.js');
const S = require('../backend/public/js/dron-seguimiento.js');
const E = require('../backend/public/js/dron-ensayo.js');

const REF = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'nanotrack-referencia.json'), 'utf8'));
const A = { ...S.AJUSTES_POR_DEFECTO };
const LIM = S.LIMITES_CONTROL_REAL;

// ---------------------------------------------------------------- posprocesamiento
test('posprocesar da la misma caja, puntaje y celda que el seguidor de Python con los ONNX originales', () => {
    assert.ok(REF.casos.length >= 2);
    for (const c of REF.casos) {
        const r = NT.posprocesar(c.cls, c.loc, c.estado);
        assert.equal(r.mejor, c.mejor, `cuadro ${c.cuadro}: celda`);
        assert.ok(Math.abs(r.puntaje - c.puntaje) < 1e-4, `cuadro ${c.cuadro}: puntaje ${r.puntaje} vs ${c.puntaje}`);
        r.caja.forEach((v, i) => assert.ok(Math.abs(v - c.caja[i]) < 1e-2, `cuadro ${c.cuadro}: caja[${i}] ${v} vs ${c.caja[i]}`));
    }
});

test('ventana de Hanning, rejilla y redondeo como numpy y Python', () => {
    const h = NT.ventanaHanning(16);
    assert.equal(h[0], 0);
    assert.ok(Math.abs(h[15]) < 1e-12);
    assert.ok(Math.abs(h[7] - h[8]) < 1e-12);
    assert.ok(Math.abs(h[7] - 0.9890738003669028) < 1e-12);
    const p = NT.puntosRejilla(16, 16);
    assert.deepEqual([p[0], p[1]], [-128, -128]);
    assert.deepEqual([p[2], p[3]], [-112, -128]); // x avanza por columnas
    assert.deepEqual([p[16 * 2], p[16 * 2 + 1]], [-128, -112]);
    assert.equal(NT.redondearPar(2.5), 2);
    assert.equal(NT.redondearPar(3.5), 4);
    assert.equal(NT.redondearPar(150.4), 150);
});

test('el recorte toma los mismos puntos que cv2.resize (sin redimensionar: píxel por píxel)', () => {
    // Lado 255 → 255: el primer punto es la esquina y el último 254 píxeles después
    const [y1, x1, y2, x2] = NT.cajaRecorte(240, 180, 255, 255, 481, 361);
    const c = (255 + 1) / 2;
    assert.ok(Math.abs(x1 * 480 - Math.floor(240 - c + 0.5)) < 1e-9);
    assert.ok(Math.abs((x2 - x1) * 480 - 254) < 1e-9);
    assert.ok(Math.abs((y2 - y1) * 360 - 254) < 1e-9);
    // Achicando 300 → 255: el primer punto es (0,5 × 300/255 − 0,5) después de la esquina
    const k = NT.cajaRecorte(100, 100, 300, 255, 481, 481);
    const x0 = Math.floor(100 - 301 / 2 + 0.5);
    assert.ok(Math.abs(k[1] * 480 - (x0 + 0.5 * 300 / 255 - 0.5)) < 1e-9);
});

// ---------------------------------------------------------------- cuadro guía
/** Un cuadro guía de 16 × 16 con dibujo (no liso); `corrimiento` lo mueve. */
function gris(corrimiento = 0, contraste = 60) {
    const g = new Float32Array(256);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) g[i * 16 + j] = 120 + contraste * Math.sin((i + j + corrimiento) * 0.9);
    return g;
}

/** El fondo que se veía cuando apareció el cuadro (con manchas, no liso). */
function fondo() {
    const g = new Float32Array(256);
    for (let i = 0; i < 256; i++) g[i] = 90 + 50 * Math.cos(i * 0.37) * Math.sin(i * 0.11);
    return g;
}

/** Cuenta nueva que ya vio el fondo (como cuando aparece el cuadro). */
function cuentaConFondo(t = -100) {
    const c = new NT.CuentaGuia();
    assert.equal(c.actualizar(fondo(), t).estado, 'esperando');
    return c;
}

test('cuadro guía: cuenta 3, 2, 1 con el objeto quieto y después aprende', () => {
    const c = cuentaConFondo();
    assert.deepEqual([c.actualizar(gris(), 0).estado, c.actualizar(gris(), 0).restante], ['contando', 3]);
    assert.equal(c.actualizar(gris(), 1100).restante, 2);
    assert.equal(c.actualizar(gris(), 2100).restante, 1);
    assert.equal(c.actualizar(gris(), 2999).estado, 'contando');
    assert.equal(c.actualizar(gris(), 3000).estado, 'listo');
});

test('cuadro guía: si la imagen cambia mucho, vuelve a empezar; el ruido chico no la corta', () => {
    const c = cuentaConFondo();
    c.actualizar(gris(), 0);
    c.actualizar(gris(), 2000);
    // Ruido de la cámara (±3 niveles): sigue contando
    const ruido = gris().map((v, i) => v + ((i * 7) % 7) - 3);
    assert.equal(c.actualizar(ruido, 2500).restante, 1);
    // Se movió el objeto: empieza de nuevo
    const r = c.actualizar(gris(2), 2600);
    assert.equal(r.estado, 'contando');
    assert.equal(r.restante, 3);
    assert.equal(r.movido, true);
    assert.equal(c.reinicios, 1);
    assert.equal(c.actualizar(gris(2), 5500).estado, 'contando');
    assert.equal(c.actualizar(gris(2), 5600).estado, 'listo');
});

test('cuadro guía: no aprende el fondo que ya estaba ni algo liso que lo tapa', () => {
    // El fondo (con dibujos) quieto 10 s: nunca cuenta
    const c = new NT.CuentaGuia();
    for (let t = 0; t <= 10000; t += 500) assert.equal(c.actualizar(fondo(), t).estado, 'esperando');
    assert.ok(c.actualizar(fondo(), 10500).esperandoMs >= 10000);
    // Algo liso tapa el cuadro (la mano contra la cámara): no cuenta
    const liso = new Float32Array(256).fill(200);
    for (let t = 11000; t <= 16000; t += 500) assert.equal(c.actualizar(liso, t).estado, 'liso');
    // Alguien pasa por delante y se va: al volver el fondo, deja de contar
    assert.equal(c.actualizar(gris(), 17000).estado, 'contando');
    assert.equal(c.actualizar(fondo(), 18000).estado, 'esperando');
    assert.equal(c.actualizar(fondo(), 21000).estado, 'esperando');
});

test('cuadro guía: centrado, cuadrado, y + y − lo cambian dentro de los límites', () => {
    const g = NT.cuadroGuia(480, 360);
    assert.equal(g.w, g.h);
    assert.equal(g.w, 90); // 25 % de 360
    assert.equal(g.x, 195);
    assert.equal(g.y, 135);
    let f = NT.GUIA.fraccion;
    for (let i = 0; i < 20; i++) f = NT.cambiarFraccion(f, 1);
    assert.equal(f, NT.GUIA.fraccionMax);
    for (let i = 0; i < 20; i++) f = NT.cambiarFraccion(f, -1);
    assert.equal(f, NT.GUIA.fraccionMin);
    assert.ok(NT.cambiarFraccion(0.25, 1) > 0.25 && NT.cambiarFraccion(0.25, -1) < 0.25);
});

// ---------------------------------------------------------------- estados
const caja = (cx, cy, h, puntaje = 0.95, extra = {}) => ({ cx, cy, w: h, h, puntaje, ...extra });

/** Aprende en t y confirma con 6 cuadros buenos en 1,2 s; devuelve el selector siguiendo. */
function aprendidoYConfirmado(h = 0.2) {
    const s = new NT.SelectorVisual();
    s.aprendido({ cx: 0.5, cy: 0.5, w: 0.25, h: 0.25 }, 0);
    assert.equal(s.estado, 'confirmando');
    for (let i = 1; i <= 6; i++) s.actualizar(caja(0.5, 0.5, h), i * 200);
    assert.equal(s.estado, 'siguiendo');
    return s;
}

test('aprende, confirma en ~1 s y el tamaño de referencia es el que tenía recién aprendido', () => {
    const s = new NT.SelectorVisual();
    assert.equal(s.estado, 'buscando');
    assert.equal(s.mostrarGuia, true);
    s.aprendido({ cx: 0.5, cy: 0.5, w: 0.25, h: 0.25 }, 0);
    assert.equal(s.mostrarGuia, false);
    // Cuadros buenos pero antes del segundo: sigue confirmando
    for (let i = 1; i <= 5; i++) s.actualizar(caja(0.5, 0.5, 0.2), i * 100);
    assert.equal(s.estado, 'confirmando');
    s.actualizar(caja(0.5, 0.5, 0.2), 1000);
    assert.equal(s.estado, 'siguiendo');
    assert.equal(s.confirmadas, 1);
    assert.equal(s.objetivo.alturaIdeal, 0.2);
    assert.ok(Math.abs(s.distanciaM() - 1.5) < 1e-9);
    s.actualizar(caja(0.5, 0.5, 0.1), 1100);
    assert.ok(Math.abs(s.distanciaM() - 3) < 1e-9);
});

test('puntaje bajo: perdiendo; vuelve a verlo: siguiendo; ~2 s así: perdido y vuelve el cuadro guía', () => {
    const s = aprendidoYConfirmado();
    s.actualizar(caja(0.5, 0.5, 0.2, 0.3), 1400);
    assert.equal(s.estado, 'perdiendo');
    s.actualizar(caja(0.52, 0.5, 0.2), 1500);
    assert.equal(s.estado, 'siguiendo');
    s.actualizar(caja(0.5, 0.5, 0.2, 0.2), 1600);
    s.revisarTiempo(3400);
    assert.equal(s.estado, 'perdiendo');
    s.revisarTiempo(3500);
    assert.equal(s.estado, 'perdido');
    assert.equal(s.perdidas, 1);
    assert.equal(s.mostrarGuia, true);
});

test('la huella evita quedarse pegado al fondo: buen puntaje con huella distinta = perdiendo y después perdido', () => {
    const s = aprendidoYConfirmado();
    // NanoTrack se fue al fondo: puntaje alto, pero la huella no coincide
    for (let t = 1400; t <= 3300; t += 100) {
        s.actualizar(caja(0.7, 0.4, 0.3, 0.97, { huellaMala: true }), t);
        assert.notEqual(s.estado, 'siguiendo');
    }
    s.revisarTiempo(3400);
    assert.equal(s.estado, 'perdido');
});

test('perdido: lo retoma solo solo si el puntaje es bueno Y la huella coincide; o se vuelve a aprender', () => {
    const s = aprendidoYConfirmado();
    s.actualizar(caja(0.5, 0.5, 0.2, 0.1), 1400);
    s.revisarTiempo(3500);
    assert.equal(s.estado, 'perdido');
    // Buen puntaje pero sin comparar la huella: sigue perdido
    s.actualizar(caja(0.4, 0.5, 0.2, 0.95), 3600);
    assert.equal(s.estado, 'perdido');
    // Con la huella: lo retoma solo
    s.actualizar(caja(0.4, 0.5, 0.2, 0.95, { huellaOk: true }), 3700);
    assert.equal(s.estado, 'siguiendo');
    assert.equal(s.retomadas, 1);
    assert.equal(s.objetivo.alturaIdeal, 0.2); // el tamaño de referencia no cambia

    // Otra pérdida y lo vuelve a aprender en el cuadro guía
    s.actualizar(caja(0.4, 0.5, 0.2, 0.1), 3800);
    s.revisarTiempo(6000);
    assert.equal(s.estado, 'perdido');
    s.aprendido({ cx: 0.5, cy: 0.5, w: 0.3, h: 0.3 }, 6100);
    assert.equal(s.reaprendidas, 1);
    assert.equal(s.estado, 'confirmando');
});

test('si se pierde mientras aprende, no lo retoma solo: hay que volver a mostrarlo', () => {
    const s = new NT.SelectorVisual();
    s.aprendido({ cx: 0.5, cy: 0.5, w: 0.25, h: 0.25 }, 0);
    s.actualizar(caja(0.5, 0.5, 0.2, 0.1), 100);
    s.revisarTiempo(2100);
    assert.equal(s.estado, 'perdido');
    s.actualizar(caja(0.5, 0.5, 0.2, 0.95, { huellaOk: true }), 2200);
    assert.equal(s.estado, 'perdido');
});

// ---------------------------------------------------------------- comando
/** Corre el bucle de control (15 Hz) un rato y devuelve los rc que mandaría la cabina en el aire. */
function rcs(seguidor, desde, hasta) {
    const lista = [];
    for (let t = desde; t <= hasta; t += 66) {
        const { comando, estado } = seguidor.tickControl(t);
        lista.push({ estado, rc: S.comandoControlReal(comando, estado, LIM, 1) });
    }
    return lista;
}

test('rc 0 0 0 0 con el cuadro guía, aprendiendo, perdiendo y perdido', () => {
    const sel = new NT.SelectorVisual();
    const seg = new S.Seguidor(A, sel);
    const cero = r => r.rc.lr === 0 && r.rc.fb === 0 && r.rc.ud === 0 && r.rc.yaw === 0;
    assert.ok(rcs(seg, 0, 1000).every(cero), 'cuadro guía');
    sel.aprendido({ cx: 0.2, cy: 0.5, w: 0.25, h: 0.25 }, 1000);
    sel.actualizar(caja(0.2, 0.5, 0.1), 1100);
    assert.ok(rcs(seg, 1100, 1500).every(cero), 'aprendiendo');
    for (let i = 0; i < 6; i++) sel.actualizar(caja(0.2, 0.5, 0.1), 1500 + i * 100);
    assert.equal(sel.estado, 'siguiendo');
    sel.actualizar(caja(0.2, 0.5, 0.1, 0.2), 2200);
    assert.equal(sel.estado, 'perdiendo');
    assert.ok(rcs(seg, 2200, 4000).every(cero), 'perdiendo');
    seg.tickControl(4300);
    assert.equal(sel.estado, 'perdido');
    assert.ok(rcs(seg, 4300, 6000).every(cero), 'perdido');
});

test('siguiendo: gira y avanza hacia el objeto lejano, nunca atrás ni de costado', () => {
    const sel = aprendidoYConfirmado(0.2);
    const seg = new S.Seguidor(A, sel);
    // A la izquierda y más chico que al aprenderlo (lejos)
    sel.actualizar(caja(0.2, 0.5, 0.1), 1400);
    let ultimo = null;
    for (let t = 1400; t <= 3000; t += 66) {
        sel.actualizar(caja(0.2, 0.5, 0.1), t);
        const { comando, estado } = seg.tickControl(t);
        ultimo = S.comandoControlReal(comando, estado, LIM, 1);
        assert.equal(ultimo.lr, 0);
        assert.ok(ultimo.fb >= 0);
    }
    assert.ok(ultimo.yaw < 0, 'gira a la izquierda');
    assert.ok(ultimo.fb > 0, 'avanza');
    assert.ok(Math.abs(ultimo.yaw) <= LIM.yaw && ultimo.fb <= LIM.fb);

    // Más grande que al aprenderlo (más cerca de 1,5 m): no retrocede, queda en el lugar
    const sel2 = aprendidoYConfirmado(0.2);
    const seg2 = new S.Seguidor(A, sel2);
    for (let t = 1400; t <= 3000; t += 66) {
        sel2.actualizar(caja(0.5, 0.5, 0.4), t);
        const { comando, estado } = seg2.tickControl(t);
        const rc = S.comandoControlReal(comando, estado, LIM, 1);
        assert.equal(rc.fb, 0);
        assert.equal(rc.lr, 0);
    }
});

test('el tamaño aprendido solo cambia la distancia del modo nuevo: persona y objetos de COCO igual que antes', () => {
    const C = S.Controlador;
    assert.equal(C.alturaIdeal({ tipo: 'objeto', clase: 'objeto', alturaIdeal: 0.3 }, A), 0.3);
    assert.equal(C.alturaIdeal({ tipo: 'cuerpo', clase: 'person' }, A), A.alturaObjetivo);
    assert.equal(C.alturaIdeal({ tipo: 'cara', clase: 'person' }, A), A.alturaObjetivoCara);
    assert.equal(C.alturaIdeal({ tipo: 'objeto', clase: 'bottle' }, A), S.alturaIdealObjeto('bottle', A));
});

// ---------------------------------------------------------------- pantalla de la cámara e informe
test('pantalla de la cámara: textos del cuadro guía y del objeto perdido; el informe trae lo pedido', () => {
    const info = (estado, extra = {}) => ({ estado, visual: true, condiciones: { ok: true, motivos: [] }, velocidad: 1, ...extra });
    const d = (i) => E.describirEnsayo(E.simularCabina({ yaw: 0, ud: 0, fb: 0 }, i, false), i, A);
    assert.match(d(info('buscando', { guia: { estado: 'contando', restante: 2 } })).titulo, /Quieto: mostrá el objeto en el cuadro \(aprende en 2\)/);
    assert.match(d(info('confirmando')).titulo, /Quieto: aprendiendo el objeto/);
    assert.match(d(info('perdido')).titulo, /Quieto: objeto perdido/);
    assert.equal(S.estadoTarjeta(info('perdido')).titulo, 'Objeto perdido: volvé a mostrarlo en el cuadro');
    assert.equal(S.estadoTarjeta(info('buscando')).titulo, 'Poné el objeto adentro del cuadro');

    const est = new E.Estadisticas(0);
    const pasos = [['buscando', 0], ['confirmando', 3000], ['siguiendo', 4000], ['perdiendo', 6000], ['perdido', 8000], ['confirmando', 11000], ['siguiendo', 12000]];
    let n = 0;
    for (const [estado, t] of pasos) {
        // Huella: 0,96 y 0,90 mientras lo sigue; las de perdiendo (0,6) y perdido (0,5) no cuentan
        const parecido = { siguiendo: t < 5000 ? 0.96 : 0.9, perdiendo: 0.6, perdido: 0.5 }[estado] ?? null;
        est.agregar(info(estado, { puntaje: 0.9, nAnalisis: ++n, fps: 12, reaprendidas: t >= 11000 ? 1 : 0, fraccionGuia: 0.25, tiempos: { nanotrack: 60, huella: 30, lienzo: 2 },
            parecido, nHuellas: parecido === null ? 0 : n }),
            // Con el cuadro guía o aprendiendo la velocidad no se mide: no cuenta como "análisis lento"
            { accion: estado === 'siguiendo' ? 'mandar' : 'quieto', lento: estado !== 'siguiendo', ejes: { yaw: 0, ud: 0, fb: 0 } }, t);
    }
    const r = est.resumen();
    assert.equal(r.visual, true);
    assert.equal(r.reaprendidas, 1);
    assert.equal(r.perdidas, 1);
    assert.equal(r.puntajePromedio, 0.9);
    assert.equal(r.parecidoMin, 0.9);
    assert.equal(r.parecidoPromedio, 0.93);
    // Lento solo cuenta en "perdiendo" (6 a 8 s), no con el cuadro guía, aprendiendo ni perdido
    assert.equal(r.pctLento, Math.round(2000 / 12000 * 100));
    const texto = E.textoInforme({ resumen: r, ajustes: A, visual: true, fraccionGuia: 0.25, ajustesVisual: NT.AJUSTES_VISUAL });
    for (const parte of ['Modo: Mostrar un objeto', 'Cuadros por segundo del seguidor', 'NanoTrack 60 ms', 'huella 30 ms', 'Puntaje promedio de NanoTrack: 90 %',
        'Se perdió: 1 vez', 'lo retomó solo: 0 veces', 'lo volvió a aprender en el cuadro: 1 vez', 'Cuadro guía: 25 %',
        'Parecido con la huella mientras lo sigue: promedio 93 % · mínimo 90 %', 'para retomarlo solo, 90 %']) {
        assert.ok(texto.includes(parte), `falta "${parte}" en el informe`);
    }
});

test('el ejecutor lee float16 como los pesos convertidos', () => {
    const f = NT.float16AFloat32(new Uint16Array([0x3c00, 0xc000, 0x0000, 0x3555, 0x7bff, 0x0001]));
    assert.equal(f[0], 1);
    assert.equal(f[1], -2);
    assert.equal(f[2], 0);
    assert.ok(Math.abs(f[3] - 0.333251953125) < 1e-12);
    assert.equal(f[4], 65504);
    assert.ok(Math.abs(f[5] - 5.960464477539063e-8) < 1e-20);
});
