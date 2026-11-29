# Cómo cargar el proyecto en el ESP32

Todo se sirve desde el ESP32 del aula: no hace falta hosting, servidor ni internet. Crea la red WiFi **IR-UNIVERSAL** y contesta en:

| Dirección | Qué es |
|---|---|
| `http://192.168.4.1/` | Portada: accesos e instrucciones para instalar los APK |
| `http://192.168.4.1/aula/` | Web del aula |
| `http://192.168.4.1/dron/` | Web del dron, con el Simulador y sin seguimiento |

## Qué se sube

Son dos cosas, y se pueden subir por separado:

1. **El programa** (el sketch). Trae adentro la web del aula.
2. **Los archivos** (LittleFS): la portada y la web del dron, comprimidas.

Reparto de los 4 MB (`partitions.csv`, al lado del sketch; el Arduino IDE la usa sola):

| Parte | Tamaño | Ocupa |
|---|---|---|
| Programa | 1,5 MB | 1 MB |
| Señales aprendidas | 64 KB | según cuántas haya (hasta 20) |
| Archivos de la web | 2,4 MB | 0,4 MB |

No hay lugar para actualizar por WiFi (no se usa).

## Opción A: todo junto, con el archivo del CI (la primera vez)

1. Bajá `esp32-completo.bin`: del artefacto `Grupo5Aula-esp32` del CI o, cuando la rama esté en `main`, de [Releases](https://github.com/Campa002/Grupo5Dron/releases/latest).
2. Con la placa por USB (cambiá `COM3` por el puerto que muestra el Administrador de dispositivos):

```
pip install esptool
esptool --chip esp32 --port COM3 write-flash 0x0 esp32-completo.bin
```

**Borra las señales aprendidas.** Después, para actualizar sin perderlas, usá la opción B o subí solo los archivos:

```
esptool --chip esp32 --port COM3 write-flash 0x1A0000 littlefs.bin
```

## Opción B: desde Arduino IDE

1. **Programa:** abrí `aula/firmware-esp32/sketch_nov17a/sketch_nov17a.ino`, placa **ESP32 Dev Module**, y subí. Si es la primera vez con la tabla nueva, en Herramientas poné **Erase All Flash Before Sketch Upload: Enabled** una sola vez.
2. **Archivos:** armalos con Node y subilos con el complemento [arduino-littlefs-upload](https://github.com/earlephilhower/arduino-littlefs-upload) (es un `.vsix` que se copia a la carpeta `plugins` de Arduino IDE 2):

```
node scripts/armar-web-esp32.js
```

Después, con el sketch abierto y el monitor serie cerrado: `Ctrl + Shift + P` → **Upload LittleFS to Pico/ESP8266/ESP32**.

Si los archivos no están, el ESP32 igual anda: en `/` muestra la web del aula.

## Armar todo en la PC

Con Node y arduino-cli (núcleo `esp32` e `IRremote`), desde Git Bash:

```
bash scripts/armar-esp32.sh
```

Deja en `dist/esp32/` el programa, `littlefs.bin` y `esp32-completo.bin`.

## Los APK

Pesan 3,6 y 12,7 MB: no entran en el ESP32. Se publican solos en GitHub Releases al mergear a `main`, y la portada tiene el código QR. Como IR-UNIVERSAL no tiene internet, **hay que bajarlos antes** o con los datos móviles.

## Antes de dejarlo en el aula

Cambiá la contraseña de la red en la copia que subís (`password`, arriba del sketch): la del repo es pública. `esp32-completo.bin` sale con la del repo.

## Mejora futura: hosting en internet

La versión con servidor (PHP, MySQL, login y Docker) quedó guardada en `posibles-implementaciones/aula-version-servidor/`, con su guía de despliegue.
