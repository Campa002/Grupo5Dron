package ar.edu.eest1vl.grupo5dron.plugins;

import android.content.Context;
import android.content.pm.ActivityInfo;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetSocketAddress;
import java.net.SocketTimeoutException;
import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * Plugin Nativo Capacitor: DronNative
 * Grupo 5: Control de Sistemas y Dron — EEST N° 1 de Vicente López "Eduardo Ader"
 *
 * Contrato con el JS (DronAdaptadores.DronNativo en dron-adaptadores.js). Si cambiás algo acá, cambialo allá.
 *  1. enviarComando({host, puerto, mensaje, timeoutMs}) -> {respuesta, host, puerto, puertoLocal, desde?, error?, causa?}
 *     Nunca rechaza por falta de respuesta: resuelve con respuesta = "timeout", "cancelado" o "error" y el detalle
 *     en error. causa: "timeout", "cancelado", "puerto" (no se pudo abrir un puerto local) o "envio" (falló el envío).
 *  2. enviarSinRespuesta({host, puerto, mensaje}) -> {enviado} (rc ~15 Hz y emergency). Si falla, queda en los errores.
 *  3. cancelarEsperas({comando?}) -> {canceladas}: los comandos que esperan respuesta (solo los iguales a
 *     "comando", si viene) terminan con "cancelado".
 *  4. iniciarEscucha({puerto}) / detenerEscucha({puerto}).
 *     Eventos: "telemetria" {raw, puerto} por cada paquete,
 *              "videoPaquete" {data (Base64), tamano (bytes), paquetes, perdida, perdidasTotales}
 *                agrupando ~30 ms de video (puerto 11111); perdida = true si antes de estos bytes faltó un paquete,
 *              "respuestaUdp" {texto, desde, puertoLocal, comando, sinEspera} por cada respuesta del dron.
 *  5. vincularRedWifi() -> {vinculada, motivo, red, causa, ipLocal, esRedTello, vpn}. Espera hasta 5 s.
 *     causa: "" si quedó vinculada, "sin_red" (no hay WiFi) o "vpn" (una VPN no deja usar el WiFi del Tello).
 *  6. info() -> {version, sdkAndroid, redVinculada, red, puertoLocalComandos, ipLocal, vpn, ultimoError}.
 *  7. pantallaCompleta({activa}) -> {}: esconde las barras de Android y acuesta la pantalla, o vuelve a lo normal.
 *  8. diagnostico() -> todo lo que sabe el plugin (redes, red elegida, socket, escuchas, últimos errores).
 *  9. cerrarConexion() -> {}: cierra el socket de comandos y suelta la red (al salir de la cabina).
 *  red: "wifi" (WiFi, normalmente el del Tello), "datos" (datos móviles), "ninguna" u "otra".
 *
 * Red del Tello: es la red WiFi en la que el celular tiene una dirección 192.168.10.x (el Tello reparte esas).
 * Así se la reconoce aunque Android la marque "sin internet", aunque estén los datos móviles prendidos y
 * sin pedir el permiso de ubicación (Android oculta el nombre TELLO-… a las apps que no lo tienen).
 * Con los datos móviles prendidos, Android deja el WiFi sin internet "en segundo plano" y no deja usarlo
 * hasta que alguna app lo pide: por eso se pide siempre con requestNetwork y se usa la red que entrega.
 *
 * Socket único de comandos (TelloUdp): TODO lo que va al Tello sale del mismo socket y del mismo puerto local
 * (8889 si está libre). El Tello contesta al IP:puerto que le habló.
 *
 * 2.4.0 (diciembre): red del Tello por su dirección, pedido de red en primer plano antes de usarla, socket
 * recreado cuando la red cambia o cuando no se pudo vincular, escuchas con SO_REUSEADDR, VPN detectada,
 * errores reales hacia el JS (causa, diagnostico(), últimos errores) y cerrarConexion().
 */
@CapacitorPlugin(name = "DronNative")
public class DronNativePlugin extends Plugin {

    private static final String TAG = "DronNative";
    private static final String VERSION = "2.4.0";

