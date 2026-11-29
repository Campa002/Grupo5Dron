# Firmware del aula (ESP32)

`sketch_nov17a/` es el sketch de Arduino IDE. El ESP32 crea la red WiFi **IR-UNIVERSAL**, controla las luces por relé y los equipos por infrarrojo, y sirve en `http://192.168.4.1` la portada, la web del aula (`/aula/`) y la del dron (`/dron/`). No usa internet, servidor, base de datos ni login. Las señales quedan en su memoria.

## Circuito (el soldado)

| Qué | Pin |
|---|---|
| Emisor IR (base del BC337, 2 LED) | GPIO 18 |
| Receptor KY-022 | GPIO 15 |
| Relé de las luces | GPIO 26 |

El relé arranca apagado. Si las luces andan al revés, cambiá `RELE_PRENDIDO` de `LOW` a `HIGH`.

## Subirlo con Arduino IDE

1. Instalá el núcleo **esp32 de Espressif** (probado con 3.3.12) y la librería **IRremote** (probada con 4.7.1).
2. Abrí `sketch_nov17a/sketch_nov17a.ino`. `pagina_aula.h` es la web: se sube con el sketch.
3. Placa: **ESP32 Dev Module**, 4 MB de flash. La tabla de particiones es `partitions.csv`, que el IDE toma sola.
4. Subí los archivos de la web (LittleFS): ver [Cómo cargar el proyecto en el ESP32](../../docs/despliegue-hosting.md).
5. Subí el sketch y abrí el monitor serie a 115200: tiene que decir la red y la IP.

## Red y contraseña

Son `ssid` y `password`, arriba del sketch. La contraseña va de 8 letras para arriba.

**El repo es público, así que la contraseña que está escrita ahí la puede leer cualquiera.** Antes de dejar el equipo instalado en el aula, cambiala en la copia que subís a la placa (no hace falta commitearla). Quien entra a la red puede manejar las luces y los equipos, y borrar señales.

## Endpoints

Los POST mandan los datos como formulario. Las respuestas son JSON (menos `/status` y las páginas).

| Pedido | Datos | Qué hace |
|---|---|---|
| `GET /` | | La portada (o la web del aula, si no están los archivos) |
| `GET /aula/` | | La web del aula |
| `GET /dron/` | | La web del dron |
| `GET /status` | | `IR UNIVERSAL OK` |
| `GET /luces` | | `{"estado":"on"}` u `off` |
| `POST /luces` | `estado=on` u `off` | Enciende o apaga las luces |
| `GET /signals` | | Lista de señales (`id`, `device`, `action`) |
| `POST /learn` | `device`, `action` (`ON` u `OFF`) | Empieza a aprender. Si ya existe, la reemplaza |
| `GET /learning` | | Cómo va: `learning`, `success`, `error`, `timeout`, `cancelled` o `idle` |
| `POST /cancel` | | Cancela el aprendizaje |
| `POST /transmit` | `id` | Transmite una señal |
| `POST /label` | `id`, `device`, `action` | Cambia el nombre |
| `POST /delete` | `id` | Borra una señal |

Límites: 20 señales, nombre de hasta 31 bytes (una letra con acento ocupa dos), 748 pulsos por señal y 4 celulares conectados. Aprender corta solo a los 60 s.

Las señales van en su partición de 64 KB (`senales`), donde entran las 20 aunque sean largas. Si se llena, lo avisa y no guarda. Subir el programa o los archivos no las borra; grabar `esp32-completo.bin`, sí.

## Probar sin la placa

```
node aula/pruebas/esp32-simulado.js
```

Abre en `http://localhost:8092` un ESP32 simulado con los mismos endpoints y la misma página. El CI compila el sketch (`arduino-cli`) y prueba la app en un emulador contra ese simulador (`aula/pruebas/capturas_app.py`).
