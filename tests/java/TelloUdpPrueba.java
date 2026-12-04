import ar.edu.eest1vl.grupo5dron.plugins.TelloUdp;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Pruebas del socket único de comandos (capacitor/android_plugin/TelloUdp.java), sin Android ni dron.
 * Un Tello falso escucha en 127.0.0.1 y contesta como el de verdad.
 *
 * Uso (lo corre el CI en el job "verificar"):
 *   javac -d build/java capacitor/android_plugin/TelloUdp.java tests/java/TelloUdpPrueba.java
 *   java -Dstdout.encoding=UTF-8 -cp build/java TelloUdpPrueba
 */
public class TelloUdpPrueba {

    private static int pasadas = 0;
    private static final List<String> fallas = new ArrayList<>();

    private static void comprobar(boolean condicion, String nombre) {
        if (condicion) {
            pasadas++;
            System.out.println("  ok   " + nombre);
        } else {
            fallas.add(nombre);
            System.out.println("  FALLA " + nombre);
        }
    }

    /** Tello falso: contesta "ok" a command/takeoff/land/streamon, la batería a "battery?", nada a rc ni a "silencio". */
    static final class TelloFalso implements AutoCloseable {
        final DatagramSocket socket;
        final List<String> recibidos = Collections.synchronizedList(new ArrayList<>());
        final List<Integer> puertosOrigen = Collections.synchronizedList(new ArrayList<>());

        TelloFalso() throws Exception {
            socket = new DatagramSocket(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0));
            Thread t = new Thread(() -> {
                byte[] buf = new byte[1024];
                while (!socket.isClosed()) {
                    try {
                        DatagramPacket p = new DatagramPacket(buf, buf.length);
                        socket.receive(p);
                        String msg = new String(p.getData(), 0, p.getLength(), "UTF-8").trim();
                        recibidos.add(msg);
                        puertosOrigen.add(p.getPort());
                        String resp = null;
                        if (msg.equals("battery?")) resp = "87";
                        else if (msg.startsWith("rc ") || msg.equals("silencio")) resp = null;
                        else if (msg.equals("lento")) { Thread.sleep(300); resp = "ok"; }
                        else resp = "ok";
                        if (resp != null) {
                            byte[] d = resp.getBytes("UTF-8");
                            socket.send(new DatagramPacket(d, d.length, p.getAddress(), p.getPort()));
                        }
                    } catch (Exception e) {
                        if (socket.isClosed()) break;
                    }
                }
            });
            t.setDaemon(true);
            t.start();
        }

        int puerto() { return socket.getLocalPort(); }