    private static final int PUERTO_LOCAL_COMANDOS = 8889;
    private static final int PUERTO_VIDEO = 11111;
    // Prefijo de las direcciones que reparte el WiFi del Tello
    private static final String PREFIJO_RED_TELLO = "192.168.10.";
    private static final int ESPERA_RED_MS = 5000;
    // Agrupar el video evita cientos de eventos por segundo a través del puente de Capacitor
    private static final int INTERVALO_VIDEO_MS = 30;
    private static final int MAX_LOTE_VIDEO = 256 * 1024;
    // El Tello parte cada cuadro en paquetes de 1460 bytes; el último del cuadro es más chico
    private static final int TAMANO_PAQUETE_VIDEO = 1460;
    // Buffer grande: mientras el hilo arma el lote, los paquetes esperan acá en vez de perderse
    private static final int BUFFER_RECEPCION_VIDEO = 2 * 1024 * 1024;
    private static final int MAX_ERRORES = 15;

    private final ConcurrentHashMap<Integer, Thread> socketListeners = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, DatagramSocket> activeSockets = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, String> errorVinculoEscucha = new ConcurrentHashMap<>();

    // ---- Socket único de comandos (todo lo que va al 8889 del Tello) ----
    private final TelloUdp comandos = new TelloUdp(PUERTO_LOCAL_COMANDOS);
    // Red a la que se vinculó el socket de comandos actual (si cambia, se recrea)
    private Network redDelSocket = null;
    // Un solo hilo para los envíos sin respuesta: mantiene el orden de los rc
    private ExecutorService envioExecutor = null;
    // Cada comando con respuesta espera en su propio hilo
    private ExecutorService pluginExecutor = null;

    // ---- Red WiFi del Tello ----
    private volatile boolean redVinculada = false;
    // volatile: prepararSocket la lee sin el lock del plugin (lo llama TelloUdp con su propio lock tomado;
    // tomar los dos en orden distinto podría trabar los hilos)
    private volatile Network redTello = null;
    private String ipLocalTello = null;
    private volatile boolean bindProceso = false;
    private ConnectivityManager.NetworkCallback callbackRed = null;
    private final List<PluginCall> llamadasVincular = new ArrayList<>();
    private final Handler handler = new Handler(Looper.getMainLooper());

    // ---- Diagnóstico ----
    private final ArrayDeque<String> errores = new ArrayDeque<>();
    private volatile String ultimoError = null;
    private String ultimoErrorEnvio = null;
    private long tUltimoErrorEnvio = 0;

    @Override
    public void load() {
        comandos.setOyente((texto, desde, puertoLocal, comando) -> {
            Log.d(TAG, "RX <- " + desde + " (local " + puertoLocal + "): " + texto);
            JSObject ev = new JSObject();
            ev.put("texto", texto);
            ev.put("desde", desde);
            ev.put("puertoLocal", puertoLocal);
            ev.put("comando", comando);
            ev.put("sinEspera", comando.isEmpty());
            notifyListeners("respuestaUdp", ev);
        });
    }

    // ----------------------------------------------------------------
    // Errores: cada uno queda con la hora para "Copiar informe"
    // ----------------------------------------------------------------

    private void registrarError(String texto) {
        Log.w(TAG, texto);
        String hora = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
        synchronized (errores) {
            errores.addLast("[" + hora + "] " + texto);
            while (errores.size() > MAX_ERRORES) errores.pollFirst();
        }
        ultimoError = texto;
    }

    // ----------------------------------------------------------------
    // Socket de comandos
    // ----------------------------------------------------------------

