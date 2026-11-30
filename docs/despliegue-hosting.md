# Cómo cargar el proyecto en el ESP32 y en el hosting

- **ESP32** (queda instalado en el aula): es el servidor del aula. Sirve la portada, la web del aula y la del dron, y maneja los equipos.
- **Hosting:** página de descargas de los APK y la dirección fija que encuentra al ESP32 en el WiFi del colegio.
- **Dron:** no usa ninguno de los dos. El celular se conecta al WiFi del Tello.

| Dirección | Qué es |
|---|---|
| `http://192.168.4.1/` (red IR-UNIVERSAL) | Portada del ESP32 |
| `http://192.168.4.1/aula/` y `/dron/` | Web del aula y web del dron (simulador, sin seguimiento) |
| `https://NUESTRO-HOSTING/aula/` (WiFi del colegio) | Lleva a la web del aula, esté en la IP que esté. Es el QR de la carcasa |
| `http://grupo5aula.local/aula/` (WiFi del colegio) | Lo mismo, sin hosting. No anda en todos los celulares |
| `https://NUESTRO-HOSTING/descargas/` | Los APK |

`NUESTRO-HOSTING` es la dirección real, que se escribe en tres lugares: `secrets.h` (`HOSTING_URL`), `aula/app-android/gradle.properties` (`hosting=`) y el secreto de GitHub `HOSTING_SUBIDA`.

# Parte 1: el ESP32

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

# Parte 2: el hosting

Necesita **PHP 7.4 o más y HTTPS** con un certificado válido (por ejemplo, Let's Encrypt). No usa base de datos.

## Subir las páginas (una sola vez)

1. Subí las carpetas `hosting/aula/` y `hosting/descargas/` del repo a la raíz pública (por ejemplo, `public_html/`). Si ya hay una carpeta `aula/` de otra cosa, no la pises: usá una subcarpeta y poné esa dirección en los tres lugares de arriba.
2. En `aula/`, copiá `config.example.php` como `config.php` y poné el token: 32 o más letras y números. Uno al azar, en PowerShell:

   ```
   -join ((48..57) + (97..122) | Get-Random -Count 32 | ForEach-Object { [char]$_ })
   ```

3. Poné el mismo token en `secrets.h` (`HOSTING_TOKEN`) y volvé a subir el sketch.
4. PHP tiene que poder escribir en `aula/`: ahí guarda `ip.json`, con la última IP y la hora. Nada más.

## Cómo encuentra al ESP32

| Pedido | Respuesta |
|---|---|
| `POST /aula/ip.php` con `token` e `ip` | Lo hace el ESP32. 200 si guardó; 403 token malo; 400 si la IP no es de una red local; 503 si falta configurar el token |
| `GET /aula/ip.php` | Lo usa la app: `{"ip":"10.0.0.5","hace":42}` (segundos desde el aviso); 404 si no hay aviso de los últimos 30 minutos |
| `GET /aula/` | Redirige a `http://IP/aula/`; si no hay aviso, "El equipo del aula no está conectado" |

Solo se aceptan direcciones de red local: aunque se filtre el token, el link no puede llevar a un sitio de internet. La IP local se puede ver desde internet, pero solo sirve dentro del colegio.

**Importante:** el link lleva a la IP local, así que funciona con el celular en el WiFi del colegio. Si la red aísla a los clientes, no va a abrir: ver N13 en la [guía de pruebas](guia-pruebas-en-clase.md).

Para el QR de la carcasa, abrí `https://NUESTRO-HOSTING/descargas/`: está en "Aula sin instalar nada". La página arma los QR con su propia dirección.

## Los APK

Al mergear a `main`, el CI los publica en GitHub Releases y los sube a `descargas/` reemplazando los anteriores (`scripts/subir-apk.sh`). Secretos, en GitHub → Settings → Secrets and variables → Actions:

| Secreto | Qué va |
|---|---|
| `HOSTING_SUBIDA` | La carpeta de destino con su protocolo: `ftps://servidor/public_html/descargas/`, `ftp://...` (con cifrado obligatorio) o `sftp://...` |
| `HOSTING_USUARIO` | Usuario de FTP o SFTP. Mejor uno que solo entre a `descargas/` |
| `HOSTING_CLAVE` | Su contraseña |
| `HOSTING_HUELLA` | Solo con SFTP: huella SHA256 del servidor (la última parte de `ssh-keyscan -t rsa servidor` pasada por `ssh-keygen -lf -`, sin `SHA256:`) |
| `DEBUG_KEYSTORE_BASE64` | La firma fija (ya estaba previsto). Sin ella, cada APK sale con otra firma y hay que **desinstalar** el anterior para actualizar, con lo que se pierde lo guardado |

Sin `HOSTING_SUBIDA` ese paso se saltea y queda todo en Releases. Si el certificado del servidor FTP no es válido o el servidor no cifra, el CI falla a propósito: no manda la contraseña a la vista.

## Antes de dejarlo en el aula

- Contraseñas nuevas en `secrets.h` (la vieja de IR-UNIVERSAL quedó pública en el historial del repo).
- Cambiá `hosting=` en `gradle.properties` **antes** de compilar el APK del aula que se reparte.

## La versión anterior con servidor

La versión con servidor (PHP, MySQL, login y Docker) quedó guardada en `posibles-implementaciones/aula-version-servidor/`, con su guía de despliegue.
