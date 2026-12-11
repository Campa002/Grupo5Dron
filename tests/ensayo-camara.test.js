/**
 * Pruebas de la prueba del seguimiento sin dron (pantalla con la cámara del celular, dron-ensayo.js):
 * calcula lo mismo que la cabina con el dron en el aire, lo dice en palabras ("Giraría a la izquierda",
 * "Avanzaría (está lejos)", "Quieto: está cerca"...), nunca retrocede, y arma el informe. Sin navegador ni dron.
 *
 * Ejecutar: node --test tests/
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Seguimiento = require('../backend/public/js/dron-seguimiento.js');
const Ensayo = require('../backend/public/js/dron-ensayo.js');

const A = { ...Seguimiento.AJUSTES_POR_DEFECTO };
const L = Seguimiento.LIMITES_CONTROL_REAL;

/** Condiciones como las calcula la pantalla (simularVuelo): solo cuenta la velocidad del celular. */
function condiciones(fps = 6, { backend = 'webgl', calentando = false } = {}) {
    return Seguimiento.condicionesControlReal({ ...Seguimiento.CONTEXTO_EN_EL_AIRE, backend, fps, calentando }, A);
}

function persona(cx, cy, h, score = 0.9) {
    const w = h * 0.4;
    return { clase: 'person', score, x: cx - w / 2, y: cy - h / 2, w, h };
}

/**
 * Una persona quieta en (cx, cy) con alto h, analizada a 6 por segundo durante `seg` segundos, con el bucle de
 * control a 15 Hz (como la pantalla). Devuelve lo que muestra la pantalla al final.
 */
function seguirPersona(cx, cy, h, seg = 4, fps = 6) {
    const seguidor = new Seguimiento.Seguidor(A, new Seguimiento.Selector(A, { tipo: 'persona' }));
    let mandando = false;
    let ultimo = null;
    let proxDeteccion = 0;
    let maxAtras = 0;
    for (let t = 0; t <= seg * 1000; t += 1000 / 15) {
        if (t >= proxDeteccion) {
            seguidor.procesarDeteccion([persona(cx, cy, h)], t);
            proxDeteccion += 1000 / fps;
        }
        const { comando, estado } = seguidor.tickControl(t);
        const info = {
            estado, objetivo: seguidor.selector.objetivo, confirmaciones: seguidor.selector.confirmaciones,
            confirmacionVentana: A.confirmacionVentana, condiciones: condiciones(fps), velocidad: 1,
        };
        const sim = Ensayo.simularCabina(comando, info, mandando);
        mandando = sim.mandando;
        maxAtras = Math.min(maxAtras, sim.ejes.fb);
        ultimo = { sim, info, d: Ensayo.describirEnsayo(sim, info, A) };
    }
    return { ...ultimo, maxAtras };
}

test('calcula lo mismo que la cabina en el aire: decidirSeguimiento + comandoControlReal con los mismos límites', () => {
    const cmds = [{ yaw: 0.5, ud: -0.4, fb: 0.3 }, { yaw: -0.02, ud: 0.1, fb: 0 }, { yaw: 0, ud: 0, fb: 0.19 }];
    for (const cmd of cmds) {
        for (const estado of ['buscando', 'confirmando', 'siguiendo', 'perdiendo', 'perdido']) {
            for (const [fps, velocidad] of [[6, 1], [3.5, 0.875], [2, 0]]) {
                for (const mandando of [false, true]) {
                    const info = { estado, condiciones: condiciones(fps), velocidad };
                    const sim = Ensayo.simularCabina(cmd, info, mandando);
                    const d = Seguimiento.decidirSeguimiento({ enVuelo: true, conexionOk: true, maniobra: false, condiciones: info.condiciones, mandando });
                    assert.equal(sim.accion, d.accion);
                    const esperado = d.accion === 'mandar' ? Seguimiento.comandoControlReal(cmd, estado, L, velocidad) : { lr: 0, fb: 0, ud: 0, yaw: 0 };
                    assert.deepEqual(sim.ejes, esperado);
                    assert.equal(sim.ejes.lr, 0);
                    assert.ok(Math.abs(sim.ejes.yaw) <= L.yaw + 1e-9 && Math.abs(sim.ejes.ud) <= L.ud + 1e-9 && Math.abs(sim.ejes.fb) <= L.fb + 1e-9);
                }
            }
        }
    }
});

test('la pantalla calcula las condiciones como en el aire: solo cuenta la velocidad del celular', () => {
    const s = new Seguimiento({ videoEl: {}, simularVuelo: true });
    s.vision.backend = 'webgl';
    s._fps = 5;
    s._calentando = false;
    assert.deepEqual(s.condiciones(), { ok: true, motivos: [], lento: false });
    s._fps = 2;
    assert.equal(s.condiciones().lento, true);
    // Sin simularVuelo (la cabina, sin datos del dron) no se cumplen
    const c = new Seguimiento({ videoEl: {} });
    c.vision.backend = 'webgl';
    c._fps = 5;
    c._calentando = false;
    assert.equal(c.condiciones().ok, false);
});

