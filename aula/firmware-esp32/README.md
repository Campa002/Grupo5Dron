# Firmware del aula (ESP32)

`sketch_nov17a/` es el sketch de Arduino IDE. El ESP32 se conecta al WiFi del colegio **y además** crea la red **IR-UNIVERSAL**. Controla las luces por relé y los equipos por infrarrojo, y sirve la portada, la web del aula (`/aula/`) y la del dron (`/dron/`). No usa base de datos ni login. Las señales quedan en su memoria.

## Circuito (el soldado)

| Qué | Pin |
|---|---|
| Emisor IR (base del BC337, 2 LED) | GPIO 18 |
| Receptor KY-022 | GPIO 15 |
| Relé de las luces | GPIO 26 |

El relé arranca apagado. Si las luces andan al revés, cambiá `RELE_PRENDIDO` de `LOW` a `HIGH`.

## Subirlo con Arduino IDE

1. Instalá el núcleo **esp32 de Espressif** (probado con 3.3.12) y la librería **IRremote** (probada con 4.7.1).
2. Copiá `sketch_nov17a/secrets.example.h` como `sketch_nov17a/secrets.h` y completalo (ver abajo). Sin ese archivo no compila.
3. Abrí `sketch_nov17a/sketch_nov17a.ino`. `pagina_aula.h` es la web: se sube con el sketch.
4. Placa: **ESP32 Dev Module**, 4 MB de flash. La tabla de particiones es `partitions.csv`, que el IDE toma sola.
5. Subí los archivos de la web (LittleFS): ver [Cómo cargar el proyecto en el ESP32](../../docs/despliegue-hosting.md).
6. Subí el sketch y abrí el monitor serie a 115200: tiene que decir la red propia, la IP en el colegio ("WiFi del colegio: conectado") y "Aviso de la IP al hosting: listo".

## secrets.h

Está en `.gitignore`: **no se sube al repo, que es público**. En Arduino IDE aparece como una pestaña más del sketch: se completa ahí y se guarda.

| Dato | Qué va |
|---|---|
| `COLEGIO_WIFI` y `COLEGIO_CLAVE` | Nombre y contraseña del WiFi del colegio (WPA2, 2,4 GHz). Con el nombre vacío (`""`) el ESP32 solo usa IR-UNIVERSAL |
| `AULA_CLAVE` | Contraseña de IR-UNIVERSAL, de 8 a 63 letras. **Que no sea la anterior: quedó pública en el historial del repo** |
| `HOSTING_URL` | Dirección del hosting (el Worker de Cloudflare), con `https://` y sin barra al final (ya está en el ejemplo). Vacía: no avisa la IP |
| `HOSTING_TOKEN` | El mismo valor que el secreto `HOSTING_TOKEN` de GitHub ([cómo crearlo](../../docs/despliegue-hosting.md#el-token-del-esp32)) |

Si una contraseña lleva comillas (`"`) o barra invertida (`\`), se les pone una barra invertida adelante: `\"` y `\\`. El programa compilado lleva estas claves adentro: **no compartas el `.bin`**. El CI compila con el archivo de ejemplo y publica solo los archivos de la web.

## Redes

- **IR-UNIVERSAL** (`192.168.4.1`) anda siempre, haya o no WiFi del colegio. No tiene internet.
- **WiFi del colegio:** si no está o se cae, el ESP32 vuelve a probar una vez por minuto. No usa la reconexión automática porque buscar la red a cada rato corta a los celulares de IR-UNIVERSAL; igual puede notarse un par de segundos en cada intento.
- **Un solo canal:** las dos redes comparten la radio. Al conectarse al colegio, IR-UNIVERSAL pasa al canal de esa red y los celulares pueden desconectarse y volver a entrar solos.
- **Aviso de IP:** al conectarse y cada 10 minutos (o al minuto, si falló) le manda su IP al hosting por HTTPS, verificando el certificado. Va en una tarea aparte: no frena al servidor.
- **`http://grupo5aula.local`** (mDNS): opción extra en el WiFi del colegio. No todos los celulares lo entienden y algunas redes lo bloquean.
- Si el colegio usara direcciones `192.168.4.x`, se pisaría con la red propia: habría que cambiar una de las dos.

**Cualquiera que esté en el WiFi del colegio puede manejar el aula** (no hay login): luces, equipos y borrar señales.

## Endpoints

Los POST mandan los datos como formulario. Las respuestas son JSON (menos `/status` y las páginas).

| Pedido | Datos | Qué hace |
|---|---|---|
| `GET /` | | La portada (o la web del aula, si no están los archivos) |
| `GET /aula/` | | La web del aula |
| `GET /dron/` | | La web del dron |
| `GET /descargas` | | Lleva a la página de descargas del hosting |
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

Las señales van en su partición de 64 KB (`senales`), donde entran las 20 aunque sean largas. Si se llena, lo avisa y no guarda. Subir el programa o los archivos no las borra; grabar `esp32-completo.bin` (el que arma `scripts/armar-esp32.sh`), sí.

## Probar sin la placa

```
node aula/pruebas/esp32-simulado.js
```

Abre en `http://localhost:8092` un ESP32 simulado con los mismos endpoints y la misma página. El CI compila el sketch (`arduino-cli`) y prueba la app en un emulador contra ese simulador (`aula/pruebas/capturas_app.py`).
