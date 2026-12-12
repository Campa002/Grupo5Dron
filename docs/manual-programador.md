# Manual del programador

## Tecnologías

| Parte | Tecnología |
| :--- | :--- |
| App del dron | HTML, CSS y JavaScript sin frameworks; router por hash; Capacitor 5 (Node 20, JDK 17) para el APK |
| App del aula | Kotlin con Jetpack Compose (AGP 9.5.1, Gradle 9.6.0, JDK 25, compileSdk 37, minSdk 26) |
| Plugin del dron | Java (`capacitor/android_plugin/DronNativePlugin.java`): UDP con el Tello y uso del WiFi sin internet |
| Visión | TensorFlow.js 4.17 con COCO-SSD lite (personas y objetos), BlazeFace (caras) y MobileNet v1 0.25 (Mis objetos), todos locales en `backend/public/libs/` y en float16 |
| Video del Tello | H.264 por UDP, decodificado con WebCodecs (`dron-video.js`) |
| ESP32 | C++ con Arduino (núcleo esp32 3.3.12, IRremote 4.7.1, LittleFS, Preferences) |
| Carcasa | OpenSCAD |
| Pruebas | `node --test` (partes puras), Playwright (webs), emulador de Android en el CI (app del aula), ESP32 simulado con Node |

## Estructura y responsabilidades

### App del dron (`backend/public/`)

| Archivo | Qué hace |
| :--- | :--- |
| `index.php` | Esqueleto: menú, scripts (en orden de dependencia) |
| `js/app.js` | Router (`RUTAS_DRON`), Prueba Tello, Sensores, Seguimiento con la cámara, Mis objetos, avisos (`mostrarToast`), íconos |
| `js/dron.js` | Cabina: conexión, despegue, aterrizaje, emergencia, failsafe, botones, inclinación y seguimiento (en vuelo, con condiciones) |
| `js/dron-adaptadores.js` | `DronNativo` (contrato del plugin), `TelloAdapter` (protocolo del Tello) y `SimulatorDroneAdapter` |
| `js/dron-joystick.js` | Botones de mantener apretado y joysticks |
| `js/dron-giroscopio.js` | Inclinación (giroscopio o acelerómetro) |
| `js/dron-video.js` | Decodificador H.264 |
| `js/dron-caras.js` | BlazeFace: anclas, decodificación y NMS (puros) y detección |
| `js/dron-seguimiento.js` | Tubería del seguimiento: visión, candidatos (cara/cuerpo), `Selector` con reglas de RAC, `Seguidor`, `Controlador`, `decidirSeguimiento`, límites del seguimiento en vuelo (`LIMITES_CONTROL_REAL`), diagnóstico |
| `js/dron-seguimiento-ui.js` | Tarjetas estilo RAC (estado, confianza, historial guardado, diagnóstico) |
| `js/dron-objetos.js` | Mis objetos: huellas con MobileNet e IndexedDB |
| `js/config-dron.js` | Perfiles fijos, modo técnico, ajustes (la pantalla Config. Dron solo aparece con el modo técnico) |
| `pages/*.php` | Vistas parciales (HTML sin PHP: en el APK se copian tal cual) |
| `sw.js` | Service worker (solo en el navegador) |

### App del aula (`aula/app-android/`)

| Archivo | Qué hace |
| :--- | :--- |
| `Esp32Api.kt` | Busca al ESP32 (red propia, última IP, la que dice el hosting, `grupo5aula.local`; solo direcciones de red local) y hace los pedidos HTTP de a uno por vez, abiertos sobre el WiFi (la red no tiene internet y, con los datos móviles prendidos, Android los mandaría por ahí); modelos y validación de nombres |
| `EstadoAula.kt` | Lo que se muestra y las órdenes: luces, transmitir, aprender, renombrar, borrar |
| `Pantallas.kt` | Compose: Inicio, Dispositivos, detalle y Ajustes. Columnas según el ancho; barra al costado desde 600 dp |
| `ui/theme/` | Colores (los del dron), letra y tema oscuro fijo |

### ESP32 (`aula/firmware-esp32/sketch_nov17a/`)

| Archivo | Qué hace |
| :--- | :--- |
| `sketch_nov17a.ino` | Redes WiFi, aviso de la IP al hosting, servidor, relé, IR (aprender y transmitir) y archivos |
| `pagina_aula.h` | La web del aula, adentro del programa |
| `secrets.h` | Claves (no va al repo; se copia de `secrets.example.h`) |
| `partitions.csv` | Reparto de los 4 MB |
| `data/` | Archivos para LittleFS (los genera `scripts/armar-web-esp32.js`; no van al repo) |