test('persona a la izquierda: "Giraría a la izquierda"; a la derecha: "Giraría a la derecha"', () => {
    const izq = seguirPersona(0.2, 0.5, 0.75);
    assert.equal(izq.info.estado, 'siguiendo');
    assert.ok(izq.sim.ejes.yaw < 0);
    assert.match(izq.d.titulo, /^Giraría a la izquierda/);
    assert.ok(izq.d.barras.giro.rel < 0);
    assert.equal(izq.d.barras.giro.texto, 'izquierda');
    const der = seguirPersona(0.8, 0.5, 0.75);
    assert.ok(der.sim.ejes.yaw > 0);
    assert.match(der.d.titulo, /^Giraría a la derecha/);
    assert.equal(der.d.barras.giro.texto, 'derecha');
});

test('lejos: "Avanzaría (está lejos)"; cerca: "Quieto: está cerca" y nunca atrás', () => {
    const lejos = seguirPersona(0.5, 0.5, 0.3);
    assert.ok(lejos.sim.ejes.fb > 0);
    assert.match(lejos.d.titulo, /avanzaría \(está lejos\)/i);
    assert.equal(lejos.d.barras.avance.texto, 'adelante');
    assert.equal(lejos.d.mueve, true);

    const cerca = seguirPersona(0.5, 0.5, 0.8);
    assert.equal(cerca.sim.ejes.fb, 0);
    assert.equal(cerca.d.titulo, 'Quieto: está cerca');
    assert.equal(cerca.d.mueve, false);
    assert.equal(cerca.maxAtras, 0, 'nunca retrocede');

    const muyCerca = seguirPersona(0.5, 0.5, 0.9);
    assert.equal(muyCerca.d.titulo, 'Quieto: está muy cerca');
    assert.equal(muyCerca.maxAtras, 0);
});

test('centrado y a la distancia justa: "Quieto: está cerca"; girando y cerca dice que no avanza', () => {
    const justo = seguirPersona(0.5, 0.5, A.alturaObjetivo);
    assert.equal(justo.d.titulo, 'Quieto: está cerca');
    const costado = seguirPersona(0.2, 0.5, 0.8);
    assert.match(costado.d.titulo, /^Giraría a la izquierda/);
    assert.equal(costado.d.detalle, 'No avanza: está cerca.');
});

test('recuadro cortado abajo: no avanza porque no se ve entero', () => {
    const r = seguirPersona(0.5, 0.75, 0.5); // de 0,5 a 1,0: cortado abajo
    assert.equal(r.sim.ejes.fb, 0);
    assert.match(`${r.d.titulo} ${r.d.detalle}`, /no se ve entero/);
});

test('objetivo perdido, buscando, objeto en la mano y "no encuentro": quieto, en palabras', () => {
    const sim = (estado, extra = {}) => {
        const info = { estado, condiciones: condiciones(), velocidad: 1, confirmacionVentana: 8, confirmaciones: 3, ...extra };
        const s = Ensayo.simularCabina({ yaw: 0.3, ud: 0.2, fb: 0.2 }, info, true);
        return { s, d: Ensayo.describirEnsayo(s, info, A) };
    };
    let r = sim('perdido');
    assert.equal(r.d.titulo, 'Quieto: objetivo perdido');
    assert.deepEqual(r.s.ejes, { lr: 0, fb: 0, ud: 0, yaw: 0 });
    r = sim('buscando', { mano: true });
    assert.equal(r.d.titulo, 'Quieto: buscando un objeto en la mano');
    r = sim('buscando');
    assert.equal(r.d.titulo, 'Quieto: buscando a quién seguir');
    r = sim('buscando', { objeto: 'taza', noEncuentra: true });
    assert.equal(r.d.titulo, 'Quieto: no encuentro «taza»');
    r = sim('confirmando');
    assert.equal(r.d.titulo, 'Quieto: confirmando (3/8)');
    for (const b of Object.values(r.d.barras)) assert.equal(b.texto, 'quieto');
    r = sim('apagado');
    assert.equal(r.d.titulo, '');
});

