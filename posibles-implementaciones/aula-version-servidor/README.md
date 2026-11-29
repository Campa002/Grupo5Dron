# Aula, versión con servidor (reemplazada el 29/11/2026)

El sistema del aula de antes: web y APK con login, API PHP, base MySQL y un ESP32 que le preguntaba al servidor. Lo reemplazó el sistema de `aula/`: un ESP32 con su propia red WiFi que sirve todo. No se borró nada y no lo usa nadie.

| Carpeta | Qué es | Dónde estaba |
|---|---|---|
| `backend/public-aula/` | Web del aula | `backend/public-aula/` |
| `backend/api/`, `includes/`, `config/`, `sql/` | API y base (`includes` y `config` son copias: el original sigue en `backend/` por los perfiles del dron) | `backend/` |
| `backend/public-portada/` | Portada del servidor | `backend/public-portada/` |
| `capacitor-aula/` | APK del aula (Capacitor) | raíz |
| `firmware/` | Firmware PlatformIO | `posibles-implementaciones/aula-esp32/firmware/` |
| `docker/` | Servidor con Docker | raíz |
| `scripts/` | Paquete para el servidor y hash de contraseñas | `scripts/` |
| `docs/` | Manual, API y guía de despliegue de esa versión | `docs/` |

Los scripts y el Docker usan las rutas de antes: para volver a usarlos hay que devolver cada carpeta a su lugar.
