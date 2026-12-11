/**
 * "Objeto en la mano" universal: encontrar la mano de la persona y seguir CUALQUIER objeto que tenga.
 *
 * - Pose (MoveNet Lightning, libs/movenet, 4,6 MB en float16): muñecas y codos de la persona. Solo se usa
 *   mientras se busca el objeto (al principio y otra vez si se pierde), nunca mientras se lo sigue.
 * - Zona de la mano: un cuadrado desde la muñeca hacia donde apunta el antebrazo (ahí está la mano y lo que
 *   sale de ella). Si COCO ve ahí un recuadro de cualquier clase, aunque sea con poca confianza, se usa ese;
 *   si no, los píxeles de la zona que no son piel, manga, ropa ni fondo ("Objeto desconocido").
 * - Mano vacía: casi todo lo de la zona es piel, manga, ropa o fondo → no hay objeto.
 * - Seguidor liviano: una plantilla en grises de 24 × 24 que se busca cerca de donde estaba (correlación
 *   normalizada, NCC). Perdido, se la busca en toda la imagen.
 * - Nombre: el de COCO solo con 80 % o más y la misma clase varias veces seguidas; si no, "Objeto desconocido".
 * - Perfil del equipo: con lo que tarda COCO después del calentamiento se eligen las caras, la pose y el
 *   recorte ampliado (equipos rápidos: más calidad; lentos: lo mínimo para llegar a 3 análisis por segundo).
 *
 * Todo lo que no toca el modelo es puro (se prueba con Node en tests/mano-universal.test.js).
 */
