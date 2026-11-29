# Posibles Implementaciones y Módulos Desacoplados

Este directorio contiene código y herramientas que no forman parte del núcleo activo del módulo Dron, preservados para consulta y futuras etapas del proyecto.

## Contenido

1. **`aula-version-servidor/`**: el sistema del aula con servidor, login y base (web, APK, API, firmware PlatformIO y Docker), reemplazado el 29/11/2026 por `aula/`. Ver su `README.md`. En **`aula-esp32/carcasa/`** sigue la carcasa del equipo, que se usa.
2. **`herramientas/`**: Scripts auxiliares históricos (`build_www.py`, `generate_icons.ps1`). El empaquetado activo para Capacitor se realiza exclusivamente con `scripts/build-apk.js`.
3. **`adaptadores-genericos/`**: Implementaciones de referencia para adaptadores de dron genéricos sobre protocolos HTTP y UDP/TCP.
4. **`pasos-y-misiones/`**: lo que salió de la cabina del dron el 26/11/2026 (movimientos por paso, misiones, botón Calibrar e interruptor "Control real (experimental)"). Ver su `README.md`.
