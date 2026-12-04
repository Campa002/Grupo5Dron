# API del ESP32 del aula

Base: `http://192.168.4.1` en la red IR-UNIVERSAL, o la IP que tenga en el WiFi del colegio. Sin login. Los POST mandan los datos como formulario (`application/x-www-form-urlencoded`). Las respuestas son JSON, menos `/status` y las páginas. En los POST vienen `success` (true o false) y `message`.

| Pedido | Datos | Respuesta |
|---|---|---|
| `GET /status` | | `IR UNIVERSAL OK` |
| `GET /luces` | | `{"estado":"off"}` |
| `POST /luces` | `estado=on` u `off` | `{"success":true,"estado":"on","message":"Luces encendidas."}`; 400 si el estado no vale |
| `GET /signals` | | `{"signals":[{"id":1,"device":"Proyector","action":"ON"}]}` |
| `POST /learn` | `device`, `action` (`ON` u `OFF`) | 200 si empezó; 400 si el nombre no vale, no hay lugar o ya hay otro en curso |
| `GET /learning` | | `{"status":"learning","learning":true,"device":"Aire","action":"ON","message":"..."}`. `status`: `idle`, `learning`, `success`, `error`, `timeout` o `cancelled` |
| `POST /cancel` | | 200; 400 si no había aprendizaje |
| `POST /transmit` | `id` | 200; 400 si no existe; 409 si está aprendiendo |
| `POST /label` | `id`, `device`, `action` | 200; 400 si no existe o el nombre no vale |
| `POST /delete` | `id` | 200; 400 si el id no vale; 404 si no existe; 409 si está aprendiendo |

Páginas y archivos: `GET /` (portada), `/aula/`, `/dron/`, `/descargas` (lleva al hosting) y lo que haya en LittleFS. Lo que no existe da 404.

Ejemplo:

```bash
curl -d estado=on http://192.168.4.1/luces
```

Límites: 20 señales, nombre de hasta 31 bytes, acción de hasta 15, aprendizaje de 60 s como máximo, un pedido por vez.

Para probar sin la placa: `node aula/pruebas/esp32-simulado.js` (los mismos endpoints en `http://localhost:8092`).

La del hosting (aviso de la IP y redirección): [despliegue-hosting.md](despliegue-hosting.md#cómo-encuentra-al-esp32).

La API PHP de antes quedó en `posibles-implementaciones/aula-version-servidor/docs/api.md`. La de perfiles del dron (`backend/api/dron-perfiles.php`) sigue en su lugar, pero la app no la llama.