        @Override public void close() { socket.close(); }
    }

    /** Un puerto libre (se abre y se cierra uno al azar). */
    static int puertoLibre() throws Exception {
        try (DatagramSocket s = new DatagramSocket(0)) { return s.getLocalPort(); }
    }

    public static void main(String[] args) throws Exception {
        String host = "127.0.0.1";
        try (TelloFalso tello = new TelloFalso()) {
            int preferido = puertoLibre();

            System.out.println("1. Conexión: command responde ok desde el puerto preferido");
            AtomicInteger preparados = new AtomicInteger();
            TelloUdp.Preparador preparador = s -> preparados.incrementAndGet();
            TelloUdp udp = new TelloUdp(preferido);
            List<String> oidas = Collections.synchronizedList(new ArrayList<>());
            udp.setOyente((texto, desde, local, comando) -> oidas.add(comando + "=" + texto));
            TelloUdp.Resultado r = udp.enviarYEsperar(preparador, host, tello.puerto(), "command", 2000);
            comprobar(r.esOk(), "respuesta ok");
            comprobar(r.puertoLocal == preferido, "usa el puerto local preferido (" + preferido + ")");
            comprobar(!udp.puertoPreferidoOcupado(), "el puerto preferido no figura como ocupado");
            comprobar(preparados.get() == 1, "se vinculó a la red (preparador) una vez, antes del primer envío");
            comprobar(udp.vinculado() && udp.errorVinculo() == null, "queda marcado como vinculado");
            comprobar(r.desde != null && r.desde.endsWith(":" + tello.puerto()), "la respuesta viene del Tello");
            for (int i = 0; i < 50 && !oidas.contains("command=ok"); i++) Thread.sleep(10); // el oyente se avisa justo después
            comprobar(oidas.contains("command=ok"), "el oyente recibe la respuesta con su comando");

            System.out.println("2. Todo sale del mismo socket (rc sin respuesta no se lleva la respuesta del siguiente)");
            udp.enviar(preparador, host, tello.puerto(), "rc 0 20 0 0");
            TelloUdp.Resultado b = udp.enviarYEsperar(preparador, host, tello.puerto(), "battery?", 2000);
            comprobar("87".equals(b.respuesta), "battery? contesta 87 aunque antes salió un rc");
            comprobar(tello.puertosOrigen.stream().allMatch(p -> p == preferido), "comandos y rc salen del mismo puerto local");
            comprobar(preparados.get() == 1, "no se recrea el socket en cada envío");

            System.out.println("3. Sin respuesta: termina con timeout, no se cuelga");
            long t0 = System.currentTimeMillis();
            TelloUdp.Resultado s = udp.enviarYEsperar(preparador, host, tello.puerto(), "silencio", 400);
            long ms = System.currentTimeMillis() - t0;
            comprobar("timeout".equals(s.respuesta) && "timeout".equals(s.causa), "respuesta y causa: timeout");
            comprobar(ms >= 380 && ms < 2000, "respeta el tiempo de espera (" + ms + " ms)");
            TelloUdp.Resultado d = udp.enviarYEsperar(preparador, host, tello.puerto(), "command", 2000);
            comprobar(d.esOk(), "después de un timeout, el siguiente comando anda");

            System.out.println("4. Cancelar esperas (despegue confirmado por la telemetría)");
            final TelloUdp.Resultado[] lento = new TelloUdp.Resultado[1];
            Thread hilo = new Thread(() -> lento[0] = udp.enviarYEsperar(preparador, host, tello.puerto(), "lento", 3000));
            hilo.start();
            Thread.sleep(100);
            int n = udp.cancelar("lento");
            hilo.join(2000);
            comprobar(n == 1, "cancela la espera de ese comando");
            comprobar(lento[0] != null && "cancelado".equals(lento[0].respuesta), "el comando termina con cancelado");
            Thread.sleep(400); // llega el "ok" tardío, sin nadie esperando
            TelloUdp.Resultado e = udp.enviarYEsperar(preparador, host, tello.puerto(), "battery?", 2000);
            comprobar("87".equals(e.respuesta), "el ok tardío no queda para el comando siguiente");

            System.out.println("5. Cerrar y volver a abrir en el mismo puerto (Reconectar, volver a la cabina)");
            udp.cerrar();
            comprobar(!udp.abierto(), "cerrado");
            TelloUdp.Resultado f = udp.enviarYEsperar(preparador, host, tello.puerto(), "command", 2000);
            comprobar(f.esOk() && f.puertoLocal == preferido, "reabre en el mismo puerto y anda");
            comprobar(preparados.get() == 2, "al reabrir vuelve a vincularse a la red");
            udp.cerrar();

            System.out.println("6. Puerto preferido ocupado por otro programa: usa uno libre y anda igual");
            try (DatagramSocket ocupa = new DatagramSocket(new InetSocketAddress(preferido))) {
                TelloUdp otro = new TelloUdp(preferido);
                TelloUdp.Resultado g = otro.enviarYEsperar(preparador, host, tello.puerto(), "command", 2000);
                comprobar(g.esOk(), "responde ok");
                comprobar(otro.puertoPreferidoOcupado() && g.puertoLocal != preferido, "avisa que el " + preferido + " estaba ocupado y usa el " + g.puertoLocal);
                comprobar(otro.errorPuerto() != null && otro.errorPuerto().contains("ocupado"), "deja el motivo para el diagnóstico");
                otro.cerrar();
            }

            System.out.println("7. Si no se puede vincular a la red, sigue (red del proceso) pero deja el error");
            TelloUdp sinRed = new TelloUdp(puertoLibre());
            TelloUdp.Resultado h = sinRed.enviarYEsperar(sk -> { throw new IllegalStateException("sin red del Tello"); }, host, tello.puerto(), "command", 2000);
            comprobar(h.esOk(), "igual responde (en la PC no hace falta vincular)");
            comprobar(!sinRed.vinculado() && sinRed.errorVinculo() != null && sinRed.errorVinculo().contains("sin red"), "errorVinculo dice por qué");
            sinRed.cerrar();

            System.out.println("8. Al cerrar, los comandos que esperaban terminan (no quedan colgados)");
            TelloUdp udp2 = new TelloUdp(puertoLibre());
            final TelloUdp.Resultado[] colgado = new TelloUdp.Resultado[1];
            Thread h2 = new Thread(() -> colgado[0] = udp2.enviarYEsperar(preparador, host, tello.puerto(), "silencio", 5000));
            h2.start();
            Thread.sleep(150);
            udp2.cerrar();
            h2.join(2000);
            comprobar(colgado[0] != null && "cancelado".equals(colgado[0].respuesta), "termina con cancelado al cerrar");
        }

        System.out.println();
        System.out.println(pasadas + " pruebas pasaron, " + fallas.size() + " fallaron.");
        if (!fallas.isEmpty()) {
            System.out.println("Fallaron: " + fallas);
            System.exit(1);
        }
    }
}