    /** Vincula un socket a la red del Tello. Tira la excepción si no se puede (TelloUdp la guarda). */
    private void prepararSocket(DatagramSocket s) throws Exception {
        Network red = redTello;
        if (red == null) throw new IllegalStateException("todavía no se encontró la red WiFi del Tello");
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP_MR1) return;
        red.bindSocket(s);
    }

    /**
     * Antes de cada envío: si la red del Tello cambió, o el socket se abrió sin poder vincularse y ahora
     * hay red, se cierra para que el próximo envío lo cree de nuevo vinculado.
     */
    private void revisarSocketComandos() {
        Network red;
        synchronized (this) {
            red = redTello;
        }
        if (!comandos.abierto()) return;
        boolean cambio = red != null && (!red.equals(redDelSocket) || !comandos.vinculado());
        if (cambio) {
            Log.i(TAG, "La red del Tello cambió o el socket no estaba vinculado: se recrea el socket de comandos");
            comandos.cerrar();
        }
    }

    /** Abre (si hace falta) el socket de comandos y anota a qué red quedó vinculado. */
    private void abrirComandos() throws java.io.IOException {
        revisarSocketComandos();
        boolean estabaAbierto = comandos.abierto();
        comandos.abrir(this::prepararSocket);
        if (!estabaAbierto) {
            synchronized (this) {
                redDelSocket = comandos.vinculado() ? redTello : null;
            }
            if (comandos.errorPuerto() != null) registrarError(comandos.errorPuerto());
            if (comandos.errorVinculo() != null) {
                registrarError("No se pudo vincular el socket de comandos al WiFi del Tello: " + comandos.errorVinculo());
            }
            Log.i(TAG, "Socket de comandos en el puerto local " + comandos.puertoLocal()
                + (comandos.vinculado() ? " (WiFi del Tello)" : " (red por defecto)"));
        }
    }

    // ----------------------------------------------------------------
    // enviarComando: envía por el socket único y espera la respuesta del dron
    // ----------------------------------------------------------------
    @PluginMethod
    public void enviarComando(PluginCall call) {
        final String host = call.getString("host", "192.168.10.1");
        final int puerto = call.getInt("puerto", 8889);
        final String mensaje = call.getString("mensaje", "");
        final int timeoutMs = call.getInt("timeoutMs", 5000);

        if (mensaje.isEmpty()) {
            call.reject("El mensaje a enviar no puede estar vacío");
            return;
        }

        try {
            getExecutor().execute(() -> {
                TelloUdp.Resultado r;
                try {
                    abrirComandos();
                    Log.d(TAG, "TX -> " + host + ":" + puerto + " : " + mensaje);
                    r = comandos.enviarYEsperar(this::prepararSocket, host, puerto, mensaje, timeoutMs);
                } catch (Exception e) {
                    r = new TelloUdp.Resultado("error", null, e.getMessage(), "puerto", -1);
                }
                JSObject ret = new JSObject();
                ret.put("host", host);
                ret.put("puerto", puerto);
                ret.put("puertoLocal", r.puertoLocal);
                ret.put("respuesta", r.respuesta);
                if (r.desde != null) ret.put("desde", r.desde);
                if (r.error != null) {
                    ret.put("error", r.error);
                    ret.put("causa", r.causa);
                    if (!"cancelado".equals(r.causa)) registrarError("\"" + mensaje + "\" -> " + r.respuesta + ": " + r.error);
                }
                call.resolve(ret);
            });
        } catch (RejectedExecutionException e) {
            call.reject("El plugin se está cerrando: " + e.getMessage());
        }
    }

    // ----------------------------------------------------------------
    // enviarSinRespuesta: para el bucle rc y emergency (mismo socket que los comandos)
    // ----------------------------------------------------------------
    @PluginMethod
    public void enviarSinRespuesta(PluginCall call) {
        final String host = call.getString("host", "192.168.10.1");
        final int puerto = call.getInt("puerto", 8889);
        final String mensaje = call.getString("mensaje", "");

        if (mensaje.isEmpty()) {
            call.reject("El mensaje no puede estar vacío");
            return;
        }

        // Resolver de inmediato (no se espera respuesta)
        call.resolve(new JSObject().put("enviado", true));

        final ExecutorService ejecutor;
        synchronized (this) {
            if (envioExecutor == null || envioExecutor.isShutdown()) {
                envioExecutor = Executors.newSingleThreadExecutor();
            }
            ejecutor = envioExecutor;
        }

        try {
            ejecutor.execute(() -> {
                try {
                    abrirComandos();
                    comandos.enviar(this::prepararSocket, host, puerto, mensaje);
                } catch (Exception e) {
                    // A 15 por segundo no se anota cada uno: el mismo error, como mucho cada 5 s
                    String texto = "No se pudo enviar \"" + mensaje.split(" ")[0] + "\": " + e.getMessage();
                    long ahora = SystemClock.elapsedRealtime();
                    if (!texto.equals(ultimoErrorEnvio) || ahora - tUltimoErrorEnvio > 5000) {
                        ultimoErrorEnvio = texto;
                        tUltimoErrorEnvio = ahora;
                        registrarError(texto);
                    }
                }
            });
        } catch (RejectedExecutionException ignorada) {
            // El plugin se está cerrando: no hay a quién avisarle
        }
    }

    // ----------------------------------------------------------------
    // cancelarEsperas: los comandos que esperan respuesta terminan ya con "cancelado"
    // (por ejemplo, el despegue que se confirmó por la telemetría: su "ok" tardío no debe
    // quedar asignado al comando siguiente)
    // ----------------------------------------------------------------
    @PluginMethod
    public void cancelarEsperas(PluginCall call) {
        call.resolve(new JSObject().put("canceladas", comandos.cancelar(call.getString("comando", ""))));
    }

    // ----------------------------------------------------------------
    // iniciarEscucha: telemetría (8890) o video (11111)
    // ----------------------------------------------------------------
    @PluginMethod
    public void iniciarEscucha(PluginCall call) {
        final int puerto = call.getInt("puerto", 8890);

        if (activeSockets.containsKey(puerto)) {
            call.resolve(new JSObject().put("puerto", puerto).put("activo", true).put("mensaje", "Ya estaba escuchando"));
            return;
        }

        final DatagramSocket socket;
        try {
            // SO_REUSEADDR: si quedó un socket de antes en este puerto, igual se puede abrir
            socket = new DatagramSocket(null);
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(puerto));
        } catch (Exception e) {
            String texto = "El puerto " + puerto + " está ocupado o no se pudo abrir: " + e.getMessage();
            registrarError(texto);
            call.reject(texto);
            return;
        }
        final boolean esVideo = (puerto == PUERTO_VIDEO);
        try {
            if (esVideo) {
                // Despierta cada 30 ms aunque no lleguen datos, para enviar el lote acumulado
                socket.setSoTimeout(INTERVALO_VIDEO_MS);
                socket.setReceiveBufferSize(BUFFER_RECEPCION_VIDEO);
            }
        } catch (Exception e) {
            registrarError("Ajustes del puerto " + puerto + ": " + e.getMessage());
        }
        Network red;
        synchronized (this) {
            red = redTello;
        }
        if (red != null) vincularSocket(red, socket);
        activeSockets.put(puerto, socket);

        Thread thread = new Thread(() -> {
            byte[] buffer = new byte[4096];
            ByteArrayOutputStream lote = new ByteArrayOutputStream(64 * 1024);
            int paquetesLote = 0;
            boolean perdidaLote = false;
            int ultimoTamano = 0;
            long perdidasTotales = 0;
            long ultimoEnvio = SystemClock.elapsedRealtime();
            Log.i(TAG, "Escuchando UDP en el puerto " + puerto + (esVideo ? " (video)" : " (telemetría)"));

            while (!Thread.currentThread().isInterrupted() && !socket.isClosed()) {
                try {
                    DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                    socket.receive(packet);
                    if (esVideo) {
                        int largo = packet.getLength();
                        byte[] d = packet.getData();
                        int o = packet.getOffset();
                        boolean empiezaNal = largo >= 4 && d[o] == 0 && d[o + 1] == 0
                            && (d[o + 2] == 1 || (d[o + 2] == 0 && d[o + 3] == 1));
                        // Paquete perdido: el cuadro anterior no terminó (último de 1460) y empieza otro,
                        // o el anterior terminó y este no empieza con un código de inicio.
                        boolean perdida = ultimoTamano > 0 && (ultimoTamano == TAMANO_PAQUETE_VIDEO ? empiezaNal : !empiezaNal);
                        ultimoTamano = largo;
                        if (perdida) {
                            perdidasTotales++;
                            // Lo anterior sale en su propio lote: la marca de pérdida va justo antes de estos bytes
                            if (paquetesLote > 0) {
                                emitirLoteVideo(lote, paquetesLote, perdidaLote, perdidasTotales);
                                lote.reset();
                                paquetesLote = 0;
                                ultimoEnvio = SystemClock.elapsedRealtime();
                            }
                            perdidaLote = true;
                        }
                        lote.write(d, o, largo);
                        paquetesLote++;
                    } else {
                        String texto = new String(packet.getData(), packet.getOffset(), packet.getLength(), "UTF-8");
                        JSObject evento = new JSObject();
                        evento.put("raw", texto);
                        evento.put("puerto", puerto);
                        notifyListeners("telemetria", evento);
                    }
                } catch (SocketTimeoutException sinDatos) {
                    // Pasaron 30 ms sin paquetes: se envía lo acumulado más abajo
                } catch (Exception e) {
                    if (socket.isClosed()) break;
                    registrarError("Error recibiendo en el puerto " + puerto + ": " + e.getMessage());
                }

                if (esVideo && paquetesLote > 0) {
                    long ahora = SystemClock.elapsedRealtime();
                    if (ahora - ultimoEnvio >= INTERVALO_VIDEO_MS || lote.size() >= MAX_LOTE_VIDEO) {
                        emitirLoteVideo(lote, paquetesLote, perdidaLote, perdidasTotales);
                        lote.reset();
                        paquetesLote = 0;
                        perdidaLote = false;
                        ultimoEnvio = ahora;
                    }
                }
            }
        }, "DronNative-escucha-" + puerto);

        socketListeners.put(puerto, thread);
        thread.setDaemon(true);
        thread.start();

        call.resolve(new JSObject().put("puerto", puerto).put("activo", true));
    }

    private void emitirLoteVideo(ByteArrayOutputStream lote, int paquetes, boolean perdida, long perdidasTotales) {
        JSObject evento = new JSObject();
        evento.put("data", Base64.encodeToString(lote.toByteArray(), Base64.NO_WRAP));
        evento.put("tamano", lote.size());
        evento.put("paquetes", paquetes);
        evento.put("perdida", perdida);
        evento.put("perdidasTotales", perdidasTotales);
        notifyListeners("videoPaquete", evento);
    }

    // ----------------------------------------------------------------
    // detenerEscucha: cierra el listener UDP de un puerto
    // ----------------------------------------------------------------
    @PluginMethod
    public void detenerEscucha(PluginCall call) {
        int puerto = call.getInt("puerto", 8890);
        cerrarEscucha(puerto);
        Log.i(TAG, "Escucha UDP detenida en el puerto " + puerto);
        call.resolve(new JSObject().put("puerto", puerto).put("activo", false));
    }

    private void cerrarEscucha(int puerto) {
        Thread thread = socketListeners.remove(puerto);
        DatagramSocket socket = activeSockets.remove(puerto);
        errorVinculoEscucha.remove(puerto);
        if (thread != null) thread.interrupt();
        if (socket != null) socket.close();
    }

    // ----------------------------------------------------------------
    // Red WiFi del Tello
    // ----------------------------------------------------------------

    private ConnectivityManager conectividad() {
        return (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    /** Primera dirección IPv4 del celular en esa red ("192.168.10.2"), o null. */
    private String ipv4(ConnectivityManager cm, Network n) {
        try {
            LinkProperties lp = cm.getLinkProperties(n);
            if (lp == null) return null;
            for (LinkAddress la : lp.getLinkAddresses()) {
                if (la.getAddress() instanceof Inet4Address) return la.getAddress().getHostAddress();
            }
        } catch (Exception e) {
            // sin dato
        }
        return null;
    }

    private static boolean esIpDelTello(String ip) {
        return ip != null && ip.startsWith(PREFIJO_RED_TELLO);
    }

    /** true si hay una VPN prendida (por ejemplo, el "Wi-Fi seguro" de Samsung). */
    @SuppressWarnings("deprecation")
    private boolean hayVpn(ConnectivityManager cm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
        try {
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities caps = cm.getNetworkCapabilities(n);
                if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
            }
        } catch (Exception e) {
            // sin dato
        }
        return false;
    }

    /**
     * Busca entre las redes activas la del Tello: primero la WiFi con dirección 192.168.10.x; si no hay,
     * la WiFi sin internet comprobado; si no, cualquier WiFi.
     */
    @SuppressWarnings("deprecation")
    private Network buscarRedTello(ConnectivityManager cm) {
        Network sinInternet = null;
        Network cualquiera = null;
        try {
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities caps = cm.getNetworkCapabilities(n);
                if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) continue;
                if (esIpDelTello(ipv4(cm, n))) return n;
                if (sinInternet == null && !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) sinInternet = n;
                if (cualquiera == null) cualquiera = n;
            }
        } catch (Exception e) {
            registrarError("No se pudieron listar las redes: " + e.getMessage());
        }
        return sinInternet != null ? sinInternet : cualquiera;
    }

    private void vincularSocket(Network red, DatagramSocket s) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP_MR1) return;
        try {
            red.bindSocket(s);
            errorVinculoEscucha.remove(s.getLocalPort());
        } catch (Exception e) {
            errorVinculoEscucha.put(s.getLocalPort(), e.getMessage() + "");
            registrarError("No se pudo vincular el puerto " + s.getLocalPort() + " al WiFi del Tello: " + e.getMessage());
        }
    }

    /** Usa esta red para todo: el proceso y cada socket. Llamar con el lock de this tomado. */
    private void vincular(ConnectivityManager cm, Network red) {
        boolean cambio = !red.equals(redTello);
        bindProceso = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && cm.bindProcessToNetwork(red);
        redTello = red;
        ipLocalTello = ipv4(cm, red);
        redVinculada = true;
        Log.i(TAG, "WiFi elegido (" + ipLocalTello + "); bindProcessToNetwork: " + bindProceso);
        if (!bindProceso && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            registrarError("Android no dejó usar el WiFi para toda la app (bindProcessToNetwork)"
                + (hayVpn(cm) ? ": hay una VPN prendida" : ""));
        }
        // Las escuchas se vinculan de nuevo; el socket de comandos se recrea en el próximo envío
        if (cambio || !comandos.vinculado()) {
            for (DatagramSocket s : activeSockets.values()) vincularSocket(red, s);
        }
    }

    /** Llamar con el lock de this tomado. */
    private void desvincular(ConnectivityManager cm) {
        redTello = null;
        ipLocalTello = null;
        redVinculada = false;
        bindProceso = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) cm.bindProcessToNetwork(null);
        comandos.cerrar();
        redDelSocket = null;
    }

    /** Qué red usan los comandos: "wifi", "datos", "ninguna" u "otra". */
    private String tipoRed(ConnectivityManager cm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return redVinculada ? "wifi" : "otra";
        Network n = redTello != null ? redTello : cm.getActiveNetwork();
        if (n == null) return "ninguna";
        NetworkCapabilities caps = cm.getNetworkCapabilities(n);
        if (caps == null) return "ninguna";
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "datos";
        return "otra";
    }

    /** Respuesta de vincularRedWifi con todo lo que sirve para el diagnóstico. */
    private JSObject respuestaVincular(boolean vinculada, String motivo) {
        ConnectivityManager cm = conectividad();
        boolean vpn = hayVpn(cm);
        String causa = vinculada ? "" : (vpn ? "vpn" : "sin_red");
        JSObject r = new JSObject();
        r.put("vinculada", vinculada);
        r.put("motivo", motivo);
        r.put("red", tipoRed(cm));
        r.put("causa", causa);
        r.put("ipLocal", ipLocalTello);
        r.put("esRedTello", esIpDelTello(ipLocalTello));
        r.put("vpn", vpn);
        return r;
    }

    private void responderVincular(boolean vinculada, String motivo) {
        List<PluginCall> pendientes;
        synchronized (this) {
            if (llamadasVincular.isEmpty()) return;
            pendientes = new ArrayList<>(llamadasVincular);
            llamadasVincular.clear();
        }
        JSObject r = respuestaVincular(vinculada, motivo);
        for (PluginCall c : pendientes) c.resolve(r);
    }

    // ----------------------------------------------------------------
    // vincularRedWifi: usar el WiFi del Tello aunque no tenga internet y los datos estén prendidos
    // ----------------------------------------------------------------
    @PluginMethod
    public void vincularRedWifi(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.resolve(new JSObject().put("vinculada", true).put("motivo", "Android < 6.0 no requiere vincular la red").put("red", "wifi").put("causa", ""));
            return;
        }

        final ConnectivityManager cm = conectividad();
        boolean esperar;
        synchronized (this) {
            // 1. Pedido de red en primer plano: con los datos prendidos, sin esto Android no deja usar el WiFi
            //    sin internet. Se mantiene mientras se usa el dron (vuelve a vincular si el WiFi se reconecta).
            if (callbackRed == null) registrarCallbackRed(cm);

            // 2. El WiFi ya está conectado: se usa directo (el pedido de red lo confirma enseguida)
            Network wifi = buscarRedTello(cm);
            if (wifi != null) {
                vincular(cm, wifi);
                esperar = false;
            } else {
                llamadasVincular.add(call);
                esperar = true;
            }
        }
        if (!esperar) {
            call.resolve(respuestaVincular(true, esIpDelTello(ipLocalTello)
                ? "Red del Tello encontrada (" + ipLocalTello + ")"
                : "WiFi encontrado, pero la dirección " + ipLocalTello + " no es la del Tello (192.168.10.x)"));
            return;
        }

        handler.postDelayed(() -> {
            boolean vencido;
            synchronized (DronNativePlugin.this) {
                vencido = !llamadasVincular.isEmpty() && redTello == null;
            }
            if (vencido) {
                registrarError("No apareció ninguna red WiFi en " + (ESPERA_RED_MS / 1000) + " s");
                responderVincular(false, "No apareció ninguna red WiFi en " + (ESPERA_RED_MS / 1000) + " s");
            }
        }, ESPERA_RED_MS);
    }

    /** Llamar con el lock de this tomado. */
    private void registrarCallbackRed(final ConnectivityManager cm) {
        // Sin removeCapability(INTERNET), Android ignora el WiFi del Tello porque no tiene internet
        NetworkRequest request = new NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build();

        final ConnectivityManager.NetworkCallback callback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                // También se llama si el WiFi se reconecta: se vuelve a vincular
                synchronized (DronNativePlugin.this) {
                    vincular(cm, network);
                }
                responderVincular(true, "Red WiFi vinculada (" + ipLocalTello + ")");
            }

            @Override
            public void onLost(Network network) {
                synchronized (DronNativePlugin.this) {
                    if (network.equals(redTello)) {
                        registrarError("Se perdió la red WiFi del Tello");
                        desvincular(cm);
                    }
                }
            }
        };

        callbackRed = callback;
        try {
            cm.requestNetwork(request, callback);
        } catch (Exception e) {
            callbackRed = null;
            registrarError("Android no dejó pedir la red WiFi (requestNetwork): " + e.getMessage());
        }
    }

    /** Debe llamarse con el lock de this tomado. */
    private void liberarCallbackRed(ConnectivityManager cm) {
        if (callbackRed != null) {
            try {
                cm.unregisterNetworkCallback(callbackRed);
            } catch (Exception ignorada) {
                // ya estaba liberado
            }
            callbackRed = null;
        }
    }

    // ----------------------------------------------------------------
    // cerrarConexion: al salir de la cabina se cierra el socket de comandos y se suelta la red
    // ----------------------------------------------------------------
    @PluginMethod
    public void cerrarConexion(PluginCall call) {
        comandos.cerrar();
        synchronized (this) {
            redDelSocket = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                ConnectivityManager cm = conectividad();
                liberarCallbackRed(cm);
                desvincular(cm);
            }
        }
        call.resolve();
    }

    // ----------------------------------------------------------------
    // info y diagnostico
    // ----------------------------------------------------------------
    @PluginMethod
    public void info(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("version", VERSION);
        ret.put("sdkAndroid", Build.VERSION.SDK_INT);
        ret.put("redVinculada", redVinculada);
        String red;
        boolean vpn = false;
        try {
            ConnectivityManager cm = conectividad();
            red = tipoRed(cm);
            vpn = hayVpn(cm);
        } catch (Exception e) {
            red = "otra";
        }
        ret.put("red", red);
        ret.put("puertoLocalComandos", comandos.puertoLocal());
        ret.put("ipLocal", ipLocalTello);
        ret.put("vpn", vpn);
        ret.put("ultimoError", ultimoError);
        call.resolve(ret);
    }

    /** Nombre del WiFi conectado. Sin el permiso de ubicación Android lo oculta ("<unknown ssid>"). */
    @SuppressWarnings("deprecation")
    private String nombreWifi() {
        try {
            WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            WifiInfo info = wm != null ? wm.getConnectionInfo() : null;
            String ssid = info != null ? info.getSSID() : null;
            if (ssid == null || ssid.contains("unknown ssid")) return "no disponible (Android lo oculta sin permiso de ubicación)";
            return ssid.replace("\"", "");
        } catch (Exception e) {
            return "no disponible";
        }
    }

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void diagnostico(PluginCall call) {
        JSObject r = new JSObject();
        r.put("version", VERSION);
        r.put("sdkAndroid", Build.VERSION.SDK_INT);
        r.put("modelo", Build.MANUFACTURER + " " + Build.MODEL);
        r.put("nombreWifi", nombreWifi());
        JSArray redes = new JSArray();
        boolean vpn = false;
        try {
            ConnectivityManager cm = conectividad();
            vpn = hayVpn(cm);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                for (Network n : cm.getAllNetworks()) {
                    NetworkCapabilities caps = cm.getNetworkCapabilities(n);
                    if (caps == null) continue;
                    String tipo = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "wifi"
                        : caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "datos"
                        : caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ? "vpn" : "otra";
                    JSObject o = new JSObject();
                    o.put("tipo", tipo);
                    o.put("ip", ipv4(cm, n));
                    o.put("internet", caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED));
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        o.put("primerPlano", caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_FOREGROUND));
                    }
                    o.put("elegida", n.equals(redTello));
                    redes.put(o);
                }
            }
        } catch (Exception e) {
            registrarError("diagnostico: " + e.getMessage());
        }
        r.put("redes", redes);
        r.put("vpn", vpn);
        r.put("redVinculada", redVinculada);
        r.put("ipLocal", ipLocalTello);
        r.put("esRedTello", esIpDelTello(ipLocalTello));
        r.put("bindProceso", bindProceso);
        r.put("pedidoDeRed", callbackRed != null);
        JSObject socket = new JSObject();
        socket.put("abierto", comandos.abierto());
        socket.put("puertoLocal", comandos.puertoLocal());
        socket.put("puertoPreferido", comandos.puertoPreferido());
        socket.put("puertoPreferidoOcupado", comandos.puertoPreferidoOcupado());
        socket.put("vinculadoAlWifi", comandos.vinculado());
        socket.put("errorPuerto", comandos.errorPuerto());
        socket.put("errorVinculo", comandos.errorVinculo());
        r.put("socketComandos", socket);
        JSArray escuchas = new JSArray();
        for (Integer p : activeSockets.keySet()) {
            JSObject e = new JSObject();
            e.put("puerto", p);
            e.put("errorVinculo", errorVinculoEscucha.get(p));
            escuchas.put(e);
        }
        r.put("escuchas", escuchas);
        JSArray lista = new JSArray();
        synchronized (errores) {
            for (String e : errores) lista.put(e);
        }
        r.put("errores", lista);
        r.put("ultimoError", ultimoError);
        call.resolve(r);
    }

    // ----------------------------------------------------------------
    // pantallaCompleta: el WebView de Capacitor rechaza la Fullscreen API, así que lo hace la actividad
    // ----------------------------------------------------------------
    @PluginMethod
    public void pantallaCompleta(PluginCall call) {
        boolean activa = Boolean.TRUE.equals(call.getBoolean("activa", false));
        getActivity().runOnUiThread(() -> {
            getActivity().setRequestedOrientation(activa
                    ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            WindowInsetsControllerCompat barras = WindowCompat.getInsetsController(
                    getActivity().getWindow(), getActivity().getWindow().getDecorView());
            barras.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (activa) barras.hide(WindowInsetsCompat.Type.systemBars());
            else barras.show(WindowInsetsCompat.Type.systemBars());
            call.resolve();
        });
    }

    // ----------------------------------------------------------------
    // Limpieza al destruir
    // ----------------------------------------------------------------
    @Override
    protected void handleOnDestroy() {
        for (Integer puerto : activeSockets.keySet()) {
            cerrarEscucha(puerto);
        }
        comandos.cerrar();

        synchronized (this) {
            if (envioExecutor != null) envioExecutor.shutdownNow();
            envioExecutor = null;
            if (pluginExecutor != null) pluginExecutor.shutdownNow();
            pluginExecutor = null;
            handler.removeCallbacksAndMessages(null);
            llamadasVincular.clear();

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                ConnectivityManager cm = conectividad();
                liberarCallbackRed(cm);
                if (redTello != null) cm.bindProcessToNetwork(null);
            }
            redTello = null;
            redDelSocket = null;
            redVinculada = false;
        }
    }

    private synchronized ExecutorService getExecutor() {
        if (pluginExecutor == null || pluginExecutor.isShutdown()) {
            pluginExecutor = Executors.newCachedThreadPool();
        }
        return pluginExecutor;
    }
}
