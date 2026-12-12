# Cómo cargar el proyecto en el ESP32 y en el hosting

- **ESP32** (queda instalado en el aula): es el servidor del aula. Sirve la portada, la web del aula y la del dron, y maneja los equipos.
- **Hosting (Cloudflare Workers, plan gratis):** la portada con las descargas de los APK y la dirección fija que encuentra al ESP32 en el WiFi del colegio. Se actualiza solo al integrar a `main`.
- **Dron:** no usa ninguno de los dos. El celular se conecta al WiFi del Tello.

| Dirección | Qué es |
|---|---|
| `http://192.168.4.1/` (red IR-UNIVERSAL) | Portada del ESP32 |
| `http://192.168.4.1/aula/` y `/dron/` | Web del aula y web del dron (simulador, sin seguimiento) |
| `https://grupo5.grupo5-eest1.workers.dev/aula/` (WiFi del colegio) | Lleva a la web del aula, esté en la IP que esté. Es el QR de la carcasa |
| `http://grupo5aula.local/aula/` (WiFi del colegio) | Lo mismo, sin el hosting. No anda en todos los celulares |
| `https://grupo5.grupo5-eest1.workers.dev/` | Portada del hosting: descargas de los APK (con QR), aula y simulador del dron |

La dirección del hosting está en dos lugares: `secrets.h` (`HOSTING_URL`) y `aula/app-android/gradle.properties` (`hosting=`). El servidor viejo de OVH (`https://40.160.138.65`) se dio de baja el 11/12/2026: lo que tenía está en `posibles-implementaciones/servidor-ovh-viejo/`.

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

# Parte 2: el hosting (Cloudflare Workers)

Es un Worker de Cloudflare llamado `grupo5`, en el plan gratis, con la dirección `https://grupo5.grupo5-eest1.workers.dev` (`grupo5` es el Worker y `grupo5-eest1` el subdominio de la cuenta). El código está en `cloudflare/`:

| En el Worker | Qué es | De dónde sale |
|---|---|---|
| `/` | Portada: versión, descargas con QR, aula y simulador | `cloudflare/sitio/` |
| `/descargas/grupo5-dron.apk` y `grupo5-aula.apk` | Los APK de la última versión de Releases | los copia el CI |
| `/aula/ip.php` y `/aula/` | Aviso de IP del ESP32 y dirección fija | `cloudflare/src/logica.js` (guarda la IP en Workers KV) |
| `/dron/` | Simulador del dron | `backend/public/` (lo arma `scripts/build-apk.js dron`) |

Los APK no van al repo. El plan gratis acepta archivos de hasta 25 MiB: si un APK pesa más, el botón lo baja de GitHub Releases.

## Cómo se actualiza

Solo. Al integrar a `main`, el job `publicar` crea la versión en Releases y después `desplegar-cloudflare` baja esos dos APK, arma la portada (`node cloudflare/armar.js`), corre `wrangler deploy`, le carga el token del ESP32 como secreto del Worker y prueba lo publicado. El resumen del run dice las direcciones, o qué secreto falta (sin secretos no falla: no despliega y lo avisa).

Para desplegar de nuevo sin cambiar nada: **Actions → Build APK Android (Capacitor) → Run workflow**, rama `main`. Usa la última versión de Releases.

## Ponerlo en marcha (una sola vez)

Nunca pegues las claves en un chat ni en un archivo del repo: van solo en GitHub y en Cloudflare.

1. **Cuenta de Cloudflare:** creala gratis en `https://dash.cloudflare.com/sign-up` (mail y contraseña; confirmá el mail). No hace falta tarjeta ni dominio.
2. **Subdominio de workers.dev:** en el panel, **Workers y Pages** (en el menú de la izquierda, dentro de **Compute**). La primera vez pide elegir el subdominio: poné `grupo5-eest1`. Si ya lo tenés, se cambia en el mismo lugar (**Subdominio**, a la derecha). Si `grupo5-eest1` está tomado, elegí otro y avisá: hay que cambiar la dirección en `gradle.properties` y en `secrets.h` (el resumen del CI lo marca si no coinciden).
3. **Account ID:** en **Workers y Pages**, a la derecha, **Account ID** → copiar. (También es la parte larga de la dirección del panel: `dash.cloudflare.com/<Account ID>/...`.)
4. **Token de la API:** arriba a la derecha, el ícono de tu perfil → **Mi perfil** → **Tokens de API** → **Crear token** → plantilla **Editar Cloudflare Workers** (*Edit Cloudflare Workers*) → **Usar plantilla**. En **Recursos de la cuenta** elegí tu cuenta; en **Recursos de zona**, **Todas las zonas** (no tenés ninguna). **Continuar con el resumen** → **Crear token** → copialo (se muestra una sola vez).
5. **Token del ESP32 (`HOSTING_TOKEN`):** uno nuevo y largo (el del servidor viejo no se usa más). Solo letras y números: el ESP32 lo manda tal cual y otros signos llegarían cambiados. En Git Bash:

   ```
   openssl rand -hex 32
   ```

   Da 64 letras y números. Guardalo: va en GitHub y en `secrets.h`.
6. **Secretos de GitHub:** en el repo, **Settings → Secrets and variables → Actions → New repository secret**, uno por uno:

   | Nombre | Valor |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | el token del paso 4 |
   | `CLOUDFLARE_ACCOUNT_ID` | el Account ID del paso 3 |
   | `HOSTING_TOKEN` | el token del paso 5 |

