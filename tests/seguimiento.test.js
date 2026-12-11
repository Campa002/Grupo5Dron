/**
 * Pruebas automáticas del seguimiento (selector + controlador), con recorridos sintéticos.
 * No usan el navegador, el modelo ni el dron: se le pasan detecciones inventadas y el tiempo a mano.
 *
 * Ejecutar: node --test tests/
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Seguimiento = require('../backend/public/js/dron-seguimiento.js');

const A = { ...Seguimiento.AJUSTES_POR_DEFECTO };
const C = Seguimiento.Controlador;
const EPS = 1e-9;

/** Una persona centrada en (cx, cy) con altura de recuadro h (todo normalizado). */
function persona(cx, cy, h, score = 0.9) {
    const w = h * 0.4;
    return { clase: 'person', score, x: cx - w / 2, y: cy - h / 2, w, h };
}

const interpolar = (a, b, f) => a + (b - a) * Math.max(0, Math.min(1, f));

/**
 * Corre el seguidor: detecciones a `fps` y control a 15 Hz, durante `durMs`.
 * @param {(t:number) => Array} generar candidatos en el tiempo t
 */
function simular(durMs, generar, { ajustes = A, fps = 8 } = {}) {
    const seg = new Seguimiento.Seguidor(ajustes);
    const registro = [];
    let tDet = 0;
    for (let t = 0; t <= durMs + 1e-6; t += 1000 / 15) {
        while (tDet <= t) {
            seg.procesarDeteccion(generar(tDet), tDet);
            tDet += 1000 / fps;
        }
        const r = seg.tickControl(t);
        registro.push({ t, ...r, objetivo: seg.selector.objetivo ? { ...seg.selector.objetivo } : null });
    }
    return registro;
}

const ultimo = reg => reg[reg.length - 1];
const en = (reg, t) => reg.reduce((m, r) => (Math.abs(r.t - t) < Math.abs(m.t - t) ? r : m));

// ---------------------------------------------------------------------------
test('centrado y a la distancia objetivo: comando quieto (zona muerta)', () => {
    const reg = simular(2000, () => [persona(0.5, 0.5, A.alturaObjetivo)]);
    const { comando, estado } = ultimo(reg);
    assert.equal(estado, 'siguiendo');
    assert.deepEqual(comando, { yaw: 0, ud: 0, fb: 0 });
});

test('dentro de la zona muerta no hay comando', () => {
    const reg = simular(2000, () => [persona(0.5 + A.zonaMuertaX * 0.8, 0.5 - A.zonaMuertaY * 0.8, A.alturaObjetivo + A.zonaMuertaTamano * 0.8)]);
    assert.deepEqual(ultimo(reg).comando, { yaw: 0, ud: 0, fb: 0 });
});

test('persona a la derecha: gira a la derecha (yaw), sin roll y acotado', () => {
    const reg = simular(3000, () => [persona(0.9, 0.5, A.alturaObjetivo)]);
    const { comando } = ultimo(reg);
    assert.ok(comando.yaw > 0, 'yaw positivo');
    assert.ok(comando.yaw <= A.velMaxYaw + EPS, 'yaw acotado');
    assert.deepEqual(Object.keys(comando).sort(), ['fb', 'ud', 'yaw'], 'nunca roll');
    assert.equal(comando.ud, 0);
    assert.equal(comando.fb, 0);
});

test('persona a la izquierda: gira a la izquierda', () => {
    const reg = simular(3000, () => [persona(0.1, 0.5, A.alturaObjetivo)]);
    assert.ok(ultimo(reg).comando.yaw < 0);
});

test('persona que se aleja: avanza; que se acerca: queda en el lugar (no retrocede)', () => {
    const lejos = simular(4000, t => [persona(0.5, 0.5, interpolar(A.alturaObjetivo, 0.2, t / 3000))]);
    assert.ok(ultimo(lejos).comando.fb > 0, 'avanza');
    assert.ok(ultimo(lejos).comando.fb <= A.velMaxAvance + EPS, 'avance acotado');
    // Se acerca: el recuadro crece 15 puntos más que el ideal (sin cortarse arriba ni abajo)
    const cerca = simular(4000, t => [persona(0.5, 0.5, interpolar(A.alturaObjetivo, Math.min(0.94, A.alturaObjetivo + 0.15), t / 3000))]);
    assert.equal(ultimo(cerca).comando.fb, 0, 'no retrocede');
});

