/**
 * Seguidor visual NanoTrack ("Seguir objeto" → "Mostrar un objeto") — Grupo 5: Control de Sistemas y Dron
 * EEST N° 1 de Vicente López "Eduardo Ader"
 *
 * NanoTrack V2 (HonglinChu/SiamTrackers, Apache 2.0): aprende CUALQUIER objeto a partir de un cuadro de la imagen
 * (la "plantilla") y lo busca en cada cuadro siguiente, cerca de donde estaba. No necesita saber qué es.
 * Los modelos ONNX originales se pasaron a libs/nanotrack/ con scripts/convertir_nanotrack.py (pesos en float16)
 * y corren acá con el mismo TensorFlow.js (WebGL) que el resto de la app, sin COCO ni caras.
 *
 * El recorte y el cálculo de la caja siguen al seguidor de Python del autor (nanotrack/tracker/nano_tracker.py),
 * que es la referencia de las pruebas. Diferencias con el de OpenCV (tracker_nano.cpp), anotadas a propósito:
 * OpenCV usa otros números (penalidad 0,055, ventana 0,455, aprendizaje 0,37) y en la penalidad de escala divide
 * por el tamaño de la posición en vez del tamaño del objetivo; acá se usan los del autor para la V2.
 *
 * Partes puras (se prueban en Node): posprocesar, ventanaHanning, puntosRejilla, cajaRecorte, CuentaGuia,
 * SelectorVisual. Partes del navegador: el ejecutor de la red (Red), cargar y SeguidorNano.
 */