const DronManos = (() => {
    'use strict';

    // Puntos de MoveNet (17): 0 nariz, 1-2 ojos, 3-4 orejas, 5-6 hombros, 7-8 codos, 9-10 muñecas,
    // 11-12 caderas, 13-14 rodillas, 15-16 tobillos (pares: el primero es el izquierdo de la persona)
    const P = Object.freeze({ nariz: 0, hombroI: 5, hombroD: 6, codoI: 7, codoD: 8, munecaI: 9, munecaD: 10, caderaI: 11, caderaD: 12 });
    const LADO_POSE = 192;   // entrada de MoveNet Lightning
    const LADO_RECORTE = 256; // recorte de la persona (para la pose y para mirar los píxeles de la mano)
    const N_PLANTILLA = 24;   // plantilla del seguidor: 24 × 24 grises

    /** Reglas fijas (no se cambian desde Configuración). */
    const MANO = Object.freeze({
        poseMin: 0.25,            // puntaje mínimo de una muñeca
        codoMin: 0.2,             // y del codo (para la dirección del antebrazo)
        margenPersona: 1.25,      // recorte de la persona: cuadrado de 1,25 veces su lado mayor
        ladoAntebrazo: 1.3,       // lado de la zona: 1,3 antebrazos...
        ladoMinPersona: 0.14,     // ...y como mínimo el 14 % del alto de la persona...
        ladoMaxPersona: 0.4,      // ...y como mucho el 40 %
        ladoSinCodo: 0.18,        // sin codo: 18 % del alto de la persona, centrada en la muñeca
        avance: 0.45,             // centro de la zona: 0,45 antebrazos más allá de la muñeca
        cocoMin: 0.15,            // un recuadro de COCO en la zona cuenta desde el 15 %...
        cocoSeguro: 0.4,          // ...desde el 40 % aunque la zona parezca vacía; por debajo, con algo distinto en la zona
        cocoConPixeles: 0.04,     // (una mancha de al menos el 4 % de la zona)
        cubreZona: 0.3,           // parte del recuadro (o de la zona) que se tienen que superponer
        adentroMin: 0.35,         // al menos el 35 % del recuadro de COCO adentro de la zona
        tamanoZona: 6,            // un recuadro de COCO de hasta 6 veces la zona (más grande es el fondo: un colectivo)
        tamanoZonaRaro: 1.5,      // si su clase no se lleva en la mano (COCO llama "auto" a una cámara de fotos), hasta 1,5
                                  // veces la zona y con la mitad adentro (un perro al lado de la mano, no)
        desconocidoMin: 0.07,     // mano con objeto: una mancha de al menos el 7 % de la zona que no es piel, manga, ropa ni fondo
        desconocidoPleno: 0.3,    // con una mancha del 30 % o más, la evidencia es completa
        distanciaColor: 48,       // un píxel "es" de un color de referencia si está a menos de esto (RGB)
        fondoMin: 0.02,           // un color es "del fondo" si es al menos el 2 % del fondo
        recorteAlto: 0.55,        // persona más baja que esto (lejos): COCO también en el recorte ampliado de la mano
        nombreMinimo: 0.8,        // nombre de COCO solo desde el 80 %...
        nombreVentana: 3,         // ...y la misma clase en 3 detecciones seguidas
        plantillaMin: 0.5,        // correlación mínima para aceptar la plantilla
        plantillaActualizar: 0.75, // desde acá la plantilla se va adaptando (un 15 % por análisis)
    });

    const limitar = (v, a, b) => Math.min(b, Math.max(a, v));

    // ================================================================
    // Pose → zonas de la mano (puro)
    // ================================================================

    /**
     * Recorte cuadrado de la persona (en píxeles de la imagen original), centrado en su recuadro.
     * @param {{x,y,w,h}} persona normalizada
     */
    function recortePersona(persona, fw, fh, margen = MANO.margenPersona) {
        const lado = Math.max(persona.w * fw, persona.h * fh) * margen;
        const cx = (persona.x + persona.w / 2) * fw;
        const cy = (persona.y + persona.h / 2) * fh;
        return { x: cx - lado / 2, y: cy - lado / 2, lado };
    }

    /**
     * Salida de MoveNet ([17][3]: y, x, puntaje, normalizados al recorte) → puntos normalizados a la imagen original.
     * @returns {Array<{x:number, y:number, p:number}>}
     */
    function puntosEnFuente(salida, rec, fw, fh) {
        return salida.map(([y, x, p]) => ({ x: (rec.x + x * rec.lado) / fw, y: (rec.y + y * rec.lado) / fh, p }));
    }

    /**
     * Zonas de las manos: desde la muñeca, hacia donde apunta el antebrazo (codo → muñeca).
     * @param {Array<{x,y,p}>} kp puntos normalizados a la imagen original
     * @param {{x,y,w,h}} persona recuadro de la persona (normalizado)
     * @returns {Array<{lado:string, p:number, x,y,w,h, muneca:{x,y}, codo:{x,y}|null}>} normalizadas
     */
    function zonasDeMano(kp, persona, fw, fh, m = MANO) {
        const zonas = [];
        const altoP = persona.h * fh;
        for (const [lado, iM, iC] of [['izquierda', P.munecaI, P.codoI], ['derecha', P.munecaD, P.codoD]]) {
            const mu = kp[iM];
            if (!mu || mu.p < m.poseMin) continue;
            const co = kp[iC] && kp[iC].p >= m.codoMin ? kp[iC] : null;
            const wx = mu.x * fw;
            const wy = mu.y * fh;
            let cx = wx;
            let cy = wy;
            let L = m.ladoSinCodo * altoP;
            if (co) {
                const dx = wx - co.x * fw;
                const dy = wy - co.y * fh;
                const ante = Math.hypot(dx, dy);
                if (ante > 1) {
                    L = limitar(m.ladoAntebrazo * ante, m.ladoMinPersona * altoP, m.ladoMaxPersona * altoP);
                    cx = wx + m.avance * dx;
                    cy = wy + m.avance * dy;
                }
            }
            zonas.push({
                lado, p: mu.p,
                x: (cx - L / 2) / fw, y: (cy - L / 2) / fh, w: L / fw, h: L / fh,
                muneca: { x: mu.x, y: mu.y }, codo: co ? { x: co.x, y: co.y } : null,
            });
        }
        return zonas;
    }

    // ================================================================
    // Píxeles de la zona: ¿hay un objeto o es la mano sola? (puro)
    // Imagen: {data (RGBA), width, height}; cajas en píxeles de esa imagen.
    // ================================================================

    /**
     * Piel (YCrCb, el rango clásico de Chai y Ngan: Cr 133-173, Cb 77-127). Más ancho tomaba como piel a los objetos
     * naranjas o marrones (una taza, una tabla de madera).
     */
    function esPiel(r, g, b) {
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
        const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
        return y > 40 && cr >= 133 && cr <= 173 && cb >= 77 && cb <= 127;
    }

    /** Color medio de una caja (o null si queda afuera). */
    function colorMedio(img, c) {
        const x0 = Math.max(0, Math.floor(c.x)); const y0 = Math.max(0, Math.floor(c.y));
        const x1 = Math.min(img.width, Math.ceil(c.x + c.w)); const y1 = Math.min(img.height, Math.ceil(c.y + c.h));
        let r = 0; let g = 0; let b = 0; let n = 0;
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const i = (y * img.width + x) * 4;
                r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
            }
        }
        return n ? [r / n, g / n, b / n] : null;
    }

    const binDe = (r, g, b) => ((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6); // 4 × 4 × 4 = 64 colores

    /**
     * Histograma de colores (64) de toda la imagen menos `excluir` (el recuadro de la persona): el fondo.
     * @returns {Float32Array|null}
     */
    function histogramaFondo(img, excluir, paso = 3) {
        const h = new Float32Array(64);
        let n = 0;
        for (let y = 0; y < img.height; y += paso) {
            for (let x = 0; x < img.width; x += paso) {
                if (excluir && x >= excluir.x && x < excluir.x + excluir.w && y >= excluir.y && y < excluir.y + excluir.h) continue;
                const i = (y * img.width + x) * 4;
                h[binDe(img.data[i], img.data[i + 1], img.data[i + 2])]++;
                n++;
            }
        }
        if (n < 50) return null;
        for (let i = 0; i < 64; i++) h[i] /= n;
        return h;
    }

    const cerca = (r, g, b, c, d) => !!c && Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]) < d * 1.7;

    /**
     * Mira los píxeles de la zona (grilla de 32 × 32): cuáles no son piel, manga, ropa ni fondo (lo "desconocido") y
     * la mancha conectada más grande de eso. Un objeto en la mano es una mancha compacta; en una mano vacía lo
     * distinto queda en puntos sueltos.
     * @param {Object} refs {manga:[r,g,b]|null, torso:[r,g,b]|null, fondo:Float32Array|null}
     * @returns {{fraccion:number, mancha:number, caja:{x,y,w,h}|null, n:number}} fraccion: todo lo distinto;
     *   mancha: la mancha más grande (las dos, sobre los puntos de la zona); caja: el recuadro de la mancha (píxeles)
     */
    function analizarZona(img, zona, refs, m = MANO) {
        const N = 32;
        const distinto = new Uint8Array(N * N);
        const dentro = new Uint8Array(N * N);
        let n = 0;
        let total = 0;
        for (let j = 0; j < N; j++) {
            const y = Math.floor(zona.y + (j + 0.5) * zona.h / N);
            if (y < 0 || y >= img.height) continue;
            for (let i = 0; i < N; i++) {
                const x = Math.floor(zona.x + (i + 0.5) * zona.w / N);
                if (x < 0 || x >= img.width) continue;
                n++;
                dentro[j * N + i] = 1;
                const k = (y * img.width + x) * 4;
                const r = img.data[k]; const g = img.data[k + 1]; const b = img.data[k + 2];
                if (esPiel(r, g, b) || cerca(r, g, b, refs.manga, m.distanciaColor) || cerca(r, g, b, refs.torso, m.distanciaColor)) continue;
                if (refs.fondo && refs.fondo[binDe(r, g, b)] >= m.fondoMin) continue;
                distinto[j * N + i] = 1;
                total++;
            }
        }
        if (!n) return { fraccion: 0, mancha: 0, caja: null, n: 0 };
        // Mancha conectada más grande (vecinos de 4 lados)
        const visto = new Uint8Array(N * N);
        const pila = [];
        let mejor = null;
        for (let s0 = 0; s0 < N * N; s0++) {
            if (!distinto[s0] || visto[s0]) continue;
            let cnt = 0; let x0 = N; let x1 = -1; let y0 = N; let y1 = -1;
            pila.push(s0); visto[s0] = 1;
            while (pila.length) {
                const c = pila.pop();
                const cx = c % N; const cy = (c - cx) / N;
                cnt++;
                if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
                for (const v of [cx > 0 ? c - 1 : -1, cx < N - 1 ? c + 1 : -1, cy > 0 ? c - N : -1, cy < N - 1 ? c + N : -1]) {
                    if (v >= 0 && distinto[v] && !visto[v]) { visto[v] = 1; pila.push(v); }
                }
            }
            if (!mejor || cnt > mejor.cnt) mejor = { cnt, x0, x1, y0, y1 };
        }
        const celdaX = zona.w / N; const celdaY = zona.h / N;
        const caja = mejor && mejor.cnt >= 6
            ? { x: zona.x + mejor.x0 * celdaX, y: zona.y + mejor.y0 * celdaY, w: (mejor.x1 - mejor.x0 + 1) * celdaX, h: (mejor.y1 - mejor.y0 + 1) * celdaY }
            : null;
        return { fraccion: total / n, mancha: mejor ? mejor.cnt / n : 0, caja, n };
    }

    /** Mano sola (sin objeto): lo que no es piel, manga, ropa ni fondo no llega a formar una mancha del tamaño de un objeto. */
    function manoVacia(analisis, m = MANO) {
        return !analisis || (analisis.mancha ?? analisis.fraccion) < m.desconocidoMin;
    }

    /** Colores de referencia en el recorte de la persona: manga (mitad del antebrazo), ropa (pecho) y fondo. */
    function referencias(img, puntos, personaEnImg) {
        const lado = Math.max(4, Math.round(Math.min(img.width, img.height) * 0.03));
        const parche = (x, y) => colorMedio(img, { x: x - lado / 2, y: y - lado / 2, w: lado, h: lado });
        const refs = { manga: null, mangaD: null, torso: null, fondo: null };
        const ok = p => p && p.p >= MANO.codoMin;
        const [mi, md, ci, cd] = [puntos[P.munecaI], puntos[P.munecaD], puntos[P.codoI], puntos[P.codoD]];
        if (ok(mi) && ok(ci)) refs.manga = parche((mi.x + ci.x) / 2, (mi.y + ci.y) / 2);
        if (ok(md) && ok(cd)) refs.mangaD = parche((md.x + cd.x) / 2, (md.y + cd.y) / 2);
        const [hi, hd, ki, kd] = [puntos[P.hombroI], puntos[P.hombroD], puntos[P.caderaI], puntos[P.caderaD]];
        if (ok(hi) && ok(hd)) {
            const yPecho = ok(ki) && ok(kd) ? (hi.y + hd.y) * 0.35 + (ki.y + kd.y) * 0.15 : (hi.y + hd.y) / 2 + lado * 2;
            refs.torso = parche((hi.x + hd.x) / 2, yPecho);
        }
        refs.fondo = histogramaFondo(img, personaEnImg);
        return refs;
    }

    // ================================================================
    // Candidatos (puro)
    // ================================================================

    const area = c => Math.max(0, c.w) * Math.max(0, c.h);
    function interseccion(a, b) {
        const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        return w > 0 && h > 0 ? w * h : 0;
    }
    /** Intersección sobre la unión. */
    function iou(a, b) {
        const i = interseccion(a, b);
        return i ? i / (area(a) + area(b) - i) : 0;
    }

    /**
     * El mejor recuadro de COCO de cada zona: CUALQUIER clase menos persona (COCO llama "auto" a una cámara de fotos en
     * la mano: el nombre lo decide después la regla del 80 %), desde el 15 %, que se superponga con la zona (30 % del
     * recuadro o de la zona), de hasta 6 veces la zona y no más grande que la persona (si no, es el fondo).
     * @param {Array} dets detecciones normalizadas {clase, score, x, y, w, h}
     * @param {Set} [noEnLaMano] clases que no se llevan en la mano: valen solo si su recuadro es del tamaño de la mano
     * @returns {Array<object|null>} una por zona
     */
    function objetosEnZonas(dets, zonas, persona, noEnLaMano = null, m = MANO) {
        return zonas.map(z => {
            let mejor = null;
            let puntaje = 0;
            for (const d of dets) {
                if (d.clase === 'person' || d.score < m.cocoMin) continue;
                if ((persona && area(d) > area(persona)) || area(d) > m.tamanoZona * area(z)) continue;
                const i = interseccion(d, z);
                const cubre = i / Math.max(1e-9, Math.min(area(d), area(z)));
                // Y buena parte del recuadro adentro de la zona (un perro al lado de la mano queda casi todo afuera)
                if (cubre < m.cubreZona || i < m.adentroMin * area(d)) continue;
                if (noEnLaMano && noEnLaMano.has(d.clase) && (area(d) > m.tamanoZonaRaro * area(z) || i < 0.5 * area(d))) continue;
                const p = d.score * cubre;
                if (p > puntaje) { puntaje = p; mejor = d; }
            }
            return mejor;
        });
    }

    /**
     * Candidatos a "objeto en la mano" de una persona: con el recuadro de COCO de la zona (aunque tenga poca
     * confianza) o, si no hay, lo desconocido de la zona. La mano sola no da candidato.
     * `conf` es la evidencia de que hay un objeto en esa mano (puntaje de la muñeca × objeto).
     * @param {Array} zonas de zonasDeMano
     * @param {Array<object|null>} cocoPorZona de objetosEnZonas
     * @param {Array<{fraccion, caja}|null>} pixeles por zona (analizarZona, en coordenadas normalizadas)
     * @returns {Array<{clase, score, x,y,w,h, tipo:'objeto', enMano:true, fuente:'coco'|'desconocido', cocoClase?, cocoScore?, zona}>}
     */
    function candidatosDeMano(zonas, cocoPorZona, pixeles, m = MANO) {
        const out = [];
        zonas.forEach((z, i) => {
            const d = cocoPorZona[i];
            const px = pixeles[i];
            const vacia = manoVacia(px, m);
            const fuerza = Math.min(1, z.p + 0.3);
            const evidenciaPx = px ? Math.min(1, (px.mancha ?? px.fraccion) / m.desconocidoPleno) : 0;
            // conf: desde 50 % (ya pasó el filtro de la mano sola) hasta 99 % con muñeca clara y mucha evidencia
            if (d && (d.score >= m.cocoSeguro || (px && (px.mancha ?? px.fraccion) >= m.cocoConPixeles))) {
                const conf = Math.min(0.99, Math.max(d.score, 0.5 + 0.5 * fuerza * Math.max(d.score, evidenciaPx)));
                out.push({ clase: d.clase, score: conf, conf, x: d.x, y: d.y, w: d.w, h: d.h, tipo: 'objeto', enMano: true,
                    fuente: 'coco', cocoClase: d.clase, cocoScore: d.score, zona: z });
            } else if (!vacia) {
                const c = px.caja || z;
                const conf = Math.min(0.99, 0.5 + 0.5 * fuerza * evidenciaPx);
                out.push({ clase: 'objeto', score: conf, conf, x: c.x, y: c.y, w: c.w, h: c.h, tipo: 'objeto', enMano: true,
                    fuente: 'desconocido', zona: z });
            }
        });
        return out;
    }

    /** Persona dueña de la mano: la más grande, con premio por estar centrada. */
    function personaPrincipal(personas) {
        if (!personas.length) return null;
        const puntaje = p => p.h * (1 - 0.5 * Math.min(1, Math.abs(p.x + p.w / 2 - 0.5) / 0.5));
        return personas.reduce((a, b) => (puntaje(b) > puntaje(a) ? b : a));
    }

    /**
     * Tocaron (x, y) con "Objeto en la mano": el recuadro de COCO (no persona) más chico que contiene el toque o,
     * si no hay, una zona alrededor (un cuarto del alto de la persona tocada, o un 18 % del lado menor de la imagen).
     * @returns {{x,y,w,h, clase:string, score:number, fuente:'coco'|'zona'}}
     */
    function eleccionEnPunto(dets, x, y, fw, fh, noEnLaMano) {
        const contiene = d => x >= d.x && x <= d.x + d.w && y >= d.y && y <= d.y + d.h;
        const objetos = dets.filter(d => d.clase !== 'person' && !(noEnLaMano && noEnLaMano.has(d.clase)) && d.score >= MANO.cocoMin && contiene(d));
        if (objetos.length) {
            const d = objetos.reduce((a, b) => (area(b) < area(a) ? b : a));
            return { x: d.x, y: d.y, w: d.w, h: d.h, clase: d.clase, score: d.score, fuente: 'coco' };
        }
        const persona = dets.filter(d => d.clase === 'person' && contiene(d)).reduce((a, b) => (!a || area(b) < area(a) ? b : a), null);
        const lado = persona ? 0.25 * persona.h * fh : 0.18 * Math.min(fw, fh);
        const w = lado / fw;
        const h = lado / fh;
        return { x: limitar(x - w / 2, 0, 1 - w), y: limitar(y - h / 2, 0, 1 - h), w, h, clase: 'objeto', score: 0, fuente: 'zona' };
    }

    /** Recorte ampliado alrededor de las zonas (píxeles de la imagen original): para ver objetos chicos de lejos. */
    function recorteDeZonas(zonas, fw, fh, factor = 1.8) {
        if (!zonas.length) return null;
        const x0 = Math.min(...zonas.map(z => z.x)) * fw; const x1 = Math.max(...zonas.map(z => z.x + z.w)) * fw;
        const y0 = Math.min(...zonas.map(z => z.y)) * fh; const y1 = Math.max(...zonas.map(z => z.y + z.h)) * fh;
        const lado = Math.max(x1 - x0, y1 - y0) * factor;
        return { x: (x0 + x1) / 2 - lado / 2, y: (y0 + y1) / 2 - lado / 2, lado };
    }

    /**
     * Detecciones de COCO en un recorte (píxeles del lienzo de `lado`) → normalizadas a la imagen original.
     * @param {Array<{class, score, bbox:[x,y,w,h]}>} preds
     */
    function deRecorte(preds, rec, lado, fw, fh) {
        const k = lado / rec.lado;
        return preds.filter(q => q.class !== 'person').map(q => ({
            clase: q.class, score: q.score, recorte: true,
            x: (rec.x + q.bbox[0] / k) / fw, y: (rec.y + q.bbox[1] / k) / fh, w: q.bbox[2] / k / fw, h: q.bbox[3] / k / fh,
        }));
    }

    // ================================================================
    // Nombre del objeto (puro)
    // ================================================================

    /**
     * Nombre de COCO solo si las últimas `nombreVentana` detecciones asociadas al objeto son de la misma clase con
     * 80 % o más; si no, null ("Objeto desconocido").
     * @param {Array<{clase:string|null, score:number}>} historial más nuevo al final (clase null = sin COCO)
     */
    function claseSegura(historial, m = MANO) {
        const n = m.nombreVentana;
        if (!historial || historial.length < n) return null;
        const ult = historial.slice(-n);
        const c = ult[0].clase;
        if (!c || c === 'objeto') return null;
        return ult.every(h => h.clase === c && h.score >= m.nombreMinimo) ? c : null;
    }

    // ================================================================
    // Seguidor por plantilla (puro): grises + correlación normalizada (NCC)
    // ================================================================

    /** Imagen RGBA → grises {g, w, h}. */
    function grises(img) {
        const g = new Float32Array(img.width * img.height);
        const d = img.data;
        for (let i = 0, k = 0; i < g.length; i++, k += 4) g[i] = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
        return { g, w: img.width, h: img.height };
    }

    /** Muestrea la caja (píxeles) en una grilla n × n (bilineal) y la normaliza (media 0, desvío 1). null si es plana. */
    function muestrear(gr, c, n = N_PLANTILLA, out = new Float32Array(n * n)) {
        let suma = 0;
        for (let j = 0; j < n; j++) {
            const y = limitar(c.y + (j + 0.5) * c.h / n - 0.5, 0, gr.h - 1.001);
            const y0 = Math.floor(y); const fy = y - y0;
            for (let i = 0; i < n; i++) {
                const x = limitar(c.x + (i + 0.5) * c.w / n - 0.5, 0, gr.w - 1.001);
                const x0 = Math.floor(x); const fx = x - x0;
                const k = y0 * gr.w + x0;
                const v = (gr.g[k] * (1 - fx) + gr.g[k + 1] * fx) * (1 - fy) + (gr.g[k + gr.w] * (1 - fx) + gr.g[k + gr.w + 1] * fx) * fy;
                out[j * n + i] = v;
                suma += v;
            }
        }
        const media = suma / (n * n);
        let var2 = 0;
        for (let i = 0; i < out.length; i++) { out[i] -= media; var2 += out[i] * out[i]; }
        const desvio = Math.sqrt(var2 / out.length);
        if (desvio < 2) return null; // sin textura: no sirve para seguir
        for (let i = 0; i < out.length; i++) out[i] /= desvio;
        return out;
    }

    /** Plantilla de la caja (píxeles de `gr`), o null si no tiene textura. */
    function plantilla(gr, c) {
        return muestrear(gr, c);
    }

    const _tmp = new Float32Array(N_PLANTILLA * N_PLANTILLA);
    /** Correlación normalizada entre la plantilla y la caja (de -1 a 1). */
    function correlacion(gr, c, tpl) {
        const v = muestrear(gr, c, N_PLANTILLA, _tmp);
        if (!v) return -1;
        let s = 0;
        for (let i = 0; i < v.length; i++) s += v[i] * tpl[i];
        return s / v.length;
    }

    /**
     * Busca la plantilla alrededor de `previa` (píxeles): primero a pasos de 1/6 del lado, después afinando.
     * @param {Array<Float32Array>} plantillas se queda con la que mejor coincide
     * @param {{radio?:number, escalas?:number[], global?:boolean}} op radio en lados de la caja; global = toda la imagen
     * @returns {{caja:{x,y,w,h}, ncc:number}|null}
     */
    function buscarPlantilla(gr, plantillas, previa, op = {}) {
        const tpls = [...new Set(plantillas.filter(Boolean))];
        if (!tpls.length || !previa) return null;
        const escalas = op.escalas || (op.global ? [0.75, 1, 1.3] : [0.9, 1, 1.1]);
        const mejores = []; // los 2 mejores de cada tamaño en la pasada gruesa (con su paso), para afinar cada uno
        const evaluar = (x, y, w, h) => {
            if (w < 6 || h < 6 || x + w < 2 || y + h < 2 || x > gr.w - 2 || y > gr.h - 2) return -2;
            let v = -2;
            for (const t of tpls) v = Math.max(v, correlacion(gr, { x, y, w, h }, t));
            return v;
        };
        const cx = previa.x + previa.w / 2;
        const cy = previa.y + previa.h / 2;
        for (const e of escalas) {
            const w = previa.w * e; const h = previa.h * e;
            // En toda la imagen, como mucho ~40 × 30 lugares por escala (si no, un objeto chico tarda mucho)
            const paso = Math.max(1, op.global ? Math.max(Math.min(w, h) / 4, gr.w / 40) : Math.min(w, h) / 6);
            const r = (op.radio ?? 1.2) * Math.max(previa.w, previa.h);
            // Centros posibles: cerca de donde estaba o, en la búsqueda global, en toda la imagen
            const [x0, x1] = op.global ? [w / 2, gr.w - w / 2] : [cx - r, cx + r];
            const [y0, y1] = op.global ? [h / 2, gr.h - h / 2] : [cy - r, cy + r];
            const deEsta = [];
            for (let y = y0; y <= y1; y += paso) {
                for (let x = x0; x <= x1; x += paso) {
                    const v = evaluar(x - w / 2, y - h / 2, w, h);
                    if (deEsta.length < 2 || v > deEsta[1].ncc) {
                        deEsta.push({ caja: { x: x - w / 2, y: y - h / 2, w, h }, ncc: v, paso });
                        deEsta.sort((a, b) => b.ncc - a.ncc);
                        if (deEsta.length > 2) deEsta.pop();
                    }
                }
            }
            mejores.push(...deEsta);
        }
        mejores.sort((a, b) => b.ncc - a.ncc);
        if (!mejores.length || mejores[0].ncc <= -2) return null;
        // Afinar alrededor de cada uno: a un tercio del paso grueso, y después a 1 píxel
        let mejor = mejores[0];
        for (const m of mejores) {
            let b = m;
            for (const fino of [Math.max(1, m.paso / 3), 1]) {
                const base = b.caja;
                const radio = fino === 1 ? 1 : m.paso;
                for (let dy = -radio; dy <= radio + 1e-9; dy += fino) {
                    for (let dx = -radio; dx <= radio + 1e-9; dx += fino) {
                        const v = evaluar(base.x + dx, base.y + dy, base.w, base.h);
                        if (v > b.ncc) b = { caja: { x: base.x + dx, y: base.y + dy, w: base.w, h: base.h }, ncc: v, paso: m.paso };
                    }
                }
            }
            if (b.ncc > mejor.ncc) mejor = b;
        }
        return { caja: mejor.caja, ncc: mejor.ncc };
    }

    /** Adapta la plantilla de a poco a lo que se ve ahora (el objeto gira o cambia la luz). */
    function mezclarPlantilla(tpl, nueva, f = 0.15) {
        if (!tpl) return nueva;
        if (!nueva) return tpl;
        const out = new Float32Array(tpl.length);
        let var2 = 0;
        for (let i = 0; i < tpl.length; i++) { out[i] = (1 - f) * tpl[i] + f * nueva[i]; var2 += out[i] * out[i]; }
        const d = Math.sqrt(var2 / out.length) || 1;
        for (let i = 0; i < out.length; i++) out[i] /= d;
        return out;
    }

    // ================================================================
    // Perfil del equipo (puro)
    // ================================================================

    /**
     * Elige cuánto trabajo hace el seguimiento según lo que tarda COCO en este equipo (ya calentado).
     * - rápido (hasta 110 ms): caras más seguido y el recorte ampliado de la mano siempre.
     * - medio (hasta 220 ms): como hasta ahora; el recorte ampliado solo si la persona está lejos.
     * - lento (más): como hasta ahora; el recorte ampliado solo con la persona lejos y un análisis sí y otro no.
     * "Seguir persona" en los equipos medios y lentos queda exactamente como antes.
     * @returns {{nombre:string, carasCada:number|null, carasCadaSiguiendo:number|null, recorte:'siempre'|'lejos'|'alternado'}}
     */
    function perfilEquipo(msCoco) {
        if (Number.isFinite(msCoco) && msCoco <= 110) return { nombre: 'rápido', carasCada: 2, carasCadaSiguiendo: 3, recorte: 'siempre' };
        if (Number.isFinite(msCoco) && msCoco <= 220) return { nombre: 'medio', carasCada: null, carasCadaSiguiendo: null, recorte: 'lejos' };
        return { nombre: 'lento', carasCada: null, carasCadaSiguiendo: null, recorte: 'alternado' };
    }

    /** Distancia aproximada a la persona por el alto de su recuadro (a ~2 m ocupa el 75 % del alto). */
    function distanciaAproximada(altoPersona) {
        if (!(altoPersona > 0)) return null;
        return Math.round(limitar(1.5 / altoPersona, 0.3, 15) * 10) / 10;
    }

    // ================================================================
    // Modelo (navegador)
    // ================================================================
    let _modelo = null;
    let _promesa = null;

    /** Carga MoveNet una sola vez (y lo calienta). */
    function cargar() {
        if (_modelo) return Promise.resolve(_modelo);
        if (!_promesa) {
            _promesa = (async () => {
                if (typeof tf === 'undefined') throw new Error('Falta TensorFlow.js');
                const m = await tf.loadGraphModel('./libs/movenet/model.json');
                const cero = tf.zeros([1, LADO_POSE, LADO_POSE, 3], 'int32');
                const r = m.execute(cero);
                await r.data();
                tf.dispose([cero, r]);
                _modelo = m;
                return m;
            })().catch(e => { _promesa = null; throw e; });
        }
        return _promesa;
    }

    const cargado = () => !!_modelo;

    /** Dibuja el recorte `rec` (píxeles de la fuente, puede salirse) en `lienzo` (lado × lado), con negro afuera. */
    function dibujarRecorte(fuente, rec, lienzo, lado) {
        const fw = fuente.videoWidth || fuente.naturalWidth || fuente.width;
        const fh = fuente.videoHeight || fuente.naturalHeight || fuente.height;
        if (lienzo.width !== lado || lienzo.height !== lado) { lienzo.width = lado; lienzo.height = lado; }
        const ctx = lienzo.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, lado, lado);
        const sx = Math.max(0, rec.x); const sy = Math.max(0, rec.y);
        const ex = Math.min(fw, rec.x + rec.lado); const ey = Math.min(fh, rec.y + rec.lado);
        if (ex <= sx || ey <= sy) return ctx;
        const k = lado / rec.lado;
        ctx.drawImage(fuente, sx, sy, ex - sx, ey - sy, (sx - rec.x) * k, (sy - rec.y) * k, (ex - sx) * k, (ey - sy) * k);
        return ctx;
    }

    /**
     * Copia de `origen` con solo la caja de la persona (un poco más ancha) y negro alrededor: así la pose no se
     * confunde con otra persona que entra en el recorte cuadrado.
     */
    function soloPersona(origen, destino, caja, margen = 0.08) {
        const L = origen.width;
        if (destino.width !== L || destino.height !== origen.height) { destino.width = L; destino.height = origen.height; }
        const ctx = destino.getContext('2d');
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, destino.width, destino.height);
        const x = Math.max(0, caja.x - caja.w * margen); const y = Math.max(0, caja.y - caja.h * margen / 2);
        const w = Math.min(destino.width, caja.x + caja.w * (1 + margen)) - x;
        const h = Math.min(destino.height, caja.y + caja.h * (1 + margen / 2)) - y;
        if (w > 0 && h > 0) ctx.drawImage(origen, x, y, w, h, x, y, w, h);
        return destino;
    }

    /**
     * Pose en un lienzo cuadrado (el recorte de la persona).
     * @returns {Promise<Array<[number, number, number]>>} 17 puntos (y, x, puntaje) normalizados al lienzo
     */
    async function pose(lienzo) {
        const m = await cargar();
        const t = tf.tidy(() => tf.image.resizeBilinear(tf.browser.fromPixels(lienzo), [LADO_POSE, LADO_POSE]).toInt().expandDims(0));
        const r = m.execute(t);
        const d = await r.data();
        tf.dispose([t, r]);
        const puntos = [];
        for (let i = 0; i < 17; i++) puntos.push([d[i * 3], d[i * 3 + 1], d[i * 3 + 2]]);
        return puntos;
    }

    return {
        P, MANO, LADO_POSE, LADO_RECORTE, N_PLANTILLA,
        recortePersona, puntosEnFuente, zonasDeMano,
        esPiel, colorMedio, histogramaFondo, analizarZona, manoVacia, referencias,
        iou, interseccion, objetosEnZonas, candidatosDeMano, personaPrincipal, eleccionEnPunto, recorteDeZonas, deRecorte,
        claseSegura,
        grises, plantilla, correlacion, buscarPlantilla, mezclarPlantilla,
        perfilEquipo, distanciaAproximada,
        cargar, cargado, dibujarRecorte, soloPersona, pose,
    };
})();

// Para las pruebas con Node
if (typeof module !== 'undefined' && module.exports) module.exports = DronManos;