test('celular lento: "Quieto: analizando" con el motivo, y si lo movía, frena (quieto)', () => {
    const info = { estado: 'siguiendo', condiciones: condiciones(2), velocidad: 0 };
    const s = Ensayo.simularCabina({ yaw: 0.3, ud: 0, fb: 0.2 }, info, true);
    assert.equal(s.accion, 'quieto');
    assert.equal(s.mandando, false);
    assert.deepEqual(s.ejes, { lr: 0, fb: 0, ud: 0, yaw: 0 });
    const d = Ensayo.describirEnsayo(s, info, A);
    assert.equal(d.titulo, 'Quieto: analizando');
    assert.match(d.detalle, /^La imagen se analiza muy lento/);
    // Calentando (primeros segundos): también "analizando"
    const cal = { estado: 'buscando', condiciones: condiciones(0, { calentando: true }), velocidad: 0 };
    assert.equal(Ensayo.describirEnsayo(Ensayo.simularCabina({ yaw: 0, ud: 0, fb: 0 }, cal, false), cal, A).titulo, 'Quieto: analizando');
    // Sin placa de video
    const cpu = { estado: 'siguiendo', condiciones: condiciones(6, { backend: 'cpu' }), velocidad: 1 };
    assert.equal(Ensayo.describirEnsayo(Ensayo.simularCabina({ yaw: 0.3, ud: 0, fb: 0 }, cpu, false), cpu, A).titulo, 'Quieto: analizando');
});

test('de 3 a 4 detecciones por segundo se movería, pero más despacio (los mismos límites achicados)', () => {
    const info = { estado: 'siguiendo', condiciones: condiciones(3), velocidad: Seguimiento.factorVelocidad(3, A) };
    const s = Ensayo.simularCabina({ yaw: 1, ud: 0, fb: 1 }, info, true);
    assert.equal(s.accion, 'mandar');
    assert.ok(Math.abs(s.ejes.yaw - L.yaw * 0.75) < 1e-9);
    assert.ok(Math.abs(s.ejes.fb - L.fb * 0.75) < 1e-9);
    const d = Ensayo.describirEnsayo(s, info, A);
    assert.equal(d.barras.giro.rc, 15);
    assert.ok(Math.abs(d.barras.giro.rel - 0.75) < 1e-9);
});

test('estadísticas: confirmaciones, pérdidas, tiempo hasta confirmar y detecciones por segundo sin el calentamiento', () => {
    const e = new Ensayo.Estadisticas(0);
    const paso = (t, estado, fps, extra = {}) => e.agregar({ estado, fps, calentando: false, tiempos: { coco: 120, caras: 40, huella: null, lienzo: 3 }, ...extra },
        { accion: 'mandar', lento: false, ejes: { yaw: estado === 'siguiendo' ? 0.1 : 0, ud: 0, fb: 0 } }, t);
    paso(0, 'buscando', 0, { calentando: true });
    paso(1000, 'buscando', 9, { calentando: true }); // no cuenta
    paso(2000, 'confirmando', 5);
    paso(3500, 'siguiendo', 6);
    paso(5000, 'siguiendo', 4);
    paso(6000, 'perdido', 5);
    paso(7000, 'confirmando', 5);
    paso(8000, 'siguiendo', 5);
    paso(9000, 'siguiendo', 5);
    const r = e.resumen();
    assert.equal(r.confirmaciones, 2);
    assert.equal(r.perdidas, 1);
    assert.equal(r.segHastaConfirmar, 3.5);
    assert.equal(r.fpsMin, 4);
    assert.equal(r.fpsMax, 6);
    assert.equal(r.muestrasFps, 7);
    assert.equal(r.duracionS, 9);
    assert.deepEqual(r.tiempos, { coco: 120, caras: 40, lienzo: 3 });
    assert.equal(r.pctSiguiendo, 39); // 3,5 s de 9 s
    assert.equal(r.pctPerdido, 11);
    assert.equal(r.pctLento, 0);
});

test('modelo del celular desde el user agent (WebView del APK)', () => {
    assert.equal(Ensayo.modeloDesdeUA('Mozilla/5.0 (Linux; Android 16; SM-A065M Build/BP2A.250605.031; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36'), 'SM-A065M');
    assert.equal(Ensayo.modeloDesdeUA('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36'), 'Pixel 7');
    assert.equal(Ensayo.modeloDesdeUA('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36'), ''); // Chrome lo esconde
    assert.equal(Ensayo.modeloDesdeUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), '');
});