test('persona arriba del centro: sube; recuadro cortado arriba: no sube ni baja', () => {
    const arriba = simular(3000, () => [persona(0.5, 0.3, 0.3)]);
    assert.ok(ultimo(arriba).comando.ud > 0, 'sube');
    // Recuadro que empieza en el borde superior (cabeza cortada)
    const cortado = simular(3000, () => [{ clase: 'person', score: 0.9, x: 0.4, y: 0, w: 0.2, h: 0.5 }]);
    assert.equal(ultimo(cortado).comando.ud, 0);
});

test('un falso positivo de un solo cuadro (menos de 85 %) no fija un objetivo', () => {
    const reg = simular(2000, t => (t === 0 ? [persona(0.9, 0.5, 0.45, 0.8)] : []));
    assert.ok(reg.every(r => r.estado === 'buscando' || r.estado === 'confirmando'));
    assert.equal(ultimo(reg).estado, 'buscando');
    assert.ok(reg.every(r => r.comando.yaw === 0));
});

test('detecciones por debajo del umbral de confianza se ignoran', () => {
    const reg = simular(2000, () => [persona(0.9, 0.5, 0.45, A.umbralConfianza - 0.05)]);
    assert.equal(ultimo(reg).estado, 'buscando');
    assert.equal(ultimo(reg).comando.yaw, 0);
});

test('cruce de dos personas: no cambia de objetivo', () => {
    // A (más grande, más centrada al inicio) va de 0,4 a 0,8; B va de 0,8 a 0,4. Se cruzan a los 2 s.
    const reg = simular(4500, t => [
        persona(interpolar(0.4, 0.8, t / 4000), 0.5, 0.5),
        persona(interpolar(0.8, 0.4, t / 4000), 0.5, 0.35),
    ]);
    const siguiendo = reg.filter(r => r.objetivo);
    assert.ok(siguiendo.length > 40);
    assert.ok(siguiendo.every(r => r.objetivo.h > 0.45), 'el tamaño del objetivo sigue siendo el de A');
    assert.ok(ultimo(reg).objetivo.cx > 0.7, 'al final el objetivo está donde terminó A');
    assert.ok(reg.every(r => r.estado !== 'perdido'));
});

test('cruce de dos personas del mismo tamaño: sigue a la que venía siguiendo (por la velocidad)', () => {
    const reg = simular(4500, t => [
        persona(interpolar(0.4, 0.8, t / 4000), 0.5, 0.45),
        persona(interpolar(0.8, 0.4, t / 4000), 0.5, 0.45),
    ]);
    assert.ok(ultimo(reg).objetivo.cx > 0.7, 'termina sobre la persona que iba hacia la derecha');
});

test('si desaparece: "perdiendo" (frena sin soltarlo) y perdido con la mayoría de fallas y 2 s sin verlo', () => {
    const corte = 2000;
    const reg = simular(6000, t => (t < corte ? [persona(0.9, 0.5, 0.45)] : []));
    assert.ok(en(reg, corte - 70).comando.yaw > 0, 'antes del corte giraba');
    assert.equal(en(reg, corte + 500).estado, 'perdiendo', 'con 3 fallas pero menos de 2 s, se está perdiendo');
    assert.ok(en(reg, corte + 500).objetivo, 'perdiendo: el objetivo no se suelta');
    assert.deepEqual(en(reg, corte + 500).comando, { yaw: 0, ud: 0, fb: 0 }, 'perdiendo: frena (el comando decae a 0)');
    const primerPerdido = reg.find(r => r.estado === 'perdido');
    assert.ok(primerPerdido, 'pasa a perdido');
    assert.ok(primerPerdido.t >= corte - 125 + A.toleranciaPerdidaMs && primerPerdido.t <= corte + A.toleranciaPerdidaMs + 150,
        `pasa a perdido a los ~2 s sin verlo (${Math.round(primerPerdido.t - corte)} ms después del corte)`);
    assert.deepEqual(primerPerdido.comando, { yaw: 0, ud: 0, fb: 0 }, 'perdido: rc 0 0 0 0 en el acto');
    assert.ok(reg.filter(r => r.t > primerPerdido.t).every(r => r.estado === 'perdido'), 'no se mueve solo: sigue perdido');
    assert.deepEqual(ultimo(reg).comando, { yaw: 0, ud: 0, fb: 0 }, 'queda quieto');
});

