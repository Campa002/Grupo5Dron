# Grupo 5: Control de Sistemas y Dron

Contexto permanente para Claude Code. Este archivo se carga en cada sesión.
Historia completa y razones de cada decisión: `docs/contexto/historial-del-proyecto.md` (leelo cuando necesites el porqué de algo).
Informe oficial del proyecto: `docs/contexto/informe-grupo5-dron.pdf`.
La ÚNICA lista de pendientes es la sección "Próximos pasos" de este archivo.

## Con quién trabajás

- Luciano Campanelli ("RETE"), alumno de 7° 2° de la EEST N° 1 de Vicente López "Eduardo Ader".
- Materia: Proyecto de Desarrollo de Software para Plataformas Móviles. Profesores: Piris Eduardo y Figueroa.
- Grupo 5: Demian Barreto, Luciano Campanelli, Ramiro Caballero, Owen Olea.
- Respondé siempre en español rioplatense (voseo). Interfaz, comentarios y mensajes de commit en español.
- Luciano trabaja en Windows (PowerShell o Git Bash).
  - Node está en el PATH.
  - PHP NO está en el PATH: usá `C:\xampp\php\php.exe`.
  - XAMPP tiene Apache y MySQL (usuario `root` sin contraseña). MySQL: `C:\xampp\mysql\bin\mysql.exe`.
  - No hay JDK ni Android Studio: el APK se compila solo en GitHub Actions.

## Objetivo del proyecto (según el informe)

App móvil con una pantalla principal que permite elegir entre "Control del Aula" y "Control del Dron" (desde la Etapa A, 11/11, son dos apps separadas: ver "Arquitectura" y "Próximos pasos", corrección del informe):
- Aula: enviar órdenes a un ESP32 que las ejecuta por infrarrojo (luces, ventiladores, aire, proyectores). Relé de 220 V solo con supervisión docente.
- Dron: control local desde el teléfono, video de la cámara, control con el giroscopio del celular y seguimiento automático de objetos/personas ("función muy importante del sistema").
- Requisito central: uso REAL de sensores físicos del celular (giroscopio y cámara).
- Regla del informe: lo que no está probado NO se presenta como terminado. Cada módulo se verifica antes de darlo por finalizado.

## Alcance actual: dron, y el aula separada (Etapa A)

- Hay DOS apps: la del dron (`backend/public/`, APK `capacitor/`) y la del aula (`aula/`: app Kotlin, sketch del ESP32 y su web). No comparten nada. El aula con servidor es historia: ver "Estado al 29/11/2026".
- La tabla `perfiles_dron` y `backend/api/dron-perfiles.php` quedan en el backend, sin uso (decisión de Luciano del 11/11: no tocarlos).

## Arquitectura

```
App del DRON (APK "Grupo 5 — Dron", frontend local en https://localhost, sin login ni API)
 └─ WiFi del Tello (sin internet) ──UDP──> DJI Ryze Tello 192.168.10.1
App del AULA (APK "Grupo 5 Aula", com.iruniversal.app, sin login) o navegador
 └─ WiFi del colegio o IR-UNIVERSAL (la crea el ESP32, sin internet) ──HTTP──> ESP32 (luces por relé; equipos por IR; portada, /aula/ y /dron/)
Hosting (Cloudflare Workers, https://grupo5.grupo5-eest1.workers.dev): portada con las descargas de los APK y aula/ (el ESP32 avisa su IP; redirige a ella)
```

- Frontends: PWA en HTML/CSS/JS vanilla, router por hash.
  - Dron, `backend/public/`: `#/inicio` (botón Entrar a la cabina y, de segundo nivel, Probar seguimiento con la cámara), `#/dron`, `#/seguimiento` (Probar seguimiento: cámara del celular, nunca manda nada al dron; en el menú normal desde el 11/12), `#/objetos` (se entra desde "Seguir objeto" de la cabina) y, solo con el modo técnico, `#/config-dron` (Configuración, desde el 26/11), `#/prueba-tello` y `#/sensores`. Menú: Inicio, Cabina y Probar seguimiento (más las técnicas con el modo). Abajo del inicio se ve la versión (`js/version.js`, ver "Estado al 11/12"). Cualquier otra ruta (por ejemplo la vieja `#/acerca` o `#/aula`) va al inicio. Rutas relativas (`js/...`): en el hosting va en `/dron/` (también anda en la raíz).
  - Aula, `backend/public-aula/`: `#/login`, `#/aula` (la principal), `#/admin`, `#/cambiar-password`. Cualquier otra ruta va a `#/aula`. Rutas relativas (`js/...`, `pages/...`): en el hosting va en una subcarpeta (por ejemplo `/aula/`) y usa la misma `/api/`.
- Portada del servidor, `backend/public-portada/` (17/11): `index.php` con los accesos a las dos webs y la descarga de los dos APK (`apk/grupo5-aula.apk`, `apk/grupo5-dron.apk`; si faltan, lo dice). Va en la raíz del hosting y reusa Bootstrap y `app.css` del aula.
- Web o APK (17/11): la diferencia vive en UN archivo por app y ningún otro pregunta por Capacitor. Dron: `js/plataforma.js` (`Plataforma.esApk`, `pluginDron()`, `AVISO_WEB`; `app.js` pone `es-web` en el body y hay clases `solo-web` / `solo-apk`). Aula: `js/config-aula.js` (`SERVIDOR_AULA` y `Plataforma.urlApi()`).
- Cada app tiene su propio `app.css` con solo sus estilos (se separaron sin cambiar ningún estilo calculado: comparado contra `main` con Playwright).
- Los APK empaquetan esos frontends: `node scripts/build-apk.js dron` genera `capacitor/www/` y `node scripts/build-apk.js aula` genera `capacitor-aula/www/` (los dos generados e ignorados por git), con un `index.html` estático a partir de `index.php` y las páginas (`pages/*.php`) con el mismo nombre, sin ningún bloque `<?php ... ?>`.
- Plugin nativo propio `DronNative` en Java (`capacitor/android_plugin/DronNativePlugin.java`) para UDP y para forzar el uso del WiFi del Tello aunque no tenga internet. El navegador solo no puede mandar UDP: por eso existe el APK.
- NO hay ESP32 en el dron. El celular habla directo con el Tello.
- La app del dron funciona SIN internet y SIN cuenta (decisiones de Luciano del 6/11 y del 11/11): no tiene login, ni `api.js`/`auth.js`, ni llama al servidor. Los perfiles son dos, fijos: DJI Tello y Simulador (`ConfigDron`); en la versión web (navegador) la cabina usa SIEMPRE el Simulador y muestra `Plataforma.AVISO_WEB` en el recuadro del video; un id guardado que no sea uno de esos (por ejemplo, de un perfil viejo del servidor) usa el Tello. El service worker (solo en el navegador) atiende únicamente los archivos del dron: `/api/` y la web del aula van directo a la red.
- La app del aula pide iniciar sesión para todo (docente o admin). Después del login (y del cambio de contraseña obligatorio, si corresponde) vuelve a la pantalla pedida (`Auth.recordarDestino` / `Auth.tomarDestino`). Con la sesión guardada pero sin servidor muestra "Sin conexión con el servidor". Administración, solo admin.
- Dirección del servidor del aula (13/11): nunca se le pide al usuario. Desde la web usa `../api` del mismo servidor de donde se cargó (`api/` al lado de `aula/`); en el APK, la constante `SERVIDOR_AULA` de `backend/public-aula/js/config-aula.js` (vacía hasta tener hosting: el login muestra "Falta configurar el servidor del aula" y deshabilita Ingresar). Cambiarla = editar la constante y recompilar el APK (`docs/despliegue-hosting.md`, paso 7).
- El APK del aula no puede loguearse contra un servidor HTTP local: la página es `https://localhost` y Android bloquea el HTTP. Para loguearse desde el APK hace falta un servidor HTTPS. El APK del dron solo permite HTTP hacia 192.168.10.1 (`network_security_config.xml`).

## Protocolo del Tello (SDK 1.3, el del Tello común)

- WiFi propio `TELLO-XXXXXX`, IP `192.168.10.1`, sin internet.
- Comandos de texto por UDP al 8889. Primero `command` (responde `ok`). Luego `takeoff`, `land`, `emergency`, `streamon`, `battery?`, `forward/back/left/right/up/down x` (20-500 cm), `cw/ccw x` (grados). El Tello responde `ok` o `error...` al TERMINAR el movimiento.
- `stop` es del SDK 2.0 (Tello EDU): NO usarlo. El freno es `rc 0 0 0 0`.
- `rc a b c d` (roll, pitch, throttle, yaw, -100 a 100) NO recibe respuesta: se manda sin esperar (`enviarSinRespuesta`) a ~15 Hz, solo en vuelo y pausado mientras corre un aterrizaje (desde el 26/11 la cabina no tiene pasos ni misiones). Durante el despegue, si el "ok" no llegó a los 8 s y sigue llegando telemetría, un `rc 0 0 0 0` por segundo (para que no aterrice solo).
- El Tello contesta al IP:puerto que le habló: todo lo que va al 8889 sale de UN socket con el puerto local 8889 (si está libre) y un hilo lector reparte las respuestas en orden a los comandos que esperan. Las respuestas no dicen a qué comando contestan: no mandes dos comandos con respuesta a la vez (`despegar` espera a que termine el anterior).
- Telemetría: el Tello manda texto por UDP al puerto 8890 del celular (solo después de `command`). `h` viene en cm. La unidad de `vgx`/`vgy` no está documentada (se asume dm/s, a verificar).
- Video: tras `streamon`, H.264 (Annex B) por UDP al puerto 11111 del celular. El plugin lo agrupa cada ~30 ms y `dron-video.js` lo decodifica con WebCodecs.
- Si pasan ~15 s sin comandos, aterriza solo: hay keep-alive (`command` cada 8 s en tierra).
- El Tello común NO tiene posicionamiento absoluto (los mission pads son del Tello EDU). "Ir a un lugar" solo se podría con movimientos relativos (`forward x`, `cw x`); la app ya no lo usa: desde el 26/11 no tiene pasos ni misiones (guardados en `posibles-implementaciones/pasos-y-misiones/`).

## Contrato del plugin DronNative (v2.4.0)

Fuente de verdad: `DronNativePlugin.java`. Del lado JS, el contrato está centralizado en `DronAdaptadores.DronNativo` (`dron-adaptadores.js`), que usan la cabina y Prueba Tello. Si cambiás algo de un lado, cambialo del otro.
- El socket único de comandos vive en `capacitor/android_plugin/TelloUdp.java` (Java puro, probado en la PC con `tests/java/TelloUdpPrueba.java`): puerto local 8889 con `SO_REUSEADDR` (si está ocupado, uno libre), vinculado a la red del Tello antes del primer envío, hilo lector antes de mandar. El CI copia los dos `.java`.
- `enviarComando({host, puerto, mensaje, timeoutMs})` → `{respuesta, host, puerto, puertoLocal, desde?, error?, causa?}`. NUNCA rechaza por falta de respuesta: resuelve con `respuesta: 'timeout'`, `'cancelado'` o `'error'` y `causa` (`timeout`, `cancelado`, `puerto`, `envio`). Hay que validar que la respuesta sea `ok`.
- `enviarSinRespuesta({host, puerto, mensaje})` → `{enviado}` (para `rc` y `emergency`; mismo socket que los comandos). Si falla, queda en los errores del plugin (como mucho uno igual cada 5 s).
- `cancelarEsperas({comando?})` → `{canceladas}`: lo usa el despegue confirmado por telemetría para que su "ok" tardío no quede para el comando siguiente.
- `iniciarEscucha({puerto})` / `detenerEscucha({puerto})`. El puerto 11111 se trata como video, cualquier otro como telemetría.
- Eventos: `telemetria` `{raw, puerto}`, `videoPaquete` `{data (base64), tamano, paquetes, perdida, perdidasTotales}` y `respuestaUdp` `{texto, desde, puertoLocal, comando, sinEspera}`.
- `vincularRedWifi()` → `{vinculada, motivo, red, causa, ipLocal, esRedTello, vpn}` (`red`: `wifi`, `datos`, `ninguna` u `otra`; `causa`: `''`, `sin_red` o `vpn`). Primero registra SIEMPRE el pedido de red WiFi en primer plano (`requestNetwork` sin `NET_CAPABILITY_INTERNET`: con los datos prendidos Android deja el WiFi sin internet en segundo plano y no deja usarlo). La red del Tello es la WiFi con una dirección 192.168.10.x (`LinkProperties`; sin pedir ubicación, que haría falta para leer el SSID); si no hay, la WiFi sin internet; si no, cualquier WiFi. Vincula el proceso y las escuchas; el socket de comandos se recrea en el próximo envío si la red cambió o si no se había podido vincular. Si no aparece WiFi, espera 5 s.
- `info()` → `{version, sdkAndroid, redVinculada, red, puertoLocalComandos, ipLocal, vpn, ultimoError}`.
- `diagnostico()` → redes del celular (tipo, IP, internet, primer plano, elegida), VPN, red elegida, `bindProceso`, socket de comandos (puerto, si el 8889 estaba ocupado, si quedó vinculado y por qué no), escuchas y los últimos 15 errores con hora. Lo muestran "Copiar informe" (Prueba Tello) y "Copiar registro de comandos" (`DronAdaptadores.textoDiagnostico`).
- `cerrarConexion()` → `{}`: cierra el socket de comandos y suelta la red (lo llama `TelloAdapter.desconectar` y la conexión fallida, así Reconectar empieza de cero).
- `pantallaCompleta({activa})` → `{}` (29/11): esconde las barras de Android y acuesta la pantalla, o vuelve a lo normal (el WebView de Capacitor rechaza la Fullscreen API).
- `addListener` devuelve un handle con `remove()`: guardalo y quitalo al salir (lo hace `DronNativo.escuchar`).
- Registro: `@CapacitorPlugin(name = "DronNative")`, registrado en `MainActivity` por el workflow. Paquete `ar.edu.eest1vl.grupo5dron`.