test('el informe trae el celular, la velocidad, los tiempos, lo que pasó y los ajustes', () => {
    const e = new Ensayo.Estadisticas(0);
    e.agregar({ estado: 'confirmando', fps: 4.2, calentando: false, tiempos: { coco: 180, caras: 40, huella: 25, lienzo: 3 } }, { accion: 'mandar', ejes: { yaw: 0, ud: 0, fb: 0 } }, 1000);
    e.agregar({ estado: 'siguiendo', fps: 4.2, calentando: false, tiempos: {} }, { accion: 'mandar', ejes: { yaw: 0.1, ud: 0, fb: 0 } }, 3000);
    const texto = Ensayo.textoInforme({
        fecha: '10/12/2026', celular: 'SM-A065M', android: '16', camara: 'trasera',
        imagen: { fuente: '720×960', analizada: '320×320', bordes: true }, backend: 'webgl', gpu: { version: 2, float32: false },
        conCaras: true, sigue: 'Persona', resumen: e.resumen(), ajustes: A, liviano: false,
    });
    for (const parte of ['SM-A065M · Android 16', 'Cámara: trasera', 'analizada 320×320 con bordes', 'promedio 4,2', 'COCO 180 ms', 'caras 40 ms',
        'huella 25 ms', 'Confirmó: 1 vez · la primera a los 3 s', 'Se perdió: 0 veces', 'imagen 320 px', 'caras cada 3', 'calentamiento 3 s',
        'límites giro 20, altura 15, avance 15', 'confirma con 1 de 85 % o 3 seguidas', 'retoma con 2', 'perdido con 3 de 5 y 2 s sin verlo',
        'tardó 3 s', 'la retomó sola: 0 veces', 'candidatos desde 50 %', 'nunca se manda nada al dron']) {
        assert.ok(texto.includes(parte), `falta «${parte}» en:\n${texto}`);
    }
});

test('estadísticas: cuenta las veces que la retomó sola y cuánto tardó, aparte de las confirmaciones', () => {
    const e = new Ensayo.Estadisticas(0);
    const paso = (estado, t, extra = {}) => e.agregar({ estado, fps: 4, calentando: false, tiempos: {}, ...extra }, { accion: 'quieto', ejes: { yaw: 0, ud: 0, fb: 0 } }, t);
    paso('confirmando', 500);
    paso('siguiendo', 1500);          // confirmó en 1,5 s
    paso('perdiendo', 2000);          // "perdiendo" y vuelve: no es ni confirmación ni retoma
    paso('siguiendo', 2300);
    paso('perdiendo', 3000);
    paso('perdido', 5000);
    paso('confirmando', 5400, { retomando: true });
    paso('siguiendo', 5700);          // la retomó sola en 0,7 s
    paso('perdido', 8000);
    paso('siguiendo', 8300);          // con 85 % pasa directo (sin "confirmando"): también es retoma
    const r = e.resumen();
    assert.equal(r.confirmaciones, 1);
    assert.deepEqual(r.segConfirmar, [1.5]);
    assert.equal(r.perdidas, 2);
    assert.equal(r.retomas, 2);
    assert.deepEqual(r.segRetomar, [0.7, 0.3]);
    const texto = Ensayo.textoInforme({ fecha: '11/12/2026', resumen: r, ajustes: A, sigue: 'Persona' });
    assert.ok(texto.includes('la retomó sola: 2 veces (tardó 0,7 · 0,3 s)'), texto);
});

test('informe del objeto en la mano: qué vio COCO y por qué lo descartó', () => {
    const e = new Ensayo.Estadisticas(0);
    const vistos = [
        { clase: 'bottle', conf: 0.42, motivo: 'poca confianza' },
        { clase: 'chair', conf: 0.7, motivo: 'no se lleva en la mano' },
    ];
    for (let i = 0; i < 4; i++) {
        e.agregar({ estado: 'buscando', fps: 4, calentando: false, tiempos: {}, manoVistos: vistos, nAnalisis: i }, { accion: 'quieto', ejes: { yaw: 0, ud: 0, fb: 0 } }, i * 100);
        // El mismo análisis en el paso siguiente de control no se vuelve a contar
        e.agregar({ estado: 'buscando', fps: 4, calentando: false, tiempos: {}, manoVistos: vistos, nAnalisis: i }, { accion: 'quieto', ejes: { yaw: 0, ud: 0, fb: 0 } }, i * 100 + 50);
    }
    const r = e.resumen();
    const botella = r.vistosMano.find(v => /otella|bottle/.test(v.nombre || v.clase));
    assert.ok(botella, JSON.stringify(r.vistosMano));
    assert.equal(botella.veces, 4);
    const texto = Ensayo.textoInforme({ fecha: '11/12/2026', resumen: r, ajustes: A, sigue: 'Objeto en la mano', mano: true });
    assert.ok(texto.includes('lo que vio COCO'), texto);
    assert.ok(texto.includes('poca confianza') && texto.includes('no se lleva en la mano'), texto);
    const nada = Ensayo.textoInforme({ fecha: '11/12/2026', resumen: new Ensayo.Estadisticas(0).resumen(), ajustes: A, sigue: 'Objeto en la mano', mano: true });
    assert.ok(nada.includes('COCO no vio ningún objeto'), nada);
});
