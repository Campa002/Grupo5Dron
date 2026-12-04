# Limitaciones y mejoras futuras

## Limitaciones

**Dron**
- El Tello común no sabe dónde está (no tiene GPS ni los "mission pads" del Tello EDU).
- La app del dron necesita el APK: el navegador solo no puede mandar UDP.
- El seguimiento corre en el celular: en uno de gama baja analiza pocas imágenes por segundo, y por eso el seguimiento en vuelo exige 4 o más.
- El seguimiento en vuelo es simple: velocidades bajas fijas, sin esquivar obstáculos y sin moverse de costado. Hay que ajustar ganancias con el dron real.
- La unidad de las velocidades que manda el Tello (`vgx`, `vgy`) no está documentada.
- Sin probar todavía con el dron: todo lo nuevo del 13/11 (seguimiento con cara, seguimiento en vuelo).

**Aula**
- El celular tiene que estar en la red del ESP32, que no tiene internet y llega a unos 10 o 20 m. Hasta 4 a la vez.
- Sin login: quien tiene la contraseña del WiFi maneja todo. La del repo es pública: hay que cambiarla al instalarlo.
- El ESP32 atiende de a un pedido: mientras transmite un código largo, los demás esperan (menos de 1 s).
- Solo encendido y apagado por dispositivo, y hasta 20 señales. Un aire que manda el estado completo repite siempre la temperatura con la que se aprendió.
- El estado de las luces es la última orden: si alguien corta la luz en la pared, no se entera.
- Los 2 LEDs IR emiten siempre juntos (es a propósito); si dos aparatos usaran el mismo código, reaccionarían los dos.
- La alimentación por USB-C depende del cargador y del cable: con uno flojo o de menos de 1 A, el ESP32 se puede reiniciar al prender el relé.

**Web del dron en el ESP32**
- Solo el Simulador: el navegador no puede mandar UDP al Tello.
- Sin seguimiento (los modelos no entran en 4 MB) y sin inclinación (el navegador da los sensores solo por HTTPS). Eso queda en el APK.

**Carcasa**
- Imprime en unas 6 h 45 min (pedido: menos de 5 h). El cuerpo solo tarda 3 h 39: la altura la fija el lugar para las fichas debajo del ESP32 y el relé abajo.
- Medidas típicas: hay que confirmarlas con calibre.

## Mejoras futuras

- **Instalación fija con fuente propia:** volver a la versión con la fuente HLK-5M05 (220 V a 5 V) y un fusible T1A lento solo para la fuente, que quedó guardada en `posibles-implementaciones/aula-esp32/carcasa/version-anterior-dos-pisos-con-HLK/` (su conexionado está en el README de la carcasa del commit 9a169a7, en el historial de git). Así no hace falta un cargador enchufado al lado.
- **Varias aulas:** un ESP32 por aula con su red, o la versión con servidor guardada en `posibles-implementaciones/aula-version-servidor/`.
- **Hosting en internet:** esa misma versión, para manejar el aula desde afuera.
- **Temperatura del aire de a un grado:** usar los protocolos de aire de la librería IRremoteESP8266 (`IRac`) para armar el código con la temperatura pedida en vez de reenviar uno aprendido.
- **Carcasa más rápida:** placa ESP32 con fichas acodadas (menos altura), o un relé más chico, para volver a un solo piso.
- **Seguimiento:** ajustar ganancias con el dron; si en el A06 la placa de video falla, permitir usar el procesador; probar YOLO solo si COCO-SSD queda corto (ver [seguimiento-diagnostico-y-modelos.md](seguimiento-diagnostico-y-modelos.md)).
- **Más botones por equipo:** volumen, entrada, temperatura (hoy, solo encendido y apagado).
- **Placa con más memoria** (8 o 16 MB): entrarían los modelos de detección y los APK.
