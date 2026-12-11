/**
 * Seguimiento visual — estilo RAC
 * Grupo 5: Control de Sistemas y Dron — EEST N° 1 de Vicente López "Eduardo Ader"
 *
 * Una sola tubería para la cámara del celular y para el video del Tello:
 *   imagen reducida → DETECCIÓN (COCO-SSD: personas y objetos; BlazeFace: caras) a 5-10 FPS, sin superponerse
 *   → CANDIDATOS (a cada persona se le busca la cara: si se ve, el recuadro es la cara; si no, el cuerpo)
 *   → SELECTOR: se confirma con 1 detección de 85 % o más o con 3 seguidas de 75 %; "perdiendo" (frena sin
 *     soltarlo) con fallas, y perdido con 3 de las últimas 5 y ~2 s sin verlo; después lo retoma solo
 *     (tocar un recuadro elige el objetivo)
 *   → CONTROLADOR (puro: yaw centra, throttle altura, pitch distancia por el tamaño del recuadro; nunca roll;
 *     el tamaño ideal es distinto para la cara y para el cuerpo)
 *   → bucle de control a 15 Hz: último comando vigente, que vence y decae a 0 si la detección se atrasa,
 *     con aceleración gradual.
 *
 * En el piso (y con la cámara del celular) calcula y muestra el comando, no lo manda.
 * En vuelo (lo decide la cabina con decidirSeguimiento): el comando pasa por
 * comandoControlReal (límites bajos, nunca roll, zona muerta) y, sin objetivo, es "rc 0 0 0 0".
 *
 * Las partes puras (Selector, Seguidor, Controlador, combinarPersonas, comandoControlReal,
 * condicionesControlReal, conclusionDiagnostico) no usan el DOM ni timers: se prueban en Node.
 *
 * Coordenadas: todo normalizado a [0, 1] respecto de la imagen (x, y = esquina superior izquierda).
 * Comandos: yaw, ud (throttle) y fb (pitch) en [-1, 1] (×100 = valor del comando "rc" del Tello).
 */