## Estructura del repo

```
.github/workflows/android.yml   jobs "verificar" (node --check, php -l, check_js, check_refs, node --test), "build-apk" (dron),
                                "build-apk-aula", "sketch-aula", "publicar", "desplegar-cloudflare" y "publicar-prueba"
cloudflare/       hosting: Worker "grupo5" (src/logica.js, wrangler.jsonc con el KV AULA, sitio/ = portada, armar.js arma publico/, pruebas/)
backend/
  api/            auth, usuarios, config, comandos, dispositivos, botones, esp32 (+ dron-perfiles, sin uso)
  config/         config.example.php (config.php real: ignorado por git)
  includes/       auth_middleware, helpers, security (CORS: solo los orígenes de cors_origenes en config.php)
  sql/schema.sql  tablas y seed (perfiles_dron acepta solo tello|simulador)
  public/
    index.php, sw.js, manifest.json, css/app.css (estilos de la cabina acotados a .cabina / body.en-cabina)
    js/dron.js              cabina, failsafe, inclinación y seguimiento (sin pasos ni misiones desde el 26/11)
    js/dron-adaptadores.js  DronNativo (contrato del plugin), TelloAdapter, SimulatorDroneAdapter
    js/dron-joystick.js     botones de mantener apretado (DronBotonesMovimiento, mando por defecto) y joysticks (modo técnico)
    js/dron-giroscopio.js, dron-video.js
    js/dron-seguimiento.js  tubería del seguimiento (COCO-SSD + caras, Selector con reglas de RAC, Controlador, límites del control real, decidirSeguimiento, diagnóstico)
    js/dron-caras.js        BlazeFace (libs/blazeface, float16, 270 KB): decodificación pura y detección
    js/dron-nanotrack.js    "Mostrar un objeto" (11/12): NanoTrack V2 en TF.js (Red, SeguidorNano), cuadro guía (CuentaGuia) y SelectorVisual
    js/dron-seguimiento-ui.js  tarjetas estilo RAC (estado, confianza, historial, diagnóstico; sin interruptor de control real desde el 26/11)
    js/dron-ensayo.js       prueba sin dron (#/seguimiento): lo que haría la cabina en el aire, en palabras y barras, e informe (puro)
    js/config-dron.js       los dos perfiles fijos, modo técnico, failsafe, sentido del avance y ajustes del seguimiento
    js/sensores.js          diagnóstico de sensores del celular
    js/app.js               router, Prueba Tello, Sensores y Mis objetos
    js/plataforma.js        lo único que cambia entre la web y el APK del dron
    pages/*.php             vistas parciales (fragmentos HTML; no dependen de PHP)
    libs/tfjs, libs/coco-ssd  modelo de visión LOCAL (pesos en float16, ~10 MB, sí va al repo)
    libs/mobilenet            MobileNet v1 0.25 cortado en la "huella" (256 números) para Mis objetos, float16, 437 KB
    libs/nanotrack            NanoTrack V2 (HonglinChu/SiamTrackers, Apache 2.0): nanotrack.json + nanotrack-pesos.bin, float16, 663 KB
    js/dron-objetos.js        Mis objetos: huellas, IndexedDB y alta con 3 a 15 fotos
  public-portada/   portada del servidor (index.php y .htaccess que fuerza HTTPS)
  public-aula/      app del AULA: index.php, js/ (config-aula, app, api, auth, aula, admin), pages/ (login, aula, admin, cambiar-password), css/, img/
capacitor/        APK del dron: capacitor.config.json, package.json, network_security_config.xml, android_plugin/ (DronNativePlugin.java y TelloUdp.java)
capacitor-aula/   APK del aula: capacitor.config.json, package.json (sin plugin propio)
scripts/          tello-simulado.js (Tello falso para la PC: ok, batería, telemetría al 8890; --mudo), build-apk.js (dron | aula), check_js.py, check_refs.py (las dos apps), ci_firma_debug.sh (firma de los dos APK), generar_hash.php, convertir_nanotrack.py (ONNX → libs/nanotrack) y referencia_nanotrack.py (seguidor de Python con los ONNX: video sintético y tests/fixtures/nanotrack-referencia.json)
posibles-implementaciones/  pasos-y-misiones/ (lo que se sacó de la cabina el 26/11: Por pasos, Automático, Calibrar y el interruptor del control real), firmware del aula (pines del circuito soldado), carcasa del equipo del aula (aula-esp32/carcasa: OpenSCAD, para-imprimir/ y vistas), adaptadores genéricos (HTTP, UDP/TCP), herramientas viejas
docs/             guía de pruebas en clase, manuales, API, plan de pruebas, limitaciones, correcciones del informe, despliegue, seguimiento
docs/contexto/    informe, historial, reportes
```

## Cómo verificar y compilar

- Sintaxis: `node --check archivo.js` y `C:\xampp\php\php.exe -l archivo.php`. Balance de llaves: `python scripts/check_js.py`. Referencias a archivos: `python scripts/check_refs.py`. Los dos devuelven código distinto de 0 si fallan.
- Prueba web local:
  - `php -S 127.0.0.1:8088 -t backend/public` sirve la app del dron (no necesita la API).
  - El aula necesita la API: armá una carpeta con la app del dron en la raíz, `api` apuntando a `backend/api` y `aula` apuntando a `backend/public-aula` (junctions en Windows: `cmd /c mklink /J`), y serví esa carpeta con `php -S`. Así queda como en el hosting: `/`, `/api/` y `/aula/`.
  - MySQL: base `grupo5dron_db` importada desde `backend/sql/schema.sql`; `backend/config/config.php` local con root sin contraseña.
- Usuarios del seed: la contraseña de todos es `password` y tienen `debe_cambiar_password = 1`: la app obliga a cambiarla en el primer login (`auth.php?action=cambiar_mi_password`). Para volver al estado inicial de la base local, reimportá `schema.sql`.
- CORS: `config.php` tiene que incluir `https://localhost` en `cors_origenes` (ya está en `config.example.php`) para que el APK pueda usar la API.
- Pruebas automáticas: `node --test tests/*.test.js` (212 pruebas; `nanotrack.test.js` (11/12): posprocesado igual al seguidor de Python con los ONNX, recorte como cv2.resize, cuadro guía (cuenta, reinicio, no aprende el fondo), estados, huella, retoma y reaprende, rc 0 fuera de "siguiendo", nunca atrás ni de costado, informe y float16; `objeto-en-mano.test.js` y `rac.test.js` con las reglas del 11/12: confirma con 1 de 85 % o 3 de 75 %, retoma sola, "perdiendo" = rc 0 0 0 0, termo grande en la mano, `recuadrosCoco`; `menu-y-version.test.js`: menú con tres opciones, rutas técnicas, textos de la pantalla de la cámara y la versión que escribe `build-apk.js`; `ensayo-camara.test.js`: la pantalla con la cámara calcula lo mismo que la cabina en el aire, frases "Giraría a la izquierda", "Avanzaría (está lejos)", "Quieto: está cerca", nunca atrás, estadísticas e informe; `objeto-en-mano.test.js`: objeto en la mano, muebles y objetos lejos ignorados, quieto sin objeto, huella, objeto propio fuera de la mano; `lentitud-y-avisos.test.js`: lento = quieto sin apagarse, calentamiento, caras proyectadas, avisos sin repetir; además `conexion.test.js` con un plugin falso: 3 intentos y causa de cada error, `controlador.test.js`: avanza, nunca retrocede solo, gira, perdido = 0, muy cerca, objetos, límites, orden del rc, y `tello-simulado.test.js`) y la del plugin en Java: `javac -d build/java capacitor/android_plugin/TelloUdp.java tests/java/TelloUdpPrueba.java && java -cp build/java TelloUdpPrueba` (25; las dos corren en el job "verificar"). Antes eran (117 pruebas, 5 del historial guardado, 4 del botón de la pantalla completa; rac: reglas 75/8/3 de 5, cara/cuerpo, tocar recuadro, BlazeFace, diagnóstico; control-real: límites, perdido = quieto y `decidirSeguimiento`) (selector de Mis objetos, seguimiento con recorridos sintéticos, marco con bordes de la imagen analizada, inclinación por acelerómetro con eventos simulados, botones de mantener apretado con eventos de puntero simulados).
- Pruebas en navegador: Playwright con Microsoft Edge del sistema (`chromium.launch({ channel: 'msedge' })`). Para el TelloAdapter sin dron, se puede inyectar un mock de `window.Capacitor.Plugins.DronNative` que respete el contrato de arriba.
- APK: se compilan en GitHub Actions en cada push a `main` y en CUALQUIER PR (sin filtro de rama base desde el 11/12). Publicar en Releases (job `publicar`) es SOLO en push a `main`, y después `desplegar-cloudflare` sube la portada y los APK al Worker (también a mano con Run workflow en `main`); `publicar-prueba` solo corre a mano (workflow_dispatch) fuera de `main` y deja una pre-release `prueba-N` que no es la última versión. Artefactos: `Grupo5Dron-app-debug` (dron) y `Grupo5Aula-app-debug` (aula).
- Firmware del aula: el job "firmware" lo compila con PlatformIO (usa `config.h.example` como `config.h`) y compila también `tests/test_hardware.ino`. Desde este entorno de Claude no se puede: la red bloquea el registro de PlatformIO.
- Firma de los APK debug (los dos con la misma clave, `scripts/ci_firma_debug.sh`):
  - Si existe el secreto `DEBUG_KEYSTORE_BASE64`, `ci_firma_debug.sh instalar` lo instala como `~/.android/debug.keystore` (alias `androiddebugkey`, contraseña `android`) y `ci_firma_debug.sh verificar` comprueba con `apksigner` que el APK quedó firmado con esa clave.
  - Sin el secreto, o si no es válido, se usa la clave por defecto (cambia en cada build) y el build no falla.
  - El keystore nunca va al repo (`.gitignore`: `*.keystore`, `*.jks`, `*.keystore.b64`).
- NO agregues `android-actions/setup-android` al workflow: el SDK ya viene en el runner y esa acción rompió el build.
- Mantené Capacitor 5.x con Node 20 y JDK 17. No actualices Capacitor sin que Luciano lo pida.

## Reglas de trabajo