`aula/portada/index.html` es la portada. Endpoints: [api.md](api.md). Cómo subirlo: [despliegue-hosting.md](despliegue-hosting.md).

### Hosting (`cloudflare/`, Worker de Cloudflare `grupo5`)

Dirección: `https://grupo5.grupo5-eest1.workers.dev`. Se despliega solo al integrar a `main` (job `desplegar-cloudflare`, [despliegue-hosting.md](despliegue-hosting.md#parte-2-el-hosting-cloudflare-workers)).

| Archivo | Qué hace |
| :--- | :--- |
| `src/logica.js` | `/aula/ip.php` (el ESP32 avisa su IP con token y la app la consulta; la guarda en Workers KV), `/aula/` (redirige a la IP actual o avisa que no está conectado) y las descargas de los APK |
| `src/worker.js` | Entrada del Worker (solo exporta `fetch`: Cloudflare toma cada export como un punto de entrada) |
| `wrangler.jsonc` | Nombre, archivos estáticos (`publico/`) y el KV `AULA` (lo crea solo el primer despliegue) |
| `sitio/` | Portada: versión, descargas con QR (`qrcode.js` es qrcode-generator 1.4.4, licencia MIT), aula y simulador |
| `armar.js` | Arma `publico/` (ignorada): portada, web del dron y los APK de 25 MiB o menos |
| `pruebas/` | Pruebas con un KV falso (`worker.test.js`) y el Worker en la PC para el emulador (`worker-local.js`) |

El servidor viejo de OVH (PHP y Docker) está en `posibles-implementaciones/servidor-ovh-viejo/`.

### Lo que quedó de PHP

`backend/api/dron-perfiles.php` (perfiles del dron) con `includes/`, `config/` y `sql/`: la app no lo llama. El resto de la API está en `posibles-implementaciones/aula-version-servidor/`.

## Cómo fluye una orden del aula

1. La app o la web hace `POST /transmit` (o `/luces`).
2. El ESP32 la ejecuta en el momento y contesta.

Aprender: `POST /learn` → el receptor espera hasta 60 s → guarda los pulsos en la partición `senales` → la app pregunta `GET /learning` cada medio segundo. Los pulsos se guardan crudos (hasta 748), así sirve cualquier control.

`ServidorAula` hereda de `WebServer` para soltar conexiones que no piden nada (los navegadores abren de más y, si no, trabarían a las otras 5 s).

## La web del dron en el ESP32

`node scripts/build-apk.js esp32` genera la web sin TensorFlow ni modelos y con `Plataforma.SEGUIMIENTO` en `false`: el body lleva `sin-seguimiento` (oculta `.con-seguimiento`), la cabina no crea `DronSeguimiento` y `#/objetos` y `#/seguimiento` van al inicio.

## Cómo funciona el seguimiento

```
imagen → COCO-SSD + BlazeFace (5-10 FPS) → combinarPersonas (cara o cuerpo) → Selector (75 %, 8, 3 de 5)
      → Controlador (yaw, altura, distancia; tamaño ideal según cara o cuerpo) → bucle a 15 Hz
      → en el piso: solo se muestra (recuadro y etiqueta), no manda nada
      → en vuelo, con Seguir tocado en el aire: decidirSeguimiento (condiciones) → comandoControlReal (límites) → ejes del rc
```

`decidirSeguimiento` decide cada paso: si no se cumplen las condiciones (altura 80-250 cm, batería 30 % o más, datos del dron, WebGL, 4 o más detecciones por segundo) no mueve el dron; si dejan de cumplirse mientras lo movía, frena y detiene el seguimiento. Sin objetivo manda `rc 0 0 0 0` (queda quieto). `comandoControlReal` limita giro a 20, altura y avance a 15, roll siempre 0 y zona muerta 4. Despegar, Aterrizar, EMERGENCIA, el failsafe, cualquier botón de movimiento, prender la inclinación, pasar a segundo plano o salir de la cabina detienen el seguimiento.

Las partes puras (`Selector`, `Seguidor`, `Controlador`, `combinarPersonas`, `comandoControlReal`, `decidirSeguimiento`, `conclusionDiagnostico`, decodificación de BlazeFace) no usan el DOM: se prueban en `tests/`.

## Cómo agregar algo

- **Una pantalla nueva en la app del dron:** crear `pages/nombre.php` (solo HTML), agregar `'nombre'` a `RUTAS_DRON` en `app.js` y su `case` en `inicializarControladorPagina`, el enlace en el menú de `index.php` y el archivo en `RECURSOS_ESTATICOS` de `sw.js` (subí `CACHE_NAME`). Corré `python scripts/check_refs.py`.
- **Un archivo JS nuevo:** `<script>` en `index.php` (antes de quien lo usa), en `sw.js`, y que tenga extensión (en el APK, una ruta sin "." devuelve `index.html`).
- **Un ajuste del seguimiento:** valor en `AJUSTES_POR_DEFECTO` y, si se edita en pantalla, su rango en `RANGOS` (aparece solo en Config. Dron, modo técnico).
- **Cambiar los límites del seguimiento en vuelo:** `LIMITES_CONTROL_REAL` en `dron-seguimiento.js` (y actualizá `tests/control-real.test.js`).
- **Un endpoint del ESP32:** `server.on` en `setupWebServer`, lo mismo en `aula/pruebas/esp32-simulado.js` (una prueba falla si no coinciden) y en `api.md`.
- **Un archivo en la web del ESP32:** en `aula/portada/` (va a la raíz) o en `backend/public/` (va a `/dron/`).
- **Un comando del Tello:** método en `TelloAdapter` usando `enviarComando` (espera "ok") o `enviarSinRespuesta` (para `rc`). Si cambia el contrato con el plugin, cambiá los dos lados.

## Reglas que no hay que romper

- Seguridad de vuelo: EMERGENCIA siempre visible; confirmación y telemetría para despegar; failsafe (freno + aterrizaje y, si no se confirma, ningún comando automático); modos automáticos desactivados al entrar; aterrizar al salir de la cabina en vuelo; el seguimiento solo mueve el dron si se toca Seguir en el aire y se cumplen las condiciones de `decidirSeguimiento`; perdido, queda quieto (`rc 0 0 0 0`).
- Nada externo (CDN, fuentes): el APK anda sin internet.
- Las páginas son `.php` pero sin PHP adentro.
- Sin credenciales en el repo (los keystores están en `.gitignore`; la contraseña del WiFi del sketch es de ejemplo: cambiarla al instalar).

## Cómo funciona el CI

`.github/workflows/android.yml`, en cada push a `main` y en cada PR:

| Job | Qué hace |
| :--- | :--- |
| Verificar sintaxis y referencias | `node --check`, `php -l`, `check_js.py`, `check_refs.py` y las pruebas de `tests/` |
| Compilar APK Debug del dron | `build-apk.js dron`, Capacitor, copia y registra el plugin `DronNative`, permisos, Gradle; artefacto `Grupo5Dron-app-debug` |
| Compilar APK Debug del aula | Pruebas y APK con Gradle (`aula/app-android`); artefacto `Grupo5Aula-app-debug` |
| Compilar firmware y archivos del ESP32 | `scripts/armar-esp32.sh`: programa, LittleFS e imagen completa; artefacto `Grupo5Aula-esp32` |
| Publicar en Releases | Solo al mergear a `main`: los dos APK y los archivos de la web del ESP32 |
| App del aula en un emulador (`capturas-aula.yml`) | La app contra el ESP32 simulado en 8 tamaños; artefacto `capturas-app-aula` |

Firma: si existe el secreto `DEBUG_KEYSTORE_BASE64`, los dos APK salen firmados con esa clave (se instalan encima de la versión anterior); si no, con una clave nueva en cada build.

## Probar en la PC

```bash
node --test tests/seguimiento.test.js tests/rac.test.js tests/control-real.test.js tests/inclinacion.test.js tests/objetos.test.js tests/botones.test.js tests/historial.test.js
```

```bash
python scripts/check_js.py && python scripts/check_refs.py
```

```bash
node scripts/armar-web-esp32.js && node --test aula/pruebas/esp32-simulado.test.js cloudflare/pruebas/*.test.js
```

Para la cabina sin dron: perfil "Simulador", o en Playwright un `window.Capacitor.Plugins.DronNative` falso que respete el contrato (`enviarComando`, `enviarSinRespuesta`, `iniciarEscucha`, `addListener`…). Para el aula: `node aula/pruebas/esp32-simulado.js` y `http://localhost:8092`.
