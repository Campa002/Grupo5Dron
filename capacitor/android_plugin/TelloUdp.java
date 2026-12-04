package ar.edu.eest1vl.grupo5dron.plugins;

import java.io.IOException;
import java.net.BindException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Socket único de comandos del Tello — Grupo 5: Control de Sistemas y Dron
 *
 * Java puro (sin Android): lo usa DronNativePlugin y lo prueba tests/java/TelloUdpPrueba.java en la PC.
 *
 * El Tello contesta al IP:puerto que le habló. Por eso TODO lo que va al dron (comandos con respuesta,
 * rc y emergency) sale de UN solo socket, y un hilo lector reparte las respuestas, en orden, a los
 * comandos que esperan (las respuestas no dicen a qué comando contestan).
 *
 *  - abrir(preparador): crea el socket si no está abierto. Primero intenta el puerto local preferido (8889)
 *    con SO_REUSEADDR (por si quedó uno de antes); si está ocupado, usa uno libre (el Tello contesta igual
 *    al puerto desde el que le hablaron). Después llama al preparador (en Android: vincular el socket a la
 *    red WiFi del Tello) y arranca el hilo lector, todo ANTES del primer envío.
 *  - enviarYEsperar: manda y espera la respuesta. Nunca tira excepción: devuelve un Resultado con
 *    respuesta "timeout", "cancelado" o "error" y la causa ("timeout", "cancelado", "puerto" o "envio").
 *  - enviar: sin esperar respuesta (rc, emergency).
 */
public class TelloUdp {

    /** Se llama con el socket recién creado, antes del primer envío (en Android: Network.bindSocket). */
    public interface Preparador {
        void preparar(DatagramSocket socket) throws Exception;
    }

    /** Cada respuesta que llega del dron. comando = "" si nadie la esperaba. */
    public interface OyenteRespuesta {
        void respuesta(String texto, String desde, int puertoLocal, String comando);
    }

    /** Resultado de un comando con respuesta. */
    public static final class Resultado {
        public final String respuesta;
        public final String desde;
        public final String error;
        public final String causa;
        public final int puertoLocal;

        Resultado(String respuesta, String desde, String error, String causa, int puertoLocal) {
            this.respuesta = respuesta;
            this.desde = desde;
            this.error = error;
            this.causa = causa;
            this.puertoLocal = puertoLocal;
        }

        public boolean esOk() {
            return "ok".equalsIgnoreCase(respuesta == null ? "" : respuesta.trim());
        }
    }

    private static final class Espera {
        final String comando;
        final CountDownLatch listo = new CountDownLatch(1);
        volatile String respuesta = null;
        volatile String desde = null;
        volatile boolean cancelada = false;

        Espera(String comando) {
            this.comando = comando;
        }
    }

    private final int puertoPreferido;
    private final ArrayDeque<Espera> esperas = new ArrayDeque<>();
    private DatagramSocket socket = null;
    private Thread lector = null; // hilo que lee las respuestas del socket actual
    private volatile OyenteRespuesta oyente = null;

    // Diagnóstico
    private volatile boolean puertoPreferidoOcupado = false;
    private volatile String errorPuerto = null;
    private volatile String errorVinculo = null;
    private volatile boolean vinculado = false;

    public TelloUdp(int puertoPreferido) {
        this.puertoPreferido = puertoPreferido;
    }

    public void setOyente(OyenteRespuesta oyente) {
        this.oyente = oyente;
    }

    /** true si hay un socket abierto. */
    public synchronized boolean abierto() {
        return socket != null && !socket.isClosed();
    }

    /**
     * Devuelve el socket abierto, o lo crea. Si no se puede abrir ningún puerto, tira IOException
     * (y queda el motivo en errorPuerto()).
     */
    public synchronized DatagramSocket abrir(Preparador preparador) throws IOException {
        if (socket != null && !socket.isClosed()) return socket;
        DatagramSocket s;
        puertoPreferidoOcupado = false;
        errorPuerto = null;
        try {
            s = crearEnPuerto(puertoPreferido);
        } catch (IOException ocupado) {
            puertoPreferidoOcupado = true;
            errorPuerto = "El puerto " + puertoPreferido + " está ocupado (" + ocupado.getMessage() + "): se usa uno libre";
            try {
                s = crearEnPuerto(0);
            } catch (IOException e) {
                errorPuerto = "No se pudo abrir ningún puerto local: " + e.getMessage();
                throw new IOException(errorPuerto, e);
            }
        }
        // Vincular a la red del Tello ANTES del primer envío. Si falla, se sigue (queda la red del proceso)
        // pero el motivo queda guardado para el diagnóstico.
        errorVinculo = null;
        vinculado = false;
        if (preparador != null) {
            try {
                preparador.preparar(s);
                vinculado = true;
            } catch (Exception e) {
                errorVinculo = e.getClass().getSimpleName() + ": " + e.getMessage();
            }
        }
        socket = s;
        iniciarLector(s); // el lector arranca antes de que salga el primer comando
        return s;
    }