- Leé el código antes de editarlo y buscá con grep todos los usos de lo que cambiás.
- Cambios puntuales. Respetá los nombres existentes de funciones, IDs, endpoints y tablas.
- Archivos con finales de línea CRLF: si una edición falla, revisá eso.
- Nada de recursos externos (CDN, Google Fonts): el APK tiene que andar sin internet.
- Todo archivo que use la app tiene que tener extensión. En el APK, Capacitor responde index.html a cualquier ruta sin "." (html5mode). Por eso los shards del modelo son `group1-shardNofM.bin`. Si se cambia el modelo, renombrar los shards y sus `paths` en `model.json`, pasarlo a float16 con `python scripts/modelo_float16.py` y actualizar la lista de `sw.js` (y subir `CACHE_NAME`).
- Las páginas son .php pero no pueden depender de PHP para funcionar en el APK. No hay archivos `.html` en el proyecto (`check_refs.py` falla si aparece uno en `pages/` y avisa si una página trae código PHP). `build-apk.js` quita todo bloque `<?php ... ?>` / `<?= ... ?>` al generar `www/` y falla si queda alguno. Capacitor sirve `/pages/x.php` como archivo porque tiene extensión; `cargarPlantilla` (app.js) no depende del content-type y avisa si en lugar de la vista llega una página completa.
- `.gitattributes` marca como binarios `backend/public/libs/**`, imágenes, `.bin`, `.stl` y keystores (la PC tiene `core.autocrlf=true`).
- Sin credenciales reales en el repo. `config.php` y `config.h` están en `.gitignore`.
- Seguridad de vuelo. No debilites:
  - el botón de emergencia fijo y siempre visible;
  - la confirmación antes de despegar y el bloqueo del despegue sin telemetría;
  - el failsafe por pérdida de telemetría: freno + `land`, un reintento y aviso fijo. Desde que se dispara, NO sale ningún comando automático (ni `rc` ni keep-alive) para que el Tello pueda aterrizar solo a los ~15 s. Si vuelve la telemetría, reintenta `land`. Decisión de Luciano: NO cortar motores automáticamente;
  - que giroscopio (inclinación) y seguimiento arranquen desactivados y que al apagarlos sus ejes vuelvan a cero;
  - que los botones de movimiento frenen su eje al soltar, al salir del botón, al perder el toque, al pasar a segundo plano o al perder el foco, que arranquen en Lenta y que solo se puedan apretar en vuelo (el freno es soltar los botones; el botón rojo de "Por pasos" ya no existe);
  - el seguimiento (26/11): en el piso solo marca el objetivo y NO manda nada al dron. En vuelo, tocar Seguir lo mueve con los límites fijos `LIMITES_CONTROL_REAL` (giro 20, altura y avance 15, nunca roll, zona muerta 4); sin objetivo, "perdiendo" o perdido, rc 0 0 0 0 (11/12); con el recuadro cortado arriba o abajo nunca avanza, si ocupa el 85 % o más del alto o del ancho tampoco, y NUNCA retrocede solo (4/12: más cerca que el ideal queda en el lugar, girando y subiendo/bajando); solo si se cumplen las condiciones (altura 80-250 cm, batería 30 % o más, datos del dron, WebGL, 3 o más detecciones por segundo; de 3 a 4, con los límites achicados por `factorVelocidad`). La decisión de cada paso es `DronSeguimiento.decidirSeguimiento` (función pura, probada en `tests/control-real.test.js`). Se detiene con Detener seguimiento, botones/joysticks, inclinación, Despegar, Aterrizar, EMERGENCIA, failsafe, segundo plano, salir de la cabina o si aterrizó o se cortó la conexión. Si dejan de cumplirse las condiciones (por ejemplo, análisis lento), NO se apaga: frena (rc 0 0 0 0), queda quieto con "Analizando…" o el motivo y vuelve a moverlo cuando se cumplen (accion `quieto`, pedido del 5/12). Despegar lo detiene: para que siga hay que tocar Seguir ya en el aire. No hay confirmación propia: el acto explícito es tocar Seguir en el aire. "Mostrar un objeto" (11/12) pasa por las mismas `decidirSeguimiento` y `LIMITES_CONTROL_REAL`: con el cuadro guía, aprendiendo, perdiendo o perdido, rc 0 0 0 0; la distancia sale del tamaño que tenía al aprenderlo (= 1,5 m);
  - el aterrizaje al salir de la cabina en vuelo.
- Interfaz en español, tema oscuro con azul institucional, sin violetas.
- Diseño (rama `interfaz-bootstrap`, 13/11): Bootstrap 5.3.3 LOCAL (`libs/bootstrap/` en cada app, sin JS de Bootstrap) con `data-bs-theme="dark"` y el azul institucional en las variables `--bs-*` de `app.css`. Usar los componentes tal cual (navbar, list-group, alert, form-switch, progress, badge, table, nav-pills); `app.css` queda chico, solo con lo que Bootstrap no resuelve (cabina, estados sobre la imagen, colores del seguimiento, avisos, menú). Estilo racvision: `.etiqueta` arriba de cada título, títulos en mayúsculas, secciones "01 —", poco texto. `[hidden]` gana siempre (las utilidades `d-flex` usan `!important`). Sin sombras, gradientes ni brillos.
- Modo técnico (14/11): lo que sirve para probar o diagnosticar va con la clase `solo-tecnico` (oculta salvo `body.modo-tecnico`) y las pantallas `RUTAS_TECNICAS` (Prueba Tello, Sensores y, desde el 26/11, Configuración: sin el modo van al inicio; Probar seguimiento salió de las técnicas el 11/12). Se prende y se apaga con 5 toques seguidos en el título de la app (`[data-titulo-app]`: barra de arriba y título de la cabina; `App.modoTecnico()`, `App.cambiarModoTecnico()`, clave `grupo5dron_modo_tecnico`) y arranca apagado. El perfil Simulador solo vale con el modo técnico (`perfilActivoId`). Lo oculto sigue funcionando (por ejemplo, el failsafe).
- Lenguaje simple (pedido de Luciano del 6/11): en la interfaz normal nada de rc, UDP, telemetría, backend ni FPS; cada sección con una ayuda corta de una o dos líneas. En el modo técnico se pueden usar, con la explicación entre paréntesis, y cada herramienta lleva una línea que dice para qué sirve.
- Sin emojis en ningún lado (interfaz, firmware, scripts y CI; 14/11). Íconos: pocos, de Bootstrap Icons local (solo woff2), desde JS con `App.icono(nombre)` / `App.textoConIcono(el, nombre, texto)` (mapa `ICONOS` en `app.js`; un nombre sin ícono no dibuja nada) y `App.textoConPunto(el, color, texto)` para estados. Íconos decorativos con `aria-hidden` y siempre con texto visible o `aria-label`. Si cambia la lista de archivos de Bootstrap, actualizar `sw.js` (v17).
- Git: Luciano hace commit y push salvo que te pida lo contrario. Nunca uses `git push --force` ni `git reset --hard`.
- No escribas documentación final salvo que te lo pida (se hace al final del proyecto).
- Al terminar una tarea, separá siempre: qué verificaste de verdad, qué solo está escrito y qué necesita el dron o un Android real.

## Criterios de calidad

Gran parte del código lo generó otro agente con poca revisión. No asumas que está bien: verificalo.
- Funciona: cada pantalla carga sin errores en consola y cada botón hace lo que dice. El flujo completo del simulador (conectar, despegar, mover con los botones, girar, seguir, aterrizar, emergencia) anda de punta a punta.
- Responsive: se usa en celular. Revisá a 360, 390 y 412 px de ancho, en vertical y horizontal (la cabina se usa acostada). Sin scroll horizontal, botones táctiles de al menos 44 px, joysticks que no se superpongan con el video ni con el botón de emergencia.
- Consistente: mismos colores (variables de app.css), mismos componentes y textos en español claro en todas las pantallas.
- Robusto: errores de red con mensajes entendibles, nada que quede colgado esperando para siempre, estados de carga visibles.
- Limpio: sin código muerto, sin funciones duplicadas, sin `console.log` de depuración sueltos, sin archivos referenciados que no existen.

## Etapa C: carcasa del equipo del aula (versión 2 del 13/11, sin fuente)

- `posibles-implementaciones/aula-esp32/carcasa/`: `carcasa_aula.scad` (paramétrico), `para-imprimir/` (STL y `LEEME.txt` con configuración y tiempos), `vistas/`, `README.md` y `version-anterior-dos-pisos-con-HLK/` (versión con HLK y fusible: NO borrar).
- Dos pisos: abajo el relé (bornera al frente) y 2 PG7 para la fase de la lámpara; bandeja con un paso de 7 mm; arriba ESP32 (25 mm debajo para las fichas, USB-C contra el frente con ventana abierta hasta la tapa y ranuras para un precinto), BC337 y KY-022. Tapa con dos rótulas (giran 50°, `rotula_apriete` 0,1).
- Paredes de 2 mm, L = 68, 60 mm de alto, la pieza más grande Ø137. PrusaSlicer 2.7 (0,28 mm, 2 perímetros, 15 %): cuerpo 3 h 39, bandeja 1 h 14, tapa 1 h 16, cápsulas y tapones 9 min; total ~6 h 45 (con las mismas velocidades el cuerpo viejo daba 10 h 21, lo que tardó de verdad).
- Verificado en OpenSCAD: sólidos únicos y cerrados, vista `"choques"` vacía. Sin imprimir ni medir con calibre.

## Estado al 13/11/2026 (rama `prueba-en-clase`, PR #5, "NO MERGEAR: para probar en clase")