test('2 fallas de cada 5 no lo dan por perdido', () => {
    // Detección n.º i (8 por segundo): fallan la 2.ª y la 4.ª de cada 5
    // (el primer segundo y medio se ve siempre: para confirmar hacen falta 8 seguidas)
    const reg = simular(6000, t => (t > 1500 && [1, 3].includes(Math.round(t / 125) % 5) ? [] : [persona(0.6, 0.5, 0.45)]));
    const despues = reg.filter(r => r.t > 1500);
    assert.ok(despues.every(r => r.estado === 'siguiendo' || r.estado === 'perdiendo'), 'nunca perdido');
    assert.ok(despues.some(r => r.estado === 'perdiendo'));
});

test('perdido: con una sola persona en la imagen la retoma sola, aunque aparezca en otro lugar', () => {
    const reg = simular(9000, t => {
        if (t < 2000) return [persona(0.8, 0.5, 0.45)];
        if (t < 5000) return [];
        return [persona(0.2, 0.5, 0.45, 0.8)];
    });
    assert.ok(reg.some(r => r.estado === 'perdido'));
    assert.equal(ultimo(reg).estado, 'siguiendo');
    assert.ok(ultimo(reg).objetivo.cx < 0.3, 'sigue a la persona donde apareció');
});

test('perdido: si reaparece, la retoma con 2 detecciones (o 1 de 85 %), sin confirmar de nuevo desde cero', () => {
    const vuelve = 5000;
    // 80 %: hacen falta 2 seguidas (a 8 por segundo, ~125 ms)
    const reg = simular(7000, t => (t < 2000 || t >= vuelve ? [persona(0.8, 0.5, 0.45, 0.8)] : []));
    const retoma = reg.find(r => r.t >= vuelve && r.estado === 'siguiendo');
    assert.ok(retoma && retoma.t <= vuelve + 2 * 125 + 70, `la retoma enseguida (${retoma && Math.round(retoma.t - vuelve)} ms)`);
    // 90 %: con 1 alcanza
    const reg2 = simular(7000, t => (t < 2000 || t >= vuelve ? [persona(0.8, 0.5, 0.45, 0.9)] : []));
    const retoma2 = reg2.find(r => r.t >= vuelve && r.estado === 'siguiendo');
    assert.ok(retoma2 && retoma2.t <= vuelve + 125 + 70);
});

test('perdido: también la retoma pasados los 5 s', () => {
    const fin = 2000 + A.toleranciaPerdidaMs + A.ventanaReadquisicionMs + 3000;
    const reg = simular(fin + 2000, t => (t < 2000 || t >= fin ? [persona(0.8, 0.5, 0.45)] : []));
    assert.ok(reg.some(r => r.estado === 'perdido'));
    assert.equal(ultimo(reg).estado, 'siguiendo');
});

test('perdido con varias personas: los primeros 5 s solo una cerca de donde estaba; después, la más parecida', () => {
    // Seguía a una a la derecha (cx 0,85, alto 0,3); aparecen dos lejos de ahí
    const varias = () => [persona(0.05, 0.5, 0.3, 0.9), persona(0.2, 0.5, 0.25, 0.9)];
    const reg = simular(6000, t => (t < 2000 ? [persona(0.85, 0.5, 0.3)] : t < 4300 ? [] : varias()));
    assert.equal(en(reg, 5500).estado, 'perdido', 'en los primeros 5 s no se engancha con alguien lejos');
    assert.deepEqual(en(reg, 5500).comando, { yaw: 0, ud: 0, fb: 0 });
    // Pasados los 5 s, la más parecida (más cerca de donde estaba y de tamaño parecido): la de cx 0,2
    const reg2 = simular(12000, t => (t < 2000 ? [persona(0.85, 0.5, 0.3)] : t < 4300 ? [] : varias()));
    assert.equal(ultimo(reg2).estado, 'siguiendo');
    assert.ok(Math.abs(ultimo(reg2).objetivo.cx - 0.2) < 0.05, 'retoma la más parecida');
    // Una que está cerca de donde estaba, entre varias: la retoma enseguida
    const reg3 = simular(7000, t => (t < 2000 ? [persona(0.85, 0.5, 0.3)] : t < 4300 ? [] : [persona(0.15, 0.5, 0.3), persona(0.8, 0.5, 0.3)]));
    assert.equal(en(reg3, 5000).estado, 'siguiendo');
    assert.ok(en(reg3, 5000).objetivo.cx > 0.7);
});

