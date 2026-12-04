/**
 * Adaptadores de Dron — Grupo 5: Control de Sistemas y Dron
 * EEST N° 1 de Vicente López "Eduardo Ader" — 7° 2°
 *
 * Patrón Adapter: la cabina (dron.js) habla siempre con la misma interfaz y
 * cada adaptador traduce al protocolo concreto. Solo hay dos:
 *  - TelloAdapter:          DJI Ryze Tello por UDP (SDK 1.3) a través del plugin nativo DronNative.
 *  - SimulatorDroneAdapter: simulador en el navegador, para practicar sin dron.
 *
 * DronNativo centraliza el contrato con el plugin Java (DronNativePlugin.java).
 * Si cambiás un nombre de método o de evento, cambialo en los dos lados.
 */

// eslint-disable-next-line no-unused-vars
const DronAdaptadores = (() => {
    'use strict';

    // ============================================================
    // 0. CONTRATO CON EL PLUGIN NATIVO (fuente de verdad: DronNativePlugin.java)
    // ============================================================
    //  Todo lo que va al Tello (comandos, rc y emergency) sale de UN solo socket con el mismo puerto local.
    //  enviarComando({host, puerto, mensaje, timeoutMs}) -> {respuesta, puertoLocal, desde?, error?, causa?}
    //      (nunca rechaza: si no hay respuesta, respuesta = 'timeout'; si se canceló la espera, 'cancelado';
    //       causa: 'timeout' | 'cancelado' | 'puerto' (no se pudo abrir un puerto local) | 'envio')
    //  enviarSinRespuesta({host, puerto, mensaje})       -> {enviado}     (para rc y emergency)
    //  cancelarEsperas({comando?})                        -> {canceladas}  (sin comando: todas)
    //  iniciarEscucha({puerto}) / detenerEscucha({puerto})
    //  vincularRedWifi() -> {vinculada, motivo, red, causa, ipLocal, esRedTello, vpn}
    //      red: 'wifi' | 'datos' | 'ninguna' | 'otra'; causa: '' | 'sin_red' | 'vpn'
    //      (la red del Tello es la WiFi donde el celular tiene una dirección 192.168.10.x)
    //  pantallaCompleta({activa}) -> {}                   sin barras de Android y acostado, o como estaba
    //  info() -> {version, sdkAndroid, redVinculada, red, puertoLocalComandos, ipLocal, vpn, ultimoError}
    //  diagnostico() -> {version, sdkAndroid, modelo, nombreWifi, redes:[{tipo, ip, internet, primerPlano, elegida}],
    //      vpn, redVinculada, ipLocal, esRedTello, bindProceso, pedidoDeRed,
    //      socketComandos:{abierto, puertoLocal, puertoPreferido, puertoPreferidoOcupado, vinculadoAlWifi, errorPuerto, errorVinculo},
    //      escuchas:[{puerto, errorVinculo}], errores:[...], ultimoError}   (desde la 2.4.0)
    //  cerrarConexion() -> {}                             cierra el socket de comandos y suelta la red
    //  Eventos: 'telemetria' {raw, puerto},
    //           'videoPaquete' {data (base64), tamano, paquetes, perdida, perdidasTotales} y
    //           'respuestaUdp' {texto, desde, puertoLocal, comando, sinEspera} (cada respuesta que llega del dron)
    const DronNativo = {
        EVENTO_TELEMETRIA: 'telemetria',
        EVENTO_VIDEO: 'videoPaquete',
        EVENTO_RESPUESTA: 'respuestaUdp',

        disponible() {
            return !!Plataforma.pluginDron();
        },

        _plugin() {
            const p = Plataforma.pluginDron();
            if (!p) throw new Error('Hace falta la app instalada en el celular para hablar con el dron.');
            return p;
        },

        /** Envía un comando y espera la respuesta. Devuelve {respuesta, error, puertoLocal, desde}. Nunca rechaza. */
        async enviarComando(host, puerto, mensaje, timeoutMs = 5000) {
            try {
                const r = await this._plugin().enviarComando({ host, puerto, mensaje, timeoutMs });
                const respuesta = String(r?.respuesta ?? '').trim();
                return { respuesta: respuesta || 'sin respuesta', error: r?.error || null, causa: r?.causa || null, puertoLocal: r?.puertoLocal ?? null, desde: r?.desde || null };
            } catch (e) {
                return { respuesta: 'error', error: e?.message || String(e), causa: 'plugin', puertoLocal: null, desde: null };
            }
        },

        /** Los comandos que esperan respuesta (solo los iguales a `comando`, si se indica) terminan ya con "cancelado". */
        async cancelarEsperas(comando = '') {
            try { return await this._plugin().cancelarEsperas({ comando }); } catch (_) { return { canceladas: 0 }; }
        },

        /** Envía sin esperar respuesta (rc, emergency). No bloquea. */
        enviarSinRespuesta(host, puerto, mensaje) {
            try {
                const p = this._plugin().enviarSinRespuesta({ host, puerto, mensaje });
                if (p && typeof p.catch === 'function') p.catch(() => {});
            } catch (_) { /* sin plugin: nada que hacer */ }
        },

        iniciarEscucha(puerto) {
            return this._plugin().iniciarEscucha({ puerto });
        },

        async detenerEscucha(puerto) {
            try { await this._plugin().detenerEscucha({ puerto }); } catch (_) { /* ya cerrada */ }
        },

        async vincularRedWifi() {
            try {
                return await this._plugin().vincularRedWifi();
            } catch (e) {
                return { vinculada: false, motivo: e?.message || String(e), causa: 'plugin' };
            }
        },

        info() {
            return this._plugin().info();
        },

        /** Todo lo que sabe el plugin (redes, socket, últimos errores). null si no hay plugin o es viejo. */
        async diagnostico() {
            try { return await this._plugin().diagnostico(); } catch (_) { return null; }
        },

        /** Cierra el socket de comandos y suelta la red del Tello (al salir de la cabina). */
        async cerrarConexion() {
            try { await this._plugin().cerrarConexion(); } catch (_) { /* plugin viejo o sin plugin */ }
        },

        /** Pantalla completa acostada (true) o normal (false). Si el plugin es viejo, no hace nada. */
        async pantallaCompleta(activa) {
            try { await this._plugin().pantallaCompleta({ activa }); } catch (_) { /* queda como estaba */ }
        },

        /**
         * Registra un oyente de evento y devuelve un objeto con remove().
         * (En Capacitor 5 addListener devuelve el handle directo; se acepta también una Promise.)
         */
        escuchar(evento, callback) {
            const h = this._plugin().addListener(evento, callback);
            return {
                remove: async () => {
                    try { const handle = await h; await handle?.remove?.(); } catch (_) { /* nada */ }
                },
            };
        },
    };

    /** true si la respuesta del Tello es "ok". */
    function esOk(respuesta) {
        return String(respuesta ?? '').trim().toLowerCase() === 'ok';
    }

    /**
     * Mensaje simple (una línea) para cuando no se pudo conectar, según la causa real.
     * Pura: la usan la cabina y Prueba Tello, y la prueban tests/conexion.test.js.
     * @param {{sinPlugin?:boolean, faltaPlugin?:boolean, red?:Object, comando?:Object, diag?:Object}} d
     *   red: lo que devolvió vincularRedWifi(); comando: el último resultado de "command"; diag: diagnostico()
     * @returns {{causa:string, mensaje:string}}
     */
    function causaDeConexion({ sinPlugin = false, faltaPlugin = false, red = null, comando = null, diag = null } = {}) {
        if (sinPlugin) {
            return faltaPlugin
                ? { causa: 'sin_plugin', mensaje: 'Falta el plugin nativo del dron en esta app. Instalá de nuevo el APK del dron.' }
                : { causa: 'navegador', mensaje: 'Para manejar el dron hace falta la app instalada en el celular.' };
        }
        const vpn = !!(red?.vpn || diag?.vpn);
        const ip = red?.ipLocal || diag?.ipLocal || '';
        const ocupado = diag?.socketComandos?.puertoPreferidoOcupado;
        if (comando?.causa === 'puerto') {
            return { causa: 'puerto', mensaje: 'El puerto 8889 está ocupado y no se pudo abrir otro. Cerrá la app del todo y volvé a abrirla.' };
        }
        if (red && !red.vinculada) {
            if (red.causa === 'vpn' || vpn) {
                return { causa: 'vpn', mensaje: 'Hay una VPN prendida (por ejemplo, "Wi-Fi seguro" de Samsung) y no deja hablar con el dron. Apagala y tocá Reconectar.' };
            }
            return { causa: 'sin_red', mensaje: 'No se encontró la red del Tello. Conectá el WiFi del celular a TELLO-… y tocá Reconectar.' };
        }
        if (ip && !ip.startsWith('192.168.10.')) {
            return { causa: 'otra_red', mensaje: `El celular está en otro WiFi (${ip}), no en el del Tello. Conectalo a TELLO-… y tocá Reconectar.` };
        }
        if (comando?.causa === 'envio') {
            return { causa: 'envio', mensaje: 'No se pudo mandar nada al dron por el WiFi. Apagá y prendé el WiFi del celular y tocá Reconectar.' };
        }
        if (vpn) {
            return { causa: 'vpn', mensaje: 'Hay una VPN prendida (por ejemplo, "Wi-Fi seguro" de Samsung) y no deja hablar con el dron. Apagala y tocá Reconectar.' };
        }
        return {
            causa: 'sin_respuesta',
            mensaje: 'El dron no respondió a "command". Apagalo y prendelo, esperá que la luz parpadee y tocá Reconectar.'
                + (ocupado ? ` (El puerto 8889 estaba ocupado: se usó el ${diag.socketComandos.puertoLocal}.)` : ''),
        };
    }

    /** Texto del diagnostico() del plugin, para "Copiar informe" y "Copiar registro de comandos". */
    function textoDiagnostico(d) {
        if (!d) return ['Plugin: sin diagnóstico (no hay plugin o es anterior a la 2.4.0).'];
        const sc = d.socketComandos || {};
        const si = v => (v ? 'sí' : 'no');
        const lineas = [
            `Plugin DronNative v${d.version} · Android SDK ${d.sdkAndroid} · ${d.modelo || ''}`.trim(),
            `WiFi: ${d.nombreWifi || 'sin dato'} · IP del celular en la red elegida: ${d.ipLocal || 'ninguna'} (${d.esRedTello ? 'es la red del Tello' : 'NO es 192.168.10.x'})`,
            `Red vinculada: ${si(d.redVinculada)} · toda la app usa esa red: ${si(d.bindProceso)} · pedido de red activo: ${si(d.pedidoDeRed)} · VPN: ${si(d.vpn)}`,
            `Socket de comandos: ${sc.abierto ? `abierto en el puerto ${sc.puertoLocal}` : 'cerrado'} · puerto ${sc.puertoPreferido} ocupado: ${si(sc.puertoPreferidoOcupado)} · vinculado al WiFi: ${si(sc.vinculadoAlWifi)}`,
        ];
        if (sc.errorPuerto) lineas.push(`  Error del puerto: ${sc.errorPuerto}`);
        if (sc.errorVinculo) lineas.push(`  Error al vincular: ${sc.errorVinculo}`);
        lineas.push(`Escuchas: ${(d.escuchas || []).map(e => `${e.puerto}${e.errorVinculo ? ` (sin vincular: ${e.errorVinculo})` : ''}`).join(', ') || 'ninguna'}`);
        lineas.push('Redes del celular:');
        for (const r of d.redes || []) {
            lineas.push(`  - ${r.tipo}${r.ip ? ` ${r.ip}` : ''} · internet: ${si(r.internet)}${r.primerPlano === undefined ? '' : ` · primer plano: ${si(r.primerPlano)}`}${r.elegida ? ' · ELEGIDA' : ''}`);
        }
        lineas.push(`Último error del plugin: ${d.ultimoError || 'ninguno'}`);
        if ((d.errores || []).length) lineas.push('Errores del plugin:', ...d.errores.map(e => `  ${e}`));
        return lineas;
    }

    /**
     * Unifica los nombres de campos que pueden venir de la API, de la caché o del perfil por defecto.
     */
    function normalizarPerfil(perfil) {
        if (!perfil) return {};
        const clon = { ...perfil };
        const entero = (v, def) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : def; };
        clon.ip = clon.ip || clon.ip_dron || '192.168.10.1';
        clon.ip_dron = clon.ip;
        clon.puerto_comando = entero(clon.puerto_comando ?? clon.puerto_cmd, 8889);
        clon.puerto_cmd = clon.puerto_comando;
        clon.puerto_estado = entero(clon.puerto_estado ?? clon.puerto_telemetria, 8890);
        clon.puerto_video = entero(clon.puerto_video, 11111);
        clon.tipo_adaptador = String(clon.tipo_adaptador || clon.tipo_protocolo || 'simulador').toLowerCase();
        clon.tipo_protocolo = clon.tipo_adaptador;
        return clon;
    }

    const esperar = ms => new Promise(r => setTimeout(r, ms));
    // Conexión: intentos de "command" y cuánto se espera cada respuesta
    const INTENTOS_COMMAND = 3;
    const ESPERA_COMMAND_MS = 3000;
    const limitar = (v, min, max) => Math.max(min, Math.min(max, v));

    // ============================================================
    // 1. CLASE BASE
    // ============================================================
    class DroneAdapter {
        constructor(perfil) {
            this.perfil = normalizarPerfil(perfil);
            this.conectado = false;
            this.enVuelo = false;
            // null = todavía no llegó el dato (la cabina muestra "--")
            this.telemetria = {
                bateria: null,     // %
                altura: null,      // cm
                velocidad: null,   // cm/s
                tiempoVuelo: null, // s con motores encendidos
                estado: 'desconectado',
            };
            // Momento (ms) del último paquete de telemetría REAL. Lo usa el failsafe.
            this.ultimaTelemetriaTs = 0;
            this.oyentesTelemetria = [];
            this.intervaloBucleRC = null;
            this.rcPausado = false;
            // Failsafe: si es true no sale NINGÚN comando automático (ni rc ni keep-alive)
            this.enviosSuspendidos = false;
            // Se incrementa en cada emergencia: un despegue en curso no debe marcar "en vuelo" después
            this.generacionEmergencia = 0;
            // Ejes RC normalizados a -100..100 (formato del comando "rc a b c d")
            this.valoresRC = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
            this.frecuenciaRCHz = 15;
            // La cabina lo define para mostrar avisos que solo interesan en el modo técnico
            this.onAvisoTecnico = null;
        }

        _avisoTecnico(texto) {
            if (typeof this.onAvisoTecnico === 'function') {
                try { this.onAvisoTecnico(texto); } catch (e) { console.error(e); }
            }
        }

        async conectar() { throw new Error('conectar() no implementado'); }
        async enviarComando() { throw new Error('enviarComando() no implementado'); }
        async despegar() { throw new Error('despegar() no implementado'); }
        async aterrizar() { throw new Error('aterrizar() no implementado'); }

        async desconectar() {
            this.detenerBucleRC();
            this.conectado = false;
            this.enVuelo = false;
            this.enviosSuspendidos = false;
            this.telemetria.estado = 'desconectado';
            this.notificarTelemetria();
        }

        async detenerEmergencia() {
            this.generacionEmergencia++;
            this.detenerRC();
            this.enVuelo = false;
            this.enviosSuspendidos = false;
            this.telemetria.estado = 'motores apagados';
            this.notificarTelemetria();
        }

        // ---- Control continuo (rc) ----

        /**
         * Actualiza SOLO los ejes recibidos, en [-1, 1]. Los demás quedan como estaban.
         * Así los dos joysticks (o giroscopio + joystick) no se pisan entre sí.
         * @param {{lr?: number, fb?: number, ud?: number, yaw?: number}} ejes
         */
        actualizarEjes(ejes = {}) {
            const a = v => limitar(Math.round((Number(v) || 0) * 100), -100, 100);
            if ('lr' in ejes)  this.valoresRC.roll     = a(ejes.lr);
            if ('fb' in ejes)  this.valoresRC.pitch    = a(ejes.fb);
            if ('ud' in ejes)  this.valoresRC.throttle = a(ejes.ud);
            if ('yaw' in ejes) this.valoresRC.yaw      = a(ejes.yaw);
        }

        /**
         * Manda ya los ejes actuales, sin esperar al próximo ciclo del bucle (lo usan los botones al soltar,
         * para frenar en el acto). Mismas condiciones que el bucle: en vuelo, sin pausa y sin failsafe.
         */
        enviarEjesYa() {
            if (this.conectado && this.enVuelo && !this.rcPausado && !this.enviosSuspendidos) this._enviarEjes?.(this.valoresRC);
        }

        /** Pone los cuatro ejes en cero. */
        detenerRC() {
            this.valoresRC = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
        }

        /** Freno: ejes en cero y "rc 0 0 0 0" inmediato, sin esperar respuesta. */
        frenar() {
            this.detenerRC();
        }

        /** Pausa el envío continuo de rc (mientras corre "land", para no interferir). */
        pausarRC() {
            this.detenerRC();
            this.rcPausado = true;
        }

        /**
         * Failsafe: deja de mandar todo comando automático (rc continuo y keep-alive).
         * Si el enlace está caído a medias, así el Tello activa su aterrizaje automático
         * (~15 s sin recibir comandos). Se levanta solo cuando el dron queda en tierra
         * (aterrizaje confirmado o emergencia) o al desconectar.
         */
        suspenderEnviosAutomaticos() {
            this.detenerRC();
            this.enviosSuspendidos = true;
        }

        iniciarBucleRC(callbackEnvio) {
            this.detenerBucleRC();
            const intervaloMs = Math.round(1000 / this.frecuenciaRCHz);
            this.intervaloBucleRC = setInterval(() => {
                if (this.conectado && this.enVuelo && !this.rcPausado && !this.enviosSuspendidos && callbackEnvio) {
                    callbackEnvio(this.valoresRC);
                }
            }, intervaloMs);
        }

        detenerBucleRC() {
            if (this.intervaloBucleRC) {
                clearInterval(this.intervaloBucleRC);
                this.intervaloBucleRC = null;
            }
        }

        // ---- Video (lo implementa el Tello) ----
        tieneVideo() { return false; }
        async iniciarVideo() { return false; }

        // ---- Telemetría ----

        obtenerTelemetria() {
            return { ...this.telemetria };
        }

        agregarOyenteTelemetria(callback) {
            if (typeof callback === 'function') this.oyentesTelemetria.push(callback);
        }

        notificarTelemetria() {
            const copia = this.obtenerTelemetria();
            for (const cb of this.oyentesTelemetria) {
                try { cb(copia); } catch (e) { console.error(e); }
            }
        }
    }

    // ============================================================
    // 2. SIMULADOR (navegador)
    // ============================================================
    class SimulatorDroneAdapter extends DroneAdapter {
        constructor(perfil) {
            super(perfil);
            this.intervaloSimulador = null;
            // Para pruebas del failsafe: si es true, el simulador deja de "mandar" telemetría.
            this.pausarTelemetria = false;
        }

        async enviarComando(cmd) {
            cmd = String(cmd || '').trim().toLowerCase();
            const [accion, valorTxt] = cmd.split(/\s+/);
            const valor = parseInt(valorTxt, 10) || 0;
            await esperar(100);
            if (accion === 'battery?') return String(Math.round(this.telemetria.bateria ?? 0));
            return 'ok';
        }

        async conectar() {
            await esperar(500);
            this.conectado = true;
            this.telemetria.bateria = 100;
            this.telemetria.altura = 0;
            this.telemetria.velocidad = 0;
            this.telemetria.tiempoVuelo = 0;
            this.telemetria.estado = 'en tierra';
            this.ultimaTelemetriaTs = Date.now();
            this.notificarTelemetria();

            // Física básica: el rc mueve la altura y la velocidad
            this.iniciarBucleRC((rc) => {
                const deltaCm = (rc.throttle / 100) * 8;
                this.telemetria.altura = limitar((this.telemetria.altura || 0) + deltaCm, 30, 1000);
                this.telemetria.velocidad = Math.round(Math.sqrt(rc.roll ** 2 + rc.pitch ** 2));
            });

            // "Paquete de telemetría" cada 500 ms
            this.intervaloSimulador = setInterval(() => {
                if (!this.conectado || this.pausarTelemetria) return;
                if (this.enVuelo) {
                    this.telemetria.bateria = Math.max(0, this.telemetria.bateria - 0.1);
                    this.telemetria.tiempoVuelo += 0.5;
                } else {
                    this.telemetria.velocidad = 0;
                }
                this.ultimaTelemetriaTs = Date.now();
                this.notificarTelemetria();
            }, 500);
            return true;
        }

        async desconectar() {
            if (this.intervaloSimulador) {
                clearInterval(this.intervaloSimulador);
                this.intervaloSimulador = null;
            }
            await super.desconectar();
        }

        async despegar() {
            if (!this.conectado) throw new Error('El simulador no está conectado.');
            const gen = this.generacionEmergencia;
            await esperar(800);
            if (gen !== this.generacionEmergencia) throw new Error('Despegue cancelado por emergencia.');
            this.enVuelo = true;
            this.telemetria.altura = 80;
            this.telemetria.estado = 'en vuelo';
            this.notificarTelemetria();
            return true;
        }

        async aterrizar() {
            this.detenerRC();
            await esperar(800);
            this.enVuelo = false;
            this.enviosSuspendidos = false;
            this.telemetria.altura = 0;
            this.telemetria.velocidad = 0;
            this.telemetria.estado = 'en tierra';
            this.notificarTelemetria();
            return true;
        }

        async detenerEmergencia() {
            await super.detenerEmergencia();
            this.telemetria.altura = 0;
            this.telemetria.velocidad = 0;
            this.notificarTelemetria();
            return true;
        }
    }

    // ============================================================
    // 3. DJI TELLO (UDP, SDK 1.3, vía plugin nativo)
    // ============================================================
    class TelloAdapter extends DroneAdapter {
        constructor(perfil) {
            super(perfil);
            this.ip = this.perfil.ip;
            this.puertoComando = this.perfil.puerto_comando;
            this.puertoEstado = this.perfil.puerto_estado;
            this.puertoVideo = this.perfil.puerto_video;
            this.intervaloKeepAlive = null;
            this.comandosEnCurso = 0;
            this.redVinculada = null;
            this.ultimaRespuestaCommand = null;
            this.red = null;             // 'wifi' | 'datos' | 'ninguna' | 'otra' (según el plugin)
            this._oyentesNativos = [];   // handles con remove()
            this._escuchasAbiertas = new Set();
            // Motores: el campo "time" de la telemetría avanza solo con los motores encendidos
            this._tiempoMotor = null;
            this._motorAvanzoTs = 0;
            // Registro de comandos y respuestas (modo técnico: "Copiar registro de comandos")
            this.registro = [];
            this.videoBytes = 0;
            this.videoPerdidas = 0;
            // Último resultado completo de un comando con respuesta y causa de la última falla de conexión
            this.ultimoResultado = null;
            this.ultimaCausa = null;
        }

        _registrar(texto) {
            const hora = new Date().toLocaleTimeString();
            this.registro.push(`[${hora}] ${texto}`);
            if (this.registro.length > 300) this.registro.shift();
        }

        registroTexto() {
            return [
                `Red: ${this.red || 'sin dato'} · video: ${this.videoBytes.toLocaleString()} bytes, ${this.videoPerdidas} pérdidas de paquetes detectadas`,
                ...this.registro,
            ].join('\n');
        }

        async enviarComando(cmd, timeoutMs = 8000) {
            this.comandosEnCurso++;
            this._registrar(`TX "${cmd}"`);
            try {
                const r = await DronNativo.enviarComando(this.ip, this.puertoComando, cmd, timeoutMs);
                const { respuesta, error, puertoLocal } = r;
                this.ultimoResultado = { comando: cmd, ...r };
                this._registrar(`Resultado de "${cmd}": "${respuesta}"${error ? ` (${error})` : ''}${puertoLocal ? ` · puerto local ${puertoLocal}` : ''}`);
                return respuesta;
            } finally {
                this.comandosEnCurso--;
            }
        }

        /** true si la telemetría dice que está en el aire: altura de 30 cm o más y motores encendidos. */
        enVueloSegunTelemetria() {
            const ahora = Date.now();
            return (this.telemetria.altura || 0) >= 30
                && ahora - this._motorAvanzoTs < 2500
                && ahora - this.ultimaTelemetriaTs < 1500;
        }

        _enviarEjes(rc) {
            this._enviarRC(rc);
        }

        _enviarRC(rc) {
            DronNativo.enviarSinRespuesta(this.ip, this.puertoComando, `rc ${rc.roll} ${rc.pitch} ${rc.throttle} ${rc.yaw}`);
        }

        async _abrirEscucha(puerto) {
            await DronNativo.iniciarEscucha(puerto);
            this._escuchasAbiertas.add(puerto);
        }

        async _liberarRecursos() {
            if (this.intervaloKeepAlive) {
                clearInterval(this.intervaloKeepAlive);
                this.intervaloKeepAlive = null;
            }
            this.detenerBucleRC();
            const oyentes = this._oyentesNativos.splice(0);
            await Promise.all(oyentes.map(h => h.remove()));
            const puertos = [...this._escuchasAbiertas];
            this._escuchasAbiertas.clear();
            await Promise.all(puertos.map(p => DronNativo.detenerEscucha(p)));
        }

        async conectar() {
            if (!DronNativo.disponible()) {
                const { causa, mensaje } = causaDeConexion({ sinPlugin: true, faltaPlugin: Plataforma.faltaPlugin });
                this.ultimaCausa = causa;
                throw Object.assign(new Error(mensaje), { causa });
            }
            await this._liberarRecursos();
            this.ultimaCausa = null;

            // Telemetría y respuestas: los oyentes van ANTES de "command" para no perder los primeros paquetes
            this._oyentesNativos.push(DronNativo.escuchar(DronNativo.EVENTO_TELEMETRIA, (d) => this.procesarStringEstado(d?.raw)));
            // Cada respuesta que llega del dron, con su puerto (para el registro del modo técnico)
            this._oyentesNativos.push(DronNativo.escuchar(DronNativo.EVENTO_RESPUESTA, (d) => {
                const para = d?.comando ? `para "${d.comando}"` : 'sin comando esperando';
                this._registrar(`RX "${d?.texto}" de ${d?.desde} → puerto local ${d?.puertoLocal} (${para})`);
            }));

            // Hasta 3 intentos. En cada uno se vuelve a pedir la red del Tello (si el WiFi se reconectó o
            // Android todavía no lo dejaba usar, el plugin recrea el socket vinculado a la red nueva).
            let red = null;
            let resp = '';
            for (let intento = 1; intento <= INTENTOS_COMMAND && !esOk(resp); intento++) {
                if (intento > 1) await esperar(500);
                // 1. Forzar el uso del WiFi del Tello aunque no tenga internet (y aunque estén prendidos los datos)
                red = await DronNativo.vincularRedWifi();
                this.redVinculada = !!red?.vinculada;
                this.red = red?.red || null;
                this._registrar(`Intento ${intento}: red ${this.red || 'sin dato'}${red?.ipLocal ? ` (${red.ipLocal})` : ''}, ${red?.vinculada ? 'vinculada' : 'sin vincular'}: ${red?.motivo || 'sin motivo'}`);

                // 2. Escuchar telemetría (8890) ya vinculada a esa red y ANTES de "command"
                if (!this._escuchasAbiertas.has(this.puertoEstado)) {
                    try {
                        await this._abrirEscucha(this.puertoEstado);
                    } catch (e) {
                        await this._liberarRecursos();
                        this.ultimaCausa = 'puerto_telemetria';
                        throw Object.assign(new Error(`No se pudo abrir el puerto ${this.puertoEstado} para recibir los datos del dron. Cerrá la app del todo y volvé a abrirla.`),
                            { causa: 'puerto_telemetria', detalle: e?.message || String(e) });
                    }
                }

                // 3. Modo SDK
                resp = await this.enviarComando('command', ESPERA_COMMAND_MS);
                if (this.ultimoResultado?.causa === 'puerto') break; // no hay puerto: reintentar no sirve
            }
            this.ultimaRespuestaCommand = resp;
            if (!esOk(resp)) {
                const diag = await DronNativo.diagnostico();
                const comando = this.ultimoResultado;
                await this._liberarRecursos();
                // Que "Reconectar" empiece de cero: socket nuevo y pedido de red nuevo
                await DronNativo.cerrarConexion();
                const { causa, mensaje } = causaDeConexion({ red, comando, diag });
                this.ultimaCausa = causa;
                this._registrar(`No conectó (${causa}): ${mensaje}`);
                const err = new Error(mensaje);
                err.causa = causa;
                // El detalle técnico lo muestra el modo técnico
                err.detalle = [
                    `respuesta: "${resp}"${comando?.error ? ` (${comando.error})` : ''}`,
                    `red: ${this.red || 'sin dato'}${red?.ipLocal ? ` ${red.ipLocal}` : ''} ${this.redVinculada ? 'vinculada' : `sin vincular (${red?.motivo || 'sin motivo'})`}`,
                    comando?.puertoLocal ? `puerto local ${comando.puertoLocal}` : '',
                    diag?.ultimoError ? `último error del plugin: ${diag.ultimoError}` : '',
                ].filter(Boolean).join('; ');
                throw err;
            }

            this.conectado = true;
            this.telemetria.estado = 'conectado';
            this.notificarTelemetria();

            // 4. Bucle rc continuo (15 Hz) — solo en vuelo y si no está pausado
            this.iniciarBucleRC(rc => this._enviarRC(rc));

            // 5. Keep-alive en tierra (el Tello sale del modo SDK si pasan ~15 s sin comandos).
            //    En vuelo lo mantiene vivo el rc o el comando del paso en curso.
            this.intervaloKeepAlive = setInterval(() => {
                if (this.conectado && !this.enVuelo && !this.enviosSuspendidos && this.comandosEnCurso === 0) {
                    this.enviarComando('command', 2000);
                }
            }, 8000);
            return true;
        }

        tieneVideo() { return true; }

        /**
         * Activa el video: abre la escucha en el puerto de video y manda "streamon".
         * @param {Function} onPaquete recibe {data, tamano, paquetes, perdida}
         * @returns {Promise<boolean>} true si el Tello respondió "ok" a streamon o si ya llegan datos de video
         */
        async iniciarVideo(onPaquete) {
            if (!this.conectado) return false;
            this._oyentesNativos.push(DronNativo.escuchar(DronNativo.EVENTO_VIDEO, (d) => {
                this.videoBytes += d?.tamano || 0;
                if (Number.isFinite(d?.perdidasTotales)) this.videoPerdidas = d.perdidasTotales;
                onPaquete(d);
            }));
            await this._abrirEscucha(this.puertoVideo);
            const bytesAntes = this.videoBytes;
            const resp = await this.enviarComando('streamon', 3000);
            if (esOk(resp)) return true;
            // Respaldo: si la respuesta se perdió pero llegan datos de video, el video está activo
            const fin = Date.now() + 2000;
            while (this.videoBytes === bytesAntes && Date.now() < fin && this.conectado) await esperar(100);
            if (this.videoBytes > bytesAntes) {
                this._registrar('Video activo por los datos que llegan (sin respuesta a "streamon")');
                this._avisoTecnico(`El dron no respondió a "streamon" (${resp}), pero llega video: se toma como activo.`);
                return true;
            }
            return false;
        }

        procesarStringEstado(str) {
            if (!str) return;
            const datos = {};
            for (const parte of String(str).split(';')) {
                const [k, v] = parte.split(':');
                if (!k || v === undefined) continue;
                const n = parseFloat(v);
                if (Number.isFinite(n)) datos[k.trim()] = n;
            }
            if ('bat' in datos) this.telemetria.bateria = datos.bat;
            if ('h' in datos) this.telemetria.altura = datos.h;                 // cm
            if ('time' in datos) {
                this.telemetria.tiempoVuelo = datos.time;                        // s con motores encendidos
                if (this._tiempoMotor !== null && datos.time > this._tiempoMotor) this._motorAvanzoTs = Date.now();
                this._tiempoMotor = datos.time;
            }
            if ('vgx' in datos && 'vgy' in datos) {
                // El SDK no documenta la unidad de vgx/vgy; se asume dm/s (verificar en la prueba real).
                this.telemetria.velocidad = Math.round(Math.hypot(datos.vgx, datos.vgy) * 10);
            }
            this.ultimaTelemetriaTs = Date.now();
            this.notificarTelemetria();
        }

        async desconectar() {
            await this._liberarRecursos();
            // Cierra el socket de comandos y suelta la red: al volver, la cabina empieza de cero
            await DronNativo.cerrarConexion();
            await super.desconectar();
        }

        /**
         * Despega. Antes espera (hasta 4 s) a que termine el comando anterior (por ejemplo "streamon"): las
         * respuestas del Tello no dicen a qué comando contestan y se reparten en orden.
         * Mientras espera la respuesta de "takeoff" (el Tello la manda al terminar de subir, a los ~5 s):
         *  - Respaldo: desde los 6 s, si la telemetría muestra 30 cm o más con los motores encendidos (tres
         *    lecturas seguidas, ~0,6 s), se considera en vuelo aunque el "ok" no haya llegado.
         *  - Para que el Tello no aterrice solo (~15 s sin comandos): desde los 8 s, un "rc 0 0 0 0" por segundo,
         *    solo si sigue llegando telemetría (si se cortó, no se manda nada, igual que en el failsafe).
         */
        async despegar() {
            if (!this.conectado) throw new Error('El dron no está conectado.');
            this.detenerRC();
            const gen = this.generacionEmergencia;
            const finEspera = Date.now() + 4000;
            while (this.comandosEnCurso > 0 && Date.now() < finEspera && gen === this.generacionEmergencia) await esperar(100);
            if (gen !== this.generacionEmergencia) throw new Error('Despegue cancelado por emergencia.');
            const inicio = Date.now();
            let resp = null;
            let terminado = false;
            this.enviarComando('takeoff', 20000).then(r => { resp = r; terminado = true; });

            let lecturasEnAire = 0;
            let ultimoMantener = inicio;
            let porTelemetria = false;
            while (!terminado) {
                await esperar(200);
                if (terminado || gen !== this.generacionEmergencia) break;
                const ahora = Date.now();
                lecturasEnAire = ahora - inicio >= 6000 && this.enVueloSegunTelemetria() ? lecturasEnAire + 1 : 0;
                if (lecturasEnAire >= 3) { porTelemetria = true; break; }
                if (ahora - inicio >= 8000 && ahora - ultimoMantener >= 1000 && !this.enviosSuspendidos
                    && ahora - this.ultimaTelemetriaTs < 2000) {
                    ultimoMantener = ahora;
                    this._enviarRC({ roll: 0, pitch: 0, throttle: 0, yaw: 0 });
                    this._registrar('TX "rc 0 0 0 0" (mantener el enlace durante el despegue)');
                }
            }
            if (gen !== this.generacionEmergencia) throw new Error('Despegue cancelado por emergencia.');
            if (porTelemetria) {
                // Su "ok" tardío no debe quedar asignado al comando siguiente
                DronNativo.cancelarEsperas('takeoff');
                this.enVuelo = true;
                this.telemetria.estado = 'en vuelo';
                this.notificarTelemetria();
                this._registrar(`En vuelo según la telemetría (altura ${this.telemetria.altura} cm, motores encendidos), sin respuesta a "takeoff"`);
                this._avisoTecnico(`El dron no respondió a "takeoff", pero los datos dicen que vuela (${this.telemetria.altura} cm, motores encendidos): controles habilitados.`);
                return true;
            }
            if (!esOk(resp)) {
                // Si la respuesta se perdió pero la telemetría dice que está en el aire, tratarlo como en vuelo
                if ((this.telemetria.altura || 0) >= 30 && Date.now() - this.ultimaTelemetriaTs < 2000) {
                    this.enVuelo = true;
                    this.telemetria.estado = 'en vuelo';
                    this.notificarTelemetria();
                    return true;
                }
                throw Object.assign(new Error('el dron no confirmó el despegue.'), { detalle: `respuesta: "${resp}"` });
            }
            this.enVuelo = true;
            this.telemetria.estado = 'en vuelo';
            this.notificarTelemetria();
            return true;
        }

        async aterrizar(timeoutMs = 20000) {
            // Sin rc mientras aterriza, para no interferir con "land"
            const estabaPausado = this.rcPausado;
            this.pausarRC();
            let resp;
            try {
                resp = await this.enviarComando('land', timeoutMs);
            } finally {
                this.rcPausado = estabaPausado;
            }
            if (!esOk(resp)) {
                if (this.telemetria.altura !== null && this.telemetria.altura < 10 && Date.now() - this.ultimaTelemetriaTs < 2000) {
                    this.enVuelo = false;
                    this.enviosSuspendidos = false;
                    this.telemetria.estado = 'en tierra';
                    this.notificarTelemetria();
                    return true;
                }
                throw Object.assign(new Error('el dron no confirmó el aterrizaje.'), { detalle: `respuesta: "${resp}"` });
            }
            this.enVuelo = false;
            this.enviosSuspendidos = false;
            this.telemetria.estado = 'en tierra';
            this.notificarTelemetria();
            return true;
        }

        frenar() {
            super.frenar();
            // "stop" es del SDK 2.0 (Tello EDU): en el Tello común se frena con rc en cero.
            // Con el failsafe activo no se manda nada (para no reiniciar el aterrizaje automático del Tello).
            if (!this.enviosSuspendidos) this._enviarRC(this.valoresRC);
        }

        async detenerEmergencia() {
            // Inmediato y sin esperar: por el socket reutilizado del rc
            DronNativo.enviarSinRespuesta(this.ip, this.puertoComando, 'emergency');
            await super.detenerEmergencia();
            // Segundo envío con respuesta, solo para registro (no bloquea la interfaz)
            this.enviarComando('emergency', 1500);
            return true;
        }
    }

    // ============================================================
    // 4. FÁBRICA (solo DJI Tello y Simulador)
    // ============================================================
    function crearAdaptador(perfil) {
        const p = normalizarPerfil(perfil);
        return p.tipo_adaptador === 'tello' ? new TelloAdapter(p) : new SimulatorDroneAdapter(p);
    }

    return {
        crearAdaptador,
        normalizarPerfil,
        esOk,
        causaDeConexion,
        textoDiagnostico,
        DronNativo,
        DroneAdapter,
        SimulatorDroneAdapter,
        TelloAdapter,
    };
})();

// En Node (pruebas automáticas) se exporta como módulo; en el navegador queda como global
if (typeof module !== 'undefined' && module.exports) module.exports = DronAdaptadores;