- Pedido de Luciano del 13/11: dejar todo listo para probarlo junto en clase. La rama `prueba-en-clase` junta la Etapa A (PR #3), la C (PR #4), la B, el S3, el aula y la documentación. El CI deja los dos APK. Recomendación: después de la clase, mergear solo el PR #5 y cerrar #3 y #4 (quedan contenidos).
- **Etapa B (seguimiento estilo RAC):** BlazeFace local para la cara (cuerpo de respaldo; tamaño ideal 7,5 % cara y 55 % cuerpo, ~3 m); un solo `Selector` para persona, clase tocada y Mis objetos con las reglas 75 % / 8 seguidas / 3 de 5; tocar un recuadro elige; pantalla `#/seguimiento` (cámara del celular, nunca manda nada) y las mismas tarjetas en la cabina (estado, confianza, historial de 20 con Limpiar, FPS, diagnóstico con foto de prueba de la NASA `img/prueba-persona.jpg`). La demo de Sensores se movió a `#/seguimiento`. `sw.js` v13.
- **S3:** control real en la cabina (ver "Reglas de trabajo"). Emergencia, failsafe, freno y despegue sin cambios (al apagarse por ellos, el control real no manda nada extra).
- **Aula:** solo luces (relé), proyector y aire (IR). Base con acciones fijas (`botones.accion`), código hasta 255 y trama cruda MEDIUMTEXT; API sin altas genéricas; aprender solo docente/admin. Arreglos: `esp32.php` incluía `botones.php` y los códigos nunca se guardaban; el firmware cortaba los aires (buffer 100 → 1024, fin de trama 50 ms), reenvía con el protocolo de IRremoteESP8266 o con la trama cruda, y el `WiFiClient` plano se destruía antes de usarse. Firmware 1.1.0.
- **Alimentación:** ESP32 por USB-C con cargador (5 V, 1 A o más; pico calculado ~520 mA). HLK y fusible fuera (mejora futura).
- **Verificado:** 107 pruebas; Chromium con WebGL (SwiftShader) y cámara falsa: sigue la cara al 96 %, historial y diagnóstico sin errores; cabina con mock del Tello: ensayo sin rc, control real dentro de límites, perdido = rc 0 0 0 0, botón y pérdida de conexión vuelven a ensayo y el failsafe aterriza; 360/390/412 vertical y horizontal; aula con PHP 8.3 + MariaDB y ESP32 simulado (aprender, código DAIKIN de 280 bits y 583 tiempos que vuelve igual, luces, permisos); OpenSCAD y PrusaSlicer (carcasa).
- **Sin probar:** todo con el celular, el dron, el ESP32 real, los controles del aula y la impresión. Guía: `docs/guia-pruebas-en-clase.md`.

## Estado al 14/11/2026 (rama `interfaz-bootstrap`, PR #6 hacia `prueba-en-clase`)

- Interfaz con Bootstrap 5.3 local (ver "Reglas de trabajo") y la dirección del servidor del aula fija (`SERVIDOR_AULA`).
- Dron simple: inicio con Entrar a la cabina; seguimiento en la cabina con botones grandes **Seguir persona** / **Seguir objeto** (lista con los objetos propios y los de COCO-SSD en español, `DronSeguimiento.clasesParaSeguir`, `elegirObjetivo`) y **Detener**; "Agregar objeto propio" dentro de Seguir objeto; el botón del costado es un atajo (Seguir persona / Detener seguimiento). Modo técnico con 5 toques (ver arriba).
- Aula sin la insignia ESP32 de la barra ni el botón de usuario (repetían lo de la página y el menú); usuario arriba del menú; Administración solo para el admin.
- Verificado con Playwright: modo normal y técnico, rutas técnicas, cabina con el Tello simulado (seguir persona, objeto, detener, atajo, mantener apretado), cámara falsa, aula con admin y docente. Sin probar en el celular.

## Estado al 29/11/2026 (rama `correcciones-finales`, sale de `main`)

- **Aula nueva, "IR Universal"** (reemplaza a la del servidor): `aula/app-android/` (Kotlin + Compose, "Grupo 5 Aula", `com.iruniversal.app`) y `aula/firmware-esp32/sketch_nov17a/` (Arduino). El ESP32 crea la red IR-UNIVERSAL; sin servidor, base ni login. Endpoints: `docs/api.md`.
- **Todo alojado en el ESP32** (pedido del profe): `/` portada (`aula/portada`), `/aula/` (adentro del programa, `pagina_aula.h`) y `/dron/` (LittleFS, sin modelos: `build-apk.js esp32` pone `Plataforma.SEGUIMIENTO` en false). `partitions.csv` (al lado del sketch): programa 1,5 MB, `senales` 64 KB, archivos 2,4 MB. `scripts/armar-web-esp32.js` genera `data/` (ignorada) y `scripts/armar-esp32.sh` arma todo. Los APK van por Releases (job `publicar`, solo en push a main).
- **Lo viejo del aula** está en `posibles-implementaciones/aula-version-servidor/` (ok de Luciano del 29/11). En `backend/` quedan la app del dron y `api/dron-perfiles.php` con `includes/`, `config/` y un `sql/schema.sql` recortado. Todo lo que este archivo dice más abajo de `public-aula`, `capacitor-aula`, PlatformIO, Docker, `SERVIDOR_AULA` y la API es de esa versión.
- **Cabina:** las cruces van sobre el video (`.cab-video` es un contenedor: `--lado` sale de `cqw`/`cqh`, entre 44 y 72 px). Botón del ojo con tres estados (`grupo5dron_controles_video`: visibles, tenues, ocultos; al ocultar se sueltan). Pantalla completa = clase `cab-completa` en el body (EMERGENCIA y Aterrizar quedan encima) + Fullscreen API en la web o `DronNativo.pantallaCompleta` en el APK; "atrás" sale (entrada en el historial). Celular parado: video cuadrado; acostado: botones al costado.
- **Sketch:** `RAW_BUFFER_LENGTH 750`, `RECORD_GAP_MICROS 36000` y `USE_16_BIT_TIMING_BUFFER` van antes de IRremote.hpp. Volver a aprender reemplaza; el aprendizaje descarta lo captado antes y corta a los 60 s; `ServidorAula` suelta conexiones sin pedido. El formato de las señales guardadas no cambió.
- **App:** los pedidos se abren sobre el WiFi aunque haya datos móviles (`Esp32.iniciar`); sin `material-icons` (vectores propios de Material).
- **Pruebas:** `aula/pruebas/esp32-simulado.js` (mismos endpoints), `capturas_app.py` (app en un emulador en el CI, `capturas-aula.yml`), job `sketch-aula`.
- El texto en el piso dice "Despegá para que el dron siga al objetivo. Ya en el aire, volvé a tocar Seguir." (despegar sigue deteniendo el seguimiento: decisión confirmada del 26/11).

## Estado al 30/11/2026 (misma rama y PR 8: red del colegio, hosting e historial)

- **Redes:** AP + STA. `WiFi.setAutoReconnect(false)` y un intento por minuto (buscar la red corta a los celulares de IR-UNIVERSAL). Claves en `secrets.h` (ignorado); sin él no compila y `armar-esp32.sh` usa `secrets.example.h`. El CI publica solo `littlefs.bin`: el programa lleva las claves adentro.
- **Encontrar al ESP32:** `tareaAvisarIp` (tarea aparte, HTTPS con `useBuiltinCACertBundle`) manda la IP a `hosting/aula/ip.php`; `hosting/aula/` redirige; vence a los 30 minutos; solo IP de red local. mDNS `grupo5aula.local`.
- **App del aula:** `Esp32.buscar()` (en 192.168.4.x solo la propia; si no, última, hosting, .local y propia) y `/status` tiene que decir `IR UNIVERSAL OK`. La dirección del hosting es `hosting=` en `gradle.properties`. HTTP permitido en general (Android no acepta rangos): el filtro es `esIpLocal`. `targetSdk` 36: con 37 Android pide un permiso aparte para la red local. No hace falta guardar nada más: las señales viven en el ESP32.
- **Servidor ("hosting" en el código):** el VPS, contenedor `grupo5-web`, `https://40.160.138.65`. Sin deploy desde el CI (decisión del usuario: ninguna llave del servidor en GitHub): el CI publica en Releases y una persona corre `docker/desplegar.sh` (SFTP). `docker/` y `armar-paquete-servidor.py` volvieron a la raíz. Token: `ESP32_TOKEN` del `.env` = `HOSTING_TOKEN`. La IP va en la carpeta temporal del contenedor (el sitio es de solo lectura). La API y la base viejas se apagaron el 30/11 sin borrar datos (`aula-vieja/`, `grupo5-db` detenido y copia SQL en el servidor): `rsync` excluye `api`, `includes` y `config`, y `db` tiene `profiles`. No tocar el proxy ni control-aula. `/descargas` del ESP32 redirige ahí.
- **Pantalla completa (1/12):** un solo botón `#btn-vuelo-completa` (Despegar en el piso, Aterrizar en vuelo, apagado mientras despega o aterriza; sale de `Dron.botonVuelo`, función pura, y de `enVuelo` del adaptador) y EMERGENCIA al lado, abajo al centro, 44 px de alto. Llaman a `_confirmarDespegue` y `_aterrizar` de siempre. Acostado, las cruces se achican lo justo para dejarles lugar. La pantalla normal no cambió (medida contra la versión anterior).
- **Dron:** `grupo5dron_historial` (50, con fecha) y `grupo5dron_ultimo_objeto`. La velocidad, la inclinación y el seguimiento NO se guardan, a propósito (arrancan en Lenta y apagados).

## Estado al 26/11/2026 (rama `mejoras-entrega`, cabina simple)

- Servidor por la IP con HTTPS (26/11, noche): un celular de un cliente no resolvía `grupo5.40-160-138-65.sslip.io` (DNS_PROBE_FINISHED_NXDOMAIN: su DNS bloquea sslip.io). Ahora la dirección principal es **https://40.160.138.65/**, con certificado de Let's Encrypt para la IP (perfil shortlived, ~6 días; `renew_before_expiry = 3 days` y cron diario en el servidor). Su bloque en `proxy/data/nginx/custom/http.conf` es `default_server` del 443 (por IP no hay SNI) y devuelve 444 a cualquier otro nombre. `SERVIDOR_AULA` = `https://40.160.138.65/api`. La dirección sslip.io sigue andando.
- OJO con `proxy/data/nginx/custom/http.conf`: también tiene el bloque de control-aula (otro proyecto, lo movió ahí otra sesión el 26/11). El 26/11 se pisó por error al copiar `docker/proxy-https.conf` entero y control-aula estuvo caído unos minutos; se restauró (copia en `~/proxy/http.conf.con-control-aula-*`). Editar solo los bloques de Grupo 5, nunca reemplazar el archivo.

- Cabina simple, igual en el APK y en la web (en la web, con el Simulador): EMERGENCIA fija (abajo con el celular parado, arriba a la derecha acostado); video con estado, batería y altura; velocidad Lenta/Normal/Rápida; fila de arriba en dos columnas iguales de 44 px: [Despegar] [Inclinación: apagada] / [Aterrizar] [Seguir persona][Seguir objeto]; debajo, las dos cruces de mantener apretado ("Subir y bajar · Girar" y "Avanzar · De costado"; al soltar, frena; botones de 44 a 56 px que se achican con el ancho, 16 px libres entre las cruces a 360 px; acostado se ocultan los rótulos). Abajo, la sección "Seguimiento" (sin número): tarjeta de estado; "Análisis de confianza" e "Historial de detección" solo mientras sigue; la lista de objetos aparece al tocar "Seguir objeto" ("Seguir este objeto" y "Agregar objeto propio"). Pie: "Volá con supervisión y con 3 × 3 m libres de personas". Al final, un espacio medido desde EMERGENCIA para que no tape lo último. Botones apagados con más contraste.
- Se sacaron de la cabina "Por pasos" (con su botón rojo de frenar), "Automático" (misiones), la sección "Inclinación" con Calibrar y el interruptor "Control real (experimental)" con su cartel y su confirmación. Guardado en `posibles-implementaciones/pasos-y-misiones/`.
- Inclinación: botón de arriba. Al prenderla, la posición del celular en ese momento es "quieto" (aviso "Inclinación prendida: esta posición es quieto"); si gira la pantalla se apaga y hay que volver a prenderla.
- Seguimiento: "Seguir persona" (cara con BlazeFace, cuerpo de respaldo) o "Seguir objeto" (COCO-SSD en español + Mis objetos). Mientras sigue, el botón de arriba dice "Detener seguimiento" y "Seguir objeto" se oculta. En el piso solo marca el objetivo (recuadro y etiqueta con nombre y %) con el cartel "En el piso solo marca el objetivo. Despegá y tocá Seguir para que el dron lo siga."; Despegar lo detiene ("Seguimiento detenido para despegar..."). En vuelo confirma con 8 detecciones seguidas de 75 % o más y lo sigue despacio (ver "Reglas de trabajo"). Perdido (3 de 5): queda quieto (rc 0 0 0 0), "Objetivo perdido: el dron queda quieto", y lo retoma si reaparece cerca en 5 s. Si no se cumplen las condiciones al empezar, no lo mueve y dice "Todavía no sigue: <motivo>"; si dejan de cumplirse mientras lo movía, se detiene con freno y avisa el motivo.
- Configuración (`config-dron`) pasa a `RUTAS_TECNICAS`: solo con el modo técnico (en el modo normal no se podía cambiar nada).
- Error de conexión: "No se encuentra el dron. Prendelo y conectá el celular a su WiFi (TELLO-…)."; el detalle técnico (por ejemplo, respuesta: "timeout") solo con el modo técnico.
- La pantalla de la cámara del celular (`#/seguimiento`; técnica hasta el 11/12) sigue igual: nunca manda nada al dron. La confirmación de despegue, el failsafe y EMERGENCIA no cambiaron.
- Revisión independiente (3 lentes + verificación): se arreglaron 6 problemas. El más serio: un "Seguir" tocado en el piso que todavía cargaba el detector se activaba solo después de despegar. Ahora `_pedidoSeguimiento` (lo cambia `_apagarSeguimiento`: Detener, botones, inclinación, Despegar, Aterrizar, EMERGENCIA, failsafe, segundo plano) y el estado del vuelo al pedir se revisan después de cada espera; si cambió algo, avisa "volvé a tocar Seguir". Además: un solo "Seguir" cargando a la vez (`_preparando`); `_onSeguimientoComando` ignora el aviso 'apagado' de `desactivar()` (cambiar de objetivo en vuelo ya no lo corta); al empezar a mover el dron se sueltan los botones; la tarjeta dice "El dron queda quieto hasta confirmar el objetivo" mientras busca; los primeros 2 s dice "Preparando para seguir..." en vez del motivo; motivos sin tecnicismos.
- Verificado: 108 pruebas automáticas (incluye `decidirSeguimiento` en `tests/control-real.test.js`); Edge con el Tello simulado a 360/412/740 parado y 740x360/915x412 acostado, sin conexión y en vuelo (nada se pisa, nada baja de 44 px, EMERGENCIA no tapa lo último, sin errores de consola); seguimiento de punta a punta con la foto de prueba dibujada en el video (27 controles: en el piso no sale rc; despegar lo detiene; en vuelo manda rc dentro de los límites; perdido rc 0 0 0 0; cambiar de objetivo no lo corta; botón de movimiento y Aterrizar lo detienen; Seguir en el piso + Despegar mientras carga no se activa solo; doble toque mientras carga sin error). En esa PC sin placa de video, para el camino que mueve el dron se bajó solo `fpsMinReal` (y se dio más tolerancia a la pérdida) en el navegador de prueba; los límites no se tocaron.
- Sin probar: la cabina simple en el celular (A06) y todo el seguimiento en vuelo con el Tello real (ganancias, si confirma rápido, si las condiciones cortan seguido).

## Estado al 17/11/2026 (rama `mejoras-entrega`, sale de `prueba-en-clase` con `interfaz-bootstrap` adentro)

- Revisión completa contra los requisitos: `docs/estado-del-proyecto.md` (incluye los errores de vuelo y de la lógica del aula que quedaron PARA CONSULTAR, sin tocar).
- Web y APK separados en un archivo por app, portada, rutas relativas en la app del dron (raíz o subcarpeta; `sw.js` v15 atiende solo su carpeta) y web del dron con el Simulador automático.
- Interfaz: un solo botón principal por pantalla (`.btn-primary`; el segundo nivel es `.btn-outline-primary` en azul institucional). Cabina: atajos Seguir persona | Seguir objeto al lado de Inclinación (se ven con el celular acostado), "Inclinación: apagada / activa". Aula: cada aparato con su estado en grande (`.aparato-estado`, `estadoAparato()` en `aula.js`; el de las luces es la última orden cumplida, la API no guarda el estado del relé) y "Aprender código" en tres pasos (`#bloque-aprender[data-paso]`).
- Hosting: `python scripts/armar-paquete-servidor.py` deja `dist/paquete-servidor.zip` (portada, `aula/`, `dron/`, `api/`, `includes/`, `config/` sin `config.php`, `apk/`) y `dist/base-de-datos.sql`. `includes/` y `config/` llevan `.htaccess` con `Require all denied`. Guía: `docs/despliegue-hosting.md`. Los APK se copian a mano a `apk/` (ignorada por git) antes de armar el paquete.
- Los commits se hacen solo con la cuenta Campa002 (pedido del 17/11).
- Servidor (17/11): el mismo VPS con Docker donde está RAC, en `server/grupo5/` (contenedores `grupo5-web`, PHP 8.2 + Apache, y `grupo5-db`, MariaDB 10.11; red `proxy-network`). Direcciones: `https://grupo5.40-160-138-65.sslip.io/` (HTTPS, la que usan `SERVIDOR_AULA`, el ESP32 y la cámara; sslip.io es la IP escrita como nombre, no hay dominio comprado) y `http://40.160.138.65:8086/` (por IP, sin HTTPS). El HTTPS se hizo a mano en Nginx Proxy Manager: certificado `grupo5-sslip` con certbot dentro de `proxy-app-1`, `docker/proxy-https.conf` copiado como `proxy/data/nginx/custom/http.conf` y renovación por cron los lunes (no aparece en la pantalla del proxy). La portada fuerza HTTPS solo si se entra por nombre. Se instala y se actualiza con `bash docker/desplegar.sh usuario@servidor dominio`; las claves se crean al azar en el servidor (`.env`, `CLAVES-INICIALES.txt`) y `docker/config.docker.php` las lee de variables de entorno. PHP y MariaDB usan la misma zona horaria. El usuario y la IP del servidor no van al repo.
- Verificado: 107 pruebas, `check_refs.py`, `php -l`, Edge a 360/412/740 sin errores de consola ni scroll horizontal (dron en `/` y en `/dron/`, aula, portada), Simulador en la web, plugin simulado en el camino del APK, aula con PHP 8.2 + MariaDB. Sin verificar: CI, los dos APK, celular, dron y circuito.

## Decisiones tomadas sin consultar (13/11 y 26/11)

Del 26/11 (cabina simple):
- Despegar detiene el seguimiento: para que el dron siga a alguien hay que tocar Seguir ya en el aire (así nunca arranca a moverse solo después de despegar). **Confirmado por Luciano el 26/11** ("Tocar Seguir en el aire"): no cambiarlo sin preguntarle.
- Si dejan de cumplirse las condiciones mientras lo movía, el seguimiento se detiene con freno (no queda quieto esperando para retomar solo): la misma seguridad que antes, cuando había que reactivar el control real.
- La inclinación y el seguimiento no andan juntos: prender uno apaga el otro.
- Configuración pasa al modo técnico.
- El cartel sobre el video mientras sigue solo aparece en el modo técnico (con el rc); en el modo normal el estado ya está en la etiqueta de arriba del video.
- Los botones grandes de la sección Seguimiento (Seguir persona, Seguir objeto, Detener) se sacaron de la cabina porque repetían los de arriba; siguen en la pantalla técnica de la cámara.

Del 13/11:

- Etapa B, S3, aula y documentación como commits en `prueba-en-clase` (no una rama por etapa): Luciano pidió una sola rama para probar. Los PR #3 y #4 quedan como estaban.
- BlazeFace "back" (entrada 256) de @vladmandic/human-models (MIT; original de MediaPipe, Apache 2.0) con decodificador propio: el paquete oficial no anda con ese modelo y el "front" no detecta caras de menos del 20 % del alto.
- Después de "Objetivo perdido" solo se retoma algo cerca de donde estaba durante 5 s; si no, hay que volver a elegir (para que el control real no se enganche solo con otra persona). En Mis objetos se busca en cualquier lugar.
- Tamaño ideal del cuerpo de 45 % a 55 % para que coincida con la cara (7,5 %) a la misma distancia (~3 m).
- Diagnóstico con una foto de dominio público (NASA, astronauta Eileen Collins, de scikit-image) para separar "la GPU calcula mal" de "la cámara no ve".
- Control real: además de lo pedido, exige las condiciones ya definidas (altura 80-250 cm, batería ≥ 30 %, datos del dron, WebGL, ≥ 4 FPS) y vuelve a ensayo si dejan de cumplirse o si se activa la inclinación. (Reemplazada el 26/11: ya no hay ensayo ni interruptor; las condiciones siguen y, si dejan de cumplirse, el seguimiento se detiene con freno.)
- Aula: una instalación = un aula (sin tabla de aulas). Se sacaron las altas genéricas de aparatos y botones, la tarjeta "Parámetros del ESP32" (no hacía nada) y el giroscopio de la administración del aula. "Subir/Bajar temperatura" aparecen solo con código.
- En clase el aula se prueba con XAMPP en una notebook y el navegador del celular (el APK necesita HTTPS).
- Carcasa: dos pisos (no entra en uno), L = 68, 60 mm de alto; se aceptó 6 h 45 min de impresión.

## Estado al 11/11/2026

- Etapa A: aula separada del dron (11/11). Ver "Arquitectura".
  - App del dron sin aula, administración, login, API ni ESP32; inicio con "Cabina" y "Prueba Tello"; perfiles fijos; Prueba Tello sin URL de la API ni sesión; `sw.js` v12.
  - App del aula nueva en `backend/public-aula/` (login, aula, administración, cambio de contraseña) y APK "Grupo 5 Aula". Se sacaron los botones del canal 2 del relé (el circuito tiene un solo relé).
  - Firmware alineado al circuito soldado: emisor GPIO18 (BC337 con 2 LEDs IR en serie), relé de las luces GPIO26, receptor KY-022 GPIO15. `PIN_IR_SEND`, `PIN_RELE_LUCES`, `PIN_IR_RECV` y `RELE_ACTIVO_EN_BAJO` (1 por defecto) en `config.h.example`. Un solo relé. README del firmware y banco de pruebas actualizados.
  - Verificado: con PHP + MariaDB locales (dron en `/`, API en `/api/`, aula en `/aula/`) y Playwright: las dos apps sin errores de consola, la del dron sin ningún pedido a `/api`, login del aula con cambio de contraseña y vuelta al destino, docente sin administración, 360/412/740 sin scroll; estilos idénticos a `main` en todas las pantallas; `ci_firma_debug.sh` con secreto válido, inválido y sin secreto. El APK del aula y el firmware los compila el CI.
  - Sin probar: los dos APK en el celular, el aula contra el hosting real (HTTPS) y el firmware en el ESP32.

## Estado al 6/11/2026

- Botones de mantener apretado en la cabina (6/11, después de la primera prueba: los joysticks movían el Tello real, pero eran muy sensibles):
  - Adelante, Atrás, Izquierda, Derecha (cruz derecha) y Subir, Bajar, Girar a la izquierda y a la derecha (cruz izquierda). Mientras están apretados, su eje vale la velocidad elegida; al soltar, ese eje vuelve a 0 y el `rc` sale en el acto (`DroneAdapter.enviarEjesYa`). Se combinan con dos dedos; opuestos se anulan.
  - Velocidad: Lenta (rc 20, por defecto y siempre al entrar), Normal (35) y Rápida (50).
  - Frenan también si el dedo sale del botón, si se cancela o pierde el toque, si la app pasa a segundo plano, si la ventana pierde el foco o al salir. Solo se pueden apretar en vuelo; un paso o una misión los sueltan; emergencia y failsafe también. Con la inclinación activa, los de avance y costados quedan bloqueados.
  - Los joysticks siguen, solo en el modo técnico ("Usar joysticks"); al salir de la cabina vuelven los botones.
  - Verificado: `tests/botones.test.js` (12 pruebas); mock del Tello (`rc 0 20 0 0` en Lenta, `rc 0 35 35 0` con Adelante + Subir, `rc 0 0 0 0` al salir del botón, en segundo plano y al perder el foco); simulador de punta a punta; 360/390/412 en vertical y horizontal sin scroll ni superposición, botones de 44 px o más. Sin probar con el dron.

- Primera prueba con el Tello real (TELLO-FCD710, A06) y arreglos (6/11, noche):
  - Resultado: con datos móviles prendidos, "command" sin respuesta; con datos apagados conecta, llegan datos y video (con cuadros rotos) y despega, pero la cabina queda en "Despegando...", sin confirmar `streamon`, los controles no andan y el Tello aterriza solo a los ~15 s.
  - Causa: cada `enviarComando` usaba un socket nuevo (puerto distinto) que se cerraba al terminar, y el `rc` salía de otro. El Tello contesta a un solo destino, así que las respuestas se perdían. Sin el "ok" del takeoff la app no pasaba a "en vuelo", no mandaba `rc` ni keep-alive (la espera de 20 s supera los 15 s del Tello) y el respaldo por telemetría recién se miraba al vencer.
  - Arreglos: plugin 2.2.0 (socket único en el puerto local 8889 con hilo lector; WiFi vinculado aunque haya datos móviles; pérdidas de video marcadas y buffer de 2 MB); despegue confirmado por telemetría (desde los 6 s: 30 cm o más y motores encendidos, por el avance de `time`); `rc 0 0 0 0` por segundo desde los 8 s del despegue; `streamon` confirmado si llega video; registro de comandos con puertos (modo técnico, cabina y Prueba Tello); Prueba Tello dice qué red usa.
  - Verificado: plugin con `javac --release 17` contra stubs y un Tello simulado por UDP (el plugin viejo reproduce las fallas, el nuevo no); cabina con mock del plugin (despegue normal, sin respuesta, sin despegar y sin respuesta a `streamon`); simulador de punta a punta; pruebas de siempre. Sin probar con el dron.

- Detección en el A06 (GPU Mali), Mis objetos y lenguaje simple (6/11, historial §3, punto 28):
  - Si la GPU no puede escribir float32, se apaga el empaquetado de WebGL (`WEBGL_PACK*`, `WEBGL_CONV_IM2COL`): el arreglo conocido para Mali. Modo técnico: "Probar este cuadro en CPU" (mismo cuadro con WebGL y con CPU, lado a lado) y la miniatura con todas las detecciones desde el 10 % (el umbral para seguir sigue en 50 %).
  - Un solo detector en memoria para toda la app (`DronSeguimiento.cargarDetector`).
  - Mis objetos (`#/objetos`): de 3 a 15 fotos; el recuadro más grande del detector o la foto entera; huella con MobileNet; IndexedDB. "¿Qué seguir?" en la cabina y en Sensores. `SelectorObjeto`: confirmar con 8 (75 %), perder con 3 de 5, como mucho 3 comparaciones por cuadro, re-verificación cada ~1 s; "No encuentro «nombre»" a los 3 s. Sigue en ensayo.
  - WASM NO se agregó (propuesto, ver historial).

- Primera prueba del APK en un Samsung Galaxy A06 (Android 16, sin dron, sin giroscopio ni magnetómetro). Arreglos del 6/11 (historial §3, punto 24):
  - Detección: la imagen que va al modelo respeta la proporción (vertical → cuadrado con bordes; 4:3 del Tello sin cambios). `Seguimiento.marcoAnalisis`. Miniatura "lo que ve el modelo", brillo del cuadro y datos de WebGL en el modo técnico; el CSV trae una primera línea con cámara, imagen analizada y backend. La caja de la demo toma la proporción de la cámara.
  - Interfaz minimalista con modo técnico. Inicio: solo Aula y Dron. Cabina: estados, batería y altura sobre el video. Sensores: inclinación y detección. Prueba Tello: cinco pasos y "Listo para volar" o qué falta. "Mis objetos" oculto hasta S4.
  - Inclinación: `LectorInclinacion` (dron-giroscopio.js) usa deviceorientation y, si no llega con datos, el acelerómetro; sin giro vertical y con aviso. El diagnóstico de Sensores escucha los eventos de verdad.
  - Inclinación respecto de la PANTALLA (vertical y las dos horizontales, `inclinacionEnPantalla`); en vertical natural, los mismos valores de siempre. Si la pantalla gira con la inclinación activada, se apaga con los ejes en cero y pide volver a activarla (recalibra). Decisión de Luciano del 6/11.
  - Sentido del avance (decisión de Luciano del 6/11): inclinar hacia adelante (el borde de arriba de la pantalla hacia abajo, alejándose) avanza, como empujar un joystick. "Invertir avance" (modo técnico, Config. Dron, clave `grupo5dron_invertir_avance`) vuelve al sentido anterior; se lee al activar la inclinación.
  - Modelo en float16 (`scripts/modelo_float16.py`): 9.017.328 bytes en 3 shards, mismas detecciones y FPS que float32 en la PC; `sw.js` v9.
- Sin login de entrada y sin "Acerca de" (6/11): ver "Arquitectura". `pages/acerca.php` borrada; `sw.js` v10; `check_refs.py` lee las rutas de `RUTAS_DRON`, `RUTAS_SIN_CUENTA` y `RUTAS_VALIDAS` y falla si no las encuentra.
- Sin probar en el celular: si la detección mejora en el A06 y qué muestra la miniatura; el respaldo por acelerómetro con el sensor real (signos de adelante/atrás y costados).

## Estado al 5/11/2026

- Auditoría completa hecha con Claude Code el 5/11. El detalle de lo que se encontró está en el historial (§3, puntos 12 y 13).
- La "revisión antes del vuelo" (contrato JS-plugin centralizado, video agrupado ~30 ms, job "verificar") NO la llegó a aplicar Antigravity; la aplicó Claude Code en la Fase 1.
- Fase 1 aplicada y commiteada el 5/11:
  - modo sin cuenta;
  - cabina rehecha: emergencia fija, horizontal con joystick | video | joystick, controles ≥ 44 px;
  - pasos y misiones funcionando, con el `rc` pausado durante las maniobras;
  - failsafe arreglado;
  - ejes RC independientes y ceros al apagar el giroscopio;
  - validación de respuestas del Tello;
  - aterrizar al salir de la cabina en vuelo;
  - Prueba Tello con escuchas reales;
  - video conectado a la cabina;
  - plugin 2.1.0.
- Verificado ejecutando:
  - sintaxis JS/PHP y scripts de chequeo;
  - Playwright + Edge: Simulador de punta a punta, mock del plugin, decodificador de video con H.264 real en paquetes de 1460 bytes, responsive a 360/390/412 en las dos orientaciones;
  - el plugin compila con javac 17 contra stubs de Android y Capacitor.
- SIN probar con hardware: todo lo UDP real, `vincularRedWifi`, video del Tello en el WebView, failsafe en vuelo, seguimiento.
- Fase 2 aplicada el 5/11 (verificada con Playwright contra PHP + MySQL locales):
  - perfiles: contrato con la API corregido; dos perfiles locales fijos (DJI Tello y Simulador) más los del servidor; sin llamadas a la API en modo sin cuenta; crear y editar para admin y docente, eliminar solo admin; la plantilla de comandos salió del formulario;
  - `api.js`: timeout de 10 s y `signal`; un 401 con sesión dispara `grupo5dron:sesion-vencida`: en el aula va al login y en las pantallas del dron pasa a modo sin cuenta;
  - cambio obligatorio de contraseña (`#/cambiar-password`, `auth.php?action=cambiar_mi_password`), también accesible desde el menú de usuario;
  - `https://localhost` en `config.example.php`, y contraseña del seed corregida en el README y en `schema.sql`.
- Fase 3 aplicada el 5/11 (verificada con Playwright a 360/390/412 en las dos orientaciones, con PHP + MySQL locales):
  - modo sin cuenta: "Usar el dron sin cuenta" lleva al inicio con las dos opciones (Dron entra directo; Aula lleva al login); sin la tarjeta del ESP32;
  - app.css: utilidades y `.alerta*` que faltaban, `[hidden]` global, `.campo__ayuda`, inputs y botones de modal de 44 px;
  - contraste ≥ 4,5:1 (botones primario, peligro y éxito, y texto terciario `#8696ab`);
  - header: botones de 44 px, badge compacto (solo el ícono en pantallas de 480 px o menos), título con "…";
  - modal de perfiles con el componente `.modal-overlay` / `.modal`; Prueba Tello con controles de 44 px;
  - Sensores: lectura en vivo del giroscopio (beta, gamma, alpha), con aviso si no llegan datos;
  - Acerca: datos técnicos reales y solo los nombres de los integrantes (los roles los tiene que confirmar Luciano).
- Fase 4 aplicada el 5/11 (verificada con Playwright, con el service worker activo):
  - service worker v6: en el navegador, primero la red para páginas, JS y CSS (la caché solo sin conexión o si la red tarda más de 3 s); en el APK no se registra y se desregistra si había uno; las plantillas se piden sin `?v=` y revalidando;
  - `mostrarToast` con `textContent` (no interpreta HTML);
  - borrado el CSS de la cabina vieja (`.dron-*`, `.joystick-*`, `.btn--emergencia`, `.sensor-camara`, `.barra-progreso`); quedan a propósito utilidades genéricas sin uso (`texto-exito`, `flex-col`, `oculto`, etc.) para el aula;
  - sin `'use strict'` dentro de clases, sin métodos ni opciones sin uso (giroscopio, joystick, sensores, seguimiento) y sin `console.log`/`console.info` de depuración.
- Cuando cambie la lista de archivos de `sw.js` (`RECURSOS_ESTATICOS`), subí `CACHE_NAME`. Para cambios de contenido no hace falta: el service worker pide primero a la red.
- `mostrarModalUsuario` (app.js) escapa el nombre, el email y el rol con `escaparHtml` antes de armar el modal.
- Seguimiento, etapa S2 (6/11):
  - Panel sobre el video (backend, FPS, demora, estado, personas y condiciones del control real); el comando lo muestra el cartel "ENSAYO".
  - Ajustes editables en Config. del dron, guardados en el teléfono (`grupo5dron_seguimiento_ajustes`, rangos en `DronSeguimiento.RANGOS`). Incluyen los de "Mis objetos" con el criterio de RAC (75 % y 8 detecciones; pérdida 3 de 5).
  - "Copiar registro": CSV por cuadro con detección, comando y telemetría; hasta 3000 cuadros.
  - Demo con la cámara del celular en Sensores: misma tubería y panel, en ensayo; apaga la cámara al salir.
  - Capacitor 5.7.8 pide el permiso CAMERA en tiempo de ejecución para el WebView (`BridgeWebChromeClient.onPermissionRequest`).
- Seguimiento, etapa S1 (6/11): `dron-seguimiento.js` es una sola tubería.
  - Visión: COCO-SSD sobre una imagen de 480 px, de 5 a 10 FPS sin superponer, con aviso si TensorFlow no usa WebGL.
  - Selector: fija la persona más grande, con premio por estar centrada; ignora las de menos del 12 % del alto; asocia con la última detección cruda y su velocidad; tolera pérdidas de 1,5 s; después solo retoma cerca de donde estaba durante 5 s.
  - Controlador puro: yaw centra, throttle altura (no actúa si el recuadro está cortado), pitch distancia por la altura del recuadro, nunca roll; zona muerta, límites, aceleración gradual y vencimiento con decaimiento.
  - Bucle a 15 Hz y condiciones para el control real (función pura, se aplica en S3).
  - Pruebas: `tests/seguimiento.test.js` (`node --test`, 25 pruebas, también en CI).
  - "Despegar" queda deshabilitado con "Esperando telemetría…" hasta el primer paquete.
  - La cancelación por toque de joystick se implementa en S3 con el control real: en ensayo los joysticks siguen funcionando.
- Seguimiento, etapa S0 (6/11): en la cabina "Ensayo" calcula el comando y lo muestra sobre el video, pero nunca escribe los ejes del rc. Se puede usar en tierra y no interfiere con los joysticks ni con el giroscopio. Auditoría y plan completos del seguimiento: historial, §3, punto 17.

## Estado al 4/12/2026 (rama `arreglo-conexion-dron`, PR hacia `main`)

- Pedido de Luciano: el APK no conectaba con el Tello real (Galaxy A06, datos móviles prendidos, "Conectado sin Internet"): "Desconectado" y "No se encuentra el dron". Se revisó todo el camino (CI → MainActivity → Plataforma → DronNativo → plugin → UDP). El registro del plugin, los permisos y el hilo lector estaban bien. Lo más probable: con los datos prendidos Android deja el WiFi del Tello en segundo plano y el plugin lo usaba antes de que el pedido de red lo pasara a primer plano; si `bindSocket` fallaba solo quedaba en el log y el socket salía por los datos móviles. Además todos los errores terminaban en el mismo mensaje. Sin el dron no se pudo confirmar cuál de las causas era.
- Plugin 2.4.0 (ver "Contrato"), `TelloAdapter.conectar` con 3 intentos (3 s cada uno, la red se vuelve a pedir en cada uno) y el mensaje con la causa (`DronAdaptadores.causaDeConexion`): falta el plugin, no se encontró la red del Tello, otro WiFi, VPN, puerto 8889 ocupado, falló el envío o el dron no respondió a "command". Prueba Tello en seis pasos (plugin, red WiFi, command con el puerto local, batería, telemetría, video).
- Seguimiento: distancia ~1,7 m con la cara (11 %) y ~2 m con el cuerpo (75 %); objetos a 1,5 m según su alto real (`ALTURA_REAL_M`, `alturaIdealObjeto`); recuadro cortado o ≥ 85 % → no avanza; más cerca que el ideal → fb 0, nunca retrocede solo (pedido del 4/12, rama `seguimiento-cualquier-distancia`); de 3 a 4 detecciones por segundo, límites achicados; si no llega a 4, imagen de 320 px. Ajustes viejos guardados se reemplazan.
- Verificado: 145 pruebas de Node y 25 de Java; plugin compilado contra stubs; Chromium con un plugin simulado 2.4.0 (los cuatro casos de error con su mensaje, conexión al tercer intento, vuelo: rc solo en vuelo ~15 Hz, command cada 8 s solo en tierra, mantener apretado, EMERGENCIA a los 41 ms, failsafe a los 3,5 s sin nada automático después; Prueba Tello e informe; seguimiento de punta a punta con la foto de prueba).
- A vigilar: en la PC sin placa de video cada análisis frena la página ~1 s y el rc sale cada ~1 s mientras sigue. En el celular con WebGL debería ser mucho menos. Si en vuelo da tirones, mandar el rc desde el plugin con un "hombre muerto" (freno si la página no actualiza en 0,5 s): propuesto, no hecho.
- Sin probar: todo con el Tello real y el A06.

## Estado al 5/12/2026 (rama `seguimiento-rapido-objeto-en-mano`, sale de `seguimiento-cualquier-distancia`, PR sin integrar)

- Pedido de Luciano: en el A06 "Seguir persona" se cortaba ("la imagen se analiza muy lento", "Objetivo perdido" repetido) y los avisos tapaban la barra de estado. Y "Seguir objeto" pasa a ser el objeto que la persona tiene en la mano.
- **Más rápido:** imagen de 320 px (256 si el celular es lento; los 480 guardados pasan a 320), la cara cada 3 análisis (`carasCada`; entre medio se mueve con el cuerpo, `proyectarCaras`), con persona solo se usan las personas de COCO, calentamiento con los tamaños reales (`Vision.calentar`, con pausas para que entren los datos del dron) y los primeros 3 s no cuentan para la velocidad (`calentando`). La cabina carga y calienta los modelos en el piso apenas conecta (`_precargarSeguimiento`): cargarlos en el aire congela la página y podía disparar el failsafe. La pérdida por tiempo espera ~3 análisis (`toleranciaMinMs`). Arreglo: al desactivar y activar enseguida (Despegar y Seguir, o cambiar de objetivo) quedaban dos ciclos de análisis a la vez; ahora cada activación tiene su número (`_ciclo`) y el nuevo espera al análisis en curso (`_ocupado`). Tiempos por parte (`info.tiempos`: lienzo, COCO, caras, huella) en el modo técnico sobre el video (`textoRendimiento`).
- **Lento = quieto:** `condicionesControlReal` devuelve `lento`; `decidirSeguimiento` da `quieto` (lo movía: freno) o `esperar`; el seguimiento sigue activo y vuelve a mover solo, más despacio entre 3 y 4 por segundo. `detener` solo si aterrizó, se cortó la conexión o hay maniobra.
- **Avisos:** `js/avisos.js` (`Avisos.ColaAvisos`, pura): uno a la vez, el mismo no se repite (6 s), uno menos importante espera. "Objetivo perdido" ya no es aviso (está en la tarjeta). En la cabina van arriba de EMERGENCIA (parado), en la barra del título (acostado) y abajo al centro (pantalla completa acostado).
- **Objeto en la mano:** se sacó la lista de 79 clases; la opción por defecto es "Objeto en la mano" y abajo "Mis objetos". `objetosEnMano` (pura): no persona ni `NO_EN_LA_MANO` (muebles, electrodomésticos, vehículos, animales grandes, mochila, corbata), cruzándose con el recuadro de la persona (±25 % del ancho), centro entre el 20 % y el 80 % del alto (hasta abajo si la persona está cortada), alto ≤ 60 % y área ≤ 25 % de la persona. Selector `{tipo:'mano'}`: mismas reglas 75/8/3 de 5; al confirmar recuerda la clase (`claseMano`) y la huella MobileNet (`huellasMano`, hasta 5); después lo sigue aunque salga de la mano y, si se pierde, lo busca en cualquier lugar por la huella. Sin objeto en la mano: "Buscando un objeto en la mano de la persona" y quieto. Sin modelo de pose (costaría velocidad). Tocar un recuadro sigue eligiendo por clase.
- **Verificado:** 167 pruebas de Node y 25 de Java; Chromium con el Tello simulado: seguir persona con la foto (en el piso no sale rc; en vuelo rc dentro de los límites, nunca atrás ni de costado; perdido rc 0 0 0 0 y en la tarjeta), celular lento (10 s en vuelo: activo, "Analizando…", solo rc 0 0 0 0; Aterrizar lo detiene), objeto en la mano con detecciones inventadas y MobileNet real (sin objeto quieto; con botella gira y avanza; la levanta y la sigue), lista con un objeto propio, un solo aviso a la vez, failsafe y EMERGENCIA como antes; avisos medidos a 360/412 parado, 740/915 acostado y en pantalla completa.
- **Sin probar:** todo en el A06 con el Tello (cuántas detecciones por segundo da de verdad, si BlazeFace cada 3 alcanza, la huella con objetos reales parecidos).

## Estado al 10/12/2026 (rama `prueba-seguimiento-sin-dron`, sale de `seguimiento-rapido-objeto-en-mano`, PR hacia esa rama, sin integrar)

- Pedido de Luciano: revisar ramas y PRs y decir el siguiente paso; y poder probar el seguimiento con la cámara del celular, sin el Tello.
- **Ramas (revisadas el 10/12):** `seguimiento-rapido-objeto-en-mano` (PR #12) contiene a #11 (`seguimiento-cualquier-distancia`) y a #9 (`arreglo-conexion-dron`). #10 (`seguimiento-sin-retroceso`) es la otra versión del mismo paso que #11 y queda atrás, pero trae un arreglo del plugin que no está en #11 ni en #12: `TelloUdp.cerrar()` espera al hilo lector para liberar el puerto (commit 202f053, mismo contrato 2.4.0). Las ramas viejas (`correcciones-finales`, `interfaz-bootstrap`, `mejoras-entrega`, `prueba-en-clase`, `aula-completo`, `claude/etapa-c-carcasa`, `claude/magical-edison-khtiwc`) ya están enteras en `main`.
- **Pantalla "Seguimiento con la cámara" (#/seguimiento):** misma tubería que la cabina (mismo `Seguimiento`, `Selector`, `Controlador` y ajustes: 320/256 px, caras cada 3, calentamiento). Antes mostraba el comando crudo del seguidor; ahora `DronEnsayo.simularCabina` pasa por `decidirSeguimiento` y `comandoControlReal` con `LIMITES_CONTROL_REAL` y `factorVelocidad`, como la cabina en el aire. `Seguimiento` tiene la opción `simularVuelo` (solo la usa esta pantalla): las condiciones se calculan con `CONTEXTO_EN_EL_AIRE` (1,5 m, batería y datos), así solo cuenta la velocidad del celular; el registro no cambia. Muestra "Qué haría el dron" en palabras (`describirEnsayo`: "Giraría a la izquierda", "Avanzaría (está lejos)", "Quieto: está cerca", "Quieto: objetivo perdido", "Quieto: analizando"...) y una barra por eje; el rendimiento (det/s y tiempos de COCO, caras, huella y lienzo); cámara trasera o delantera (`grupo5dron_camara_seguimiento`); la pantalla no se apaga mientras sigue (Wake Lock, si el navegador lo permite); aviso de que las distancias son aproximadas; "Copiar informe" (`textoInforme`: celular, cámara, velocidad, tiempos, confirmaciones, pérdidas y ajustes). Se sacaron `textoCamara` y `describirComando` (sin uso). Guía: `docs/prueba-seguimiento-sin-dron.md`. `sw.js` v17.
- **Verificado:** 178 pruebas de Node y 25 de Java (5 corridas seguidas); Chromium con una cámara simulada (la foto de prueba moviéndose): persona a la izquierda y a la derecha (gira para cada lado), lejos (avanza), muy cerca (quieto, nunca atrás), fuera de cuadro (perdido); con los ajustes normales esta PC sin placa de video da ~1,9 det/s y dice "Quieto: analizando"; objeto en la mano sin objeto ("Quieto: buscando un objeto en la mano"); cambio a la cámara delantera; informe copiado; sin errores en consola ni scroll horizontal a 360, 412 y 740 px.
- **Sin probar:** en el A06 (velocidad real, Wake Lock y modelo del celular en el informe), objeto en la mano y Mis objetos con objetos reales.
- **Encontrado en la revisión, sin arreglar (ver el informe del 10/12):** si el despegue no se confirma y no llegan datos, la cabina queda "en el piso" aunque el dron vuele: el keep-alive (`command` cada 8 s) lo mantiene en el aire y Aterrizar no deja (solo EMERGENCIA); se puede despegar mientras se cargan los modelos del seguimiento (la pantalla se congela unos segundos justo al despegar).

## Estado al 11/12/2026 (misma rama `prueba-seguimiento-sin-dron`, mismo PR #13, sin integrar)

- **CI en todos los PRs:** `pull_request` sin filtro de rama base (el PR #13 va hacia `seguimiento-rapido-objeto-en-mano` y antes no tenía check). `publicar` (Releases y la última versión) sigue SOLO en push a `main`. `publicar-prueba` (lo agregó otra sesión, commit b7635e0) se dejó como estaba: solo a mano fuera de `main`, pre-release `prueba-N` con `--latest=false`.
- **Plugin:** se trajo el arreglo de #10 (commit 202f053): `TelloUdp.cerrar()` espera al hilo lector (hasta 1 s) para que el puerto quede libre. Mismo contrato 2.4.0. 15 corridas seguidas de la prueba de Java sin fallas.
- **Menú (decisión de Luciano del 10/12):** tercera opción normal "Probar seguimiento" (`#/seguimiento`, ya no está en `RUTAS_TECNICAS`) y, en el inicio, el botón secundario "Probar seguimiento con la cámara" (el principal sigue siendo Entrar a la cabina). Prueba Tello, Sensores y Configuración siguen técnicas. La pantalla sigue sin mandar NADA al dron (con un plugin simulado: 0 llamadas). En el modo normal dice "Prueba con la cámara del celular: no mueve el dron.", "Análisis por segundo" con la ayuda "Con menos de 3, el dron se quedaría quieto." y barras sin números; el chip de FPS, los tiempos y los números del rc solo con el modo técnico.
- **Versión visible:** `js/version.js` (`VERSION_APP`: rama, commit, fecha). En el repo está vacío y el inicio dice "Versión local"; el CI (paso 5 del job del APK) pasa `VERSION_RAMA` y `VERSION_COMMIT` y `build-apk.js` lo escribe en `www/js/version.js`: "Versión: rama · commit corto · dd/mm/aaaa" (hora de Argentina). En un PR la rama es la del PR (`head_ref`). `sw.js` v18.
- **Verificado:** 183 pruebas de Node y 25 de Java; Chromium a 360, 412 y 740 (acostado): menú con tres opciones, botones del inicio, versión, pantalla de la cámara en modo normal (sin rc, FPS, WebGL, COCO ni ms) y técnico, sin errores de consola, sin scroll horizontal, 0 comandos al dron; sin el modo técnico Prueba Tello, Sensores y Configuración van al inicio.
- **Sin probar:** en el A06.

## Estado al 11/12/2026 (rama `seguimiento-estable-y-mano`, sale de `prueba-seguimiento-sin-dron`, PR hacia esa rama, sin integrar)

- Pedido de Luciano después de probar el APK 72980ad en el A06 (cámara delantera, Seguir persona): 3 det/s (COCO 283 ms, caras 203, lienzo 25), perdido el 71 % del tiempo y nunca la retomaba aunque se veía "Persona 93 %"; con un termo grande violeta cerca de la cámara, "Objeto en la mano" no hacía nada.
- **Confirmar (decisión del 10/12):** 1 detección de 85 % o más (`confirmacionAlta`, `confirmacionAltaVentana` 1) o 3 seguidas de 75 % (`confirmacionVentana` 3, antes 8). Mis objetos y objeto en la mano piden al menos 2 de 85 % (la huella y la mano se confunden más que una persona). Objeto en la mano: candidatos desde 50 % (`manoUmbral`) pero 4 seguidas (`manoVentana`) hasta saber qué objeto es. Todo en `RANGOS` (Configuración, modo técnico); los 8 y 1500 guardados se reemplazan (`AJUSTES_VIEJOS`).
- **Perder y retomar (decisión del 10/12):** con fallas pasa a "perdiendo": el dron frena (rc 0 0 0 0) pero el objetivo no se suelta y sigue apenas lo ve. Perdido solo con 3 fallas de las últimas 5 Y ~2 s sin verlo (`toleranciaPerdidaMs` 2000). Perdido, lo retoma solo, sin tocar Seguir, con 2 detecciones (`retomarVentana`; o 1 de 85 %): si hay una sola persona, es ella, esté donde esté; si hay varias, los primeros 5 s (`ventanaReadquisicionMs`) solo una cerca de donde estaba (para no pasarse a otra que cruza) y después la más parecida (lugar y tamaño, sin huella para no perder velocidad). El seguimiento sigue empezando solo al tocar Seguir en el aire.
- **Por qué no tomaba el termo:** el `detect()` de coco-ssd borraba cualquier recuadro superpuesto más del 10 % con otro de más puntaje, sin mirar la clase (usa el puntaje mínimo como umbral de superposición): un objeto delante de la persona desaparecía (medido: taza sobre el pecho, 74 % antes borrada, ahora aparece). Ahora `detectarCoco` corre el grafo del modelo directo (redimensiona a 300 en la GPU, máximo y clase por recuadro en la GPU, `await data()` sin `dataSync` ni cambio de backend) y `recuadrosCoco` (pura) borra repetidos solo de la misma clase con 50 %. Con Seguir persona solo se lee la columna de persona. La usan la cabina, la pantalla de la cámara, Mis objetos y el diagnóstico. Mismos puntajes que antes en la foto de prueba.
- **Objeto grande en la mano (11/12):** además de lo chico a la altura de las manos, vale lo grande (cerca de la cámara) si cruza el cuerpo (30 % del objeto encima de la persona), si le tapa el cuerpo (el recuadro de la persona termina donde empieza el objeto: se ve solo hasta el pecho), si tapa la cara, o si toca el borde de abajo o de un costado con la persona cortada; nunca más grande que la persona. Muebles (`NO_EN_LA_MANO`) y objetos lejos de la persona, afuera. `clasificarEnMano` dice el motivo de cada descarte (`MOTIVOS_MANO`); el modo técnico dibuja TODOS los recuadros de COCO con nombre, % y motivo, y el informe dice qué vio COCO y por qué lo descartó. Propuesto, sin hacer: "tocá el objeto en el video" (huella de MobileNet) si COCO no ve el termo.
- **Velocidad:** caras cada 3 análisis buscando y cada 6 siguiendo (`carasCadaSiguiendo`); sin lectura de las 90 clases con persona; `texturas16` (modo técnico, apagado por defecto: probar en el A06 si gana sin empeorar). El modelo de la app YA es el liviano de COCO-SSD (`lite_mobilenet_v2`: comparado, mismos puntajes): no hay uno más chico en esa familia. En esta PC (sin placa de video) COCO tarda lo mismo (~450 ms); lo que se ganó (sin `dataSync` de 1917 × 90 números ni cambio de backend) solo se ve en un celular con GPU. Estimado en el A06: de ~3 a ~3,3 det/s; 5 o más no se alcanza sin otro modelo. El mínimo de 3 para mover NO se tocó.
- **Pantalla de la cámara:** el informe suma las veces que la retomó sola y cuánto tardó cada confirmación y cada retoma, y lo de la mano. "Objetivo perdido" ya no queda fijo: al retomarla vuelve a "Siguiendo". En la cabina, "perdiendo" dice "No lo vio recién: el dron frena y espera a volver a verlo".
- **Verificado:** 195 pruebas de Node y 25 de Java; Chromium con cámara simulada: la persona se va 1, 3 y 7 s y la retoma sola las tres veces (0,5 a 1,8 s después de volver), en 328 pasos ningún rc distinto de 0 fuera de "siguiendo" y nunca atrás ni de costado; taza grande delante del pecho: la toma con 2 detecciones de 95 % y la sigue 12 s sin perderla; taza mediana (39 % en esa imagen): el informe dice "poca confianza"; modo normal a 360 sin palabras técnicas, sin scroll horizontal, 0 llamadas al dron; cabina con el Simulador: en el aire sigue, frena con rc 0 0 0 0 al irse la persona, la retoma sola y Aterrizar lo detiene.
- **Sin probar:** todo en el A06 (velocidad real, termo real, si se pierde menos).

## Estado al 11/12/2026 (rama `seguir-objeto-nanotrack`, sale de `seguimiento-estable-y-mano`, PR hacia esa rama, sin integrar)

- Pedido de Luciano: "Seguir objeto" con un seguidor visual (NanoTrack) y un cuadro guía, para cualquier objeto (COCO no veía el termo). **Decisión: NanoTrack con cuadro guía, sin "tocar el objeto", sin MoveNet ni filtro de piel; el PR #15 se cerró sin integrar** (de ahí solo se trajo el panel de copia, `App.copiarTexto`, que no suma tiempo de análisis).
- **Modelo:** NanoTrack V2 (backbone 255 → 48×16×16 y 127 → 8×8; cabeza → cls 2×16×16 y loc 4×16×16), los mismos ONNX que usa `cv::TrackerNano`. V3 descartado (115,6 contra 84,6 MFLOPs y operaciones de más). Conversor propio ONNX → JSON + float16 (`scripts/convertir_nanotrack.py`) y ejecutor propio en TF.js (NHWC, WebGL; `DronNanoTrack.Red`); el primer conv lee RGB. Referencia: el seguidor de Python del autor (`scripts/referencia_nanotrack.py`; OpenCV usa otras constantes, anotado en `libs/nanotrack/LEEME.txt`). Medido: el ejecutor contra onnxruntime, cls 0,017 y loc 0,13 de diferencia (nivel float16); el seguidor de la app contra el de Python en 89 cuadros, 2,1 px de diferencia media (OpenCV contra Python: 3,7).
- **Cómo anda:** opción por defecto "Mostrar un objeto" (reemplaza a "Objeto en la mano"; "Mis objetos" sigue abajo). Cuadro guía centrado (25 % del lado corto, de 12 a 60 %, + y − de 44 px, se guarda en `grupo5dron_cuadro_guia`): "Poné el objeto adentro del cuadro"; algo tiene que ENTRAR (no aprende el fondo que ya estaba), quieto 3 s con la cuenta 3-2-1 (se reinicia si se mueve) y aprende la plantilla y la huella. Confirma en ~1 s (5 cuadros); el tamaño de referencia es la mediana de ese segundo. NanoTrack en cada cuadro (hasta 20 por segundo; sin COCO ni caras), huella de MobileNet cada ~1 s. Puntaje < 60 % o huella < 75 % → "perdiendo" (rc 0 0 0 0); ~2 s así → "Objeto perdido: volvé a mostrarlo en el cuadro" y vuelve el cuadro guía; lo retoma solo con buen puntaje y huella de 90 % o más (`huellaRetomar`: otro objeto parecido daba 0,83-0,93), si no, lo vuelve a aprender en el cuadro. Tocar el video no hace nada en este modo. NanoTrack se carga en el piso junto con COCO (`_precargarSeguimiento`).
- **Informe** (pantalla de la cámara): modo, cuadros por segundo, ms de NanoTrack y de la huella, puntaje promedio, parecido de la huella mientras sigue, pérdidas, retomas, reaprendidas y tamaño del cuadro. Modo técnico: porcentaje y huella sobre el recuadro y la zona de búsqueda punteada. `sw.js` v19; `build-apk.js esp32` saca `libs/nanotrack`.
- **El modo "objeto en la mano" queda en el código sin poder elegirse** (respaldo si NanoTrack no anda en el A06; sacarlo toca código que comparte con Seguir persona). Sacarlo cuando NanoTrack quede probado.
- **Verificado:** 212 pruebas de Node y 25 de Java; Chromium (WebGL por software): persona igual que en el PR #14 con las mismas imágenes (1,8-1,9 det/s, COCO ~480 ms, caras ~240 ms, 3 retomas de 3, en las dos versiones); pantalla de la cámara con un objeto sintético que COCO no conoce: aprende en ~4,8 s desde que queda quieto, gira a los dos lados, avanza lejos, quieto cerca, retoma solo en 0,5-0,7 s, otro objeto lo vuelve a aprender, 9,6-10,8 cuadros/s (NanoTrack ~90 ms, huella ~50 ms), 0 llamadas al dron; cabina con el Simulador: en el piso solo marca (0 rc), Despegar lo detiene, en el aire rc 0 con el cuadro guía, después giro -19 a 20, avance 0 a 12, nunca de costado ni atrás, Aterrizar y EMERGENCIA lo detienen; 320 a 1440 px parado y acostado.
- **Sin probar:** en el A06 (estimado ~12-15 cuadros/s: NanoTrack ~60 ms), objetos reales, luz real, y con el Tello.

## Estado al 12/12/2026 (rama `hosting-cloudflare`, PR hacia `main`)

- El 11/12 se integró a `main` el PR #16 (squash c00f4b5, con la cuenta Campa002) y se cerraron #9 a #14 sin integrar. Release v79.
- **Hosting en Cloudflare Workers (decisión del 12/12):** el servidor de OVH (`https://40.160.138.65`, `grupo5-web`) se dio de baja el 11/12; lo que tenía (`hosting/`, `docker/`, `armar-paquete-servidor.py`, `hosting.test.js`) está en `posibles-implementaciones/servidor-ovh-viejo/` (con `LEEME.txt`). Lo reemplaza el Worker `grupo5`, plan gratis, en **https://grupo5.grupo5-eest1.workers.dev** (subdominio de la cuenta `grupo5-eest1`: si al crearla queda otro, cambiar `gradle.properties`, `secrets.example.h`, los docs y este archivo; el CI avisa si no coinciden).
- **Qué atiende (`cloudflare/src/logica.js`):** `/` portada (`cloudflare/sitio/`, con la versión y QR), `/descargas/grupo5-dron.apk` y `grupo5-aula.apk` (tipo `application/vnd.android.package-archive`; si un APK pasa los 25 MiB del plan gratis, va a GitHub Releases), `/dron/` (simulador), `/aula/ip.php` (MISMO contrato que el PHP: token comparado en el Worker, solo IP de red local, 30 minutos, mismas respuestas 200/400/403/404/405/500/503) y `/aula/` (redirige solo a una IP local guardada y vigente). La IP vive en Workers KV (binding `AULA`, sin id: lo crea solo el primer deploy y los siguientes lo reusan). Única diferencia: KV tarda hasta ~1 minuto en mostrar una IP nueva en todos lados. El ESP32 avisa cada 10 minutos: 144 escrituras por día de 1000.
- `worker.js` exporta solo `default` (Cloudflare toma cada export del módulo principal como punto de entrada). Wrangler fijo en 4.168.0 (`npx --yes wrangler@4.168.0`).
- **Despliegue:** job `desplegar-cloudflare`, después de `publicar` en push a `main` (o a mano en `main`, con la última versión). Baja los APK de la Release, `node cloudflare/armar.js --apk ... --version "vN · commit · fecha"`, revisa el subdominio de workers.dev, `wrangler deploy`, `wrangler secret put HOSTING_TOKEN` y prueba portada, APK (tamaño y tipo) y `ip.php` (rechaza sin token; con token guarda una IP de prueba solo si el ESP32 no está avisando). Secretos de GitHub: `CLOUDFLARE_API_TOKEN` (plantilla "Edit Cloudflare Workers"), `CLOUDFLARE_ACCOUNT_ID` y `HOSTING_TOKEN` (32 letras o números o más, sin otros signos: el ESP32 no lo codifica). Si falta alguno no falla: lo dice en el resumen. Guía: `docs/despliegue-hosting.md`, Parte 2.
- Pruebas: `node --test cloudflare/pruebas/*.test.js` (12, con un KV falso; en el job "verificar" en lugar de la de PHP) y `cloudflare/pruebas/worker-local.js` (el Worker en la PC; lo usa la prueba del emulador del aula en lugar de `php -S`). En local: `node cloudflare/armar.js` y `cd cloudflare && npx wrangler@4.168.0 dev` (`.dev.vars` con `HOSTING_TOKEN`, ignorado).
- El firmware no cambió: usa `HOSTING_URL` de `secrets.h` (HTTPS con `useBuiltinCACertBundle`, en una tarea aparte con tiempos de espera: si el hosting no responde, el aula sigue andando). `/descargas` del ESP32 va a `HOSTING_URL/descargas/`, que el Worker manda a la portada.
- Verificado: las 12 pruebas, 212 de Node, el ESP32 simulado, `wrangler dev` con curl (portada, APK de mentira byte a byte, 403/400/404/503, guardar y leer la IP, redirección). Sin verificar: el deploy real (falta la cuenta), el certificado de workers.dev con el ESP32 real y la app del aula contra el Worker.

## Próximos pasos (lista única)

1. **Probar el seguimiento sin el dron** con el APK de `main` (v79 o posterior; abajo del inicio dice `main`) y `docs/prueba-seguimiento-sin-dron.md` (menú, Probar seguimiento; sin modo técnico): persona (salir y volver a entrar), "Mostrar un objeto" con el termo (cuadro guía, taparlo, mostrar otro) y Mis objetos con la cámara trasera del A06 apoyada a la altura del pecho, a 1,5-3 m y con buena luz. Traer los informes copiados (cuadros por segundo, ms de NanoTrack y de la huella, puntaje, parecido, retomas y reaprendidas). Si NanoTrack anda, sacar el modo "objeto en la mano" del código; si da menos de 5 cuadros/s, plan B (ArUco).
2. **Arreglos de código antes de volar** (los decide Luciano; el arreglo del plugin de #10 ya está en el PR #13 desde el 11/12): no dejar despegar mientras se cargan los modelos; despegue sin confirmar y sin datos (que Aterrizar se pueda usar y que el keep-alive no lo mantenga en el aire).
3. **Poner en marcha el hosting en Cloudflare:** crear la cuenta (subdominio `grupo5-eest1`), cargar en GitHub `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` y un `HOSTING_TOKEN` nuevo, y lanzar el workflow en `main` (Run workflow). Después: `secrets.h` con `HOSTING_URL "https://grupo5.grupo5-eest1.workers.dev"` y el `HOSTING_TOKEN` nuevo, subir el sketch al ESP32, e instalar el APK nuevo del aula (trae la dirección nueva). Guía: `docs/despliegue-hosting.md`, Parte 2.
4. **Primera prueba con el Tello real** (APK de `main` o del último PR): Prueba Tello y "Copiar informe" en el piso; después despegar, botones, Aterrizar y EMERGENCIA; por último seguir persona, objeto en la mano y un objeto propio con el modo técnico (anotar det/s y tiempos). Si no conecta, traer el informe.
5. **Corregir lo que salga de la prueba:** conexión y video, ganancias del seguimiento, si confirma rápido y si se queda quieto seguido; códigos del aire real, `RELE_ACTIVO_EN_BAJO`, si el ESP32 aguanta con el cargador.
6. **Instalación:** contraseñas nuevas en `secrets.h` (la vieja de IR-UNIVERSAL es pública) y probar N11 a N14 con el hosting nuevo. Guía: `docs/despliegue-hosting.md`.
7. **Firma fija de los APK:** que Luciano cargue el secreto `DEBUG_KEYSTORE_BASE64`.
8. **Imprimir la carcasa** (confirmar medidas con calibre antes) y armarla con el profe.
9. **Informe:** aplicar `docs/correcciones-informe.md` (Luciano habla con el profe lo de las dos apps).
