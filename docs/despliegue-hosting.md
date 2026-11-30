# Cómo cargar el proyecto en el ESP32 y en el hosting

- **ESP32** (queda instalado en el aula): es el servidor del aula. Sirve la portada, la web del aula y la del dron, y maneja los equipos.
- **Servidor (VPS):** página de descargas de los APK y la dirección fija que encuentra al ESP32 en el WiFi del colegio.
- **Dron:** no usa ninguno de los dos. El celular se conecta al WiFi del Tello.

| Dirección | Qué es |
|---|---|
| `http://192.168.4.1/` (red IR-UNIVERSAL) | Portada del ESP32 |
| `http://192.168.4.1/aula/` y `/dron/` | Web del aula y web del dron (simulador, sin seguimiento) |
| `https://40.160.138.65/aula/` (WiFi del colegio) | Lleva a la web del aula, esté en la IP que esté. Es el QR de la carcasa |
| `http://grupo5aula.local/aula/` (WiFi del colegio) | Lo mismo, sin el servidor. No anda en todos los celulares |
| `https://40.160.138.65/descargas/` | Los APK |

La dirección del servidor está en dos lugares: `secrets.h` (`HOSTING_URL`) y `aula/app-android/gradle.properties` (`hosting=`). También responde `https://grupo5.40-160-138-65.sslip.io/`, pero algunas redes bloquean sslip.io: por eso se usa la IP.

# Parte 1: el ESP32

## Qué se sube

Son dos cosas, y se pueden subir por separado:

1. **El programa** (el sketch). Trae adentro la web del aula.
2. **Los archivos** (LittleFS): la portada y la web del dron, comprimidas.

Reparto de los 4 MB (`partitions.csv`, al lado del sketch; el Arduino IDE la usa sola):

| Parte | Tamaño | Ocupa |
|---|---|---|
| Programa | 1,5 MB | 1,2 MB |
| Señales aprendidas | 64 KB | según cuántas haya (hasta 20) |
| Archivos de la web | 2,4 MB | 0,4 MB |

No hay lugar para actualizar por WiFi (no se usa).

## Cargarlo

El programa lleva las claves de `secrets.h`, así que se compila en la PC de quien lo instala: el CI no publica el programa.