test('no la pierde por fallar 1 o 2 análisis seguidos (a 3 por segundo)', () => {
    // A 3 análisis por segundo, faltan 2 seguidos de cada 5: ~0,7 s sin verla, menos que los 2 s
    const reg = simular(9000, t => (t > 2000 && [1, 2].includes(Math.round(t / 333) % 5) ? [] : [persona(0.6, 0.5, 0.45)]), { fps: 3 });
    assert.ok(reg.filter(r => r.t > 2000).every(r => r.estado === 'siguiendo' || r.estado === 'perdiendo'), 'nunca perdido');
});

test('confirma con 1 detección de 85 % o más; entre 75 % y 85 %, con 3 seguidas', () => {
    const s = new Seguimiento.Selector(A);
    s.actualizar([persona(0.5, 0.5, 0.45, 0.9)], 0);
    assert.equal(s.estado, 'siguiendo', 'una de 90 % alcanza');
    const s2 = new Seguimiento.Selector(A);
    s2.actualizar([persona(0.5, 0.5, 0.45, 0.8)], 0);
    assert.equal(s2.estado, 'confirmando');
    assert.equal(s2.confirmacionNecesaria, 3);
    s2.actualizar([persona(0.5, 0.5, 0.45, 0.8)], 125);
    assert.equal(s2.estado, 'confirmando');
    s2.actualizar([persona(0.5, 0.5, 0.45, 0.8)], 250);
    assert.equal(s2.estado, 'siguiendo', 'con 3 de 80 %');
    assert.equal(s2.confirmadas, 1);
});

test('aceleración gradual: el comando no cambia más rápido que lo permitido', () => {
    const reg = simular(3000, () => [persona(0.95, 0.15, 0.15)]);
    const dt = 1 / 15;
    for (let i = 1; i < reg.length; i++) {
        for (const eje of ['yaw', 'ud', 'fb']) {
            const salto = Math.abs(reg[i].comando[eje] - reg[i - 1].comando[eje]);
            assert.ok(salto <= A.aceleracionMax * dt + 1e-6, `${eje} saltó ${salto.toFixed(3)} en un paso`);
        }
    }
    assert.ok(ultimo(reg).comando.yaw > 0.25, 'pero llega al valor deseado');
});

test('limitarCambio: al cambiar de sentido primero frena hasta 0', () => {
    let v = 0.3;
    const dt = 1 / 15;
    const valores = [];
    for (let i = 0; i < 30; i++) { v = C.limitarCambio(v, -0.3, dt, A); valores.push(v); }
    const cruce = valores.findIndex(x => x <= 0);
    assert.equal(valores[cruce], 0, 'pasa por 0 exacto');
    assert.ok(valores.every((x, i) => i === 0 || Math.abs(x - valores[i - 1]) <= A.desaceleracionMax * dt + 1e-9));
});

test('factorVencimiento: 1 si la detección es reciente, decae a 0 y queda en 0', () => {
    assert.equal(C.factorVencimiento(0, A), 1);
    assert.equal(C.factorVencimiento(A.vencimientoComandoMs, A), 1);
    const medio = C.factorVencimiento(A.vencimientoComandoMs + A.decaimientoMs / 2, A);
    assert.ok(Math.abs(medio - 0.5) < 1e-9);
    assert.equal(C.factorVencimiento(A.vencimientoComandoMs + A.decaimientoMs + 1, A), 0);
    assert.equal(C.factorVencimiento(60000, A), 0);
});

test('detección atrasada (inferencia trabada): el comando decae aunque el objetivo siga a la derecha', () => {
    // Detecciones solo hasta 1 s; después el modelo "se traba" (no llegan cuadros nuevos)
    const seg = new Seguimiento.Seguidor(A);
    for (let t = 0; t <= 1000; t += 125) seg.procesarDeteccion([persona(0.9, 0.5, 0.45)], t);
    let r;
    for (let t = 0; t <= 2500; t += 1000 / 15) r = seg.tickControl(t);
    assert.deepEqual(r.comando, { yaw: 0, ud: 0, fb: 0 });
});

