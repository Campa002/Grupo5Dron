# Grupo 5: Control de Sistemas y Dron

**EEST N° 1 de Vicente López "Eduardo Ader" — 7° 2°**
Materia: Proyecto de Desarrollo de Software para Plataformas Móviles. Profesores: Eduardo Piris y Figueroa.
Integrantes: Demian Barreto, Luciano Campanelli, Ramiro Caballero y Owen Olea.

## Qué es

| Parte | Para qué | Cómo se conecta |
| :--- | :--- | :--- |
| **Grupo 5 — Dron** (app Android) | Volar un DJI Ryze Tello desde el celular: video con los mandos encima, inclinación del celular y **seguimiento** de una persona u objeto. En el piso solo marca el objetivo; el dron lo sigue cuando se toca Seguir ya en el aire. | Directo al WiFi del Tello, sin internet y sin cuenta. |
| **Grupo 5 Aula** (app Android y web) | Manejar las **luces** (relé) y los equipos con control **infrarrojo** (proyector, aire...), y **aprender** sus códigos. | Al **WiFi del colegio** o a la red **IR-UNIVERSAL** que crea el ESP32, sin cuenta. |
| **ESP32** | Es el servidor del aula: portada, web del aula y web del dron (simulador). | WiFi del colegio y red propia (`http://192.168.4.1`) |
| **Servidor (VPS)** | Descarga de los APK y dirección fija que lleva al ESP32 en el WiFi del colegio. | Internet |

```
App del DRON ── WiFi del Tello (UDP) ──> Tello 192.168.10.1
App o web del AULA ── WiFi del colegio o IR-UNIVERSAL (HTTP) ──> ESP32 (avisa su IP al hosting)
                                                    ├─ relé (luces, 220 V)
                                                    ├─ 2 LEDs IR (proyector, aire y otros)
                                                    └─ receptor KY-022 (aprender)
```

## Documentación

| Documento | Para quién |
| :--- | :--- |
| [Guía de pruebas en clase](docs/guia-pruebas-en-clase.md) | Para probar todo junto en una clase de 80 minutos |
| [Manual de usuario: app del dron](docs/manual-usuario-dron.md) | Quien vuela |
| [Manual de usuario: app del aula](docs/manual-usuario-aula.md) | Quien usa el aula |
| [Manual del programador](docs/manual-programador.md) | Quien va a cambiar el código |
| [API del ESP32](docs/api.md) | Cada endpoint con ejemplo |
| [Plan de pruebas](docs/plan-de-pruebas.md) | Lista de pruebas con la columna de resultados |
| [Seguimiento: diagnóstico y modelos](docs/seguimiento-diagnostico-y-modelos.md) | IA del Tello, YOLO o COCO-SSD, por qué el A06 quedaba "buscando" |
| [Limitaciones y mejoras futuras](docs/limitaciones-y-mejoras.md) | Lo que falta o se puede mejorar |
| [Correcciones del informe](docs/correcciones-informe.md) | Lo que el informe dice distinto a lo que se hizo |
| [Cómo cargar el proyecto en el ESP32](docs/despliegue-hosting.md) | La placa y el hosting (Cloudflare), paso a paso |
| [Estado del proyecto](docs/estado-del-proyecto.md) | Revisión del 17/11 (anterior al cambio del aula) |
| [Firmware del ESP32](aula/firmware-esp32/README.md) | Circuito, red, endpoints y límites |
| [Carcasa del equipo del aula](posibles-implementaciones/aula-esp32/carcasa/README.md) | Piezas impresas, armado y lista de compras |

## Estructura

```
aula/
  app-android/     app del aula (Android Studio, Kotlin)
  firmware-esp32/  sketch de Arduino del ESP32, con la web del aula
  portada/         portada que sirve el ESP32
  pruebas/         ESP32 simulado y prueba de la app en un emulador
cloudflare/        hosting (Worker de Cloudflare): portada con las descargas, IP del ESP32 y redirección al aula
backend/public/    app del dron (index.php, js/, css/, pages/, libs/ con los modelos de visión)
backend/api/       perfiles del dron (sin uso)
capacitor/         proyecto del APK del dron (con el plugin nativo DronNative para UDP)
posibles-implementaciones/  carcasa del equipo del aula y versiones anteriores
scripts/           armado del APK del dron, de los archivos del ESP32 y chequeos
tests/             pruebas automáticas (node --test)
docs/              documentación
```

## Cómo compilar

**GitHub Actions** compila todo en cada push a `main` y en cada pull request. En la corrida (pestaña Actions, o Checks del PR) quedan:

- `Grupo5Dron-app-debug` → APK del dron;
- `Grupo5Aula-app-debug` → APK del aula;
- `Grupo5Aula-esp32` → los archivos de la web para el ESP32 (el programa se sube desde Arduino IDE, con tus claves).

Al mergear a `main`, los APK se publican en [Releases](https://github.com/Campa002/Grupo5Dron/releases/latest). Después, el CI los sube solo a la [portada del hosting](https://grupo5.grupo5-eest1.workers.dev/) (Cloudflare Workers, [cómo](docs/despliegue-hosting.md#parte-2-el-hosting-cloudflare-workers)).

A mano: la app del aula se abre en Android Studio (`aula/app-android`); el sketch, en Arduino IDE; el APK del dron necesita Node 20, JDK 17 y el SDK de Android (los pasos exactos están en `.github/workflows/android.yml`).

## Cómo instalar

1. Bajá el `.apk` de la [portada del hosting](https://grupo5.grupo5-eest1.workers.dev/), de [Releases](https://github.com/Campa002/Grupo5Dron/releases/latest), o el `.zip` del artefacto y sacalo de ahí.
2. Abrilo en el celular y permití "instalar apps desconocidas".
3. Si ya había una versión firmada con otra clave, desinstalala primero.

La app del dron funciona sola. La del aula necesita el ESP32 ([cómo cargarlo](docs/despliegue-hosting.md)).

## Pruebas rápidas en la PC

```bash
node --test tests/seguimiento.test.js tests/rac.test.js tests/control-real.test.js tests/inclinacion.test.js tests/objetos.test.js tests/botones.test.js tests/historial.test.js
```

```bash
node scripts/armar-web-esp32.js && node aula/pruebas/esp32-simulado.js
```

(La segunda deja en `http://localhost:8092` lo mismo que sirve el ESP32: portada, aula y dron.)

## Seguridad

- Dron: botón de EMERGENCIA siempre visible, confirmación antes de despegar, aterrizaje automático si se corta la conexión y seguimiento que solo mueve el dron si se toca Seguir en el aire y se cumplen las condiciones (altura, batería, datos del dron y detección rápida); si pierde el objetivo, queda quieto. Volar con supervisión, protectores y 3 × 3 m libres de personas.
- Aula: el armado con 220 V se hace con supervisión docente. El relé arranca apagado. Quien está en el WiFi del colegio o en IR-UNIVERSAL maneja el aula (no hay login). Las claves van en `secrets.h`, fuera del repo.