    private static DatagramSocket crearEnPuerto(int puerto) throws IOException {
        DatagramSocket s = new DatagramSocket(null);
        try {
            s.setReuseAddress(true);
            s.bind(new InetSocketAddress(puerto));
            return s;
        } catch (BindException e) {
            s.close();
            throw e;
        } catch (SocketException e) {
            s.close();
            throw e;
        }
    }

    private void iniciarLector(final DatagramSocket s) {
        Thread lector = new Thread(() -> {
            byte[] buffer = new byte[2048];
            while (!s.isClosed()) {
                try {
                    DatagramPacket p = new DatagramPacket(buffer, buffer.length);
                    s.receive(p);
                    String texto = new String(p.getData(), p.getOffset(), p.getLength(), "UTF-8").trim();
                    String desde = p.getAddress().getHostAddress() + ":" + p.getPort();
                    Espera e;
                    synchronized (esperas) {
                        e = esperas.pollFirst();
                        if (e != null) {
                            e.respuesta = texto;
                            e.desde = desde;
                            e.listo.countDown();
                        }
                    }
                    OyenteRespuesta o = oyente;
                    if (o != null) o.respuesta(texto, desde, s.getLocalPort(), e != null ? e.comando : "");
                } catch (Exception ex) {
                    if (s.isClosed()) break;
                }
            }
        }, "TelloUdp-respuestas");
        lector.setDaemon(true);
        this.lector = lector;
        lector.start();
    }

    /**
     * Cierra el socket. Los comandos que esperaban terminan con "cancelado".
     * Espera (hasta 1 s) a que termine el hilo lector: mientras está bloqueado en receive(), Java no
     * libera el puerto aunque close() ya haya vuelto, y otro socket no podría usarlo enseguida.
     */
    public void cerrar() {
        Thread l;
        synchronized (this) {
            if (socket != null) socket.close();
            socket = null;
            vinculado = false;
            l = lector;
            lector = null;
            cancelar("");
        }
        if (l != null && l != Thread.currentThread()) {
            try {
                l.join(1000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    /** Manda sin esperar respuesta (rc, emergency). */
    public void enviar(Preparador preparador, String host, int puerto, String mensaje) throws IOException {
        DatagramSocket s = abrir(preparador);
        byte[] datos = mensaje.getBytes("UTF-8");
        s.send(new DatagramPacket(datos, datos.length, InetAddress.getByName(host), puerto));
    }

    /** Manda y espera la respuesta. Nunca tira excepción. */
    public Resultado enviarYEsperar(Preparador preparador, String host, int puerto, String mensaje, int timeoutMs) {
        final Espera espera = new Espera(mensaje);
        DatagramSocket s;
        try {
            s = abrir(preparador);
        } catch (IOException e) {
            return new Resultado("error", null, e.getMessage(), "puerto", -1);
        }
        synchronized (esperas) {
            esperas.addLast(espera);
        }
        String error = null;
        String causa = null;
        try {
            byte[] datos = mensaje.getBytes("UTF-8");
            s.send(new DatagramPacket(datos, datos.length, InetAddress.getByName(host), puerto));
            espera.listo.await(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            error = "Espera interrumpida";
            causa = "cancelado";
        } catch (Exception e) {
            error = "No se pudo enviar: " + e.getClass().getSimpleName() + ": " + e.getMessage();
            causa = "envio";
        }
        synchronized (esperas) {
            esperas.remove(espera);
        }
        int local = s.isClosed() ? -1 : s.getLocalPort();
        if (espera.respuesta != null) return new Resultado(espera.respuesta, espera.desde, null, null, local);
        if (espera.cancelada) return new Resultado("cancelado", null, "Espera cancelada por la app", "cancelado", local);
        if (causa != null) return new Resultado("envio".equals(causa) ? "error" : "cancelado", null, error, causa, local);
        return new Resultado("timeout", null, "Sin respuesta en " + timeoutMs + " ms", "timeout", local);
    }

    /** Los comandos que esperan respuesta (solo los iguales a `comando`, si no es "") terminan con "cancelado". */
    public int cancelar(String comando) {
        List<Espera> canceladas = new ArrayList<>();
        synchronized (esperas) {
            Iterator<Espera> it = esperas.iterator();
            while (it.hasNext()) {
                Espera e = it.next();
                if (comando != null && !comando.isEmpty() && !comando.equals(e.comando)) continue;
                it.remove();
                canceladas.add(e);
            }
        }
        for (Espera e : canceladas) {
            e.cancelada = true;
            e.listo.countDown();
        }
        return canceladas.size();
    }

    // ---- Diagnóstico ----

    public synchronized int puertoLocal() {
        return socket != null && !socket.isClosed() ? socket.getLocalPort() : -1;
    }

    public int puertoPreferido() {
        return puertoPreferido;
    }

    public boolean puertoPreferidoOcupado() {
        return puertoPreferidoOcupado;
    }

    /** Por qué no se pudo usar el puerto preferido (o ninguno), o null. */
    public String errorPuerto() {
        return errorPuerto;
    }

    /** Por qué no se pudo vincular el socket a la red del Tello, o null. */
    public String errorVinculo() {
        return errorVinculo;
    }

    /** true si el preparador (vincular a la red del Tello) anduvo con el socket actual. */
    public boolean vinculado() {
        return vinculado;
    }
}