test('condiciones para seguir en vuelo', () => {
    const ok = { enVuelo: true, alturaCm: 120, bateria: 80, telemetriaOk: true, backend: 'webgl', fps: 8 };
    assert.deepEqual(Seguimiento.condicionesControlReal(ok, A), { ok: true, motivos: [], lento: false });
    const casos = [
        [{ enVuelo: false }, 'no está en vuelo'],
        [{ alturaCm: 50 }, 'altura menor'],
        [{ alturaCm: 400 }, 'altura mayor'],
        [{ alturaCm: null }, 'no se conoce la altura'],
        [{ bateria: 20 }, 'batería menor'],
        [{ bateria: null }, 'batería menor'],
        [{ telemetriaOk: false }, 'datos del dron'],
        [{ backend: 'cpu' }, 'analizar la imagen rápido'],
        [{ fps: 2 }, 'muy lento'],
        [{ calentando: true }, 'preparando el análisis'],
    ];
    for (const [cambio, texto] of casos) {
        const r = Seguimiento.condicionesControlReal({ ...ok, ...cambio }, A);
        assert.equal(r.ok, false, JSON.stringify(cambio));
        assert.ok(r.motivos.some(m => m.includes(texto)), `${JSON.stringify(cambio)} → ${r.motivos}`);
        // "lento" solo cuando falta velocidad de análisis (la cabina muestra "Analizando…")
        const deVelocidad = 'backend' in cambio || 'fps' in cambio || 'calentando' in cambio;
        assert.equal(r.lento, deVelocidad, JSON.stringify(cambio));
    }
});

// Generador pseudoaleatorio con semilla (las pruebas tienen que dar siempre lo mismo)
function azar(semilla) {
    let s = semilla >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

test('recuadro con ruido: no pierde el objetivo y el comando no oscila de signo', () => {
    const r = azar(42);
    const ruido = (a) => (r() - 0.5) * 2 * a;
    const reg = simular(6000, () => [persona(0.75 + ruido(0.02), 0.5 + ruido(0.02), 0.45 + ruido(0.03))]);
    const despues = reg.filter(x => x.t > 1500);
    assert.ok(despues.every(x => x.estado === 'siguiendo'));
    assert.ok(despues.every(x => x.comando.yaw > 0), 'el yaw siempre hacia la derecha');
    assert.ok(despues.every(x => x.comando.ud === 0), 'el ruido vertical queda dentro de la zona muerta');
});

test('una falla de cada 3 detecciones: sigue sin pasar a perdido', () => {
    const reg = simular(8000, t => (t > 1500 && Math.round(t / 125) % 3 === 2 ? [] : [persona(0.7, 0.5, 0.45)]));
    assert.ok(reg.filter(x => x.t > 1500).every(x => x.estado !== 'perdido'));
    assert.ok(ultimo(reg).comando.yaw > 0);
});

test('al empezar elige a la persona grande (cercana), no a una lejana diminuta aunque esté centrada', () => {
    const reg = simular(2000, () => [persona(0.5, 0.5, 0.04), persona(0.25, 0.55, 0.5)]);
    assert.equal(ultimo(reg).estado, 'siguiendo');
    assert.ok(ultimo(reg).objetivo.h > 0.4, 'fijó a la persona grande');
});

test('no fija personas más chicas que el mínimo', () => {
    const reg = simular(2000, () => [persona(0.5, 0.5, A.alturaMinimaFijar * 0.8)]);
    assert.ok(reg.every(r => r.estado === 'buscando'));
});

test('entre dos personas del mismo tamaño elige la más centrada', () => {
    const reg = simular(2000, () => [persona(0.15, 0.5, 0.4), persona(0.55, 0.5, 0.4)]);
    assert.ok(Math.abs(ultimo(reg).objetivo.cx - 0.55) < 0.05);
});

test('validarAjustes: acepta valores en rango y rechaza los de afuera con un mensaje claro', () => {
    const ok = Seguimiento.validarAjustes({ gananciaYaw: '0.8', alturaObjetivo: 0.5, toleranciaPerdidaMs: 2000 });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.ajustes, { gananciaYaw: 0.8, alturaObjetivo: 0.5, toleranciaPerdidaMs: 2000 });

    const mal = Seguimiento.validarAjustes({ velMaxYaw: 0.9, umbralConfianza: 'abc', claveInventada: 5 });
    assert.equal(mal.ok, false);
    assert.ok(mal.errores.some(e => e.includes('Velocidad máxima de giro') && e.includes('entre 5 % y 50 %')), mal.errores.join(' | '));
    assert.ok(mal.errores.some(e => e.includes('Confianza mínima') && e.includes('no es un número')));
    assert.ok(!('claveInventada' in mal.ajustes));
});