// eslint-disable-next-line no-unused-vars
const DronNanoTrack = (() => {
    'use strict';

    /* global tf */

    // ================================================================
    // Números del seguidor (configv2.yaml del autor)
    // ================================================================
    const CONFIG = Object.freeze({
        exemplar: 127,           // lado de la plantilla
        instancia: 255,          // lado de la zona de búsqueda
        contexto: 0.5,           // cuánto alrededor del objeto entra en la plantilla
        paso: 16,                // paso de la rejilla de la salida
        salida: 16,              // la salida es de 16 × 16
        influenciaVentana: 0.49, // cuánto pesa estar cerca de donde estaba
        penalizacionK: 0.15,     // castigo a los cambios de tamaño y de forma
        lr: 0.385,               // cuánto se acomoda el tamaño en cada cuadro
    });

    const limitar = (v, min, max) => Math.max(min, Math.min(max, v));

    /** Redondeo "al par" como round() de Python 3 (la referencia redondea así los tamaños de los recortes). */
    function redondearPar(x) {
        const r = Math.round(x);
        return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
    }

    /** Ventana de Hanning de n puntos (igual que numpy.hanning). */
    function ventanaHanning(n) {
        const w = new Float64Array(n);
        if (n === 1) { w[0] = 1; return w; }
        for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
        return w;
    }

    /** Ventana 2D (exterior de la de Hanning consigo misma), aplanada por filas. */
    function ventana2D(n) {
        const h = ventanaHanning(n);
        const w = new Float64Array(n * n);
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) w[i * n + j] = h[i] * h[j];
        return w;
    }

    /** Centro de cada celda de la salida respecto del centro de la zona de búsqueda (en píxeles de 255 × 255). */
    function puntosRejilla(paso, tam) {
        const ori = -Math.floor(tam / 2) * paso;
        const p = new Float64Array(tam * tam * 2);
        for (let i = 0; i < tam; i++) {
            for (let j = 0; j < tam; j++) {
                p[(i * tam + j) * 2] = ori + paso * j;     // x
                p[(i * tam + j) * 2 + 1] = ori + paso * i; // y
            }
        }
        return p;
    }

    /** Lado del recorte de la plantilla para un objeto de w × h (sin redondear). */
    function ladoContexto(w, h, contexto = CONFIG.contexto) {
        const s = contexto * (w + h);
        return Math.sqrt((w + s) * (h + s));
    }

    /**
     * Recorte cuadrado de lado `lado` (píxeles enteros) centrado en (cx, cy), llevado a tamModelo × tamModelo,
     * como el get_subwindow de la referencia: arranca en floor(c - (lado + 1) / 2 + 0,5) y se redimensiona con
     * interpolación lineal. Devuelve la caja para tf.image.cropAndResize ([y1, x1, y2, x2] normalizados a
     * ancho - 1 y alto - 1): el primer y el último punto de muestra son los mismos que usa cv2.resize.
     */
    function cajaRecorte(cx, cy, lado, tamModelo, ancho, alto) {
        const c = (lado + 1) / 2;
        const x0 = Math.floor(cx - c + 0.5);
        const y0 = Math.floor(cy - c + 0.5);
        const esc = lado / tamModelo;
        const primero = 0.5 * esc - 0.5;
        const ultimo = (tamModelo - 0.5) * esc - 0.5;
        const nx = Math.max(1, ancho - 1);
        const ny = Math.max(1, alto - 1);
        return [(y0 + primero) / ny, (x0 + primero) / nx, (y0 + ultimo) / ny, (x0 + ultimo) / nx];
    }

    const _cacheVentana = new Map();
    const _cachePuntos = new Map();

    /**
     * Posprocesamiento de una salida de la red (puro). Mismas cuentas que track() de la referencia.
     * @param {ArrayLike<number>} cls clasificación en NHWC [salida, salida, 2] (índice (i*salida + j)*2 + canal)
     * @param {ArrayLike<number>} loc distancias a los bordes en NHWC [salida, salida, 4]
     * @param {{cx:number, cy:number, w:number, h:number, ancho:number, alto:number}} e estado (píxeles de la imagen)
     * @param {Object} [cfg] CONFIG
     * @returns {{cx:number, cy:number, w:number, h:number, puntaje:number, mejor:number, caja:number[]}}
     *   caja = [x, y, ancho, alto] como la devuelve la referencia
     */
    function posprocesar(cls, loc, e, cfg = CONFIG) {
        const n = cfg.salida;
        const total = n * n;
        if (!_cacheVentana.has(n)) _cacheVentana.set(n, ventana2D(n));
        const clavePuntos = `${cfg.paso}x${n}`;
        if (!_cachePuntos.has(clavePuntos)) _cachePuntos.set(clavePuntos, puntosRejilla(cfg.paso, n));
        const ventana = _cacheVentana.get(n);
        const puntos = _cachePuntos.get(clavePuntos);

        const sz = ladoContexto(e.w, e.h, cfg.contexto);
        const escalaZ = cfg.exemplar / sz;
        const tamPad = (w, h) => { const p = (w + h) * 0.5; return Math.sqrt((w + p) * (h + p)); };
        const cambio = r => Math.max(r, 1 / r);
        const tamRef = tamPad(e.w * escalaZ, e.h * escalaZ);
        const proporcion = e.w / e.h;

        let mejor = 0;
        let mejorP = -Infinity;
        const puntaje = new Float64Array(total);
        const penal = new Float64Array(total);
        const caja = new Float64Array(total * 4);
        for (let k = 0; k < total; k++) {
            // Softmax de los 2 canales: probabilidad de "es el objeto"
            const a = cls[k * 2];
            const b = cls[k * 2 + 1];
            const s = 1 / (1 + Math.exp(a - b));
            const px = puntos[k * 2];
            const py = puntos[k * 2 + 1];
            const x1 = px - loc[k * 4];
            const y1 = py - loc[k * 4 + 1];
            const x2 = px + loc[k * 4 + 2];
            const y2 = py + loc[k * 4 + 3];
            const pw = x2 - x1;
            const ph = y2 - y1;
            caja[k * 4] = (x1 + x2) / 2;
            caja[k * 4 + 1] = (y1 + y2) / 2;
            caja[k * 4 + 2] = pw;
            caja[k * 4 + 3] = ph;
            const sc = cambio(tamPad(pw, ph) / tamRef);
            const rc = cambio(proporcion / (pw / ph));
            const pen = Math.exp(-(rc * sc - 1) * cfg.penalizacionK);
            const p = pen * s * (1 - cfg.influenciaVentana) + ventana[k] * cfg.influenciaVentana;
            puntaje[k] = s;
            penal[k] = pen;
            if (p > mejorP) { mejorP = p; mejor = k; }
        }
        const bx = caja[mejor * 4] / escalaZ;
        const by = caja[mejor * 4 + 1] / escalaZ;
        const bw = caja[mejor * 4 + 2] / escalaZ;
        const bh = caja[mejor * 4 + 3] / escalaZ;
        const lr = penal[mejor] * puntaje[mejor] * cfg.lr;
        let cx = bx + e.cx;
        let cy = by + e.cy;
        let w = e.w * (1 - lr) + bw * lr;
        let h = e.h * (1 - lr) + bh * lr;
        cx = limitar(cx, 0, e.ancho);
        cy = limitar(cy, 0, e.alto);
        w = limitar(w, 10, e.ancho);
        h = limitar(h, 10, e.alto);
        return { cx, cy, w, h, puntaje: puntaje[mejor], mejor, caja: [cx - w / 2, cy - h / 2, w, h] };
    }

    // ================================================================
    // Cuadro guía: "Poné el objeto adentro del cuadro" y cuenta 3, 2, 1 (puro)
    // ================================================================
    const GUIA = Object.freeze({
        fraccion: 0.25,      // lado del cuadro: 25 % del lado más corto de la imagen (un objeto en la mano a 1-2 m)
        fraccionMin: 0.12,
        fraccionMax: 0.6,
        pasoTamano: 1.25,    // cada toque en + o − lo agranda o lo achica un 25 %
        cuentaMs: 3000,      // 3, 2, 1
        umbralCambio: 16,    // diferencia media (0-255) con la imagen del principio de la cuenta: más = se movió
        umbralEntrada: 22,   // diferencia media con lo que había cuando apareció el cuadro: más = entró algo
        minTextura: 5,       // desvío del gris: menos = pared lisa o nada (no hay nada que aprender)
    });

    /** El cuadro guía en píxeles de una imagen de ancho × alto: cuadrado y centrado. */
    function cuadroGuia(ancho, alto, fraccion = GUIA.fraccion) {
        const lado = Math.max(8, Math.round(Math.min(ancho, alto) * limitar(fraccion, GUIA.fraccionMin, GUIA.fraccionMax)));
        return { x: Math.round((ancho - lado) / 2), y: Math.round((alto - lado) / 2), w: lado, h: lado };
    }

    /** El tamaño siguiente con + (sentido 1) o − (sentido -1), dentro de los límites. */
    function cambiarFraccion(fraccion, sentido) {
        const f = sentido > 0 ? fraccion * GUIA.pasoTamano : fraccion / GUIA.pasoTamano;
        return Math.round(limitar(f, GUIA.fraccionMin, GUIA.fraccionMax) * 1000) / 1000;
    }

    /** Gris (0-255) de una imagen RGBA chica (por ejemplo 16 × 16 del cuadro guía). */
    function grisDe(rgba) {
        const g = new Float32Array(rgba.length / 4);
        for (let i = 0; i < g.length; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
        return g;
    }

    function desvio(g) {
        let s = 0;
        for (const v of g) s += v;
        const m = s / g.length;
        let q = 0;
        for (const v of g) q += (v - m) * (v - m);
        return Math.sqrt(q / g.length);
    }

    function diferenciaMedia(a, b) {
        let s = 0;
        for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
        return s / a.length;
    }

    /**
     * Cuenta 3, 2, 1 mientras lo que hay adentro del cuadro guía está quieto. Si la imagen cambia mucho respecto
     * del principio de la cuenta, vuelve a empezar. Solo cuenta si algo ENTRÓ al cuadro (lo de adentro es distinto
     * de lo que había cuando apareció): así no aprende la pared o el fondo que estaba ahí. Con el cuadro liso
     * (nada que aprender), tampoco.
     */
    class CuentaGuia {
        constructor(opciones = {}) {
            this.o = { ...GUIA, ...opciones };
            this.reiniciar();
        }

        reiniciar() {
            this._base = null;  // lo que había adentro cuando apareció el cuadro
            this._ref = null;   // lo que había al empezar la cuenta
            this._t0 = 0;
            this._tEsperando = null;
            this.reinicios = 0;
        }

        /**
         * @param {ArrayLike<number>} gris el cuadro guía en gris (por ejemplo 16 × 16)
         * @param {number} t ms
         * @returns {{estado:'esperando'|'liso'|'contando'|'listo', restante:number, movido:boolean, esperandoMs:number}}
         *   esperando: todavía no entró nada (lo de adentro es lo que había); esperandoMs: hace cuánto
         */
        actualizar(gris, t) {
            const restante = Math.ceil(this.o.cuentaMs / 1000);
            if (!this._base) { this._base = Float32Array.from(gris); this._tEsperando = t; }
            if (diferenciaMedia(gris, this._base) <= this.o.umbralEntrada) {
                this._ref = null;
                if (this._tEsperando === null) this._tEsperando = t;
                return { estado: 'esperando', restante, movido: false, esperandoMs: t - this._tEsperando };
            }
            this._tEsperando = null;
            if (desvio(gris) < this.o.minTextura) {
                this._ref = null;
                return { estado: 'liso', restante, movido: false, esperandoMs: 0 };
            }
            let movido = false;
            if (!this._ref || diferenciaMedia(gris, this._ref) > this.o.umbralCambio) {
                movido = !!this._ref;
                if (movido) this.reinicios++;
                this._ref = Float32Array.from(gris);
                this._t0 = t;
            }
            const falta = this.o.cuentaMs - (t - this._t0);
            if (falta <= 0) return { estado: 'listo', restante: 0, movido: false, esperandoMs: 0 };
            return { estado: 'contando', restante: Math.ceil(falta / 1000), movido, esperandoMs: 0 };
        }
    }

    // ================================================================
    // Selector visual (puro): mismos estados que el Selector de personas
    // 'buscando' (cuadro guía) → 'confirmando' (lo aprendió: ~1 s mirando que lo siga bien) → 'siguiendo'
    // <-> 'perdiendo' (puntaje bajo o huella distinta: rc 0 0 0 0, sin soltarlo) → 'perdido' (~2 s así: vuelve el
    // cuadro guía; si NanoTrack lo vuelve a encontrar con buen puntaje y la huella coincide, lo retoma solo).
    // ================================================================
    const AJUSTES_VISUAL = Object.freeze({
        umbralPuntaje: 0.6,       // puntaje de NanoTrack para decir que lo ve
        huellaUmbral: 0.75,       // parecido mínimo con la huella del objeto aprendido (MobileNet): el fondo da ~0,6 y el mismo objeto ~0,95
        huellaCadaMs: 1000,       // siguiendo: la huella se compara cada ~1 s
        huellaRetomar: 0.9,       // perdido: para retomarlo solo pide más parecido (otro objeto parecido da 0,83-0,93;
                                  // si no lo retoma, el cuadro guía lo vuelve a aprender en ~3 s)
        huellaRetomarMs: 300,     // perdido con buen puntaje: se compara más seguido para retomarlo
        confirmarMs: 1000,        // al aprender: ~1 s viendo que lo sigue bien...
        confirmarCuadros: 5,      // ...y al menos 5 cuadros buenos (de ahí sale el tamaño de referencia)
        toleranciaPerdidaMs: 2000,// ~2 s sin verlo bien → "Objeto perdido"
        distanciaAprendidaM: 1.5, // al aprender, el objeto está a ~1,5 m (el cuadro guía está pensado para eso)
    });

    const mediana = l => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

    class SelectorVisual {
        constructor(a = {}) {
            this.a = { ...AJUSTES_VISUAL, ...a };
            this.estado = 'buscando';
            this.objetivo = null;        // {cx, cy, w, h, conf, tipo:'objeto', clase:'objeto', alturaIdeal} normalizado
            this.ultimaVista = null;
            this.confirmadas = 0;
            this.retomadas = 0;
            this.reaprendidas = 0;
            this.perdidas = 0;
            this.aprendidas = 0;
            this.toleranciaMinMs = 0;
            this.retomando = false;
            this.noEncuentra = false;
            this._alturas = [];
            this._tAprendido = 0;
            this._alturaIdeal = null;
        }

        get nombre() { return 'Objeto'; }
        get confirmaciones() { return this._alturas.length; }
        get confirmacionNecesaria() { return this.a.confirmarCuadros; }
        get conPlantilla() { return this.aprendidas > 0; }
        /** El cuadro guía se muestra buscando (todavía no aprendió) y con el objeto perdido. */
        get mostrarGuia() { return this.estado === 'buscando' || this.estado === 'perdido'; }

        /** Aprendió la plantilla (terminó la cuenta 3, 2, 1). @param {{cx,cy,w,h}} caja normalizada */
        aprendido(caja, t) {
            if (this.estado === 'perdido') this.reaprendidas++;
            this.aprendidas++;
            this.estado = 'confirmando';
            this.objetivo = { ...caja, conf: 1, tipo: 'objeto', clase: 'objeto' };
            this._alturas = [];
            this._alturaIdeal = null;
            this._tAprendido = t;
            this.ultimaVista = t;
        }

        /**
         * Resultado de NanoTrack en un cuadro.
         * @param {{cx:number, cy:number, w:number, h:number, puntaje:number, huellaMala?:boolean, huellaOk?:boolean}} r
         *   huellaMala: la última comparación de la huella no coincidió; huellaOk: coincidió una comparación hecha
         *   con buen puntaje (para retomarlo perdido hace falta que coincida, no alcanza con que no se haya mirado)
         */
        actualizar(r, t) {
            if (this.estado === 'buscando' || !r) return;
            const bueno = r.puntaje >= this.a.umbralPuntaje && !r.huellaMala;
            if (this.estado === 'perdido') {
                // Solo si ya tenía el tamaño de referencia (si se perdió aprendiendo, hay que volver a mostrarlo)
                if (bueno && r.huellaOk && this._alturaIdeal !== null) {
                    this.retomadas++;
                    this.estado = 'siguiendo';
                    this._mover(r, t);
                }
                return;
            }
            if (!bueno) {
                if (this.objetivo) this.objetivo.conf = r.puntaje;
                if (this.estado === 'siguiendo') this.estado = 'perdiendo';
                this.revisarTiempo(t);
                return;
            }
            this._mover(r, t);
            if (this.estado === 'perdiendo') { this.estado = 'siguiendo'; return; }
            if (this.estado === 'confirmando') {
                this._alturas.push(r.h);
                if (this._alturas.length >= this.a.confirmarCuadros && t - this._tAprendido >= this.a.confirmarMs) {
                    // El tamaño de referencia (a ~1,5 m) es el que tiene recién aprendido, ya acomodado al objeto
                    this._alturaIdeal = mediana(this._alturas);
                    this.objetivo.alturaIdeal = this._alturaIdeal;
                    this.confirmadas++;
                    this.estado = 'siguiendo';
                }
            }
        }

        _mover(r, t) {
            this.objetivo = { cx: r.cx, cy: r.cy, w: r.w, h: r.h, conf: r.puntaje, tipo: 'objeto', clase: 'objeto' };
            if (this._alturaIdeal !== null) this.objetivo.alturaIdeal = this._alturaIdeal;
            this.ultimaVista = t;
        }

        /** Cada paso de control: ~2 s sin verlo bien (perdiendo o sin terminar de confirmar) → perdido. */
        revisarTiempo(t) {
            if (this.estado !== 'perdiendo' && this.estado !== 'confirmando') return;
            if (this.ultimaVista !== null && t - this.ultimaVista >= Math.max(this.a.toleranciaPerdidaMs, this.toleranciaMinMs)) {
                this.estado = 'perdido';
                this.perdidas++;
            }
        }

        /** Distancia aproximada (m) por el tamaño: a la altura aprendida está a distanciaAprendidaM. */
        distanciaM() {
            const ob = this.objetivo;
            if (!ob || !this._alturaIdeal || !(ob.h > 0)) return null;
            return this.a.distanciaAprendidaM * this._alturaIdeal / ob.h;
        }
    }

    // ================================================================
    // Ejecutor de la red (navegador, TensorFlow.js)
    // Los tensores de 4 dimensiones van en NHWC (como los usa TF.js); el resto, tal cual el ONNX.
    // ================================================================
    function float16AFloat32(u16) {
        const f = new Float32Array(u16.length);
        for (let i = 0; i < u16.length; i++) {
            const h = u16[i];
            const s = h & 0x8000 ? -1 : 1;
            const e = (h >> 10) & 0x1f;
            const m = h & 0x3ff;
            if (e === 0) f[i] = s * Math.pow(2, -14) * (m / 1024);
            else if (e === 31) f[i] = m ? NaN : s * Infinity;
            else f[i] = s * Math.pow(2, e - 15) * (1 + m / 1024);
        }
        return f;
    }

    class Red {
        constructor(def, pesos) {
            this.def = def;
            this.p = new Map();
            const tensor = (info) => tf.tensor(pesos.subarray(info.inicio, info.inicio + info.forma.reduce((a, b) => a * b, 1)), info.forma);
            def.ops.forEach((op, i) => {
                if (op.w) this.p.set(`${i}w`, tensor(op.w));
                if (op.b) this.p.set(`${i}b`, tensor(op.b));
            });
        }

        /** NHWC → NCHW y al revés (solo para Reshape y Transpose de 4D). */
        static aNCHW(t) { return t.rank === 4 ? t.transpose([0, 3, 1, 2]) : t; }
        static aNHWC(t) { return t.rank === 4 ? t.transpose([0, 2, 3, 1]) : t; }

        /**
         * Corre la red (llamar dentro de tf.tidy). @param {Object<string, tf.Tensor>} entradas en NHWC
         * @returns {tf.Tensor[]} las salidas en el orden del modelo (las de 4D en NHWC)
         */
        ejecutar(entradas) {
            const v = new Map(Object.entries(entradas));
            const g = n => { const t = v.get(n); if (!t) throw new Error(`NanoTrack: falta ${n}`); return t; };
            this.def.ops.forEach((op, i) => {
                let r;
                switch (op.op) {
                    case 'conv':
                    case 'dw': {
                        const x = g(op.entrada);
                        const [pt, pl, pb, pr] = op.pads;
                        const pad = [[0, 0], [pt, pb], [pl, pr], [0, 0]];
                        const args = { x, filter: this.p.get(`${i}w`), strides: op.paso, pad, bias: this.p.get(`${i}b`), activation: op.act || 'linear' };
                        r = op.op === 'conv' ? tf.fused.conv2d(args) : tf.fused.depthwiseConv2d(args);
                        break;
                    }
                    case 'Relu': r = tf.relu(g(op.entrada)); break;
                    case 'Sigmoid': r = tf.sigmoid(g(op.entrada)); break;
                    case 'Exp': r = tf.exp(g(op.entrada)); break;
                    case 'HardSwish': { const x = g(op.entrada); r = x.mul(tf.relu6(x.add(3)).div(6)); break; }
                    case 'HardSigmoid': r = tf.clipByValue(g(op.entrada).mul(op.alfa).add(op.beta), 0, 1); break;
                    case 'Clip': r = tf.clipByValue(g(op.entrada), op.min, op.max); break;
                    case 'GlobalAveragePool': r = g(op.entrada).mean([1, 2], true); break;
                    case 'Reshape': {
                        const x = Red.aNCHW(g(op.entrada));
                        const forma = op.forma.map((d, k) => (d === 0 ? x.shape[k] : d));
                        r = Red.aNHWC(x.reshape(forma));
                        break;
                    }
                    case 'Transpose': r = Red.aNHWC(Red.aNCHW(g(op.entrada)).transpose(op.perm)); break;
                    case 'MatMul': r = tf.matMul(g(op.entradas[0]), g(op.entradas[1])); break;
                    case 'Mul': r = tf.mul(g(op.entradas[0]), g(op.entradas[1])); break;
                    case 'Add': r = tf.add(g(op.entradas[0]), g(op.entradas[1])); break;
                    case 'Gemm': r = tf.matMul(g(op.entrada), this.p.get(`${i}w`)).add(this.p.get(`${i}b`)); break;
                    default: throw new Error(`NanoTrack: operación ${op.op} sin soporte`);
                }
                v.set(op.salida, r);
            });
            return this.def.salidas.map(s => g(s.nombre));
        }
    }

    let _modelo = null;

    /**
     * Carga NanoTrack una sola vez (libs/nanotrack/) y lo calienta (la primera vez WebGL compila los programas).
     * @returns {Promise<{backbone:Red, head:Red, ms:number}>}
     */
    function cargar(base = './libs/nanotrack/') {
        if (!_modelo) {
            _modelo = (async () => {
                if (typeof tf === 'undefined') throw new Error('Falta TensorFlow.js (libs/).');
                const t0 = performance.now();
                const def = await (await fetch(`${base}nanotrack.json`)).json();
                const buf = await (await fetch(`${base}${def.pesos}`)).arrayBuffer();
                const pesos = float16AFloat32(new Uint16Array(buf));
                const modelo = { backbone: new Red(def.backbone, pesos), head: new Red(def.head, pesos) };
                // Calentamiento con los dos tamaños (plantilla y búsqueda)
                const salida = tf.tidy(() => {
                    const z = modelo.backbone.ejecutar({ input: tf.zeros([1, CONFIG.exemplar, CONFIG.exemplar, 3]) })[0];
                    const x = modelo.backbone.ejecutar({ input: tf.zeros([1, CONFIG.instancia, CONFIG.instancia, 3]) })[0];
                    const [c, l] = modelo.head.ejecutar({ input1: z, input2: x });
                    return tf.concat([c.reshape([-1]), l.reshape([-1])]);
                });
                await salida.data();
                salida.dispose();
                modelo.ms = performance.now() - t0;
                return modelo;
            })();
            _modelo.catch(() => { _modelo = null; });
        }
        return _modelo;
    }

    // ================================================================
    // Seguidor (navegador): plantilla + búsqueda en cada cuadro
    // ================================================================
    class SeguidorNano {
        /** @param {{backbone:Red, head:Red}} modelo */
        constructor(modelo, cfg = CONFIG) {
            this.m = modelo;
            this.cfg = cfg;
            this.zf = null;           // la plantilla ya pasada por la red (8 × 8 × 48)
            this.promedio = null;     // color promedio de la imagen al aprender (relleno fuera de la imagen)
            this.estado = null;       // {cx, cy, w, h} en píxeles
        }

        /** Recorte de la imagen ya en la GPU: lo de afuera de la imagen queda con el color promedio. */
        _recorte(img, lado, tam) {
            const [alto, ancho] = img.shape.slice(1, 3);
            const caja = cajaRecorte(this.estado.cx, this.estado.cy, lado, tam, ancho, alto);
            const prom = this.promedio;
            return tf.image.cropAndResize(img.sub(prom), [caja], [0], [tam, tam], 'bilinear', 0).add(prom);
        }

        /**
         * Aprende la plantilla. @param {HTMLCanvasElement} lienzo la imagen (RGB)
         * @param {number[]} caja [x, y, ancho, alto] en píxeles del lienzo
         */
        async iniciar(lienzo, caja) {
            this.liberar();
            const [x, y, w, h] = caja;
            this.estado = { cx: x + (w - 1) / 2, cy: y + (h - 1) / 2, w, h };
            const img = tf.tidy(() => tf.browser.fromPixels(lienzo).toFloat().expandDims(0));
            try {
                const prom = img.mean([0, 1, 2]);
                this.promedio = tf.keep(prom.reshape([1, 1, 1, 3]));
                prom.dispose();
                const lado = redondearPar(ladoContexto(w, h, this.cfg.contexto));
                this.zf = tf.tidy(() => this.m.backbone.ejecutar({ input: this._recorte(img, lado, this.cfg.exemplar) })[0]);
                await this.zf.data(); // que termine acá (la primera vez puede compilar)
            } finally {
                img.dispose();
            }
        }

        /**
         * Busca el objeto en un cuadro nuevo.
         * @param {HTMLCanvasElement} lienzo
         * @param {{actualizar?:boolean}} [o] actualizar: false = no mueve el estado (puntaje bajo: queda donde estaba)
         * @returns {Promise<{cx:number, cy:number, w:number, h:number, puntaje:number, caja:number[], busqueda:number[]}>}
         *   busqueda: la zona donde buscó [x, y, lado, lado] en píxeles (modo técnico)
         */
        async seguir(lienzo, o = {}) {
            if (!this.zf) throw new Error('NanoTrack: falta aprender la plantilla');
            const e = this.estado;
            const sz = ladoContexto(e.w, e.h, this.cfg.contexto);
            const sx = sz * (this.cfg.instancia / this.cfg.exemplar);
            const lado = redondearPar(sx);
            const salida = tf.tidy(() => {
                const img = tf.browser.fromPixels(lienzo).toFloat().expandDims(0);
                const xf = this.m.backbone.ejecutar({ input: this._recorte(img, lado, this.cfg.instancia) })[0];
                const [c, l] = this.m.head.ejecutar({ input1: this.zf, input2: xf });
                return tf.concat([c.reshape([-1]), l.reshape([-1])]);
            });
            const datos = await salida.data();
            salida.dispose();
            const n = this.cfg.salida * this.cfg.salida;
            const r = posprocesar(datos.subarray(0, n * 2), datos.subarray(n * 2), { ...e, ancho: lienzo.width, alto: lienzo.height }, this.cfg);
            const c = (lado + 1) / 2;
            r.busqueda = [Math.floor(e.cx - c + 0.5), Math.floor(e.cy - c + 0.5), lado, lado];
            if (o.actualizar !== false) this.estado = { cx: r.cx, cy: r.cy, w: r.w, h: r.h };
            return r;
        }

        liberar() {
            this.zf?.dispose();
            this.promedio?.dispose();
            this.zf = null;
            this.promedio = null;
        }
    }

    return {
        CONFIG, GUIA, AJUSTES_VISUAL,
        redondearPar, ventanaHanning, puntosRejilla, ladoContexto, cajaRecorte, posprocesar,
        cuadroGuia, cambiarFraccion, grisDe, CuentaGuia, SelectorVisual,
        float16AFloat32, Red, cargar, SeguidorNano,
    };
})();

// En Node (pruebas automáticas) se exporta como módulo; en el navegador queda como global
if (typeof module !== 'undefined' && module.exports) module.exports = DronNanoTrack;
