/**
 * Avisos de la app (los "toast" de App.mostrarToast): la regla de cuál se muestra, sin DOM ni timers.
 * Grupo 5: Control de Sistemas y Dron — EEST N° 1 de Vicente López "Eduardo Ader"
 *
 *  - Uno solo a la vez.
 *  - El mismo mensaje no se repite: si ya se ve, solo se alarga; si se mostró hace poco (repetirMs), no vuelve.
 *  - Uno nuevo de igual o más importancia reemplaza al que se ve. Uno menos importante (por ejemplo, "info"
 *    mientras se ve un error) espera a que termine el actual (como mucho 2 en espera).
 *
 * App.mostrarToast la usa así: pedir() al llegar un aviso y terminar() cuando vence el que se ve.
 */

// eslint-disable-next-line no-unused-vars
const Avisos = (() => {
    'use strict';

    const IMPORTANCIA = Object.freeze({ error: 3, advertencia: 2, info: 1, exito: 1 });
    const importancia = tipo => IMPORTANCIA[tipo] || 1;

    class ColaAvisos {
        /** @param {{repetirMs?:number, maxEnEspera?:number}} [opciones] */
        constructor({ repetirMs = 6000, maxEnEspera = 2 } = {}) {
            this.repetirMs = repetirMs;
            this.maxEnEspera = maxEnEspera;
            this.actual = null;        // {texto, tipo, duracion} que se ve ahora
            this.enEspera = [];
            this._cerrados = new Map(); // texto → cuándo dejó de verse
        }

        /**
         * Llega un aviso.
         * @param {{texto:string, tipo?:string, duracion?:number}} aviso
         * @param {number} t tiempo en ms
         * @returns {{accion:'mostrar'|'extender'|'esperar'|'ignorar', aviso:Object}}
         *   mostrar: dibujarlo en lugar del actual; extender: es el mismo que se ve (reiniciar su tiempo).
         */
        pedir(aviso, t) {
            const a = { tipo: 'info', duracion: 3500, ...aviso };
            if (this.actual && this.actual.texto === a.texto) {
                this.actual.duracion = Math.max(this.actual.duracion, a.duracion);
                return { accion: 'extender', aviso: this.actual };
            }
            const cerrado = this._cerrados.get(a.texto);
            if (cerrado !== undefined && t - cerrado < this.repetirMs) return { accion: 'ignorar', aviso: a };
            if (this.enEspera.some(e => e.texto === a.texto)) return { accion: 'ignorar', aviso: a };
            if (this.actual && importancia(a.tipo) < importancia(this.actual.tipo)) {
                if (this.enEspera.length >= this.maxEnEspera) this.enEspera.shift();
                this.enEspera.push(a);
                return { accion: 'esperar', aviso: a };
            }
            if (this.actual) this._cerrados.set(this.actual.texto, t);
            this.actual = a;
            return { accion: 'mostrar', aviso: a };
        }

        /**
         * Venció el aviso que se ve.
         * @param {number} t tiempo en ms
         * @returns {Object|null} el próximo a mostrar (el que esperaba), o null
         */
        terminar(t) {
            if (this.actual) this._cerrados.set(this.actual.texto, t);
            this.actual = null;
            // Los que esperaban y ya se mostraron hace poco no vuelven
            while (this.enEspera.length) {
                const sig = this.enEspera.shift();
                const cerrado = this._cerrados.get(sig.texto);
                if (cerrado !== undefined && t - cerrado < this.repetirMs) continue;
                this.actual = sig;
                return sig;
            }
            // Limpieza: los cerrados hace mucho ya no hace falta recordarlos
            for (const [texto, tc] of this._cerrados) if (t - tc >= this.repetirMs) this._cerrados.delete(texto);
            return null;
        }
    }

    return { ColaAvisos, IMPORTANCIA };
})();

// En Node (pruebas automáticas) se exporta como módulo; en el navegador queda como global
if (typeof module !== 'undefined' && module.exports) module.exports = Avisos;