1. **Claves:** copiá `secrets.example.h` como `secrets.h` y completalo ([cuáles son](../aula/firmware-esp32/README.md#secretsh)).
2. **Programa:** en Arduino IDE abrí `aula/firmware-esp32/sketch_nov17a/sketch_nov17a.ino`, placa **ESP32 Dev Module**, y subí. Si es la primera vez con la tabla nueva, en Herramientas poné **Erase All Flash Before Sketch Upload: Enabled** una sola vez (**borra las señales aprendidas**).
3. **Archivos**, de una de estas dos formas:
   - Con el archivo del CI: bajá `littlefs.bin` del artefacto `Grupo5Aula-esp32` (o `esp32-archivos.bin` de Releases, es el mismo) y grabalo. Cambiá `COM3` por tu puerto:

     ```
     pip install esptool
     esptool --chip esp32 --port COM3 write-flash 0x1A0000 littlefs.bin
     ```

   - Con Node (`node scripts/armar-web-esp32.js`) y el complemento [arduino-littlefs-upload](https://github.com/earlephilhower/arduino-littlefs-upload) (un `.vsix` en la carpeta `plugins` de Arduino IDE 2). Con el monitor serie cerrado: `Ctrl + Shift + P` → **Upload LittleFS to Pico/ESP8266/ESP32**.

Subir el programa o los archivos no borra las señales. Si los archivos no están, el ESP32 igual anda: en `/` muestra la web del aula.

Todo junto, con Node y arduino-cli (núcleo `esp32` e `IRremote`), desde Git Bash: `bash scripts/armar-esp32.sh`. Deja en `dist/esp32/` el programa, `littlefs.bin` y `esp32-completo.bin` (va en `0x0`, borra las señales). Usa tu `secrets.h`: no compartas esos archivos.

# Parte 2: el servidor

Es nuestro VPS con Docker y Nginx Proxy Manager. Grupo 5 está en `~/server/grupo5/`, contenedor `grupo5-web` (PHP 8.2 + Apache). El HTTPS ya está hecho (`docker/proxy-https.conf` es una copia de referencia).

**No hay que tocar el proxy.** `~/proxy/data/nginx/custom/http.conf` tiene también el bloque de control-aula: no se reemplaza nunca.

| En el servidor | Qué es | De dónde sale |
|---|---|---|
| `/` | Portada | `aula/portada/` |
| `/aula/` | Aviso de IP del ESP32 y dirección fija | `hosting/aula/` |
| `/descargas/` | Los APK y los QR | `hosting/descargas/` y la carpeta `apk/` |
| `/dron/` | Simulador del dron | `backend/public/` |

## Instalar o actualizar

Con tu llave de SSH, desde Git Bash en la carpeta del proyecto. El CI no entra al servidor y no hay ninguna llave en GitHub.

1. Bajá `grupo5-dron.apk` y `grupo5-aula.apk` de [Releases](https://github.com/Campa002/Grupo5Dron/releases/latest) a la carpeta `apk/`. Antes del merge: los artefactos `Grupo5Dron-app-debug` y `Grupo5Aula-app-debug` del PR; cada uno trae un `app-debug.apk` que se renombra.
2. Corré:

   ```
   bash docker/desplegar.sh ubuntu@40.160.138.65 40.160.138.65
   ```

Arma el paquete (`scripts/armar-paquete-servidor.py`), lo sube por **SFTP**, actualiza el contenedor y prueba cada página. Si algo falla, dice `ERROR`. Sin los dos APK no arma nada, para no dejar la página sin descargas.

## El token del ESP32

Es el `ESP32_TOKEN` que el servidor ya tiene en su `.env` (no hay que crear otro). Para verlo:

```
ssh ubuntu@40.160.138.65 "grep ESP32_TOKEN server/grupo5/.env"
```

Copialo en `secrets.h` (`HOSTING_TOKEN`) y volvé a subir el sketch.

## Cómo encuentra al ESP32

| Pedido | Respuesta |
|---|---|
| `POST /aula/ip.php` con `token` e `ip` | Lo hace el ESP32. 200 si guardó; 403 token malo; 400 si la IP no es de una red local; 503 si falta el token en el servidor |
| `GET /aula/ip.php` | Lo usa la app: `{"ip":"10.0.0.5","hace":42}` (segundos desde el aviso); 404 si no hay aviso de los últimos 30 minutos |
| `GET /aula/` | Redirige a `http://IP/aula/`; si no hay aviso, "El equipo del aula no está conectado" |

La última IP se guarda en la carpeta temporal del contenedor (el sitio es de solo lectura). Si el contenedor se crea de nuevo, se pierde hasta el próximo aviso: 10 minutos como mucho.

Solo se aceptan direcciones de red local: aunque se filtre el token, el link no puede llevar a un sitio de internet. La IP local se puede ver desde internet, pero solo sirve dentro del colegio.

**Importante:** el link lleva a la IP local, así que funciona con el celular en el WiFi del colegio. Si la red aísla a los clientes, no va a abrir: ver N13 en la [guía de pruebas](guia-pruebas-en-clase.md).

Para el QR de la carcasa, abrí `https://40.160.138.65/descargas/`: está en "Aula sin instalar nada". El QR lleva la IP del servidor adentro: si cambia, hay que reimprimirlo.

El certificado de la IP dura unos 6 días y se renueva solo con un cron del servidor. Si se vence, el ESP32 no puede avisar y la app no puede preguntar: queda la última IP, `grupo5aula.local` o IR-UNIVERSAL.

## La API y la base viejas del aula

Siguen en el servidor (`sitio/api`, `includes`, `config` y el contenedor `grupo5-db`). Actualizar no las borra, ni las prende, ni las apaga. Lo que sí se reemplaza es la web vieja del aula, porque `/aula/` ahora es la dirección fija.

Conviene **apagarlas**: no las usa nadie y dejan un login abierto a internet. En el servidor, dentro de `~/server/grupo5/`:

1. Copia de la base: `(umask 077; docker exec grupo5-db sh -c 'mariadb-dump -ugrupo5 -p"$MARIADB_PASSWORD" grupo5dron_db' > copia-aula-vieja.sql)`. Fijate que no quede vacía.
2. Apagar la base (los datos quedan en su volumen): `docker stop grupo5-db`
3. Sacar la API de la web: `mkdir -p aula-vieja && mv sitio/api sitio/includes sitio/config aula-vieja/`

Para volver: `docker start grupo5-db` y `mv aula-vieja/* sitio/`. **No uses** `docker compose down -v` ni `docker volume rm`: borran los datos. Dejá el `.env`: tiene el token del ESP32.

## La firma de los APK

El secreto de GitHub `DEBUG_KEYSTORE_BASE64` es la firma fija. Sin ella, cada APK sale con otra firma y hay que **desinstalar** el anterior para actualizar, con lo que se pierde lo guardado. No hace falta ningún otro secreto.

## Antes de dejarlo en el aula

- Contraseñas nuevas en `secrets.h` (la vieja de IR-UNIVERSAL quedó pública en el historial del repo).
- Servidor actualizado con `docker/desplegar.sh` y el token copiado en `secrets.h`.

## La versión anterior con servidor

La versión con servidor (PHP, MySQL y login) quedó guardada en `posibles-implementaciones/aula-version-servidor/`, con su guía de despliegue. `docker/` y `armar-paquete-servidor.py` volvieron a la raíz, adaptados; los de antes están en el historial de git (commit `944042b`).