7. **Desplegar:** **Actions → Build APK Android (Capacitor) → Run workflow**, rama `main`. Al terminar, el resumen del run muestra la portada y los dos APK. El espacio para guardar la IP (Workers KV) lo crea solo el primer despliegue.
8. **ESP32:** en tu `secrets.h` cambiá `HOSTING_URL` y `HOSTING_TOKEN` y volvé a subir el programa ([El token del ESP32](#el-token-del-esp32)).
9. **App del aula:** instalá el APK nuevo (ya trae la dirección nueva).

## Probarlo en la PC

Con Node, desde la carpeta del proyecto:

```
node cloudflare/armar.js
```

```
cd cloudflare && npx wrangler@4.168.0 dev
```

Abre `http://localhost:8787/`. Para probar el aviso de la IP, creá `cloudflare/.dev.vars` (no se sube al repo) con una línea `HOSTING_TOKEN=` y un token de prueba. Las pruebas automáticas, con un KV falso: `node --test cloudflare/pruebas/*.test.js`.

Si alguna vez hiciera falta desplegar desde la PC (no debería: lo hace el CI), primero `npx wrangler@4.168.0 login` (abre el navegador para entrar a Cloudflare, sin copiar tokens) y después, dentro de `cloudflare/`, `npx wrangler@4.168.0 deploy`. Ojo: desde la PC no lleva los APK salvo que los pases con `node cloudflare/armar.js --apk <carpeta>`.

## El token del ESP32

Es el secreto `HOSTING_TOKEN` de GitHub (paso 5): el CI se lo pasa al Worker. En `secrets.h`, al lado del sketch (no se sube al repo), cambiá estas dos líneas:

```
#define HOSTING_URL "https://grupo5.grupo5-eest1.workers.dev"
#define HOSTING_TOKEN "el-mismo-valor-del-secreto-HOSTING_TOKEN"
```

Después, en Arduino IDE: abrí `aula/firmware-esp32/sketch_nov17a/sketch_nov17a.ino`, placa **ESP32 Dev Module**, el puerto de la placa, y **Subir**. No hace falta volver a subir los archivos (LittleFS) ni se borran las señales aprendidas. En el monitor serie (115200) tiene que aparecer que avisó la IP.

## Cómo encuentra al ESP32

| Pedido | Respuesta |
|---|---|
| `POST /aula/ip.php` con `token` e `ip` | Lo hace el ESP32. 200 si guardó; 403 token malo; 400 si la IP no es de una red local; 503 si falta el token en el Worker |
| `GET /aula/ip.php` | Lo usa la app: `{"ip":"10.0.0.5","hace":42}` (segundos desde el aviso); 404 si no hay aviso de los últimos 30 minutos |
| `GET /aula/` | Redirige a `http://IP/aula/`; si no hay aviso, "El equipo del aula no está conectado" |

Es lo mismo que hacía `ip.php` en el servidor viejo (mismas rutas, campos, token, respuestas y 30 minutos). La única diferencia: Workers KV tarda hasta un minuto en mostrar en todos lados una IP nueva, así que justo después de que el ESP32 cambia de IP la app puede recibir la anterior un rato (si no responde, sigue con `grupo5aula.local` e IR-UNIVERSAL, como siempre).

El ESP32 avisa al conectarse y cada 10 minutos: 144 escrituras por día, contra 1000 del plan gratis (si el aviso falla, reintenta al minuto, pero un aviso rechazado no escribe nada). Las lecturas (100.000 por día) sobran.

Solo se aceptan direcciones de red local: aunque se filtre el token, el link no puede llevar a un sitio de internet. La IP local se puede ver desde internet, pero solo sirve dentro del colegio.

**Importante:** el link lleva a la IP local, así que funciona con el celular en el WiFi del colegio. Si la red aísla a los clientes, no va a abrir: ver N13 en la [guía de pruebas](guia-pruebas-en-clase.md).

Para el QR de la carcasa, usá cualquier generador de QR con `https://grupo5.grupo5-eest1.workers.dev/aula/`. Si cambia la dirección del Worker, hay que reimprimirlo.

El certificado de `*.workers.dev` lo renueva Cloudflare. El ESP32 lo verifica con el paquete de certificados raíz que trae (`useBuiltinCACertBundle`); si el hosting no responde, el aviso va en una tarea aparte y no frena al aula.

## La firma de los APK

El secreto de GitHub `DEBUG_KEYSTORE_BASE64` es la firma fija. Sin ella, cada APK sale con otra firma y hay que **desinstalar** el anterior para actualizar, con lo que se pierde lo guardado. Los otros secretos son los tres del hosting (ver arriba).

## Antes de dejarlo en el aula

- Contraseñas nuevas en `secrets.h` (la vieja de IR-UNIVERSAL quedó pública en el historial del repo).
- Los tres secretos de GitHub cargados, el hosting desplegado y `HOSTING_URL` y `HOSTING_TOKEN` nuevos en `secrets.h`.

## Lo anterior

- La versión del aula con servidor (PHP, MySQL y login): `posibles-implementaciones/aula-version-servidor/`, con su guía de despliegue.
- El servidor de OVH con Docker (dado de baja el 11/12/2026): `posibles-implementaciones/servidor-ovh-viejo/`.