// eslint-disable-next-line no-unused-vars
const DronSeguimiento = (() => {
    'use strict';

    // "Objeto en la mano" universal (pose, zonas de la mano, plantilla y nombre): dron-manos.js
    /* global DronManos */
    const Manos = typeof DronManos !== 'undefined' ? DronManos
        : (typeof require === 'function' ? require('./dron-manos.js') : null);
    const MANO_COCO_MIN = Manos ? Manos.MANO.cocoMin : 0.15;

    // ================================================================
    // Ajustes (los editables se guardan en el teléfono)
    // ================================================================
    const CLAVE_AJUSTES = 'grupo5dron_seguimiento_ajustes';

    const AJUSTES_POR_DEFECTO = Object.freeze({
        // Detección
        umbralConfianza: 0.5,          // score mínimo para mostrar un recuadro y tenerlo en cuenta
        umbralCara: 0.5,               // probabilidad mínima de una cara (BlazeFace)
        anchoAnalisis: 320,            // ancho de la imagen que se le pasa al modelo (COCO-SSD la reduce a 300×300 igual)
        carasCada: 3,                  // "Seguir persona": la cara se busca cada 3 análisis mientras busca o confirma...
        carasCadaSiguiendo: 6,         // ...y cada 6 una vez que la sigue (entre medio se la mueve con el cuerpo)
        texturas16: 0,                 // 1 = texturas de 16 bits en la placa de video (prueba para Mali; vale al reabrir la app)
        calentamientoMs: 3000,         // los primeros segundos (WebGL compila) no cuentan para medir la velocidad
        fpsMin: 5,
        fpsMax: 10,
        // Reglas para confirmar, perder y retomar (decisiones de Luciano del 10/12; antes, 8 seguidas de 75 % y 3 de 5)
        confirmacionUmbral: 0.75,      // confianza mínima para que una detección cuente
        confirmacionAlta: 0.85,        // con esta confianza o más...
        confirmacionAltaVentana: 1,    // ...alcanza con 1 detección para confirmar (Mis objetos y objeto en la mano: 2)
        confirmacionVentana: 3,        // entre 75 % y 85 %: detecciones seguidas para confirmar
        retomarVentana: 2,             // después de perderlo: detecciones seguidas para retomarlo solo
        perdidaVentana: 5,             // se mira esta cantidad de detecciones...
        perdidaMinimo: 3,              // ...y con estas fallas (la mayoría) Y toleranciaPerdidaMs sin verlo se da por perdido
        manoUmbral: 0.5,               // "Objeto en la mano": confianza mínima de un candidato...
        manoVentana: 4,                // ...y detecciones seguidas del mismo objeto para confirmarlo (con 85 % o más, 2)
        manoSeguirHuella: 0.55,        // siguiéndolo: parecido mínimo con lo confirmado cuando se lo compara (~1 s)
        manoRetomarHuella: 0.6,        // perdido: parecido mínimo de lo que se ve (cualquier clase) para retomarlo
        manoVolverAManoMs: 5000,       // perdido: después de esto se vuelve a buscar un objeto en la mano
        // Selector
        alturaMinimaFijar: 0.12,       // no se fija un cuerpo más chico que esto (lejano): avanzaría a fondo hacia él
        alturaMinimaCara: 0.02,        // ni una cara más chica que esto
        costoMaxAsociacion: 1.0,       // distancia (en altos de recuadro) + diferencia de tamaño para aceptar el mismo objetivo
        toleranciaPerdidaMs: 2000,     // tiempo sin verlo para darlo por perdido (mientras tanto, "perdiendo": quieto)
        ventanaReadquisicionMs: 5000,  // perdido con varias personas: los primeros 5 s solo se retoma una cerca de donde estaba
        suavizadoPosicion: 0.5,        // EMA: peso de la detección nueva (0 = no se mueve, 1 = sin suavizado)
        suavizadoTamano: 0.3,
        // Controlador. Distancias con la cámara del Tello (ve ~1,05 m de alto a 1 m de distancia):
        alturaObjetivo: 0.75,          // altura deseada del recuadro del CUERPO (fracción de la imagen): ~2 m
        alturaObjetivoCara: 0.11,      // altura deseada del recuadro de la CARA: ~1,7 m (la cara mide ~20 cm)
        distanciaObjetoM: 1.5,         // un objeto se sigue a ~1,5 m: su tamaño ideal sale de su alto real (ALTURA_REAL_M)
        alturaMaxSegura: 0.85,         // recuadro más alto o más ancho que esto: demasiado cerca → ni avanza ni retrocede
        zonaMuertaX: 0.05,
        zonaMuertaY: 0.07,
        zonaMuertaTamano: 0.05,
        gananciaYaw: 0.6,
        gananciaAltura: 0.5,
        gananciaDistancia: 0.8,
        velMaxYaw: 0.30,
        velMaxAltura: 0.20,
        velMaxAvance: 0.20,
        aceleracionMax: 0.6,           // cambio máximo por segundo al AUMENTAR un comando (aceleración gradual)
        desaceleracionMax: 1.5,        // cambio máximo por segundo al REDUCIR un comando (frena más rápido)
        vencimientoComandoMs: 400,     // si la última detección es más vieja, el comando empieza a decaer
        decaimientoMs: 300,            // y llega a 0 en este tiempo
        margenBorde: 0.02,             // un recuadro a menos de esto del borde superior/inferior está cortado
        // Condiciones para el control real
        alturaMinCm: 80,
        alturaMaxCm: 250,
        bateriaMin: 30,
        fpsMinReal: 3,                 // con menos detecciones por segundo no se mueve el dron
        fpsPlenoReal: 4,               // de 3 a 4 se mueve, pero más despacio (los límites se achican: factorVelocidad)
        anchoAnalisisLiviano: 256,     // si el celular no llega a fpsPlenoReal, se analiza una imagen más chica
        // "Mis objetos": rendimiento en el celular (no editables)
        maxComparar: 3,                // como mucho 3 candidatos comparados por cuadro (buscando)
        reverificarMs: 1000,           // siguiendo: se vuelve a comparar el objetivo cada ~1 s
        avisoNoEncuentraMs: 3000,      // sin nada parecido durante este tiempo → "No encuentro ..."
    });

    /**
     * Límites del CONTROL REAL (S3). Conservadores a propósito: se cambian acá, en el código.
     * Valores en [-1, 1] (×100 = "rc" del Tello). El roll nunca se usa.
     */
    const LIMITES_CONTROL_REAL = Object.freeze({
        yaw: 0.20,         // girar: como mucho 20 de 100
        ud: 0.15,          // subir y bajar: como mucho 15
        fb: 0.15,          // avanzar y retroceder: como mucho 15
        zonaMuerta: 0.04,  // por debajo de 4 se manda 0 (para que no tiemble)
    });

    /**
     * Ajustes editables en pantalla (Config. del dron). Valores internos; "escala" es solo para mostrarlos
     * (por ejemplo 0,45 se muestra como 45 %).
     */
    const RANGOS = Object.freeze({
        umbralConfianza:      { grupo: 'Detección', etiqueta: 'Confianza mínima para mostrar un recuadro', unidad: '%', escala: 100, min: 0.3, max: 0.9, paso: 0.05 },
        umbralCara:           { grupo: 'Detección', etiqueta: 'Confianza mínima de una cara', unidad: '%', escala: 100, min: 0.3, max: 0.95, paso: 0.05 },
        anchoAnalisis:        { grupo: 'Detección', etiqueta: 'Ancho de la imagen analizada', unidad: 'px', min: 256, max: 960, paso: 32 },
        fpsMax:               { grupo: 'Detección', etiqueta: 'Detecciones por segundo (máximo)', unidad: 'FPS', min: 5, max: 15, paso: 1 },
        carasCada:            { grupo: 'Detección', etiqueta: 'Buscar la cara cada (buscando o confirmando)', unidad: 'análisis', min: 1, max: 10, paso: 1 },
        carasCadaSiguiendo:   { grupo: 'Detección', etiqueta: 'Buscar la cara cada (siguiendo)', unidad: 'análisis', min: 1, max: 20, paso: 1 },
        texturas16:           { grupo: 'Detección', etiqueta: 'Texturas de 16 bits en la placa de video (1 = sí; vale al reabrir la app)', unidad: '', min: 0, max: 1, paso: 1 },
        alturaMinimaFijar:    { grupo: 'Detección', etiqueta: 'Tamaño mínimo de un cuerpo para fijarlo', unidad: '% del alto', escala: 100, min: 0.05, max: 0.5, paso: 0.01 },
        confirmacionUmbral:   { grupo: 'Reglas (como RAC)', etiqueta: 'Confianza para que una detección cuente', unidad: '%', escala: 100, min: 0.5, max: 0.99, paso: 0.01 },
        confirmacionAlta:     { grupo: 'Reglas (como RAC)', etiqueta: 'Confianza para confirmar con pocas detecciones', unidad: '%', escala: 100, min: 0.75, max: 0.99, paso: 0.01 },
        confirmacionAltaVentana: { grupo: 'Reglas (como RAC)', etiqueta: 'Detecciones seguidas con esa confianza para confirmar', unidad: '', min: 1, max: 5, paso: 1 },
        confirmacionVentana:  { grupo: 'Reglas (como RAC)', etiqueta: 'Detecciones seguidas para confirmar (entre las dos confianzas)', unidad: '', min: 1, max: 20, paso: 1 },
        retomarVentana:       { grupo: 'Reglas (como RAC)', etiqueta: 'Detecciones seguidas para retomarlo después de perderlo', unidad: '', min: 1, max: 10, paso: 1 },
        perdidaVentana:       { grupo: 'Reglas (como RAC)', etiqueta: 'Ventana para darlo por perdido', unidad: 'detecciones', min: 2, max: 15, paso: 1 },
        perdidaMinimo:        { grupo: 'Reglas (como RAC)', etiqueta: 'Fallas dentro de la ventana para perderlo', unidad: '', min: 1, max: 15, paso: 1 },
        manoUmbral:           { grupo: 'Reglas (como RAC)', etiqueta: 'Objeto en la mano: confianza mínima de un candidato', unidad: '%', escala: 100, min: 0.2, max: 0.9, paso: 0.05 },
        manoVentana:          { grupo: 'Reglas (como RAC)', etiqueta: 'Objeto en la mano: detecciones seguidas para confirmarlo', unidad: '', min: 1, max: 20, paso: 1 },
        manoSeguirHuella:     { grupo: 'Reglas (como RAC)', etiqueta: 'Objeto en la mano: parecido para seguir siéndolo', unidad: '%', escala: 100, min: 0.3, max: 0.9, paso: 0.05 },
        manoRetomarHuella:    { grupo: 'Reglas (como RAC)', etiqueta: 'Objeto en la mano: parecido para retomarlo', unidad: '%', escala: 100, min: 0.3, max: 0.95, paso: 0.05 },
        manoVolverAManoMs:    { grupo: 'Reglas (como RAC)', etiqueta: 'Objeto en la mano: perdido, volver a buscar la mano a los', unidad: 'ms', min: 1000, max: 15000, paso: 500 },
        alturaObjetivo:       { grupo: 'Control', etiqueta: 'Distancia objetivo: alto del cuerpo', unidad: '% del alto', escala: 100, min: 0.15, max: 0.9, paso: 0.05 },
        alturaObjetivoCara:   { grupo: 'Control', etiqueta: 'Distancia objetivo: alto de la cara', unidad: '% del alto', escala: 100, min: 0.03, max: 0.4, paso: 0.005 },
        distanciaObjetoM:     { grupo: 'Control', etiqueta: 'Distancia objetivo a un objeto', unidad: 'm', min: 1, max: 4, paso: 0.25 },
        gananciaYaw:          { grupo: 'Control', etiqueta: 'Ganancia de giro', unidad: '', min: 0, max: 2, paso: 0.05 },
        gananciaAltura:       { grupo: 'Control', etiqueta: 'Ganancia de altura', unidad: '', min: 0, max: 2, paso: 0.05 },
        gananciaDistancia:    { grupo: 'Control', etiqueta: 'Ganancia de distancia', unidad: '', min: 0, max: 2, paso: 0.05 },
        zonaMuertaX:          { grupo: 'Control', etiqueta: 'Zona muerta horizontal', unidad: '%', escala: 100, min: 0, max: 0.2, paso: 0.01 },
        zonaMuertaY:          { grupo: 'Control', etiqueta: 'Zona muerta vertical', unidad: '%', escala: 100, min: 0, max: 0.2, paso: 0.01 },
        zonaMuertaTamano:     { grupo: 'Control', etiqueta: 'Zona muerta de distancia', unidad: '%', escala: 100, min: 0, max: 0.2, paso: 0.01 },
        velMaxYaw:            { grupo: 'Control', etiqueta: 'Velocidad máxima de giro (antes de los límites de vuelo)', unidad: '%', escala: 100, min: 0.05, max: 0.5, paso: 0.05 },
        velMaxAltura:         { grupo: 'Control', etiqueta: 'Velocidad máxima de altura (antes de los límites de vuelo)', unidad: '%', escala: 100, min: 0.05, max: 0.5, paso: 0.05 },
        velMaxAvance:         { grupo: 'Control', etiqueta: 'Velocidad máxima de avance (antes de los límites de vuelo)', unidad: '%', escala: 100, min: 0.05, max: 0.5, paso: 0.05 },
        aceleracionMax:       { grupo: 'Control', etiqueta: 'Aceleración máxima', unidad: '%/s', escala: 100, min: 0.1, max: 2, paso: 0.1 },
        toleranciaPerdidaMs:  { grupo: 'Pérdida', etiqueta: 'Tiempo sin verlo para darlo por perdido', unidad: 'ms', min: 500, max: 10000, paso: 100 },
        ventanaReadquisicionMs: { grupo: 'Pérdida', etiqueta: 'Con varias personas, tiempo en que solo se retoma una cerca de donde estaba', unidad: 'ms', min: 0, max: 30000, paso: 500 },
        vencimientoComandoMs: { grupo: 'Pérdida', etiqueta: 'Vencimiento del comando (detección atrasada)', unidad: 'ms', min: 100, max: 2000, paso: 50 },
        alturaMinCm:          { grupo: 'Seguir en vuelo', etiqueta: 'Altura mínima', unidad: 'cm', min: 30, max: 500, paso: 10 },
        alturaMaxCm:          { grupo: 'Seguir en vuelo', etiqueta: 'Altura máxima', unidad: 'cm', min: 50, max: 1000, paso: 10 },
        bateriaMin:           { grupo: 'Seguir en vuelo', etiqueta: 'Batería mínima', unidad: '%', min: 10, max: 90, paso: 5 },
    });

    /**
     * Valida ajustes en unidades internas.
     * @returns {{ok:boolean, ajustes:Object, errores:string[]}}
     */
    function validarAjustes(valores) {
        const errores = [];
        const ajustes = {};
        for (const [clave, valor] of Object.entries(valores || {})) {
            const r = RANGOS[clave];
            if (!r) continue;
            const n = Number(valor);
            const mostrar = v => `${Math.round(v * (r.escala || 1) * 100) / 100}${r.unidad ? ' ' + r.unidad : ''}`;
            if (valor === '' || valor === null || !Number.isFinite(n)) { errores.push(`${r.etiqueta}: no es un número.`); continue; }
            if (n < r.min - 1e-9 || n > r.max + 1e-9) { errores.push(`${r.etiqueta}: tiene que estar entre ${mostrar(r.min)} y ${mostrar(r.max)}.`); continue; }
            ajustes[clave] = n;
        }
        const final = { ...AJUSTES_POR_DEFECTO, ...ajustes };
        if (final.alturaMinCm >= final.alturaMaxCm) errores.push('La altura mínima tiene que ser menor que la máxima.');
        if (final.perdidaMinimo > final.perdidaVentana) errores.push('Las fallas para perderlo no pueden ser más que la ventana.');
        if (final.confirmacionAlta < final.confirmacionUmbral) errores.push('La confianza para confirmar con pocas detecciones no puede ser menor que la que cuenta.');
        return { ok: errores.length === 0, ajustes, errores };
    }

    function guardarAjustes(ajustes) {
        globalThis.localStorage?.setItem(CLAVE_AJUSTES, JSON.stringify(ajustes));
    }

    function restaurarAjustes() {
        globalThis.localStorage?.removeItem(CLAVE_AJUSTES);
    }

    function leerAjustesGuardados() {
        try {
            const datos = JSON.parse(globalThis.localStorage?.getItem(CLAVE_AJUSTES) || 'null');
            if (!datos || typeof datos !== 'object') return {};
            // Solo claves conocidas y numéricas
            const limpios = {};
            for (const [k, v] of Object.entries(datos)) {
                if (typeof AJUSTES_POR_DEFECTO[k] === 'number' && Number.isFinite(Number(v))) limpios[k] = Number(v);
            }
            // Valores por defecto viejos guardados (seguía a ~3 m y pedía 4 por segundo): se usan los nuevos
            for (const [k, viejo] of Object.entries(AJUSTES_VIEJOS)) if (limpios[k] === viejo) delete limpios[k];
            return limpios;
        } catch (_) {
            return {};
        }
    }

    // Por defecto antes: si quedaron guardados así, se toman los nuevos (las reglas de confirmar y perder, del 11/12)
    const AJUSTES_VIEJOS = Object.freeze({
        alturaObjetivo: 0.55, alturaObjetivoCara: 0.075, fpsMinReal: 4, anchoAnalisis: 480,
        confirmacionVentana: 8, toleranciaPerdidaMs: 1500,
    });

    function ajustesActuales(extra = {}) {
        return { ...AJUSTES_POR_DEFECTO, ...leerAjustesGuardados(), ...extra };
    }

    // ================================================================
    // Utilidades puras
    // ================================================================
    const limitar = (v, min, max) => Math.max(min, Math.min(max, v));

    /** Zona muerta continua: 0 dentro de la zona; afuera crece desde 0 (sin saltos). */
    function zonaMuerta(error, zona) {
        const a = Math.abs(error);
        return a <= zona ? 0 : Math.sign(error) * (a - zona);
    }

    /** Recuadro con su centro. */
    function caja(b) {
        return b ? { x: b.x, y: b.y, w: b.w, h: b.h, cx: b.x + b.w / 2, cy: b.y + b.h / 2 } : null;
    }

    function mover(b, dx, dy) {
        return b ? { ...b, x: b.x + dx, y: b.y + dy, cx: b.cx + dx, cy: b.cy + dy } : null;
    }

    /** Costo entre dos recuadros del mismo tipo: distancia (en altos) + diferencia de tamaño. */
    function costoCajas(a, b, escalaMin = 0.1) {
        const escala = Math.max(a.h, escalaMin);
        return Math.hypot(b.cx - a.cx, b.cy - a.cy) / escala + Math.abs(Math.log(b.h / a.h));
    }

    /** ¿Esta cara es de este cuerpo? 0 = centrada arriba del cuerpo; crece si está corrida o abajo. */
    function costoCaraCuerpo(cara, cuerpo) {
        const dx = Math.abs(cara.cx - cuerpo.cx) / Math.max(cuerpo.w, 0.05);
        const arriba = cara.cy >= cuerpo.y - 0.05 && cara.cy <= cuerpo.y + 0.5 * cuerpo.h;
        return 2 * dx + (arriba ? 0 : 1);
    }

    // ================================================================
    // Nombres en español (clases de COCO-SSD)
    // ================================================================
    const NOMBRES_COCO = Object.freeze({
        person: 'persona', bicycle: 'bicicleta', car: 'auto', motorcycle: 'moto', airplane: 'avión', bus: 'colectivo',
        train: 'tren', truck: 'camión', boat: 'bote', 'traffic light': 'semáforo', 'fire hydrant': 'hidrante',
        'stop sign': 'cartel de pare', 'parking meter': 'parquímetro', bench: 'banco', bird: 'pájaro', cat: 'gato',
        dog: 'perro', horse: 'caballo', sheep: 'oveja', cow: 'vaca', elephant: 'elefante', bear: 'oso', zebra: 'cebra',
        giraffe: 'jirafa', backpack: 'mochila', umbrella: 'paraguas', handbag: 'cartera', tie: 'corbata',
        suitcase: 'valija', frisbee: 'frisbee', skis: 'esquíes', snowboard: 'snowboard', 'sports ball': 'pelota',
        kite: 'barrilete', 'baseball bat': 'bate', 'baseball glove': 'guante', skateboard: 'patineta',
        surfboard: 'tabla de surf', 'tennis racket': 'raqueta', bottle: 'botella', 'wine glass': 'copa', cup: 'taza',
        fork: 'tenedor', knife: 'cuchillo', spoon: 'cuchara', bowl: 'bol', banana: 'banana', apple: 'manzana',
        sandwich: 'sándwich', orange: 'naranja', broccoli: 'brócoli', carrot: 'zanahoria', 'hot dog': 'pancho',
        pizza: 'pizza', donut: 'dona', cake: 'torta', chair: 'silla', couch: 'sillón', 'potted plant': 'planta',
        bed: 'cama', 'dining table': 'mesa', toilet: 'inodoro', tv: 'televisor', laptop: 'notebook', mouse: 'mouse',
        remote: 'control remoto', keyboard: 'teclado', 'cell phone': 'celular', microwave: 'microondas', oven: 'horno',
        toaster: 'tostadora', sink: 'pileta', refrigerator: 'heladera', book: 'libro', clock: 'reloj', vase: 'florero',
        scissors: 'tijera', 'teddy bear': 'oso de peluche', 'hair drier': 'secador de pelo', toothbrush: 'cepillo de dientes',
    });

    const mayuscula = t => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

    // Alto que ve la cámara del Tello a 1 m (≈ 82,6° en diagonal, imagen 4:3 → ≈ 55,6° en vertical: 2·tan(27,8°))
    const ALTO_VISIBLE_POR_M = 1.055;

    /** Alto real aproximado (m) de los objetos de COCO-SSD, para saber a qué tamaño de recuadro está a la distancia buscada. */
    const ALTURA_REAL_M = Object.freeze({
        bicycle: 1.0, car: 1.5, motorcycle: 1.1, bus: 3.0, truck: 3.0, boat: 1.0, 'traffic light': 1.0, 'fire hydrant': 0.8,
        'stop sign': 0.75, 'parking meter': 1.3, bench: 0.8, bird: 0.2, cat: 0.3, dog: 0.5, horse: 1.6, sheep: 0.9, cow: 1.4,
        backpack: 0.45, umbrella: 0.9, handbag: 0.3, tie: 0.5, suitcase: 0.6, frisbee: 0.25, skis: 1.6, snowboard: 1.5,
        'sports ball': 0.22, kite: 0.8, 'baseball bat': 0.85, 'baseball glove': 0.3, skateboard: 0.8, surfboard: 1.8,
        'tennis racket': 0.68, bottle: 0.25, 'wine glass': 0.18, cup: 0.1, fork: 0.19, knife: 0.22, spoon: 0.17, bowl: 0.08,
        banana: 0.2, apple: 0.08, sandwich: 0.1, orange: 0.08, broccoli: 0.15, carrot: 0.18, 'hot dog': 0.15, pizza: 0.3,
        donut: 0.1, cake: 0.15, chair: 0.9, couch: 0.85, 'potted plant': 0.5, bed: 0.6, 'dining table': 0.75, toilet: 0.75,
        tv: 0.6, laptop: 0.25, mouse: 0.1, remote: 0.18, keyboard: 0.15, 'cell phone': 0.15, microwave: 0.3, oven: 0.6,
        toaster: 0.2, sink: 0.2, refrigerator: 1.7, book: 0.24, clock: 0.3, vase: 0.3, scissors: 0.2, 'teddy bear': 0.35,
        'hair drier': 0.25, toothbrush: 0.19,
    });
    const ALTURA_REAL_DESCONOCIDA_M = 0.4;

    /**
     * Alto ideal del recuadro de un objeto (fracción de la imagen) para quedar a a.distanciaObjetoM.
     * Entre 0,08 (objetos muy chicos: no se acerca de más) y 0,6 (objetos grandes: no los "tapa").
     */
    function alturaIdealObjeto(clase, a) {
        const h = ALTURA_REAL_M[clase] ?? ALTURA_REAL_DESCONOCIDA_M;
        return limitar(h / (ALTO_VISIBLE_POR_M * a.distanciaObjetoM), 0.08, 0.6);
    }

    /** Nombre en español para mostrar ("Persona", "Botella"). */
    function nombreEspanol(clase) {
        return mayuscula(NOMBRES_COCO[clase] || clase);
    }

    // ================================================================
    // Candidatos: a cada persona se le busca la cara (pura)
    // ================================================================
    /**
     * Junta las detecciones de COCO-SSD con las caras de BlazeFace.
     * - Persona con cara visible: el recuadro es la CARA; la confianza, la mayor entre cara y cuerpo.
     * - Persona sin cara (de espaldas o lejos): el recuadro es el CUERPO.
     * - Cara sin cuerpo (alguien muy cerca: el cuerpo no entra): una persona con solo la cara.
     * - Otros objetos: su recuadro, con el nombre en español.
     * @param {Array<{clase:string, score:number, x:number, y:number, w:number, h:number, bbox?:number[]}>} detecciones
     * @param {Array<{x:number, y:number, w:number, h:number, p:number}>} caras
     * @returns {Array} candidatos {clase, score, conf, tipo:'cara'|'cuerpo'|'objeto', x, y, w, h, cara, cuerpo, bbox}
     */
    function combinarPersonas(detecciones, caras, a) {
        const personas = detecciones.filter(d => d.clase === 'person');
        const carasValidas = (caras || []).filter(f => f.p >= a.umbralCara);
        // Pares cara-cuerpo posibles, del más claro al menos claro; cada cara y cada cuerpo se usan una vez
        const pares = [];
        personas.forEach((d, i) => carasValidas.forEach((f, j) => {
            const k = costoCaraCuerpo(caja(f), caja(d));
            if (k < 0.6) pares.push({ i, j, k });
        }));
        pares.sort((p, q) => p.k - q.k);
        const caraDe = new Map();
        const carasUsadas = new Set();
        for (const p of pares) {
            if (caraDe.has(p.i) || carasUsadas.has(p.j)) continue;
            caraDe.set(p.i, p.j);
            carasUsadas.add(p.j);
        }
        const salida = [];
        personas.forEach((d, i) => {
            const cuerpo = { x: d.x, y: d.y, w: d.w, h: d.h, score: d.score };
            const f = caraDe.has(i) ? carasValidas[caraDe.get(i)] : null;
            const base = f || d;
            salida.push({
                clase: 'person', score: d.score, conf: Math.max(d.score, f ? f.p : 0), tipo: f ? 'cara' : 'cuerpo',
                x: base.x, y: base.y, w: base.w, h: base.h,
                cara: f ? { x: f.x, y: f.y, w: f.w, h: f.h, p: f.p } : null, cuerpo, bbox: d.bbox,
            });
        });
        carasValidas.forEach((f, j) => {
            if (carasUsadas.has(j)) return;
            salida.push({
                clase: 'person', score: f.p, conf: f.p, tipo: 'cara', x: f.x, y: f.y, w: f.w, h: f.h,
                cara: { x: f.x, y: f.y, w: f.w, h: f.h, p: f.p }, cuerpo: null,
            });
        });
        for (const d of detecciones) {
            if (d.clase === 'person') continue;
            salida.push({
                clase: d.clase, score: d.score, conf: d.score, tipo: 'objeto', x: d.x, y: d.y, w: d.w, h: d.h,
                cara: null, cuerpo: { x: d.x, y: d.y, w: d.w, h: d.h, score: d.score }, bbox: d.bbox,
            });
        }
        return salida;
    }

    /**
     * "Seguir persona" busca la cara cada a.carasCada análisis (BlazeFace es el segundo modelo: correrlo en cada
     * cuadro baja a la mitad las detecciones por segundo). En los cuadros sin búsqueda, cada cara se mueve con el
     * cuerpo al que pertenecía (misma posición relativa y misma escala), así el objetivo no salta de cara a cuerpo.
     * Una cara sin cuerpo (alguien muy cerca) queda donde estaba; una cara cuyo cuerpo ya no está, se descarta.
     * @param {Array} caras las de la última búsqueda (normalizadas, con p)
     * @param {Array} cuerposPrevios personas de COCO-SSD de ese mismo cuadro
     * @param {Array} cuerposActuales personas de COCO-SSD del cuadro actual
     * @returns {Array} caras estimadas para el cuadro actual (con proyectada: true)
     */
    function proyectarCaras(caras, cuerposPrevios, cuerposActuales) {
        const salida = [];
        const usados = new Set();
        for (const f of caras || []) {
            const cf = caja(f);
            let previo = null;
            let kMin = 0.6;
            for (const b of cuerposPrevios || []) {
                const k = costoCaraCuerpo(cf, caja(b));
                if (k < kMin) { kMin = k; previo = caja(b); }
            }
            if (!previo) { salida.push({ ...f, proyectada: true }); continue; }
            let actual = null;
            let costoMin = 0.8;
            (cuerposActuales || []).forEach((b, i) => {
                if (usados.has(i)) return;
                const k = costoCajas(previo, caja(b));
                if (k < costoMin) { costoMin = k; actual = { b: caja(b), i }; }
            });
            if (!actual) continue;
            usados.add(actual.i);
            const e = actual.b.h / previo.h;
            salida.push({
                ...f, proyectada: true,
                x: actual.b.x + (f.x - previo.x) * e, y: actual.b.y + (f.y - previo.y) * e, w: f.w * e, h: f.h * e,
            });
        }
        return salida;
    }

    // ================================================================
    // "Objeto en la mano" (pura)
    // ================================================================
    /**
     * Lo que NO puede ser "el objeto en la mano": muebles, electrodomésticos, vehículos, animales grandes y lo que
     * se lleva puesto (mochila, corbata). Lo demás que detecta COCO-SSD sí (botella, celular, taza, pelota, libro...).
     */
    const NO_EN_LA_MANO = Object.freeze(new Set([
        'person', 'chair', 'couch', 'bed', 'dining table', 'toilet', 'tv', 'refrigerator', 'oven', 'microwave', 'sink',
        'potted plant', 'bench', 'car', 'bus', 'truck', 'train', 'motorcycle', 'bicycle', 'airplane', 'boat',
        'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'horse', 'sheep', 'cow', 'elephant', 'bear',
        'zebra', 'giraffe', 'backpack', 'tie',
    ]));

    /** Regla del objeto en la mano (fracciones del recuadro de la persona). */
    const MANO = Object.freeze({
        margenLado: 0.25,      // puede salirse a los costados hasta 1/4 del ancho de la persona (brazo estirado)
        desde: 0.2,            // un objeto chico, a la altura de las manos: desde el 20 % del alto (pecho; abajo de la cara)...
        hasta: 0.8,            // ...hasta el 80 % (cadera y brazos colgando)
        altoMax: 0.6,          // "chico": como mucho el 60 % del alto de la persona...
        areaMax: 0.25,         // ...y el 25 % de su área
        // Grande (cerca de la cámara, 11/12): vale si se cruza con el cuerpo (al menos el 30 % del objeto encima de
        // la persona) o tapa parte de la cara, o si toca el borde de abajo o de un costado con la persona cortada.
        cruceMin: 0.3,
        areaMaxCerca: 1.0,     // pero no más grande que lo que se ve de la persona
        caraAlto: 0.2,         // "la cara": el 20 % de arriba del recuadro de la persona
        caraCruce: 0.25,       // tapa la cara si cubre el 25 % de esa parte...
        caraAltoMin: 0.2,      // ...y no es diminuto (20 % del alto de la persona o más)
        // Tapa el cuerpo: el recuadro de la persona termina donde empieza el objeto (se ve solo de la cintura o del
        // pecho para arriba). El borde de arriba del objeto, en la mitad de abajo de la persona o hasta 10 % debajo,
        // y al menos el 30 % de su ancho encima del de la persona.
        tapaDesde: 0.4,
        tapaMargen: 0.1,
        tapaAncho: 0.3,
    });

    /** Motivos de descarte de un candidato a objeto en la mano (en palabras, para el informe y el modo técnico). */
    const MOTIVOS_MANO = Object.freeze({
        mueble: 'no se lleva en la mano',
        sinPersona: 'no hay una persona',
        lejos: 'lejos de la persona',
        grande: 'muy grande',
        altura: 'muy arriba o muy abajo',
        confianza: 'poca confianza',
    });

    const area = b => Math.max(0, b.w) * Math.max(0, b.h);
    function interseccion(a, b) {
        const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
        const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
        return ix * iy;
    }

    /** ¿El objeto `o` está en la mano de la persona `p`? @returns {{ok:true, distancia:number, cerca:boolean}|{ok:false, motivo:string}} */
    function objetoEnManoDe(o, p, a) {
        const borde = a?.margenBorde ?? 0.02;
        const xMin = p.x - MANO.margenLado * p.w;
        const xMax = p.x + p.w + MANO.margenLado * p.w;
        // Dentro o tocando el borde: el recuadro del objeto se cruza con el de la persona (con el margen de los costados)
        // (abajo, hasta un 10 % del alto: un objeto grande que tapa el cuerpo corta el recuadro de la persona donde empieza)
        if (o.x > xMax || o.x + o.w < xMin || o.y > p.y + (1 + MANO.tapaMargen) * p.h || o.y + o.h < p.y) return { ok: false, motivo: MOTIVOS_MANO.lejos };
        const cortadoAbajo = p.y + p.h >= 1 - borde;
        const cortada = cortadoAbajo || p.y <= borde || p.x <= borde || p.x + p.w >= 1 - borde;
        // Qué tan "en la mano" está: cerca de la mitad del cuerpo y de los costados (en altos de la persona)
        const dy = Math.abs(o.cy - (p.y + 0.5 * p.h)) / p.h;
        const dx = Math.min(Math.abs(o.cx - p.x), Math.abs(o.cx - (p.x + p.w)), Math.abs(o.cx - p.cx)) / p.h;
        const grande = o.h > MANO.altoMax * p.h || area(o) > MANO.areaMax * area(p);
        if (grande) {
            // Cerca de la cámara: se ve enorme al lado de la persona
            if (area(o) > MANO.areaMaxCerca * area(p)) return { ok: false, motivo: MOTIVOS_MANO.grande };
            const cruza = interseccion(o, p) >= MANO.cruceMin * area(o);
            const solapeX = Math.min(o.x + o.w, p.x + p.w) - Math.max(o.x, p.x);
            const tapaCuerpo = solapeX >= MANO.tapaAncho * o.w && o.y >= p.y + MANO.tapaDesde * p.h && o.y <= p.y + (1 + MANO.tapaMargen) * p.h;
            const tocaBorde = o.y + o.h >= 1 - borde || o.x <= borde || o.x + o.w >= 1 - borde;
            if (cruza || tapaCuerpo || (cortada && tocaBorde)) return { ok: true, distancia: dx + dy, cerca: true };
            return { ok: false, motivo: MOTIVOS_MANO.grande };
        }
        const cara = { x: p.x, y: p.y, w: p.w, h: MANO.caraAlto * p.h };
        const tapaCara = o.h >= MANO.caraAltoMin * p.h && interseccion(o, cara) >= MANO.caraCruce * area(cara);
        // Si la persona está cortada abajo (está cerca: se ve hasta la cintura), las manos pueden estar hasta el borde
        const yMin = p.y + MANO.desde * p.h;
        const yMax = p.y + (cortadoAbajo ? 1 : MANO.hasta) * p.h;
        if (!tapaCara && (o.cy < yMin || o.cy > yMax)) return { ok: false, motivo: MOTIVOS_MANO.altura };
        return { ok: true, distancia: dx + dy, cerca: false };
    }

    /**
     * Clasifica los objetos: los que tiene en la mano alguna persona y los descartados, con el motivo.
     * Un objeto cuenta si: no es persona ni algo de NO_EN_LA_MANO; se cruza con el recuadro de una persona (o lo
     * toca por los costados); y, si es chico, está a la altura de las manos (o tapa la cara); si es grande (cerca de
     * la cámara), se cruza con el cuerpo, le tapa el cuerpo (el recuadro de la persona termina donde empieza el
     * objeto) o toca el borde de la imagen con la persona cortada. Con a.manoUmbral, los
     * de menos confianza se descartan ("poca confianza").
     * @param {Array} candidatos normalizados (normalizarCandidato): personas (cara/cuerpo) y objetos
     * @param {Object} a ajustes (margenBorde, manoUmbral)
     * @returns {{enMano:Array<{objeto, persona, distancia, cerca}>, descartados:Array<{objeto, motivo:string}>}}
     */
    function clasificarEnMano(candidatos, a) {
        const personas = candidatos.filter(c => c.clase === 'person' && c.cuerpo).map(c => c.cuerpo);
        const enMano = [];
        const descartados = [];
        for (const o of candidatos) {
            if (o.tipo !== 'objeto') continue;
            if (NO_EN_LA_MANO.has(o.clase)) { descartados.push({ objeto: o, motivo: MOTIVOS_MANO.mueble }); continue; }
            if (!personas.length) { descartados.push({ objeto: o, motivo: MOTIVOS_MANO.sinPersona }); continue; }
            let mejor = null;
            let motivo = null;
            for (const p of personas) {
                const r = objetoEnManoDe(o, p, a);
                if (r.ok && (!mejor || r.distancia < mejor.distancia)) mejor = { objeto: o, persona: p, distancia: r.distancia, cerca: r.cerca };
                // De las personas que no lo tienen, el motivo más "cercano" (lejos < altura < grande)
                if (!r.ok && (!motivo || motivo === MOTIVOS_MANO.lejos)) motivo = r.motivo;
            }
            if (!mejor) { descartados.push({ objeto: o, motivo }); continue; }
            if ((o.conf ?? o.score ?? 0) < (a?.manoUmbral ?? 0)) { descartados.push({ objeto: o, motivo: MOTIVOS_MANO.confianza }); continue; }
            enMano.push(mejor);
        }
        return { enMano: enMano.sort((x, y) => x.distancia - y.distancia), descartados };
    }

    /**
     * Objetos que tiene en la mano alguna persona (ver clasificarEnMano).
     * @returns {Array<{objeto:Object, persona:Object, distancia:number, cerca:boolean}>} del más cercano a las manos al más lejano
     */
    function objetosEnMano(candidatos, a) {
        return clasificarEnMano(candidatos, a).enMano;
    }

    /** Normaliza un candidato (los de las pruebas pueden venir sin tipo, conf, cara ni cuerpo). */
    function normalizarCandidato(c) {
        const tipo = c.tipo || (c.clase === 'person' ? 'cuerpo' : 'objeto');
        const cara = c.cara ? caja(c.cara) : null;
        const cuerpo = c.cuerpo ? caja(c.cuerpo) : (tipo === 'cara' ? null : caja(c));
        return { ...c, ...caja(c), tipo, conf: typeof c.conf === 'number' ? c.conf : c.score, cara, cuerpo };
    }

    // ================================================================
    // Controlador (puro)
    // ================================================================
    const Controlador = {
        /**
         * Comando deseado para llevar el objetivo al centro y al tamaño de recuadro buscado.
         * El tamaño ideal depende del tipo de recuadro: la cara es mucho más chica que el cuerpo.
         * @param {{cx:number, cy:number, h:number, tipo?:string}} ob objetivo suavizado
         * @param {Object} a ajustes
         * @returns {{yaw:number, ud:number, fb:number}}
         */
        comandoDeseado(ob, a) {
            // Horizontal → yaw (girar hacia el objetivo). ex en [-0,5; 0,5]
            const ex = zonaMuerta(ob.cx - 0.5, a.zonaMuertaX);
            const yaw = limitar(ex * 2 * a.gananciaYaw, -a.velMaxYaw, a.velMaxYaw);

            // Vertical → throttle. Si el recuadro está cortado arriba o abajo, el centro no es confiable: no se sube ni se baja
            const y = ob.cy - ob.h / 2;
            const cortado = y <= a.margenBorde || y + ob.h >= 1 - a.margenBorde;
            const ey = zonaMuerta(0.5 - ob.cy, a.zonaMuertaY);
            const ud = cortado ? 0 : limitar(ey * 2 * a.gananciaAltura, -a.velMaxAltura, a.velMaxAltura);

            // Distancia → pitch, por la altura del recuadro: chico = lejos → avanza hasta el tamaño ideal.
            // Más cerca que el ideal → 0: NUNCA retrocede solo, lo sigue a cualquier distancia (pedido del 4/12);
            // sigue girando y subiendo/bajando para mirarlo.
            const ideal = Controlador.alturaIdeal(ob, a);
            const eh = zonaMuerta(ideal - ob.h, a.zonaMuertaTamano * (ideal / a.alturaObjetivo));
            let fb = limitar((eh / ideal) * a.gananciaDistancia, 0, a.velMaxAvance);

            // Seguridad: con el recuadro cortado arriba o abajo el tamaño no es confiable (puede estar más cerca
            // de lo que parece), y si ocupa demasiado de la imagen está muy cerca: en los dos casos no avanza.
            if (cortado || Controlador.demasiadoCerca(ob, a)) fb = 0;

            return { yaw, ud, fb };
        },

        /** Alto ideal del recuadro: la cara, el cuerpo o, si es un objeto, según su alto real (alturaIdealObjeto). */
        alturaIdeal(ob, a) {
            if (ob.tipo === 'cara') return a.alturaObjetivoCara;
            if (ob.tipo === 'objeto' || (ob.clase && ob.clase !== 'person')) return alturaIdealObjeto(ob.clase, a);
            return a.alturaObjetivo;
        },

        /** true si el recuadro ocupa demasiado de la imagen (alto o ancho): el objetivo está muy cerca. */
        demasiadoCerca(ob, a) {
            return ob.h >= a.alturaMaxSegura || (ob.w || 0) >= a.alturaMaxSegura;
        },

        /**
         * Aceleración gradual: limita cuánto puede cambiar un eje en dt segundos.
         * Aumentar usa aceleracionMax; reducir (o ir hacia 0) usa desaceleracionMax, que es mayor.
         * Si el comando cambia de sentido, primero frena hasta 0.
         */
        limitarCambio(actual, deseado, dtSeg, a) {
            if (actual !== 0 && Math.sign(deseado) !== Math.sign(actual)) {
                const restante = Math.abs(actual) - a.desaceleracionMax * dtSeg;
                return restante > 0 ? Math.sign(actual) * restante : 0;
            }
            const max = (Math.abs(deseado) > Math.abs(actual) ? a.aceleracionMax : a.desaceleracionMax) * dtSeg;
            return actual + limitar(deseado - actual, -max, max);
        },

        /** 1 mientras la detección es reciente; decae linealmente a 0 cuando se atrasa. */
        factorVencimiento(edadMs, a) {
            if (edadMs <= a.vencimientoComandoMs) return 1;
            if (a.decaimientoMs <= 0) return 0;
            return limitar(1 - (edadMs - a.vencimientoComandoMs) / a.decaimientoMs, 0, 1);
        },
    };

    // ================================================================
    // Control real (puro): lo que de verdad se le manda al dron
    // ================================================================
    /**
     * Pasa el comando del seguidor por los límites del control real.
     * Sin objetivo (buscando, confirmando o perdido) o "perdiendo" (no lo vio en el último análisis) → todo en 0:
     * el dron queda quieto (rc 0 0 0 0). Solo 'siguiendo' lo mueve.
     * Nunca roll. Por debajo de la zona muerta, 0.
     * @returns {{lr:number, fb:number, ud:number, yaw:number}}
     */
    function comandoControlReal(cmd, estado, lim = LIMITES_CONTROL_REAL, escala = 1) {
        const conObjetivo = estado === 'siguiendo';
        // escala (0 a 1) solo achica los límites (celular lento: factorVelocidad); nunca los agranda
        const e = Number.isFinite(escala) ? limitar(escala, 0, 1) : 1;
        const eje = (v, max) => {
            if (!conObjetivo || !Number.isFinite(v)) return 0;
            const x = limitar(v, -max * e, max * e);
            return Math.abs(x) < lim.zonaMuerta ? 0 : x;
        };
        return { lr: 0, fb: eje(cmd?.fb, lim.fb), ud: eje(cmd?.ud, lim.ud), yaw: eje(cmd?.yaw, lim.yaw) };
    }

    /**
     * Con un celular lento el dron se mueve más despacio: con fpsPlenoReal detecciones por segundo o más, 1;
     * entre fpsMinReal y fpsPlenoReal, proporcional (a 3 por segundo, 0,75 de los límites); con menos, 0
     * (igual no se cumplen las condiciones).
     */
    function factorVelocidad(fps, a) {
        if (!(fps >= a.fpsMinReal)) return 0;
        return fps >= a.fpsPlenoReal ? 1 : limitar(fps / a.fpsPlenoReal, 0, 1);
    }

    /** Texto del comando como lo recibe el Tello: "rc roll pitch throttle yaw" (de -100 a 100). */
    function textoRc(e) {
        const r = v => Math.round((Number(v) || 0) * 100) + 0; // + 0 evita "-0"
        return `rc ${r(e.lr)} ${r(e.fb)} ${r(e.ud)} ${r(e.yaw)}`;
    }

    // ================================================================
    // Selector de objetivo (puro), con las reglas de RAC
    // Qué se busca (meta): {tipo:'persona'} | {tipo:'mano'} | {tipo:'clase', clase:'bottle'} | {tipo:'mio', nombre:'Taza'}
    //  - 'mano' (objeto en la mano, CUALQUIER objeto): se confirma un objeto que alguien tiene en la mano (los
    //    candidatos marcados `enMano` por la pose, dron-manos.js; sin pose, objetosEnMano). Una vez fijado se lo sigue
    //    con lo que le pase el orquestador (plantilla y COCO de cualquier clase) y su huella (MobileNet,
    //    recordarHuella); si se pierde, se lo retoma por el parecido. El nombre es el de COCO solo con 80 % y la
    //    misma clase varias veces seguidas (claseMano); si no, "Objeto desconocido".
    // Estados: 'buscando' → 'confirmando' (n/3) → 'siguiendo' <-> 'perdiendo' → 'perdido' → (retoma) 'siguiendo'
    // Reglas (decisiones de Luciano del 10/12; antes: 8 seguidas de 75 %, perdido con 3 de 5 y sin retomar pasados 5 s):
    //  - Una detección CUENTA si su confianza es de 75 % o más (en "Mis objetos", el parecido con las fotos; en
    //    "Objeto en la mano", 50 %: COCO ve con poca confianza a los objetos tapados por la mano).
    //  - Confirma con 1 detección de 85 % o más, o con 3 seguidas que cuentan, del mismo candidato. En "Mis
    //    objetos" y "Objeto en la mano", con 85 % hacen falta 2 (el parecido con las fotos y un objeto en la mano
    //    se equivocan más que una persona de COCO); en "Objeto en la mano", por debajo de 85 %, 4 seguidas.
    //  - Siguiendo, una falla (no aparece o no cuenta) lo pone en 'perdiendo': el dron frena (rc 0 0 0 0) pero el
    //    objetivo no se suelta. Perdido solo si falló en la mayoría de los últimos análisis (3 de 5) Y pasaron 2 s
    //    sin verlo: fallar 1 o 2 análisis seguidos no lo pierde.
    //  - Perdido: el dron queda quieto y lo retoma SOLO, con 2 detecciones seguidas (o 1 de 85 %), sin tocar nada:
    //    si hay una sola persona (u objeto de esa clase), es esa; si hay varias, la más parecida (posición y tamaño)
    //    a la última que seguía, pero los primeros 5 s solo una cerca de donde estaba (en 5 s nadie se aleja mucho:
    //    así no se pasa a otra persona que está al lado justo cuando la tapan). En "Mis objetos" y en el objeto en
    //    la mano ya confirmado se lo busca en cualquier lugar por el parecido.
    //  - Tocar un recuadro (sembrar) elige ese candidato.
    // ================================================================
    class Selector {
        constructor(ajustes, meta = { tipo: 'persona' }) {
            this.a = ajustes;
            this.meta = meta;
            this.estado = 'buscando';
            this.objetivo = null;          // {cx, cy, w, h, tipo, conf, ref:{cara, cuerpo}, vx, vy, t, sim?}
            this.ultimaVista = 0;
            this.perdidoDesde = 0;
            this.ultimaPosicion = null;
            this.confirmaciones = 0;       // detecciones seguidas que cuentan (para "Confirmando n/8")
            this.semilla = null;           // punto tocado {x, y}
            this.coincidencias = 0;        // "Mis objetos": candidatos parecidos en el último cuadro
            this.noEncuentra = false;      // "Mis objetos": sin nada parecido durante avisoNoEncuentraMs
            this._previo = null;
            this._tPrevio = 0;
            this._ventana = [];
            this._perdido = false;
            this._ultimaVerificacion = 0;
            this._tSinCoincidencia = null;
            this.claseMano = null;         // "Objeto en la mano": la clase segura (80 % varias veces); null = desconocido
            this.fijado = false;           // "Objeto en la mano": ya se eligió el objeto (confirmado o tocado)
            this.metodo = null;            // cómo se lo encontró: 'mano' (solo, por la mano) o 'tocado'
            this.historialNombre = [];     // últimas detecciones de COCO del objeto {clase, score} (para el nombre)
            this.huellasMano = [];         // y sus huellas (como mucho 5)
            this.candidatoFijado = null;   // el candidato con el que se confirmó (para sacarle la huella)
            this._altas = 0;               // detecciones seguidas de alta confianza (85 % o más) del mismo candidato
            this.confirmadas = 0;          // veces que confirmó un objetivo (sin contar las que lo retomó)
            this.retomadas = 0;            // veces que lo retomó solo después de perderlo
            /** Con un celular lento la tolerancia por tiempo crece (la pone el orquestador: ~3 análisis) */
            this.toleranciaMinMs = 0;
        }

        /** Nombre del objetivo para mostrar. */
        get nombre() {
            if (this.meta.tipo === 'mio') return this.meta.nombre;
            if (this.meta.tipo === 'mano') {
                if (!this.fijado) return 'Objeto en la mano';
                return this.claseMano ? `${nombreEspanol(this.claseMano)} en la mano` : 'Objeto desconocido';
            }
            if (this.meta.tipo === 'clase') return nombreEspanol(this.meta.clase);
            return 'Persona';
        }

        _coincide(c) {
            if (this.meta.tipo === 'persona') return c.clase === 'person';
            if (this.meta.tipo === 'clase') return c.clase === this.meta.clase;
            if (this.meta.tipo === 'mano') return c.tipo === 'objeto';
            return true; // "Mis objetos": cualquier clase; decide el parecido
        }

        /** "Objeto en la mano" ya confirmado y con huella: se lo reconoce por el parecido con lo que se vio. */
        get _manoConHuella() {
            return this.meta.tipo === 'mano' && this.fijado && this.huellasMano.length > 0;
        }

        /**
         * "Objeto en la mano": anota lo que dijo COCO del objeto (clase null = no lo vio). El nombre queda cuando
         * hay 3 seguidas de la misma clase con 80 % o más; una vez nombrado, no cambia.
         */
        anotarNombre(clase, score) {
            if (this.meta.tipo !== 'mano') return;
            this.historialNombre.push({ clase: clase && clase !== 'objeto' ? clase : null, score: score || 0 });
            if (this.historialNombre.length > 6) this.historialNombre.shift();
            if (!this.claseMano && Manos) this.claseMano = Manos.claseSegura(this.historialNombre);
        }

        /** Guarda una huella del objeto en la mano (la primera al confirmarlo; después, otras vistas, hasta 5). */
        recordarHuella(h) {
            if (!h || this.meta.tipo !== 'mano') return;
            this.huellasMano.push(h);
            if (this.huellasMano.length > 5) this.huellasMano.splice(1, 1); // la primera (la confirmada) queda siempre
        }

        /** Confianza que se usa para las reglas (en "Mis objetos", el parecido; null si no se comparó). */
        _conf(c) {
            if (this.meta.tipo === 'mio') return typeof c.sim === 'number' ? c.sim : null;
            return c.conf;
        }

        /** Confianza mínima para que una detección cuente (en "Mis objetos" se mira el parecido aparte). */
        get _umbralCuenta() {
            return this.meta.tipo === 'mano' ? this.a.manoUmbral : this.a.confirmacionUmbral;
        }

        /** Confianza mínima para que un candidato se tenga en cuenta. */
        get _umbralMinimo() {
            if (this.meta.tipo === 'mano') return this.fijado ? MANO_COCO_MIN : Math.min(this.a.umbralConfianza, this.a.manoUmbral);
            return this.a.umbralConfianza;
        }

        /** Detecciones seguidas (entre 75 % y 85 %) para confirmar: lo que se muestra como "n/3". */
        get confirmacionNecesaria() {
            const normal = this.meta.tipo === 'mano' && !this.fijado ? this.a.manoVentana : this.a.confirmacionVentana;
            return this._perdido ? Math.min(this.a.retomarVentana, normal) : normal;
        }

        /** Detecciones seguidas de alta confianza para confirmar (Mis objetos y objeto en la mano: como mínimo 2). */
        get _altasNecesarias() {
            const n = this.a.confirmacionAltaVentana;
            return this.meta.tipo === 'mio' || this.meta.tipo === 'mano' ? Math.max(2, n) : n;
        }

        /** true si lo está buscando para retomarlo (después de perderlo, sin que se lo eligiera de nuevo). */
        get retomando() {
            return this._perdido;
        }

        _tolerancia() {
            return Math.max(this.a.toleranciaPerdidaMs, this.toleranciaMinMs || 0);
        }

        _validos(candidatos) {
            const todos = candidatos.filter(c => c.w > 0 && c.h > 0).map(normalizarCandidato);
            let validos = todos.filter(c => this._coincide(c) && (this.meta.tipo === 'mio' || c.conf >= this._umbralMinimo));
            if (this.meta.tipo === 'mano' && !this.fijado) {
                // Antes de confirmar: solo los objetos que alguien tiene en la mano (los marcó la pose o, sin pose,
                // la regla de los recuadros de COCO)
                if (todos.some(c => 'enMano' in c)) validos = validos.filter(c => c.enMano);
                else {
                    const enMano = new Set(objetosEnMano(todos, this.a).map(r => r.objeto));
                    validos = validos.filter(c => enMano.has(c));
                }
            }
            return validos;
        }

        _tamanoOk(c) {
            if (this.meta.tipo === 'mio' || this.meta.tipo === 'mano') return true;
            return c.tipo === 'cara' ? c.h >= this.a.alturaMinimaCara : c.h >= this.a.alturaMinimaFijar;
        }

        /** Costo de asociar un candidato a una referencia: cara con cara, cuerpo con cuerpo o cara con cuerpo. */
        _costo(ref, c) {
            if (ref.cara && c.cara) return costoCajas(ref.cara, c.cara, 0.05);
            if (ref.cuerpo && c.cuerpo) return costoCajas(ref.cuerpo, c.cuerpo);
            if (ref.cara && c.cuerpo) return costoCaraCuerpo(ref.cara, c.cuerpo);
            if (ref.cuerpo && c.cara) return costoCaraCuerpo(c.cara, ref.cuerpo);
            return Infinity;
        }

        _mejor(ref, candidatos, costoMax) {
            let mejor = null;
            let costoMin = Infinity;
            for (const c of candidatos) {
                const costo = this._costo(ref, c);
                if (costo < costoMin) { costoMin = costo; mejor = c; }
            }
            return costoMin <= costoMax ? mejor : null;
        }

        /** Elige el candidato tocado: el más chico que contiene el punto o, si no, el más cercano (hasta 0,15). */
        static enPunto(candidatos, p) {
            const contiene = b => b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
            const adentro = candidatos.filter(c => contiene(c) || contiene(c.cara) || contiene(c.cuerpo));
            if (adentro.length) return adentro.reduce((m, c) => (c.w * c.h < m.w * m.h ? c : m));
            let mejor = null;
            let dMin = 0.15;
            for (const c of candidatos) {
                const d = Math.hypot(c.x + c.w / 2 - p.x, c.y + c.h / 2 - p.y);
                if (d < dMin) { dMin = d; mejor = c; }
            }
            return mejor;
        }

        /** Tocaron un recuadro: se empieza a confirmar ese (olvida el objetivo anterior). */
        /**
         * Tocaron un objeto con "Objeto en la mano": queda elegido en el acto (no hay nada que confirmar: puede ser
         * algo que COCO no conoce). El orquestador le saca la plantilla y la huella en el próximo análisis.
         * @param {{x,y,w,h, clase?:string, score?:number}} b recuadro normalizado
         */
        fijarTocado(b, t) {
            const c = normalizarCandidato({ ...b, clase: b.clase || 'objeto', score: Math.max(b.score || 0, 0.99), tipo: 'objeto' });
            this.semilla = null;
            this._perdido = false;
            this.historialNombre = [];
            this.claseMano = null;
            this.huellasMano = [];
            this.fijado = true;
            this.metodo = 'tocado';
            if (b.clase && b.clase !== 'objeto') this.anotarNombre(b.clase, b.score);
            this._fijar(c, t, null, 0);
        }

        sembrar(punto) {
            this.semilla = punto;
            this.estado = 'buscando';
            this.objetivo = null;
            this.ultimaPosicion = null;
            this._perdido = false;
            this._altas = 0;
            this._ventana = [];
            this._reiniciarConfirmacion();
        }

        _reiniciarConfirmacion() {
            this.confirmaciones = 0;
            this._altas = 0;
            this._previo = null;
        }

        /** Revisa la tolerancia de pérdida por tiempo (también entre detecciones, por ejemplo si el análisis se traba). */
        revisarTiempo(t) {
            if ((this.estado === 'siguiendo' || this.estado === 'perdiendo') && t - this.ultimaVista > this._tolerancia()) {
                this._perder(t);
            }
        }

        /**
         * Procesa las detecciones de un cuadro.
         * @param {Array} candidatos (ver combinarPersonas; también sirven {clase, score, x, y, w, h})
         * @param {number} t tiempo en ms
         */
        actualizar(candidatos, t) {
            const validos = this._validos(candidatos);
            if (this.estado === 'siguiendo' || this.estado === 'perdiendo') this._seguir(validos, t);
            else this._buscar(validos, t);
        }

        /** Retomar por posición (persona u objeto de una clase): no en "Mis objetos" ni con la huella del objeto en la mano. */
        get _retomaPorPosicion() {
            return this._perdido && !!this.ultimaPosicion && this.meta.tipo !== 'mio' && !this._manoConHuella;
        }

        /**
         * Perdido, con varias personas (u objetos de la clase) en la imagen: los primeros ventanaReadquisicionMs solo
         * las que están cerca de donde estaba (el doble de lo que se acepta siguiendo); después, todas. Con una sola,
         * es esa, esté donde esté.
         */
        _paraRetomar(cuentan, t) {
            if (cuentan.length <= 1 || t - this.perdidoDesde > this.a.ventanaReadquisicionMs) return cuentan;
            return cuentan.filter(c => this._costo(this.ultimaPosicion.ref, c) <= 2 * this.a.costoMaxAsociacion);
        }

        /** La más parecida a la última que seguía: posición y tamaño (cara con cara, cuerpo con cuerpo). */
        _masParecido(cuentan) {
            const ref = this.ultimaPosicion.ref;
            return cuentan.reduce((m, c) => (this._costo(ref, c) < this._costo(ref, m) ? c : m));
        }

        _buscar(validos, t) {
            const elegibles = validos.filter(c => this._tamanoOk(c));
            // El objeto en la mano ya fijado (y perdido): cuenta lo que se le parece, de cualquier clase y aunque
            // COCO lo vea con poca confianza (un control remoto que COCO llama "celular" con 64 %)
            let cuentan = this._manoConHuella
                ? elegibles.filter(c => typeof c.sim === 'number' && c.sim >= this.a.manoRetomarHuella)
                : elegibles.filter(c => (this._conf(c) ?? -1) >= (this.meta.tipo === 'mio' ? this.a.confirmacionUmbral : this._umbralCuenta));
            if (this._retomaPorPosicion) cuentan = this._paraRetomar(cuentan, t);

            if (this.meta.tipo === 'mio') {
                this.coincidencias = cuentan.length;
                if (!cuentan.length) {
                    if (this._tSinCoincidencia === null) this._tSinCoincidencia = t;
                    this.noEncuentra = t - this._tSinCoincidencia >= this.a.avisoNoEncuentraMs;
                } else {
                    this._tSinCoincidencia = null;
                    this.noEncuentra = false;
                }
            }

            const sinCandidato = () => {
                this._reiniciarConfirmacion();
                this.estado = this._perdido ? 'perdido' : 'buscando';
            };
            if (!cuentan.length) { sinCandidato(); return; }

            let c = null;
            if (this._previo) c = this._mejor(this._previo, cuentan, this.a.costoMaxAsociacion);
            if (!c && this.semilla) c = Selector.enPunto(cuentan, this.semilla);
            if (!c && !this.semilla) c = this._retomaPorPosicion ? this._masParecido(cuentan) : this._preferido(cuentan);
            if (!c) { sinCandidato(); return; }

            const mismo = this._previo && this._costo(this._previo, c) <= this.a.costoMaxAsociacion;
            if (this.meta.tipo === 'mano' && !this.fijado) {
                if (!mismo) this.historialNombre = [];
                this.anotarNombre(c.cocoClase ?? (c.fuente ? null : c.clase), c.cocoScore ?? c.conf);
            }
            this.confirmaciones = mismo ? this.confirmaciones + 1 : 1;
            const alta = (this._conf(c) ?? 0) >= this.a.confirmacionAlta;
            this._altas = alta ? (mismo ? this._altas + 1 : 1) : 0;
            const previo = this._previo;
            const dt = mismo ? (t - this._tPrevio) / 1000 : 0;
            this._previo = c;
            this._tPrevio = t;
            if (this._altas >= this._altasNecesarias || this.confirmaciones >= this.confirmacionNecesaria) this._fijar(c, t, previo, dt);
            else this.estado = 'confirmando';
        }

        /** Sin elección del usuario: la persona u objeto más grande (más cerca), con premio por estar centrado; en "Mis objetos", el más parecido. */
        _preferido(cuentan) {
            if (this.meta.tipo === 'mio') return cuentan.reduce((m, v) => (v.sim > m.sim ? v : m));
            // Para comparar caras con cuerpos, una cara vale como un cuerpo ~7 veces más alto
            const alto = v => (v.tipo === 'cara' ? v.h * 7 : v.h);
            const puntaje = v => alto(v) * (1 - 0.5 * Math.min(1, Math.abs(v.cx - 0.5) / 0.5));
            return cuentan.reduce((m, v) => (puntaje(v) > puntaje(m) ? v : m));
        }

        _fijar(c, t, previo, dt) {
            if (this._perdido) this.retomadas++;
            else this.confirmadas++;
            if (this.meta.tipo === 'mano' && !this.fijado) {
                this.fijado = true;
                this.metodo = this.metodo || 'mano';
            }
            this.candidatoFijado = c;
            const vx = previo && dt > 0 && previo.tipo === c.tipo ? (c.cx - previo.cx) / dt : 0;
            const vy = previo && dt > 0 && previo.tipo === c.tipo ? (c.cy - previo.cy) / dt : 0;
            this.objetivo = {
                cx: c.cx, cy: c.cy, w: c.w, h: c.h, tipo: c.tipo, clase: c.clase, conf: this._conf(c) ?? c.conf,
                ref: { cara: c.cara, cuerpo: c.cuerpo }, vx, vy, t, sim: c.sim,
            };
            this.ultimaVista = t;
            this._ultimaVerificacion = t;
            this._ventana = [];
            this.estado = 'siguiendo';
            this.semilla = null;
            this._perdido = false;
            this._reiniciarConfirmacion();
        }

        _seguir(validos, t) {
            // Objeto en la mano: lo que encontró la plantilla ya es el mismo objeto (aunque se haya movido mucho)
            const c = (this.meta.tipo === 'mano' && validos.find(v => v.fuente === 'plantilla'))
                || this._mejor(this._prevista(t), validos, this.a.costoMaxAsociacion);
            let acierto;
            if (this.meta.tipo === 'mio') {
                // Entre re-verificaciones se lo sigue por posición; cuando se lo compara, cuenta el parecido
                acierto = !!c;
                if (c && typeof c.sim === 'number') {
                    this._ultimaVerificacion = t;
                    acierto = c.sim >= this.a.confirmacionUmbral;
                }
                this.coincidencias = acierto ? 1 : 0;
            } else if (this.meta.tipo === 'mano') {
                // Con la confianza del objeto en la mano (50 %) y, cuando se lo compara (~1 s), que se parezca a lo confirmado
                acierto = !!c && c.conf >= this.a.manoUmbral;
                if (c && typeof c.sim === 'number') {
                    this._ultimaVerificacion = t;
                    acierto = acierto && c.sim >= this.a.manoSeguirHuella;
                }
                if (acierto && (c.cocoClase || (!c.fuente && c.clase !== 'objeto'))) this.anotarNombre(c.cocoClase || c.clase, c.cocoScore ?? c.conf);
            } else {
                acierto = !!c && c.conf >= this.a.confirmacionUmbral;
            }
            this._ventana.push(acierto);
            if (this._ventana.length > this.a.perdidaVentana) this._ventana.shift();
            if (acierto) {
                this._actualizarObjetivo(c, t);
                this.ultimaVista = t;
                this.estado = 'siguiendo';
            } else {
                this.estado = 'perdiendo'; // el dron frena, pero el objetivo no se suelta
            }
            // Perdido: falló en la mayoría de los últimos análisis Y hace un rato que no lo ve
            const fallas = this._ventana.filter(x => !x).length;
            if (fallas >= this.a.perdidaMinimo && t - this.ultimaVista >= this._tolerancia()) this._perder(t);
        }

        _perder(t) {
            this.estado = 'perdido';
            this.perdidoDesde = t;
            this.ultimaPosicion = this.objetivo;
            this.objetivo = null;
            this._ventana = [];
            this._perdido = true;
            this._tSinCoincidencia = t;
            this._reiniciarConfirmacion();
        }

        /** Posición prevista del objetivo en t (extrapolación limitada a 1 s). */
        _prevista(t) {
            const ob = this.objetivo;
            const dt = Math.min(Math.max(0, (t - ob.t) / 1000), 1);
            const dx = ob.vx * dt;
            const dy = ob.vy * dt;
            return { cara: mover(ob.ref.cara, dx, dy), cuerpo: mover(ob.ref.cuerpo, dx, dy) };
        }

        /** Suaviza el objetivo con la detección asociada `c`. Si cambia de cara a cuerpo (o al revés), arranca de nuevo. */
        _actualizarObjetivo(c, t) {
            const ob = this.objetivo;
            const dt = Math.max(0, (t - ob.t) / 1000);
            const mismoTipo = ob.tipo === c.tipo;
            const ap = mismoTipo ? this.a.suavizadoPosicion : 1;
            const at = mismoTipo ? this.a.suavizadoTamano : 1;
            const refPrevia = ob.tipo === 'cara' ? ob.ref.cara : ob.ref.cuerpo;
            const vxInst = mismoTipo && dt > 0 && refPrevia ? (c.cx - refPrevia.cx) / dt : ob.vx;
            const vyInst = mismoTipo && dt > 0 && refPrevia ? (c.cy - refPrevia.cy) / dt : ob.vy;
            this.objetivo = {
                cx: ob.cx + ap * (c.cx - ob.cx),
                cy: ob.cy + ap * (c.cy - ob.cy),
                w: ob.w + at * (c.w - ob.w),
                h: ob.h + at * (c.h - ob.h),
                tipo: c.tipo,
                clase: c.clase,
                conf: this._conf(c) ?? ob.conf,
                ref: { cara: c.cara, cuerpo: c.cuerpo },
                vx: 0.5 * ob.vx + 0.5 * vxInst,
                vy: 0.5 * ob.vy + 0.5 * vyInst,
                t,
                sim: typeof c.sim === 'number' ? c.sim : ob.sim,
            };
        }

        /**
         * "Mis objetos" (y el objeto en la mano ya confirmado): qué candidatos hay que comparar con las huellas
         * en este cuadro (índices de `candidatos`).
         * Buscando: los 3 de más confianza. Siguiendo: el asociado al objetivo, si pasó ~1 s de la última vez.
         */
        aVerificar(candidatos, t) {
            if (this.meta.tipo === 'mano' && !this._manoConHuella) return []; // todavía no hay con qué comparar
            const validos = candidatos
                .map((c, i) => ({ ...normalizarCandidato(c), i }))
                .filter(c => c.conf >= this._umbralMinimo && c.w > 0 && c.h > 0)
                .filter(c => this.meta.tipo !== 'mano' || c.tipo === 'objeto');
            if (this.estado === 'siguiendo' || this.estado === 'perdiendo') {
                if (t - this._ultimaVerificacion < this.a.reverificarMs) return [];
                const c = (this.meta.tipo === 'mano' && validos.find(v => v.fuente === 'plantilla'))
                    || this._mejor(this._prevista(t), validos, this.a.costoMaxAsociacion);
                return c ? [c.i] : [];
            }
            // Buscando: los de más confianza (en el objeto en la mano, primero lo que encontró la plantilla)
            const orden = c => (c.fuente === 'plantilla' ? 2 : c.conf);
            return validos.sort((x, y) => orden(y) - orden(x)).slice(0, this.a.maxComparar + (this.meta.tipo === 'mano' ? 1 : 0)).map(c => c.i);
        }
    }

    // ================================================================
    // Seguidor (puro): selector + controlador + vencimiento + aceleración gradual
    // ================================================================
    class Seguidor {
        /** @param {Object} ajustes @param {Selector} [selector] por defecto, el de personas */
        constructor(ajustes, selector = null) {
            this.a = ajustes;
            this.selector = selector || new Selector(ajustes);
            this.comando = { yaw: 0, ud: 0, fb: 0 };
            this._tUltimoTick = null;
        }

        get estado() { return this.selector.estado; }

        procesarDeteccion(candidatos, t) {
            this.selector.actualizar(candidatos, t);
        }

        /**
         * Paso del bucle de control (15 Hz). Devuelve el comando a aplicar.
         * @param {number} t tiempo en ms
         */
        tickControl(t) {
            this.selector.revisarTiempo(t);
            const s = this.selector;
            let deseado = { yaw: 0, ud: 0, fb: 0 };
            // Solo siguiendo: "perdiendo" (no lo vio en el último análisis) frena, sin soltar el objetivo
            if (s.estado === 'siguiendo' && s.objetivo) {
                const f = Controlador.factorVencimiento(t - s.ultimaVista, this.a);
                const c = Controlador.comandoDeseado(s.objetivo, this.a);
                deseado = { yaw: c.yaw * f, ud: c.ud * f, fb: c.fb * f };
            }
            const dt = this._tUltimoTick === null ? 0 : Math.max(0, (t - this._tUltimoTick) / 1000);
            this._tUltimoTick = t;
            for (const eje of ['yaw', 'ud', 'fb']) {
                this.comando[eje] = Controlador.limitarCambio(this.comando[eje], deseado[eje], dt, this.a);
            }
            // Sin objetivo, el comando es 0 en el acto (no decae de a poco): el dron queda quieto
            if (s.estado !== 'siguiendo' && s.estado !== 'perdiendo') this.comando = { yaw: 0, ud: 0, fb: 0 };
            return { comando: { ...this.comando }, estado: s.estado };
        }
    }

    // ================================================================
    // Condiciones para el control real (pura)
    // ================================================================
    /**
     * ¿Se puede mover el dron? motivos: lo que falta, en palabras. lento: falla solo por la velocidad del análisis
     * (se está calentando, el celular no usa la placa de video o hay pocas detecciones por segundo): la cabina
     * muestra "Analizando…" y el dron queda quieto hasta que se recupere.
     * @returns {{ok:boolean, motivos:string[], lento:boolean}}
     */
    function condicionesControlReal(e, a) {
        const motivos = [];
        if (!e.enVuelo) motivos.push('el dron no está en vuelo');
        if (e.alturaCm === null || e.alturaCm === undefined) motivos.push('no se conoce la altura');
        else if (e.alturaCm < a.alturaMinCm) motivos.push(`altura menor a ${a.alturaMinCm} cm`);
        else if (e.alturaCm > a.alturaMaxCm) motivos.push(`altura mayor a ${a.alturaMaxCm} cm`);
        if (e.bateria === null || e.bateria === undefined || e.bateria < a.bateriaMin) motivos.push(`batería menor a ${a.bateriaMin} %`);
        if (!e.telemetriaOk) motivos.push('no llegan datos del dron');
        // Sin tecnicismos (se muestran en la cabina): el detalle (backend, FPS) está en el panel del modo técnico
        const deVelocidad = [];
        if (e.backend !== 'webgl') deVelocidad.push('este celular no puede analizar la imagen rápido');
        else if (e.calentando) deVelocidad.push('se está preparando el análisis de la imagen');
        else if (!(e.fps >= a.fpsMinReal)) deVelocidad.push('la imagen se analiza muy lento');
        return { ok: motivos.length + deVelocidad.length === 0, motivos: [...motivos, ...deVelocidad], lento: deVelocidad.length > 0 };
    }

    /** Contexto del dron para probar sin dron (simularVuelo): en el aire, a 1,5 m, con batería y datos. */
    const CONTEXTO_EN_EL_AIRE = Object.freeze({ enVuelo: true, alturaCm: 150, bateria: 100, telemetriaOk: true });

    /**
     * Qué hace el seguimiento de la cabina en cada paso de control (pura, se prueba en Node).
     * - En el piso: 'piso' (solo marca el objetivo, no manda nada).
     * - En vuelo, con conexión, sin despegue ni aterrizaje en curso y con las condiciones: 'mandar'.
     * - Si faltan las condiciones (análisis lento, altura, batería): el seguimiento SIGUE ACTIVO y el dron queda
     *   quieto (rc 0 0 0 0): 'quieto' si lo estaba moviendo (frena), 'esperar' si todavía no. Cuando se
     *   cumplen otra vez, vuelve a 'mandar' solo. lento: true si falta solo velocidad ("Analizando…").
     * - 'detener' solo si ya no se puede volar con él: aterrizó, se cortó la conexión (failsafe) o hay una
     *   maniobra en curso. Lo demás que lo apaga lo hace la cabina: Detener, Aterrizar, EMERGENCIA, los botones.
     * @param {{enVuelo:boolean, conexionOk:boolean, maniobra:boolean, condiciones:{ok:boolean, motivos:string[], lento?:boolean}, mandando:boolean}} e
     * @returns {{accion:'piso'|'esperar'|'quieto'|'mandar'|'detener', motivo:string, lento:boolean}}
     */
    function decidirSeguimiento({ enVuelo, conexionOk, maniobra, condiciones, mandando }) {
        let motivo = '';
        if (!enVuelo) motivo = mandando ? 'el dron ya no está en vuelo' : '';
        else if (!conexionOk) motivo = 'se cortó la conexión con el dron';
        else if (maniobra) motivo = 'el dron está despegando o aterrizando';
        if (!enVuelo && !mandando) return { accion: 'piso', motivo, lento: false };
        if (motivo) return { accion: mandando ? 'detener' : 'esperar', motivo, lento: false };
        if (!condiciones?.ok) {
            return {
                accion: mandando ? 'quieto' : 'esperar',
                motivo: condiciones?.motivos?.[0] || 'no se cumplen las condiciones',
                lento: !!condiciones?.lento,
            };
        }
        return { accion: 'mandar', motivo: '', lento: false };
    }

    // ================================================================
    // Diagnóstico (puro): qué falla, en palabras
    // ================================================================
    /**
     * Arma el resultado del diagnóstico a partir de lo medido.
     * @param {Object} d
     *  imagenOk, congelada, brillo, backend, float32,
     *  pruebaPersona, pruebaCara (puntajes con la foto de prueba, WebGL), pruebaPersonaCpu (o null si no se probó),
     *  personaCuadro, caraCuadro, altoPersonaCuadro (lo mejor del cuadro actual), ms (por análisis)
     * @returns {{items:Array<{ok:boolean|null, titulo:string, detalle:string}>, conclusion:string}}
     */
    function conclusionDiagnostico(d, a = AJUSTES_POR_DEFECTO) {
        const pc = v => `${Math.round((v || 0) * 100)} %`;
        const items = [];
        const add = (ok, titulo, detalle) => items.push({ ok, titulo, detalle });

        add(!!d.imagenOk, 'Llega imagen', d.imagenOk ? 'La cámara manda imagen.' : 'No llega imagen de la cámara o del dron.');
        if (d.imagenOk) {
            add(!d.congelada, 'La imagen se mueve', d.congelada ? 'La imagen no cambia: el video está congelado.' : 'Llegan cuadros nuevos.');
            const oscura = d.brillo !== null && d.brillo !== undefined && d.brillo < 15;
            add(!oscura, 'Brillo', oscura ? `La imagen está casi negra (brillo ${d.brillo} de 255).` : `Brillo ${d.brillo ?? '?'} de 255.`);
        }
        const gpu = d.backend === 'webgl';
        add(gpu ? true : false, 'Placa de video',
            gpu ? `Usa la placa de video (WebGL)${d.float32 === false ? ', con precisión reducida (float16)' : ''}.`
                : `No usa la placa de video (usa ${d.backend || 'nada'}): va a ser muy lento.`);
        const modeloOk = d.pruebaPersona >= a.umbralConfianza;
        add(modeloOk, 'Foto de prueba',
            `Con una foto conocida encuentra persona ${pc(d.pruebaPersona)} y cara ${pc(d.pruebaCara)}` +
            (d.pruebaPersonaCpu !== null && d.pruebaPersonaCpu !== undefined ? ` (con el procesador: persona ${pc(d.pruebaPersonaCpu)})` : '') + '.');
        if (d.imagenOk) {
            const cuenta = Math.max(d.personaCuadro || 0, d.caraCuadro || 0);
            add(cuenta >= a.confirmacionUmbral, 'Persona en la imagen',
                cuenta > 0 ? `En la imagen actual: persona ${pc(d.personaCuadro)}, cara ${pc(d.caraCuadro)} (para seguir hace falta ${pc(a.confirmacionUmbral)}).`
                    : 'En la imagen actual no encuentra ninguna persona ni cara.');
        }
        if (d.ms) {
            const fps = 1000 / d.ms;
            add(fps >= a.fpsMinReal, 'Velocidad', `${Math.round(d.ms)} ms por análisis (unas ${Math.round(fps * 10) / 10} por segundo).`);
        }

        // Conclusión: la primera causa, en orden
        let conclusion;
        if (!d.imagenOk) conclusion = 'No llega imagen: revisá el permiso de la cámara o la conexión del video del dron.';
        else if (d.congelada) conclusion = 'El video está congelado: el detector analiza siempre la misma imagen.';
        else if (d.brillo !== null && d.brillo !== undefined && d.brillo < 15) conclusion = 'Al detector le llega una imagen negra: revisá la cámara o la luz.';
        else if (!modeloOk && d.pruebaPersonaCpu >= a.umbralConfianza) conclusion = 'La placa de video de este celular calcula mal: con el procesador la foto de prueba sí da bien. Copiá este diagnóstico y mandalo al grupo.';
        else if (!modeloOk) conclusion = 'El detector no reconoce ni la foto de prueba: el modelo no cargó bien.';
        else if (!(Math.max(d.personaCuadro || 0, d.caraCuadro || 0) > 0)) conclusion = 'El detector anda (reconoce la foto de prueba), pero no ve a nadie en la imagen: apuntá a una persona de frente, con buena luz.';
        else if (Math.max(d.personaCuadro || 0, d.caraCuadro || 0) < a.confirmacionUmbral) conclusion = `Ve una persona, pero con poca confianza (hace falta ${pc(a.confirmacionUmbral)}): acercate, mirá a la cámara o mejorá la luz.`;
        else if (d.ms && 1000 / d.ms < a.fpsMinReal) conclusion = 'Todo anda, pero lento: en vuelo, el dron no va a poder seguir al objetivo.';
        else conclusion = `Todo anda: si igual queda buscando, quedate quieto unos segundos de frente a la cámara (necesita una detección de ${pc(a.confirmacionAlta)} o ${a.confirmacionVentana} seguidas de ${pc(a.confirmacionUmbral)}).`;
        return { items, conclusion };
    }

    // ================================================================
    // Marco de la imagen analizada (puro)
    // COCO-SSD reduce TODA imagen a 300×300 sin respetar la proporción. Una imagen vertical del celular
    // (9:16) le llegaba aplastada casi al doble y las personas bajaban mucho de confianza. Por eso:
    //  - vertical o cuadrada → se completa a un cuadrado con bordes negros a los costados;
    //  - entre 1:1 y 4:3 (el Tello es 4:3) → se usa tal cual;
    //  - más ancha que 4:3 → bordes arriba y abajo hasta 4:3.
    // Medido el 6/11 en la PC con fotos verticales: confianza 81 % → 95 % y 82 % → 87 %, sin perder personas.
    // ================================================================
    function marcoAnalisis(fw, fh, anchoMax) {
        const a = fw / fh;
        const t = limitar(a, 1, 4 / 3);                       // proporción del lienzo
        const cw = Math.max(1, Math.round(Math.min(anchoMax, Math.max(fw, fh * t))));
        const ch = Math.max(1, Math.round(cw / t));
        let dw = cw;
        let dh = ch;
        if (a < t) dw = Math.round(ch * a);                     // bordes a los costados
        else if (a > t) dh = Math.round(cw / a);                // bordes arriba y abajo
        return { cw, ch, dx: Math.round((cw - dw) / 2), dy: Math.round((ch - dh) / 2), dw, dh, bordes: dw !== cw || dh !== ch };
    }

    /** Pasa un recuadro del lienzo analizado (px) a coordenadas normalizadas de la imagen original, recortado a [0, 1]. */
    function recuadroEnFuente([bx, by, bw, bh], m) {
        const x0 = limitar((bx - m.dx) / m.dw, 0, 1);
        const y0 = limitar((by - m.dy) / m.dh, 0, 1);
        const x1 = limitar((bx + bw - m.dx) / m.dw, 0, 1);
        const y1 = limitar((by + bh - m.dy) / m.dh, 0, 1);
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }

    // ================================================================
    // Visión (navegador): COCO-SSD y BlazeFace sobre una imagen reducida
    // ================================================================
    // Flags de empaquetado de WebGL: guardan 4 valores por píxel de textura. En GPUs que no pueden escribir
    // texturas float32 (muchas Mali), TensorFlow usa float16 y el empaquetado suma error y fallas de algunos
    // drivers. El arreglo conocido es apagarlo (más lento, pero preciso). Solo se aplica en esas GPUs.
    const FLAGS_EMPAQUETADO = ['WEBGL_PACK', 'WEBGL_PACK_DEPTHWISECONV', 'WEBGL_PACK_BINARY_OPERATIONS', 'WEBGL_PACK_UNARY_OPERATIONS',
        'WEBGL_PACK_ARRAY_OPERATIONS', 'WEBGL_PACK_IMAGE_OPERATIONS', 'WEBGL_PACK_REDUCE', 'WEBGL_PACK_CLIP', 'WEBGL_PACK_NORMALIZATION',
        'WEBGL_LAZILY_UNPACK', 'WEBGL_CONV_IM2COL'];

    // Puntaje mínimo de lo que devuelve el detector: bajo, para mostrar TODO en la miniatura y en el diagnóstico.
    // Las reglas (75 %) se aplican después y no cambian.
    const PUNTAJE_MINIMO_CRUDO = 0.1;

    /**
     * Nombre de un candidato a objeto en la mano: el de COCO solo con 80 % o más; si no, "Objeto desconocido"
     * (un mouse que COCO ve como "celular" con 62 % no se llama "Celular").
     */
    function nombreEnMano(c) {
        if (c.fuente === 'desconocido') return 'Objeto desconocido';
        const clase = c.cocoClase || c.clase;
        const score = c.cocoScore ?? c.conf ?? c.score ?? 0;
        return clase && clase !== 'objeto' && score >= (Manos ? Manos.MANO.nombreMinimo : 0.8) ? nombreEspanol(clase) : 'Objeto desconocido';
    }

    /** Recuadro normalizado a la imagen original → [x, y, w, h] en píxeles del lienzo analizado (para la huella). */
    function bboxEnLienzo(b, m) {
        return [m.dx + b.x * m.dw, m.dy + b.y * m.dh, b.w * m.dw, b.h * m.dh];
    }

    /** Lo mismo como {x, y, w, h} (para la plantilla). */
    function bboxEnLienzoObj(b, m) {
        const [x, y, w, h] = bboxEnLienzo(b, m);
        return { x, y, w, h };
    }

    // ================================================================
    // Detección con COCO-SSD sin el paso final de la librería (11/12)
    // coco-ssd.min.js, en cada análisis: corre el grafo con un bucle de preprocesamiento (executeAsync), lee a la
    // CPU las 1917 × 90 puntuaciones (dataSync, bloquea la página), cambia el motor de WebGL a CPU y de vuelta, y
    // suprime los recuadros repetidos usando minScore TAMBIÉN como superposición máxima: con 0,1, cualquier objeto
    // que se superpusiera más de un 10 % con la persona (una botella en la mano, delante del cuerpo) se borraba.
    // Acá: el mismo modelo y el mismo preprocesamiento (achicar a 300 × 300 sin alinear esquinas, como el grafo),
    // pero se entra al grafo después del bucle (execute, sin esperas), la mejor clase de cada recuadro se calcula en
    // la placa de video (se leen 1917 × 2 números en vez de 1917 × 90) y los repetidos se suprimen por clase (50 %).
    // ================================================================
    const COCO_ENTRADA = 'Preprocessor/map/TensorArrayStack/TensorArrayGatherV3';
    /** Nombre de cada clase de COCO-SSD por su número (los huecos de COCO van en null). */
    const COCO_CLASES = Object.freeze([null, 'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat',
        'traffic light', 'fire hydrant', null, 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow',
        'elephant', 'bear', 'zebra', 'giraffe', null, 'backpack', 'umbrella', null, null, 'handbag', 'tie', 'suitcase', 'frisbee',
        'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket',
        'bottle', null, 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli',
        'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed', null, 'dining table', null, null,
        'toilet', null, 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink',
        'refrigerator', null, 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush']);
    const SUPERPOSICION_REPETIDOS = 0.5;

    /** Superposición (intersección sobre unión) de dos recuadros [ymin, xmin, ymax, xmax]. */
    function superposicion(a, b) {
        const iy = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
        const ix = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
        const inter = ix * iy;
        const union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
        return union > 0 ? inter / union : 0;
    }

    /**
     * Recuadros finales a partir de la salida del modelo (pura, se prueba en Node).
     * @param {ArrayLike<number>} puntajes mejor puntuación de cada recuadro (1917)
     * @param {ArrayLike<number>|null} clases índice (0 a 89) de su mejor clase; null = todos son personas
     * @param {ArrayLike<number>} cajas 1917 × 4: ymin, xmin, ymax, xmax normalizados
     * @param {number} ancho @param {number} alto tamaño de la imagen analizada (px)
     * @returns {Array<{bbox:number[], class:string, score:number}>} como coco-ssd: bbox = [x, y, ancho, alto] en px
     */
    function recuadrosCoco(puntajes, clases, cajas, ancho, alto, minScore = PUNTAJE_MINIMO_CRUDO, maxCajas = 20) {
        const orden = [];
        for (let i = 0; i < puntajes.length; i++) if (puntajes[i] >= minScore) orden.push(i);
        orden.sort((p, q) => puntajes[q] - puntajes[p]);
        const elegidos = [];
        const salida = [];
        for (const i of orden) {
            if (salida.length >= maxCajas) break;
            const clase = clases ? COCO_CLASES[clases[i] + 1] : 'person';
            if (!clase) continue;
            const c = [cajas[4 * i], cajas[4 * i + 1], cajas[4 * i + 2], cajas[4 * i + 3]];
            // Repetido: el mismo objeto (misma clase) superpuesto 50 % o más con uno de más puntaje
            if (elegidos.some(e => e.clase === clase && superposicion(e.c, c) >= SUPERPOSICION_REPETIDOS)) continue;
            elegidos.push({ clase, c });
            salida.push({ bbox: [c[1] * ancho, c[0] * alto, (c[3] - c[1]) * ancho, (c[2] - c[0]) * alto], class: clase, score: puntajes[i] });
        }
        return salida;
    }

    /**
     * Detección con COCO-SSD (ver arriba). soloPersonas: solo se lee la puntuación de "persona" ("Seguir persona").
     * @param {Object} detector el de cocoSsd.load() (usa su grafo, detector.model)
     * @returns {Promise<Array<{bbox:number[], class:string, score:number}>>}
     */
    async function detectarCoco(detector, imagen, { minScore = PUNTAJE_MINIMO_CRUDO, maxCajas = 20, soloPersonas = false } = {}) {
        const grafo = detector.model;
        const ancho = imagen.videoWidth || imagen.naturalWidth || imagen.width;
        const alto = imagen.videoHeight || imagen.naturalHeight || imagen.height;
        const tensores = tf.tidy(() => {
            const entrada = tf.image.resizeBilinear(tf.browser.fromPixels(imagen).toFloat().expandDims(0), [300, 300], false);
            const [puntajes, cajas] = grafo.execute({ [COCO_ENTRADA]: entrada }, grafo.outputNodes);
            const p = puntajes.squeeze([0]); // 1917 × 90
            return soloPersonas
                ? [p.slice([0, 0], [-1, 1]).reshape([-1]), null, cajas.reshape([-1])]
                : [p.max(1), p.argMax(1), cajas.reshape([-1])];
        });
        try {
            const [puntajes, clases, cajas] = await Promise.all(tensores.map(t => (t ? t.data() : null)));
            return recuadrosCoco(puntajes, clases, cajas, ancho, alto, minScore, maxCajas);
        } finally {
            tensores.forEach(t => t?.dispose());
        }
    }

    let _detector = null;

    /**
     * Carga UNA vez el detector (COCO-SSD) para toda la app: la cabina, la pantalla de seguimiento y "Mis objetos".
     * @returns {Promise<{modelo:Object, backend:string, gpu:Object|null}>}
     */
    function cargarDetector() {
        if (!_detector) {
            _detector = (async () => {
                if (typeof tf === 'undefined' || typeof cocoSsd === 'undefined') {
                    throw new Error('Faltan TensorFlow.js o COCO-SSD (libs/).');
                }
                // Preferir WebGL; si no está, queda el que haya (CPU es inutilizable para controlar)
                try { if (tf.getBackend() !== 'webgl') await tf.setBackend('webgl'); } catch (_) { /* sin WebGL */ }
                await tf.ready();
                const backend = tf.getBackend();
                let gpu = null;
                if (backend === 'webgl') {
                    try {
                        const float32 = tf.env().getBool('WEBGL_RENDER_FLOAT32_CAPABLE');
                        // Antes de cargar el modelo (los shaders se compilan con estos flags)
                        if (!float32) FLAGS_EMPAQUETADO.forEach(f => tf.env().set(f, false));
                        // Prueba para placas Mali (ajuste del modo técnico): texturas de 16 bits, la mitad de datos a mover
                        const texturas16 = ajustesActuales().texturas16 >= 1;
                        if (texturas16) tf.env().set('WEBGL_FORCE_F16_TEXTURES', true);
                        gpu = { version: tf.env().getNumber('WEBGL_VERSION'), float32, empaquetado: tf.env().getBool('WEBGL_PACK'), texturas16 };
                    } catch (_) { /* sin datos */ }
                }
                const modelo = await cocoSsd.load({ modelUrl: './libs/coco-ssd/model.json' });
                // Calentamiento: la primera inferencia compila los shaders y es lenta (en el A06, segundos).
                // Con el tamaño de imagen del seguimiento (Vision.calentar repite con el tamaño real de la cámara).
                await calentarCon(modelo, 320, 240);
                return { modelo, backend, gpu };
            })();
            _detector.catch(() => { _detector = null; }); // si falla, se puede reintentar
        }
        return _detector;
    }

    // Tamaños de imagen ya calentados ("320x240"): WebGL compila algunos programas para cada tamaño de entrada
    const _calentados = new Set();

    /** Una inferencia con una imagen negra de ancho × alto, una sola vez por tamaño. */
    async function calentarCon(modelo, ancho, alto) {
        const clave = `${ancho}x${alto}`;
        if (_calentados.has(clave)) return;
        await respiro();
        const c = document.createElement('canvas');
        c.width = ancho; c.height = alto;
        // Las dos formas de leer el resultado (con todas las clases y solo personas) usan programas distintos
        await detectarCoco(modelo, c);
        await detectarCoco(modelo, c, { soloPersonas: true });
        _calentados.add(clave);
    }

    /** true con el modo técnico prendido (lo decide la app: clase modo-tecnico en el body). */
    const modoTecnicoVisible = () => !!globalThis.document?.body?.classList.contains('modo-tecnico');

    /** Deja pasar lo que estaba esperando (datos del dron, toques) entre dos pasos pesados de la carga. */
    const respiro = () => new Promise(r => setTimeout(r, 0));

    class Vision {
        constructor(ajustes) {
            this.a = ajustes;
            this.modelo = null;
            this.backend = null;
            this.gpu = null;          // datos de WebGL para el modo técnico
            this.conCaras = false;    // BlazeFace cargado
            this.canvas = null;
            this.marco = null;        // último marco usado (para la miniatura y el panel)
            this.fuenteW = 0;
            this.fuenteH = 0;
            this.brillo = null;       // brillo medio (0-255) de la imagen analizada: ~0 = le llega negro
            this._muestra = null;
            this._cuadros = 0;
        }

        /** @param {Object} [fuente] la imagen que se va a analizar: calienta los modelos con su tamaño */
        async cargar(fuente = null) {
            const d = await cargarDetector();
            this.modelo = d.modelo;
            this.backend = d.backend;
            this.gpu = d.gpu;
            // Caras: si no se puede cargar, se sigue con el cuerpo (el recuadro de respaldo)
            if (typeof DronCaras !== 'undefined') {
                await respiro();
                try { await DronCaras.cargar(); this.conCaras = true; } catch (_) { this.conCaras = false; }
            }
            this.canvas = document.createElement('canvas');
            this._muestra = document.createElement('canvas');
            this._muestra.width = 16; this._muestra.height = 16;
            await this.calentar(fuente);
            return { backend: this.backend, conCaras: this.conCaras };
        }

        /**
         * Calentamiento con los tamaños que se van a usar de verdad (el normal y el liviano), y una búsqueda de
         * caras: así la primera detección del seguimiento ya no paga la compilación de WebGL.
         */
        async calentar(fuente = null) {
            const fw = fuente?.videoWidth || fuente?.naturalWidth || fuente?.width || 0;
            const fh = fuente?.videoHeight || fuente?.naturalHeight || fuente?.height || 0;
            const [w, h] = fw >= 32 && fh >= 32 ? [fw, fh] : [960, 720]; // sin imagen todavía: la del Tello (4:3)
            try {
                for (const ancho of new Set([this.a.anchoAnalisis, this.a.anchoAnalisisLiviano])) {
                    const m = marcoAnalisis(w, h, ancho);
                    await calentarCon(this.modelo, m.cw, m.ch);
                }
                if (this.conCaras && !_calentados.has('caras')) {
                    await respiro();
                    const c = document.createElement('canvas');
                    c.width = 64; c.height = 48; // BlazeFace siempre trabaja con 256×256
                    await DronCaras.detectar(c, 0.5);
                    _calentados.add('caras');
                }
            } catch (_) { /* si falla, la primera detección real tarda más; nada más */ }
        }

        /** Brillo medio de una parte de un lienzo (cada 5 cuadros: leer píxeles frena la GPU). */
        _medirBrillo(m, forzar = false) {
            if (!forzar && this._cuadros++ % 5 !== 0) return;
            this.brillo = brilloMedio(this.canvas, m, this._muestra);
        }

        /** Dibuja la fuente en `lienzo` con el marco de análisis (bordes si hace falta). @returns marco o null */
        prepararLienzo(fuente, lienzo) {
            const fw = fuente.videoWidth || fuente.naturalWidth || fuente.width || 0;
            const fh = fuente.videoHeight || fuente.naturalHeight || fuente.height || 0;
            if (fw < 32 || fh < 32) return null;
            const m = marcoAnalisis(fw, fh, this.a.anchoAnalisis);
            if (lienzo.width !== m.cw || lienzo.height !== m.ch) { lienzo.width = m.cw; lienzo.height = m.ch; }
            const ctx = lienzo.getContext('2d');
            if (m.bordes) {
                ctx.fillStyle = '#000';
                ctx.fillRect(0, 0, m.cw, m.ch);
            }
            ctx.drawImage(fuente, m.dx, m.dy, m.dw, m.dh);
            return m;
        }

        /**
         * @param {Object} fuente video, canvas o img
         * @param {boolean} caras buscar caras (solo hace falta con personas)
         * @returns {Promise<{ms:number, crudos:Array, detecciones:Array, caras:Array}|null>} null si la fuente no tiene imagen.
         * crudos: en píxeles del lienzo analizado (miniatura); detecciones y caras: normalizadas a la imagen original.
         */
        async detectar(fuente, caras = true, soloPersonas = false) {
            const t0 = performance.now();
            const m = this.prepararLienzo(fuente, this.canvas);
            if (!m) return null;
            this.marco = m;
            this.fuenteW = fuente.videoWidth || fuente.naturalWidth || fuente.width;
            this.fuenteH = fuente.videoHeight || fuente.naturalHeight || fuente.height;
            this._medirBrillo(m);
            const t1 = performance.now();
            const preds = await detectarCoco(this.modelo, this.canvas, { minScore: Math.min(PUNTAJE_MINIMO_CRUDO, this.a.umbralConfianza), soloPersonas });
            const t2 = performance.now();
            let listaCaras = null; // null = no se buscaron en este cuadro
            if (caras && this.conCaras) {
                // Las caras salen normalizadas al lienzo (con bordes): se pasan a la imagen original
                const enLienzo = await DronCaras.detectar(this.canvas, Math.min(PUNTAJE_MINIMO_CRUDO, this.a.umbralCara));
                listaCaras = enLienzo.map(f => ({ ...recuadroEnFuente([f.x * m.cw, f.y * m.ch, f.w * m.cw, f.h * m.ch], m), p: f.p }))
                    .filter(f => f.w > 0 && f.h > 0);
            }
            const t3 = performance.now();
            return {
                ms: t3 - t0,
                // Tiempo de cada parte (modo técnico): dibujar el lienzo, COCO-SSD y BlazeFace (null si no se buscó)
                tiempos: { lienzo: t1 - t0, coco: t2 - t1, caras: listaCaras ? t3 - t2 : null },
                crudos: preds,
                detecciones: preds.map(p => ({ clase: p.class, score: p.score, bbox: p.bbox, ...recuadroEnFuente(p.bbox, m) })),
                caras: listaCaras,
            };
        }
    }

    /** Brillo medio (0-255) de la parte con imagen de un lienzo, con un lienzo de muestra de 16×16. */
    function brilloMedio(lienzo, m, muestra) {
        try {
            const c = muestra.getContext('2d', { willReadFrequently: true });
            c.drawImage(lienzo, m.dx, m.dy, m.dw, m.dh, 0, 0, 16, 16);
            const d = c.getImageData(0, 0, 16, 16).data;
            let suma = 0;
            for (let i = 0; i < d.length; i += 4) suma += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            return Math.round(suma / (d.length / 4));
        } catch (_) {
            return null;
        }
    }

    // ================================================================
    // Orquestador (navegador): ritmos de inferencia y de control, dibujo y estado
    // ================================================================
    class Seguimiento {
        /**
         * @param {Object} opciones
         * @param {HTMLCanvasElement|HTMLVideoElement} opciones.videoEl fuente de imagen
         * @param {HTMLCanvasElement} [opciones.canvasDebug] canvas superpuesto para dibujar los recuadros
         * @param {Object} [opciones.ajustes] ajustes que pisan los guardados
         * @param {Function} [opciones.obtenerContexto] () => {enVuelo, alturaCm, bateria, telemetriaOk} (para el registro y las condiciones)
         * @param {HTMLCanvasElement} [opciones.miniatura] canvas donde se dibuja "lo que ve el modelo" (solo si está visible)
         * @param {boolean} [opciones.simularVuelo] prueba sin dron (cámara del celular): las condiciones se calculan como
         *   con el dron en el aire, con altura y batería buenas (CONTEXTO_EN_EL_AIRE). No cambia el registro ni manda nada.
         */
        constructor({ videoEl, canvasDebug = null, ajustes = {}, obtenerContexto = null, miniatura = null, simularVuelo = false }) {
            if (!videoEl) throw new Error('[Seguimiento] Se requiere un elemento <video> o <canvas>.');
            this.fuente = videoEl;
            this.canvasDebug = canvasDebug;
            this.miniatura = miniatura;
            this._ajustesExtra = ajustes;
            this.ajustes = ajustesActuales(ajustes);
            this.obtenerContexto = obtenerContexto;
            this.simularVuelo = !!simularVuelo;
            /** Registro por cuadro (detección, comando y telemetría); se reinicia al activar */
            this.registro = [];
            this._tActivacion = 0;
            this.vision = new Vision(this.ajustes);
            this.seguidor = null;
            this.activo = false;
            this.modeloCargado = false;
            this.avisoCarga = null;      // lo que conviene avisar de la carga (por ejemplo, sin placa de video)
            this._promesaCarga = null;
            /** Si el comando de verdad va al dron (lo pone la cabina; solo cambia lo que se muestra) */
            this.controlReal = false;
            /** @type {Function|null} ({yaw, ud, fb}, info) en cada paso de control (15 Hz) */
            this.onComando = null;
            /** @type {Function|null} (estadoNuevo, estadoAnterior, info) cuando cambia el estado del selector */
            this.onEstado = null;
            this._timerInferencia = null;
            this._timerControl = null;
            this._estadoAnterior = 'apagado';
            this._msInferencia = null;   // EMA del tiempo de inferencia
            this._tiempos = { lienzo: null, coco: null, caras: null, huella: null, pose: null, recorte: null, plantilla: null }; // EMA de cada parte (ms)
            this._calentando = true;
            this._tFinCalentamiento = 0;
            this._nAnalisis = 0;
            this._carasPrevias = null;   // última búsqueda de caras {caras, personas} (para moverlas con el cuerpo)
            this._sinCaras = 0;          // análisis seguidos sin buscar caras
            this._ultimaMano = null;     // "Objeto en la mano": lo que vio COCO en el último análisis y por qué lo descartó
            this._crudos = [];           // todas las detecciones del último análisis (modo técnico: se dibujan todas)
            this._ciclo = 0;             // número de activación (el ciclo de análisis de una activación vieja se corta solo)
            this._ocupado = false;       // hay un análisis en curso
            this._fps = 0;
            this._tUltimaInferencia = null;
            this._ultimosCandidatos = [];
            /** Objeto de "Mis objetos" a seguir ({id, nombre, huellas}); null = una persona (o lo tocado) */
            this.objeto = null;
            this._conHuellas = false;    // "Objeto en la mano": MobileNet cargado (para la huella del objeto)
            this._conPose = false;       // "Objeto en la mano": MoveNet cargado (para ubicar las manos)
            this._mano = {};             // "Objeto en la mano": plantilla, zonas, recorte ampliado y recuadro de la plantilla
            this._hallazgo = null;       // cómo y dónde encontró el objeto (para el informe)
            this._perfil = null;         // perfil del equipo (rápido, medio, lento): lo elige al terminar el calentamiento
            /** Lo elegido ({tipo:'mano'}) o tocando un recuadro ({tipo:'persona'} o {tipo:'clase', clase}); null = una persona */
            this._metaTocada = null;
        }

        /** Qué se busca ahora. */
        _meta() {
            if (this.objeto) return { tipo: 'mio', nombre: this.objeto.nombre };
            return this._metaTocada || { tipo: 'persona' };
        }

        /**
         * Elige qué seguir: null = una persona; o un objeto de "Mis objetos" (carga MobileNet para las huellas).
         * Vale desde la próxima activación (o enseguida, si se reinicia).
         * @returns {Promise<{ok:boolean, error?:string}>}
         */
        async elegirObjeto(objeto) {
            this._metaTocada = null;
            if (!objeto) { this.objeto = null; return { ok: true }; }
            if (typeof DronObjetos === 'undefined') return { ok: false, error: 'Falta el módulo de Mis objetos.' };
            if (!Array.isArray(objeto.huellas) || !objeto.huellas.length) return { ok: false, error: 'El objeto no tiene fotos analizadas.' };
            try {
                await DronObjetos.cargarModelo();
            } catch (e) {
                return { ok: false, error: `No se pudo cargar el modelo de huellas: ${e?.message || e}` };
            }
            this.objeto = objeto;
            return { ok: true };
        }

        /**
         * Elige qué seguir desde los botones "Seguir persona" / "Seguir objeto".
         * @param {{tipo:'persona'}|{tipo:'mano'}|{tipo:'clase', clase:string}|{tipo:'mio', id:string}} meta
         * @param {Array} [objetos] los de "Mis objetos" (para buscar el id)
         * @returns {Promise<{ok:boolean, error?:string}>}
         */
        async elegirObjetivo(meta, objetos = []) {
            if (meta?.tipo === 'mio') {
                const objeto = objetos.find(o => o.id === meta.id);
                if (!objeto) return { ok: false, error: 'No se encontró ese objeto guardado.' };
                return this.elegirObjeto(objeto);
            }
            this.objeto = null;
            if (meta?.tipo === 'mano') {
                // La huella (para no confundirlo con otro parecido) usa MobileNet; sin él, lo sigue por la clase
                await this.precargarMano();
                this._metaTocada = { tipo: 'mano' };
                return { ok: true };
            }
            this._metaTocada = meta?.tipo === 'clase' && meta.clase && meta.clase !== 'person'
                ? { tipo: 'clase', clase: meta.clase } : null;
            return { ok: true };
        }

        /**
         * Tocaron la imagen en (x, y) normalizados: se elige el recuadro de ahí como objetivo (vuelve a confirmar).
         * @returns {{ok:boolean, nombre?:string}}
         */
        elegirEnPunto(x, y) {
            if (!this.activo || !this.seguidor) return { ok: false };
            if (this._meta().tipo === 'mano' && Manos && this.vision.fuenteW) {
                // Objeto en la mano: el recuadro de COCO tocado o una zona alrededor; queda elegido en el acto
                const b = Manos.eleccionEnPunto(this._crudos, x, y, this.vision.fuenteW, this.vision.fuenteH, NO_EN_LA_MANO);
                const anterior = this.seguidor.selector;
                const selector = new Selector(this.ajustes, this._meta());
                selector.confirmadas = anterior.confirmadas;
                selector.retomadas = anterior.retomadas;
                selector.fijarTocado({ ...b, bbox: this.vision.marco ? bboxEnLienzo(b, this.vision.marco) : null }, performance.now());
                this.seguidor = new Seguidor(this.ajustes, selector);
                const duena = this._crudos.filter(d => d.clase === 'person' && x >= d.x && x <= d.x + d.w && y >= d.y && y <= d.y + d.h)
                    .sort((p1, p2) => p2.h - p1.h)[0];
                selector.candidatoFijado = { ...selector.candidatoFijado, personaH: duena ? duena.h : null, fuente: b.fuente,
                    cocoClase: b.fuente === 'coco' ? b.clase : undefined, cocoScore: b.fuente === 'coco' ? b.score : undefined };
                this._mano = { tocadoPendiente: true };
                this._hallazgo = null;
                this._estadoAnterior = 'buscando';
                return { ok: true, nombre: b.fuente === 'coco' && b.score >= Manos.MANO.nombreMinimo ? nombreEspanol(b.clase) : 'Objeto desconocido' };
            }
            const visibles = this._ultimosCandidatos.filter(c => c.conf >= this.ajustes.umbralConfianza);
            const c = Selector.enPunto(visibles.map(normalizarCandidato), { x, y });
            if (!c) return { ok: false };
            if (!this.objeto) this._metaTocada = c.clase === 'person' ? { tipo: 'persona' } : { tipo: 'clase', clase: c.clase };
            const selector = new Selector(this.ajustes, this._meta());
            selector.sembrar({ x: c.x + c.w / 2, y: c.y + c.h / 2 });
            this.seguidor = new Seguidor(this.ajustes, selector);
            this._estadoAnterior = 'buscando';
            return { ok: true, nombre: selector.nombre };
        }

        /**
         * Carga los modelos del objeto en la mano (MobileNet para la huella y MoveNet para las manos). La cabina lo
         * llama en el piso, después de cargar los demás: así tocar "Seguir objeto" en el aire no frena la pantalla.
         */
        async precargarMano() {
            if (typeof DronObjetos !== 'undefined' && !this._conHuellas) {
                try { await DronObjetos.cargarModelo(); this._conHuellas = true; } catch (_) { this._conHuellas = false; }
            }
            if (Manos && !this._conPose) {
                try { await Manos.cargar(); this._conPose = true; } catch (_) { this._conPose = false; }
            }
            return { huella: this._conHuellas, pose: this._conPose };
        }

        /** true mientras se cargan y se calientan los modelos. */
        get cargando() {
            return !!this._promesaCarga;
        }

        /**
         * Carga y calienta los modelos (una sola vez; si ya se está cargando, espera esa misma carga).
         * La cabina la llama apenas conecta, con el dron en el piso: así tocar Seguir en el aire no frena la
         * pantalla mientras WebGL compila.
         * @returns {Promise<{ok:boolean, backend?:string, aviso?:string|null, error?:string}>}
         */
        inicializar() {
            if (this.modeloCargado) return Promise.resolve({ ok: true, backend: this.vision.backend, aviso: this.avisoCarga });
            if (!this._promesaCarga) this._promesaCarga = this._cargar().finally(() => { this._promesaCarga = null; });
            return this._promesaCarga;
        }

        async _cargar() {
            try {
                const { backend, conCaras } = await this.vision.cargar(this.fuente);
                this.modeloCargado = true;
                const avisos = [];
                if (backend !== 'webgl') avisos.push('El seguimiento va a andar lento en este celular: en vuelo, el dron no va a poder seguir al objetivo.');
                if (!conCaras) avisos.push('Va a seguir el cuerpo de la persona, no la cara.');
                this.avisoCarga = avisos.join(' ') || null;
                return { ok: true, backend, aviso: this.avisoCarga };
            } catch (e) {
                return { ok: false, error: e.message };
            }
        }

        activar() {
            if (!this.modeloCargado || this.activo) return;
            // Los ajustes se releen al activar: lo que se cambie en Config. del dron vale desde la próxima activación
            this.ajustes = ajustesActuales(this._ajustesExtra);
            if (this._liviano) this.ajustes.anchoAnalisis = Math.min(this.ajustes.anchoAnalisis, this.ajustes.anchoAnalisisLiviano);
            this._aplicarPerfil();
            this._mano = {};
            this._hallazgo = null;
            this.vision.a = this.ajustes;
            this.seguidor = new Seguidor(this.ajustes, new Selector(this.ajustes, this._meta()));
            this.registro = [];
            this._tActivacion = performance.now();
            this.activo = true;
            this._estadoAnterior = 'buscando';
            this._fps = 0;
            this._tUltimaInferencia = null;
            this._calentando = true;
            this._tFinCalentamiento = 0;
            this._nAnalisis = 0;
            this._carasPrevias = null;
            this._sinCaras = 0;
            this._ultimaMano = null;
            this._crudos = [];
            this._cicloInferencia(++this._ciclo);
            this._timerControl = setInterval(() => this._tickControl(), Math.round(1000 / 15));
        }

        desactivar() {
            this.activo = false;
            clearTimeout(this._timerInferencia);
            clearInterval(this._timerControl);
            this._timerInferencia = null;
            this._timerControl = null;
            if (this.seguidor) this.seguidor.comando = { yaw: 0, ud: 0, fb: 0 };
            if (typeof this.onComando === 'function') this.onComando({ yaw: 0, ud: 0, fb: 0 }, this.info('apagado'));
            this._ultimosCandidatos = [];
            this._crudos = [];
            this._limpiarDebug();
        }

        /** Estado para la pantalla y el registro. */
        info(estado = this.seguidor?.estado || 'apagado') {
            const ahora = performance.now();
            const s = this.seguidor?.selector;
            return {
                estado,
                nombre: s ? s.nombre : (this.objeto ? this.objeto.nombre : 'Persona'),
                confirmaciones: s ? s.confirmaciones : 0,
                confirmacionVentana: s ? s.confirmacionNecesaria : this.ajustes.confirmacionVentana,
                retomando: !!s?.retomando,
                confirmadas: s ? s.confirmadas : 0,
                retomadas: s ? s.retomadas : 0,
                nAnalisis: this._nAnalisis,
                // "Objeto en la mano": lo que vio COCO en el último análisis, con lo que hizo con cada uno
                manoVistos: this._ultimaMano,
                backend: this.vision.backend,
                conCaras: this.vision.conCaras,
                fps: Math.round(this._fps * 10) / 10,
                // Cuánto de los límites usa el control (1 = todo; menos con un celular lento)
                velocidad: factorVelocidad(this._fps, this.ajustes),
                liviano: !!this._liviano,
                inferenciaMs: this._msInferencia === null ? null : Math.round(this._msInferencia),
                tiempos: Object.fromEntries(Object.entries(this._tiempos).map(([k, v]) => [k, v === null ? null : Math.round(v)])),
                calentando: this._calentando,
                edadMs: s?.ultimaVista ? Math.round(ahora - s.ultimaVista) : null,
                comando: this.seguidor ? { ...this.seguidor.comando } : { yaw: 0, ud: 0, fb: 0 },
                objetivo: s?.objetivo ? { ...s.objetivo } : null,
                candidatos: this._contarValidos(this._ultimosCandidatos),
                analisis: this._analisis(),
                objeto: this.objeto ? this.objeto.nombre : null,
                mano: this._meta().tipo === 'mano',
                // Objeto en la mano: cómo se lo encontró y la pose (si cargó)
                metodo: s?.metodo || null,
                hallazgo: this._hallazgo,
                conPose: this._conPose,
                plantillaNcc: this._mano?.ncc ?? null,
                perfil: this._perfil,
                noEncuentra: !!s?.noEncuentra,
                condiciones: this.condiciones(),
                imagen: this._infoImagen(),
                imagenNegra: this.vision.brillo !== null && this.vision.brillo < 6,
                gpu: this.vision.gpu,
                controlReal: this.controlReal,
            };
        }

        /**
         * "Análisis de confianza": el objetivo (si hay) y los 3 candidatos más fuertes del último cuadro.
         * @returns {Array<{nombre:string, conf:number, objetivo:boolean}>}
         */
        _analisis() {
            const s = this.seguidor?.selector;
            const visibles = this._ultimosCandidatos.filter(c => c.conf >= this.ajustes.umbralConfianza && !(s?.objetivo && this._esObjetivo(c, s.objetivo)))
                .sort((x, y) => y.conf - x.conf).slice(0, 3)
                .map(c => ({ nombre: this.objeto && typeof c.sim === 'number' ? `«${this.objeto.nombre}»` : nombreEspanol(c.clase),
                    conf: this.objeto && typeof c.sim === 'number' ? c.sim : c.conf, tipo: c.tipo, objetivo: false }));
            if (s?.objetivo) {
                visibles.unshift({ nombre: `Objetivo: ${s.nombre}`, conf: s.objetivo.conf ?? 0, tipo: s.objetivo.tipo, objetivo: true });
            }
            return visibles.slice(0, 4);
        }

        /** Tamaño de la cámara, del lienzo analizado y brillo (para el modo técnico). */
        _infoImagen() {
            const v = this.vision;
            if (!v.marco) return null;
            return { fuente: `${v.fuenteW}×${v.fuenteH}`, analizada: `${v.marco.cw}×${v.marco.ch}`, bordes: v.marco.bordes, brillo: v.brillo };
        }

        /** Candidatos de lo que se busca con la confianza que cuenta (en "Mis objetos", los parecidos). */
        _contarValidos(candidatos) {
            if (this.objeto) return this.seguidor?.selector.coincidencias ?? 0;
            const meta = this._meta();
            if (meta.tipo === 'mano') {
                const s = this.seguidor?.selector;
                if (this._conPose && Manos) return candidatos.filter(c => c.enMano || c.fuente === 'plantilla').length;
                if (s?.claseMano) return candidatos.filter(c => c.clase === s.claseMano && c.conf >= this.ajustes.manoUmbral).length;
                return objetosEnMano(candidatos.map(normalizarCandidato), this.ajustes).length;
            }
            return candidatos.filter(c => (meta.tipo === 'persona' ? c.clase === 'person' : c.clase === meta.clase)
                && c.conf >= this.ajustes.confirmacionUmbral).length;
        }

        /** Condiciones del control real con el contexto actual del dron (sin dron: no se cumplen, salvo simularVuelo). */
        condiciones() {
            const ctx = this.simularVuelo ? CONTEXTO_EN_EL_AIRE
                : ((typeof this.obtenerContexto === 'function' && this.obtenerContexto()) || {});
            return condicionesControlReal({ ...ctx, backend: this.vision.backend, fps: this._fps, calentando: this._calentando }, this.ajustes);
        }

        _registrar(t, r) {
            const ob = this.seguidor.selector.objetivo;
            const cmd = this.seguidor.comando;
            const ctx = (typeof this.obtenerContexto === 'function' && this.obtenerContexto()) || {};
            this.registro.push({
                t: Math.round(t - this._tActivacion),
                estado: this.seguidor.estado,
                candidatos: r ? this._contarValidos(this._ultimosCandidatos) : 0,
                inferenciaMs: r ? Math.round(r.ms) : null,
                fps: Math.round(this._fps * 10) / 10,
                objetivo: ob ? { cx: ob.cx, cy: ob.cy, h: ob.h, conf: ob.conf, tipo: ob.tipo } : null,
                comando: { ...cmd },
                real: this.controlReal,
                enVuelo: ctx.enVuelo ?? null,
                alturaCm: Number.isFinite(ctx.alturaCm) ? Math.round(ctx.alturaCm) : null,
                bateria: Number.isFinite(ctx.bateria) ? Math.round(ctx.bateria) : null,
                brillo: this.vision.brillo,
            });
            if (this.registro.length > 3000) this.registro.shift(); // ~5 min a 10 FPS
        }

        /** Registro en CSV (para "Copiar registro"). */
        registroCSV() {
            const r3 = v => (v === null || v === undefined ? '' : Math.round(v * 1000) / 1000);
            const img = this._infoImagen();
            const filas = [
                // Primera línea: con qué imagen se trabajó (para leer el registro de un celular a distancia)
                `# camara ${img?.fuente || '?'} · analizada ${img?.analizada || '?'}${img?.bordes ? ' con bordes' : ''} · backend ${this.vision.backend || '?'}`
                    + (this.vision.gpu ? ` · WebGL ${this.vision.gpu.version} float32 ${this.vision.gpu.float32 ? 'sí' : 'no'}` : '')
                    + ` · caras ${this.vision.conCaras ? 'sí' : 'no'} · sigue: ${this.seguidor?.selector.nombre || 'una persona'}`,
                't_ms;estado;cuentan;inferencia_ms;fps;obj_tipo;obj_cx;obj_cy;obj_alto;obj_conf;cmd_giro;cmd_altura;cmd_avance;control_real;en_vuelo;altura_cm;bateria;brillo',
            ];
            for (const e of this.registro) {
                filas.push([
                    e.t, e.estado, e.candidatos, e.inferenciaMs ?? '', e.fps,
                    e.objetivo?.tipo || '', r3(e.objetivo?.cx), r3(e.objetivo?.cy), r3(e.objetivo?.h), r3(e.objetivo?.conf),
                    r3(e.comando.yaw), r3(e.comando.ud), r3(e.comando.fb), e.real ? 1 : 0,
                    e.enVuelo === null ? '' : (e.enVuelo ? 1 : 0), e.alturaCm ?? '', e.bateria ?? '', e.brillo ?? '',
                ].join(';'));
            }
            return filas.join('\n');
        }

        /**
         * Un análisis y programa el siguiente. `ciclo` es el de esta activación: si se desactiva y se vuelve a
         * activar mientras un análisis está en curso, el ciclo viejo termina solo (nunca quedan dos ciclos) y el
         * nuevo espera a que se libere (nunca se analizan dos cuadros a la vez).
         */
        async _cicloInferencia(ciclo) {
            if (!this._vigente(ciclo)) return;
            // Pausado mientras corre el diagnóstico o "Probar este cuadro en CPU" (no se pueden mezclar los dos backends),
            // u ocupado con el último análisis del ciclo anterior
            if (this._pausado || this._ocupado) {
                this._timerInferencia = setTimeout(() => this._cicloInferencia(ciclo), this._pausado ? 200 : 30);
                return;
            }
            this._ocupado = true;
            const t0 = performance.now();
            try {
                // Si la imagen cambió de tamaño (por ejemplo, empezó a llegar el video), se calienta antes de medir
                await this.vision.calentar(this.fuente);
                if (!this._vigente(ciclo)) return;
                const meta = this._meta();
                // "Seguir persona": la cara cada carasCada análisis mientras busca o confirma, y cada carasCadaSiguiendo
                // una vez que la sigue (BlazeFace es el segundo modelo); en los demás se la mueve con el cuerpo
                const siguiendo = ['siguiendo', 'perdiendo'].includes(this.seguidor.estado);
                const cada = Math.max(1, siguiendo ? this.ajustes.carasCadaSiguiendo : this.ajustes.carasCada);
                const buscarCaras = meta.tipo === 'persona' && (!this._carasPrevias || this._sinCaras + 1 >= cada);
                this._sinCaras = buscarCaras ? 0 : this._sinCaras + 1;
                this._nAnalisis++;
                // Con una persona solo se lee la puntuación de "persona" (salvo en el modo técnico, que dibuja todo)
                const soloPersonas = meta.tipo === 'persona' && !modoTecnicoVisible();
                this._inferenciaEnCurso = this.vision.detectar(this.fuente, buscarCaras, soloPersonas);
                const r = await this._inferenciaEnCurso;
                if (!this._vigente(ciclo)) return;
                const t = performance.now();
                if (r) {
                    this._msInferencia = this._msInferencia === null ? r.ms : 0.8 * this._msInferencia + 0.2 * r.ms;
                    this._medirTiempos(r.tiempos);
                    // Solo lo que hace falta para lo que se busca (con una persona, solo personas)
                    const detecciones = meta.tipo === 'persona' ? r.detecciones.filter(d => d.clase === 'person') : r.detecciones;
                    const personas = detecciones.filter(d => d.clase === 'person');
                    let caras = [];
                    if (meta.tipo === 'persona') {
                        if (r.caras) this._carasPrevias = { caras: r.caras, personas };
                        caras = r.caras || proyectarCaras(this._carasPrevias?.caras, this._carasPrevias?.personas, personas);
                        if (!r.caras) this._carasPrevias = { caras, personas };
                    }
                    let candidatos;
                    const manoUniversal = meta.tipo === 'mano' && this._conPose && Manos;
                    this._crudos = r.detecciones;
                    if (manoUniversal) {
                        candidatos = await this._candidatosMano(r, t);
                        if (!this._vigente(ciclo)) return;
                    } else {
                        candidatos = combinarPersonas(detecciones, caras, this.ajustes);
                        this._ultimaMano = meta.tipo === 'mano' ? this._vistosEnMano(candidatos) : null;
                    }
                    const fijadoAntes = !!this.seguidor.selector.fijado;
                    const comparar = this.objeto || (meta.tipo === 'mano' && this._conHuellas);
                    if (comparar) await this._compararConObjeto(candidatos);
                    if (!this._vigente(ciclo)) return;
                    this._ultimosCandidatos = candidatos;
                    this.seguidor.procesarDeteccion(candidatos, comparar ? performance.now() : t);
                    if (meta.tipo === 'mano' && this._conHuellas) await this._huellaDelObjetoEnMano();
                    if (!this._vigente(ciclo)) return;
                    if (manoUniversal) this._despuesDeMano(fijadoAntes, t);
                    this._dibujar(candidatos);
                    this._dibujarMiniatura(r.crudos, caras);
                } else {
                    this._ultimosCandidatos = [];
                    this.seguidor.procesarDeteccion([], t);
                    this._limpiarDebug();
                }
                this._registrar(t, r);
                // Mientras busca el objeto en la mano (con la pose) el análisis es más lento: no cuenta para pasar a
                // la imagen chica (al seguirlo ya no corre la pose)
                this._medirVelocidad(t, meta.tipo === 'mano' && !this.seguidor.selector.fijado);
            } catch (e) {
                console.warn('[Seguimiento] Error en la detección:', e?.message || e);
            } finally {
                this._ocupado = false;
            }
            if (!this._vigente(ciclo)) return;
            // FPS adaptativo: entre fpsMin y fpsMax según lo que tarde la inferencia. Nunca se superponen ni se
            // acumulan: el próximo análisis se programa recién cuando terminó este.
            const a = this.ajustes;
            const objetivoMs = limitar((this._msInferencia || 100) * 1.2, 1000 / a.fpsMax, 1000 / a.fpsMin);
            const espera = Math.max(0, objetivoMs - (performance.now() - t0));
            this._timerInferencia = setTimeout(() => this._cicloInferencia(ciclo), espera);
        }

        _vigente(ciclo) {
            return this.activo && ciclo === this._ciclo;
        }

        /**
         * Perfil del equipo: en los rápidos, las caras más seguido (solo si no se cambiaron a mano en Configuración).
         * En los medios y lentos no cambia nada de "Seguir persona".
         */
        _aplicarPerfil() {
            const p = this._perfil;
            if (!p) return;
            const def = AJUSTES_POR_DEFECTO;
            if (p.carasCada && this.ajustes.carasCada === def.carasCada) this.ajustes.carasCada = p.carasCada;
            if (p.carasCadaSiguiendo && this.ajustes.carasCadaSiguiendo === def.carasCadaSiguiendo) this.ajustes.carasCadaSiguiendo = p.carasCadaSiguiendo;
        }

        /** Grises del lienzo analizado (para la plantilla). */
        _grises() {
            const c = this.vision.canvas;
            const img = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
            return Manos.grises(img);
        }

        /**
         * "Objeto en la mano" con la pose: los candidatos de este análisis.
         * - Sin objeto elegido: la pose de la persona, las zonas de las manos y lo que hay en ellas (COCO de
         *   cualquier clase o lo desconocido); con la persona lejos, COCO también en un recorte ampliado de las manos.
         * - Elegido: la plantilla cerca de donde estaba (sin pose) y lo que ve COCO ahí (para el nombre).
         * - Perdido: la plantilla en toda la imagen y lo que ve COCO de cualquier clase (se compara por la huella);
         *   pasado manoVolverAManoMs, vuelve a buscar un objeto en la mano.
         */
        async _candidatosMano(r, t) {
            let s = this.seguidor.selector;
            if (s.fijado && s.estado === 'perdido' && t - s.perdidoDesde >= this.ajustes.manoVolverAManoMs) {
                const nuevo = new Selector(this.ajustes, this._meta());
                nuevo.confirmadas = s.confirmadas;
                nuevo.retomadas = s.retomadas;
                nuevo.toleranciaMinMs = s.toleranciaMinMs;
                this.seguidor = new Seguidor(this.ajustes, nuevo);
                this._mano = {};
                s = nuevo;
            }
            return s.fijado ? this._candidatosObjetoElegido(r, s) : this._candidatosBuscandoMano(r);
        }

        _candidatosObjetoElegido(r, s) {
            const M = this._mano;
            const m = this.vision.marco;
            const MANO = Manos.MANO;
            M.zonas = [];
            M.recorte = null;
            M.caja = null;
            M.ncc = null;
            const objetos = r.detecciones.filter(d => d.clase !== 'person' && !NO_EN_LA_MANO.has(d.clase) && d.score >= MANO.cocoMin);
            const perdido = s.estado === 'perdido';
            const ref = s.objetivo || s.ultimaPosicion;
            const out = [];
            // Recién tocado: la plantilla sale de este mismo cuadro
            if (!M.tpl && s.objetivo && m) {
                const ob = s.objetivo;
                M.tplOrig = Manos.plantilla(this._grises(), bboxEnLienzoObj({ x: ob.cx - ob.w / 2, y: ob.cy - ob.h / 2, w: ob.w, h: ob.h }, m));
                M.tpl = M.tplOrig;
            }
            let porPlantilla = null;
            if (M.tpl && ref && m) {
                const t0 = performance.now();
                const g = this._grises();
                const previa = bboxEnLienzoObj({ x: ref.cx - ref.w / 2, y: ref.cy - ref.h / 2, w: ref.w, h: ref.h }, m);
                const enc = Manos.buscarPlantilla(g, [M.tpl, M.tplOrig], previa, perdido ? { global: true } : { radio: 1.5 });
                this._medirTiempos({ plantilla: performance.now() - t0 });
                M.ncc = enc ? Math.round(enc.ncc * 100) / 100 : null;
                if (enc && enc.ncc >= MANO.plantillaMin) {
                    const caja = recuadroEnFuente([enc.caja.x, enc.caja.y, enc.caja.w, enc.caja.h], m);
                    // Si COCO ve algo en el mismo lugar, su recuadro (mejor tamaño) y su clase (para el nombre)
                    const coco = objetos.filter(d => Manos.iou(d, caja) >= 0.4).sort((x, y) => y.score - x.score)[0];
                    const b = coco || caja;
                    const conf = Math.max(enc.ncc, coco ? coco.score : 0);
                    porPlantilla = { clase: s.claseMano || 'objeto', score: conf, conf, x: b.x, y: b.y, w: b.w, h: b.h, tipo: 'objeto',
                        fuente: 'plantilla', ncc: enc.ncc, cocoClase: coco?.clase, cocoScore: coco?.score, bbox: bboxEnLienzo(b, m) };
                    out.push(porPlantilla);
                    M.caja = caja;
                    M.nccEnc = enc.ncc;
                }
            }
            if (perdido || !porPlantilla) {
                // Lo que ve COCO, de cualquier clase (un control remoto que llama "celular"): se compara por la huella
                for (const d of objetos.slice().sort((x, y) => y.score - x.score).slice(0, 4)) {
                    if (porPlantilla && Manos.iou(d, porPlantilla) >= 0.3) continue;
                    out.push({ ...d, tipo: 'objeto', conf: d.score, fuente: 'coco', cocoClase: d.clase, cocoScore: d.score });
                }
            }
            this._ultimaMano = [
                ...(porPlantilla ? [{ clase: 'objeto', conf: porPlantilla.ncc, x: porPlantilla.x, y: porPlantilla.y, motivo: 'el objeto (por su forma)' }] : []),
                ...objetos.map(d => ({ clase: d.clase, conf: d.score, x: d.x, y: d.y,
                    motivo: porPlantilla && Manos.iou(d, porPlantilla) >= 0.4 ? 'el objeto elegido' : perdido ? 'se compara con el objeto' : 'otro objeto' })),
            ];
            return out;
        }

        async _candidatosBuscandoMano(r) {
            const M = this._mano;
            const m = this.vision.marco;
            const fw = this.vision.fuenteW;
            const fh = this.vision.fuenteH;
            const a = this.ajustes;
            M.zonas = [];
            M.recorte = null;
            M.caja = null;
            M.persona = null;
            const personas = r.detecciones.filter(d => d.clase === 'person' && d.score >= a.umbralConfianza);
            // Si la pose no ve las manos: la regla de los recuadros de COCO de antes
            const porReglaVieja = () => objetosEnMano(r.detecciones.map(d => normalizarCandidato(d)), a)
                .map(e => ({ ...e.objeto, enMano: true, fuente: 'coco', cocoClase: e.objeto.clase, cocoScore: e.objeto.conf }));
            const p = Manos.personaPrincipal(personas);
            const vistos = [];
            if (!p) {
                this._ultimaMano = r.detecciones.filter(d => d.clase !== 'person').map(d => ({ clase: d.clase, conf: d.score, x: d.x, y: d.y, motivo: MOTIVOS_MANO.sinPersona }));
                return [];
            }
            M.persona = p;
            const L = Manos.LADO_RECORTE;
            const rec = Manos.recortePersona(p, fw, fh);
            this._lienzoPersona = this._lienzoPersona || document.createElement('canvas');
            const ctx = Manos.dibujarRecorte(this.fuente, rec, this._lienzoPersona, L);
            const t0 = performance.now();
            const k = L / rec.lado;
            const enImg = b => ({ x: (b.x * fw - rec.x) * k, y: (b.y * fh - rec.y) * k, w: b.w * fw * k, h: b.h * fh * k });
            this._lienzoPose = this._lienzoPose || document.createElement('canvas');
            const salida = await Manos.pose(Manos.soloPersona(this._lienzoPersona, this._lienzoPose, enImg(p)));
            const kp = Manos.puntosEnFuente(salida, rec, fw, fh);
            const zonas = Manos.zonasDeMano(kp, p, fw, fh);
            M.kp = kp;
            M.zonas = zonas;
            this._medirTiempos({ pose: performance.now() - t0 });
            let cands = [];
            let dets = r.detecciones;
            if (zonas.length) {
                // Píxeles de las zonas (en el recorte de la persona): ¿hay algo que no sea piel, manga, ropa ni fondo?
                const img = ctx.getImageData(0, 0, L, L);
                const kpImg = kp.map(q => ({ x: (q.x * fw - rec.x) * k, y: (q.y * fh - rec.y) * k, p: q.p }));
                const refs = Manos.referencias(img, kpImg, enImg(p));
                const pixeles = zonas.map(z => {
                    const res = Manos.analizarZona(img, enImg(z), { ...refs, manga: z.lado === 'izquierda' ? refs.manga : refs.mangaD });
                    const c = res.caja;
                    return { ...res, caja: c ? { x: (c.x / k + rec.x) / fw, y: (c.y / k + rec.y) / fh, w: c.w / k / fw, h: c.h / k / fh } : null };
                });
                // Persona lejos (o equipo rápido): COCO también en un recorte ampliado de las manos (los objetos chicos
                // se ven con más píxeles). En los equipos lentos, un análisis sí y otro no.
                const perfil = this._perfil?.recorte || 'lejos';
                const lejos = p.h < Manos.MANO.recorteAlto;
                const usarRecorte = perfil === 'siempre' || (lejos && (perfil === 'lejos' || this._nAnalisis % 2 === 0));
                if (usarRecorte) {
                    const t1 = performance.now();
                    const rz = Manos.recorteDeZonas(zonas, fw, fh);
                    this._lienzoZoom = this._lienzoZoom || document.createElement('canvas');
                    Manos.dibujarRecorte(this.fuente, rz, this._lienzoZoom, 320);
                    const preds = await detectarCoco(this.vision.modelo, this._lienzoZoom, { minScore: PUNTAJE_MINIMO_CRUDO });
                    dets = dets.concat(Manos.deRecorte(preds, rz, 320, fw, fh));
                    M.recorte = { x: rz.x / fw, y: rz.y / fh, w: rz.lado / fw, h: rz.lado / fh };
                    this._medirTiempos({ recorte: performance.now() - t1 });
                }
                const porZona = Manos.objetosEnZonas(dets, zonas, p, NO_EN_LA_MANO);
                cands = Manos.candidatosDeMano(zonas, porZona, pixeles);
                cands.forEach(c => { c.recorte = !!M.recorte; c.personaH = p.h; });
                zonas.forEach((z, i) => {
                    const c = cands.find(x => x.zona === z);
                    if (!c) vistos.push({ clase: 'mano', conf: z.p, x: z.x, y: z.y, motivo: `mano ${z.lado} vacía (mancha ${Math.round(pixeles[i].mancha * 100)} %)` });
                    else if (c.fuente === 'desconocido') vistos.push({ clase: 'objeto', conf: c.conf, x: c.x, y: c.y, motivo: `objeto desconocido en la mano ${z.lado} (mancha ${Math.round(pixeles[i].mancha * 100)} %)` });
                });
            }
            // Si la pose no vio ninguna mano: la regla de los recuadros de antes (PR #14)
            if (!zonas.length) for (const v of porReglaVieja()) cands.push({ ...v, personaH: p.h });
            const usados = new Set(cands.filter(c => c.fuente === 'coco').map(c => `${c.cocoClase}|${Math.round(c.x * 1000)}|${Math.round(c.y * 1000)}`));
            for (const d of dets) {
                if (d.clase === 'person') continue;
                const motivo = usados.has(`${d.clase}|${Math.round(d.x * 1000)}|${Math.round(d.y * 1000)}`) ? 'en la mano'
                    : NO_EN_LA_MANO.has(d.clase) ? MOTIVOS_MANO.mueble
                        : d.score < Manos.MANO.cocoMin ? MOTIVOS_MANO.confianza : 'lejos de las manos';
                vistos.push({ clase: d.clase, conf: d.score, x: d.x, y: d.y, motivo: d.recorte ? `${motivo} (recorte ampliado)` : motivo });
            }
            this._ultimaMano = vistos.sort((x, y) => y.conf - x.conf);
            cands.forEach(c => { c.bbox = bboxEnLienzo(c, m); });
            return cands;
        }

        /**
         * Después de cada análisis del objeto en la mano: al elegirlo, la plantilla y cómo se lo encontró; siguiéndolo,
         * la plantilla se adapta de a poco.
         */
        _despuesDeMano(fijadoAntes, t) {
            const s = this.seguidor.selector;
            const M = this._mano;
            const m = this.vision.marco;
            if (!s.fijado || !m || !s.objetivo) return;
            const ob = s.objetivo;
            const caja = bboxEnLienzoObj({ x: ob.cx - ob.w / 2, y: ob.cy - ob.h / 2, w: ob.w, h: ob.h }, m);
            if (!M.tpl) {
                const g = this._grises();
                M.tplOrig = Manos.plantilla(g, caja);
                M.tpl = M.tplOrig;
            } else if (s.estado === 'siguiendo' && (M.nccEnc ?? 0) >= Manos.MANO.plantillaActualizar) {
                M.tpl = Manos.mezclarPlantilla(M.tpl, Manos.plantilla(this._grises(), caja));
            }
            M.nccEnc = null;
            if (!fijadoAntes || M.tocadoPendiente) {
                M.tocadoPendiente = false;
                const c = s.candidatoFijado || {};
                const personaH = c.personaH ?? M.persona?.h ?? null;
                this._hallazgo = {
                    metodo: s.metodo || 'mano',
                    fuente: c.fuente || null,
                    coco: c.cocoClase ? { clase: c.cocoClase, score: c.cocoScore } : null,
                    recorte: !!c.recorte,
                    personaH,
                    distanciaM: Manos.distanciaAproximada(personaH),
                    imagen: `${this.vision.fuenteW}×${this.vision.fuenteH}`,
                    analizada: `${m.cw}×${m.ch}`,
                    objetoAlto: Math.round(ob.h * 1000) / 1000,
                    seg: Math.round((t - this._tActivacion) / 100) / 10,
                };
                // Al pasar de buscar (con la pose, más lento) a seguir (sin pose), la velocidad se vuelve a medir
                this._medirDeNuevo = true;
            }
        }

        /**
         * "Objeto en la mano": cada objeto que vio COCO con su confianza y qué se hizo con él ("en la mano" o el motivo
         * del descarte). Ya confirmado, los de la clase confirmada se siguen esté donde esté.
         * @returns {Array<{clase:string, conf:number, motivo:string}>}
         */
        _vistosEnMano(candidatos) {
            const s = this.seguidor?.selector;
            const { enMano, descartados } = clasificarEnMano(candidatos.map(normalizarCandidato), this.ajustes);
            const vistos = [
                ...enMano.map(r => ({ clase: r.objeto.clase, conf: r.objeto.conf, x: r.objeto.x, y: r.objeto.y, motivo: r.cerca ? 'en la mano, cerca de la cámara' : 'en la mano' })),
                ...descartados.map(r => ({ clase: r.objeto.clase, conf: r.objeto.conf, x: r.objeto.x, y: r.objeto.y, motivo: r.motivo })),
            ];
            if (s?.claseMano) vistos.forEach(v => { if (v.clase === s.claseMano && !v.motivo.startsWith('en la mano')) v.motivo = 'el objeto confirmado'; });
            return vistos.sort((x, y) => y.conf - x.conf);
        }

        /** Promedio (EMA) del tiempo de cada parte del análisis, para el modo técnico. */
        _medirTiempos(tiempos) {
            for (const [k, v] of Object.entries(tiempos || {})) {
                if (v === null || v === undefined) continue;
                const previo = this._tiempos[k];
                this._tiempos[k] = previo === null || previo === undefined ? v : 0.8 * previo + 0.2 * v;
            }
        }

        /**
         * Detecciones por segundo. Los primeros segundos (calentamientoMs y al menos 3 análisis) no cuentan:
         * WebGL todavía compila y esos análisis son mucho más lentos que los de después.
         */
        _medirVelocidad(t, buscandoMano = false) {
            const a = this.ajustes;
            if (this._calentando) {
                if (t - this._tActivacion >= a.calentamientoMs && this._nAnalisis >= 3) {
                    this._calentando = false;
                    this._tFinCalentamiento = t;
                    if (!this._perfil && Manos) { this._perfil = Manos.perfilEquipo(this._tiempos.coco); this._aplicarPerfil(); }
                }
                this._tUltimaInferencia = t;
                return;
            }
            if (this._medirDeNuevo) {
                this._medirDeNuevo = false;
                this._fps = 0;
                this._tUltimaInferencia = t;
                return;
            }
            const fpsInst = 1000 / Math.max(1, t - this._tUltimaInferencia);
            this._fps = this._fps ? 0.8 * this._fps + 0.2 * fpsInst : fpsInst;
            this._tUltimaInferencia = t;
            // Con un celular lento la pérdida por tiempo espera ~3 análisis (si no, se "perdería" entre dos)
            this.seguidor.selector.toleranciaMinMs = this._fps > 0 ? 3000 / this._fps : 0;
            // Celular lento: si 3 s después del calentamiento no llega a fpsPlenoReal, se analiza una imagen más
            // chica (menos trabajo para la placa de video). Queda así hasta salir de la cabina.
            if (!buscandoMano && !this._liviano && t - this._tFinCalentamiento > 3000 && this._fps > 0 && this._fps < a.fpsPlenoReal
                && a.anchoAnalisis > a.anchoAnalisisLiviano) {
                this._liviano = true;
                a.anchoAnalisis = a.anchoAnalisisLiviano;
            }
        }

        /**
         * "Mis objetos": compara con las huellas guardadas solo los candidatos que pide el selector
         * (como mucho 3 buscando; el objetivo cada ~1 s siguiendo). Deja el parecido en `sim`.
         */
        async _compararConObjeto(candidatos) {
            const s = this.seguidor.selector;
            const indices = s.aVerificar(candidatos, performance.now());
            const huellas = this.objeto ? this.objeto.huellas : s.huellasMano;
            const t0 = performance.now();
            let comparados = 0;
            for (const i of indices) {
                if (!candidatos[i].bbox) continue;
                const h = await DronObjetos.huella(this.vision.canvas, candidatos[i].bbox);
                candidatos[i].sim = DronObjetos.mejorParecido(h, huellas);
                // Objeto en la mano: una vista nueva que igual se le parece se guarda (otro ángulo del mismo objeto)
                if (!this.objeto && candidatos[i].sim >= this.ajustes.confirmacionUmbral && candidatos[i].sim < 0.9) s.recordarHuella(h);
                comparados++;
            }
            if (comparados) this._medirTiempos({ huella: performance.now() - t0 });
        }

        /** Objeto en la mano recién confirmado: se guarda su huella (clase + huella = qué objeto es). */
        async _huellaDelObjetoEnMano() {
            const s = this.seguidor.selector;
            const c = s.candidatoFijado;
            if (!c || s.huellasMano.length || !c.bbox) return;
            try {
                const t0 = performance.now();
                s.recordarHuella(await DronObjetos.huella(this.vision.canvas, c.bbox));
                this._medirTiempos({ huella: performance.now() - t0 });
            } catch (_) { /* sin huella: lo sigue por la clase */ }
        }

        /** Espera a que termine la inferencia en curso y pausa el ciclo (para el diagnóstico y la prueba en CPU). */
        async _pausar() {
            this._pausado = true;
            await this._inferenciaEnCurso?.catch(() => {});
        }

        /**
         * Modo técnico: analiza el cuadro actual con WebGL (GPU) y con el backend CPU de TensorFlow, para ver
         * si la GPU da otros puntajes. Pausa el ciclo mientras tanto. La CPU es lenta (segundos en el celular).
         * @returns {Promise<{ok:boolean, error?:string, webgl?:Array, cpu?:Array, msWebgl?:number, msCpu?:number, tamano?:string}>}
         */
        async probarCuadroEnCpu() {
            if (!this.modeloCargado) return { ok: false, error: 'Primero activá el seguimiento: el modelo no está cargado.' };
            if (typeof tf === 'undefined') return { ok: false, error: 'Falta TensorFlow.js.' };
            const lienzo = document.createElement('canvas');
            const anterior = tf.getBackend();
            await this._pausar();
            try {
                const m = this.vision.prepararLienzo(this.fuente, lienzo);
                if (!m) return { ok: false, error: 'No hay imagen para analizar.' };
                const resumen = preds => preds.map(p => ({ clase: p.class, score: p.score })).sort((a, b) => b.score - a.score);
                let t0 = performance.now();
                const webgl = resumen(await detectarCoco(this.vision.modelo, lienzo));
                const msWebgl = Math.round(performance.now() - t0);
                await tf.setBackend('cpu');
                t0 = performance.now();
                const cpu = resumen(await detectarCoco(this.vision.modelo, lienzo));
                const msCpu = Math.round(performance.now() - t0);
                return { ok: true, webgl, cpu, msWebgl, msCpu, tamano: `${m.cw}×${m.ch}`, backendAnterior: anterior };
            } catch (e) {
                return { ok: false, error: e?.message || String(e) };
            } finally {
                try { if (tf.getBackend() !== anterior) await tf.setBackend(anterior); } catch (_) { /* queda el que haya */ }
                this._pausado = false;
            }
        }

        /**
         * Diagnóstico para la clase: revisa la imagen, la placa de video, el modelo con una foto conocida y
         * lo que ve en el cuadro actual. Pausa el ciclo mientras tanto (unos segundos).
         * @param {HTMLImageElement} fotoPrueba foto conocida con una persona (img/prueba-persona.jpg)
         * @returns {Promise<{items:Array, conclusion:string}>}
         */
        async diagnosticar(fotoPrueba) {
            const ini = await this.inicializar();
            if (!ini.ok) return { items: [{ ok: false, titulo: 'Modelo', detalle: ini.error }], conclusion: `No se pudo cargar el detector: ${ini.error}` };
            const v = this.vision;
            const d = { backend: v.backend, float32: v.gpu ? v.gpu.float32 : null, pruebaPersonaCpu: null };
            const mejorPersona = preds => Math.max(0, ...preds.filter(p => p.class === 'person').map(p => p.score));
            const mejorCara = caras => Math.max(0, ...caras.map(c => c.p));
            const anterior = tf.getBackend();
            await this._pausar();
            try {
                // 1. Imagen: tamaño, brillo y si cambia
                const lienzo = document.createElement('canvas');
                const muestra = document.createElement('canvas');
                muestra.width = 16; muestra.height = 16;
                const m1 = v.prepararLienzo(this.fuente, lienzo);
                d.imagenOk = !!m1;
                if (m1) {
                    d.brillo = brilloMedio(lienzo, m1, muestra);
                    const huella = () => muestra.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, 16, 16).data;
                    const antes = Array.from(huella());
                    await new Promise(r => setTimeout(r, 500));
                    const m2 = v.prepararLienzo(this.fuente, lienzo);
                    if (m2) brilloMedio(lienzo, m2, muestra);
                    const despues = huella();
                    d.congelada = antes.every((x, i) => x === despues[i]);
                    // 2. Lo que ve en el cuadro actual (todo desde el 10 %)
                    const t0 = performance.now();
                    const preds = await detectarCoco(v.modelo, lienzo);
                    const caras = v.conCaras ? await DronCaras.detectar(lienzo, PUNTAJE_MINIMO_CRUDO) : [];
                    d.ms = performance.now() - t0;
                    d.personaCuadro = mejorPersona(preds);
                    d.caraCuadro = mejorCara(caras);
                }
                // 3. Foto de prueba con la placa de video y, si no da bien, con el procesador
                if (fotoPrueba) {
                    if (!fotoPrueba.complete) await new Promise(r => { fotoPrueba.onload = r; fotoPrueba.onerror = r; });
                    d.pruebaPersona = mejorPersona(await detectarCoco(v.modelo, fotoPrueba));
                    d.pruebaCara = v.conCaras ? mejorCara(await DronCaras.detectar(fotoPrueba, PUNTAJE_MINIMO_CRUDO)) : 0;
                    if (d.pruebaPersona < this.ajustes.umbralConfianza && anterior !== 'cpu') {
                        await tf.setBackend('cpu');
                        d.pruebaPersonaCpu = mejorPersona(await detectarCoco(v.modelo, fotoPrueba));
                    }
                } else {
                    d.pruebaPersona = 0;
                    d.pruebaCara = 0;
                }
            } catch (e) {
                return { items: [{ ok: false, titulo: 'Diagnóstico', detalle: e?.message || String(e) }], conclusion: `El diagnóstico falló: ${e?.message || e}` };
            } finally {
                try { if (tf.getBackend() !== anterior) await tf.setBackend(anterior); } catch (_) { /* queda el que haya */ }
                this._pausado = false;
            }
            return conclusionDiagnostico(d, this.ajustes);
        }

        _tickControl() {
            if (!this.activo || !this.seguidor) return;
            const { comando, estado } = this.seguidor.tickControl(performance.now());
            if (estado !== this._estadoAnterior) {
                const anterior = this._estadoAnterior;
                this._estadoAnterior = estado;
                if (typeof this.onEstado === 'function') this.onEstado(estado, anterior, this.info(estado));
            }
            if (typeof this.onComando === 'function') this.onComando(comando, this.info(estado));
        }

        /**
         * Recuadros como en RAC: cada candidato con su nombre y porcentaje, y el objetivo con el color del estado
         * (naranja confirmando, verde siguiendo). La etiqueta va arriba a la derecha del recuadro y NUNCA espejada.
         */
        _dibujar(candidatos) {
            const cv = this.canvasDebug;
            if (!cv) return;
            const fw = this.fuente.videoWidth || this.fuente.width || 0;
            const fh = this.fuente.videoHeight || this.fuente.height || 0;
            if (!fw || !fh) return;
            if (cv.width !== fw || cv.height !== fh) { cv.width = fw; cv.height = fh; }
            const ctx = cv.getContext('2d');
            ctx.setTransform(1, 0, 0, 1, 0, 0); // sin espejo
            ctx.clearRect(0, 0, fw, fh);
            const s = this.seguidor?.selector;
            const ob = s?.objetivo;
            const letra = Math.max(16, Math.round(fw / 26));
            ctx.font = `700 ${letra}px system-ui, sans-serif`;
            ctx.textBaseline = 'bottom';

            const etiqueta = (x, y, w, texto, color) => {
                const pad = Math.round(letra * 0.3);
                const ancho = ctx.measureText(texto).width + pad * 2;
                const alto = letra + pad;
                // Arriba a la derecha del recuadro; si no entra arriba, adentro
                const ex = Math.max(0, Math.min(fw - ancho, x + w - ancho));
                const ey = y - alto >= 0 ? y - alto : y;
                ctx.fillStyle = color;
                ctx.fillRect(ex, ey, ancho, alto);
                ctx.fillStyle = '#0b1220';
                ctx.fillText(texto, ex + pad, ey + alto - Math.round(pad / 2));
            };
            const pc = v => `${Math.round(v * 100)} %`;
            // Modo técnico: todo lo que ve COCO, aunque no se use; con "Objeto en la mano", por qué se descartó cada uno
            const tecnico = modoTecnicoVisible();
            const motivo = c => {
                if (!tecnico || !this._ultimaMano) return '';
                const v = this._ultimaMano.find(m => m.clase === c.clase && Math.abs(m.x - c.x) < 1e-6 && Math.abs(m.y - c.y) < 1e-6);
                return v ? ` · ${v.motivo}` : '';
            };
            const minimo = this._meta().tipo === 'mano' ? Math.min(this.ajustes.umbralConfianza, this.ajustes.manoUmbral) : this.ajustes.umbralConfianza;

            for (const c of candidatos) {
                if (c.conf < minimo) continue;
                if (ob && this._esObjetivo(c, ob)) continue;
                const nombre = this.objeto && typeof c.sim === 'number' ? `«${this.objeto.nombre}»`
                    : this._meta().tipo === 'mano' ? nombreEnMano(c) : nombreEspanol(c.clase);
                const conf = this.objeto && typeof c.sim === 'number' ? c.sim : c.conf;
                ctx.strokeStyle = 'rgba(147, 197, 253, 0.9)';
                ctx.lineWidth = Math.max(2, fw / 320);
                ctx.strokeRect(c.x * fw, c.y * fh, c.w * fw, c.h * fh);
                etiqueta(c.x * fw, c.y * fh, c.w * fw, `${nombre} ${pc(conf)}${motivo(c)}`, 'rgba(147, 197, 253, 0.95)');
            }
            if (tecnico) {
                // Lo que no se dibujó arriba: poca confianza u otras clases (con una persona solo se usan personas)
                const usados = this._meta().tipo === 'persona' ? d => d.clase === 'person' && d.score >= minimo : d => d.score >= minimo;
                ctx.setLineDash([6, 4]);
                for (const d of this._crudos) {
                    if (usados(d)) continue;
                    ctx.strokeStyle = 'rgba(203, 213, 225, 0.8)';
                    ctx.lineWidth = Math.max(1, fw / 480);
                    ctx.strokeRect(d.x * fw, d.y * fh, d.w * fw, d.h * fh);
                    const n = normalizarCandidato({ ...d, tipo: d.clase === 'person' ? 'cuerpo' : 'objeto' });
                    etiqueta(d.x * fw, d.y * fh, d.w * fw, `${nombreEspanol(d.clase)} ${pc(d.score)}${motivo(n)}`, 'rgba(203, 213, 225, 0.9)');
                }
                ctx.setLineDash([]);
            }
            if (tecnico && this._meta().tipo === 'mano') this._dibujarMano(ctx, fw, fh, etiqueta);
            if (ob) {
                const color = s.estado === 'siguiendo' ? '#22c55e' : '#f59e0b';
                const x = (ob.cx - ob.w / 2) * fw;
                const y = (ob.cy - ob.h / 2) * fh;
                ctx.strokeStyle = color;
                ctx.lineWidth = Math.max(3, fw / 160);
                ctx.strokeRect(x, y, ob.w * fw, ob.h * fh);
                etiqueta(x, y, ob.w * fw, `${s.nombre} ${pc(ob.conf || 0)}`, color);
            }
            // Cruz del centro
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(fw / 2 - 12, fh / 2); ctx.lineTo(fw / 2 + 12, fh / 2);
            ctx.moveTo(fw / 2, fh / 2 - 12); ctx.lineTo(fw / 2, fh / 2 + 12);
            ctx.stroke();
        }

        /** Modo técnico, objeto en la mano: zonas de las manos, muñecas, recorte ampliado y recuadro de la plantilla. */
        _dibujarMano(ctx, fw, fh, etiqueta) {
            const M = this._mano || {};
            ctx.lineWidth = Math.max(2, fw / 360);
            ctx.setLineDash([8, 5]);
            if (M.recorte) {
                ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
                ctx.strokeRect(M.recorte.x * fw, M.recorte.y * fh, M.recorte.w * fw, M.recorte.h * fh);
                etiqueta(M.recorte.x * fw, M.recorte.y * fh, M.recorte.w * fw, 'recorte ampliado', 'rgba(56, 189, 248, 0.9)');
            }
            for (const z of M.zonas || []) {
                ctx.strokeStyle = 'rgba(250, 204, 21, 0.95)';
                ctx.strokeRect(z.x * fw, z.y * fh, z.w * fw, z.h * fh);
                etiqueta(z.x * fw, (z.y + z.h) * fh + Math.max(16, fw / 26) * 1.3, z.w * fw, `mano ${z.lado} ${Math.round(z.p * 100)} %`, 'rgba(250, 204, 21, 0.95)');
                ctx.fillStyle = 'rgba(250, 204, 21, 0.95)';
                ctx.beginPath();
                ctx.arc(z.muneca.x * fw, z.muneca.y * fh, Math.max(4, fw / 160), 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.setLineDash([]);
            if (M.caja) {
                ctx.strokeStyle = 'rgba(244, 114, 182, 0.95)';
                ctx.strokeRect(M.caja.x * fw, M.caja.y * fh, M.caja.w * fw, M.caja.h * fh);
                etiqueta(M.caja.x * fw, (M.caja.y + M.caja.h) * fh + Math.max(16, fw / 26) * 1.3, M.caja.w * fw,
                    `plantilla ${Math.round((M.ncc ?? 0) * 100)} %`, 'rgba(244, 114, 182, 0.95)');
            }
        }

        /** ¿Este candidato es el objetivo? (para no dibujarlo dos veces) */
        _esObjetivo(c, ob) {
            const n = normalizarCandidato(c);
            return Math.abs(n.cx - ob.cx) < 0.05 + ob.w / 2 && Math.abs(n.cy - ob.cy) < 0.05 + ob.h / 2 && n.tipo === ob.tipo;
        }

        /**
         * Miniatura de "lo que ve el modelo": el lienzo analizado tal cual (con los bordes) y todas sus
         * detecciones, también las de otras clases y las de poca confianza, y las caras. Solo si está visible.
         */
        _dibujarMiniatura(crudos, caras = []) {
            const mini = this.miniatura;
            const v = this.vision;
            if (!mini || !mini.isConnected || mini.offsetParent === null || !v.marco) return;
            const ancho = Math.round(mini.clientWidth * (globalThis.devicePixelRatio || 1)) || 160;
            const escala = ancho / v.marco.cw;
            const alto = Math.max(1, Math.round(v.marco.ch * escala));
            if (mini.width !== ancho || mini.height !== alto) { mini.width = ancho; mini.height = alto; }
            const ctx = mini.getContext('2d');
            ctx.drawImage(v.canvas, 0, 0, ancho, alto);
            ctx.lineWidth = 2;
            ctx.font = `600 ${Math.max(10, Math.round(ancho / 22))}px system-ui, sans-serif`;
            for (const p of crudos || []) {
                const color = p.score >= this.ajustes.confirmacionUmbral ? '#22c55e' : p.score >= this.ajustes.umbralConfianza ? '#f59e0b' : 'rgba(203, 213, 225, 0.8)';
                ctx.strokeStyle = color;
                const [x, y, w, h] = p.bbox.map(n => n * escala);
                ctx.strokeRect(x, y, w, h);
                ctx.fillStyle = color;
                ctx.fillText(`${nombreEspanol(p.class)} ${Math.round(p.score * 100)}%`, x + 2, Math.max(10, y - 3));
            }
            // Caras (en coordenadas de la imagen original → lienzo analizado)
            const m = v.marco;
            ctx.strokeStyle = '#38bdf8';
            ctx.fillStyle = '#38bdf8';
            for (const f of caras) {
                const x = (m.dx + f.x * m.dw) * escala;
                const y = (m.dy + f.y * m.dh) * escala;
                ctx.strokeRect(x, y, f.w * m.dw * escala, f.h * m.dh * escala);
                ctx.fillText(`cara ${Math.round(f.p * 100)}%`, x + 2, Math.max(10, y - 3));
            }
        }

        _limpiarDebug() {
            const cv = this.canvasDebug;
            if (cv) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
        }
    }

    // ================================================================
    // Textos (cabina y pantalla de seguimiento)
    // ================================================================
    const pct = v => (v >= 0 ? '+' : '') + Math.round(v * 100);

    /** Comando en números (modo técnico): valores del "rc" del Tello, de -100 a 100. */
    function comandoEnNumeros(cmd) {
        return `giro ${pct(cmd.yaw)} · altura ${pct(cmd.ud)} · avance ${pct(cmd.fb)}`;
    }

    /**
     * Estado como en la tarjeta de RAC: título, explicación y color (naranja buscando o confirmando,
     * verde siguiendo, rojo perdido).
     * @returns {{titulo:string, texto:string, color:string}}
     */
    function estadoTarjeta(info) {
        if (info.imagenNegra) return { titulo: 'Sin imagen', texto: 'No llega imagen de la cámara.', color: 'error' };
        const n = info.nombre || 'Persona';
        switch (info.estado) {
            case 'buscando':
                if (info.objeto && info.noEncuentra) return { titulo: `No encuentro «${info.objeto}»`, texto: 'Probá con más fotos o más luz.', color: 'error' };
                if (info.mano) return { titulo: 'Buscando un objeto en la mano de la persona', texto: 'El dron queda quieto. Que la persona muestre el objeto (cualquiera) en la mano, o tocalo en la imagen.', color: 'advertencia' };
                return { titulo: 'Buscando objetivo...', texto: 'Apuntá a una persona u objeto, o tocá un recuadro para elegirlo.', color: 'advertencia' };
            case 'confirmando':
                if (info.retomando) return { titulo: `Retomando: ${n} (${info.confirmaciones}/${info.confirmacionVentana})`, texto: 'Lo volvió a ver: lo retoma solo.', color: 'advertencia' };
                return { titulo: `Confirmando: ${n} (${info.confirmaciones}/${info.confirmacionVentana})`, texto: 'Mantenelo en cuadro un momento.', color: 'advertencia' };
            case 'siguiendo':
                return { titulo: `Siguiendo: ${n}`, texto: info.objetivo?.tipo === 'cara' ? 'Sigue la cara.' : info.objetivo?.tipo === 'cuerpo' ? 'No ve la cara: sigue el cuerpo.'
                    : info.mano ? 'Sigue ese objeto aunque la persona lo mueva.' : 'Sigue el objeto.', color: 'exito' };
            case 'perdiendo':
                return { titulo: `Siguiendo: ${n}`, texto: 'No lo vio recién: el dron frena y espera a volver a verlo.', color: 'advertencia' };
            case 'perdido':
                return { titulo: 'Objetivo perdido', texto: info.mano || info.objeto
                    ? 'El dron queda quieto. Si el objeto vuelve a aparecer, lo sigue otra vez.'
                    : 'El dron queda quieto. Si vuelve a aparecer, lo retoma solo.', color: 'error' };
            default:
                return { titulo: 'Seguimiento detenido', texto: 'Tocá Seguir persona o Seguir objeto.', color: '' };
        }
    }

    /**
     * Estado corto para la etiqueta sobre la imagen: texto y color del punto.
     * @returns {{texto:string, color:string}}
     */
    function estadoCorto(info) {
        if (info.imagenNegra) return { texto: 'Sin imagen de la cámara', color: 'error' };
        const n = info.objeto ? `«${info.objeto}»` : (info.nombre || 'Persona');
        switch (info.estado) {
            case 'buscando':
                if (info.objeto && info.noEncuentra) return { texto: `No encuentro ${n}`, color: 'error' };
                return { texto: info.mano ? 'Buscando objeto en la mano' : 'Buscando objetivo', color: 'advertencia' };
            case 'confirmando': return { texto: `${info.retomando ? 'Retomando' : 'Confirmando'} ${info.confirmaciones}/${info.confirmacionVentana}`, color: 'advertencia' };
            case 'siguiendo': return { texto: `Siguiendo: ${n}`, color: 'exito' };
            case 'perdiendo': return { texto: `Siguiendo: ${n} (frena)`, color: 'advertencia' };
            case 'perdido': return { texto: 'Objetivo perdido', color: 'error' };
            default: return { texto: 'Seguimiento apagado', color: '' };
        }
    }

    /**
     * Rendimiento para el modo técnico, sobre el video: detecciones por segundo y lo que tarda cada parte
     * ("4,2 det/s · COCO 180 · caras 40 · lienzo 3 ms"). Las caras se buscan cada pocos cuadros y la huella
     * (MobileNet) solo con objetos: se muestran si se midieron.
     */
    function textoRendimiento(info) {
        if (info.calentando) return 'Calentando el análisis…';
        const t = info.tiempos || {};
        const partes = [`${String(info.fps || 0).replace('.', ',')} det/s`];
        if (t.coco !== null && t.coco !== undefined) partes.push(`COCO ${t.coco}`);
        if (t.caras !== null && t.caras !== undefined) partes.push(`caras ${t.caras}`);
        if (t.huella !== null && t.huella !== undefined) partes.push(`huella ${t.huella}`);
        if (t.pose !== null && t.pose !== undefined) partes.push(`manos ${t.pose}`);
        if (t.recorte !== null && t.recorte !== undefined) partes.push(`recorte ${t.recorte}`);
        if (t.plantilla !== null && t.plantilla !== undefined) partes.push(`plantilla ${t.plantilla}`);
        if (t.lienzo !== null && t.lienzo !== undefined) partes.push(`lienzo ${t.lienzo}`);
        return partes.length > 1 ? `${partes.join(' · ')} ms` : partes[0];
    }

    /**
     * Panel detallado (modo técnico): backend, FPS, demora, estado, imagen analizada y condiciones del control real.
     * Se ubica con la clase .panel-seguimiento de app.css.
     */
    class Panel {
        constructor(contenedor) {
            this.el = document.createElement('div');
            this.el.className = 'panel-seguimiento';
            contenedor.appendChild(this.el);
            this._ultimo = 0;
        }

        actualizar(info, forzar = false) {
            const ahora = performance.now();
            if (!forzar && ahora - this._ultimo < 200) return; // 5 veces por segundo alcanza
            this._ultimo = ahora;
            const backend = info.backend === 'webgl' ? 'WebGL (placa de video)' : `${String(info.backend || '?').toUpperCase()} (lento)`;
            const cond = info.condiciones;
            const lineaReal = !cond ? '' : cond.ok ? 'Seguir en vuelo: se cumplen las condiciones'
                : `Seguir en vuelo: todavía no (${cond.motivos[0]}${cond.motivos.length > 1 ? ` y ${cond.motivos.length - 1} más` : ''})`;
            const demora = info.edadMs !== null ? ` · hace ${info.edadMs} ms` : '';
            const img = info.imagen;
            const gpu = info.gpu ? ` · WebGL ${info.gpu.version}, float32 ${info.gpu.float32 ? 'sí' : 'no'}${info.gpu.empaquetado === false ? ', empaquetado apagado' : ''}` : '';
            const lineas = [
                `Visión (backend): ${backend} · ${info.fps} FPS (análisis por segundo) · ${info.inferenciaMs ?? '--'} ms por análisis${demora}`,
                `Tiempos (ms): ${textoRendimiento(info)}${info.liviano ? ' · imagen más chica (celular lento)' : ''}`,
                `Caras (BlazeFace): ${info.conCaras ? 'sí' : 'no cargó'} · estado: ${info.estado}${info.retomando ? ' (retomando)' : ''} · que cuentan: ${info.candidatos} · confirmó ${info.confirmadas ?? 0}, retomó ${info.retomadas ?? 0}`,
                info.mano && info.perfil ? `Equipo ${info.perfil.nombre} · manos (MoveNet) ${info.conPose ? 'sí' : 'no cargó'} · recorte ampliado: ${info.perfil.recorte}${info.metodo ? ` · encontrado ${info.metodo === 'tocado' ? 'tocándolo' : 'por la mano'}` : ''}${info.plantillaNcc !== null ? ` · plantilla ${Math.round(info.plantillaNcc * 100)} %` : ''}` : '',
                info.manoVistos?.length ? `En la mano: ${info.manoVistos.slice(0, 4).map(v => `${nombreEspanol(v.clase)} ${Math.round(v.conf * 100)} % (${v.motivo})`).join(' · ')}` : '',
                `Comando calculado (rc, de -100 a 100): ${comandoEnNumeros(info.comando)}`,
                img ? `Imagen: cámara ${img.fuente} → modelo ${img.analizada}${img.bordes ? ' con bordes' : ''} · brillo ${img.brillo ?? '--'}${gpu}` : '',
                info.imagenNegra ? 'ATENCIÓN: al modelo le llega una imagen negra' : '',
                lineaReal,
            ].filter(Boolean);
            this.el.textContent = lineas.join('\n');
        }

        destruir() {
            this.el.remove();
        }
    }

    /** Texto del resultado de "Probar este cuadro en CPU" (modo técnico). */
    function textoPruebaCpu(r, claseObjetivo = 'person') {
        if (!r.ok) return `No se pudo probar: ${r.error}`;
        const lista = l => (l.length ? l.map(d => `${nombreEspanol(d.clase)} ${Math.round(d.score * 100)} %`).join(', ') : 'nada');
        const mejor = l => Math.max(0, ...l.filter(d => d.clase === claseObjetivo).map(d => d.score));
        const g = mejor(r.webgl);
        const c = mejor(r.cpu);
        let conclusion = 'Los dos dan lo mismo: la GPU no es el problema (revisá la imagen, la luz o la distancia).';
        if (Math.abs(g - c) >= 0.15) {
            conclusion = c > g
                ? 'La CPU encuentra más que la GPU: el problema es la precisión de WebGL en este celular.'
                : 'La GPU encuentra más que la CPU: la diferencia no explica que no detecte.';
        }
        return [
            `Mismo cuadro (${r.tamano}), todo desde el 10 %:`,
            `WebGL (GPU, ${r.msWebgl} ms): ${lista(r.webgl)}`,
            `CPU (procesador, ${r.msCpu} ms): ${lista(r.cpu)}`,
            conclusion,
        ].join('\n');
    }

    /** Copia texto al portapapeles (con respaldo para WebViews sin API de portapapeles). */
    async function copiarTexto(texto) {
        try {
            if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(texto); return true; }
        } catch (_) { /* se intenta el respaldo */ }
        try {
            // Respaldo: un cuadro de texto invisible pero dentro de la pantalla (en algunos WebView de Android uno
            // corrido afuera no se puede seleccionar), enfocado y con todo el texto seleccionado
            const ta = document.createElement('textarea');
            ta.value = texto;
            ta.style.cssText = 'position:fixed; top:0; left:0; width:2em; height:2em; padding:0; border:0; opacity:0; font-size:16px;';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            ta.setSelectionRange(0, texto.length);
            const ok = document.execCommand('copy');
            ta.remove();
            return ok;
        } catch (_) {
            return false;
        }
    }

    // Partes puras y de pantalla accesibles para la cabina, la pantalla de seguimiento y las pruebas
    Seguimiento.AJUSTES_POR_DEFECTO = AJUSTES_POR_DEFECTO;
    Seguimiento.CLAVE_AJUSTES = CLAVE_AJUSTES;
    Seguimiento.LIMITES_CONTROL_REAL = LIMITES_CONTROL_REAL;
    Seguimiento.CONTEXTO_EN_EL_AIRE = CONTEXTO_EN_EL_AIRE;
    Seguimiento.ajustesActuales = ajustesActuales;
    Seguimiento.Controlador = Controlador;
    Seguimiento.Selector = Selector;
    Seguimiento.Seguidor = Seguidor;
    Seguimiento.combinarPersonas = combinarPersonas;
    Seguimiento.nombreEspanol = nombreEspanol;
    Seguimiento.objetosEnMano = objetosEnMano;
    Seguimiento.nombreEnMano = nombreEnMano;
    Seguimiento.bboxEnLienzo = bboxEnLienzo;
    Seguimiento.clasificarEnMano = clasificarEnMano;
    Seguimiento.MOTIVOS_MANO = MOTIVOS_MANO;
    Seguimiento.NO_EN_LA_MANO = NO_EN_LA_MANO;
    Seguimiento.comandoControlReal = comandoControlReal;
    Seguimiento.factorVelocidad = factorVelocidad;
    Seguimiento.alturaIdealObjeto = alturaIdealObjeto;
    Seguimiento.ALTURA_REAL_M = ALTURA_REAL_M;
    Seguimiento.textoRc = textoRc;
    Seguimiento.condicionesControlReal = condicionesControlReal;
    Seguimiento.conclusionDiagnostico = conclusionDiagnostico;
    Seguimiento.RANGOS = RANGOS;
    Seguimiento.validarAjustes = validarAjustes;
    Seguimiento.guardarAjustes = guardarAjustes;
    Seguimiento.restaurarAjustes = restaurarAjustes;
    Seguimiento.decidirSeguimiento = decidirSeguimiento;
    Seguimiento.cargarDetector = cargarDetector;
    Seguimiento.detectarCoco = detectarCoco;
    Seguimiento.recuadrosCoco = recuadrosCoco;
    Seguimiento.estadoCorto = estadoCorto;
    Seguimiento.textoRendimiento = textoRendimiento;
    Seguimiento.proyectarCaras = proyectarCaras;
    Seguimiento.estadoTarjeta = estadoTarjeta;
    Seguimiento.textoPruebaCpu = textoPruebaCpu;
    Seguimiento.marcoAnalisis = marcoAnalisis;
    Seguimiento.recuadroEnFuente = recuadroEnFuente;
    Seguimiento.Panel = Panel;
    Seguimiento.copiarTexto = copiarTexto;
    return Seguimiento;
})();

// En Node (pruebas automáticas) se exporta como módulo; en el navegador queda como global
if (typeof module !== 'undefined' && module.exports) module.exports = DronSeguimiento;
