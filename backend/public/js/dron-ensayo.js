/**
 * Prueba del seguimiento sin dron (pantalla "Seguimiento con la cámara", #/seguimiento)
 * Grupo 5: Control de Sistemas y Dron — EEST N° 1 de Vicente López "Eduardo Ader"
 *
 * La pantalla usa la MISMA tubería que la cabina (DronSeguimiento: detección, Selector, Controlador) y este
 * módulo agrega, sin DOM ni timers (se prueba en Node):
 *  - simularCabina: lo que haría la cabina con el dron en el aire, con las mismas funciones que usa ella
 *    (decidirSeguimiento y comandoControlReal con LIMITES_CONTROL_REAL). NUNCA manda nada: solo calcula.
 *  - describirEnsayo: ese comando en palabras ("Giraría a la izquierda", "Quieto: está cerca"...) y en barras.
 *  - Estadisticas y textoInforme: lo que se anota de la prueba (detecciones por segundo, tiempos, cuánto
 *    tarda en confirmar, cuántas veces se pierde) para "Copiar informe".
 */

// eslint-disable-next-line no-unused-vars
const DronEnsayo = (() => {
    'use strict';

    /* global DronSeguimiento */
    const S = (typeof DronSeguimiento !== 'undefined') ? DronSeguimiento : require('./dron-seguimiento.js');
    const LIM = S.LIMITES_CONTROL_REAL;
    const CEROS = Object.freeze({ lr: 0, fb: 0, ud: 0, yaw: 0 });

    /**
     * Lo que haría la cabina en este paso de control si el dron estuviera en el aire, con altura y batería
     * buenas y la conexión bien (las condiciones que dependen del celular, como la velocidad del análisis,
     * vienen en info.condiciones). Es la misma cadena que _onSeguimientoComando de dron.js.
     * @param {{yaw:number, ud:number, fb:number}} cmd comando del Seguidor
     * @param {Object} info DronSeguimiento.info()
     * @param {boolean} mandando si en el paso anterior "lo estaba moviendo"
     * @returns {{accion:string, motivo:string, lento:boolean, ejes:{lr:number, fb:number, ud:number, yaw:number}, mandando:boolean}}
     */
    function simularCabina(cmd, info, mandando) {
        const d = S.decidirSeguimiento({ enVuelo: true, conexionOk: true, maniobra: false, condiciones: info.condiciones, mandando });
        const ejes = d.accion === 'mandar' ? S.comandoControlReal(cmd, info.estado, LIM, info.velocidad ?? 1) : { ...CEROS };
        return { accion: d.accion, motivo: d.motivo, lento: d.lento, ejes, mandando: d.accion === 'mandar' };
    }

    /** Por qué no avanza (o '' si avanzaría o no se sabe): está cerca, no se ve entero. */
    function motivoSinAvance(ob, a) {
        if (!ob || !a) return '';
        const y = ob.cy - ob.h / 2;
        if (y <= a.margenBorde || y + ob.h >= 1 - a.margenBorde) return 'no se ve entero';
        if (S.Controlador.demasiadoCerca(ob, a)) return 'está muy cerca';
        const ideal = S.Controlador.alturaIdeal(ob, a);
        if (ob.h >= ideal - a.zonaMuertaTamano * (ideal / a.alturaObjetivo)) return 'está cerca';
        return '';
    }

    /** Barra de un eje: valor de -1 a 1 respecto de su límite, con su flecha y el número del rc. */
    function barra(valor, max, negativo, positivo) {
        const v = Number.isFinite(valor) ? valor : 0;
        const rel = max > 0 ? Math.max(-1, Math.min(1, v / max)) : 0;
        const rc = Math.round(v * 100) + 0;
        return { rel, rc, texto: rc === 0 ? 'quieto' : (rc < 0 ? negativo : positivo) };
    }

    const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);

    /**
     * El comando simulado en palabras y en barras.
     * @param {Object} sim resultado de simularCabina
     * @param {Object} info DronSeguimiento.info()
     * @param {Object} a ajustes del seguimiento
     * @returns {{titulo:string, detalle:string, mueve:boolean, barras:{giro:Object, altura:Object, avance:Object}}}
     */
    function describirEnsayo(sim, info, a) {
        const e = sim?.ejes || CEROS;
        const barras = {
            giro: barra(e.yaw, LIM.yaw, 'izquierda', 'derecha'),
            altura: barra(e.ud, LIM.ud, 'baja', 'sube'),
            avance: barra(e.fb, LIM.fb, 'atrás', 'adelante'),
        };
        const quieto = (titulo, detalle = '') => ({ titulo: `Quieto: ${titulo}`, detalle, mueve: false, barras });
        const estado = info?.estado || 'apagado';
        if (estado === 'apagado') return { titulo: '', detalle: '', mueve: false, barras };
        if (info.visual && estado !== 'siguiendo') {
            // "Mostrar un objeto": el cuadro guía, aprendiendo o perdido (antes que "analizando": con el cuadro
            // guía NanoTrack todavía no corre y la velocidad no se mide)
            const g = info.guia;
            const cuenta = g?.estado === 'contando' ? ` (aprende en ${g.restante})` : '';
            if (estado === 'buscando') return quieto(`mostrá el objeto en el cuadro${cuenta}`, 'Dejalo quieto adentro del cuadro: cuenta 3, 2, 1 y lo aprende.');
            if (estado === 'confirmando') return quieto('aprendiendo el objeto', 'Mantenelo un momento donde está.');
            if (estado === 'perdiendo') return quieto('no lo vio bien recién', 'Frena sin soltarlo: si no lo vuelve a ver en unos 2 s, lo da por perdido.');
            if (estado === 'perdido') return quieto(`objeto perdido${cuenta}`, 'Volvé a mostrarlo en el cuadro. Si lo vuelve a ver, lo retoma solo.');
        }
        if (sim.accion !== 'mandar') {
            if (sim.lento) return quieto('analizando', `${mayuscula(sim.motivo)}. En el aire, el dron frenaría y esperaría.`);
            return quieto(sim.motivo || 'no se cumplen las condiciones');
        }
        switch (estado) {
            case 'buscando':
                if (info.objeto && info.noEncuentra) return quieto(`no encuentro «${info.objeto}»`, 'Probá con más fotos o más luz.');
                if (info.mano) return quieto('buscando un objeto en la mano', 'Mostrá el objeto a la altura de las manos.');
                return quieto('buscando a quién seguir');
            case 'confirmando':
                if (info.retomando) return quieto(`retomando (${info.confirmaciones}/${info.confirmacionVentana})`, 'Lo volvió a ver: lo retoma solo.');
                return quieto(`confirmando (${info.confirmaciones}/${info.confirmacionVentana})`, 'Mantenelo en cuadro un momento.');
            case 'perdido':
                return quieto('objetivo perdido', 'Si vuelve a aparecer, lo retoma solo.');
            case 'perdiendo':
                return quieto('no lo vio recién', 'Frena sin soltarlo: si no lo vuelve a ver en unos 2 s, lo da por perdido.');
            default: break;
        }
        // Siguiendo: qué haría cada eje (después de los límites del control real)
        const partes = [];
        if (barras.giro.rc < 0) partes.push('giraría a la izquierda');
        if (barras.giro.rc > 0) partes.push('giraría a la derecha');
        if (barras.altura.rc > 0) partes.push('subiría');
        if (barras.altura.rc < 0) partes.push('bajaría');
        if (barras.avance.rc > 0) partes.push('avanzaría (está lejos)');
        const sinAvance = barras.avance.rc > 0 ? '' : motivoSinAvance(info.objetivo, a);
        if (!partes.length) {
            return { titulo: `Quieto: ${sinAvance || 'está centrado'}`, detalle: 'No retrocede nunca.', mueve: false, barras };
        }
        const titulo = mayuscula(partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0]);
        const detalle = sinAvance ? `No avanza: ${sinAvance}.` : '';
        return { titulo, detalle, mueve: true, barras };
    }

    // ================================================================
    // Estadísticas de la prueba (para "Copiar informe")
    // ================================================================
    class Estadisticas {
        /** @param {number} t momento en que empezó (ms) */
        constructor(t = 0) {
            this.t0 = t;
            this.tUltimo = t;
            this.estado = 'buscando';
            this.tiempoEn = {};            // estado → ms
            this.tiempoLento = 0;          // ms quieto por análisis lento
            this.tiempoMoviendo = 0;       // ms en que el dron se movería
            this.confirmaciones = 0;       // veces que confirmó (pasó a "siguiendo" sin venir de perderlo)
            this.retomas = 0;              // veces que lo retomó solo después de perderlo
            this.perdidas = 0;             // veces que pasó a "perdido"
            this.msHastaConfirmar = null;  // desde que empezó hasta la primera confirmación
            this.msConfirmar = [];         // cuánto tardó cada confirmación (desde que empezó a buscar)
            this.msRetomar = [];           // cuánto tardó cada vez en retomarlo (desde que lo perdió)
            this.vistosMano = new Map();   // "Objeto en la mano": clase → {veces, confMax, motivos: Map(motivo → veces)}
            this.visual = false;           // "Mostrar un objeto" (NanoTrack)
            this.reaprendidas = 0;         // veces que lo volvió a aprender en el cuadro guía (después de perderlo)
            this.puntajes = { n: 0, suma: 0 };  // puntaje de NanoTrack con el objeto aprendido (uno por cuadro)
            this.parecidos = { n: 0, suma: 0, min: null }; // huella del objeto mientras lo sigue (una por comparación)
            this._nHuellas = 0;
            this.fraccionGuia = null;      // tamaño del cuadro guía (fracción del lado más corto)
            this._tBusqueda = t;           // desde cuándo busca (al empezar o al perderlo)
            this._retomando = false;       // el paso anterior estaba retomando
            this._nAnalisis = null;
            this.fps = { n: 0, suma: 0, min: null, max: null };
            this.tiempos = {};             // último tiempo de cada parte (ms)
            this._tUltimaMuestraFps = null;
        }

        /** Un paso de control (15 Hz). @param {Object} info @param {Object} sim @param {number} t */
        agregar(info, sim, t) {
            const dt = Math.max(0, t - this.tUltimo);
            this.tUltimo = t;
            this.tiempoEn[this.estado] = (this.tiempoEn[this.estado] || 0) + dt;
            // "Mostrar un objeto": con el cuadro guía o aprendiendo no corre NanoTrack; eso no es "análisis lento"
            const cuentaLento = !info.visual || info.estado === 'siguiendo' || info.estado === 'perdiendo';
            if (sim?.lento && cuentaLento) this.tiempoLento += dt;
            if (sim?.accion === 'mandar' && (sim.ejes.yaw || sim.ejes.ud || sim.ejes.fb)) this.tiempoMoviendo += dt;
            const nuevo = info.estado;
            if (nuevo !== this.estado) {
                // Con una detección de 85 % pasa a "siguiendo" sin "confirmando": cuenta cualquier entrada que no venga de "perdiendo"
                if (nuevo === 'siguiendo' && this.estado !== 'perdiendo') {
                    const ms = t - this._tBusqueda;
                    if (this._retomando || this.estado === 'perdido') {
                        this.retomas++;
                        this.msRetomar.push(ms);
                    } else {
                        this.confirmaciones++;
                        this.msConfirmar.push(ms);
                        if (this.msHastaConfirmar === null) this.msHastaConfirmar = t - this.t0;
                    }
                }
                if (nuevo === 'perdido') { this.perdidas++; this._tBusqueda = t; }
                this.estado = nuevo;
            }
            this._retomando = !!info.retomando || nuevo === 'perdido';
            // "Mostrar un objeto": puntaje promedio (un valor por cuadro analizado) y lo que volvió a aprender
            if (info.visual) {
                this.visual = true;
                this.reaprendidas = Math.max(this.reaprendidas, info.reaprendidas || 0);
                this.fraccionGuia = info.fraccionGuia ?? this.fraccionGuia;
                if (info.nAnalisis !== this._nAnalisisVisual && Number.isFinite(info.puntaje) && nuevo !== 'buscando') {
                    this._nAnalisisVisual = info.nAnalisis;
                    this.puntajes.n++;
                    this.puntajes.suma += info.puntaje;
                }
                if ((info.nHuellas || 0) !== this._nHuellas) {
                    this._nHuellas = info.nHuellas || 0;
                    if (nuevo === 'siguiendo' && Number.isFinite(info.parecido)) {
                        this.parecidos.n++;
                        this.parecidos.suma += info.parecido;
                        this.parecidos.min = this.parecidos.min === null ? info.parecido : Math.min(this.parecidos.min, info.parecido);
                    }
                }
            }
            // Objeto en la mano: lo que vio COCO, una vez por análisis
            if (info.manoVistos && info.nAnalisis !== this._nAnalisis) {
                this._nAnalisis = info.nAnalisis;
                for (const v of info.manoVistos) {
                    const e = this.vistosMano.get(v.clase) || { veces: 0, confMax: 0, motivos: new Map() };
                    e.veces++;
                    e.confMax = Math.max(e.confMax, v.conf || 0);
                    e.motivos.set(v.motivo, (e.motivos.get(v.motivo) || 0) + 1);
                    this.vistosMano.set(v.clase, e);
                }
            }
            // Velocidad: una muestra por segundo, sin contar el calentamiento
            if (!info.calentando && info.fps > 0 && (this._tUltimaMuestraFps === null || t - this._tUltimaMuestraFps >= 1000)) {
                this._tUltimaMuestraFps = t;
                const f = this.fps;
                f.n++;
                f.suma += info.fps;
                f.min = f.min === null ? info.fps : Math.min(f.min, info.fps);
                f.max = f.max === null ? info.fps : Math.max(f.max, info.fps);
            }
            for (const [k, v] of Object.entries(info.tiempos || {})) if (v !== null && v !== undefined) this.tiempos[k] = v;
        }

        /** @returns {Object} resumen con segundos y porcentajes */
        resumen() {
            const seg = ms => Math.round(ms / 100) / 10;
            const total = Math.max(1, this.tUltimo - this.t0);
            const pct = ms => Math.round((ms || 0) * 100 / total);
            const f = this.fps;
            return {
                duracionS: Math.round((this.tUltimo - this.t0) / 100) / 10,
                fpsPromedio: f.n ? Math.round(f.suma / f.n * 10) / 10 : null,
                fpsMin: f.min,
                fpsMax: f.max,
                muestrasFps: f.n,
                confirmaciones: this.confirmaciones,
                segHastaConfirmar: this.msHastaConfirmar === null ? null : Math.round(this.msHastaConfirmar / 100) / 10,
                segConfirmar: this.msConfirmar.map(seg),
                retomas: this.retomas,
                segRetomar: this.msRetomar.map(seg),
                perdidas: this.perdidas,
                // Lo que más vio COCO como candidato a objeto en la mano (hasta 6 clases)
                vistosMano: [...this.vistosMano.entries()].sort((x, y) => y[1].veces - x[1].veces).slice(0, 6)
                    .map(([clase, e]) => ({ clase, veces: e.veces, confMax: Math.round(e.confMax * 100) / 100,
                        motivos: [...e.motivos.entries()].sort((x, y) => y[1] - x[1]).map(([motivo, veces]) => ({ motivo, veces })) })),
                visual: this.visual,
                reaprendidas: this.reaprendidas,
                puntajePromedio: this.puntajes.n ? Math.round(this.puntajes.suma / this.puntajes.n * 100) / 100 : null,
                parecidoPromedio: this.parecidos.n ? Math.round(this.parecidos.suma / this.parecidos.n * 100) / 100 : null,
                parecidoMin: this.parecidos.min === null ? null : Math.round(this.parecidos.min * 100) / 100,
                fraccionGuia: this.fraccionGuia,
                pctSiguiendo: pct((this.tiempoEn.siguiendo || 0) + (this.tiempoEn.perdiendo || 0)),
                pctBuscando: pct((this.tiempoEn.buscando || 0) + (this.tiempoEn.confirmando || 0)),
                pctPerdido: pct(this.tiempoEn.perdido),
                pctLento: pct(this.tiempoLento),
                pctMoviendo: pct(this.tiempoMoviendo),
                tiempos: { ...this.tiempos },
            };
        }
    }

    /** Modelo del celular a partir del "user agent" (Android: "...; SM-A065M Build/..."). '' si no se sabe. */
    function modeloDesdeUA(ua) {
        const m = /Android\s[\d.]+;\s*(?:[a-z]{2}[-_][a-z]{2};\s*)?([^;)]+?)(?:\sBuild\/[^;)]*)?[;)]/i.exec(String(ua || ''));
        const modelo = m ? m[1].trim() : '';
        return modelo && modelo !== 'K' && !/^wv$/i.test(modelo) ? modelo : '';
    }

    const num = v => (v === null || v === undefined ? '-' : String(v).replace('.', ','));
    const lista = l => l.slice(0, 8).map(num).join(' · ') + (l.length > 8 ? ' ...' : '');
    const ms = v => (v === null || v === undefined ? '-' : `${v} ms`);

    /**
     * Texto de "Copiar informe".
     * @param {Object} d {fecha, celular, android, camara, imagen, backend, gpu, conCaras, sigue, resumen, ajustes, liviano}
     */
    function textoInforme(d) {
        const r = d.resumen || {};
        const a = d.ajustes || {};
        const t = r.tiempos || {};
        if (r.visual || d.visual) return textoInformeVisual(d);
        const lineas = [
            'Prueba del seguimiento sin dron (cámara del celular)',
            `Fecha: ${d.fecha || '-'}`,
            `Celular: ${d.celular || 'sin dato'}${d.android ? ` · Android ${d.android}` : ''}`,
            `Cámara: ${d.camara || '-'} · imagen ${d.imagen?.fuente || '?'} · analizada ${d.imagen?.analizada || '?'}${d.imagen?.bordes ? ' con bordes' : ''}`,
            `Placa de video: ${d.backend === 'webgl' ? 'sí (WebGL)' : `no (${d.backend || '?'})`}${d.gpu ? ` · WebGL ${d.gpu.version} · float32 ${d.gpu.float32 ? 'sí' : 'no'}` : ''} · caras ${d.conCaras ? 'sí' : 'no'}`,
            `Sigue: ${d.sigue || '-'}`,
            '',
            `Duración: ${num(r.duracionS)} s`,
            `Detecciones por segundo: promedio ${num(r.fpsPromedio)} · mínimo ${num(r.fpsMin)} · máximo ${num(r.fpsMax)} (${r.muestrasFps || 0} muestras, sin el calentamiento)`,
            `Tiempos: COCO ${ms(t.coco)} · caras ${ms(t.caras)} · huella ${ms(t.huella)} · lienzo ${ms(t.lienzo)}`,
            `Confirmó: ${r.confirmaciones || 0} ${r.confirmaciones === 1 ? 'vez' : 'veces'}${r.segHastaConfirmar !== null && r.segHastaConfirmar !== undefined ? ` · la primera a los ${num(r.segHastaConfirmar)} s` : ' · nunca'}${r.segConfirmar?.length ? ` · tardó ${lista(r.segConfirmar)} s` : ''}`,
            `Se perdió: ${r.perdidas || 0} ${r.perdidas === 1 ? 'vez' : 'veces'} · la retomó sola: ${r.retomas || 0} ${r.retomas === 1 ? 'vez' : 'veces'}${r.segRetomar?.length ? ` (tardó ${lista(r.segRetomar)} s)` : ''}`,
            ...(r.vistosMano?.length ? ['Objeto en la mano, lo que vio COCO (veces · confianza máxima · qué hizo):',
                ...r.vistosMano.map(v => `- ${S.nombreEspanol(v.clase)}: ${v.veces} · ${Math.round(v.confMax * 100)} % · ${v.motivos.map(m => `${m.motivo} ${m.veces}`).join(', ')}`)]
                : (d.mano ? ['Objeto en la mano: COCO no vio ningún objeto (ni con poca confianza).'] : [])),
            `Tiempo: siguiendo ${r.pctSiguiendo ?? 0} % · buscando o confirmando ${r.pctBuscando ?? 0} % · perdido ${r.pctPerdido ?? 0} % · quieto por análisis lento ${r.pctLento ?? 0} % · se movería ${r.pctMoviendo ?? 0} %`,
            '',
            `Ajustes: imagen ${a.anchoAnalisis ?? '?'} px${d.liviano ? ` (liviana: ${a.anchoAnalisisLiviano} px)` : ''} · caras cada ${a.carasCada ?? '?'} (siguiendo, cada ${a.carasCadaSiguiendo ?? '?'})${d.gpu?.texturas16 ? ' · texturas de 16 bits' : ''} · calentamiento ${num((a.calentamientoMs ?? 0) / 1000)} s · ${a.fpsMin ?? '?'} a ${a.fpsMax ?? '?'} análisis por segundo`,
            `Mover: con ${num(a.fpsMinReal)} o más detecciones por segundo (más despacio hasta ${num(a.fpsPlenoReal)}) · límites giro ${Math.round(LIM.yaw * 100)}, altura ${Math.round(LIM.ud * 100)}, avance ${Math.round(LIM.fb * 100)}`,
            `Reglas: cuenta con ${Math.round((a.confirmacionUmbral ?? 0) * 100)} % · confirma con ${a.confirmacionAltaVentana ?? '?'} de ${Math.round((a.confirmacionAlta ?? 0) * 100)} % o ${a.confirmacionVentana ?? '?'} seguidas · retoma con ${a.retomarVentana ?? '?'} · perdido con ${a.perdidaMinimo ?? '?'} de ${a.perdidaVentana ?? '?'} y ${num((a.toleranciaPerdidaMs ?? 0) / 1000)} s sin verlo`,
            `Objeto en la mano: candidatos desde ${Math.round((a.manoUmbral ?? 0) * 100)} % · confirma con ${a.manoVentana ?? '?'} seguidas`,
            `Distancias (con la cámara del Tello): cara ${Math.round((a.alturaObjetivoCara ?? 0) * 100)} % del alto (~1,7 m) · cuerpo ${Math.round((a.alturaObjetivo ?? 0) * 100)} % (~2 m) · objeto a ${num(a.distanciaObjetoM)} m`,
            'La cámara del celular no es la del Tello: las distancias son aproximadas. Con esta pantalla nunca se manda nada al dron.',
        ];
        return lineas.join('\n');
    }

    /** Informe de "Mostrar un objeto" (NanoTrack): sin COCO ni caras. */
    function textoInformeVisual(d) {
        const r = d.resumen || {};
        const a = d.ajustes || {};
        const t = r.tiempos || {};
        const pc = v => (v === null || v === undefined ? '-' : `${Math.round(v * 100)} %`);
        return [
            'Prueba del seguimiento sin dron (cámara del celular)',
            `Fecha: ${d.fecha || '-'}`,
            `Celular: ${d.celular || 'sin dato'}${d.android ? ` · Android ${d.android}` : ''}`,
            `Cámara: ${d.camara || '-'} · imagen ${d.imagen?.fuente || '?'} · analizada ${d.imagen?.analizada || '?'}`,
            `Placa de video: ${d.backend === 'webgl' ? 'sí (WebGL)' : `no (${d.backend || '?'})`}${d.gpu ? ` · WebGL ${d.gpu.version} · float32 ${d.gpu.float32 ? 'sí' : 'no'}` : ''}`,
            'Modo: Mostrar un objeto (seguidor NanoTrack, sin COCO ni caras)',
            `Cuadro guía: ${pc(r.fraccionGuia ?? d.fraccionGuia)} del lado más corto de la imagen`,
            '',
            `Duración: ${num(r.duracionS)} s`,
            `Cuadros por segundo del seguidor: promedio ${num(r.fpsPromedio)} · mínimo ${num(r.fpsMin)} · máximo ${num(r.fpsMax)} (${r.muestrasFps || 0} muestras, sin el calentamiento)`,
            `Tiempos: NanoTrack ${ms(t.nanotrack)} · huella ${ms(t.huella)} · lienzo ${ms(t.lienzo)}`,
            `Puntaje promedio de NanoTrack: ${pc(r.puntajePromedio)} (lo ve con ${pc(d.ajustesVisual?.umbralPuntaje)} o más)`,
            `Parecido con la huella mientras lo sigue: promedio ${pc(r.parecidoPromedio)} · mínimo ${pc(r.parecidoMin)}`,
            `Aprendió y confirmó: ${r.confirmaciones || 0} ${r.confirmaciones === 1 ? 'vez' : 'veces'}${r.segConfirmar?.length ? ` · tardó ${lista(r.segConfirmar)} s (con la cuenta 3, 2, 1)` : ''}`,
            `Se perdió: ${r.perdidas || 0} ${r.perdidas === 1 ? 'vez' : 'veces'} · lo retomó solo: ${r.retomas || 0} ${r.retomas === 1 ? 'vez' : 'veces'}${r.segRetomar?.length ? ` (tardó ${lista(r.segRetomar)} s)` : ''} · lo volvió a aprender en el cuadro: ${r.reaprendidas || 0} ${r.reaprendidas === 1 ? 'vez' : 'veces'}`,
            `Tiempo: siguiendo ${r.pctSiguiendo ?? 0} % · cuadro guía o aprendiendo ${r.pctBuscando ?? 0} % · perdido ${r.pctPerdido ?? 0} % · quieto por análisis lento ${r.pctLento ?? 0} % · se movería ${r.pctMoviendo ?? 0} %`,
            '',
            `Mover: con ${num(a.fpsMinReal)} o más cuadros por segundo (más despacio hasta ${num(a.fpsPlenoReal)}) · límites giro ${Math.round(LIM.yaw * 100)}, altura ${Math.round(LIM.ud * 100)}, avance ${Math.round(LIM.fb * 100)} · nunca atrás ni de costado`,
            `Reglas: huella cada ${num((d.ajustesVisual?.huellaCadaMs ?? 0) / 1000)} s (sigue con ${pc(d.ajustesVisual?.huellaUmbral)} o más; para retomarlo solo, ${pc(d.ajustesVisual?.huellaRetomar)}) · perdido con ${num((d.ajustesVisual?.toleranciaPerdidaMs ?? 0) / 1000)} s sin verlo bien`,
            'Distancia: el tamaño que tenía al aprenderlo es "a 1,5 m"; si se ve más chico, avanza. La cámara del celular no es la del Tello: las distancias son aproximadas. Con esta pantalla nunca se manda nada al dron.',
        ].join('\n');
    }

    return { simularCabina, describirEnsayo, motivoSinAvance, Estadisticas, modeloDesdeUA, textoInforme };
})();

// En Node (pruebas automáticas) se exporta como módulo; en el navegador queda como global
if (typeof module !== 'undefined' && module.exports) module.exports = DronEnsayo;