test('validarAjustes: controles cruzados (altura mín < máx; fallas ≤ ventana)', () => {
    assert.ok(Seguimiento.validarAjustes({ alturaMinCm: 200, alturaMaxCm: 150 }).errores.some(e => e.includes('altura mínima')));
    assert.ok(Seguimiento.validarAjustes({ perdidaVentana: 3, perdidaMinimo: 5 }).errores.some(e => e.includes('fallas')));
    assert.equal(Seguimiento.validarAjustes({ perdidaVentana: 5, perdidaMinimo: 3 }).ok, true);
});

test('los valores por defecto están dentro de sus propios rangos', () => {
    const editables = Object.fromEntries(Object.keys(Seguimiento.RANGOS).map(k => [k, A[k]]));
    const r = Seguimiento.validarAjustes(editables);
    assert.equal(r.ok, true, r.errores.join(' | '));
    assert.equal(A.confirmacionUmbral, 0.75, 'criterio tipo RAC: 75 %');
    assert.equal(A.confirmacionVentana, 3, 'entre 75 % y 85 %: 3 detecciones seguidas (10/12)');
    assert.equal(A.confirmacionAlta, 0.85, 'con 85 % o más alcanza 1 (10/12)');
    assert.equal(A.confirmacionAltaVentana, 1);
    assert.equal(A.retomarVentana, 2, 'retomar: 2 detecciones');
    assert.equal(A.toleranciaPerdidaMs, 2000, 'perdido: ~2 s sin verlo');
    assert.equal(A.perdidaVentana, 5);
    assert.equal(A.perdidaMinimo, 3);
});

test('registro por cuadro: CSV con detección, comando y telemetría', () => {
    const seg = new Seguimiento({ videoEl: { width: 960, height: 720 }, obtenerContexto: () => ({ enVuelo: true, alturaCm: 120, bateria: 77 }) });
    seg.seguidor = new Seguimiento.Seguidor(A);
    seg._tActivacion = 0;
    for (let i = 0; i < 10; i++) {
        const t = i * 125;
        const cands = Seguimiento.combinarPersonas([persona(0.8, 0.5, 0.45, 0.8)], [], A);
        seg._ultimosCandidatos = cands;
        seg.seguidor.procesarDeteccion(cands, t);
        seg.seguidor.tickControl(t);
        seg._registrar(t, { ms: 20 });
    }
    const filas = seg.registroCSV().split('\n');
    assert.equal(filas.length, 12);
    assert.ok(filas[0].startsWith('# camara'), 'primera línea: con qué imagen se trabajó');
    assert.ok(filas[1].startsWith('t_ms;estado;cuentan;inferencia_ms'));
    assert.ok(filas[1].endsWith(';brillo'));
    assert.equal(filas[2].split(';')[1], 'confirmando');
    const ultima = filas[11].split(';');
    assert.equal(ultima[1], 'siguiendo');
    assert.equal(ultima[2], '1');
    assert.equal(ultima[5], 'cuerpo');  // tipo de recuadro
    assert.equal(ultima[13], '0');      // control real: no
    assert.equal(ultima[14], '1');      // en vuelo
    assert.equal(ultima[15], '120');    // altura
    assert.equal(ultima[16], '77');     // batería
});

// ---------------------------------------------------------------
// Marco de la imagen analizada (el modelo reescala todo a 300×300)
// ---------------------------------------------------------------

