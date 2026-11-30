# Aula, versión con servidor (reemplazada el 29/11/2026)

El sistema del aula de antes: web y APK con login, API PHP, base MySQL y un ESP32 que le preguntaba al servidor. Lo reemplazó el sistema de `aula/`: un ESP32 con su propia red WiFi que sirve todo. No se borró nada y no lo usa nadie.

| Carpeta | Qué es | Dónde estaba |
|---|---|---|
| `backend/public-aula/` | Web del aula | `backend/public-aula/` |
| `backend/api/`, `includes/`, `config/`, `sql/` | API y base (`includes` y `config` son copias: el original sigue en `backend/` por los perfiles del dron) | `backend/` |
| `backend/public-portada/` | Portada del servidor | `backend/public-portada/` |
| `capacitor-aula/` | APK del aula (Capacitor) | raíz |
| `firmware/` | Firmware PlatformIO | `posibles-implementaciones/aula-esp32/firmware/` |
| `docker/` | Solo la configuración de esa API; el resto volvió a `docker/` de la raíz (30/11) | raíz |
| `scripts/` | Hash de contraseñas; el paquete para el servidor volvió a `scripts/` | `scripts/` |
| `docs/` | Manual, API y guía de despliegue de esa versión | `docs/` |

El código usa las rutas de antes: para volver a usarlo hay que devolver cada carpeta a su lugar, con el `docker/` y el `armar-paquete-servidor.py` del commit `944042b`.