test('marco: imagen vertical del celular → cuadrado con bordes a los costados, sin deformar', () => {
    const m = Seguimiento.marcoAnalisis(720, 1280, 480);
    assert.equal(m.cw, 480);
    assert.equal(m.ch, 480);
    assert.equal(m.dh, 480);
    assert.equal(m.dw, 270);             // 480 × 720/1280
    assert.equal(m.dx, 105);
    assert.equal(m.dy, 0);
    assert.equal(m.bordes, true);
    assert.ok(Math.abs(m.dw / m.dh - 720 / 1280) < 0.01, 'misma proporción que la cámara');
});

test('marco: el video del Tello (4:3) se usa tal cual, como antes', () => {
    const m = Seguimiento.marcoAnalisis(960, 720, 480);
    assert.deepEqual(m, { cw: 480, ch: 360, dx: 0, dy: 0, dw: 480, dh: 360, bordes: false });
});

test('marco: más ancha que 4:3 (16:9) → bordes arriba y abajo hasta 4:3', () => {
    const m = Seguimiento.marcoAnalisis(1280, 720, 480);
    assert.equal(m.cw, 480);
    assert.equal(m.ch, 360);
    assert.equal(m.dh, 270);
    assert.equal(m.dy, 45);
    assert.equal(m.bordes, true);
});

test('marco: una imagen chica no se agranda', () => {
    const m = Seguimiento.marcoAnalisis(64, 48, 480);
    assert.equal(m.cw, 64);
    assert.equal(m.ch, 48);
});

test('recuadros: del lienzo con bordes a la imagen original, recortados a [0, 1]', () => {
    const m = Seguimiento.marcoAnalisis(720, 1280, 480); // contenido: x de 105 a 375
    // Persona que ocupa toda la parte con imagen
    const r = Seguimiento.recuadroEnFuente([105, 0, 270, 480], m);
    assert.ok(Math.abs(r.x) < 1e-9 && Math.abs(r.w - 1) < 1e-9 && Math.abs(r.h - 1) < 1e-9);
    // Mitad derecha del contenido, mitad de abajo
    const r2 = Seguimiento.recuadroEnFuente([240, 240, 135, 240], m);
    assert.ok(Math.abs(r2.x - 0.5) < 1e-9 && Math.abs(r2.y - 0.5) < 1e-9 && Math.abs(r2.w - 0.5) < 1e-9);
    // Un recuadro que se mete en el borde negro queda recortado a la imagen
    const r3 = Seguimiento.recuadroEnFuente([60, 100, 100, 100], m);
    assert.equal(r3.x, 0);
    assert.ok(Math.abs(r3.w - 55 / 270) < 1e-9);
});

test('reglas editables, con los valores acordados (75 % / 3 seguidas, 85 % / 1, retomar con 2, 3 de 5)', () => {
    const mis = Object.entries(Seguimiento.RANGOS).filter(([, r]) => r.grupo === 'Reglas (como RAC)').map(([k]) => k).sort();
    assert.deepEqual(mis, ['confirmacionAlta', 'confirmacionAltaVentana', 'confirmacionUmbral', 'confirmacionVentana',
        'manoRetomarHuella', 'manoSeguirHuella', 'manoUmbral', 'manoVentana', 'manoVolverAManoMs', 'perdidaMinimo', 'perdidaVentana', 'retomarVentana']);
    assert.ok(Seguimiento.validarAjustes({ confirmacionUmbral: 0.8, confirmacionAlta: 0.78 }).ok === false, '85 % no puede ser menos que 75 %');
    assert.equal(A.maxComparar, 3);
    assert.equal(A.reverificarMs, 1000);
});

test('estado corto para la etiqueta sobre la imagen', () => {
    assert.equal(Seguimiento.estadoCorto({ estado: 'siguiendo' }).texto, 'Siguiendo: Persona');
    assert.equal(Seguimiento.estadoCorto({ estado: 'buscando' }).texto, 'Buscando objetivo');
    assert.equal(Seguimiento.estadoCorto({ estado: 'confirmando', confirmaciones: 3, confirmacionVentana: 8 }).texto, 'Confirmando 3/8');
    assert.equal(Seguimiento.estadoCorto({ estado: 'perdido' }).color, 'error');
    assert.equal(Seguimiento.estadoCorto({ estado: 'siguiendo', imagenNegra: true }).texto, 'Sin imagen de la cámara');
});
